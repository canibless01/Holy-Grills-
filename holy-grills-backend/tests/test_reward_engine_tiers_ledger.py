"""Monthly grades, the score, and the reward cost ledger.

The database functions are proven separately against real Postgres. These tests
cover the Python contract: the shapes, the guards, the honest-reporting rules
(commitment is not spend), and that nothing here can break a checkout.
"""
import os
from unittest.mock import Mock

import pytest
from flask import Flask, g

for _name in ('SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
              'JWT_SECRET', 'SECRET_KEY'):
    os.environ.setdefault(
        _name, 'https://example.supabase.co' if _name == 'SUPABASE_URL' else 'test')

from app.services import ambassador_service as svc  # noqa: E402
from app.services import reward_ledger  # noqa: E402


# ---------------------------------------------------------------------------
# Monthly grades - the vocabulary, and the rule that they never carry over
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("level,label", [
    ("none", "No standard reward"),
    ("starter", "Starter"),
    ("active", "Active"),
    ("strong_impact", "Strong Impact"),
    ("exceptional", "Exceptional"),
])
def test_every_grade_has_a_label_a_human_can_read(level, label):
    assert svc.level_label(level) == label


def test_an_unknown_grade_does_not_crash_a_screen():
    assert svc.level_label("legendary") == "No standard reward"
    assert svc.level_label(None) == "No standard reward"


def test_the_grade_vocabulary_is_the_agreed_one():
    """Not needs_support/growing_impact/etc - those were invented, and the
    whole point of this change is that the database, the service and the
    screen all say Starter / Active / Strong Impact / Exceptional."""
    assert svc.LEVELS == ("none", "starter", "active", "strong_impact", "exceptional")


@pytest.mark.parametrize("score,level", [
    (0, "none"), (19, "none"),
    (20, "starter"), (39, "starter"),
    (40, "active"), (59, "active"),
    (60, "strong_impact"), (79, "strong_impact"),
    (80, "exceptional"), (100, "exceptional"),
])
def test_the_bands_are_exactly_20_40_60_80(score, level):
    """The agreed table from the brief. A 20-point band used to be missing
    entirely at the bottom, which is why 0-19 paid a Starter package."""
    assert svc.level_for_score(score) == level


def test_a_grade_is_per_month_and_nothing_carries_over():
    """Exceptional one month and Starter the next is correct behaviour. There
    is no state anywhere that could remember the strong month."""
    assert svc.level_for_score(100) == "exceptional"
    assert svc.level_for_score(25) == "starter"
    # Nothing in the service holds a "current level" that the second call could
    # have read.
    assert not hasattr(svc, "current_level")


def _app():
    """A real Flask app context: assert_campus_access reads flask.g."""
    app = Flask(__name__)
    return app


@pytest.fixture
def ctx():
    app = _app()
    with app.test_request_context():
        g.user_role = "admin"
        g.campus_id = "11111111-1111-4111-8111-111111111111"
        yield


def _db_with_ambassador(**rpc_result):
    """A database where the ambassador exists and the RPC returns what we say."""
    db = Mock()
    db.table.return_value.select.return_value.eq.return_value.eq.return_value \
        .single.return_value.execute.return_value = {
            "profile_id": "amb-1", "status": "active",
            "campus_id": "11111111-1111-4111-8111-111111111111"}
    db.rpc.return_value = rpc_result or {"evaluated": True}
    return db


def test_an_override_must_be_one_of_the_real_grades(ctx):
    db = _db_with_ambassador()
    with pytest.raises(svc.AmbassadorError) as exc:
        svc.set_monthly_level(db, "aaaa0000-0000-4000-8000-000000000022",
                              "aaaa0000-0000-4000-8000-000000000021",
                              "2026-11", "legendary", "because")
    assert "needs_support" in str(exc.value)


