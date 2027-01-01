"""
Notification Service — dispatches in-app, email, and push notifications.
All notification records written to the notifications table.
Throttling via notification_log (configured daily cap and same-type gap).
Email and push dispatch via OneSignal (fire-and-forget, never raises).
"""

import os
import time
import uuid
import threading
from urllib.parse import urljoin, urlsplit
import requests as http_requests
from datetime import datetime, timezone, timedelta
from app.utils.notification_brand import push_heading
from app.constants import APP_TAGLINE_DEFAULT
from app.db import get_db, get_user_client, SupabaseError
from app.services.notification_preferences import effective_preferences, permitted_channels, REQUEST_TYPES
from flask import current_app
from app.utils.logger import get_logger
from app.utils.retry import with_retry

logger = get_logger(__name__)


@with_retry(max_attempts=3, backoff=0.5)
def _onesignal_post(url: str, headers: dict, payload: dict) -> "http_requests.Response":
    return http_requests.post(url, headers=headers, json=payload, timeout=10)


def _onesignal_email_post(url: str, headers: dict, payload: dict):
    """One email attempt; uncertain outcomes must not be retried implicitly."""
    return http_requests.post(url, headers=headers, json=payload, timeout=10)


_ONESIGNAL_BASE = os.environ.get("ONESIGNAL_BASE_URL", "https://api.onesignal.com")

# Critical notification types — operational / transactional: never throttled.
# Everything else is subject to the 6-hour same-type gap and daily cap.
_CRITICAL_NOTIF_TYPES = frozenset({
    'delivery_pass_paid', 'delivery_pass_credited', 'delivery_pass_refunded', 'delivery_pass_attention',
    # Order
    "order_placed", "order_confirmed", "order_preparing", "order_ready", "order_assigned",
    "order_out_for_delivery", "order_delivered", "order_delivery_attempted",
    "order_cancelled", "order_cancelled_user", "order_cancelled_admin",
    "order_refunded", "order_unclaimed", "order_moved_up", "order_scheduled_deferred", "gift_campaign_granted",
    "order_thank_you", "satisfaction_check", "reengagement_nudge",
    "event_ticket_refunded",
    # HP
    "hp_earned", "hp_unlocked", "hp_decay_applied", "hp_transfer_recipient", "hp_admin_grant",
    # Tier
    "tier_upgrade", "tier_downgrade", "tier_grace_period",
    # Wallet
    "wallet_funded", "wallet_funded_card", "wallet_funded_bank", "wallet_auto_funding_attention", "wallet_transfer_sent", "wallet_transfer_received",
    # Marketplace
    "marketplace_purchase", "marketplace_purchase_status",
    "marketplace_code_replaced", "marketplace_report_update",
    # Referrals
    "referral_completed", "referral_milestone", "referral_signup",
    # Squads
    "squad_hp_share",
    # Rewards
    "birthday_bonus", "graduation_hp", "hall_of_fame", "prize_fulfilment_update",
    "membership_anniversary", "order_lock_redeemed",
    "flash_sale_redeemed", "exclusive_spin_won",
    "free_side_credits_granted", "exclusive_spin_granted", "ambassador_grant_issued",
    "catering_request", "marketplace_request", "admin_catering_request", "admin_vendor_request", "vendor_request_submitted",
    # Milestones / badges: several can be awarded in one go (e.g. referral 5 and 10), each must arrive
    "milestone_achieved",
    # Streaks
    "first_order_gift", "checkin_streak_week", "order_streak",
    "checkin_reclaimed",
    # Account / security
    "password_changed", "password_reset", "email_verification",
    "account_deleted", "account_deactivated", "account_reactivated",
})


def _get_throttle_settings(db) -> tuple:
    """
    Read notification throttle settings from system_settings.
    Both values are admin-editable without a code deploy.

    Keys:
      notification_gap_minutes  — minimum minutes between same-type notifications
                                  per user (default 30)
      notification_daily_cap    — max non-critical notifications per user per day
                                  (default 20)

    Fails silently and returns safe defaults if the table is unreachable.
    """
    try:
        from flask import current_app
        gap_minutes = current_app.config.get("NOTIFICATION_GAP_MINUTES", 30)
        daily_cap = current_app.config.get("NOTIFICATION_DAILY_CAP", 20)
    except Exception:
        gap_minutes = int(os.environ.get("NOTIFICATION_GAP_MINUTES", 30))
        daily_cap = int(os.environ.get("NOTIFICATION_DAILY_CAP", 20))
    try:
        rows = (
            db.table("system_settings")
            .select("key,value")
            .in_("key", ["notification_gap_minutes", "notification_daily_cap"])
            .execute()
        ) or []
        for row in rows:
            k = row.get("key")
            v = row.get("value")
            if not v:
                continue
            if k == "notification_gap_minutes":
                gap_minutes = max(1, int(v))
            elif k == "notification_daily_cap":
                daily_cap = max(1, int(v))
    except Exception:
        pass
    return gap_minutes, daily_cap


def _is_throttled(db, user_id: str, notif_type: str) -> bool:
    """
    Returns True if the notification should be suppressed by throttle rules.
    Rules (applied only to non-critical types):
      1. Same-type gap: same type not sent to this user within notification_gap_minutes
         (admin-configurable via system_settings, default 30 min).
      2. Daily cap: total non-critical notifications logged today < notification_daily_cap
         (admin-configurable via system_settings, default 20).
    Fails open on any DB error (returns False so the notification is still sent).
    """
    if notif_type in _CRITICAL_NOTIF_TYPES:
        return False
    try:
        gap_minutes, daily_cap = _get_throttle_settings(db)
        now = datetime.now(timezone.utc)
        gap_ago = (now - timedelta(minutes=gap_minutes)).isoformat()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

        # 1. Same-type gap
        recent = (
            db.table("notification_log")
            .select("id")
            .eq("user_id", user_id)
            .eq("type", notif_type)
            .gte("sent_at", gap_ago)
            .limit(1)
            .execute()
        )
        if recent:
            return True

        # 2. Daily cap (non-critical types only — critical types are exempt from the cap itself,
        # and must also be excluded from occupying its budget)
        today_count = (
            db.table("notification_log")
            .select("id")
            .eq("user_id", user_id)
            .not_.in_("type", list(_CRITICAL_NOTIF_TYPES))
            .gte("sent_at", today_start)
            .execute()
        )
        if len(today_count or []) >= daily_cap:
            return True

        return False
    except Exception:
        return False  # fail open — when in doubt, send


def _log_notification(db, user_id: str, notif_type: str) -> None:
    """Write one row to notification_log for throttle tracking. Never raises."""
    try:
        db.table("notification_log").insert({
            "user_id": user_id,
            "type": notif_type,
            "sent_at": datetime.now(timezone.utc).isoformat(),
        })
    except Exception:
        pass


