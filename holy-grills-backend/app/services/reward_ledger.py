"""What rewards cost, and what they cost only when somebody collects them.

A Ṇ2,000 meal voucher that nobody redeems costs nothing. So the ledger records
two different things and never lets them be confused:

  commitment  what we promised — the ceiling, the number that describes the
              offer. Never reported as spend.
  actual      what left the building: an ingredient cooked, an HP point issued,
              a voucher redeemed.

Everything that answers "what did we spend" reads basis = 'actual'. Reading
commitments as spend is how a reward programme looks unaffordable in a month
where nobody collected anything, and how a real overspend hides in plain sight
in a month where everybody did.

Capture is automatic and lives in the database (triggers on free_side_credits,
order_items, hp_transactions, ambassador_meal_discounts), so nothing depends on
a job remembering to run. This module is the reading side plus a manual route
for the cases nobody can infer — a one-off team reward, an appreciation grant
decided in a meeting. Those are always origin = 'manual' and always carry the
person who approved them.

A ledger failure never breaks a checkout: the database triggers warn and get out
of the way, and nothing here is called from the order path.
"""
from datetime import datetime, timezone
import math
from flask import current_app

from app.messages import MSG
from app.db import get_db
from app.services.tier_service import (  # noqa: F401  (re-exported for callers)
    DEFAULT_TIER_PERKS,
)
from app.utils.logger import get_logger

logger = get_logger(__name__)

CATEGORIES = ("hp", "free_side", "meal_discount")
BASES = ("commitment", "actual")
RECIPIENT_KINDS = ("customer", "ambassador", "team_member", "other")


class LedgerError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------------------
# HP cost
# ---------------------------------------------------------------------------
def hp_rate(db) -> float:
    """The internal naira cost of one HP point (system setting, default 0.185)."""
    from app.utils.settings import get_validated_setting
    try:
        value = get_validated_setting(db, "hp_internal_cost_naira", default=0.185,
                                      minimum=0, maximum=1000)
    except Exception:
        logger.warning("hp_internal_cost_naira unreadable — using 0.185", exc_info=True)
        return 0.185
    return float(value)


def hp_cost(db, points: int) -> float:
    return round(float(points or 0) * hp_rate(db), 2)


# ---------------------------------------------------------------------------
# Manual entries: the part that cannot be inferred
# ---------------------------------------------------------------------------
def record_manual(db, actor_id: str, *, category: str, recipient_id: str,
                  basis: str = "actual", amount: float = 0, hp: int = 0,
                  quantity: float = 0, note: str = "", campus_id: str = None,
                  metadata: dict = None) -> dict:
    """Record a reward a person decided on — a team reward, an appreciation
    grant. `origin` is always 'manual' and the approver is always stored."""
    if category not in CATEGORIES:
        raise LedgerError("Reward category must be hp, free_side or meal_discount.")
    if basis not in BASES:
        raise LedgerError("Reward basis must be commitment or actual.")
    try:
        amount = float(amount or 0)
        hp = int(hp or 0)
        quantity = float(quantity or 0)
    except (TypeError, ValueError, OverflowError):
        raise LedgerError("Reward amounts must be numbers.")
    if not all(math.isfinite(v) for v in (amount, hp, quantity)):
        raise LedgerError(MSG.REWARD_AMOUNTS_FINITE)
    if min(amount, hp, quantity) < 0:
        raise LedgerError("Reward amounts cannot be negative.")
    if basis == "actual" and hp > 0 and amount <= 0:
        amount = hp_cost(db, hp)

    params = {
        "p_category": category, "p_basis": basis, "p_recipient": recipient_id,
        "p_amount": amount, "p_hp": hp, "p_quantity": quantity,
        "p_unit_cost": (amount / quantity) if quantity else None,
        "p_reference_table": "manual", "p_reference_id": None,
        "p_label": (note or "")[:200] or None, "p_campus": campus_id,
        "p_origin": "manual", "p_actor": actor_id,
        "p_metadata": metadata or {},
    }
    result = db.rpc("hg_record_reward_expenditure", params)
    if not result:
        raise LedgerError("The reward ledger did not accept this entry.", status=503)
    return {"id": result, **{k: v for k, v in params.items() if k.startswith("p_") and k != "p_metadata"}}


# ---------------------------------------------------------------------------
# Reporting
# ---------------------------------------------------------------------------
def cost_report(db, month: str = None, campus_id: str = None) -> dict:
    """Issued / redeemed / cost / unredeemed for a month, from the database."""
    try:
        report = db.rpc("hg_reward_cost_report", {"p_month": month, "p_campus": campus_id})
    except Exception:
        logger.warning("reward cost report unavailable (has section 7 been applied?)",
                       exc_info=True)
        raise LedgerError("The reward ledger is not available yet.", status=503)
    report = report if isinstance(report, dict) else {}
    report.setdefault("month", month)
    # The number an accountant would call spend. Stated once here so no caller
    # has to remember which total is the honest one.
    report["spend_naira"] = report.get("actual_total_naira", 0)
    return report


