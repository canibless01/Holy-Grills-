"""
Admin routes — user management, orders, delivery/ordering windows, delivery batches,
promo codes, abandoned carts, audit log, cron control, HP bulk-grant/report, campuses,
reviews, exclusive-spin prize pool, webhook events.

NOTE: this file is being reassembled in sections (it is the largest file in the app).
This section covers: user management (list_users .. activate_user) and the shared
_audit() helper used across the rest of the file.
"""

import ipaddress
import os
import re
import threading
import uuid
import hashlib
import json
import requests
from flask import Blueprint, request, jsonify, g, current_app, has_request_context
from app.middleware.auth import require_role, resolve_scoped_campus_id, assert_owns_campus, fetch_or_403, update_or_403, header_campus_id
from app.services.notification_service import send_notification
from app.routes.auth import _revoke_supabase_sessions
from app.db import get_db, get_user_client, SupabaseError
from datetime import datetime, timezone, timedelta, date
from app.utils.tz import today_wat, wat_day_bounds_utc
from app.messages import MSG
from app.utils.logger import get_logger
from app.utils.admin_helpers import get_json_object, as_text, as_date, as_int, as_time, as_uuid, as_instant, as_number, as_bool, page_args, db_error_response
from app.utils.campus_scope import as_campus_id, assert_can_modify, campus_or_global, resolve_write_campus
from app.utils.validators import (
    validate_choice, validate_datetime_order, validate_uuid, validate_hp_amount,
)
from app.services.exclusive_spin_service import validate_spin_prize
from app.constants import VALID_ROLES

logger = get_logger(__name__)

admin_bp = Blueprint("admin", __name__)

# Mirrors the DB enum order_status. Keep in sync.
ORDER_STATUSES = (
    "received", "paid", "preparing", "ready", "assigned", "out_for_delivery",
    "delivered", "cancelled", "refunded", "delivery_attempted", "unclaimed",
)
_TOTAL_SPENT_CAP = 5000
# Campus admins manage only these roles; admin and super_admin accounts belong to super_admin.
_CAMPUS_ADMIN_MANAGED_ROLES = ("student", "kitchen", "rider", "event_organizer")
# Campus admins may activate/deactivate their own community managers as well.
_CAMPUS_ADMIN_ACCOUNT_ROLES = (*_CAMPUS_ADMIN_MANAGED_ROLES, "community_manager")
# The same "no longer open" set the orders code already uses.
_TERMINAL_ORDER_STATUSES = ("delivered", "cancelled", "refunded")
_ANONYMIZED_EMAIL_SUFFIX = "@deleted.holygrills.com.ng"  # written by hg_anonymize_user

# profile_completed is read-only everywhere: the database trigger keeps it true,
# and admins use it to see who still has to finish the three profiling steps.
_USER_LIST_FIELDS = (
    "id,full_name,email,phone,nickname,role,is_active,created_at,referral_code,hp_balance,"
    "wallet_balance,current_tier_id,campus_id,academic_level,department,faculty,profile_completed"
)
_USER_DETAIL_FIELDS = {
    "id", "email", "full_name", "nickname", "role", "is_active", "phone", "date_of_birth", "photo_url",
    "faculty", "department", "department_id", "academic_level", "campus_id", "referral_code", "referred_by",
    "created_at", "updated_at", "last_activity_at", "hp_balance", "hp_earned_120day", "wallet_balance",
    "current_tier_id", "is_fraud_flagged", "graduation_claimed", "profile_completed",
    "deactivated_at", "deactivated_by", "deactivation_reason",
}


def _search_term(raw):
    """Remove characters that would break a PostgREST or_ filter; None if nothing is left."""
    cleaned = re.sub(r"[,()*%\\]", " ", raw or "").strip()
    return cleaned[:100] or None


def _profile_expected_state(target, data):
    for key, field in (("expected_role","role"),("expected_campus_id","campus_id"),("expected_is_active","is_active")):
        if key not in data:
            continue
        value = data[key]
        if (field == "role" and (not isinstance(value,str) or value not in VALID_ROLES)) or (field == "campus_id" and value is not None and not validate_uuid(value)) or (field == "is_active" and not isinstance(value,bool)):
            return jsonify({"error": MSG.INVALID_INPUT}), 400
        if target.get(field) != value:
            return jsonify({"error": MSG.ADMIN_USER_STATE_CHANGED}), 409
    return None


def _profile_snapshot_query(db, target):
    query = db.table("profiles").eq("id", target["id"]).eq("role", target["role"])
    if "campus_id" in target:
        query = query.is_("campus_id", "null") if target["campus_id"] is None else query.eq("campus_id",target["campus_id"])
    if "is_active" in target:
        query = query.eq("is_active",target["is_active"])
    return query


def _audit(actor_id, table, target_id, action, after_data=None, before_data=None, target_campus_id=None):
    """Append one row to admin_audit_logs. Returns True if it was written. Never raises."""
    ip = user_agent = None
    if has_request_context():
        try:
            ip = str(ipaddress.ip_address(request.remote_addr)) if request.remote_addr else None
        except ValueError:
            ip = None
        user_agent = (request.headers.get("User-Agent") or "")[:500] or None
    # Outside a request (a cron thread, Celery) there is no user JWT, so use the server client.
    db = get_user_client() if has_request_context() else get_db()
    try:
        db.table("admin_audit_logs").insert({
            "actor_id": actor_id,
            "actor_role": getattr(g, "user_role", None) or "admin",
            "entity_type": table,
            "entity_id": target_id,
            "action": action,
            "before_value": before_data,
            "after_value": after_data,
            "campus_id": target_campus_id or getattr(g, "campus_id", None),
            "ip_address": ip,
            "user_agent": user_agent,
        }).execute()
        return True
    except Exception as e:  # broad on purpose: an audit failure must never break the admin action
        logger.error("_audit: failed to log %s/%s/%s: %s", table, target_id, action, e)
        return False


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------

@admin_bp.route("/users", methods=["GET"])
@require_role("admin")
def list_users():
    # ADM-13. `q` now matches name, email, phone and nickname.
    db = get_user_client()
    try:
        limit, offset = page_args()
        requested_campus = as_campus_id(request.args.get("campus_id"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    role_filter = request.args.get("role")
    if role_filter:
        ok, message = validate_choice(role_filter, sorted(VALID_ROLES), "role")
        if not ok:
            return jsonify({"error": message}), 400
    campus_id = resolve_scoped_campus_id(requested_campus)
    try:
        q = db.table("profiles").select(_USER_LIST_FIELDS)
        if campus_id:
            q = q.eq("campus_id", campus_id)
        if role_filter:
            q = q.eq("role", role_filter)
        term = _search_term(request.args.get("q"))
        if term:
            q = q.or_(f"full_name.ilike.*{term}*,email.ilike.*{term}*,phone.ilike.*{term}*,nickname.ilike.*{term}*")
        users = q.order("created_at", ascending=False).order("id", ascending=False).limit(limit).offset(offset).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_users")
    return jsonify(users), 200


@admin_bp.route("/users/<user_id>", methods=["GET"])
@require_role("admin")
def get_user(user_id):
    # ADM-14. Unknown id and other-campus id both return 404 (no existence leak).
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    db = get_user_client()
    try:
        profile = db.table("profiles").select("*").eq("id", user_id).single().execute()
        if not profile:
            return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
        assert_can_modify(profile.get("campus_id"))  # RLS already blocks this; app-level backup (NULL-campus = super_admin accounts, off-limits to campus admins)
        wallet = db.table("wallets").select("balance").eq("user_id", user_id).single().execute()
        recent_orders = (
            db.table("orders").select("id,status,total_amount,created_at")
            .eq("user_id", user_id).order("created_at", ascending=False).limit(10).execute()
        ) or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "get_user")
    profile = {k: v for k, v in profile.items() if k in _USER_DETAIL_FIELDS}
    from app.services.hp_service import get_hp_balance, get_user_tier
    balance = get_hp_balance(user_id)
    tier = get_user_tier(user_id)
    return jsonify({
        "profile": profile,
        "hp_balance": balance,
        "tier": tier,
        "wallet_balance": float(wallet.get("balance", 0)) if wallet else 0,
        "recent_orders": recent_orders,
        "degraded": bool(balance.get("degraded")),
    }), 200


@admin_bp.route("/orders", methods=["GET"])
@require_role("admin")
def list_all_orders():
    # ADM-15. Dates are WAT calendar days; the filter converts them to UTC instants.
    db = get_user_client()
    try:
        limit, offset = page_args()
        requested_campus = as_campus_id(request.args.get("campus_id"))
        from_date = as_date(request.args["from_date"]) if request.args.get("from_date") else None
        to_date = as_date(request.args["to_date"]) if request.args.get("to_date") else None
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    status = request.args.get("status")
    if status:
        ok, message = validate_choice(status, ORDER_STATUSES, "status")
        if not ok:
            return jsonify({"error": message}), 400
    payment_method = request.args.get("payment_method")
    if payment_method:
        ok, message = validate_choice(payment_method, ("wallet", "card"), "payment_method")
        if not ok:
            return jsonify({"error": message}), 400
    user_id = request.args.get("user_id")
    if user_id and not validate_uuid(user_id):
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    search = (request.args.get("search") or "").strip().replace("-", "").lower()
    if search and (not re.fullmatch(r"[0-9a-f]{3,32}", search)):
        return jsonify({"error": MSG.ADMIN_ORDER_SEARCH_INVALID}), 400
    campus_id = resolve_scoped_campus_id(requested_campus)
    try:
        q = (db.table("orders").select("*,customer:profiles!orders_user_id_fkey(id,full_name,phone),order_items(name_snapshot,quantity,price_snapshot,line_total,selected_variations,options_snapshot,order_addon_selections(name_snapshot,quantity))")
             .in_("payment_status", ["paid", "partially_refunded", "refunded"]).neq("is_test", True))
        if campus_id:
            q = q.eq("campus_id", campus_id)
        if search:
            q = q.gte("id", str(uuid.UUID(hex=search.ljust(32, "0")))).lte("id", str(uuid.UUID(hex=search.ljust(32, "f"))))
        if status:
            q = q.eq("status", status)
        if user_id:
            q = q.eq("user_id", user_id)
        if payment_method == "wallet":
            q = q.gt("wallet_amount_used", 0)
        elif payment_method == "card":
            q = q.gt("card_amount_used", 0)
        if from_date:
            q = q.gte("created_at", wat_day_bounds_utc(from_date)[0])
        if to_date:
            q = q.lt("created_at", wat_day_bounds_utc(to_date)[1])
        orders = q.order("created_at", ascending=False).limit(limit + 1).offset(offset).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_all_orders")
    has_more = len(orders) > limit
    orders = orders[:limit]
    for order in orders:
        contact = (order.get('delivery_address_snapshot') or {}).get('contact_phone')
        if contact:
            order['customer_phone'] = contact
    return jsonify({"orders": orders, "count": len(orders), "limit": limit, "offset": offset, "has_more": has_more}), 200


@admin_bp.route("/users/<user_id>/orders", methods=["GET"])
@require_role("admin")
def user_order_history(user_id):
    # ADM-16. total_spent is now over ALL of the user's delivered orders, not just this page.
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    try:
        limit, offset = page_args()
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    status = request.args.get("status")
    if status:
        ok, message = validate_choice(status, ORDER_STATUSES, "status")
        if not ok:
            return jsonify({"error": message}), 400
    db = get_user_client()
    try:
        profile = db.table("profiles").select("id,full_name,campus_id").eq("id", user_id).single().execute()
        if not profile:
            return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
        assert_can_modify(profile.get("campus_id"))  # RLS already blocks this; app-level backup (NULL-campus = super_admin accounts, off-limits to campus admins)
        q = (
            db.table("orders").select("*,order_items(name_snapshot,quantity,price_snapshot,line_total,selected_variations,options_snapshot,order_addon_selections(name_snapshot,quantity))")
            .eq("user_id", user_id)
        )
        if status:
            q = q.eq("status", status)
        orders = q.order("created_at", ascending=False).limit(limit).offset(offset).execute() or []
        delivered = (
            db.table("orders").select("total_amount").eq("user_id", user_id).eq("status", "delivered")
            .limit(_TOTAL_SPENT_CAP).execute()
        ) or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "user_order_history")
    total_spent = sum(float(o.get("total_amount") or 0) for o in delivered)
    return jsonify({
        "user": {"id": profile["id"], "full_name": profile.get("full_name")},
        "orders": orders,
        "count": len(orders),
        "total_spent": round(total_spent, 2),
        "total_spent_truncated": len(delivered) >= _TOTAL_SPENT_CAP,
        "limit": limit,
        "offset": offset,
    }), 200


@admin_bp.route("/users/<user_id>/role", methods=["PATCH"])
@require_role("admin")
def change_user_role(user_id):
    # ADM-17
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    if user_id == g.user_id:
        return jsonify({"error": MSG.ADMIN_CANNOT_CHANGE_OWN_ROLE}), 403
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    invalid_role = jsonify({"error": MSG.ADMIN_INVALID_ROLE.format(roles=", ".join(sorted(VALID_ROLES)))}), 400
    try:
        new_role = as_text(data.get("role"), 30)
    except ValueError:
        return invalid_role
    if new_role not in VALID_ROLES:
        return invalid_role
    db = get_user_client()
    try:
        profile = db.table("profiles").select("id,full_name,role,campus_id,is_active").eq("id", user_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "change_user_role.lookup")
    if not profile:
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    assert_can_modify(profile.get("campus_id"))
    caller_role = getattr(g, "user_role", None)
    if caller_role != "super_admin" and (
        profile.get("role") not in _CAMPUS_ADMIN_MANAGED_ROLES or new_role not in _CAMPUS_ADMIN_MANAGED_ROLES
    ):
        # Campus admins manage student, kitchen and rider accounts only; admin roles are super_admin's.
        return jsonify({"error": MSG.ADMIN_ROLE_CHANGE_SUPER_ONLY}), 403
    if profile.get("role") == new_role:
        return jsonify({"user_id": user_id, "role": new_role, "full_name": profile.get("full_name"), "unchanged": True}), 200

    conflict = _profile_expected_state(profile, data)
    if conflict:
        return conflict

    patch = {"role": new_role}
    if new_role == "super_admin":
        patch["campus_id"] = None  # super_admin is global: no campus
    elif profile.get("role") == "super_admin" or not profile.get("campus_id"):
        # Every non-super_admin role needs a campus; leaving super_admin must say which one.
        try:
            target_campus = as_campus_id(data.get("campus_id"))
        except ValueError:
            return jsonify({"error": MSG.INVALID_CAMPUS_ID}), 400
        if not target_campus:
            return jsonify({"error": MSG.CAMPUS_ID_REQUIRED}), 400
        try:
            chosen = db.table("campuses").select("id").eq("id", target_campus).eq("is_active", True).single().execute()
        except (SupabaseError, requests.RequestException) as e:
            return db_error_response(e, "change_user_role.campus")
        if not chosen:
            return jsonify({"error": MSG.CAMPUS_NOT_AVAILABLE}), 400
        patch["campus_id"] = target_campus
    try:
        result = _profile_snapshot_query(db, profile).update(patch)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "change_user_role")
    if not result:
        return jsonify({"error": MSG.ADMIN_USER_STATE_CHANGED}), 409
    audit_ok = _audit(
        g.user_id, "profiles", user_id, "change_role",
        {"role": new_role, "campus_id": patch.get("campus_id", profile.get("campus_id"))},
        before_data={"role": profile.get("role"), "campus_id": profile.get("campus_id")},
        target_campus_id=profile.get("campus_id"),
    )
    body = {"user_id": user_id, "role": new_role, "full_name": profile.get("full_name")}
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 200


@admin_bp.route("/users/<user_id>/birthday", methods=["PATCH"])
@require_role("admin")
def correct_user_birthday(user_id):
    """Correct a customer's birthday.

    The birthday is permanent for the customer because birthday rewards are
    granted from it, so only an admin can change it. This is the correction path
    the customer-facing profile deliberately does not have.
    ----
    tags: [Admin]
    """
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    try:
        new_dob = as_text(data.get("date_of_birth"), 10)
    except ValueError:
        return jsonify({"error": MSG.DOB_FORMAT_INVALID}), 400
    try:
        dob = date.fromisoformat(new_dob or "")
    except ValueError:
        return jsonify({"error": MSG.DOB_FORMAT_INVALID}), 400
    today = today_wat()
    age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    minimum_age = current_app.config.get("MINIMUM_AGE", 16)
    if age < minimum_age:
        return jsonify({"error": MSG.ADMIN_BIRTHDAY_MIN_AGE.format(age=minimum_age)}), 400

    db = get_user_client()
    try:
        profile = db.table("profiles").select("id,full_name,date_of_birth,campus_id").eq("id", user_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "correct_user_birthday.lookup")
    if not profile:
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    assert_can_modify(profile.get("campus_id"))
    if str(profile.get("date_of_birth") or "")[:10] == new_dob:
        return jsonify({"user_id": user_id, "date_of_birth": new_dob, "unchanged": True}), 200
    try:
        result = db.table("profiles").eq("id", user_id).update({"date_of_birth": new_dob}).execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "correct_user_birthday")
    if not result:
        return jsonify({"error": MSG.ADMIN_USER_STATE_CHANGED}), 409
    audit_ok = _audit(
        g.user_id, "profiles", user_id, "correct_birthday",
        {"date_of_birth": new_dob},
        before_data={"date_of_birth": str(profile.get("date_of_birth") or "") or None},
        target_campus_id=profile.get("campus_id"),
    )
    body = {"user_id": user_id, "date_of_birth": new_dob}
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 200


@admin_bp.route("/users/<user_id>/hp", methods=["GET"])
@require_role("admin")
def user_hp_history(user_id):
    # ADM-18
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    try:
        limit, offset = page_args()
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    db = get_user_client()
    try:
        profile = db.table("profiles").select("id,full_name,campus_id").eq("id", user_id).single().execute()
        if not profile:
            return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
        assert_can_modify(profile.get("campus_id"))  # RLS already blocks this; app-level backup (NULL-campus = super_admin accounts, off-limits to campus admins)
        txns = (
            db.table("hp_transactions").select("*").eq("user_id", user_id)
            .order("created_at", ascending=False).limit(limit).offset(offset).execute()
        ) or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "user_hp_history")
    from app.services.hp_service import get_hp_balance
    balance = get_hp_balance(user_id)
    return jsonify({
        "user": {"id": user_id, "full_name": profile.get("full_name")},
        "hp_balance": balance,
        "transactions": txns,
        "count": len(txns),
        "degraded": bool(balance.get("degraded")),
    }), 200