def get_notification_channels(notif_type: str, extra: list = None) -> list:
    """
    Return the canonical channel list for a given notification type.
    Rule: push + in_app always together. Email only for types in EMAIL_TYPES.
    extra: optional additional channels to merge in (e.g. ["email"]).

    EMAIL_TYPES (30) — updated per spec:
      - Removed: wallet_withdrawal_submitted/approved/rejected (withdrawals removed entirely)
      - Removed: order_lock_redeemed_discount/hp (in-app + push only)
      - Renamed: hp_transfer_received → hp_transfer_recipient
      - Renamed: hp_decay → hp_decay_applied
      - Renamed: tier_dropped → tier_downgrade
    """
    EMAIL_TYPES = {
        'delivery_pass_paid', 'delivery_pass_credited', 'delivery_pass_refunded', 'delivery_pass_attention',
        "abandoned_cart",
        # Order (7)
        "order_confirmed", "order_delivered", "order_refunded",
        "order_cancelled", "order_cancelled_user", "order_cancelled_admin",
        "scheduled_order_cancelled", "order_moved_up", "order_scheduled_deferred",
        # Guest (1)
        "guest_order_claimed",
        # Wallet (2) — withdrawal types removed entirely
        "wallet_funded_card", "wallet_funded_bank", "wallet_auto_funding_attention", "wallet_transfer_sent", "wallet_transfer_received",
        # HP (6)
        "hp_gift_received", "hp_transfer_recipient",
        "hp_decay_applied", "hp_decay_warning",
        "winback_70", "winback_95", "winback_118",
        # Tier (3)
        "tier_upgrade", "tier_grace_period", "tier_downgrade",
        # Account (8)
        "graduation_declared", "birthday_bonus",
        "password_changed", "password_reset", "email_verification",
        "account_deleted", "account_deactivated", "account_reactivated",
        # Events & Marketplace (3)
        "event_registered", "marketplace_purchase", "reward_fulfilled",
        # Squad (1)
        "squad_member_invite",
    }
    channels = ["push", "in_app"]
    if notif_type in EMAIL_TYPES or (extra and "email" in extra):
        channels = ["push", "in_app", "email"]
    return channels


def _fetch_user_name(user_id: str) -> str:
    """
    Look up a user's full_name from the profiles table.
    Returns the name string, or empty string on any failure.
    Never raises.
    """
    try:
        from app.utils.email import get_user_email_and_name
        _, name = get_user_email_and_name(user_id)
        return name or ""
    except Exception:
        return ""



# Where a notification opens, by type, when the caller did not say. Most
# callers pass template_data and nothing else, so without this every in-app row
# and every push was a dead end. A caller's explicit action_url always wins.
#
# Order matters: the first prefix that matches wins, so `squad_order_ready`
# (an order) is listed before `squad_` (the squad page), and `order_streak` /
# `order_lock*` before `order_`.
_ACTION_URL_PREFIXES = (
    ("delivery_pass_", "/wallet?delivery_pass=manage"),
    ("admin_hof_induction", "/admin?section=leaderboard"),
    ("low_inventory", "/admin?section=store"),
    ("low_stock_ingredient", "/admin?section=store"),
    ("menu_item_sold_out", "/admin?section=menu"),
    ("webhook_failure", "/admin?section=webhooks"),
    ("system_alert", "/admin?section=webhooks"),
    ("gift_granted", "/kitchen"),
    ("gift_rider_assigned", "/orders/{order_id}"),
    ("gift_returned", "/rewards"),
    ("gift_campaign", "/rewards"),
    ("first_order_gift", "/rewards"),
    ("ambassador_grant", "/rewards"),
    # Reward engine: the ladder and the consistency backlog both live on the
    # ambassador staff screens. A notification with no destination is a dead end.
    ("ambassador_promo_reminder", "/admin?section=ambassadors"),
    ("ambassador_score_summary", "/admin?section=ambassadors"),
    ("graduation_hp", "/rewards"),
    ("membership_anniversary", "/rewards"),
    ("milestone_", "/rewards"),
    ("multiplier_", "/rewards"),
    ("new_reward", "/rewards"),
    ("streak_cycle", "/streak"),
    ("catering_request", "/admin?section=catering"),
    ("admin_catering_request", "/admin?section=catering"),
    ("marketplace_request", "/admin?section=marketplace"),
    ("admin_vendor_request", "/admin?section=marketplace"),
    ("rider_", "/rider"),
    ("kitchen_", "/kitchen"),
    ("squad_order", "/orders/{order_id}"),
    ("guest_order", "/orders/{order_id}"),
    ("scheduled_order", "/orders/{order_id}"),
    ("order_streak", "/streak"),
    ("order_lock", "/order-locks"),
    ("order_", "/orders/{order_id}"),
    ("review_", "/orders/{order_id}"),
    ("share_", "/orders/{order_id}"),
    ("abandoned_cart", "/cart"),
    ("wallet_", "/wallet"),
    ("hp_transfer", "/rewards"),
    ("hp_gift", "/rewards"),
    ("hp_", "/rewards"),
    ("referral_", "/referrals"),
    ("reward_", "/rewards"),
    ("flash_sale_", "/rewards"),
    ("exclusive_spin", "/rewards"),
    ("free_side", "/rewards"),
    ("prize_fulfilment", "/rewards"),
    ("tier_", "/rewards"),
    ("birthday_", "/rewards"),
    ("winback_", "/rewards"),
    ("login_streak", "/streak"),
    ("checkin_", "/streak"),
    ("event_", "/events"),
    ("catering_", "/events"),
    ("vendor_", "/marketplace"),
    ("marketplace_", "/marketplace"),
    ("squad_", "/squads"),
    ("leaderboard", "/leaderboard"),
    ("hall_of_fame", "/hall-of-fame"),
    ("account_", "/profile"),
    ("welcome", "/profile"),
    ("email_verification", "/profile"),
    ("password_", "/profile"),
)


def default_action_url(notif_type: str, data: dict = None) -> str:
    """Path a notification should open, or None when the type has no page.

    A placeholder that the caller did not supply degrades to the section root
    (`/orders/{order_id}` -> `/orders`) rather than to a dead end.
    """
    data = data or {}
    for prefix, template in _ACTION_URL_PREFIXES:
        if not notif_type.startswith(prefix):
            continue
        try:
            return template.format(**data)
        except (KeyError, IndexError):
            return template.split("{", 1)[0].rstrip("/") or "/"
    return None