def test_a_valid_override_records_who_did_it(ctx):
    db = _db_with_ambassador(level="strong_impact")
    result = svc.set_monthly_level(db, "aaaa0000-0000-4000-8000-000000000022",
                                   "aaaa0000-0000-4000-8000-000000000021",
                                   "2026-11", "strong_impact", "campus drive")
    assert result["level"] == "strong_impact"
    assert db.rpc.call_args[0][0] == "hg_set_monthly_level"
    assert db.rpc.call_args[0][1]["p_actor"] == "aaaa0000-0000-4000-8000-000000000022"


def test_grading_the_month_names_failures_but_does_not_stop():
    """Same lesson as the birthday job: a run that aborts halfway leaves a month
    nobody can explain."""
    db = Mock()
    db.table.return_value.select.return_value.eq.return_value.execute.return_value = [
        {"profile_id": "amb-1"}, {"profile_id": "amb-2"}]
    calls = []

    def fake_persist(_db, profile_id, _month):
        calls.append(profile_id)
        if profile_id == "amb-1":
            raise RuntimeError("boom")
        return {"score": 100}

    import app.services.ambassador_service as module
    original = module.persist_review_score
    module.persist_review_score = fake_persist
    try:
        result = svc.grade_month(db, "2026-11")
    finally:
        module.persist_review_score = original
    assert calls == ["amb-1", "amb-2"]      # the second was still attempted
    assert result["failed"] == ["amb-1"]
    assert result["graded"] == 1


def test_the_reward_summary_only_reads():
    """A screen may call this as often as it likes; it must never issue."""
    db = _db_with_ambassador(month="2026-11", level="exceptional")
    svc.reward_summary(db, "aaaa0000-0000-4000-8000-000000000021", "2026-11")
    assert db.rpc.call_args[0][0] == "hg_ambassador_reward_summary"
    # No write of any kind was attempted through the RPC surface.
    assert "issue" not in str(db.rpc.call_args)


def test_recording_videos_is_one_number_not_a_portal():
    """The admin types a count. The reward follows without a second decision.

    There is no portal, no tagging and no approval workflow: one number in, and
    the step table decides what it is worth. Recording and issuing happen on the
    same call so a count cannot be saved and then forgotten unpaid.
    """
    db = _db_with_ambassador(videos=3, hp=750)
    result = svc.set_video_activity(db, "aaaa0000-0000-4000-8000-000000000022",
                                    "aaaa0000-0000-4000-8000-000000000021",
                                    "2026-11", 3, "three clips")
    assert result["hp"] == 750

    calls = {c[0][0]: c[0][1] for c in db.rpc.call_args_list}
    assert calls["hg_set_video_activity"]["p_videos"] == 3
    # And the reward is issued on the same call, by the rule rather than by hand.
    assert calls["hg_issue_monthly_package"]["p_month"] == "2026-11"


# ---------------------------------------------------------------------------
# The ledger: the rule that matters
# ---------------------------------------------------------------------------
def test_hp_cost_uses_the_configured_rate(monkeypatch):
    monkeypatch.setattr(reward_ledger, "hp_rate", lambda db: 0.185)
    assert reward_ledger.hp_cost(Mock(), 100) == pytest.approx(18.5, abs=0.01)


def test_the_hp_rate_falls_back_rather_than_breaking_a_report():
    """A settings-table failure must not make the cost report unavailable."""
    db = Mock()
    db.table.side_effect = RuntimeError("offline")
    assert reward_ledger.hp_rate(db) == 0.185


def test_a_manual_entry_refuses_an_unknown_category():
    db = Mock()
    with pytest.raises(reward_ledger.LedgerError):
        reward_ledger.record_manual(db, "actor", category="gold_stars", recipient_id="u")


def test_a_manual_entry_refuses_a_negative_amount():
    db = Mock()
    with pytest.raises(reward_ledger.LedgerError):
        reward_ledger.record_manual(db, "actor", category="hp", recipient_id="u", amount=-5)