@admin_bp.route("/users/<user_id>/wallet", methods=["GET"])
@require_role("admin")
def user_wallet_history(user_id):
    # ADM-19
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    try:
        limit, offset = page_args()
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    db = get_user_client()
    try:
        profile = db.table("profiles").select("id,full_name,campus_id").eq("id", user_id).single().execute()
        if not profile:
            return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
        assert_can_modify(profile.get("campus_id"))  # RLS already blocks this; app-level backup (NULL-campus = super_admin accounts, off-limits to campus admins)
        wallet = db.table("wallets").select("balance,currency").eq("user_id", user_id).single().execute()
        from app.services.wallet_service import get_wallet_transactions
        txns = get_wallet_transactions(user_id, limit=limit, offset=offset) or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "user_wallet_history")
    return jsonify({
        "user": {"id": user_id, "full_name": profile.get("full_name")},
        "wallet_balance": float(wallet.get("balance", 0)) if wallet else 0,
        "currency": wallet.get("currency", "NGN") if wallet else "NGN",
        "transactions": txns,
        "count": len(txns),
    }), 200


@admin_bp.route("/users/<user_id>/deactivate", methods=["POST"])
@require_role("admin")
def deactivate_user(user_id):
    # ADM-20. Optional body: {"reason": "..."}. An admin may deactivate a user who still has open orders
    # (the orders carry on); the response says how many there are.
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    if user_id == g.user_id:
        return jsonify({"error": MSG.ADMIN_CANNOT_DEACTIVATE_SELF}), 400
    data = get_json_object() or {}
    reason = None
    if data.get("reason") is not None:
        try:
            reason = as_text(data["reason"], 500)
        except ValueError:
            return jsonify({"error": MSG.INVALID_INPUT}), 400
    db = get_user_client()
    try:
        target = db.table("profiles").select("id,role,is_active,full_name,campus_id").eq("id", user_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "deactivate_user.lookup")
    if not target:
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    assert_can_modify(target.get("campus_id"))
    if getattr(g, "user_role", None) != "super_admin" and target.get("role") not in _CAMPUS_ADMIN_ACCOUNT_ROLES:
        return jsonify({"error": MSG.ADMIN_ACCOUNT_CHANGE_SUPER_ONLY}), 403
    if not target.get("is_active"):
        return jsonify({"message": MSG.ADMIN_USER_ALREADY_DEACTIVATED, "user_id": user_id}), 200
    conflict = _profile_expected_state(target, data)
    if conflict:
        return conflict
    open_orders = 0
    try:
        open_rows = (
            db.table("orders").select("id").eq("user_id", user_id)
            .not_.in_("status", list(_TERMINAL_ORDER_STATUSES)).limit(50).execute()
        ) or []
        open_orders = len(open_rows)  # informational, capped at 50
    except (SupabaseError, requests.RequestException) as e:
        logger.error("deactivate_user: open-order count failed for %s: %s", user_id, e)
    try:
        result = _profile_snapshot_query(db, target).update({
            "is_active": False,
            "deactivated_at": datetime.now(timezone.utc).isoformat(),
            "deactivated_by": g.user_id,
            "deactivation_reason": reason,
        })
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "deactivate_user")
    if not result:
        return jsonify({"error": MSG.ADMIN_USER_STATE_CHANGED}), 409

    # The account is now deactivated. Tell the user first (push needs the device tokens), then cut off access.
    try:
        send_notification(user_id, "account_deactivated", template_data={}, campus_id=target.get("campus_id"))
    except Exception as e:  # broad on purpose: never undo the deactivation because a message failed
        logger.error("deactivate_user: notification failed for %s: %s", user_id, e)
    sessions_revoked = False
    try:
        resp = _revoke_supabase_sessions(user_id)
        sessions_revoked = bool(resp is not None and resp.status_code < 300)
        get_db().table("device_tokens").eq("user_id", user_id).delete()
    except Exception as e:  # broad on purpose: report it, the deactivation itself stays in place
        logger.error("deactivate_user: session/device cleanup failed for %s: %s", user_id, e)
    if not sessions_revoked:
        logger.error("deactivate_user: sessions NOT revoked for %s", user_id)
    audit_ok = _audit(
        g.user_id, "profiles", user_id, "deactivate_account",
        {"is_active": False, "reason": reason}, before_data={"is_active": True},
        target_campus_id=target.get("campus_id"),
    )
    body = {
        "message": MSG.ADMIN_USER_DEACTIVATED, "user_id": user_id,
        "sessions_revoked": sessions_revoked, "open_orders": open_orders,
    }
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 200


@admin_bp.route("/users/<user_id>/activate", methods=["POST"])
@require_role("admin")
def activate_user(user_id):
    # ADM-21
    if not validate_uuid(user_id):
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    data = get_json_object() or {}
    db = get_user_client()
    try:
        profile = db.table("profiles").select("id,is_active,full_name,campus_id,role,email").eq("id", user_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "activate_user.lookup")
    if not profile:
        return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
    assert_can_modify(profile.get("campus_id"))
    if getattr(g, "user_role", None) != "super_admin" and profile.get("role") not in _CAMPUS_ADMIN_ACCOUNT_ROLES:
        return jsonify({"error": MSG.ADMIN_ACCOUNT_CHANGE_SUPER_ONLY}), 403
    if str(profile.get("email") or "").endswith(_ANONYMIZED_EMAIL_SUFFIX):
        # The user deleted their own account: the data is gone, so it cannot be brought back.
        return jsonify({"error": MSG.ADMIN_ACCOUNT_ANONYMIZED}), 409
    if profile.get("is_active"):
        return jsonify({"message": MSG.ADMIN_USER_ALREADY_ACTIVE, "user_id": user_id}), 200
    conflict = _profile_expected_state(profile, data)
    if conflict:
        return conflict
    try:
        result = _profile_snapshot_query(db, profile).update({
            "is_active": True, "deactivated_at": None, "deactivated_by": None, "deactivation_reason": None,
        })
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "activate_user")
    if not result:
        return jsonify({"error": MSG.ADMIN_USER_STATE_CHANGED}), 409
    try:
        send_notification(user_id, "account_reactivated", template_data={}, campus_id=profile.get("campus_id"))
    except Exception as e:  # broad on purpose: never undo the reactivation because a message failed
        logger.error("activate_user: notification failed for %s: %s", user_id, e)
    audit_ok = _audit(
        g.user_id, "profiles", user_id, "activate_account",
        {"is_active": True}, before_data={"is_active": False},
        target_campus_id=profile.get("campus_id"),
    )
    body = {"message": MSG.ADMIN_USER_REACTIVATED, "user_id": user_id}
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 200

# --- END OF SECTION 1 (users) ---


# ---------------------------------------------------------------------------
# Delivery windows and ordering windows
# ---------------------------------------------------------------------------

_DELIVERY_CLOSABLE = ("open", "full")


class _WindowInputError(ValueError):
    """A validation problem that carries its own user-facing message."""


def _clean_window_fields(data, delivery):
    """Validate the fields the two window tables share. Returns clean values for the keys that were sent.
    Raises ValueError(<message>) on the first problem."""
    out = {}
    if "label" in data:
        try:
            out["label"] = as_text(data["label"], 100)
        except ValueError:
            raise _WindowInputError(MSG.WINDOW_LABEL_INVALID)
    if data.get("weekday") is not None:
        try:
            out["weekday"] = as_int(data["weekday"], 0, 6)
        except ValueError:
            raise _WindowInputError(MSG.WINDOW_WEEKDAY_INVALID)
    if data.get("date") is not None:
        try:
            out["date"] = as_date(data["date"]).isoformat()
        except ValueError:
            raise _WindowInputError(MSG.WINDOW_DATE_INVALID)
    for key in ("opens_at", "closes_at"):
        if data.get(key) is not None:
            try:
                out[key] = as_time(data[key]).isoformat()
            except ValueError:
                raise _WindowInputError(MSG.WINDOW_TIME_INVALID)
    if data.get("capacity") is not None:
        try:
            out["capacity"] = as_int(data["capacity"], 1 if delivery else 0)
        except ValueError:
            raise _WindowInputError(MSG.WINDOW_CAPACITY_INVALID)
    for key in ("is_active", "is_closed"):
        if data.get(key) is not None:
            if not isinstance(data[key], bool):
                raise _WindowInputError(MSG.WINDOW_FLAG_INVALID.format(field=key))
            out[key] = data[key]
    if "reason" in data:
        out["reason"] = str(data["reason"] or "").strip()[:500] or None
    return out


def _window_campus(data):
    """Campus a new window belongs to. Campus admin: their own (403 if they name another).
    super_admin: an explicit body campus, else the campus selected in the header
    switcher (X-Campus-ID). Windows have no global variant, so "All Campuses" —
    no header, or the X-Campus-Scope: global marker — resolves to None and the
    caller answers CAMPUS_ID_REQUIRED. Raises ValueError for a bad campus id."""
    requested = as_campus_id(data.get("campus_id"))
    assert_owns_campus(requested)
    if getattr(g, "user_role", None) == "super_admin":
        return requested or header_campus_id()
    return getattr(g, "campus_id", None)


@admin_bp.route("/delivery-windows", methods=["GET"])
@require_role("admin", "kitchen")
def list_windows():
    """
    List delivery windows (admin/kitchen). Scoped by campus for kitchen users.
    ---
    tags: [Admin]
    responses:
      200:
        description: Delivery windows
    """
    # ADM-22. order_count now ignores cancelled and refunded orders.
    db = get_user_client()
    try:
        requested = as_campus_id(request.args.get("campus_id"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_CAMPUS_ID}), 400
    campus_id = resolve_scoped_campus_id(requested)
    try:
        q = db.table("delivery_windows").select("*")
        if campus_id:
            q = q.eq("campus_id", campus_id)
        windows = q.order("starts_at", ascending=False).limit(50).execute() or []
        for w in windows:
            oq = (
                db.table("orders").select("id", count="exact")
                .eq("delivery_window_id", w["id"]).not_.in_("status", ["cancelled", "refunded"]).limit(1)
            )
            if campus_id:
                oq = oq.eq("campus_id", campus_id)
            w["order_count"] = (oq.execute() or {}).get("count") or 0
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_windows")
    return jsonify(windows), 200


@admin_bp.route("/delivery-windows", methods=["POST"])
@require_role("admin")
def create_window():
    """
    Create a delivery window (admin only).
    ---
    tags: [Admin]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [label, starts_at, ends_at]
          properties:
            label: {type: string}
            starts_at: {type: string, format: date-time}
            ends_at: {type: string, format: date-time}
    responses:
      201:
        description: Window created
    """
    # ADM-23. Either starts_at + ends_at (one-off), or opens_at + closes_at with exactly one of weekday / date.
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    one_off = "starts_at" in data or "ends_at" in data
    times = ("starts_at", "ends_at") if one_off else ("opens_at", "closes_at")
    for f in ("label",) + times:
        if not data.get(f):
            return jsonify({"error": MSG.ADMIN_FIELD_REQUIRED.format(field=f)}), 400
    try:
        fields = _clean_window_fields(data, delivery=True)
        zone_id = as_uuid(data.get("zone_id"))
        if one_off:
            fields["starts_at"] = as_instant(data["starts_at"])
            fields["ends_at"] = as_instant(data["ends_at"])
            ok, message = validate_datetime_order(fields["starts_at"], fields["ends_at"])
            if not ok:
                raise _WindowInputError(message)
        else:
            if (fields.get("weekday") is None) == (fields.get("date") is None):
                raise _WindowInputError(MSG.WINDOW_DAY_REQUIRED)
            if fields["opens_at"] >= fields["closes_at"]:
                raise _WindowInputError(MSG.WINDOW_TIMES_ORDER)
        campus_id = _window_campus(data)
    except _WindowInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    if not campus_id:
        return jsonify({"error": MSG.CAMPUS_ID_REQUIRED}), 400
    payload = dict(fields, campus_id=campus_id, status="open", created_by=g.user_id)
    if zone_id:
        payload["zone_id"] = zone_id
    db = get_user_client()
    try:
        result = db.table("delivery_windows").insert(payload)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "create_window", MSG.WINDOW_EXISTS)
    created = result[0] if isinstance(result, list) and result else result
    _audit(g.user_id, "delivery_windows", created.get("id"), "create_window", after_data=payload, target_campus_id=campus_id)
    return jsonify(created), 201


def _delivery_window_payload(data, current):
    """Validate an edit to a delivery window. `current` is the stored row.
    One-off (starts_at/ends_at) and recurring-shaped (weekday/date + opens_at/closes_at)
    are mutually exclusive — sending fields from one clears the other, mirroring create_window."""
    fields = _clean_window_fields(data, delivery=True)
    if "starts_at" in data:
        try:
            fields["starts_at"] = as_instant(data["starts_at"])
        except ValueError:
            raise _WindowInputError(MSG.WINDOW_TIME_INVALID)
    if "ends_at" in data:
        try:
            fields["ends_at"] = as_instant(data["ends_at"])
        except ValueError:
            raise _WindowInputError(MSG.WINDOW_TIME_INVALID)
    if "zone_id" in data:
        zone_id = as_uuid(data["zone_id"])
        fields["zone_id"] = zone_id  # None clears it

    going_one_off = "starts_at" in fields or "ends_at" in fields
    going_recurring = any(k in fields for k in ("weekday", "date", "opens_at", "closes_at"))
    if going_one_off and going_recurring:
        raise _WindowInputError(MSG.WINDOW_MODE_CONFLICT)
    if going_one_off:
        fields["weekday"] = fields["date"] = fields["opens_at"] = fields["closes_at"] = None
    elif going_recurring:
        fields["starts_at"] = fields["ends_at"] = None

    merged = dict(current, **fields)
    is_one_off = merged.get("starts_at") is not None or merged.get("ends_at") is not None
    if is_one_off:
        if not merged.get("starts_at") or not merged.get("ends_at"):
            raise _WindowInputError(MSG.WINDOW_TIME_INVALID)
        ok, message = validate_datetime_order(merged["starts_at"], merged["ends_at"])
        if not ok:
            raise _WindowInputError(message)
    else:
        if (merged.get("weekday") is None) == (merged.get("date") is None):
            raise _WindowInputError(MSG.WINDOW_DAY_REQUIRED)
        if not merged.get("opens_at") or not merged.get("closes_at") or merged["opens_at"] >= merged["closes_at"]:
            raise _WindowInputError(MSG.WINDOW_TIMES_ORDER)
    return fields


@admin_bp.route("/delivery-windows/<window_id>", methods=["PATCH"])
@require_role("admin")
def update_window(window_id):
    """
    Edit a delivery window (admin only). Cannot change campus_id or status — use
    /close and /reopen for status. Sending starts_at/ends_at switches it to one-off and
    clears weekday/date/opens_at/closes_at; sending any of those switches it the other way.
    ---
    tags: [Admin]
    parameters:
      - in: path
        name: window_id
        type: string
        required: true
      - in: body
        name: body
        schema:
          properties:
            label: {type: string}
            starts_at: {type: string, format: date-time}
            ends_at: {type: string, format: date-time}
            weekday: {type: integer}
            date: {type: string, format: date}
            opens_at: {type: string}
            closes_at: {type: string}
            capacity: {type: integer}
            zone_id: {type: string}
    responses:
      200:
        description: Window updated
      404:
        description: Window not found
    """
    if not validate_uuid(window_id):
        return jsonify({"error": MSG.ADMIN_WINDOW_NOT_FOUND}), 404
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    db = get_user_client()
    try:
        existing = db.table("delivery_windows").select("*").eq("id", window_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "update_window.lookup")
    if not existing:
        return jsonify({"error": MSG.ADMIN_WINDOW_NOT_FOUND}), 404
    assert_can_modify(existing.get("campus_id"))
    allowed = {"label", "starts_at", "ends_at", "weekday", "date", "opens_at", "closes_at",
               "capacity", "zone_id", "is_active", "reason"}
    sent = {k: v for k, v in data.items() if k in allowed}
    if not sent:
        return jsonify({"error": MSG.NO_VALID_FIELDS}), 400
    try:
        safe = _delivery_window_payload(sent, existing)
    except _WindowInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    try:
        result = db.table("delivery_windows").eq("id", window_id).update(safe)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "update_window", MSG.WINDOW_EXISTS)
    if not result:
        return jsonify({"error": MSG.UPDATE_NOT_PERMITTED}), 403
    updated = result[0] if isinstance(result, list) else result
    audit_ok = _audit(g.user_id, "delivery_windows", window_id, "update", after_data=safe,
                      before_data={k: existing.get(k) for k in safe if k in existing},
                      target_campus_id=existing.get("campus_id"))
    body = dict(updated)
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 200


def _set_window_status(window_id, allowed_from, new_status, done_message, action, already_message=None):
    if not validate_uuid(window_id):
        return jsonify({"error": MSG.ADMIN_WINDOW_NOT_FOUND}), 404
    db = get_user_client()
    window, err = fetch_or_403(db, "delivery_windows", window_id,
                               select="id,status,ends_at,campus_id", not_found_msg=MSG.ADMIN_WINDOW_NOT_FOUND)
    if err:
        return err
    assert_can_modify(window.get("campus_id"))  # RLS already scopes this; app-level backup
    if window.get("status") == new_status:
        return jsonify({"message": already_message or done_message, "status": new_status}), 200
    if window.get("status") not in allowed_from:
        return jsonify({"error": MSG.WINDOW_CANNOT_CHANGE.format(current=window.get("status"))}), 409
    if new_status == "open" and window.get("ends_at"):
        try:
            ended = datetime.fromisoformat(str(window["ends_at"]).replace("Z", "+00:00")) < datetime.now(timezone.utc)
        except ValueError:
            ended = False
        if ended:
            return jsonify({"error": MSG.WINDOW_ALREADY_ENDED}), 409
    res, err = update_or_403(db, "delivery_windows", window_id, {"status": new_status})
    if err:
        return err
    _audit(g.user_id, "delivery_windows", window_id, action,
           after_data={"status": new_status}, before_data={"status": window.get("status")},
           target_campus_id=window.get("campus_id"))
    return jsonify({"message": done_message, "window_id": window_id, "status": new_status}), 200