def send_notification(
    user_id: str,
    notif_type: str,
    title: str = None,
    body: str = None,
    template_data: dict = None,
    reference_id: str = None,
    reference_type: str = None,
    action_url: str = None,
    channels: list = None,
    urgency: str = None,
    metadata: dict = None,
    campus_id: str = None,
    email_provider: str = None,
    strict: bool = False,
) -> list:
    """
    Write notification record(s) for each channel and dispatch externally.

    Two calling modes (backward-compatible):

    1. Legacy — caller supplies pre-rendered strings:
          send_notification(user_id, "order_confirmed",
                            title="Order Confirmed!", body="Your order #X …")

    2. Template — caller supplies raw data; service renders via registry:
          send_notification(user_id, "order_confirmed",
                            template_data={"order_id": "abc123", "name": "Ada"})

       When template_data is supplied:
         - The template is looked up in NOTIFICATION_TEMPLATES.
         - Critical fields missing → notification skipped, [] returned (RUN 4.3).
         - Non-critical fields missing → fallback values applied (RUN 4.2).
         - If include_name=True and "name" is absent from template_data,
           the user's full_name is fetched from the profiles table (RUN 3).
         - channels_override from the template takes effect unless channels
           is explicitly passed by the caller.

    channels: list of 'in_app' | 'email' | 'push'
              Default is ["push", "in_app"]; email added per EMAIL_TYPES.
    urgency:  None (normal) | "high" — high urgency sets max priority on push
              and is stored in metadata so the frontend surfaces it prominently.
    metadata: optional dict merged into the notification's metadata field.
    """
    from app.services.notification_templates import (
        render_notification_template,
        get_include_name,
    )

    # ── Template rendering mode (RUN 2, 3, 4) ────────────────────────────────
    if template_data is not None:
        # Inject user name if the type is personalized and name not supplied
        td = dict(template_data)
        # Delivery notifications show readable local dates/hours while route
        # identifiers and persisted scheduling values remain unchanged.
        if notif_type in {'order_confirmed', 'order_scheduled_deferred', 'order_moved_up'}:
            for key in ('delivery_date', 'scheduled_date', 'target_date'):
                if td.get(key):
                    try:
                        day = datetime.fromisoformat(str(td[key])).date()
                        td[key] = f'{day:%a}, {day.day} {day:%b}'
                    except (ValueError, TypeError):
                        pass
            for key in ('delivery_window_start', 'delivery_window_end', 'deliv_start', 'deliv_end'):
                if td.get(key):
                    try:
                        hour, minute = map(int, str(td[key]).split(':')[:2])
                        if not (0 <= hour <= 23 and 0 <= minute <= 59):
                            continue
                        td[key] = f'{hour % 12 or 12}:{minute:02d} {"PM" if hour >= 12 else "AM"}'
                    except (ValueError, TypeError):
                        pass
        if get_include_name(notif_type) and "name" not in td:
            fetched_name = _fetch_user_name(user_id)
            td["name"] = fetched_name if fetched_name else "there"

        rendered = render_notification_template(notif_type, td)

        if rendered is None:
            # Critical field missing or type unknown — skip send (RUN 4.3/4.4)
            logger.error(
                "send_notification: skipping %s for user %s — template render returned None",
                notif_type, user_id,
            )
            return []

        title, body, _include_name, channels_override = rendered

        # Apply template channel override only when caller didn't specify channels
        if channels is None and channels_override is not None:
            channels = channels_override

    # Where a tap should land: callers may state it, the type otherwise decides.
    if not action_url:
        link_data = dict(template_data or {})
        if reference_type == "order" and reference_id:
            # Template copy uses a short display number; navigation must use
            # the full owned order UUID from the persisted reference.
            link_data["order_id"] = reference_id
        action_url = default_action_url(notif_type, link_data)

    # Guard: if neither mode supplied title/body, skip to avoid blank notifications
    if not title or not body:
        logger.error(
            "send_notification: skipping %s for user %s — title or body is empty",
            notif_type, user_id,
        )
        return []

    # Resolve {platform} and {currency} placeholders → APP_NAME / HP_CURRENCY_NAME from config
    try:
        _app_name = current_app.config.get("APP_NAME", os.environ.get("APP_NAME", "Holy Grills"))
        _currency = current_app.config.get("HP_CURRENCY_NAME", os.environ.get("HP_CURRENCY_NAME", "HP"))
    except RuntimeError:
        _app_name = os.environ.get("APP_NAME", "Holy Grills")
        _currency = os.environ.get("HP_CURRENCY_NAME", "HP")
    if "{platform}" in title:
        title = title.replace("{platform}", _app_name)
    if "{platform}" in body:
        body = body.replace("{platform}", _app_name)
    if "{currency}" in title:
        title = title.replace("{currency}", _currency)
    if "{currency}" in body:
        body = body.replace("{currency}", _currency)

    if channels is None:
        channels = get_notification_channels(notif_type)

    db = get_db()

    # Read both persisted controls for every category, including transactional
    # types. A read outage must not turn an opt-out into an external send.
    try:
        _profile = db.table("profiles").select("campus_id,push_enabled,email_notifications").eq("id",user_id).single().execute() or {}
        prefs = effective_preferences(db,user_id,_profile)
        channels = permitted_channels(notif_type,channels,prefs)
    except Exception:
        logger.exception("Notification preferences unavailable for %s; dispatch skipped",user_id)
        if strict:
            raise
        return []
    if not channels:
        return []

    # ── Throttle check (non-critical types only, fails open) ──────────────────
    if _is_throttled(db, user_id, notif_type):
        logger.debug(
            "send_notification: throttled %s to user %s (type=%s)",
            notif_type, user_id, notif_type,
        )
        return []

    records = []
    created_records = 0

    # Build merged metadata: internal fields + any caller-supplied extras
    merged_meta = {
        "reference_id": reference_id,
        "reference_type": reference_type,
        "urgency": urgency,
    }
    if metadata:
        merged_meta.update(metadata)

    # The recipient's own campus. The caller's campus (g.campus_id) is only a fallback: on public routes it is
    # None, and for a referrer / organiser it belongs to a different person than the one being notified.
    if campus_id is None:
        campus_id = _profile.get("campus_id")
    if campus_id is None:
        from flask import has_app_context, g
        if has_app_context():
            campus_id = getattr(g, 'campus_id', None)

    for channel in channels:
        record = {
            "user_id": user_id,
            "type": notif_type,
            "channel": channel,
            "title": title,
            "body": body,
            "action_url": action_url,
            "reference_id": reference_id,
            "metadata": merged_meta,
            "campus_id": campus_id,
        }
        if channel in ("email", "push"):
            record["metadata"] = {**merged_meta, "_dispatch_version": 1, "email_provider": email_provider}
        if ((notif_type == 'ambassador_promo_reminder' and reference_type == 'ambassador_promo_month' and reference_id)
                or (reference_type == 'delivery_pass' and reference_id)
                or (notif_type in REQUEST_TYPES and reference_id)
                or (notif_type == "ambassador_grant_issued" and reference_type == "ambassador_grant" and reference_id)
                or (notif_type == "event_ticket_refunded" and reference_type == "event_ticket_refund" and reference_id)
                or (notif_type in ("wallet_funded_card", "wallet_auto_funding_attention") and reference_type == "wallet_auto_funding" and reference_id)
                or (notif_type in ("wallet_transfer_sent", "wallet_transfer_received") and reference_type == "wallet_transfer" and reference_id)
                or (notif_type == "milestone_achieved" and reference_type == "milestone_completion" and reference_id)
                or (notif_type == "checkin_reclaimed" and reference_type == "streak_reclaim" and reference_id)
                or (notif_type in ("checkin_streak_week", "streak_cycle_failed") and reference_type == "login_week" and reference_id)
                or notif_type.startswith("blast_")):
            # Existing primary-key uniqueness serializes retries per recipient,
            # request and channel, without another ledger/index/table.
            record["id"] = str(uuid.uuid5(uuid.NAMESPACE_URL,
                f"holy-grills:request-notification:{user_id}:{notif_type}:{reference_type}:{reference_id}:{channel}"))
        if notif_type.startswith("blast_"):
            prior = db.table("notifications").select("id").eq("user_id", user_id).eq("type", notif_type).eq("channel", channel).limit(1).execute() or []
            if prior:
                continue
        if notif_type == 'ambassador_grant_issued' and reference_id and reference_type == 'ambassador_grant':
            # Adopt a pre-deployment/random-ID receipt instead of sending it again.
            prior = db.table('notifications').select('*').eq('user_id', user_id).eq(
                'type', notif_type).eq('reference_id', reference_id).eq('channel', channel).limit(1).execute() or []
            if prior:
                records.append(prior[0])
                continue
        try:
            result = db.table("notifications").insert(record)
            saved = result[0] if isinstance(result, list) else result
            records.append(saved)
            created_records += 1

            if channel == "email":
                # Extract rich content from metadata if present
                rich_content = {}
                if merged_meta.get("body_html"):
                    rich_content["body_html"] = merged_meta["body_html"]
                if merged_meta.get("images"):
                    rich_content["images"] = merged_meta["images"]
                if merged_meta.get("cta_blocks"):
                    rich_content["cta_blocks"] = merged_meta["cta_blocks"]
                
                # Pass blast_id for tracking if this is a blast
                blast_id_for_tracking = None
                if notif_type.startswith("blast_"):
                    blast_id_for_tracking = reference_id
                
                t = threading.Thread(
                    target=_dispatch_email_async,
                    args=(user_id, title, body, saved.get("id", ""), email_provider, rich_content if rich_content else None, blast_id_for_tracking),
                    daemon=True,
                )
                t.start()
            elif channel == "push":
                t = threading.Thread(
                    target=_dispatch_push_async,
                    args=(user_id, title, body, action_url, saved.get("id", ""), urgency, merged_meta.get("push_image")),
                    daemon=True,
                )
                t.start()
        except Exception as e:
            if record.get('id') and isinstance(e,SupabaseError) and str(e.details.get('code'))=='23505':
                existing=db.table('notifications').select('*').eq('id',record['id']).eq('user_id',user_id).single().execute()
                if existing:
                    records.append(existing)
                    continue  # Saved receipt replay never dispatches externally again.
            logger.error("Error saving %s notification for %s: %s", channel, user_id, e)
            if strict:
                raise

    # Log to notification_log for throttle tracking (one entry per send call,
    # regardless of how many channels were used).
    if created_records:
        _log_notification(db, user_id, notif_type)

    return records