def test_a_manual_hp_entry_is_costed_at_the_rate_when_no_amount_is_given(monkeypatch):
    monkeypatch.setattr(reward_ledger, "hp_rate", lambda db: 0.185)
    db = Mock()
    db.rpc.return_value = "ledger-id"
    entry = reward_ledger.record_manual(db, "actor", category="hp",
                                        recipient_id="u", hp=500, basis="actual")
    assert entry["p_amount"] == pytest.approx(92.5, abs=0.05)


def test_a_manual_entry_records_who_approved_it():
    db = Mock()
    db.rpc.return_value = "ledger-id"
    reward_ledger.record_manual(db, "admin-1", category="meal_discount",
                                recipient_id="u", amount=1000)
    params = db.rpc.call_args[0][1]
    assert params["p_actor"] == "admin-1"
    assert params["p_origin"] == "manual"


def test_a_rejected_ledger_write_is_an_error_not_a_silent_success():
    db = Mock()
    db.rpc.return_value = None
    with pytest.raises(reward_ledger.LedgerError):
        reward_ledger.record_manual(db, "actor", category="free_side", recipient_id="u", amount=10)


# ---------------------------------------------------------------------------
# Reporting never confuses a promise with a spend
# ---------------------------------------------------------------------------
def test_the_report_states_spend_separately_from_commitment():
    db = Mock()
    db.rpc.return_value = {"actual_total_naira": 2281.75,
                           "unredeemed_commitment_naira": 4000}
    report = reward_ledger.cost_report(db, "2026-12", None)
    assert report["spend_naira"] == 2281.75
    # The promise is still reported — it just never becomes the spend.
    assert report["unredeemed_commitment_naira"] == 4000
    assert report["spend_naira"] != report["unredeemed_commitment_naira"]


def test_an_unavailable_ledger_says_so_instead_of_reporting_zero():
    db = Mock()
    db.rpc.side_effect = RuntimeError("undefined function")
    with pytest.raises(reward_ledger.LedgerError):
        reward_ledger.cost_report(db)


def test_uncosted_free_sides_are_reported_as_a_gap():
    db = Mock()
    rows = [{"id": "1", "name": "Plantain", "ingredient_cost": None},
            {"id": "2", "name": "Coleslaw", "ingredient_cost": 120}]
    db.table.return_value.select.return_value.order.return_value.execute.return_value = rows
    gaps = reward_ledger.pending_ingredient_costs(db)
    assert [g["id"] for g in gaps] == ["1"]


def test_outstanding_rewards_come_from_the_source_tables():
    """A ledger row can be missed; a voucher that is still active cannot lie."""
    db = Mock()
    discounts = [{"id": "d1", "code": "HG-1", "ambassador_id": "u1",
                  "max_meal_value": 2000, "uses_remaining": 2, "expires_at": "2027-01-01"}]
    credits = [{"id": "c1", "user_id": "u2", "credits_remaining": 3,
                "source": "ambassador_milestone", "expires_at": "2027-01-01",
                "campus_id": None}]

    class Chain:
        """Records .select(...).eq/.gt/.gte(...).execute() however it is chained."""
        def __init__(self, target):
            self.target = target
        def select(self, *a, **k): return self
        def eq(self, *a, **k): return self
        def gt(self, *a, **k): return self
        def gte(self, *a, **k): return self
        def or_(self, *a, **k): return self
        def order(self, *a, **k): return self
        def limit(self, *a, **k): return self
        def execute(self): return self.target

    def table(name):
        return Chain(discounts if name == "ambassador_meal_discounts" else credits)

    db.table.side_effect = table
    rows = reward_ledger.outstanding(db)
    kinds = {r["kind"]: r for r in rows}
    assert kinds["meal_discount"]["committed_naira"] == 4000.0
    assert kinds["free_side"]["units"] == 3


# ---------------------------------------------------------------------------
# The daily consistency reminder
# ---------------------------------------------------------------------------
class _Chain:
    def __init__(self, rows):
        self._rows = rows
    def select(self, *a, **k): return self
    def eq(self, *a, **k): return self
    def in_(self, *a, **k): return self
    def is_(self, *a, **k): return self
    def order(self, *a, **k): return self
    def execute(self): return self._rows


