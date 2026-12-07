"""Cash reward: approving a promise and paying it were the same moment, and neither worked.

The approval wrote a ledger row with basis='commitment'. Nothing could ever move
that row to 'actual': `hg_approve_team_cash` refuses a decision that is already
made, so an approved-but-unpaid reward was stuck as owed forever, and the
approval's own response told the admin to "approve it again as paid" — advice
the database rejects.

These tests hold two things in place:

  * the settle function moves the *existing* row in place. A second INSERT would
    count the same money twice, which is the one error a ledger cannot absorb;
  * the SQL it runs actually resolves. Three functions in this branch compiled
    perfectly and could never run — wrong arity, wrong column, wrong enum value —
    because nothing ever executed them. So the contract checks here are about
    names that must exist, not about shapes that look right.
"""

import pathlib
import re

import pytest

MIGRATIONS = pathlib.Path(__file__).resolve().parents[1] / 'migrations'
PART16 = MIGRATIONS / '20261203100000_reward_engine_part18_cash_approval_runs.sql'
COMPLETE = MIGRATIONS / 'reward-engine' / 'reward-engine-complete.sql'


def _settle_body():
    text = PART16.read_text()
    match = re.search(
        r'CREATE OR REPLACE FUNCTION public\.hg_mark_team_cash_paid.*?\$function\$;',
        text, re.S)
    assert match, 'hg_mark_team_cash_paid is not defined in part 16'
    return match.group(0)


def _code_only(sql):
    """Strip `--` comments so prose about a mistake is not read as the mistake."""
    return '\n'.join(re.sub(r'--.*$', '', line) for line in sql.splitlines())


def test_settling_moves_the_row_it_does_not_write_a_second_one():
    body = _code_only(_settle_body())
    assert re.search(r'UPDATE public\.hg_reward_expenditure', body)
    assert 'INSERT INTO' not in body.upper(), (
        'settling must UPDATE basis on the existing row; a second row counts '
        'the same money twice')
    assert "SET basis = 'actual'" in body


def test_settling_writes_a_column_that_exists():
    """`actor` does not exist on the table; the column is `actor_id`.

    This exact line raised `column "actor" ... does not exist` the first time the
    function was run against a real database, after compiling without complaint.
    """
    body = _code_only(_settle_body())
    assert 'actor_id = p_actor' in body
    assert not re.search(r'^\s*actor\s*=\s*p_actor', body, re.M)


def test_settling_does_not_call_a_zero_argument_helper_with_an_argument():
    """`hg_is_financial_admin()` takes no arguments and reads auth.uid().

    Calling it as hg_is_financial_admin(p_actor) is the same class of defect
    part 16 exists to remove: a body that compiles and can never resolve.
    """
    body = _code_only(_settle_body())
    assert not re.search(r'hg_is_financial_admin\s*\(\s*p_actor', body)

    schema = (MIGRATIONS / '20261028084136_ambassador_programme_schema.sql').read_text()
    declared = re.search(
        r'FUNCTION public\.hg_is_financial_admin\s*\(([^)]*)\)', schema)
    assert declared, 'hg_is_financial_admin is not declared where expected'
    assert declared.group(1).strip() == '', (
        'hg_is_financial_admin gained arguments; the settle check needs rethinking')


def test_the_settle_function_is_granted_the_same_way_as_the_approval():
    text = PART16.read_text()
    for fn in ('hg_approve_team_cash(uuid, uuid, text, boolean)',
               'hg_mark_team_cash_paid(uuid, uuid, text)'):
        assert f'REVOKE ALL ON FUNCTION public.{fn} FROM PUBLIC, anon, authenticated;' in text
        assert f'GRANT EXECUTE ON FUNCTION public.{fn} TO service_role;' in text


class _Row:
    """Enough of the supabase chain for the auth middleware's profile lookup."""

    def __init__(self, row):
        self._row = row

    def select(self, *_a, **_k):
        return self

    def eq(self, *_a, **_k):
        return self

    def single(self):
        return self

    def maybe_single(self):
        return self

    def execute(self):
        return self._row


class _FakeDB:
    def __init__(self, role='admin', refusal=None):
        self.role = role
        self.refusal = refusal
        self.calls = []

    def auth_get_user(self, token):
        return {'id': SETTLER}

    def table(self, name):
        if name == 'profiles':
            # A campus-scoped admin must have a campus, or the middleware
            # refuses them with "no campus" — by design, not a test convenience.
            return _Row({'id': SETTLER, 'full_name': 'Boss', 'role': self.role,
                         'is_active': True, 'campus_id': CAMPUS})
        if name == 'hg_team_reward_proposals':
            return _Row({'id': PROPOSAL, 'campus_id': CAMPUS, 'category': 'cash', 'cash_amount': 500})
        return _Row(None)

    def rpc(self, name, params=None):
        self.calls.append((name, params or {}))
        if self.refusal:
            from app.db import SupabaseError
            raise SupabaseError(f'P0001: {self.refusal}')
        return {'paid': True, 'payment_note': 'Recorded as paid.'}


CAMPUS = '11111111-1111-1111-1111-111111111111'
SETTLER = '99999999-9999-9999-9999-999999999999'
PROPOSAL = '11111111-2222-3333-4444-555555555555'


def _post(monkeypatch, db, body=None, token='admin-token'):
    from flask import Flask
    from app.routes import admin as admin_routes

    monkeypatch.setattr(admin_routes, 'get_db', lambda: db)
    monkeypatch.setattr('app.middleware.auth.get_db', lambda: db)

    app = Flask(__name__)
    app.register_blueprint(admin_routes.admin_bp, url_prefix='/api/admin')
    return app.test_client().post(
        f'/api/admin/team-rewards/{PROPOSAL}/mark-paid',
        json=body or {}, headers={'Authorization': f'Bearer {token}'})


@pytest.mark.parametrize('refusal,status,says', [
    ('cash_already_paid', 409, 'already been marked paid'),
    ('proposal_not_approved', 409, 'Approve this reward before'),
    ('no_cash_on_this_proposal', 409, 'no cash on it'),
    ('proposal_not_found', 404, 'No reward proposal with that id'),
    ('cash_ledger_row_missing', 409, 'nothing to settle'),
])
def test_the_route_turns_each_refusal_into_something_a_person_can_read(
        monkeypatch, refusal, status, says):
    response = _post(monkeypatch, _FakeDB(refusal=refusal))
    assert response.status_code == status
    assert says in response.get_json()['error']


def test_the_route_passes_the_actor_and_a_bounded_note(monkeypatch):
    db = _FakeDB()
    response = _post(monkeypatch, db, body={'note': 'x' * 900})
    assert response.status_code == 200
    name, params = db.calls[-1]
    assert name == 'hg_mark_team_cash_paid'
    assert params['p_actor'] == SETTLER
    assert params['p_proposal_id'] == PROPOSAL
    assert len(params['p_note']) <= 500


def test_only_an_admin_can_settle(monkeypatch):
    db = _FakeDB(role='student')
    response = _post(monkeypatch, db, body={'note': 'self serve'})
    assert response.status_code == 403
    assert db.calls == [], 'a student reached the database before being refused'


def test_the_built_file_carries_the_settle_function_once():
    text = COMPLETE.read_text()
    assert text.count('CREATE OR REPLACE FUNCTION public.hg_mark_team_cash_paid') == 1
    assert text.count("CHECK (category IN ('hp', 'free_side', 'meal_discount', 'cash'))") >= 1