def resolve_segment_user_ids(segment: dict, campus_id: str = None, db=None) -> set:
    """
    Resolve a segment filter dict (see send_blast's docstring for supported
    keys) into a set of matching user_ids. Extracted from send_blast so both
    manual blasts and the automated scheduled_notifications evaluator
    share one implementation instead of diverging.
    """
    from datetime import timedelta
    if db is None:
        db = get_db()  # the scheduled-task caller has no request/user JWT to scope with

    from app.services.blast_contracts import validate_segment
    segment = validate_segment(segment or {})

    # ── Step 1: DB-level filters on profiles ────────────────────────────────
    profiles_q = (
        db.table("profiles")
        .select(
            "id,role,department,faculty,academic_level,"
            "hp_balance,last_seen_at,graduation_claimed,"
            "current_tier_id"
        )
        .eq("is_active", True)
    )

    if campus_id and campus_id != "all":
        profiles_q = profiles_q.eq("campus_id", campus_id)

    if segment.get("role") and segment["role"] != "all":
        profiles_q = profiles_q.eq("role", segment["role"])

    if segment.get("department") and segment["department"] != "all":
        profiles_q = profiles_q.eq("department", segment["department"])

    if segment.get("faculty") and segment["faculty"] != "all":
        profiles_q = profiles_q.eq("faculty", segment["faculty"])

    if segment.get("level") and str(segment["level"]) != "all":
        profiles_q = profiles_q.eq("academic_level", str(segment["level"]))

    if segment.get("level_department") and segment["level_department"] != "all":
        try:
            _lvl, _dept = str(segment["level_department"]).split(":", 1)
            profiles_q = (
                profiles_q
                .eq("academic_level", _lvl.strip())
                .eq("department", _dept.strip())
            )
        except ValueError as exc:
            logger.warning("segment: unparseable level_department %r — the segment may reach the wrong audience: %s",
                            segment.get("level_department"), exc)

    # Tier filter: resolve slug to tier ID first
    if segment.get("tier") and segment["tier"] != "all":
        tier_row = (
            db.table("hp_tiers")
            .select("id")
            .eq("slug", segment["tier"].lower())
            .single()
            .execute()
        )
        if not tier_row:
            return set()
        profiles_q = profiles_q.eq("current_tier_id", tier_row["id"])

    if segment.get('user_ids'):
        profiles_q = profiles_q.in_('id', segment['user_ids'])
    def _read_all(query):
        rows, offset = [], 0
        while True:
            page = query.offset(offset).limit(500).execute() or []
            rows.extend(page)
            if len(page)<500:return rows
            offset+=len(page)

    def _related(table, fields, key, ids, refine=lambda q:q):
        rows=[]
        ordered=sorted(ids)
        for start in range(0,len(ordered),100):
            query=refine(db.table(table).select(fields).in_(key,ordered[start:start+100])).order('id')
            rows.extend(_read_all(query))
        return rows

    profiles = _read_all(profiles_q.order('id'))

    # ── Step 2: In-Python filters (require cross-table lookups) ─────────────
    user_ids: set = {p["id"] for p in profiles}

    def _shrink(keep_ids: set):
        """Intersect user_ids with keep_ids, rebuilding profiles list."""
        nonlocal profiles, user_ids
        user_ids &= keep_ids
        profiles = [p for p in profiles if p["id"] in user_ids]

    # HP balance bands
    hp_filter = segment.get("hp_balance")
    if hp_filter and hp_filter != "all":
        def _hp_ok(p):
            bal = int(p.get("hp_balance") or 0)
            if hp_filter == "low":    return bal < 100
            if hp_filter == "medium": return 100 <= bal <= 500
            if hp_filter == "high":   return bal > 500
            return True
        profiles = [p for p in profiles if _hp_ok(p)]
        user_ids = {p["id"] for p in profiles}

    # Pending HP — check hp_transactions with status='pending'
    if segment.get("has_pending_hp") is not None and user_ids:
        want = bool(segment["has_pending_hp"])
        pending_rows = _related('hp_transactions','user_id,amount','user_id',user_ids,lambda q:q.eq('status','pending'))
        # Aggregate pending HP per user
        pending_agg = {}
        for r in pending_rows:
            uid = r["user_id"]
            pending_agg[uid] = pending_agg.get(uid, 0) + r.get("amount", 0)
        pending_uids = {uid for uid, amt in pending_agg.items() if amt > 0}
        _shrink(pending_uids if want else user_ids - pending_uids)

    # Has graduated — real column is graduation_claimed on profiles
    if segment.get("has_graduated") is not None:
        want = bool(segment["has_graduated"])
        profiles = [p for p in profiles if bool(p.get("graduation_claimed")) == want]
        user_ids = {p["id"] for p in profiles}

    # Last login window
    last_login_days = segment.get("last_login_days")
    if last_login_days and str(last_login_days) != "any" and user_ids:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=int(last_login_days))).isoformat()
        # Real column on profiles is last_seen_at (confirmed against live DB)
        profiles = [
            p for p in profiles
            if p.get("last_seen_at") and str(p["last_seen_at"]) >= cutoff
        ]
        user_ids = {p["id"] for p in profiles}

    # Last order window
    last_order_days = segment.get("last_order_days")
    if last_order_days and str(last_order_days) != "any" and user_ids:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=int(last_order_days))).isoformat()
        recent_uids = {r['user_id'] for r in _related('orders','user_id','user_id',user_ids,lambda q:q.gte('created_at',cutoff))}
        _shrink(recent_uids)

    # Has an order currently in progress right now -- distinct from last_order_days (recency) and
    # total_orders (lifetime count). Mirrors orders.py's own /active endpoint's definition of "active"
    # exactly (TERMINAL = delivered/cancelled/refunded), so a blast segment agrees with what the app
    # itself shows the user as their "active order".
    has_active_order = segment.get("has_active_order")
    if has_active_order is not None and user_ids:
        want = bool(has_active_order)
        TERMINAL = ["delivered", "cancelled", "refunded"]
        active_uids = {r['user_id'] for r in _related('orders','user_id','user_id',user_ids,lambda q:q.not_.in_('status',TERMINAL))}
        _shrink(active_uids if want else user_ids - active_uids)

    if segment.get('has_cart') is not None and user_ids:
        carts = _related('cart_items','user_id','user_id',user_ids)
        cart_uids={row['user_id'] for row in carts}
        _shrink(cart_uids if segment['has_cart'] else user_ids-cart_uids)

    # Total orders band
    total_orders_filter = segment.get("total_orders")
    if total_orders_filter and str(total_orders_filter) != "any" and user_ids:
        order_rows = _related('orders','user_id','user_id',user_ids)
        counts: dict = {}
        for r in order_rows:
            uid = r["user_id"]
            counts[uid] = counts.get(uid, 0) + 1

        def _count_ok(uid):
            n = counts.get(uid, 0)
            if total_orders_filter == "0":    return n == 0
            if total_orders_filter == "1-5":  return 1 <= n <= 5
            if total_orders_filter == "6-20": return 6 <= n <= 20
            if total_orders_filter == "20+":  return n > 20
            return True

        _shrink({uid for uid in user_ids if _count_ok(uid)})

    # Has referral
    if segment.get("has_referral") is not None and user_ids:
        want = bool(segment["has_referral"])
        ref_uids = {r['referrer_id'] for r in _related('referrals','referrer_id','referrer_id',user_ids)}
        _shrink(ref_uids if want else user_ids - ref_uids)

    # Has squad order — no squad_orders table; squad orders are in orders where is_squad_order=True
    # organizer = orders.user_id
    if segment.get("has_squad_order") is not None and user_ids:
        want = bool(segment["has_squad_order"])
        squad_uids = {r['user_id'] for r in _related('orders','user_id','user_id',user_ids,lambda q:q.eq('is_squad_order',True))}
        _shrink(squad_uids if want else user_ids - squad_uids)

    # Has reviewed — real table is order_reviews (no reviews table in live DB)
    if segment.get("has_reviewed") is not None and user_ids:
        want = bool(segment["has_reviewed"])
        rev_uids = {r['user_id'] for r in _related('order_reviews','user_id','user_id',user_ids)}
        _shrink(rev_uids if want else user_ids - rev_uids)

    # Has shared — real table is order_share_events (no social_shares table)
    if segment.get("has_shared") is not None and user_ids:
        want = bool(segment["has_shared"])
        share_uids = {r['user_id'] for r in _related('order_share_events','user_id','user_id',user_ids)}
        _shrink(share_uids if want else user_ids - share_uids)

    # Event attendance band
    # event_checkins has no user_id — join through event_tickets (ticket_id → user_id)
    event_attendance = segment.get("event_attendance")
    if event_attendance and str(event_attendance) != "any" and user_ids:
        # Step A: get ticket_id → user_id for users in our set
        ticket_rows = _related('event_tickets','id,user_id','user_id',user_ids)
        ticket_to_user = {r["id"]: r["user_id"] for r in ticket_rows}
        # Step B: count check-ins per user via ticket ownership
        checkin_rows = _related('event_checkins','ticket_id','ticket_id',set(ticket_to_user))
        att: dict = {}
        for r in checkin_rows:
            uid = ticket_to_user.get(r["ticket_id"])
            if uid:
                att[uid] = att.get(uid, 0) + 1

        def _att_ok(uid):
            n = att.get(uid, 0)
            if event_attendance == "0":   return n == 0
            if event_attendance == "1-2": return 1 <= n <= 2
            if event_attendance == "3+":  return n >= 3
            return True

        _shrink({uid for uid in user_ids if _att_ok(uid)})

    return user_ids