@admin_bp.route("/delivery-windows/<window_id>/close", methods=["POST"])
@require_role("admin")
def close_window(window_id):
    """
    Close a delivery window (admin only).
    ---
    tags: [Admin]
    parameters:
      - in: path
        name: window_id
        type: string
        required: true
    responses:
      200:
        description: Window closed
      404:
        description: Window not found
    """
    # ADM-24. Only an open or full window can be closed.
    return _set_window_status(window_id, _DELIVERY_CLOSABLE, "closed", MSG.ADMIN_WINDOW_CLOSED, "close_window")


@admin_bp.route("/delivery-windows/<window_id>/reopen", methods=["POST"])
@require_role("admin")
def reopen_window(window_id):
    # ADM-25. Only a closed window can be reopened, and not after it has ended.
    return _set_window_status(window_id, ("closed",), "open", MSG.ADMIN_WINDOW_REOPENED, "reopen_window",
                              already_message=MSG.ADMIN_WINDOW_ALREADY_OPEN)


@admin_bp.route("/ordering-windows", methods=["GET"])
@require_role("admin")
def list_ordering_windows():
    # ADM-26
    db = get_user_client()
    try:
        requested = as_campus_id(request.args.get("campus_id"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_CAMPUS_ID}), 400
    campus_id = resolve_scoped_campus_id(requested)
    try:
        q = db.table("ordering_windows").select("*")
        if campus_id:
            q = q.eq("campus_id", campus_id)
        rows = q.order("date", ascending=True).order("weekday", ascending=True).limit(500).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_ordering_windows")
    return jsonify(rows), 200


def _ordering_payload(data, current=None):
    """Clean and cross-check ordering-window fields. `current` is the stored row when updating.
    Sending a date clears the weekday and the other way round."""
    fields = _clean_window_fields(data, delivery=False)
    if "linked_delivery_window_id" in data:
        fields["linked_delivery_window_id"] = as_uuid(data["linked_delivery_window_id"])
    if fields.get("weekday") is not None and fields.get("date") is not None:
        raise _WindowInputError(MSG.WINDOW_DAY_REQUIRED)  # ambiguous: give one of them
    if fields.get("date") is not None:
        fields["weekday"] = None
    if fields.get("weekday") is not None:
        fields["date"] = None
    merged = dict(current or {}, **fields)
    if (merged.get("weekday") is None) == (merged.get("date") is None):
        raise _WindowInputError(MSG.WINDOW_DAY_REQUIRED)
    if merged.get("opens_at") and merged.get("closes_at") and str(merged["opens_at"])[:8] >= str(merged["closes_at"])[:8]:
        raise _WindowInputError(MSG.WINDOW_TIMES_ORDER)
    return fields


@admin_bp.route("/ordering-windows", methods=["POST"])
@require_role("admin")
def create_ordering_window():
    # ADM-27
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    for f in ("opens_at", "closes_at"):
        if not data.get(f):
            return jsonify({"error": MSG.ADMIN_FIELD_REQUIRED.format(field=f)}), 400
    try:
        safe = _ordering_payload(data)
        campus_id = _window_campus(data)
    except _WindowInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    if not campus_id:
        return jsonify({"error": MSG.CAMPUS_ID_REQUIRED}), 400
    safe.pop("is_active", None)  # ordering_windows has no is_active column
    safe["campus_id"] = campus_id
    safe["created_by"] = g.user_id
    db = get_user_client()
    try:
        res = db.table("ordering_windows").insert(safe)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "create_ordering_window", MSG.WINDOW_EXISTS)
    created = res[0] if isinstance(res, list) and res else res
    _audit(g.user_id, "ordering_windows", created.get("id"), "create", after_data=safe, target_campus_id=campus_id)
    return jsonify(created), 201


def _move_up_deferred_orders(db, before, updated, *, force=False, target_dates=None):
    """Fill newly available dated/recurring slots through admission's atomic day lock."""
    moved = 0
    try:
        old_cap, new_cap = before.get("capacity"), updated.get("capacity")
        if not force and (old_cap is None or (new_cap is not None and int(new_cap) <= int(old_cap))):
            return 0
        today = today_wat()
        if target_dates is not None:
            dates = target_dates
        elif updated.get("date"):
            dates = [as_date(str(updated["date"]))]
        else:
            dates = [today + timedelta(days=offset) for offset in range(14)
                     if (today + timedelta(days=offset)).weekday() == updated.get("weekday")]
        service = get_db()
        for target in dates:
            from app.utils.schedule import effective_windows_with_config
            effective, _ = effective_windows_with_config(db, updated["campus_id"], target.isoformat(), target.weekday())
            if not any(row.get("id") == updated["id"] for row in effective):
                continue
            receipts = service.rpc("hg_move_deferred_orders_atomic", {
                "p_actor_id": g.user_id, "p_window_id": updated["id"], "p_target_date": target.isoformat(),
            }) or []
            if not isinstance(receipts, list):
                raise ValueError("Invalid capacity move-up receipt")
            moved += len(receipts)
            for receipt in receipts:
                try:
                    data = {key: receipt[key] for key in ("originally_requested_date", "target_date", "deliv_start", "deliv_end")}
                    if receipt.get("user_id"):
                        send_notification(receipt["user_id"], "order_moved_up", template_data=data,
                                          reference_id=receipt["id"], reference_type="order")
                    elif receipt.get("guest_email"):
                        from app.utils.email import send_email
                        send_email(receipt["guest_email"], receipt.get("guest_name") or "",
                                   "guest_order_moved_up", data={**data, "order_id": receipt["id"]})
                except Exception as exc:
                    logger.error("Capacity move-up notification failed for %s: %s", receipt["id"], exc)
    except Exception as exc:
        logger.error("Moving deferred orders failed for window %s: %s", updated.get("id"), exc)
    return moved


@admin_bp.route("/ordering-windows/<window_id>", methods=["PATCH"])
@require_role("admin")
def update_ordering_window(window_id):
    # ADM-28
    if not validate_uuid(window_id):
        return jsonify({"error": MSG.ORDERING_WINDOW_NOT_FOUND}), 404
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    db = get_user_client()
    try:
        before = db.table("ordering_windows").select("*").eq("id", window_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "update_ordering_window.lookup")
    if not before:
        return jsonify({"error": MSG.ORDERING_WINDOW_NOT_FOUND}), 404
    assert_can_modify(before.get("campus_id"))
    allowed = {"weekday", "date", "opens_at", "closes_at", "capacity", "label", "linked_delivery_window_id", "is_closed", "reason"}
    sent = {k: v for k, v in data.items() if k in allowed}
    if not sent:
        return jsonify({"error": MSG.NO_VALID_FIELDS}), 400
    try:
        safe = _ordering_payload(sent, current=before)
    except _WindowInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    safe["updated_at"] = datetime.now(timezone.utc).isoformat()
    try:
        res = db.table("ordering_windows").eq("id", window_id).update(safe)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "update_ordering_window", MSG.WINDOW_EXISTS)
    if not res:
        return jsonify({"error": MSG.UPDATE_NOT_PERMITTED}), 403
    updated = res[0] if isinstance(res, list) else res
    audit_ok = _audit(g.user_id, "ordering_windows", window_id, "update",
                      after_data=safe, before_data=before, target_campus_id=before.get("campus_id"))
    moved = _move_up_deferred_orders(db, before, updated)
    body = dict(updated, orders_moved_up=moved)
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 200

# --- END OF SECTION 2 (delivery/ordering windows) ---


# ---------------------------------------------------------------------------
# Delivery batches
# ---------------------------------------------------------------------------

BATCH_STATUSES = ("open", "assigned", "in_progress", "completed", "cancelled")  # mirrors delivery_batches_status_check
_MAX_BATCH_ORDERS = 100
_ORDER_DONE = ("delivered", "cancelled", "refunded", "unclaimed")
_BATCH_FLOW = {"open": ("assigned",), "assigned": ("completed",), "in_progress": ("completed",)}
_BATCH_SELECT = "*,delivery_windows!window_id(label,starts_at,ends_at),profiles!rider_id(full_name,phone)"


def _check_rider(db, rider_id, campus_id):
    """None if rider_id is an active rider of that campus, else a ready-made error response."""
    try:
        rider = db.table("profiles").select("id,role,is_active,campus_id").eq("id", rider_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "check_rider")
    if not rider:
        return jsonify({"error": MSG.RIDER_NOT_FOUND}), 404
    if not rider.get("is_active"):
        return jsonify({"error": MSG.RIDER_DEACTIVATED}), 400
    if rider.get("role") != "rider":
        return jsonify({"error": MSG.RIDER_ROLE_REQUIRED}), 400
    if campus_id and rider.get("campus_id") != campus_id:
        return jsonify({"error": MSG.RIDER_CAMPUS_MISMATCH}), 400
    return None


def _notify_rider_of_batch(rider_id, batch_id, campus_id):
    try:
        send_notification(rider_id, "rider_batch_assigned",
                          template_data={"batch_id": str(batch_id)[:8].upper()}, campus_id=campus_id)
    except Exception as e:  # broad on purpose: the batch is already saved; a failed message is logged
        logger.error("batch %s: rider notification failed: %s", batch_id, e)


@admin_bp.route("/delivery-batches", methods=["GET"])
@require_role("admin")
def list_batches():
    # ADM-29
    db = get_user_client()
    try:
        limit, offset = page_args()
        requested_campus = as_campus_id(request.args.get("campus_id"))
        window_id = as_uuid(request.args.get("window_id"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    status = request.args.get("status")
    if status:
        ok, message = validate_choice(status, BATCH_STATUSES, "status")
        if not ok:
            return jsonify({"error": message}), 400
    campus_id = resolve_scoped_campus_id(requested_campus)
    try:
        q = db.table("delivery_batches").select(_BATCH_SELECT)
        if campus_id:
            q = q.eq("campus_id", campus_id)
        if window_id:
            q = q.eq("window_id", window_id)
        if status:
            q = q.eq("status", status)
        batches = q.order("created_at", ascending=False).limit(limit).offset(offset).execute() or []
        # One query for the whole page instead of one per batch (this was N+1: a page of
        # 50 batches cost 51 REST round-trips). Same response shape — `order_count` is
        # still set on every batch, and a batch with no orders still reports 0.
        batch_ids = [b["id"] for b in batches if b.get("id")]
        counts: dict = {}
        stores: dict = {}
        if batch_ids:
            rows = (db.table("orders").select("batch_id,fulfilment_store_snapshot")
                    .in_("batch_id", batch_ids).limit(10000).execute()) or []
            for r in rows:
                bid = r.get("batch_id")
                counts[bid] = counts.get(bid, 0) + 1
                if r.get('fulfilment_store_snapshot'):stores[bid]=r['fulfilment_store_snapshot']
        for b in batches:
            b["order_count"] = counts.get(b.get("id"), 0)
            b["fulfilment_store"] = stores.get(b.get("id"))
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_batches")
    return jsonify({"batches": batches, "count": len(batches), "limit": limit, "offset": offset}), 200


@admin_bp.route("/delivery-batches/<batch_id>", methods=["GET"])
@require_role("admin")
def get_batch(batch_id):
    # ADM-30
    if not validate_uuid(batch_id):
        return jsonify({"error": MSG.ADMIN_BATCH_NOT_FOUND}), 404
    db = get_user_client()
    try:
        batch = db.table("delivery_batches").select(_BATCH_SELECT).eq("id", batch_id).single().execute()
        if not batch:
            return jsonify({"error": MSG.ADMIN_BATCH_NOT_FOUND}), 404
        assert_can_modify(batch.get("campus_id"))  # RLS already scopes this; app-level backup
        orders = db.table("orders").select(
            "id,status,delivery_address_snapshot,total_amount,created_at,store_id,fulfilment_store_snapshot,"
            "delivery_location_lat,delivery_location_lon,"
            "order_items(name_snapshot,quantity,selected_variations,options_snapshot,order_addon_selections(name_snapshot,quantity))"
        ).eq("batch_id", batch_id).execute() or []
        batch["fulfilment_store"] = next((order.get("fulfilment_store_snapshot") for order in orders if order.get("fulfilment_store_snapshot")), None)
        if batch.get("store_id"):
            riders = get_db().rpc('hg_store_riders', {'p_actor': g.user_id, 'p_campus': batch['campus_id']}) or []
            batch["eligible_riders"] = [rider for rider in riders if batch['store_id'] in (rider.get('store_ids') or [])]
        gate = None
        origin = batch.get("fulfilment_store") or {}
        if origin.get("lat") is not None and origin.get("lon") is not None:
            gate = {"lat": origin["lat"], "lon": origin["lon"]}
        elif batch.get("gate_id"):
            gate = db.table("gates").select("lat,lon").eq("id", batch["gate_id"]).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "get_batch")
    if gate and gate.get("lat") is not None and gate.get("lon") is not None and orders:
        from app.routes.delivery import haversine_km
        with_coords = [o for o in orders if o.get("delivery_location_lat") is not None and o.get("delivery_location_lon") is not None]
        without_coords = [o for o in orders if o not in with_coords]
        sequenced = []
        cur_lat, cur_lon = gate["lat"], gate["lon"]
        remaining = with_coords[:]
        while remaining:
            nearest = min(remaining, key=lambda o: haversine_km(cur_lat, cur_lon, o["delivery_location_lat"], o["delivery_location_lon"]))
            sequenced.append(nearest)
            cur_lat, cur_lon = nearest["delivery_location_lat"], nearest["delivery_location_lon"]
            remaining.remove(nearest)
        orders = sequenced + without_coords
    else:
        orders = sorted(orders, key=lambda o: o.get("created_at") or "")
    batch["orders"] = orders
    return jsonify(batch), 200


def _batch_mutation_body(action, data):
    """Validate transport values before the database checks locked business rows."""
    allowed = {'rider_id', 'zone', 'notes', 'status'} if action == 'update' else {'rider_id', 'zone', 'notes', 'order_ids', 'idempotency_key'}
    if action == 'create':
        allowed.add('window_id')
    if any(key not in allowed for key in data):
        raise ValueError()
    clean = {}
    for key in ('rider_id', 'window_id', 'idempotency_key'):
        if key in data:
            clean[key] = as_uuid(data[key])
            if not clean[key]:
                raise ValueError()
    for key, maximum in (('zone', 100), ('notes', 500)):
        if key in data:
            if data[key] is not None and not isinstance(data[key], str):
                raise ValueError()
            clean[key] = as_text(data[key], maximum) if data[key] else ('' if key == 'zone' else None)
    if action in ('create', 'split'):
        raw_ids = data.get('order_ids')
        if not isinstance(raw_ids, list) or not 1 <= len(raw_ids) <= _MAX_BATCH_ORDERS:
            raise ValueError()
        clean['order_ids'] = [as_uuid(value) for value in raw_ids]
        if None in clean['order_ids'] or len(set(clean['order_ids'])) != len(clean['order_ids']):
            raise ValueError()
        if not clean.get('rider_id') or (action == 'create' and not clean.get('window_id')):
            raise ValueError()
        clean.setdefault('idempotency_key', str(uuid.uuid4()))
    if 'status' in data:
        if data['status'] not in ('assigned', 'completed'):
            raise ValueError()
        clean['status'] = data['status']
    if action == 'update' and not clean:
        raise ValueError()
    return clean


def _batch_transaction(action, batch_id, body):
    try:
        receipt = get_db().rpc('hg_manage_delivery_batch_atomic', {
            'p_actor_id': g.user_id, 'p_action': action,
            'p_batch_id': batch_id, 'p_body': body,
        })
    except (SupabaseError, requests.RequestException) as exc:
        detail = getattr(exc, 'details', {}) or {}
        marker = str(detail.get('message') or exc) if isinstance(detail, dict) else str(exc)
        failures = (
            ('batch_forbidden', MSG.ORDER_ACCESS_DENIED, 403),
            ('batch_not_found', MSG.ADMIN_BATCH_NOT_FOUND, 404),
            ('batch_rider_invalid', MSG.RIDER_CAMPUS_MISMATCH, 400),
            ('batch_invalid', MSG.INVALID_INPUT, 400),
            ('batch_conflict', MSG.BATCH_ACTION_CONFLICT, 409),
        )
        for code, message, status in failures:
            if code in marker:
                return None, (jsonify({'error': message}), status)
        logger.error('Atomic batch %s failed: %s', action, exc)
        return None, (jsonify({'error': MSG.BATCH_ACTION_UNAVAILABLE}), 503)
    if not isinstance(receipt, dict) or not receipt.get('id'):
        return None, (jsonify({'error': MSG.BATCH_ACTION_UNAVAILABLE}), 503)
    return receipt, None


def _batch_saved_effects(action, receipt, body):
    if receipt.get('replayed'):
        return
    app = current_app._get_current_object()
    def notify():
        with app.app_context():
            if receipt.get('notify_rider') and receipt.get('rider_id'):
                _notify_rider_of_batch(receipt['rider_id'], receipt['id'], receipt.get('campus_id'))
            for order_id in receipt.get('newly_assigned') or []:
                try:
                    order = get_db().table('orders').select('*').eq('id', order_id).single().execute()
                    if order:
                        from app.services.order_service import _send_status_notification
                        _send_status_notification(order, 'assigned')
                        if order.get('user_id'):
                            from app.services.gift_service import notify_gift_rider_assigned
                            notify_gift_rider_assigned(order['user_id'], order_id)
                except Exception as exc:
                    logger.warning('Batch order %s saved; assignment notification failed: %s', order_id, exc)
    # Notification delivery does not hold a bulk assignment response open.
    threading.Thread(target=notify, daemon=True).start()
    if not _audit(g.user_id, 'delivery_batches', receipt['id'], action + '_batch',
                  after_data=body, target_campus_id=receipt.get('campus_id')):
        receipt['audit_logged'] = False


@admin_bp.route('/delivery-batches', methods=['POST'])
@require_role('admin')
def create_batch():
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.JSON_OBJECT_REQUIRED}), 400
    try:
        body = _batch_mutation_body('create', data)
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    receipt, failure = _batch_transaction('create', None, body)
    if failure:
        return failure
    _batch_saved_effects('create', receipt, body)
    return jsonify(receipt), 201


@admin_bp.route('/delivery-batches/<batch_id>', methods=['PATCH'])
@require_role('admin')
def update_batch(batch_id):
    if not validate_uuid(batch_id):
        return jsonify({'error': MSG.ADMIN_BATCH_NOT_FOUND}), 404
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.JSON_OBJECT_REQUIRED}), 400
    if data.get('status') == 'cancelled':
        return jsonify({'error': MSG.BATCH_USE_DELETE}), 409
    try:
        body = _batch_mutation_body('update', data)
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    receipt, failure = _batch_transaction('update', batch_id, body)
    if failure:
        return failure
    _batch_saved_effects('update', receipt, body)
    return jsonify(receipt), 200