def outstanding(db, campus_id: str = None, limit: int = 100) -> list[dict]:
    """Rewards handed out and not yet used — the liability nobody remembers.

    Read from the source tables rather than the ledger, so it stays true even if
    a ledger row was ever missed: an active meal discount still holding uses, or
    a credit with credits_remaining > 0 and a future expiry.
    """
    rows = []
    now = datetime.now(timezone.utc).isoformat()
    try:
        fields = "id,code,ambassador_id,max_meal_value,uses_remaining,expires_at,status"
        if campus_id:
            fields += ",owner:profiles!ambassador_id!inner(campus_id)"
        query = db.table("ambassador_meal_discounts").select(fields).eq("status", "active").gt("uses_remaining", 0)
        query = query.or_(f"expires_at.is.null,expires_at.gt.{now}")
        if campus_id:
            query = query.eq("owner.campus_id", campus_id)
        discounts = query.execute() or []
    except Exception:
        logger.warning("outstanding meal discounts unavailable", exc_info=True)
        raise LedgerError(MSG.REWARD_REPORT_UNAVAILABLE, status=503)
    for d in discounts:
        rows.append({
            "kind": "meal_discount", "reference_id": d.get("id"),
            "recipient_id": d.get("ambassador_id"), "label": d.get("code"),
            "units": d.get("uses_remaining") or 0,
            "committed_naira": round(float(d.get("max_meal_value") or 0)
                                     * float(d.get("uses_remaining") or 0), 2),
            "expires_at": d.get("expires_at"),
        })

    try:
        fields = "id,user_id,credits_remaining,source,expires_at,campus_id"
        def credit_query():
            return (db.table("free_side_credits").select(fields)
                    .gt("credits_remaining", 0)
                    .or_(f"expires_at.is.null,expires_at.gt.{now}"))
        if campus_id:
            # Explicit grant campus wins; legacy unscoped grants follow their
            # owner. Separate queries avoid cross-relation OR expressions.
            credits = credit_query().eq("campus_id", campus_id).execute() or []
            legacy = (db.table("free_side_credits")
                      .select(fields + ",owner:profiles!user_id!inner(campus_id)")
                      .gt("credits_remaining", 0)
                      .or_(f"expires_at.is.null,expires_at.gt.{now}")
                      .is_("campus_id", "null").eq("owner.campus_id", campus_id)
                      .execute()) or []
            credits += legacy
        else:
            credits = credit_query().execute() or []
    except Exception:
        logger.warning("outstanding free side credits unavailable", exc_info=True)
        raise LedgerError(MSG.REWARD_REPORT_UNAVAILABLE, status=503)
    for c in credits:
        rows.append({
            "kind": "free_side", "reference_id": c.get("id"),
            "recipient_id": c.get("user_id"), "label": c.get("source"),
            "units": c.get("credits_remaining") or 0,
            # Costed at ingredient cost at issue time; unknown here, so 0 rather
            # than an invented number.
            "committed_naira": 0,
            "expires_at": c.get("expires_at"),
        })

    rows.sort(key=lambda r: (-float(r["committed_naira"] or 0), str(r["label"] or "")))
    return rows[:limit]


def pending_ingredient_costs(db, limit: int = 200, campus_id: str = None) -> list[dict]:
    """Free sides with no ingredient cost. Shown as a gap on the admin screen.

    Until these are filled in, the free-side cost report understates real cost —
    which is exactly why it is reported rather than defaulted to zero.
    """
    try:
        query = db.table("free_side_items").select("id,name,campus_id,is_active,ingredient_cost")
        if campus_id:
            query = query.or_(f"campus_id.eq.{campus_id},campus_id.is.null")
        rows = query.order("name").execute() or []
    except Exception:
        logger.warning("free side catalogue unavailable", exc_info=True)
        raise LedgerError(MSG.REWARD_REPORT_UNAVAILABLE, status=503)
    return [r for r in rows if r.get("ingredient_cost") in (None, "")][:limit]


def ledger_entries(db, month: str = None, category: str = None,
                   recipient_id: str = None, limit: int = 200, campus_id: str = None) -> list[dict]:
    """The rows themselves, newest first, for a downloadable trail."""
    try:
        q = db.table("hg_reward_expenditure").select("*")
        if campus_id:
            q = q.eq("campus_id", campus_id)
        if month:
            q = q.eq("month", month)
        if category:
            q = q.eq("category", category)
        if recipient_id:
            q = q.eq("recipient_id", recipient_id)
        rows = q.order("created_at", ascending=False).limit(max(1, min(int(limit), 1000))).execute() or []
        return rows
    except Exception:
        logger.warning("reward ledger entries unavailable (has section 7 been applied?)",
                       exc_info=True)
        raise LedgerError(MSG.REWARD_REPORT_UNAVAILABLE, status=503)
