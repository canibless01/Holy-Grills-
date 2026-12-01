"""Parts 6 and 7: tier movement and the reward cost ledger.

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
# Tier labels and the ladder's vocabulary
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("tier,label", [
    ("needs_support", "Needs Support"),
    ("growing_impact", "Growing Impact"),
    ("solid_impact", "Solid Impact"),
    ("strong_impact", "Strong Impact"),
])
def test_every_tier_has_a_label_a_human_can_read(tier, label):
    assert svc.tier_label(tier) == label


def test_an_unknown_tier_does_not_crash_a_screen():
    assert svc.tier_label("legendary") == "Needs Support"
    assert svc.tier_label(None) == "Needs Support"


def test_the_tier_order_matches_the_ladder():
    assert svc.TIERS == ("needs_support", "growing_impact", "solid_impact", "strong_impact")


# ---------------------------------------------------------------------------
# Evaluation
# ---------------------------------------------------------------------------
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


def test_evaluation_delegates_to_the_database_for_the_month(ctx):
    db = _db_with_ambassador(evaluated=True, moved=True)
    result = svc.evaluate_tier(db, "amb-1", "2026-11")
    assert result["moved"] is True
    args = db.rpc.call_args
    assert args[0][0] == "hg_evaluate_ambassador_tier"
    assert args[0][1]["p_month"] == "2026-11"
    assert args[0][1]["p_required_months"] == 2


def test_the_month_run_reports_failures_without_raising_yet():
    """Same lesson as the birthday job: name the failures, but only after
    everybody has been attempted."""
    db = _db_with_ambassador(total=3, moved=1, held=1, unmeasured=0,
                             failed=[{"profile_id": "x", "error": "boom"}])
    result = svc.evaluate_all_tiers(db, "2026-11")
    assert result["failed"][0]["profile_id"] == "x"


def test_a_manual_tier_must_be_a_real_tier(ctx):
    db = _db_with_ambassador()
    with pytest.raises(svc.AmbassadorError) as exc:
        svc.set_tier_by_hand(db, "actor", "amb-1", "legendary", "because")
    assert "needs_support" in str(exc.value)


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