@admin_bp.route('/delivery-batches/<batch_id>', methods=['DELETE'])
@require_role('admin')
def cancel_batch(batch_id):
    if not validate_uuid(batch_id):
        return jsonify({'error': MSG.ADMIN_BATCH_NOT_FOUND}), 404
    receipt, failure = _batch_transaction('cancel', batch_id, {})
    if failure:
        return failure
    _batch_saved_effects('cancel', receipt, {})
    receipt['message'] = MSG.ADMIN_BATCH_CANCELLED
    return jsonify(receipt), 200


@admin_bp.route('/delivery-batches/<batch_id>/split', methods=['POST'])
@require_role('admin')
def split_batch(batch_id):
    if not validate_uuid(batch_id):
        return jsonify({'error': MSG.ADMIN_BATCH_NOT_FOUND}), 404
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.JSON_OBJECT_REQUIRED}), 400
    try:
        body = _batch_mutation_body('split', data)
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    receipt, failure = _batch_transaction('split', batch_id, body)
    if failure:
        return failure
    _batch_saved_effects('split', receipt, {**body, 'source_batch_id': batch_id})
    return jsonify(receipt), 201


@admin_bp.route("/delivery-batches/<batch_id>/orders", methods=["GET"])
@require_role("admin")
def list_batch_orders(batch_id):
    # ADM-34
    if not validate_uuid(batch_id):
        return jsonify({"error": MSG.ADMIN_BATCH_NOT_FOUND}), 404
    db = get_user_client()
    try:
        batch = db.table("delivery_batches").select("id,campus_id").eq("id", batch_id).single().execute()
        if not batch:
            return jsonify({"error": MSG.ADMIN_BATCH_NOT_FOUND}), 404
        assert_can_modify(batch.get("campus_id"))  # RLS already scopes this; app-level backup
        orders = db.table("orders").select(
            "id,status,delivery_address_snapshot,total_amount,created_at,"
            "order_items(name_snapshot,quantity,selected_variations,options_snapshot,order_addon_selections(name_snapshot,quantity))"
        ).eq("batch_id", batch_id).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_batch_orders")
    return jsonify({"batch_id": batch_id, "orders": orders, "count": len(orders)}), 200

# --- END OF SECTION 3 (delivery batches) ---


# ---------------------------------------------------------------------------
# Promo codes
# ---------------------------------------------------------------------------

PROMO_TYPES = ("percentage", "flat")
PROMO_SCOPES = ("cart", "item")
_PROMO_ALIASES = {"valid_from": "starts_at", "valid_until": "ends_at"}  # the names the API docs used
_PROMO_FIELDS = {
    "code", "description", "discount_type", "discount_value", "min_order_amount", "max_uses",
    "max_uses_per_user", "scope", "starts_at", "ends_at", "campus_id",
    "applicable_item_ids", "applicable_category_ids", "is_active",
}
_PROMO_CODE_RE = re.compile(r"^[A-Z0-9_-]{3,40}$")


class _PromoInputError(ValueError):
    """A validation problem that carries its own user-facing message."""


def _promo_body(data):
    """Rename the documented aliases and reject anything the table cannot store (no silent dropping)."""
    body = {_PROMO_ALIASES.get(k, k): v for k, v in data.items()}
    unknown = sorted(k for k in body if k not in _PROMO_FIELDS)
    if unknown:
        raise _PromoInputError(MSG.PROMO_UNKNOWN_FIELDS.format(fields=", ".join(unknown)))
    return body


def _clean_promo(body, current=None):
    """Validate promo fields. `current` is the stored row when updating. Returns clean values for the keys sent."""
    cur = current or {}
    out = {}
    if "description" in body:
        out["description"] = str(body["description"] or "").strip()[:500] or None
    for key, choices in (("discount_type", PROMO_TYPES), ("scope", PROMO_SCOPES)):
        if key in body:
            ok, message = validate_choice(body[key], choices, key)
            if not ok:
                raise _PromoInputError(message)
            out[key] = body[key]
    if "discount_value" in body:
        try:
            out["discount_value"] = as_number(body["discount_value"], 0.01)
        except ValueError:
            raise _PromoInputError(MSG.PROMO_VALUE_INVALID)
    dtype = out.get("discount_type", cur.get("discount_type"))
    value = out.get("discount_value", cur.get("discount_value"))
    if ("discount_type" in out or "discount_value" in out) and dtype == "percentage" and value is not None and float(value) > 100:
        raise _PromoInputError(MSG.PROMO_PERCENT_TOO_HIGH)
    if "min_order_amount" in body:
        try:
            out["min_order_amount"] = as_number(body["min_order_amount"] or 0, 0)
        except ValueError:
            raise _PromoInputError(MSG.PROMO_MIN_ORDER_INVALID)
    for key in ("max_uses", "max_uses_per_user"):
        if key in body:
            if body[key] is None:
                out[key] = None
                continue
            try:
                out[key] = as_int(body[key], 1, 10_000_000)
            except ValueError:
                raise _PromoInputError(MSG.ADMIN_FIELD_MUST_BE_POSITIVE.format(field=key))
    if out.get("max_uses") is not None and int(cur.get("used_count") or 0) > out["max_uses"]:
        raise _PromoInputError(MSG.PROMO_MAX_USES_BELOW_USED.format(used=int(cur.get("used_count") or 0)))
    for key in ("starts_at", "ends_at"):
        if key in body:
            try:
                out[key] = as_instant(body[key]) if body[key] else None
            except ValueError:
                raise _PromoInputError(MSG.PROMO_DATE_INVALID.format(field=key))
    starts, ends = out.get("starts_at", cur.get("starts_at")), out.get("ends_at", cur.get("ends_at"))
    if starts and ends:
        ok, message = validate_datetime_order(as_instant(starts), as_instant(ends))
        if not ok:
            raise _PromoInputError(message)
    for key in ("applicable_item_ids", "applicable_category_ids"):
        if key in body:
            ids = body[key] or []
            if not isinstance(ids, list) or len(ids) > 200:
                raise _PromoInputError(MSG.PROMO_IDS_INVALID.format(field=key))
            try:
                cleaned = []
                for i in ids:
                    parsed = as_uuid(i)
                    if not parsed:
                        raise ValueError("id")
                    cleaned.append(parsed)
            except ValueError:
                raise _PromoInputError(MSG.PROMO_IDS_INVALID.format(field=key))
            out[key] = cleaned
    if "is_active" in body:
        if not isinstance(body["is_active"], bool):
            raise _PromoInputError(MSG.WINDOW_FLAG_INVALID.format(field="is_active"))
        out["is_active"] = body["is_active"]
    return out


@admin_bp.route("/promo-codes", methods=["GET"])
@require_role("admin")
def list_promos():
    # ADM-35. A campus admin also sees the global (all-campus) codes that apply to their students.
    db = get_user_client()
    try:
        limit, offset = page_args(default_limit=100)
        requested = as_campus_id(request.args.get("campus_id"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    campus_id = resolve_scoped_campus_id(requested)
    try:
        q = campus_or_global(db.table("promo_codes").select("*"), campus_id, none_means_all=True)
        codes = q.order("created_at", ascending=False).limit(limit).offset(offset).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_promos")
    return jsonify(codes), 200


@admin_bp.route("/promo-codes", methods=["POST"])
@require_role("admin")
def create_promo():
    # ADM-36. Campus admin: a code for their own campus. super_admin: a campus code, or a global code (no campus_id).
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    try:
        body = _promo_body(data)
        for f in ("code", "discount_type", "discount_value"):
            if body.get(f) is None:
                raise _PromoInputError(MSG.ADMIN_FIELD_REQUIRED.format(field=f))
        code = body["code"].strip().upper() if isinstance(body["code"], str) else ""
        if not _PROMO_CODE_RE.match(code):
            raise _PromoInputError(MSG.PROMO_CODE_INVALID)
        clean = _clean_promo(dict(body, is_active=True))
        campus_id = resolve_write_campus(as_campus_id(body.get("campus_id")))
    except _PromoInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    payload = dict(clean, code=code, used_count=0, created_by=g.user_id, campus_id=campus_id)
    db = get_user_client()
    try:
        result = db.table("promo_codes").insert(payload)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "create_promo", MSG.PROMO_CODE_EXISTS)
    created = result[0] if isinstance(result, list) and result else result
    audit_ok = _audit(g.user_id, "promo_codes", created.get("id"), "create_promo",
                      after_data={k: payload[k] for k in payload if k != "created_by"}, target_campus_id=campus_id)
    body_out = dict(created)
    if not audit_ok:
        body_out["audit_logged"] = False
    return jsonify(body_out), 201


@admin_bp.route("/promo-codes/<promo_id>", methods=["PATCH"])
@require_role("admin")
def update_promo(promo_id):
    # ADM-37. Global codes can only be changed by super_admin; a code's campus and text cannot be changed.
    if not validate_uuid(promo_id):
        return jsonify({"error": MSG.ADMIN_PROMO_NOT_FOUND}), 404
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    db = get_user_client()
    try:
        existing = db.table("promo_codes").select("*").eq("id", promo_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "update_promo.lookup")
    if not existing:
        return jsonify({"error": MSG.ADMIN_PROMO_NOT_FOUND}), 404
    assert_can_modify(existing.get("campus_id"))
    try:
        body = _promo_body(data)
        for f in ("code", "campus_id"):
            if f in body:
                raise _PromoInputError(MSG.PROMO_FIELD_LOCKED.format(field=f))
        if not body:
            return jsonify({"error": MSG.ERR_BAD_REQUEST}), 400
        safe = _clean_promo(body, current=existing)
    except _PromoInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    try:
        result = db.table("promo_codes").eq("id", promo_id).update(safe)
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "update_promo")
    if not result:
        return jsonify({"error": MSG.UPDATE_NOT_PERMITTED}), 403
    updated = result[0] if isinstance(result, list) else result
    audit_ok = _audit(g.user_id, "promo_codes", promo_id, "update_promo", after_data=safe,
                      before_data={k: existing.get(k) for k in safe}, target_campus_id=existing.get("campus_id"))
    body_out = {"message": MSG.ADMIN_PROMO_UPDATED, "promo_code": updated}
    if not audit_ok:
        body_out["audit_logged"] = False
    return jsonify(body_out), 200


@admin_bp.route("/promo-codes/<promo_id>/uses", methods=["GET"])
@require_role("admin")
def promo_uses(promo_id):
    # ADM-38. used_count on the code is the running counter; total_uses is what the history table holds.
    if not validate_uuid(promo_id):
        return jsonify({"error": MSG.ADMIN_PROMO_NOT_FOUND}), 404
    db = get_user_client()
    try:
        limit, offset = page_args(default_limit=100, max_limit=500)
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    try:
        promo = db.table("promo_codes").select("*").eq("id", promo_id).single().execute()
        if not promo:
            return jsonify({"error": MSG.ADMIN_PROMO_NOT_FOUND}), 404
        # A campus admin sees uses of their own campus's codes; a global code's uses span every campus's
        # users, so those are super_admin-only (promo_code_uses' RLS is campus-scoped the same way).
        assert_can_modify(promo.get("campus_id"))
        uses = (
            db.table("promo_code_uses")
            .select("id,user_id,order_id,discount_amount,created_at,profiles!user_id(full_name,email)")
            .eq("promo_code_id", promo_id)
            .order("created_at", ascending=False)
            .limit(limit).offset(offset)
            .execute()
        ) or []
        total = (
            db.table("promo_code_uses").select("discount_amount", count="exact").eq("promo_code_id", promo_id).limit(1).execute()
        ) or {}
        all_amounts = (
            db.table("promo_code_uses").select("discount_amount").eq("promo_code_id", promo_id).limit(10000).execute()
        ) or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "promo_uses")
    total_discount_given = round(sum(float(u.get("discount_amount") or 0) for u in all_amounts), 2)
    return jsonify({
        "promo_code": promo,
        "total_uses": total.get("count") or 0,
        "total_discount_given": total_discount_given,
        "uses": uses,
        "limit": limit,
        "offset": offset,
    }), 200

# --- END OF SECTION 4 (promo codes) ---


# ---------------------------------------------------------------------------
# Abandoned carts, audit log, cron
# ---------------------------------------------------------------------------

_NUDGE_COOLDOWN_HOURS = 24

# job name -> (expected run interval in minutes, description). Keep in step with celery_app.conf.beat_schedule.
_CRON_INTERVAL_MINUTES = {
    "delivery-pass-renewals":         (60, "every 60 minutes"),
    "auto-prepare-closed-windows":    (60, "every 60 minutes"),
    "birthday-hp":                   (1440, "daily @ 08:00 WAT"),
    "monthly-birthday-report":       (44640, "1st of month @ 07:00 WAT"),
    "tier-grace-period-check":       (1440, "daily @ 03:00 WAT"),
    "recalculate-120day-hp":         (1440, "daily @ 02:00 WAT"),
    "hp-decay-check":                (1440, "daily @ 05:00 WAT"),
    "reset-monthly-leaderboard":     (44640, "1st of month @ 00:01 WAT"),
    "reset-weekly-leaderboard":      (10080, "every Monday @ 00:01 WAT"),
    "scan-abandoned-carts":          (10, "every 10 minutes"),
    "win-back-notifications":        (1440, "daily @ 10:00 WAT"),
    "check-order-locks":             (1440, "daily @ 09:00 WAT"),
    "reset-monthly-hp-tracker":      (44640, "1st of month @ 00:05 WAT"),
    "membership-anniversary-awards": (1440, "daily @ 06:00 WAT"),
    "send-scheduled-blasts":         (15, "every 15 minutes"),
    "automatic-wallet-funding":      (15, "every 15 minutes"),
    "process-scheduled-orders":      (15, "every 15 minutes"),
    "check-post-delivery-nudges":    (60, "every 60 minutes"),
    "grant-monthly-tier-perks":      (44640, "1st of month @ 00:05 WAT"),
    "send-newsletter-campaigns":     (15, "every 15 minutes"),
    "sweep-pending-squad-hp":        (1440, "daily @ 05:30 WAT"),
}


def _cron_intervals():
    from app.tasks.celery_app import celery_app
    intervals = dict(_CRON_INTERVAL_MINUTES)
    for job, key in (("auto-prepare-closed-windows", "auto-prepare-closed-windows"),
                     ("scan-abandoned-carts", "abandoned-cart-scan"),
                     ("process-scheduled-orders", "process-scheduled-orders"),
                     ("check-post-delivery-nudges", "check-post-delivery-nudges"),
                     ("send-newsletter-campaigns", "send-newsletter-campaigns")):
        minutes = 60 // len(celery_app.conf.beat_schedule[key]["schedule"].minute)
        intervals[job] = (minutes, f"every {minutes} minutes")
    return intervals


def _age_minutes(iso_value, now):
    try:
        return (now - datetime.fromisoformat(str(iso_value).replace("Z", "+00:00"))).total_seconds() / 60
    except ValueError:
        return float("inf")


@admin_bp.route("/abandoned-carts", methods=["GET"])
@require_role("admin")
def abandoned_carts():
    # ADM-39. Default to the reminder queue; explicit filters can include recovered history.
    db = get_user_client()
    try:
        limit, offset = page_args(default_limit=100)
        requested = as_campus_id(request.args.get("campus_id"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    campus_id = resolve_scoped_campus_id(requested)
    status = request.args.get("status", "pending")
    if status not in ("all", "pending", "recovered"):
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    try:
        q = db.table("reporting_abandoned_carts").select("*,profiles(full_name,email,phone)")
        if status != "all":
            q = q.eq("is_recovered", status == "recovered")
        if campus_id:
            q = q.eq("campus_id", campus_id)
        carts = q.order("last_active_at.desc,id", ascending=False).limit(limit).offset(offset).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "abandoned_carts")
    if carts:
        try:
            metrics = get_db().rpc('hg_cart_recovery_metrics', {'p_ids': [cart['id'] for cart in carts]})
            if not isinstance(metrics, dict): raise ValueError('Cart reminder metrics unavailable')
            carts = [{**cart, **metrics.get(cart['id'], {})} for cart in carts]
        except (SupabaseError, requests.RequestException, ValueError) as exc:
            return db_error_response(exc, 'abandoned_carts.metrics')
    return jsonify(carts), 200


@admin_bp.route("/abandoned-carts/<cart_id>/nudge", methods=["POST"])
@require_role("admin")
def nudge_cart(cart_id):
    # Manual and automatic reminders claim the same due step; neither can bypass preferences, payment or preparation cutoff.
    if not validate_uuid(cart_id):
        return jsonify({"error": MSG.ADMIN_CART_NOT_FOUND}), 404
    db = get_user_client()
    try:
        cart = db.table("abandoned_carts").select("*").eq("id", cart_id).single().execute()
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "nudge_cart.lookup")
    if not cart:
        return jsonify({"error": MSG.ADMIN_CART_NOT_FOUND}), 404
    assert_can_modify(cart.get("campus_id"))  # RLS already scopes this; app-level backup (this one also sends a notification)
    if cart.get("is_recovered"):
        return jsonify({"error": MSG.ADMIN_CART_ALREADY_RECOVERED}), 409
    user_id = cart.get("user_id")
    try:
        from app.services.cart_recovery import nudge
        result = nudge(cart)
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, "nudge_cart.capture")
    if not result or not result.get('saved'):
        return jsonify({'error': 'No reminder queued: it is not due, the cart changed, preparation has started, or notification preferences are disabled.'}), 409
    _audit(g.user_id, "abandoned_carts", cart_id, "nudge_cart", after_data={"user_id": user_id},
           target_campus_id=cart.get("campus_id"))
    return jsonify({"message": MSG.ADMIN_RECOVERY_NUDGE_SENT}), 200