def send_blast(blast_id: str) -> dict:
    """
    Send a notification blast to a segment of users.

    Supported segment keys (all optional, combinable):
      tier               — tier slug: "ember"|"flame"|"blaze"|"holy"|"all"
      role               — "student"|"admin"|"kitchen"|"rider"|"all"
      department         — exact department name or "all"
      faculty            — faculty name or "all"
      has_pending_hp     — bool: True = has pending HP > 0
      hp_balance         — "low" (<100 HP) | "medium" (100–500) | "high" (>500)
      last_login_days    — int: users who logged in within last N days (or "any")
      last_order_days    — int: users who placed an order within last N days (or "any")
      has_active_order   — bool: True = user has an order currently in progress (mirrors
                           orders.py's own /active endpoint: not delivered/cancelled/refunded)
      total_orders       — "0"|"1-5"|"6-20"|"20+"
      has_referral       — bool: True = user has at least one referral
      has_squad_order    — bool: True = user has at least one squad order
      has_reviewed       — bool: True = user has left at least one review
      has_shared         — bool: True = user has at least one social share
      event_attendance   — "0"|"1-2"|"3+"
      has_graduated      — bool: True = user has graduated
      level_department   — "LEVEL:DEPT" e.g. "200:Computer Science"
      level              — academic level e.g. "200"

    Title/body may use {name} — it is substituted with the recipient's first name.
    """
    db = get_db()
    blast = db.table("notification_blasts").select("*").eq("id", blast_id).single().execute()
    if not blast:
        raise ValueError("Blast not found")

    from app.services.blast_contracts import rich_fields
    rich, _ = rich_fields({**blast, 'body_html':blast.get('body_html') or '', 'push_image':blast.get('push_image') or ''})

    # Only a blast that is waiting to go out can be sent (scheduled = cron, pending = immediate send from the route).
    metadata = dict(blast.get("metadata") or {})
    now = datetime.now(timezone.utc)
    previous_token = metadata.get("worker_token")
    if blast.get("status") == "sending":
        claimed_at = metadata.get("worker_claimed_at") or blast.get("created_at")
        try:
            claimed_at = datetime.fromisoformat(claimed_at.replace("Z", "+00:00"))
            if now - claimed_at < timedelta(minutes=15):
                return {"sent_to": 0, "skipped": "worker lease active"}
        except (AttributeError, TypeError, ValueError):
            return {"sent_to": 0, "skipped": "invalid worker lease"}
    elif blast.get("status") not in ("scheduled", "pending", "failed"):
        return {"sent_to": 0, "skipped": "not in a sendable state"}
    if blast.get("status") == "scheduled" and blast.get("scheduled_at"):
        if datetime.fromisoformat(blast["scheduled_at"].replace("Z", "+00:00")) > now:
            return {"sent_to": 0, "skipped": "not due"}

    segment = blast.get("segment") or {}
    campus_id = segment.get("campus_id") or segment.get("campus") or blast.get("campus_id")
    user_ids = resolve_segment_user_ids(segment, campus_id=campus_id, db=db)
    if isinstance(metadata.get("recipient_ids"), list):
        user_ids &= set(metadata["recipient_ids"])
    token = str(uuid.uuid4())
    metadata.update({"recipient_ids": sorted(user_ids), "recipient_count": len(user_ids), "worker_token": token, "worker_claimed_at": now.isoformat()})

    # Claim the blast atomically before sending. The update only matches while the status is still what we read,
    # so of two runs racing on the same blast (two cron jobs, or a manual re-trigger during a scheduled run)
    # exactly one gets a row back and the other stops here instead of notifying every recipient twice.
    claimed = (
        db.table("notification_blasts")
        .eq("id", blast_id)
        .eq("status", blast.get("status"))
        .eq("metadata->>worker_token", previous_token)
        .update({"status": "sending", "metadata": metadata})
    )
    if not claimed:
        return {"sent_to": 0, "skipped": "already claimed by another run"}

    # ── Step 3: Send — personalise {name} if present in title/body ──────────
    channels = blast.get("channels", ["in_app"])
    title_tpl = blast.get("title", "")
    body_tpl = blast.get("body", "")
    body_html_tpl = rich.get('body_html', '')
    images = rich.get('images', [])
    cta_blocks = rich.get('cta_blocks', [])
    push_image = rich.get('push_image', '')
    has_name = "{name}" in title_tpl or "{name}" in body_tpl or "{name}" in body_html_tpl
    count = 0

    try:
        for uid in sorted(user_ids):
            notif_title = title_tpl
            notif_body = body_tpl
            notif_body_html = body_html_tpl
            if has_name:
                full_name = _fetch_user_name(uid)
                first = (full_name or "").split()[0] if full_name else "there"
                notif_title = title_tpl.replace("{name}", first)
                notif_body = body_tpl.replace("{name}", first)
                import html as _html
                notif_body_html = body_html_tpl.replace("{name}", _html.escape(first))
            
            # Pass rich content through metadata
            rich_metadata = {}
            if notif_body_html:
                rich_metadata["body_html"] = notif_body_html
            if images:
                rich_metadata["images"] = images
            if cta_blocks:
                rich_metadata["cta_blocks"] = cta_blocks
            if push_image:
                rich_metadata["push_image"] = push_image
            
            send_notification(
                user_id=uid,
                notif_type=f"blast_{blast_id}",
                title=notif_title,
                body=notif_body,
                channels=channels,
                email_provider=get_email_provider(scope="blast", override=blast.get("email_provider")),
                action_url=blast.get("action_url"),
                reference_id=blast_id,
                reference_type="notification_blast",
                metadata=rich_metadata,
                strict=True,
            )
            count += 1
            metadata["processed_count"] = count
            if not db.table("notification_blasts").eq("id", blast_id).eq("status", "sending").eq("metadata->>worker_token", token).update({"metadata": metadata}):
                return {"sent_to": count, "skipped": "worker lease lost"}
    except Exception:
        # Do not leave the blast stuck in 'sending'; do not put it back to 'scheduled' either (that would resend
        # to everyone already notified). 'failed' makes it visible and needs an explicit decision.
        try:
            db.table("notification_blasts").eq("id", blast_id).eq("metadata->>worker_token", token).update({"status": "failed"})
        except Exception as ue:
            logger.error("send_blast: could not mark blast %s failed: %s", blast_id, ue)
        raise

    records = db.table("notifications").select("id").eq("type", f"blast_{blast_id}").execute() or []
    metadata["notification_records"] = len(records)
    db.table("notification_blasts").eq("id", blast_id).eq("status", "sending").eq("metadata->>worker_token", token).update({"status": "sent", "metadata": metadata})
    # Delivery truth (provider accepted / rejected / delivered to nobody) is written
    # by the channel threads into notification_deliveries; fold it back onto the blast.
    _record_blast_delivery_summary(blast_id, token)
    return {"sent_to": count}