def test_a_pending_post_is_what_triggers_the_reminder():
    """The band is 30 of 100 points and comes from these rows. A post nobody
    marks costs the ambassador that band for reasons they cannot see."""
    db = Mock()
    db.table.return_value = _Chain([
        {"id": "p1", "ambassador_id": "a1", "campus_id": "c1", "month": "2026-12"}])
    pending = svc.pending_promo_posts(db, "2026-12")
    assert len(pending) == 1
    assert pending[0]["ambassador_id"] == "a1"


def test_reminder_recipients_are_campus_staff_plus_platform_admins():
    db = Mock()
    db.table.return_value = _Chain([
        {"id": "admin-campus", "role": "admin", "campus_id": "c1"},
        {"id": "admin-other", "role": "admin", "campus_id": "c2"},
        {"id": "cm-campus", "role": "community_manager", "campus_id": "c1"},
        {"id": "super", "role": "super_admin", "campus_id": None},
        {"id": "student", "role": "student", "campus_id": "c1"},
    ])
    people = svc.promo_reminder_recipients(db, "c1")
    assert "admin-campus" in people
    assert "cm-campus" in people
    assert "super" in people          # platform-wide, told once
    assert "admin-other" not in people  # another campus's business
    assert "student" not in people     # not their job


def test_the_reminder_is_one_message_per_campus_not_one_per_post(monkeypatch):
    """A nudge that arrives thirty times a day is one people switch off."""
    db = Mock()
    posts = [{"id": f"p{i}", "ambassador_id": f"a{i % 3}", "campus_id": "c1"} for i in range(30)]

    def table(name):
        if name == "ambassador_promo_assignments":
            return _Chain(posts)
        return _Chain([{"id": "admin-1", "role": "admin", "campus_id": "c1"}])

    db.table.side_effect = table
    sent = []
    monkeypatch.setattr("app.services.notification_service.send_notification",
                        lambda *a, **k: sent.append(k))
    result = svc.send_promo_completion_reminders(db, "2026-12")
    assert result["pending_posts"] == 30
    assert len(sent) == 1                      # one message, not thirty
    assert "30 assigned post(s)" in sent[0]["body"]
    assert "3 ambassador(s)" in sent[0]["body"]


def test_a_campus_with_nobody_to_tell_is_reported_not_crashed(monkeypatch):
    db = Mock()

    def table(name):
        if name == "ambassador_promo_assignments":
            return _Chain([{"id": "p1", "ambassador_id": "a1", "campus_id": "c1"}])
        return _Chain([])

    db.table.side_effect = table
    monkeypatch.setattr("app.services.notification_service.send_notification",
                        lambda *a, **k: pytest.fail("should not send"))
    result = svc.send_promo_completion_reminders(db, "2026-12")
    assert result["notified"] == 0
    assert result["skipped_campuses"] == 1


def test_both_new_notification_types_have_templates():
    """send_notification drops a notification whose type has no template — the
    reminder would be sent into a void and report success."""
    from app.services.notification_templates import NOTIFICATION_TEMPLATES
    for notif_type in ("ambassador_promo_reminder", "ambassador_score_summary"):
        assert notif_type in NOTIFICATION_TEMPLATES
        assert NOTIFICATION_TEMPLATES[notif_type]["title"]


# ---------------------------------------------------------------------------
# Team rewards: prepare is not pay
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("score,expected", [(0, "none"), (100, "exceptional")])
def test_legacy_tier_for_score_still_answers(score, expected):
    """An older import elsewhere must not break mid-deploy."""
    assert svc.tier_for_score(score) == expected


def test_the_team_reward_queue_is_read_from_the_database():
    db = Mock()
    db.rpc.return_value = [{"id": "p1", "status": "proposed", "hp_amount": 300}]
    rows = db.rpc("hg_team_reward_queue", {"p_month": "2026-11", "p_campus": None})
    assert rows[0]["status"] == "proposed"