@admin_bp.route("/audit-log", methods=["GET"])
@require_role("admin")
def audit_log():
    """
    View admin audit log with pagination and filters (admin only).
    ---
    tags: [Admin]
    parameters:
      - in: query
        name: limit
        type: integer
        default: 50
      - in: query
        name: offset
        type: integer
        default: 0
      - in: query
        name: entity_type
        type: string
      - in: query
        name: entity_id
        type: string
      - in: query
        name: action
        type: string
      - in: query
        name: actor_id
        type: string
      - in: query
        name: from_date
        type: string
        format: date
      - in: query
        name: to_date
        type: string
        format: date
      - in: query
        name: campus_id
        type: string
        description: super_admin only — a campus admin is always scoped to their own campus
    responses:
      200:
        description: Audit log entries with pagination metadata
    """
    # ADM-41. Filters: entity_type, entity_id, action, actor_id, from_date, to_date (WAT days), campus_id (super_admin).
    db = get_user_client()
    try:
        limit, offset = page_args()
        requested = as_campus_id(request.args.get("campus_id"))
        actor_id = as_uuid(request.args.get("actor_id"))
        from_date = as_date(request.args["from_date"]) if request.args.get("from_date") else None
        to_date = as_date(request.args["to_date"]) if request.args.get("to_date") else None
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    campus_id = resolve_scoped_campus_id(requested)
    try:
        q = db.table("admin_audit_logs").select("*")
        if campus_id:
            q = q.eq("campus_id", campus_id)
        for key in ("entity_type", "entity_id", "action"):
            value = (request.args.get(key) or "").strip()[:100]
            if value:
                q = q.eq(key, value)
        if actor_id:
            q = q.eq("actor_id", actor_id)
        if from_date:
            q = q.gte("created_at", wat_day_bounds_utc(from_date)[0])
        if to_date:
            q = q.lt("created_at", wat_day_bounds_utc(to_date)[1])
        logs = q.order("created_at", ascending=False).limit(limit).offset(offset).execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "audit_log")
    return jsonify({"logs": logs, "count": len(logs), "limit": limit, "offset": offset}), 200


@admin_bp.route("/cron/<job_name>", methods=["POST"])
@require_role("super_admin")
def run_cron_job(job_name):
    """
    Manually trigger a scheduled cron job (super_admin only).
    Useful for testing or forcing an immediate run without waiting for Celery beat.
    ---
    tags: [Admin]
    parameters:
      - in: path
        name: job_name
        type: string
        required: true
        enum:
          - birthday-hp
          - reset-monthly-leaderboard
          - reset-weekly-leaderboard
          - recalculate-120day-hp
          - tier-grace-period-check
          - hp-decay-check
          - scan-abandoned-carts
          - monthly-birthday-report
          - win-back-notifications
          - check-order-locks
          - reset-monthly-hp-tracker
          - membership-anniversary-awards
          - send-scheduled-notifications
          - send-scheduled-blasts
          - process-scheduled-orders
          - check-post-delivery-nudges
          - grant-monthly-tier-perks
    responses:
      202:
        description: Job started in the background
      404:
        description: Unknown job name
    """
    # ADM-42. The manual-trigger audit row is now written here (request context, real actor) instead of
    # inside the background thread, where it had no request and was silently denied by RLS.
    from app.tasks.scheduled import (
        birthday_hp_awards,
        reset_monthly_leaderboard,
        reset_weekly_leaderboard,
        recalculate_120day_hp,
        tier_grace_period_check,
        scan_abandoned_carts,
        monthly_birthday_report,
        hp_decay_check,
        win_back_notifications,
        check_order_locks,
        reset_monthly_hp_tracker,
        membership_anniversary_awards,
        send_scheduled_notifications,
        send_scheduled_blasts,
        automatic_wallet_funding,
        delivery_pass_renewals,
        process_scheduled_orders,
        auto_prepare_closed_windows,
    )
    from app.tasks.scheduled import check_post_delivery_nudges, grant_monthly_tier_perks

    task_map = {
        "birthday-hp":                   birthday_hp_awards,
        "reset-monthly-leaderboard":     reset_monthly_leaderboard,
        "reset-weekly-leaderboard":      reset_weekly_leaderboard,
        "recalculate-120day-hp":         recalculate_120day_hp,
        "tier-grace-period-check":       tier_grace_period_check,
        "scan-abandoned-carts":          scan_abandoned_carts,
        "monthly-birthday-report":       monthly_birthday_report,
        "hp-decay-check":                hp_decay_check,
        "win-back-notifications":        win_back_notifications,
        "check-order-locks":             check_order_locks,
        "reset-monthly-hp-tracker":      reset_monthly_hp_tracker,
        "membership-anniversary-awards": membership_anniversary_awards,
        "send-scheduled-notifications":  send_scheduled_notifications,
        "send-scheduled-blasts":         send_scheduled_blasts,
        "automatic-wallet-funding":      automatic_wallet_funding,
        "delivery-pass-renewals":         delivery_pass_renewals,
        "process-scheduled-orders":      process_scheduled_orders,
        "auto-prepare-closed-windows":    auto_prepare_closed_windows,
        "check-post-delivery-nudges":    check_post_delivery_nudges,
        "grant-monthly-tier-perks":      grant_monthly_tier_perks,
    }

    task_fn = task_map.get(job_name)
    if not task_fn:
        return jsonify({
            "error": MSG.ADMIN_UNKNOWN_CRON_JOB.format(job=job_name),
            "available_jobs": sorted(task_map.keys()),
        }), 404

    import threading
    triggered_by = g.user_id
    flask_app = current_app._get_current_object()
    # Recorded here, in the request, where the actor is known. (The old call inside the thread had no user or
    # request, was denied by the audit table's row-level security and was swallowed, so no manual run was ever recorded.)
    audit_ok = _audit(triggered_by, "cron_jobs", job_name, "manual_trigger", after_data={"source": "manual"})

    def _run():
        # The job records its own outcome (success, failed or skipped) through with_cron_logging.
        with flask_app.app_context():
            try:
                task_fn.apply().get(timeout=300)
            except Exception as exc:
                logger.error("cron/%s background run failed: %s", job_name, exc)

    t = threading.Thread(target=_run, daemon=True)
    t.start()
    body = {"job": job_name, "status": "started", "triggered_by": triggered_by, "note": MSG.ADMIN_JOB_RUNNING}
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), 202


@admin_bp.route("/birthday-check", methods=["GET"])
@require_role("admin")
def birthday_check():
    """Today's celebrants and whether each was actually paid (admin only).

    The 30 Nov 2026 miss was invisible: one celebrant got nothing and nothing
    anywhere said so. This is the same-day view - a celebrant with no birthday
    transaction that year appears here as missing, so a gap is seen on the day
    rather than at month end. Read-only; it never awards anything.
    ---
    tags: [Admin]
    parameters:
      - in: query
        name: day
        type: string
        description: ISO date to check (defaults to today in WAT)
    responses:
      200:
        description: Celebrants for the day, each with paid/missing and the resolved amount
    """
    from datetime import date as _date
    day = request.args.get("day")
    if day:
        try:
            _date.fromisoformat(day)
        except ValueError:
            return jsonify({"error": MSG.INVALID_DATE_FORMAT}), 400
    try:
        rows = get_db().rpc("hg_birthday_miss_check", {"p_day": day}) or []
    except Exception as exc:                                       # noqa: BLE001
        logger.warning("birthday_check unavailable: %s", exc)
        return jsonify({"error": MSG.SERVICE_UNAVAILABLE}), 503
    missing = [r for r in rows if isinstance(r, dict) and r.get("missing")]
    return jsonify({"day": day, "celebrants": rows,
                    "missing_count": len(missing), "missing": missing}), 200


@admin_bp.route("/cron/status", methods=["GET"])
@require_role("admin")
def cron_status():
    """
    Show last run time, result, and status of every cron job (admin only).
    Reads from admin_audit_logs — any job that has never been manually triggered
    will show as 'never_run'. Silent failures in background threads are surfaced
    by cross-referencing the last trigger time against expected schedule cadence.
    ---
    tags: [Admin]
    responses:
      200:
        description: Cron job status map
    """
    # ADM-43. status now distinguishes ok / failed / overdue / never_run using the *last success*,
    # not just the last trigger (a job that keeps failing every run used to show as "ok").
    db = get_db()
    intervals = _cron_intervals()
    KNOWN_JOBS = list(intervals)
    try:
        now = datetime.now(timezone.utc)
        status_map = {}
        rows = db.rpc("hg_cron_execution_summary", {"p_jobs": KNOWN_JOBS}) or []
        summaries = {row["job"]: row for row in rows}
        for job in KNOWN_JOBS:
            summary = summaries.get(job, {})
            last = summary.get("last_run")
            last_success = summary.get("last_success")
            interval, cadence = intervals[job]
            if not last:
                status = "never_run"
            elif str(last.get("action", "")).endswith("_failed"):
                status = "failed"
            elif (job == "delivery-pass-renewals"
                  and last.get("action") == "scheduled_execution_skipped"
                  and ((last.get("after_value") or {}).get("result") or {}).get("reason") == "delivery_pass_disabled"
                  and _age_minutes(last["created_at"], now) <= 2 * interval):
                status = "disabled"
            elif not last_success or _age_minutes(last_success["created_at"], now) > 2 * interval:
                status = "overdue"
            else:
                status = "ok"
            status_map[job] = {
                "status": status,
                "last_triggered": last["created_at"] if last else None,
                "last_action": last.get("action") if last else None,
                "last_success": last_success["created_at"] if last_success else None,
                "triggered_by": last.get("actor_id") if last else None,
                "last_result": last.get("after_value") if last else None,
                "cadence": cadence,
            }
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "cron_status")
    counts = {s: sum(1 for v in status_map.values() if v["status"] == s) for s in ("ok", "failed", "overdue", "never_run", "disabled")}
    return jsonify({
        "checked_at": now.isoformat(),
        "jobs": status_map,
        "summary": dict(counts, total=len(KNOWN_JOBS)),
    }), 200

# --- END OF SECTION 5 (abandoned carts, audit log, cron) ---


# ---------------------------------------------------------------------------
# HP bulk grant, HP report, campuses, reviews
# ---------------------------------------------------------------------------

_BULK_GRANT_MAX = 500
_GRANT_NAMESPACE = uuid.UUID("6b1a0d9e-5a3c-4c55-9f0e-2b6f7b1c9a10")
_GRANT_WINDOW_SECONDS = 600


class _GrantInputError(ValueError):
    """A validation problem that carries its own user-facing message."""


def _grant_id(actor_id, amount, reason, recipient_ids):
    """One id per bulk grant. It becomes the HP transaction's reference id, and the database refuses a
    second transaction with the same (user, type, reference), so repeating the same request within ten
    minutes credits nobody twice. The client may send its own `grant_id` to make a retry safe for longer."""
    bucket = int(datetime.now(timezone.utc).timestamp() // _GRANT_WINDOW_SECONDS)
    raw = json.dumps([str(actor_id), amount, reason, sorted(recipient_ids), bucket])
    return str(uuid.uuid5(_GRANT_NAMESPACE, hashlib.sha256(raw.encode()).hexdigest()))


def _notify_grant(recipients, amount, reason, flask_app):
    """Tell each credited user, off the request thread. A failed message never affects the grant."""
    def _run():
        with flask_app.app_context():
            for uid, campus in recipients:
                try:
                    send_notification(uid, "hp_admin_grant", template_data={"hp": amount, "reason": reason}, campus_id=campus)
                except Exception as e:  # broad on purpose: the HP is already credited
                    logger.error("bulk_grant_hp: notification failed for %s: %s", uid, e)
    threading.Thread(target=_run, daemon=True).start()


def _hp_grant_denied(exc) -> bool:
    """True when the database refused the segment query for want of admin rights.

    hg_hp_grant_segment now requires the caller to be an admin of p_campus or a
    super_admin. That refusal must read as 403, not as a generic failure.
    """
    details = getattr(exc, "details", None)
    code = str((details or {}).get("code") or "") if isinstance(details, dict) else ""
    if code == "42501" or getattr(exc, "status_code", None) == 403:
        return True
    text = str(exc).lower()
    return any(m in text for m in (
        "not an admin", "must be an admin", "admin of p_campus", "admin of the campus",
        "requires an admin", "only admin", "insufficient privilege",
        "insufficient_privilege",                      # the live wording (SQLSTATE 42501)
        "permission denied",
    ))


@admin_bp.route("/hp/bulk-grant", methods=["POST"])
@require_role("admin")
def bulk_grant_hp():
    """
    Grant HP to a segment of users, or an explicit list (admin only).
    Send dry_run: true first — the response carries the grant_id to reuse for a safe retry.
    ---
    tags: [Admin]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [amount, reason]
          properties:
            amount: {type: integer}
            reason: {type: string}
            dry_run: {type: boolean, default: false}
            grant_id: {type: string, description: Optional — reuse the grant_id from a dry run to retry safely}
            user_ids: {type: array, items: {type: string}, description: Explicit recipients (max 500)}
            tier_slug: {type: string, description: Segment by tier instead of an explicit list}
            last_order_before: {type: string, format: date}
            last_order_after: {type: string, format: date}
            campus_id: {type: string}
    responses:
      200:
        description: Grant result (or dry-run preview)
      400:
        description: Validation error
    """
    # ADM-44
    from app.services.hp_service import award_active_hp
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    try:
        try:
            amount = as_int(data.get("amount"), 1, 100000)
        except ValueError as exc:
            raise _GrantInputError(MSG.HP_GRANT_AMOUNT_INVALID) from exc
        try:
            reason = as_text(data.get("reason"), 200)
        except ValueError:
            raise _GrantInputError(MSG.ADMIN_REASON_REQUIRED)
        dry_run = data.get("dry_run", False)
        if not isinstance(dry_run, bool):
            raise _GrantInputError(MSG.WINDOW_FLAG_INVALID.format(field="dry_run"))
        explicit = data.get("user_ids")
        if "user_ids" in data and explicit is None:
            raise ValueError("user_ids")
        if explicit is not None:
            if not isinstance(explicit, list) or len(explicit) > _BULK_GRANT_MAX:
                raise _GrantInputError(MSG.BULK_GRANT_TOO_MANY.format(max=_BULK_GRANT_MAX))
            explicit = list(dict.fromkeys(as_uuid(i) for i in explicit))
            if None in explicit:
                raise ValueError("user_ids")
        tier_slug = data.get("tier_slug")
        if tier_slug is not None:
            tier_slug = as_text(tier_slug, 50).lower()
        before = as_date(data["last_order_before"]) if data.get("last_order_before") else None
        after = as_date(data["last_order_after"]) if data.get("last_order_after") else None
        supplied_grant_id = as_uuid(data.get("grant_id"))
        requested_campus = as_campus_id(data.get("campus_id"))
    except _GrantInputError as e:
        return jsonify({"error": str(e)}), 400
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    db = get_user_client()
    campus_id = resolve_scoped_campus_id(requested_campus)
    # A campus admin must never run an unscoped segment: hg_hp_grant_segment now
    # rejects it on the database side, but a clean 400 beats an opaque RPC error.
    if campus_id is None and getattr(g, "user_role", None) != "super_admin":
        return jsonify({"error": MSG.ACCOUNT_NO_CAMPUS}), 400
    skipped = []
    try:
        if explicit is not None and not explicit:
            profiles = []
        elif explicit is not None:
            q = db.table("profiles").select("id,full_name,campus_id").in_("id", explicit).eq("is_active", True).neq("id", g.user_id)
            if campus_id:
                q = q.eq("campus_id", campus_id)
            profiles = q.execute() or []
            found = {p["id"] for p in profiles}
            skipped = [i for i in explicit if i not in found]
        else:
            tier_id = None
            if tier_slug:
                tier_row = db.table("hp_tiers").select("id").eq("slug", tier_slug).single().execute()
                if not tier_row:
                    return jsonify({"error": MSG.ADMIN_TIER_NOT_FOUND.format(slug=tier_slug)}), 400
                tier_id = tier_row["id"]
            profiles = db.rpc("hg_hp_grant_segment", {
                "p_campus": campus_id,
                "p_tier": tier_id,
                "p_last_order_before": wat_day_bounds_utc(before)[0] if before else None,
                "p_last_order_after": wat_day_bounds_utc(after)[0] if after else None,
                "p_exclude": g.user_id,
                "p_limit": _BULK_GRANT_MAX + 1,
            }) or []
    except (SupabaseError, requests.RequestException) as e:
        if _hp_grant_denied(e):
            logger.warning("bulk_grant_hp: segment query refused — %s", e)
            return jsonify({"error": MSG.RESOURCE_ACCESS_DENIED}), 403
        return db_error_response(e, "bulk_grant_hp.segment")
    if len(profiles) > _BULK_GRANT_MAX:
        return jsonify({"error": MSG.BULK_GRANT_TOO_MANY.format(max=_BULK_GRANT_MAX)}), 400
    grant_id = supplied_grant_id or _grant_id(g.user_id, amount, reason, [p["id"] for p in profiles])
    if dry_run:
        return jsonify({
            "dry_run": True,
            "grant_id": grant_id,
            "matched_count": len(profiles),
            "matched_user_ids": [p["id"] for p in profiles],
            "skipped_user_ids": skipped,
            "amount_per_user": amount,
            "total_hp_to_award": amount * len(profiles),
            "reason": reason,
        }), 200
    if not profiles:
        return jsonify({"error": MSG.BULK_GRANT_NO_RECIPIENTS, "skipped_user_ids": skipped}), 400

    awarded, replayed, failed = [], [], []
    for p in profiles:
        try:
            result = award_active_hp(
                user_id=p["id"], amount=amount, txn_type="earn",
                reference_id=grant_id, reference_type="admin_grant", source_type="admin_grant",
                notes=f"Bulk grant: {reason}", issued_by_admin_id=g.user_id,
                apply_multiplier=False, campus_id=p.get("campus_id"),
            )
            (replayed if result.get("replayed") else awarded).append(p)
        except Exception as exc:  # broad on purpose: one user's failure must not stop the others
            logger.error("bulk_grant_hp: %s failed for %s: %s", grant_id, p["id"], exc)
            failed.append({"user_id": p["id"], "error": MSG.BULK_GRANT_USER_FAILED})
    audit_ok = _audit(g.user_id, "profiles", grant_id, "bulk_hp_grant", after_data={
        "grant_id": grant_id, "amount": amount, "reason": reason,
        "awarded": [p["id"] for p in awarded], "already_granted": [p["id"] for p in replayed],
        "failed": [f["user_id"] for f in failed],
    }, target_campus_id=campus_id)
    if awarded:
        _notify_grant([(p["id"], p.get("campus_id")) for p in awarded], amount, reason, current_app._get_current_object())
    body = {
        "grant_id": grant_id,
        "awarded_count": len(awarded),
        "already_granted_count": len(replayed),
        "failed_count": len(failed),
        "amount_per_user": amount,
        "total_hp_awarded": amount * len(awarded),
        "reason": reason,
        "skipped_user_ids": skipped,
        "failed": failed,
    }
    if not audit_ok:
        body["audit_logged"] = False
    return jsonify(body), (502 if failed and not awarded and not replayed else 200)


@admin_bp.route("/hp/report", methods=["GET"])
@require_role("admin")
def hp_report():
    """
    HP program summary: total issued/spent/expired, net in system, top earners (admin only).
    ---
    tags: [Admin]
    responses:
      200:
        description: HP program report
    """
    # ADM-45. Totals come from get_hp_program_report_summary (A-17): earned, spent and expired are counted by type.
    db = get_user_client()
    try:
        summary = db.rpc("get_hp_program_report_summary", {"p_today_date": today_wat().isoformat()}) or {}
        top_rows = (
            db.table("profiles").select("id,full_name,hp_balance,current_tier_id,campus_id")
            .order("hp_balance", ascending=False).limit(10).execute()
        ) or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "hp_report")
    issued = int(summary.get("total_issued") or 0)
    spent = int(summary.get("total_spent") or 0)
    expired = int(summary.get("total_expired") or 0)
    return jsonify({
        "total_hp_issued": issued,
        "total_hp_spent": spent,
        "total_hp_expired": expired,
        "net_hp_in_system": issued - spent - expired,
        "hp_issued_today": int(summary.get("issued_today") or 0),
        "users_by_tier": summary.get("users_by_tier") or {},
        "top_earners": top_rows,
    }), 200