def summarize_blast_deliveries(blast_id: str) -> dict:
    """Count what actually left the building for one blast, per channel and provider."""
    db = get_db()
    rows = (db.table("notification_deliveries")
            .select("channel,status,provider").eq("blast_id", blast_id).execute() or [])
    summary = {}
    for row in rows:
        channel = row.get("channel") or "unknown"
        bucket = summary.setdefault(channel, {"sent": 0, "failed": 0, "skipped": 0, "other": 0,
                                              "sent_by": {}})
        status = str(row.get("status") or "other")
        bucket[status if status in bucket else "other"] += 1
        if status == "sent":
            provider = row.get("provider") or "unknown"
            bucket["sent_by"][provider] = bucket["sent_by"].get(provider, 0) + 1
    return summary


def _record_blast_delivery_summary(blast_id: str, token: str, delay: float = 20.0):
    """After dispatch, record the real per-channel outcome on the blast.

    Emails go out on their own threads, so the counts are only meaningful once they
    have had time to finish. `status` stays "sent" (the blast *was* dispatched — push
    and in-app may well have worked); `metadata.dispatch` carries the truth about
    each channel so the panel can show "12 emails failed" instead of a green tick.
    """
    def run():
        try:
            time.sleep(delay)
            summary = summarize_blast_deliveries(blast_id)
            db = get_db()
            row = db.table("notification_blasts").select("metadata").eq("id", blast_id).single().execute() or {}
            metadata = dict(row.get("metadata") or {})
            metadata["dispatch"] = {**summary, "recorded_at": datetime.now(timezone.utc).isoformat()}
            email_stats = summary.get("email") or {}
            if email_stats.get("sent", 0) == 0 and email_stats.get("failed", 0) > 0:
                metadata["email_delivery_failed"] = True
                logger.error("blast %s: %s email(s) failed and none were delivered — "
                             "check the email provider configuration and today's send counters",
                             blast_id, email_stats.get("failed"))
            (db.table("notification_blasts").eq("id", blast_id)
             .update({"metadata": metadata}).execute())
        except Exception as exc:                                  # noqa: BLE001
            logger.warning("blast %s: delivery summary unavailable: %s", blast_id, exc)
    threading.Thread(target=run, daemon=True).start()


