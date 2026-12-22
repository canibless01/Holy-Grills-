"""The 15-minute tick must not let one subsystem's failure swallow another's work.

The ambassador report emails are queued by `capture_due` and despatched by
`recover_due_notifications`. For a while that despatch call sat inside the
engagement-campaign `try`, gated on the campaign result, so a campaign
exception — swallowed on purpose so the tick survives — also discarded the
report emails that had just been queued. Nobody would have noticed: the tick
returns success, the queue row exists, and the email simply never goes out.

These tests pin the ordering and the independence, not the internals.
"""
from unittest.mock import MagicMock, patch

import pytest

from app.tasks import scheduled


def _db(lock=True):
    db = MagicMock()
    db.rpc.return_value = lock
    db.table.return_value.select.return_value.in_.return_value.execute.return_value = []
    return db


def _run(monkeypatch, db, *, reports_queued, campaign_error=None):
    """Run one tick with everything external faked, recording dispatch calls."""
    dispatched = []

    import app.services.ambassador_report_mail as mail
    import app.services.engagement_campaigns as campaigns
    import app.services.team_workspace as team
    import app.services.notification_outbox as outbox

    monkeypatch.setattr(outbox, "recover_due_notifications", lambda limit=100: dispatched.append(limit))
    monkeypatch.setattr(scheduled, "get_db", lambda: db)
    monkeypatch.setattr(team, "capture_due", lambda db: {"queued": 0})
    monkeypatch.setattr(team, "capture_ticks", lambda db: {"queued": 0})

    # The tick's own preamble already recovers the outbox once, before any
    # capture runs. Mark the boundary so this counts only despatches triggered
    # by the report capture, not that unrelated earlier call.
    def capture_reports(db):
        dispatched.append("_captured")
        return {"queued": reports_queued}

    monkeypatch.setattr(mail, "capture_due", capture_reports)

    def enqueue(db, campus_id=None):
        if campaign_error is not None:
            raise campaign_error
        return {"queued": 0}

    monkeypatch.setattr(campaigns, "enqueue_due", enqueue)
    scheduled.send_scheduled_blasts.run(campus_id=None)
    if "_captured" in dispatched:
        dispatched = dispatched[dispatched.index("_captured") + 1:]
    return dispatched


def test_report_emails_are_dispatched_even_when_the_campaign_step_explodes(monkeypatch):
    """The regression. A campaign exception used to drop the report despatch."""
    dispatched = _run(monkeypatch, _db(), reports_queued=7, campaign_error=RuntimeError("campaign down"))
    assert dispatched == [100], "queued report emails were never despatched"


def test_report_emails_are_dispatched_when_no_campaign_is_due(monkeypatch):
    """Nothing due on the campaign side must not read as 'nothing to send'."""
    assert _run(monkeypatch, _db(), reports_queued=3) == [100]


def test_a_quiet_tick_does_no_dispatch_at_all(monkeypatch):
    assert _run(monkeypatch, _db(), reports_queued=0) == []


def test_a_failing_dispatch_does_not_abort_the_rest_of_the_tick(monkeypatch):
    """If the outbox itself is down, the tick must still finish and return."""
    import app.services.notification_outbox as outbox

    calls = []

    def boom(limit=100):
        calls.append(limit)
        # The preamble's own recovery is outside the guard this test covers;
        # fail only on the despatch that follows the report capture.
        if len(calls) > 1:
            raise RuntimeError("provider unreachable")

    db = _db()
    monkeypatch.setattr(outbox, "recover_due_notifications", boom)
    monkeypatch.setattr(scheduled, "get_db", lambda: db)

    import app.services.ambassador_report_mail as mail
    import app.services.engagement_campaigns as campaigns
    import app.services.team_workspace as team

    monkeypatch.setattr(team, "capture_due", lambda db: {"queued": 0})
    monkeypatch.setattr(team, "capture_ticks", lambda db: {"queued": 0})
    monkeypatch.setattr(mail, "capture_due", lambda db: {"queued": 2})
    monkeypatch.setattr(campaigns, "enqueue_due", lambda db, campus_id=None: {"queued": 0})

    result = scheduled.send_scheduled_blasts.run(campus_id=None)
    assert result is not None