@admin_bp.route("/hp/pending-squad", methods=["GET"])
@require_role("admin")
def hp_pending_squad():
    """
    Admin: unclaimed squad HP report (A9). Campus admin sees own campus, super_admin sees all.
    Uses authenticated RPC `public.get_pending_squad_hp_report(p_stale_days integer DEFAULT 14)` — test-2 contract.
    ---
    tags: [Admin]
    parameters:
      - in: query
        name: campus_id
        type: string
        description: Optional campus filter (super_admin only)
      - in: query
        name: stale_days
        type: integer
        default: 14
        description: Age threshold for report (p_stale_days)
    responses:
      200:
        description: Pending squad HP report
    """
    from app.middleware.auth import resolve_scoped_campus_id
    from app.services.squad_service import get_pending_squad_hp_report as fallback_report

    # Campus scoping is enforced inside the RPC via auth.uid() -> profiles role/campus_id.
    # We still resolve for fallback path and for validation of super_admin ?campus_id= override.
    scoped_campus_id = resolve_scoped_campus_id(request.args.get("campus_id"))
    # p_stale_days is the only argument on test-2, defaults to 14
    stale_days_raw = request.args.get("stale_days", "14")
    try:
        stale_days = int(stale_days_raw)
        if stale_days < 0 or stale_days > 365:
            raise ValueError()
    except ValueError:
        return jsonify({"error": "stale_days must be an integer between 0 and 365"}), 400

    db = get_user_client()  # authenticated RPC per spec — required so auth.uid() resolves
    try:
        # Exact test-2 signature: public.get_pending_squad_hp_report(p_stale_days integer DEFAULT 14) RETURNS jsonb
        # SECURITY DEFINER, EXECUTE granted to authenticated/service_role.
        # Scoping (confirmed on test-2): looks up caller's role and campus_id from profiles using auth.uid().
        # If caller isn't admin/super_admin → insufficient_privilege. super_admin sees all campuses.
        # admin sees only rows where pending_squad_hp.campus_id = own campus. Only status='pending' included.
        # Because it returns JSONB and already scopes, route must return it unchanged — no Flask campus filtering.
        try:
            rpc_result = db.rpc("get_pending_squad_hp_report", {"p_stale_days": stale_days})
            if rpc_result is not None:
                # Return JSONB as-is per requirement — do NOT mutate structure for campus filtering.
                return jsonify(rpc_result), 200
        except Exception as rpc_exc:
            import logging
            logging.getLogger(__name__).warning("hp_pending_squad: RPC get_pending_squad_hp_report failed, falling back: %s", rpc_exc)

        # Fallback service-client report (used when RPC unavailable offline) — mimics same scoping logic
        report = fallback_report(campus_id=scoped_campus_id, p_stale_days=stale_days)
        # Fallback already includes p_stale_days, but ensure
        report["p_stale_days"] = stale_days
        return jsonify(report), 200
    except Exception as e:
        return db_error_response(e, "hp_pending_squad")


def _campus_setup_fields(data, creating=False):
    import re
    result = {}
    for field, limit in (("name", 128), ("slug", 80)):
        if field in data or creating:
            result[field] = as_text(data.get(field), limit)
    if "slug" in result and not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", result["slug"]):
        raise ValueError("Invalid slug")
    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            raise ValueError("Invalid active flag")
        result["is_active"] = data["is_active"]
    return result


@admin_bp.route("/campuses", methods=["POST"])
@require_role("super_admin")
def create_campus():
    import uuid
    data = get_json_object()
    try:
        if data is None:
            raise ValueError
        row = _campus_setup_fields(data, creating=True)
        request_id = data.get("request_id") or str(uuid.uuid4())
        if not isinstance(request_id, str) or not validate_uuid(request_id):
            raise ValueError
        request_id = str(uuid.UUID(request_id))
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    row.update({"id": request_id, "is_active": row.get("is_active", True), "is_default": False})
    db = get_db()  # campuses intentionally has read-only client policies; fresh super-admin middleware authorizes writes.
    try:
        saved = db.table("campuses").insert(row).execute()
    except SupabaseError as exc:
        if str((exc.details or {}).get("code")) == "23505":
            existing = db.table("campuses").select("*").eq("id", request_id).single().execute()
            if existing and all(existing.get(k) == v for k, v in row.items()):
                return jsonify(existing), 200
            return jsonify({"error": MSG.CAMPUS_WRITE_CONFLICT}), 409
        return db_error_response(exc, "create_campus")
    campus = saved[0] if isinstance(saved, list) else saved
    _audit(g.user_id, "campuses", request_id, "create_campus", row, target_campus_id=request_id)
    # Team workspace tables/settings are seeded per campus. Without this the new
    # campus's /team page answers 400 until something else fills the gap. It is a
    # one-shot seed: the campus never existed before, so nothing can be lost.
    try:
        db.rpc("hg_team_seed_campus", {"p_campus": request_id})
    except Exception as exc:                                   # noqa: BLE001
        logger.warning("create_campus: team workspace seed deferred for %s: %s", request_id, exc)
    return jsonify(campus), 201


@admin_bp.route("/campuses/<campus_id>", methods=["PATCH"])
@require_role("super_admin")
def update_campus(campus_id):
    if not validate_uuid(campus_id):
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    data = get_json_object()
    try:
        if data is None:
            raise ValueError
        patch = _campus_setup_fields(data)
        if not patch:
            raise ValueError
        expected_updated_at = as_instant(data.get("expected_updated_at"))
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    db = get_db()
    existing = db.table("campuses").select("*").eq("id", campus_id).single().execute()
    if not existing:
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    if existing.get("is_default") and patch.get("is_active") is False:
        return jsonify({"error": MSG.CAMPUS_DEFAULT_ACTIVE_REQUIRED}), 409
    try:
        patch["updated_at"] = datetime.now(timezone.utc).isoformat()
        saved = db.table("campuses").eq("id", campus_id).eq("updated_at", expected_updated_at).update(patch)
    except SupabaseError as exc:
        if str((exc.details or {}).get("code")) == "23505":
            return jsonify({"error": MSG.CAMPUS_WRITE_CONFLICT}), 409
        return db_error_response(exc, "update_campus")
    if not saved:
        return jsonify({"error": MSG.CAMPUS_EDIT_CONFLICT}), 409
    _audit(g.user_id, "campuses", campus_id, "update_campus", patch, before_data=existing, target_campus_id=campus_id)
    return jsonify(saved[0] if isinstance(saved, list) else saved), 200


@admin_bp.route("/campuses", methods=["GET"])
@require_role("admin")
def list_campuses():
    """
    List all campuses, including inactive ones (admin only).
    ---
    tags: [Admin]
    responses:
      200:
        description: Campuses
    """
    # ADM-46. Campus details are public (the sign-up list); this admin list also shows inactive campuses.
    db = get_user_client()
    try:
        campuses = db.table("campuses").select("*").order("name").execute() or []
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_campuses")
    return jsonify(campuses), 200


@admin_bp.route("/reviews", methods=["GET"])
@require_role("admin")
def list_reviews():
    """
    List order reviews with filters (admin only).
    ---
    tags: [Admin]
    parameters:
      - in: query
        name: rating
        type: integer
      - in: query
        name: kitchen_rating
        type: integer
      - in: query
        name: rider_rating
        type: integer
      - in: query
        name: is_flagged
        type: boolean
      - in: query
        name: campus_id
        type: string
        description: super_admin only
    responses:
      200:
        description: Reviews
    """
    # ADM-47. Filters: rating, kitchen_rating, rider_rating (1-5), is_flagged, campus_id (super_admin).
    db = get_user_client()
    try:
        limit, offset = page_args()
        requested = as_campus_id(request.args.get("campus_id"))
        ratings = {}
        for key in ("rating", "kitchen_rating", "rider_rating"):
            if request.args.get(key):
                ratings[key] = as_int(request.args[key], 1, 5)
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    flagged = request.args.get("is_flagged")
    if flagged not in (None, "", "true", "false"):
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    campus_id = resolve_scoped_campus_id(requested)
    try:
        q = db.table("order_reviews").select(
            "*,profiles!user_id(full_name,email),orders!order_id(id,status,total_amount)", count="exact"
        )
        if campus_id:
            q = q.eq("campus_id", campus_id)
        for key, value in ratings.items():
            q = q.eq(key, value)
        if flagged:
            q = q.eq("is_flagged", flagged == "true")
        res = q.order("created_at", ascending=False).order("id", ascending=False).limit(limit).offset(offset).execute() or {}
    except (SupabaseError, requests.RequestException) as e:
        return db_error_response(e, "list_reviews")
    reviews = res.get("data") or []
    return jsonify({"reviews": reviews, "total": res.get("count") or 0, "limit": limit, "offset": offset}), 200

@admin_bp.route("/reviews/<review_id>/flag", methods=["PATCH"])
@require_role("admin")
def flag_review(review_id):
    """Mark an existing review for staff follow-up; never edit ratings or awards."""
    data = get_json_object()
    if data is None or set(data) != {"is_flagged", "expected_flagged", "expected_updated_at"}:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    if not isinstance(data["is_flagged"], bool) or (data["expected_flagged"] is not None and not isinstance(data["expected_flagged"], bool)):
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    try:
        expected_time = as_instant(data["expected_updated_at"]) if data["expected_updated_at"] is not None else None
    except ValueError:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    db = get_user_client()
    existing, error = fetch_or_403(db, "order_reviews", review_id, not_found_msg=MSG.REVIEW_NOT_FOUND)
    if error:
        return error
    assert_can_modify(existing.get("campus_id"))
    if existing.get("is_flagged") is data["is_flagged"]:
        return jsonify(existing), 200
    if existing.get("is_flagged") is not data["expected_flagged"]:
        return jsonify({"error": MSG.REVIEW_FLAG_CONFLICT}), 409
    patch = {"is_flagged": data["is_flagged"], "updated_at": datetime.now(timezone.utc).isoformat()}
    try:
        query = db.table("order_reviews").eq("id", review_id)
        query = query.is_("is_flagged", "null") if data["expected_flagged"] is None else query.eq("is_flagged", data["expected_flagged"])
        query = query.is_("updated_at", "null") if expected_time is None else query.eq("updated_at", expected_time)
        rows = query.update(patch)
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, "flag_review")
    if not rows:
        return jsonify({"error": MSG.REVIEW_FLAG_CONFLICT}), 409
    row = rows[0] if isinstance(rows, list) else rows
    _audit(g.user_id, "order_reviews", review_id, "review_follow_up", before_data={"is_flagged": existing.get("is_flagged")}, after_data={"is_flagged": row.get("is_flagged")}, target_campus_id=existing.get("campus_id"))
    return jsonify(row), 200


# --- END OF SECTION 6 (HP bulk-grant/report, campuses, reviews) ---


# ---------------------------------------------------------------------------
# Exclusive spin prize pool
# ---------------------------------------------------------------------------
# NOTE: these 4 handlers were flagged "file not identified" in the fixes doc (audited
# from the flow description, not a known file) — confirmed they live here, in this same
# admin_bp blueprint block. The doc explicitly scopes their fix to 3 small patches
# (B-34/B-35/B-36), not a full rewrite, so the rest of each handler is left as it was.

def _exclusive_spin_validity_days():
    row = (get_db().table('system_settings').select('value')
           .eq('key', 'exclusive_spin_validity_days').is_('campus_id', 'null').single().execute())
    raw = row.get('value') if row and row.get('value') is not None else current_app.config['EXCLUSIVE_SPIN_VALIDITY_DAYS']
    return as_int(raw, 1, 365)

@admin_bp.route("/exclusive-spin-pool", methods=["GET"])
@require_role("admin")
def list_spin_pool():
    """List all exclusive spin prize-pool entries (odds/weights), not fulfilment records."""
    # No change needed here (confirmed correct against live RLS).
    db = get_user_client()
    campus_id = resolve_scoped_campus_id(request.args.get("campus_id"))
    q = db.table("exclusive_spin_prizes").select("*").order("weight", ascending=False)
    if campus_id:
        q = q.or_(f"campus_id.eq.{campus_id},campus_id.is.null")
    prizes = q.execute() or []
    try:
        validity_days = _exclusive_spin_validity_days()
    except Exception:
        logger.exception('list_spin_pool: credit validity unavailable')
        return jsonify({'error': MSG.SPIN_GRANT_SERVICE_UNAVAILABLE}), 503
    return jsonify({"prizes": prizes, 'credit_validity_days': validity_days}), 200


@admin_bp.route("/exclusive-spin-pool", methods=["POST"])
@require_role("admin")
def create_spin_pool_prize():
    """Create a new exclusive spin prize-pool entry."""
    db = get_user_client()
    data = get_json_object()
    try:
        safe = validate_spin_prize(data)
        requested = as_campus_id(data.get('campus_id'))
        request_id = as_uuid(data.get('request_id')) or str(uuid.uuid4())
    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400
    if getattr(g, 'user_role', None) == 'super_admin':
        campus_id = requested  # Explicit NULL means global even with a selected header.
    else:
        if requested and requested != getattr(g, 'campus_id', None):
            return jsonify({'error': MSG.RESOURCE_ACCESS_DENIED}), 403
        campus_id = getattr(g, 'campus_id', None)
    if campus_id and not get_db().table('campuses').select('id').eq('id', campus_id).eq('is_active', True).single().execute():
        return jsonify({'error': MSG.CAMPUS_NOT_FOUND}), 400
    row = {**safe, 'id': request_id, 'is_active': safe.get('is_active', True), 'campus_id': campus_id}
    try:
        result = db.table('exclusive_spin_prizes').insert(row).execute()
    except SupabaseError as exc:
        if str((exc.details or {}).get('code')) == '23505':
            existing = db.table('exclusive_spin_prizes').select('*').eq('id', request_id).single().execute()
            if existing and all(existing.get(k) == v for k, v in row.items()):
                return jsonify(existing), 200
            return jsonify({'error': MSG.SPIN_POOL_WRITE_CONFLICT}), 409
        return db_error_response(exc, 'create_spin_pool_prize')

    row = result[0] if isinstance(result, list) else result
    return jsonify(row), 201


@admin_bp.route("/exclusive-spin-grant", methods=["POST"])
@require_role("admin")
def grant_exclusive_spins():
    """
    Grant exclusive-spin credits to one user (admin only).
    Body: { "user_id": "<uuid>", "spins": 1, "validity_days": 60, "reason": "..." }
    ---
    tags: [Admin]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [user_id]
          properties:
            user_id: {type: string, format: uuid}
            spins: {type: integer, default: 1, description: 1-10}
            validity_days: {type: integer}
            reason: {type: string}
    responses:
      201:
        description: Spins granted
      400:
        description: Invalid user or spin count
      404:
        description: User not found in your campus
    """
    from app.middleware.auth import fetch_or_403
    from app.services.notification_service import send_notification

    db = get_user_client()
    data = get_json_object()
    if data is None:
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400

    user_id = as_uuid(data.get("user_id"))
    if not user_id:
        return jsonify({"error": MSG.AUTH_FIELD_REQUIRED.format(field="user_id")}), 400
    try:
        spins = as_int(data.get('spins', 1), 1, 10)
    except ValueError:
        return jsonify({'error': MSG.SPIN_GRANT_COUNT_INVALID}), 400

    target, err = fetch_or_403(db, "profiles", user_id, select="id,campus_id",
                               not_found_msg=MSG.RESOURCE_NOT_FOUND)
    if err:
        return err

    validity_days = data.get("validity_days")
    if validity_days is None:
        try:
            validity_days = _exclusive_spin_validity_days()
        except Exception:
            logger.exception('grant_exclusive_spins: credit validity unavailable')
            return jsonify({'error': MSG.SPIN_GRANT_SERVICE_UNAVAILABLE}), 503
    try:
        validity_days = as_int(validity_days, 1, 365)
    except ValueError:
        return jsonify({'error': MSG.SPIN_GRANT_VALIDITY_INVALID}), 400
    try:
        reason = as_text(data.get('reason'), 200) if data.get('reason') is not None else None
    except ValueError:
        return jsonify({'error': MSG.ADMIN_REQUEST_BODY_INVALID}), 400

    try:
        intent = as_uuid(data.get('intent_key'))
    except ValueError:
        intent = None
    if not intent:
        return jsonify({'error': MSG.SPIN_INTENT_REQUIRED}), 400
    try:
        result = get_db().rpc('hg_grant_exclusive_spins_atomic', {
            'p_actor_id': g.user_id, 'p_user_id': user_id, 'p_intent_key': intent,
            'p_spins': spins, 'p_validity_days': validity_days, 'p_reason': reason,
        })
    except Exception:
        logger.exception('grant_exclusive_spins: atomic grant unavailable')
        return jsonify({'error': MSG.SPIN_GRANT_SERVICE_UNAVAILABLE}), 503
    if result.get('error'):
        messages = {'forbidden': (MSG.RESOURCE_ACCESS_DENIED, 403),
                    'target_unavailable': (MSG.RESOURCE_NOT_FOUND, 404),
                    'invalid_grant': (MSG.ADMIN_REQUEST_BODY_INVALID, 400),
                    'intent_conflict': (MSG.SPIN_GRANT_INTENT_CONFLICT, 409)}
        message, status = messages.get(result['error'], (MSG.SPIN_GRANT_SERVICE_UNAVAILABLE, 503))
        return jsonify({'error': message}), status
    if not result.get('idempotent'):
        _audit(g.user_id, 'exclusive_spins', result['spin_id'], 'grant',
               after_data={'user_id': user_id, 'spins': spins, 'expires_at': result['expires_at'], 'reason': reason},
               target_campus_id=target.get('campus_id'))
        try:
            send_notification(user_id=user_id, notif_type='exclusive_spin_granted',
                              template_data={'spins': spins, 'expires_at': result['expires_at'][:10]},
                              campus_id=target.get('campus_id'))
        except Exception:
            logger.exception('grant_exclusive_spins: grant saved but notification failed')
    return jsonify({**result, 'message': MSG.SPIN_GRANTED}), 200 if result.get('idempotent') else 201