def mark_read(notification_id: str, user_id: str) -> dict | None:
    """Mark one of the user's own notifications read. Returns None when no such notification exists for this user."""
    db = get_user_client()
    updated = (
        db.table("notifications")
        .eq("id", notification_id)
        .eq("user_id", user_id)
        .update({"read_at": datetime.now(timezone.utc).isoformat()})
    )
    if not updated:
        return None
    return updated[0] if isinstance(updated, list) else updated


# ─────────────────────────────────────────────────────────────────────────────
# External dispatch helpers — fire-and-forget, never raise
# ─────────────────────────────────────────────────────────────────────────────

def _get_onesignal_creds() -> tuple:
    """Return (app_id, api_key) from env. Returns ('','') if not configured."""
    app_id = os.environ.get("ONESIGNAL_APP_ID", "")
    api_key = os.environ.get("ONESIGNAL_API_KEY", "")
    return app_id, api_key


def get_email_provider(scope: str = "transactional", override: str = None) -> str:
    """
    Resolve which email provider to use: 'resend' or 'onesignal'.

    Precedence: explicit override (a blast's email_provider column) > the
    system_settings key `email_provider_{scope}_default` > Resend.

    Resend is the coded default, as it was before this work: 100/day that resets, so
    spending it first keeps OneSignal's 10,000/month (no rollover) as the overflow. The
    router still falls over to OneSignal whenever Resend refuses or is at today's
    limit, so a month's capacity is Resend's ~100/day plus OneSignal's 10,000.

    Matches the existing system_settings override-layer pattern used
    elsewhere in this codebase (e.g. hp_multiplier).
    scope: 'transactional' | 'blast'.
    """
    if override in ("resend", "onesignal"):
        return override
    try:
        db = get_db()
        row = (
            db.table("system_settings")
            .select("value")
            .eq("key", f"email_provider_{scope}_default")
            .is_("campus_id", "null")
            .single()
            .execute()
        )
        if row and row.get("value"):
            val = row["value"]
            provider = val.get("provider") if isinstance(val, dict) else val
            if provider in ("resend", "onesignal"):
                return provider
    except Exception as exc:
        logger.warning("email: provider setting unreadable — falling back to the default provider: %s",
                        exc)
    return "resend"


def _dispatch_email_via_onesignal(to_email: str, to_name: str, subject: str, html_body: str) -> bool:
    """Preferred OneSignal email, with bounded quota-only alternate routing."""
    from app.utils.email import send_email_routed
    return send_email_routed(to_email, to_name, subject, html_body, provider="onesignal")


def _record_delivery(notification_id, channel, receipt, *, blast_id=None, user_id=None):
    """Persist one channel's real delivery outcome in notification_deliveries.

    The blast used to be marked "sent" as soon as the notification *rows* existed,
    so a campaign whose emails the provider never delivered looked identical to a
    successful one. This is the record the admin panel reads to tell them apart.
    """
    if not notification_id:
        return
    state = (receipt or {}).get("state") or "unknown"
    status = {"accepted": "sent", "accepted_fallback": "sent", "not_configured": "skipped",
              "skipped": "skipped"}.get(state, "failed")
    # Which transport actually delivered it. "sent" alone cannot distinguish
    # "OneSignal accepted" from "OneSignal refused and Resend delivered", which is
    # exactly the question that cost a day of guessing from TLS headers, so the
    # provider is recorded in the error-free case too.
    provider = (receipt or {}).get("delivered_by") or (receipt or {}).get("provider")
    row = {
        "notification_id": notification_id,
        "channel": channel,
        "status": status,
        "provider_message_id": (receipt or {}).get("provider_message_id"),
        "error_message": (receipt or {}).get("error"),
    }
    # Optional columns: recorded when the database has them, silently dropped when it
    # does not, so this never needs a migration to keep working.
    extra = {}
    if provider:
        extra["provider"] = provider
    if state == "accepted_fallback":
        extra["status_detail"] = (f"delivered by {provider} after "
                                  f"{(receipt or {}).get('preempted') or 'the first provider'} refused")
    if blast_id:
        row["blast_id"] = blast_id
    if user_id:
        row["user_id"] = user_id
    if status == "sent":
        row["delivered_at"] = datetime.now(timezone.utc).isoformat()
    try:
        db = get_db()
        existing = (db.table("notification_deliveries")
                    .select("id").eq("notification_id", notification_id).eq("channel", channel)
                    .limit(1).execute() or [])
        def _write(payload):
            if existing:
                db.table("notification_deliveries").eq("id", existing[0]["id"]).update(payload).execute()
            else:
                db.table("notification_deliveries").insert(payload).execute()

        try:
            _write({**row, **extra})
        except Exception as exc:                                  # noqa: BLE001
            if not extra:
                raise
            # The richer columns are not present yet: keep the essential record.
            logger.info("delivery record: provider columns unavailable (%s) — saving the basic row", exc)
            _write(row)
    except Exception as exc:                                      # noqa: BLE001
        # A missing table/column must not fail the send that already happened.
        logger.warning("delivery record could not be saved for %s (%s): %s", notification_id, channel, exc)
    return {"provider": provider, "receipt": receipt}