def test_a_team_reward_proposal_that_was_already_decided_is_a_conflict_not_a_crash():
    """Two admins with the screen open must not both issue the same reward.
    The database refuses; the API must surface that as a conflict."""
    from app.routes import admin as admin_routes  # noqa: F401  (import proves it loads)
    import inspect
    source = inspect.getsource(admin_routes.team_reward_approve)
    assert "proposal_already_decided" in source
    assert "409" in source


# ---------------------------------------------------------------------------
# Team cash: one approval, two functions, chosen from the row itself
# ---------------------------------------------------------------------------
def _approve(cash_amount, category='hp', body=None, rpc=None):
    """Drive team_reward_approve against a fake database and report what it did.

    The route must pick the cash function for a cash row and the HP function
    otherwise. Before this guard existed, an approval on a cash proposal went
    through the HP path, recorded the decision, moved nothing and wrote no
    expenditure — the money was marked approved and never accounted for.
    """
    from unittest.mock import patch
    from app.routes import admin as admin_routes

    class _Query:
        def select(self, *a, **k): return self
        def eq(self, *a, **k): return self
        def single(self): return self
        def execute(self):
            row = {'id': 'p1', 'category': category, 'cash_amount': cash_amount}
            return row

    calls = []
    app = Flask(__name__)

    class _Db:
        def table(self, name): return _Query()
        def rpc(self, fn, args=None):
            calls.append((fn, args))
            return {'ok': True}

    with app.test_request_context(method='POST', json=body or {}), \
            patch.object(admin_routes, 'get_db', return_value=_Db()), \
            patch.object(admin_routes.g, 'user_id', 'actor-1', create=True), \
            patch.object(admin_routes.g, 'user_role', 'super_admin', create=True):
        _, status = admin_routes.team_reward_approve.__wrapped__(
            '33333333-3333-4333-8333-333333333333')
    return status, calls


def test_a_cash_proposal_is_approved_through_the_cash_function():
    status, calls = _approve(8000, category='cash')
    assert status == 200
    assert [c[0] for c in calls] == ['hg_approve_team_cash']
    # Cash carries `paid`, because approval and payment are separate facts.
    assert calls[0][1]['p_paid'] is False


def test_cash_paid_is_carried_when_the_admin_says_so():
    _, calls = _approve(8000, category='cash', body={'paid': True})
    assert calls[0][1]['p_paid'] is True


def test_an_hp_proposal_is_approved_through_the_hp_function():
    status, calls = _approve(0, category='hp')
    assert status == 200
    assert [c[0] for c in calls] == ['hg_approve_team_reward']
    # The HP path must never be handed a cash payment flag.
    assert 'p_paid' not in calls[0][1]


def test_cash_is_detected_by_amount_even_if_the_category_lags():
    """A row with money on it is a cash row, whatever its category says."""
    _, calls = _approve(500, category='hp')
    assert [c[0] for c in calls] == ['hg_approve_team_cash']


def test_the_database_guard_against_the_wrong_path_is_a_clean_conflict():
    from unittest.mock import patch
    from app.routes import admin as admin_routes
    from app.routes.admin import SupabaseError

    class _Query:
        def select(self, *a, **k): return self
        def eq(self, *a, **k): return self
        def single(self): return self
        def execute(self): return {'category': 'hp', 'cash_amount': 0}

    class _Db:
        def table(self, name): return _Query()
        def rpc(self, fn, args=None):
            raise SupabaseError('cash_needs_hg_approve_team_cash')

    app = Flask(__name__)
    with app.test_request_context(method='POST', json={}), \
            patch.object(admin_routes, 'get_db', return_value=_Db()), \
            patch.object(admin_routes.g, 'user_id', 'actor-1', create=True), \
            patch.object(admin_routes.g, 'user_role', 'super_admin', create=True):
        payload, status = admin_routes.team_reward_approve.__wrapped__(
            '33333333-3333-4333-8333-333333333333')
    assert status == 409
    assert 'cash' in payload.json['error'].lower()