@admin_bp.route("/exclusive-spin-pool/<prize_id>", methods=["PATCH"])
@require_role("admin")
def update_spin_pool_prize(prize_id):
    """Update an exclusive spin prize-pool entry."""
    if not validate_uuid(prize_id):
        return jsonify({"error": MSG.SPIN_POOL_PRIZE_NOT_FOUND}), 404
    db = get_user_client()
    data = get_json_object()
    try:
        safe = validate_spin_prize(data, partial=True)
    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400
    existing = db.table('exclusive_spin_prizes').select('*').eq('id', prize_id).single().execute()
    if not existing:
        return jsonify({'error': MSG.SPIN_POOL_PRIZE_NOT_FOUND}), 404
    assert_can_modify(existing.get('campus_id'))
    if 'campus_id' in data:
        try:
            requested = as_campus_id(data['campus_id'])
        except ValueError:
            return jsonify({'error': MSG.CAMPUS_NOT_FOUND}), 400
        if requested != existing.get('campus_id'):
            return jsonify({'error': MSG.SPIN_POOL_SCOPE_IMMUTABLE}), 400

    try:
        raw_expected = data.get('expected_updated_at', existing.get('updated_at'))
        expected = as_instant(raw_expected) if raw_expected is not None else None
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    stored_version = as_instant(existing['updated_at']) if existing.get('updated_at') else None
    if expected != stored_version:
        if all(existing.get(k) == v for k, v in safe.items()):
            return jsonify(existing), 200
        return jsonify({'error': MSG.SPIN_POOL_WRITE_CONFLICT}), 409
    safe["updated_at"] = datetime.now(timezone.utc).isoformat()
    query = db.table("exclusive_spin_prizes").eq("id", prize_id)
    query = query.is_('updated_at', 'null') if expected is None else query.eq('updated_at', expected)
    result = query.update(safe).execute()
    if not result:
        latest = db.table('exclusive_spin_prizes').select('*').eq('id', prize_id).single().execute()
        if latest and all(latest.get(k) == v for k, v in safe.items() if k != 'updated_at'):
            return jsonify(latest), 200
        return jsonify({"error": MSG.SPIN_POOL_WRITE_CONFLICT}), 409

    row = result[0] if isinstance(result, list) else result
    return jsonify(row), 200


@admin_bp.route("/exclusive-spin-pool/<prize_id>", methods=["DELETE"])
@require_role("admin")
def delete_spin_pool_prize(prize_id):
    """Soft-delete (deactivate) an exclusive spin prize-pool entry."""
    db = get_user_client()

    existing = db.table('exclusive_spin_prizes').select('id,campus_id').eq('id', prize_id).single().execute()
    if not existing:
        return jsonify({'error': MSG.SPIN_POOL_PRIZE_NOT_FOUND}), 404
    assert_can_modify(existing.get('campus_id'))

    result = db.table("exclusive_spin_prizes").eq("id", prize_id).update({
        "is_active": False,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }).execute()
    if not result:
        return jsonify({"error": MSG.SPIN_POOL_DEACTIVATION_FAILED}), 404

    return jsonify({"message": MSG.SPIN_POOL_DEACTIVATED}), 200


# ---------------------------------------------------------------------------
# Webhook events
# ---------------------------------------------------------------------------

# What the admin UI calls a status -> what webhook_events stores.
WEBHOOK_STATUS_ALIASES = {
    "success": "processed", "delivered": "processed", "ok": "processed",
    "error": "failed", "pending": "processing", "retrying": "processing", "queued": "processing",
}


@admin_bp.route("/webhook-events", methods=["GET"])
@require_role("admin")
def list_webhook_events():
    """
    List webhook event logs (admin only).
    Uses service-role client (get_db()) because RLS is enabled on webhook_events.
    ---
    tags: [Admin]
    parameters:
      - in: query
        name: provider
        type: string
      - in: query
        name: status
        type: string
      - in: query
        name: from_date
        type: string
        format: date
      - in: query
        name: to_date
        type: string
        format: date
      - in: query
        name: campus_id
        type: string
        description: super_admin only — a campus admin is always scoped to their own campus
      - in: query
        name: limit
        type: integer
        default: 50
      - in: query
        name: offset
        type: integer
        default: 0
    responses:
      200:
        description: Webhook events list
    """
    # B-24 · P0: this was a real, tested-live cross-campus payment-data leak — get_db() is
    # service-role, so RLS doesn't scope it at all, and there was no app-level campus filter
    # either. A campus-1 admin could see every other campus's raw payment webhook payloads.
    db = get_db()  # still service role — the app does the campus scoping explicitly below
    campus_id = resolve_scoped_campus_id(request.args.get("campus_id"))

    try:
        limit, offset = page_args()
        from_day = as_date(request.args["from_date"]) if request.args.get("from_date") else None
        to_day = as_date(request.args["to_date"]) if request.args.get("to_date") else None
        if from_day and to_day and from_day > to_day:
            raise ValueError
        lower = wat_day_bounds_utc(from_day)[0] if from_day else None
        upper = wat_day_bounds_utc(to_day)[1] if to_day else None
    except (ValueError, OverflowError):
        return jsonify({"error": MSG.INVALID_INPUT}), 400

    q = db.table("webhook_events").select("*")
    # A delivery that FAILED used to be stored with campus_id NULL (the campus is only
    # known once the handler succeeds), so campus-scoped admins never saw the failures —
    # exactly the rows they need. Failures are now written with their resolved campus,
    # and any that still have none are included here (their payload is redacted below,
    # so this cannot leak another campus's payment data).
    if campus_id:
        # The filter goes into a raw `or=` expression, so the id must be a real UUID
        # first (a crafted `campus_id` could otherwise inject PostgREST filter syntax).
        if not validate_uuid(str(campus_id)):
            return jsonify({"error": MSG.INVALID_CAMPUS_ID}), 400
        q = q.or_(f"campus_id.eq.{campus_id},and(campus_id.is.null,status.eq.failed)")

    provider = request.args.get("provider")
    if provider:
        q = q.eq("provider", provider)

    status = request.args.get("status")
    if status:
        # The admin UI speaks the vocabulary it renders (success/failed/pending); the
        # table stores processed/failed/processing. Translate instead of returning
        # nothing for "success", which made a healthy log look empty.
        status = WEBHOOK_STATUS_ALIASES.get(status.strip().lower(), status.strip().lower())
        q = q.eq("status", status)

    if lower:
        q = q.gte("created_at", lower)
    if upper:
        q = q.lt("created_at", upper)
    rows = q.order("created_at", ascending=False).order("id", ascending=False).limit(limit).offset(offset).execute() or []

    # A global (campus_id NULL) row can belong to any campus, so only super_admins get
    # its raw payload. Everyone else still sees the delivery, its status and its error —
    # which is what makes a failed charge visible at all.
    if getattr(g, "user_role", None) != "super_admin":
        rows = [
            {**{key: row.get(key) for key in ("id", "provider", "event_type", "status", "created_at", "processed_at", "campus_id")}, "payload_redacted": True}
            if not row.get("campus_id") and row.get("status") == "failed" else row
            for row in rows
        ]
    return jsonify({"webhook_events": rows, "count": len(rows)}), 200


@admin_bp.route("/webhook-events/<event_id>/retry", methods=["POST"])
@require_role("admin")
def retry_webhook_event(event_id):
    """Re-run one failed provider delivery from the payload we stored.

    Provider retries are finite (Paystack gives up after a few days) and a delivery can
    be failed by a bug we have since fixed — an amount comparison, say. Without a replay
    the only repair is manual SQL: the customer has been charged, but their ticket or
    purchase stays pending. Replaying is safe: every handler is idempotent (a paid
    ticket/order is returned untouched, wallet credits are keyed by provider reference).
    ---
    tags: [Admin]
    parameters:
      - in: path
        name: event_id
        type: string
        required: true
    responses:
      200:
        description: Delivery processed
      403:
        description: Another campus's delivery
      404:
        description: Delivery not found
      409:
        description: Delivery is processed or in flight
    """
    if not validate_uuid(str(event_id)):
        return jsonify({"error": MSG.RESOURCE_NOT_FOUND}), 404
    db = get_db()
    row = db.table("webhook_events").select("*").eq("id", event_id).single().execute()
    if not row:
        return jsonify({"error": MSG.RESOURCE_NOT_FOUND}), 404

    payload = row.get("payload")
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except (TypeError, ValueError):
            payload = None

    from app.routes.webhooks import _campus_for_payload, reprocess_stored_event, _claim_provider_event

    if getattr(g, "user_role", None) != "super_admin":
        row_campus = row.get("campus_id")
        if not row_campus:
            # Failures written before we started resolving the campus have none. The
            # payload still says whose charge it is, so a campus admin may retry it when
            # it resolves to their own campus (and never when it resolves elsewhere).
            if not isinstance(payload, dict):
                return jsonify({"error": MSG.RESOURCE_ACCESS_DENIED}), 403
            row_campus = _campus_for_payload(payload)
        if not row_campus or row_campus != getattr(g, "campus_id", None):
            return jsonify({"error": MSG.RESOURCE_ACCESS_DENIED}), 403

    status = str(row.get("status") or "")
    if status == "processed":
        return jsonify({"message": MSG.WEBHOOK_ALREADY_PROCESSED, "status": status}), 200
    if status == "processing":
        return jsonify({"error": MSG.WEBHOOK_IN_PROGRESS}), 409

    provider = row.get("provider") or "paystack"
    event_type = row.get("event_type")
    reference = row.get("reference")
    if status != "failed" or provider not in ("paystack", "flutterwave") or not reference or not event_type or not isinstance(payload, dict):
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    # Share the provider callback's atomic failed -> processing claim. Competing
    # admin retries and provider retries must never run a handler simultaneously.
    claim = _claim_provider_event(provider, event_type, reference, payload)
    if claim == "processed":
        return jsonify({"message": MSG.WEBHOOK_ALREADY_PROCESSED, "status": "processed"}), 200
    if claim != "claimed":
        return jsonify({"error": MSG.WEBHOOK_IN_PROGRESS}), 409
    try:
        campus = reprocess_stored_event(provider, event_type, payload)
    except Exception as exc:                                  # noqa: BLE001
        logger.warning("admin retry of webhook %s (%s/%s) failed: %s", event_id, provider, event_type, exc)
        fields = {"status": "failed", "error": str(exc)}
        if row.get("campus_id"):
            fields["campus_id"] = row["campus_id"]
        else:
            try:
                resolved = _campus_for_payload(payload if isinstance(payload, dict) else {})
                if resolved:
                    fields["campus_id"] = resolved
            except Exception:                                 # noqa: BLE001
                pass
        db.table("webhook_events").eq("id", event_id).update(fields).execute()
        return jsonify({"error": str(exc), "status": "failed", "reference": reference}), 502

    fields = {"status": "processed", "error": None, "processed_at": datetime.now(timezone.utc).isoformat()}
    if campus:
        fields["campus_id"] = campus
    db.table("webhook_events").eq("id", event_id).update(fields).execute()
    return jsonify({
        "message": MSG.WEBHOOK_REPROCESSED,
        "status": "processed",
        "provider": provider,
        "event_type": event_type,
        "reference": reference,
    }), 200

# ---------------------------------------------------------------------------
# Email provider health (send counters, configured providers, quota headroom)
# ---------------------------------------------------------------------------

@admin_bp.route("/email-health", methods=["GET"])
@require_role("admin")
def email_health():
    """Why email may not be arriving: which providers are configured, and how much
    of today's allowance each has used.

    The router counts its own accepted sends per provider per day
    (`app/services/email_usage.py`) and pre-empts a known limit by switching to the
    other provider, so this is also the counter that decides the fallback — a
    provider reported as exhausted here is the one being bypassed.
    ---
    tags: [Admin]
    responses:
      200:
        description: Email provider usage for today
    """
    from app.services import email_usage
    from app.utils import email as email_utils
    health = email_usage.health()
    health["from_address"] = os.environ.get("EMAIL_FROM", "noreply@holygrills.online")
    health["onesignal_email_from"] = (os.environ.get("ONESIGNAL_EMAIL_FROM")
                                     or os.environ.get("EMAIL_FROM")
                                     or "noreply@holygrills.online")
    health["onesignal_sender_domain"] = os.environ.get("ONESIGNAL_EMAIL_SENDER_DOMAIN") or None
    health["transactional_provider"] = email_utils_get_provider("transactional")
    health["blast_provider"] = email_utils_get_provider("blast")
    # Identity of the OneSignal app we write subscriptions into. A wrong
    # ONESIGNAL_APP_ID creates subscribers in another app and looks *exactly* like
    # "nothing reaches OneSignal", so show which app is configured (ID is public).
    from app.services.notification_service import _get_onesignal_creds
    app_id, api_key = _get_onesignal_creds()
    health["onesignal_app_id"] = app_id or None
    health["onesignal_api_key_present"] = bool(api_key)
    health["onesignal_api_key_type"] = ("server_rest" if str(api_key).startswith("os_v2_app_")
                                        else ("present_unexpected_prefix" if api_key else None))
    # OneSignal identifies the app by a uuid. Anything else is a typo (App ID vs Key
    # swapped is the classic one).
    health["onesignal_app_id_looks_valid"] = bool(
        app_id and len(app_id) == 36 and app_id.count("-") == 4)
    return jsonify(health), 200


def email_utils_get_provider(scope):
    from app.services.notification_service import get_email_provider
    try:
        return get_email_provider(scope=scope)
    except Exception:                                             # noqa: BLE001
        return None

@admin_bp.route("/email-subscriptions/backfill", methods=["POST"])
@require_role("admin")
def backfill_email_subscriptions():
    """Register OneSignal Email Subscriptions for accounts created before we did it.

    Sign-up and login already register the address; this catches the accounts that do
    neither, which is why OneSignal can show 0 email subscribers for a live app.

    Pass `user_id` (or `email`) to link exactly one account **synchronously** and get
    OneSignal's own answer back — that is how you confirm a specific account is
    subscribed before testing whether a campaign reaches it.
    Otherwise the sweep runs in the background.
    ---
    tags: [Admin]
    parameters:
      - in: body
        name: body
        schema:
          properties:
            user_id: {type: string, description: "Link one account and return OneSignal's answer"}
            email: {type: string, description: "Same, looked up by address"}
            limit: {type: integer, default: 500}
            offset: {type: integer, default: 0}
    responses:
      200:
        description: One account linked (or attempted) — includes the provider's response
      202:
        description: Backfill started
      400:
        description: Invalid range or identifier
      404:
        description: No such account
    """
    data = request.get_json(force=True, silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"error": MSG.INVALID_INPUT}), 400

    if any(data.get(key) is not None and not isinstance(data[key],str) for key in ('user_id','email')):
        return jsonify({'error':MSG.INVALID_INPUT}),400

    from app.services.onesignal_email import ensure_email_subscription

    try:
        user_id=as_text(data['user_id'],100) if data.get('user_id') else None
        email=as_text(data['email'],254).lower() if data.get('email') else None
    except ValueError:return jsonify({'error':MSG.INVALID_INPUT}),400
    campus_id=resolve_scoped_campus_id()
    if getattr(g,'user_role',None)!='super_admin' and not campus_id:return jsonify({'error':MSG.ACCOUNT_NO_CAMPUS}),403
    if user_id or email:
        if user_id and not validate_uuid(user_id):
            return jsonify({"error": MSG.INVALID_INPUT}), 400
        query = get_db().table("profiles").select("id,email,is_active,email_notifications")
        query = query.eq("id", user_id) if user_id else query.eq("email", email)
        if campus_id:query=query.eq('campus_id',campus_id)
        profile = query.limit(1).execute() or []
        profile = profile[0] if isinstance(profile, list) and profile else (profile if isinstance(profile, dict) else None)
        if not profile:
            return jsonify({"error": MSG.AUTH_USER_NOT_FOUND}), 404
        details = {}
        linked = ensure_email_subscription(
            profile.get("id"), profile.get("email"),
            enabled=profile.get("is_active") is not False and profile.get("email_notifications") is not False, details=details)
        # 200 either way: the response *is* the diagnosis, not a failure of the call.
        return jsonify({"linked": bool(linked), "profile": {
            "id": profile.get("id"), "email": profile.get("email"),
            "is_active": profile.get("is_active"),
        }, "onesignal": details}), 200

    try:
        limit = as_int(data.get("limit",500),1,2000)
        offset = as_int(data.get("offset",0),0,10000000)
    except (TypeError, ValueError):
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    if not 1 <= limit <= 2000 or offset < 0:
        return jsonify({"error": MSG.INVALID_INPUT}), 400
    from app.services.onesignal_email import backfill_email_subscriptions as run_backfill
    threading.Thread(target=lambda: run_backfill(limit=limit, offset=offset, campus_id=campus_id), daemon=True).start()
    return jsonify({"started": True, "limit": limit, "offset": offset,
                    "message": MSG.EMAIL_SUBSCRIPTION_BACKFILL_STARTED}), 202

# --- END OF SECTION 7 (exclusive spin pool, webhook events) ---


# ---------------------------------------------------------------------------
# Campus centre point (delivery radius)
# ---------------------------------------------------------------------------
# Sets the ONE point per campus that `is_within_delivery_area` measures max_delivery_radius_km from.
# `campuses` has NO update policy for authenticated users at all (confirmed live — only a public SELECT
# policy exists), so unlike everywhere else in this file, RLS gives no defense-in-depth on this write:
# _may_manage_campus() below is the only thing standing between an admin and another campus's location.

_NIGERIA_LAT = (4.0, 14.0)
_NIGERIA_LON = (2.5, 15.0)


def _parse_coord(value, low, high):
    """float within [low, high] from a number or numeric string; None if it is not one."""
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(str(value).strip().replace(",", ".")) if isinstance(value, str) else float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")) or not (low <= number <= high):
        return None
    return round(number, 6)