def _prepare_notification_email(user_id, subject, body, provider=None, rich_content=None, blast_id=None, recipient=None):
    from app.utils.email import get_user_email_and_name, _build_html, _build_rich_html
    email, name = (recipient["email"], recipient.get("name")) if recipient else get_user_email_and_name(user_id)
    if not email:
        return None
    chosen = get_email_provider(scope="transactional", override=provider)
    tagline = os.environ.get("APP_TAGLINE", APP_TAGLINE_DEFAULT)
    if rich_content and any(rich_content.get(key) for key in ("body_html", "images", "cta_blocks")):
        html = _build_rich_html(name or "there", rich_content.get("body_html", body),
                                rich_content.get("images", []), rich_content.get("cta_blocks", []), tagline)
    else:
        track_links = False
        if blast_id:
            blast = get_db().table("notification_blasts").select("tracking_enabled").eq("id", blast_id).single().execute() or {}
            track_links = bool(blast.get("tracking_enabled"))
        html = _build_html(name or "there", body, tagline, blast_id=blast_id, track_links=track_links)
    return {"to_email": email, "to_name": name or "there", "subject": subject,
            "html_body": html, "provider": chosen, "transactional": not bool(blast_id)}


def _deliver_email_attempt(prepared):
    from app.utils.email import send_email_routed
    receipt = {}
    accepted = send_email_routed(**prepared, receipt=receipt)
    receipt.setdefault("state", "accepted" if accepted else "unknown")
    receipt.setdefault("provider", prepared["provider"])
    return receipt


def _dispatch_email_async(user_id, subject, body, notification_id, provider=None, rich_content=None, blast_id=None):
    from app.services.notification_outbox import dispatch_notification
    return dispatch_notification(notification_id)


def _dispatch_push_async(user_id, title, body, action_url, notification_id, urgency=None, push_image=None):
    from app.services.notification_outbox import dispatch_notification
    return dispatch_notification(notification_id)


def _push_action_url(raw):
    """OS-level browser navigation needs an absolute, safe web destination."""
    if not isinstance(raw, str):
        return None
    target = raw.strip()
    if not target or target.startswith("//") or "\\" in target or any(ord(c) < 32 for c in target):
        return None
    try:
        base = os.environ.get("FRONTEND_URL", "").strip().rstrip("/")
        if target.startswith("/") and urlsplit(base).scheme in ("https", "http"):
            target = urljoin(base + "/", target)
        parsed = urlsplit(target)
        if parsed.username or parsed.password:
            return None
        if parsed.scheme == "https" and parsed.hostname:
            return target
        if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"):
            return target
    except ValueError:
        pass
    return None


def _prepare_notification_push(user_id, title, body, action_url, urgency=None, push_image=None, idempotency_key=None):
    app_id, _ = _get_onesignal_creds()
    payload = {
        "app_id": app_id,
        "include_aliases": {"external_id": [user_id]},
        "target_channel": "push",
        "headings": {"en": push_heading(title)},
        "contents": {"en": body},
    }
    # Reuse this UUID throughout the existing transport retry loop.
    payload["idempotency_key"] = idempotency_key or str(uuid.uuid4())
    destination = _push_action_url(action_url)
    if destination:
        payload["url"] = destination
    icon = _push_action_url('/icons/icon-192.png')
    if icon:
        payload['chrome_web_icon'] = icon
        payload['firefox_icon'] = icon
        payload['large_icon'] = icon
    payload['small_icon'] = 'ic_stat_onesignal_default'
    payload['android_accent_color'] = 'FFE01616'
    badge = _push_action_url('/brand/icon-mark.png')
    if badge:
        payload['chrome_web_badge'] = badge
    if push_image:
        from app.utils.upload_urls import is_cms_image_url
        if is_cms_image_url(push_image):
            payload['chrome_web_image'] = push_image
            payload['big_picture'] = push_image
    if urgency == "high":
        payload["priority"] = 10                          # Android: max priority
        payload["ios_interruption_level"] = "time-sensitive"  # iOS 15+: breaks Focus

    return payload


def _deliver_push_attempt(user_id: str, title: str, body: str, action_url: str, notification_id: str, urgency: str = None, push_image: str = None, prepared=None, idempotency_key=None):
    """
    Send a push notification via OneSignal using user_id as external_id.
    Requires user to have a registered push subscription with their user_id as external_id.
    Silently skips if credentials not configured or user not subscribed.
    urgency="high" sets maximum delivery priority on Android (priority: 10) and
    time-sensitive interruption level on iOS so the notification breaks through
    Focus/DND modes.
    """
    try:
        app_id, api_key = _get_onesignal_creds()
        if not app_id or not api_key:
            return {"state": "retry", "provider": "onesignal", "error": "push_not_configured"}

        payload = prepared or _prepare_notification_push(user_id, title, body, action_url, urgency, push_image, idempotency_key)
        if payload.get("app_id") != app_id:
            return {"state": "failed", "provider": "onesignal", "error": "push_app_configuration_changed"}
        resp = _onesignal_post(
            f"{_ONESIGNAL_BASE}/notifications",
            headers={"Authorization": f"Key {api_key}", "Content-Type": "application/json"},
            payload=payload,
        )
        try:
            detail = resp.json()
        except (ValueError, TypeError):
            detail = {}
        if not isinstance(detail, dict):
            detail = {}
        accepted = resp.status_code in (200, 202) and bool(detail.get("id")) and not detail.get("errors") and detail.get("recipients") != 0
        state = "accepted" if accepted else ("retry" if resp.status_code == 429 or resp.status_code >= 500 else "failed")
        if resp.status_code in (200, 202) and not accepted:
            state = "skipped"
        return {"provider": "onesignal", "state": state, "http_status": resp.status_code,
                "provider_message_id": detail.get("id") if accepted else None,
                "error": None if accepted else str(detail.get("errors") or "push_not_accepted")[:300]}
    except Exception as exc:
        logger.warning("Push attempt interrupted for %s: %s", user_id, type(exc).__name__)
        return {"state": "retry", "provider": "onesignal", "error": type(exc).__name__}