def _may_manage_campus(campus_id):
    """super_admin: any campus. admin: only the campus stored on their own profile."""
    if getattr(g, "user_role", None) == "super_admin":
        return True
    row = get_db().table("profiles").select("campus_id").eq("id", g.user_id).single().execute()
    return bool(row and row.get("campus_id") and str(row["campus_id"]) == str(campus_id))


def _campus_radius_km(campus_id):
    try:
        rows = (get_db().table("kitchen_settings").select("value")
                .eq("key", "max_delivery_radius_km").eq("campus_id", campus_id).limit(1).execute()) or []
        if rows and rows[0].get("value"):
            return float(rows[0]["value"])
    except Exception:
        logger.warning("campus location: max_delivery_radius_km unreadable for %s — showing default", campus_id, exc_info=True)
    return 15.0


def _campus_location_body(campus):
    lat, lon = campus.get("lat"), campus.get("lon")
    configured = lat is not None and lon is not None
    return {
        "campus_id": campus["id"],
        "name": campus["name"],
        "lat": lat,
        "lon": lon,
        "is_configured": configured,
        "max_delivery_radius_km": _campus_radius_km(campus["id"]),
        "map_url": f"https://www.google.com/maps?q={lat},{lon}" if configured else None,
    }


@admin_bp.route("/campuses/<campus_id>/location", methods=["GET"])
@require_role("admin")
def get_campus_location(campus_id):
    """
    Current centre point of a campus (admin: own campus, super_admin: any).
    ---
    tags: [Admin]
    parameters:
      - in: path
        name: campus_id
        type: string
        required: true
    responses:
      200:
        description: "{campus_id, name, lat, lon, is_configured, max_delivery_radius_km, map_url}"
      403:
        description: Not your campus
      404:
        description: Campus not found
    """
    if not validate_uuid(campus_id):
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    campus = get_db().table("campuses").select("id,name,lat,lon").eq("id", campus_id).single().execute()
    if not campus:
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    if not _may_manage_campus(campus_id):
        return jsonify({"error": MSG.RESOURCE_ACCESS_DENIED}), 403
    return jsonify(_campus_location_body(campus)), 200


@admin_bp.route("/campuses/<campus_id>/location", methods=["PATCH"])
@require_role("admin")
def set_campus_location(campus_id):
    """
    Set (or clear) the campus centre point used for the delivery radius.
    Send {"lat": 7.3021, "lon": 5.1391}, or {"coordinates": "7.3021, 5.1391"} (pasted from Google Maps),
    or {"lat": null, "lon": null} to clear it. Coordinates outside Nigeria are refused unless "force": true.
    ---
    tags: [Admin]
    parameters:
      - in: path
        name: campus_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          properties:
            lat: {type: number, example: 7.3021}
            lon: {type: number, example: 5.1391}
            coordinates: {type: string, example: "7.3021, 5.1391"}
            force: {type: boolean}
    responses:
      200:
        description: Location saved
      400:
        description: Invalid coordinates
      403:
        description: Not your campus
      404:
        description: Campus not found
    """
    if not validate_uuid(campus_id):
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    data = request.get_json(force=True, silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": MSG.ERR_BAD_REQUEST}), 400
    campus = get_db().table("campuses").select("id,name,lat,lon").eq("id", campus_id).single().execute()
    if not campus:
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    if not _may_manage_campus(campus_id):
        return jsonify({"error": MSG.RESOURCE_ACCESS_DENIED}), 403

    if isinstance(data.get("coordinates"), str):                  # "7.3021, 5.1391" as copied from Google Maps
        parts = [p for p in data["coordinates"].replace(",", " ").split() if p]
        if len(parts) != 2:
            return jsonify({"error": MSG.CAMPUS_LOCATION_INVALID}), 400
        raw_lat, raw_lon = parts
    elif "lat" in data and "lon" in data:
        raw_lat, raw_lon = data["lat"], data["lon"]
    else:
        return jsonify({"error": MSG.CAMPUS_LOCATION_INVALID}), 400

    if raw_lat is None and raw_lon is None:
        lat = lon = None                                          # clearing
    else:
        lat, lon = _parse_coord(raw_lat, -90, 90), _parse_coord(raw_lon, -180, 180)
        if lat is None or lon is None:
            return jsonify({"error": MSG.CAMPUS_LOCATION_INVALID}), 400
        outside = not (_NIGERIA_LAT[0] <= lat <= _NIGERIA_LAT[1] and _NIGERIA_LON[0] <= lon <= _NIGERIA_LON[1])
        if outside and data.get("force") is not True:
            return jsonify({"error": MSG.CAMPUS_LOCATION_OUTSIDE_NIGERIA, "code": "CAMPUS_LOCATION_OUTSIDE_NIGERIA"}), 400

    updated = get_db().table("campuses").eq("id", campus_id).update(
        {"lat": lat, "lon": lon, "updated_at": datetime.now(timezone.utc).isoformat()})
    row = updated[0] if isinstance(updated, list) and updated else None
    if row is None:
        return jsonify({"error": MSG.CAMPUS_NOT_FOUND}), 404
    _audit(g.user_id, "campuses", campus_id, "set_location" if lat is not None else "clear_location",
           {"lat": lat, "lon": lon, "before": {"lat": campus.get("lat"), "lon": campus.get("lon")}})
    body = _campus_location_body({**campus, "lat": lat, "lon": lon})
    body["message"] = MSG.CAMPUS_LOCATION_SAVED if lat is not None else MSG.CAMPUS_LOCATION_CLEARED
    return jsonify(body), 200

# --- END OF SECTION 8 (campus centre point). All admin.py sections are now in —
# next is one full consistency pass over the whole combined file. ---









@admin_bp.route('/operations-emails', methods=['GET'])
@admin_bp.route('/operations-emails/<mail_id>/retry', methods=['POST'])
@require_role('admin')
def operations_emails(mail_id=None):
    try:
        campus = resolve_scoped_campus_id(as_campus_id(request.args.get('campus_id')))
        if not campus or (mail_id is not None and not validate_uuid(mail_id)):
            return jsonify({'error': MSG.INVALID_INPUT}), 400
        result = get_db().rpc('hg_operations_email_status', {
            'p_actor': g.user_id, 'p_campus': campus, 'p_retry': mail_id})
        return jsonify(result), 200
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, 'operations_emails')


# ---------------------------------------------------------------------------
# Reward & Performance Engine — the cost ledger (section 7)
#
# Read-only except for the manual entry, which is the one thing a machine
# cannot infer: a reward a person decided to give. It always records who
# approved it.
# ---------------------------------------------------------------------------
@admin_bp.route('/rewards/ledger', methods=['GET'])
@require_role('admin')
def reward_ledger_report():
    from app.services import reward_ledger, ambassador_wallet_rewards
    try:
        campus = resolve_scoped_campus_id(as_campus_id(request.args.get('campus_id')))
        return jsonify({
            'report': reward_ledger.cost_report(get_db(), request.args.get('month'), campus),
            'outstanding': reward_ledger.outstanding(get_db(), campus),
            'uncosted_items': reward_ledger.pending_ingredient_costs(get_db(), campus_id=campus),
            'entries': reward_ledger.ledger_entries(
                get_db(), request.args.get('month'), request.args.get('category'),
                request.args.get('recipient_id'), as_int(request.args.get('limit') or 200, minimum=1, maximum=500), campus_id=campus),
            'hp_rate': reward_ledger.hp_rate(get_db()),
            'wallet_credit': ambassador_wallet_rewards.report(get_db(), campus, request.args.get('month')),
        }), 200
    except reward_ledger.LedgerError as exc:
        return jsonify({'error': str(exc)}), exc.status
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, 'reward_ledger')


@admin_bp.route('/rewards/ledger', methods=['POST'])
@require_role('admin')
def reward_ledger_record():
    """Record a reward a person approved — a team reward, an appreciation grant."""
    from app.services import reward_ledger
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    try:
        campus = resolve_scoped_campus_id(as_campus_id(data.get('campus_id')))
        recipient = str(data.get('recipient_id') or '').strip()
        if not validate_uuid(recipient):
            return jsonify({'error': MSG.INVALID_INPUT}), 400
        recipient_row = get_db().table('profiles').select('id,campus_id').eq('id', recipient).single().execute()
        if not recipient_row:
            return jsonify({'error': MSG.RESOURCE_NOT_FOUND}), 404
        if g.user_role != 'super_admin' and recipient_row.get('campus_id') != campus:
            return jsonify({'error': MSG.RESOURCE_ACCESS_DENIED}), 403
        entry = reward_ledger.record_manual(
            get_db(), g.user_id,
            category=str(data.get('category') or '').strip(),
            recipient_id=recipient,
            basis=str(data.get('basis') or 'actual').strip(),
            amount=data.get('amount') or 0,
            hp=data.get('hp') or 0,
            quantity=data.get('quantity') or 0,
            note=str(data.get('note') or ''),
            campus_id=campus,
            metadata={'approved_by': g.user_id, 'source': 'admin_screen'})
        return jsonify({'entry': entry}), 201
    except reward_ledger.LedgerError as exc:
        return jsonify({'error': str(exc)}), exc.status
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, 'reward_ledger')


@admin_bp.route('/rewards/free-side-costs', methods=['PUT'])
@require_role('admin')
def reward_free_side_costs():
    """Set the ingredient cost of free-side items.

    Ingredient cost only — no margin, no menu price. Until an item is costed the
    cost report shows a gap rather than a reassuring zero.
    """
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    items = data.get('items')
    if not isinstance(items, list) or not items:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    db = get_db()
    updated, rejected = [], []
    for item in items:
        if not isinstance(item, dict):
            rejected.append({'reason': 'invalid'})
            continue
        item_id = str(item.get('id') or '').strip()
        raw = (item or {}).get('ingredient_cost')
        try:
            cost = as_number(raw, minimum=0)
        except (TypeError, ValueError):
            rejected.append({'id': item_id, 'reason': 'not_a_number'})
            continue
        if not validate_uuid(item_id) or cost < 0:
            rejected.append({'id': item_id, 'reason': 'invalid'})
            continue
        try:
            target = db.table('free_side_items').select('id,campus_id').eq('id', item_id).single().execute()
            if not target or (g.user_role != 'super_admin' and target.get('campus_id') != g.campus_id):
                rejected.append({'id': item_id, 'reason': 'unavailable'})
                continue
            query = db.table('free_side_items').eq('id', item_id)
            if g.user_role != 'super_admin':
                query = query.eq('campus_id', g.campus_id)
            rows = query.update({'ingredient_cost': cost}).execute()
            if rows:
                updated.append(item_id)
            else:
                rejected.append({'id': item_id, 'reason': 'unavailable'})
        except (SupabaseError, requests.RequestException) as exc:
            rejected.append({'id': item_id, 'reason': str(exc)})
    return jsonify({'updated': updated, 'rejected': rejected}), 200


# ---------------------------------------------------------------------------
# Team rewards (reward engine part 6): prepare, then a person decides
#
# Preparing reads the existing team scoreboard and writes proposals. It moves no
# money. Approval is the only route that issues anything, and it issues through
# the same HP / credit / voucher functions as every other award.
# ---------------------------------------------------------------------------
@admin_bp.route('/team-rewards', methods=['GET'])
@require_role('admin')
def team_reward_queue():
    import datetime as _dt
    month = request.args.get('month') or _dt.datetime.now(_dt.timezone.utc).strftime('%Y-%m')
    try:
        campus = resolve_scoped_campus_id(as_campus_id(request.args.get('campus_id')))
        rows = get_db().rpc('hg_team_reward_queue', {'p_month': month, 'p_campus': campus})
        return jsonify({'proposals': rows if isinstance(rows, list) else [], 'month': month}), 200
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, 'team_rewards')


@admin_bp.route('/team-rewards/prepare', methods=['POST'])
@require_role('admin')
def team_reward_prepare():
    """Propose rewards for a month. Costs nothing; commits nothing."""
    import datetime as _dt
    data = request.get_json(silent=True) or {}
    month = str(data.get('month') or _dt.datetime.now(_dt.timezone.utc).strftime('%Y-%m')).strip()
    if not re.fullmatch(r'\d{4}-(0[1-9]|1[0-2])', month):
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    try:
        campus = resolve_scoped_campus_id(as_campus_id(data.get('campus_id')))
        result = get_db().rpc('hg_prepare_team_rewards', {
            'p_month': month, 'p_campus': campus, 'p_actor': g.user_id})
        return jsonify({'result': result, 'month': month}), 200
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        return db_error_response(exc, 'team_rewards')


def _team_reward_proposal(db, proposal_id):
    row = db.table('hg_team_reward_proposals').select('id,campus_id,category,cash_amount,profile_id,month').eq('id', proposal_id).single().execute()
    if not isinstance(row, dict):
        return None, (jsonify({'error': MSG.RESOURCE_NOT_FOUND}), 404)
    if g.user_role != 'super_admin' and row.get('campus_id') != g.campus_id:
        return None, (jsonify({'error': MSG.RESOURCE_ACCESS_DENIED}), 403)
    return row, None


@admin_bp.route('/team-rewards/<proposal_id>/approve', methods=['POST'])
@require_role('admin')
def team_reward_approve(proposal_id):
    """The one step that moves money. Refuses a proposal already decided.

    A cash proposal and an HP proposal are approved through different functions:
    the HP one issues HP, side credits and a meal discount, the cash one records
    an expenditure with no balance movement. This route picks the right one from
    the proposal as stored, so the caller does not have to know which it is —
    and an admin clicking Approve on a cash row does not silently pay nothing.

    `paid` is carried only for cash: it separates "approved" from "the money has
    changed hands", which are days apart and must not be conflated.
    """
    if not validate_uuid(proposal_id):
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    note = str(data.get('note') or '')[:500]
    try:
        db = get_db()
        proposal, denied = _team_reward_proposal(db, proposal_id)
        if denied:
            return denied
        if data.get('payout_method') == 'wallet':
            try:
                from app.services.wallet_credit_grants import amount
                expected_amount = amount(data.get('expected_amount'))
                result = db.rpc('hg_approve_team_wallet', {
                    'p_proposal': proposal_id, 'p_actor': g.user_id,
                    'p_note': note.strip() or MSG.WALLET_TEAM_REWARD_REASON.format(month=proposal.get('month') or ''),
                    'p_expected_amount': expected_amount,
                })
            except SupabaseError as error:
                from app.services.wallet_credit_grants import database_error
                message, status = database_error(error)
                return jsonify({'error': message}), status
            return jsonify({'proposal': result}), 200
        if data.get('payout_method') not in (None, 'cash'):
            return jsonify({'error': MSG.INVALID_INPUT}), 400
        is_cash = proposal.get('category') == 'cash' or float(proposal.get('cash_amount') or 0) > 0
        if is_cash:
            result = db.rpc('hg_approve_team_cash', {
                'p_proposal': proposal_id, 'p_actor': g.user_id,
                'p_note': note, 'p_paid': as_bool(data.get('paid', False))})
        else:
            result = db.rpc('hg_approve_team_reward', {
                'p_proposal': proposal_id, 'p_actor': g.user_id,
                'p_note': note,
                'p_validity_days': as_int(data.get('validity_days') or 60, minimum=1)})
        return jsonify({'proposal': result}), 200
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        # The database refuses a second approval on purpose; surface that as a
        # clean 409 rather than a 500, because it is a race, not a fault.
        text = str(exc)
        if 'proposal_already_decided' in text:
            return jsonify({'error': 'This reward has already been decided.'}), 409
        if 'proposal_not_found' in text:
            return jsonify({'error': 'No reward proposal with that id.'}), 404
        if 'no_cash_on_this_proposal' in text:
            return jsonify({'error': 'This reward has no cash on it.'}), 409
        if 'cash_needs_hg_approve_team_cash' in text:
            return jsonify({'error': 'Cash rewards are approved through the cash path.'}), 409
        return db_error_response(exc, 'team_rewards')


@admin_bp.route('/team-rewards/<proposal_id>/mark-paid', methods=['POST'])
@require_role('admin')
def team_reward_mark_paid(proposal_id):
    """Records that the cash on an approved reward has actually been handed over.

    Approval and payment are days apart. The approval writes a commitment — money
    promised — and this moves that same ledger row to actual. Without this the
    outstanding total could only ever grow: `hg_approve_team_cash` refuses a
    decided proposal, so an approved-but-unpaid reward had no way to become paid.

    In place, not a second row: the money did not double, it stopped being owed.
    """
    if not validate_uuid(proposal_id):
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    note = str(data.get('note') or '')[:500]
    try:
        db = get_db()
        _, denied = _team_reward_proposal(db, proposal_id)
        if denied:
            return denied
        result = db.rpc('hg_mark_team_cash_paid', {
            'p_proposal_id': proposal_id, 'p_actor': g.user_id, 'p_note': note})
        return jsonify({'proposal': result}), 200
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        text = str(exc)
        if 'cash_already_paid' in text:
            return jsonify({'error': 'This cash has already been marked paid.'}), 409
        if 'proposal_not_approved' in text:
            return jsonify({'error': 'Approve this reward before marking its cash paid.'}), 409
        if 'no_cash_on_this_proposal' in text:
            return jsonify({'error': 'This reward has no cash on it.'}), 409
        if 'proposal_not_found' in text:
            return jsonify({'error': 'No reward proposal with that id.'}), 404
        if 'cash_ledger_row_missing' in text:
            return jsonify({'error': 'No cash was recorded for this reward, so there is nothing to settle.'}), 409
        return db_error_response(exc, 'team_rewards')


@admin_bp.route('/team-rewards/<proposal_id>/decline', methods=['POST'])
@require_role('admin')
def team_reward_decline(proposal_id):
    """Decline, keeping the proposal on the record rather than deleting it."""
    if not validate_uuid(proposal_id):
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    data = get_json_object()
    if data is None:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    try:
        db = get_db()
        _, denied = _team_reward_proposal(db, proposal_id)
        if denied:
            return denied
        result = db.rpc('hg_decline_team_reward', {
            'p_proposal': proposal_id, 'p_actor': g.user_id,
            'p_note': str(data.get('note') or '')[:500]})
        return jsonify({'proposal': result}), 200
    except ValueError:
        return jsonify({'error': MSG.INVALID_INPUT}), 400
    except (SupabaseError, requests.RequestException) as exc:
        if any(code in str(exc) for code in ('proposal_not_pending', 'proposal_already_decided')):
            return jsonify({'error': 'This reward has already been decided.'}), 409
        return db_error_response(exc, 'team_rewards')

