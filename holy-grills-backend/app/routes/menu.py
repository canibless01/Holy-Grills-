"""Menu routes — categories, items, add-ons, variation groups, daily limits, kitchen capacity.

DATA MODEL DOCUMENTATION:
  - `menu_items.options` (legacy column): NOT the active customization storage mechanism.
    All item variations and customization options are stored in `menu_item_variation_groups`
    and `menu_item_variation_options` tables.
"""

from flask import Blueprint, request, jsonify, g, current_app
from app.middleware.auth import require_role, optional_auth, resolve_scoped_campus_id, update_or_403, fetch_or_403
from app.db import get_db, get_user_client, SupabaseError, UserSupabaseClient
from app.utils.campus_scope import assert_can_modify
from app.utils.tz import today_wat, WAT_OFFSET, is_within_availability_window
from app.services.menu_schedule import available_on_day, validate_weekdays
from app.utils.upload_urls import is_cms_image_url
from datetime import datetime, timezone, timedelta
import math
from app.messages import MSG
from app.utils.validators import validate_uuid
from app.utils.logger import get_logger

logger = get_logger(__name__)


def _json_body() -> dict:
    """The request's JSON body as a dict; anything else (missing, invalid, a list) becomes {}."""
    data = request.get_json(force=True, silent=True)
    return data if isinstance(data, dict) else {}


def _validate_item_fields(data):
    if 'name' in data:
        if not isinstance(data['name'], str) or not data['name'].strip():
            return MSG.MENU_ITEM_NAME_REQUIRED
        data['name'] = data['name'].strip()
    for field in ('price', 'hp_earn_value', 'daily_limit'):
        if field not in data or (field == 'daily_limit' and data[field] is None):
            continue
        try:
            number = float(data[field])
            if isinstance(data[field], bool) or not math.isfinite(number) or number < 0 or (field != 'price' and number != int(number)):
                raise ValueError()
            data[field] = number if field == 'price' else int(number)
        except (ValueError, TypeError, OverflowError):
            return (MSG.MENU_FIELD_NONNEGATIVE_NUMBER if field == 'price' else MSG.MENU_FIELD_NONNEGATIVE_INTEGER).format(field=field)
    for field in ('is_available', 'is_featured', 'is_secret'):
        if field in data and not isinstance(data[field], bool):
            return MSG.MENU_FIELD_BOOLEAN_REQUIRED.format(field=field)
    return None


def _cushion_client(db):
    return db._client if isinstance(db, UserSupabaseClient) else db


def _attach_cushions(db, table, rows):
    # Enrich only already-authorized catalogue rows, never a caller-supplied ID list.
    if getattr(g, 'user_role', None) not in ('admin', 'super_admin') or not rows:
        return
    private = _cushion_client(db).table(table).select('id,cushion_amount').in_('id', [r['id'] for r in rows]).execute() or []
    amounts = {r['id']: r.get('cushion_amount', 0) for r in private}
    for row in rows:
        row['cushion_amount'] = amounts.get(row['id'], 0)


def _cushion_write(db, data, target, campus_id, price=None):
    if 'cushion_amount' not in data:
        return db, None
    assert_can_modify(campus_id)
    from decimal import Decimal, InvalidOperation
    try:
        value = Decimal(str(data['cushion_amount']))
        if isinstance(data['cushion_amount'], bool) or not value.is_finite() or value < 0 or value > Decimal('999999999999.99') or value != value.quantize(Decimal('0.01')) or (price is not None and value > max(Decimal(0), Decimal(str(price)))):
            raise ValueError()
    except (InvalidOperation, ValueError, TypeError):
        return db, (jsonify(error='Cushion must be a non-negative amount included in, and no greater than, the selling price'), 400)
    target['cushion_amount'] = float(value)
    return _cushion_client(db), None


def _category_matches_scope(db, category_id, campus_id):
    category, err = fetch_or_403(db, 'menu_categories', category_id, select='id,campus_id', not_found_msg=MSG.MENU_CATEGORY_NOT_FOUND)
    if err:
        return err
    if category.get('campus_id') not in (None, campus_id):
        return jsonify({'error': MSG.MENU_CATEGORY_SCOPE_INVALID}), 400
    return None


def _log_menu_admin_action(actor_id, entity_type, entity_id, action, before_data=None, after_data=None):
    """Write an admin audit log entry for menu item changes. Silently ignores errors."""
    try:
        from app.db import get_user_client as _get_db
        db = _get_db()
        actor_role = getattr(g, "user_role", "admin")
        campus_id = getattr(g, "campus_id", None)
        db.table("admin_audit_logs").insert({
            "actor_id": actor_id,
            "actor_role": actor_role,
            "entity_type": entity_type,
            "entity_id": str(entity_id),
            "action": action,
            "before_value": before_data,
            "after_value": after_data,
            "campus_id": campus_id,
        }).execute()
    except Exception as exc:
        # The admin action itself already happened. Losing the audit row means the change
        # cannot be attributed later, so this is an error, not a warning.
        logger.error("admin audit write failed for %s:%s (%s): %s",
                     entity_type, entity_id, action, exc)


def _notify_sellout(item_id: str, item_name: str, campus_id=None):
    """Send a push+in_app notification to the admins of the item's campus when it sells out."""
    try:
        from app.services.notification_service import send_notification
        db = get_db()
        q = db.table("profiles").select("id").eq("role", "admin").eq("is_active", "true")
        if campus_id:
            q = q.eq("campus_id", campus_id)
        admins = q.execute() or []
        for admin in admins:
            send_notification(
                user_id=admin["id"],
                notif_type="menu_item_sold_out",
                title=MSG.MENU_ITEM_SOLD_OUT_TITLE.format(name=item_name),
                body=MSG.MENU_ITEM_SOLD_OUT_BODY.format(name=item_name),
                reference_id=item_id,
                reference_type="menu_item",
                channels=["push", "in_app"],
            )
    except Exception:
        current_app.logger.exception("menu sold-out notification failed item=%s", item_id)

menu_bp = Blueprint("menu", __name__)


# ─────────────────────────────────────────────────────────────────────────────
# Internal helpers
# ─────────────────────────────────────────────────────────────────────────────


def _today_start_iso():
    """Start of today in WAT (Africa/Lagos) as a UTC ISO string — used to filter today's orders."""
    wat_date = today_wat()
    wat_midnight_naive = datetime(wat_date.year, wat_date.month, wat_date.day)
    utc_midnight = wat_midnight_naive - WAT_OFFSET
    return utc_midnight.replace(tzinfo=timezone.utc).isoformat()


def _today_fulfilment_filter():
    start = _today_start_iso()
    end = (datetime.fromisoformat(start) + timedelta(days=1)).isoformat()
    return (f'and(is_scheduled.eq.true,scheduled_for.gte.{start},scheduled_for.lt.{end}),'
            f'and(is_scheduled.eq.false,created_at.gte.{start},created_at.lt.{end})')


def _today_paid_orders(campus_id):
    """One request-scoped availability snapshot; never cache order writes."""
    from flask import has_request_context
    cacheable = has_request_context() and request.method in ("GET", "HEAD")
    key = (campus_id, _today_start_iso())
    cached = getattr(g, '_menu_order_snapshot', None) if cacheable else None
    if cached and cached[0] == key:
        return cached[1]
    query = (get_db().table("orders").select("id,is_squad_order,squad_item_count").neq("is_test", True)
        .or_(_today_fulfilment_filter()).in_('payment_status', ['paid', 'partially_refunded'])
        .not_.in_("status", ["cancelled", "refunded"]))
    if campus_id:
        query = query.eq("campus_id", campus_id)
    rows = query.limit(1000).execute() or []
    if cacheable:
        g._menu_order_snapshot = (key, rows)
    return rows


def _kitchen_stats(db, campus_id=None):
    """
    Return (capacity, orders_today_count, is_at_capacity).
    capacity is None when the kitchen has no daily cap configured.
    """
    from app.routes.events import _get_campus_id
    from app.services.order_service import _order_capacity_weight
    campus_id = campus_id or _get_campus_id()
    db = get_db()  # aggregate numbers only: no order or user data leaves this function
    ks_q = db.table("kitchen_settings").select("value").eq("key", "daily_order_capacity")
    if campus_id:
        ks_q = ks_q.eq("campus_id", campus_id)
    row = ks_q.single().execute()
    raw = row.get("value") if row else ""
    capacity = int(raw) if raw and str(raw).isdigit() else None

    today_orders = _today_paid_orders(campus_id)
    count = sum(_order_capacity_weight(o) for o in (today_orders if isinstance(today_orders, list) else []))
    at_capacity = capacity is not None and count >= capacity
    return capacity, count, at_capacity


def _daily_item_counts(db):
    """
    Return {menu_item_id: total_qty_ordered_today} for all of today's orders.
    Filtered server-side by today's order IDs and aggregated in Python.
    """
    from app.routes.events import _get_campus_id
    campus_id = _get_campus_id()
    db = get_db()  # see _kitchen_stats: the user client only sees the caller's own orders
    today_orders = _today_paid_orders(campus_id)
    order_ids = {o["id"] for o in today_orders}
    counts = {}
    if order_ids:
        rows = (
            db.table("order_items")
            .select("menu_item_id,quantity,order_id")
            .in_("order_id", list(order_ids))
            .execute()
        ) or []
        for row in rows:
            if row.get("menu_item_id"):
                mid = row["menu_item_id"]
                counts[mid] = counts.get(mid, 0) + int(row.get("quantity", 1))
    return counts


def _enrich_item(item, counts, at_capacity):
    """Attach is_sold_out and daily_remaining fields to an item dict (mutates)."""
    multiplier = float(item.get("hp_multiplier") or 1.0)
    item["hp_multiplier"] = multiplier
    base_hp = item.get("hp_earn_value") or item.get("hp_earn") or 0
    item["hp_earn_preview"] = round(float(base_hp) * multiplier)
    item["hp_multiplier_badge"] = (
        "2× HP" if multiplier == 2.0 else
        "½ HP" if multiplier == 0.5 else
        f"{multiplier:g}× HP" if multiplier != 1.0 else None
    )
    daily_limit = item.get("daily_limit")
    count = counts.get(item.get("id"), 0)
    if at_capacity:
        item["is_sold_out"] = True
        item["daily_remaining"] = 0
    elif daily_limit is not None:
        remaining = max(0, int(daily_limit) - count)
        item["daily_remaining"] = remaining
        item["is_sold_out"] = remaining == 0
    else:
        item["daily_remaining"] = None
        item["is_sold_out"] = False
    return item


_UNLOADED_AVAILABILITY = object()


def _apply_campus_availability(db, item, campus_id, availability=_UNLOADED_AVAILABILITY):
    if not campus_id:
        return item
    if availability is _UNLOADED_AVAILABILITY:
        availability = db.table('menu_item_availability').select('is_available,daily_limit,price_override,opens_at,closes_at,available_weekdays').eq('menu_item_id', item['id']).eq('campus_id', campus_id).single().execute()
    if availability:
        item['campus_availability'] = availability
        item['is_available'] = bool(item.get('is_available')) and bool(availability.get('is_available')) and available_on_day(availability) and is_within_availability_window(availability.get('opens_at'), availability.get('closes_at'))
        if availability.get('price_override') is not None:
            item['price'] = availability['price_override']
        if availability.get('daily_limit') is not None:
            item['daily_limit'] = availability['daily_limit']
    return item


def _review_stats(db, item_ids):
    """Fetch one SQL-aggregated review summary for the requested menu items."""
    if not item_ids:
        return {}
    try:
        rows = db.rpc("get_menu_item_review_stats", {
            "p_item_ids": item_ids,
        }) or []
        if isinstance(rows, dict):
            rows = [rows]
        return {
            row["menu_item_id"]: {
                "avg_rating": float(row.get("avg_rating") or 0),
                "review_count": int(row.get("review_count") or 0),
            }
            for row in rows
            if row.get("menu_item_id")
        }
    except Exception as exc:
        # The migration is applied before production uses this endpoint. Keep
        # older development databases readable while they are being upgraded.
        current_app.logger.warning("get_menu_item_review_stats RPC failed, using fallback: %s", exc)
        db = get_db()  # the caller's own client cannot see other people's orders or reviews
        rows = (
            db.table("order_items")
            .select("menu_item_id,order_id")
            .in_("menu_item_id", item_ids)
            .execute()
        ) or []
        order_ids = list({r["order_id"] for r in rows if r.get("order_id")})
        if not order_ids:
            return {}
        delivered = (
            db.table("orders").select("id").in_("id", order_ids)
            .eq("status", "delivered").execute()
        ) or []
        delivered_ids = {r["id"] for r in delivered}
        reviews = (
            db.table("order_reviews").select("id,order_id,rating")
            .in_("order_id", list(delivered_ids)).not_.is_("rating", "null")
            .execute()
        ) if delivered_ids else []
        review_by_order = {}
        for review in reviews or []:
            review_by_order.setdefault(review["order_id"], []).append(review)
        stats = {}
        for row in rows:
            for review in review_by_order.get(row.get("order_id"), []):
                bucket = stats.setdefault(row["menu_item_id"], {})
                if review.get("rating") is not None:
                    bucket[review["id"]] = float(review["rating"])
        return {
            item_id: {
                "avg_rating": round(sum(values.values()) / len(values), 1),
                "review_count": len(values),
            }
            for item_id, values in stats.items() if values
        }


def _attach_review_stats(items, stats):
    for item in items:
        summary = stats.get(item.get("id"), {})
        item["avg_rating"] = float(summary.get("avg_rating") or 0)
        item["review_count"] = int(summary.get("review_count") or 0)
    return items


# ─────────────────────────────────────────────────────────────────────────────
# Categories
# ─────────────────────────────────────────────────────────────────────────────


@menu_bp.route("/categories", methods=["POST"])
@require_role("admin")
def create_category():
    """
    Create a new menu category (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [name, slug]
          properties:
            name: {type: string, example: "Breakfast"}
            slug: {type: string, example: "breakfast"}
            description: {type: string}
            sort_order: {type: integer, default: 0}
            is_active: {type: boolean, default: true}
    responses:
      201:
        description: Category created
      400:
        description: Missing required field or slug conflict
    """
    db = get_user_client()
    data = _json_body()
    for f in ["name", "slug"]:
        if not data.get(f):
            return jsonify({"error": f"'{f}' is required"}), 400

    import re as _re
    slug = _re.sub(r"[^a-z0-9-]+", "-", str(data["slug"]).lower()).strip("-")
    if not slug:
        return jsonify({"error": "'slug' is required"}), 400
    existing = db.table("menu_categories").select("id").eq("slug", slug).single().execute()
    if existing:
        return jsonify({"error": MSG.MENU_SLUG_EXISTS.format(slug=slug)}), 400

    try:
        sort_order = int(data.get("sort_order", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "'sort_order' must be an integer"}), 400
    is_active = data.get("is_active", True)
    if isinstance(is_active, str):
        is_active = is_active.strip().lower() == "true"
    elif not isinstance(is_active, bool):
        is_active = True

    campus_id = resolve_scoped_campus_id(data.get('campus_id'))
    record = {
        "name": data["name"],
        "slug": slug,
        "description": data.get("description", ""),
        "sort_order": sort_order,
        "is_active": is_active,
    }
    if campus_id:
        record["campus_id"] = campus_id
    try:
        result = db.table("menu_categories").insert(record).execute()
    except SupabaseError as e:
        if e.details.get("code") == "23505":
            # slugs are unique across all campuses; another campus may already use this one
            return jsonify({"error": MSG.MENU_SLUG_EXISTS.format(slug=slug)}), 400
        raise
    return jsonify(result[0] if isinstance(result, list) else result), 201


@menu_bp.route("/categories/<category_id>", methods=["PATCH"])
@require_role("admin")
def update_category(category_id):
    """
    Update a menu category (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: category_id
        type: string
        required: true
      - in: body
        name: body
        schema:
          properties:
            name: {type: string}
            slug: {type: string}
            description: {type: string}
            sort_order: {type: integer}
            is_active: {type: boolean}
    responses:
      200:
        description: Category updated
      404:
        description: Category not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_categories", category_id, select="id", not_found_msg=MSG.MENU_CATEGORY_NOT_FOUND)
    if err:
        return err

    data = _json_body()
    allowed = {"name", "slug", "description", "sort_order", "is_active"}
    update = {k: v for k, v in data.items() if k in allowed}
    if not update:
        return jsonify({"error": MSG.MENU_NO_VALID_FIELDS}), 400
    if "slug" in update:
        import re as _re
        update["slug"] = _re.sub(r"[^a-z0-9-]+", "-", str(update["slug"]).lower()).strip("-")
        if not update["slug"]:
            return jsonify({"error": "'slug' is required"}), 400
    if "sort_order" in update:
        try:
            update["sort_order"] = int(update["sort_order"])
        except (TypeError, ValueError):
            return jsonify({"error": "'sort_order' must be an integer"}), 400
    if "is_active" in update and not isinstance(update["is_active"], bool):
        return jsonify({"error": "'is_active' must be true or false"}), 400
    try:
        result, err = update_or_403(db, "menu_categories", category_id, update)
    except SupabaseError as e:
        if e.details.get("code") == "23505":
            return jsonify({"error": MSG.MENU_SLUG_EXISTS.format(slug=update.get("slug"))}), 400
        raise
    if err:
        return err
    return jsonify(result[0] if isinstance(result, list) else result), 200


@menu_bp.route("/categories/<category_id>", methods=["DELETE"])
@require_role("admin")
def delete_category(category_id):
    """
    Deactivate a menu category (admin only). Does not delete items within it.
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: category_id
        type: string
        required: true
    responses:
      200:
        description: Category deactivated
      404:
        description: Category not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_categories", category_id, select="id,name", not_found_msg=MSG.MENU_CATEGORY_NOT_FOUND)
    if err:
        return err
    result, err = update_or_403(db, "menu_categories", category_id, {"is_active": False})
    if err:
        return err
    return jsonify({"message": MSG.MENU_CATEGORY_DEACTIVATED.format(name=existing["name"]), "category_id": category_id}), 200


@menu_bp.route("/categories", methods=["GET"])
@optional_auth
def list_categories():
    """
    List all active menu categories for the current campus (guest or authenticated).
    ---
    tags: [Menu]
    security: []
    responses:
      200:
        description: List of categories
    """
    from app.routes.events import _get_campus_id
    db = get_user_client() if getattr(g, 'user_id', None) else get_db()
    q = db.table("menu_categories").select("*")
    if not (request.args.get("include_inactive") == "1" and getattr(g, "user_role", None) in ("admin", "super_admin")):
        q = q.eq("is_active", "true")
    campus_id = _get_campus_id()
    if not campus_id and getattr(g, "user_role", None) != "super_admin":
        return jsonify({"code": "CAMPUS_SELECTION_REQUIRED", "error": MSG.CAMPUS_REQUIRED}), 400
    if campus_id:
        q = q.or_(f"campus_id.eq.{campus_id},campus_id.is.null")
    cats = q.order("sort_order").execute() or []
    return jsonify(cats), 200


# ─────────────────────────────────────────────────────────────────────────────
# Menu Items
# ─────────────────────────────────────────────────────────────────────────────


@menu_bp.route("/items", methods=["GET"])
@optional_auth
def list_items():
    """
    List menu items with availability, daily stock, and kitchen capacity metadata for the current campus (guest or authenticated).
    Each item includes is_sold_out and daily_remaining.
    ---
    tags: [Menu]
    security: []
    parameters:
      - in: query
        name: category
        type: string
        description: Filter by category slug
      - in: query
        name: q
        type: string
        description: Search by item name
      - in: query
        name: available_only
        type: boolean
        default: true
    responses:
      200:
        description: |
          { items: [...], kitchen: { daily_order_capacity, orders_today, is_at_capacity } }
    """
    from app.routes.events import _get_campus_id
    db = get_user_client() if getattr(g, 'user_id', None) else get_db()
    campus_id = _get_campus_id()
    q = db.table("menu_items").select("*,menu_categories(name,slug)").is_("deleted_at", "null")
    if not campus_id and getattr(g, "user_role", None) != "super_admin":
        return jsonify({"code": "CAMPUS_SELECTION_REQUIRED", "error": MSG.CAMPUS_REQUIRED}), 400
    if campus_id:
        q = q.or_(f"campus_id.eq.{campus_id},campus_id.is.null")

    category_slug = request.args.get("category")
    if category_slug:
        cat = (
            db.table("menu_categories")
            .select("id")
            .eq("slug", category_slug)
            .single()
            .execute()
        )
        if cat:
            q = q.eq("category_id", cat["id"])

    search = request.args.get("q")
    if search:
        q = q.ilike("name", f"%{search}%")
    elif not (request.args.get('include_secret') == '1' and getattr(g, 'user_role', None) in ('admin', 'super_admin')):
        q = q.eq("is_secret", "false")

    available_only = request.args.get("available_only", "true").lower() != "false"
    if available_only:
        q = q.eq("is_available", "true")

    # Filter to featured items only (for homepage carousel)
    is_featured = request.args.get("is_featured")
    if is_featured is not None and is_featured.lower() == "true":
        q = q.eq("is_featured", "true")

    items = q.order("price").order("name").execute() or []

    item_ids = [item["id"] for item in items]
    availability_rows = (
        db.table("menu_item_availability")
        .select("menu_item_id,is_available,daily_limit,price_override,opens_at,closes_at,available_weekdays")
        .in_("menu_item_id", item_ids)
        .eq("campus_id", campus_id)
        .execute()
    ) if (campus_id and item_ids) else []
    availability_by_item = {a["menu_item_id"]: a for a in availability_rows}

    filtered_items = []
    for item in items:
        avail = availability_by_item.get(item["id"])
        item['campus_availability'] = avail
        if avail:
            item["is_available"] = (
                bool(item.get("is_available")) and bool(avail.get("is_available")) and available_on_day(avail)
                and is_within_availability_window(avail.get("opens_at"), avail.get("closes_at"))
            )
            if avail.get("price_override") is not None:
                item["price"] = avail["price_override"]
            if avail.get('daily_limit') is not None:
                item['daily_limit'] = avail['daily_limit']

        if available_only and not item["is_available"]:
            continue
        filtered_items.append(item)
    items = filtered_items
    items.sort(key=lambda x: (float(x.get("price") or 0), (x.get("name") or "").lower()))

    capacity, orders_today, at_capacity = _kitchen_stats(db, campus_id)
    counts = _daily_item_counts(db)
    _attach_review_stats(items, _review_stats(db, [item["id"] for item in items]))
    enriched = [_enrich_item(item, counts, at_capacity) for item in items]
    _attach_cushions(db, "menu_items", enriched)

    return jsonify({
        "items": enriched,
        "kitchen": {
            "daily_order_capacity": capacity,
            "orders_today": orders_today,
            "is_at_capacity": at_capacity,
        },
    }), 200


@menu_bp.route("/items/<item_id>", methods=["GET"])
@optional_auth
def get_item(item_id):
    """
    Get single menu item detail including variation groups, options, and daily stock.
    ---
    tags: [Menu]
    security: []
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
    responses:
      200:
        description: Menu item with variation_groups and stock info
      404:
        description: Not found
    """
    db = get_user_client() if getattr(g, 'user_id', None) else get_db()
    item, err = fetch_or_403(db, "menu_items", item_id, select="*,menu_categories(name,slug)", not_found_msg=MSG.MENU_ITEM_NOT_FOUND)
    if err:
        return err
    if item.get("deleted_at"):
        return jsonify({"error": MSG.MENU_ITEM_NOT_FOUND}), 404

    from app.routes.events import _get_campus_id
    campus_id = _get_campus_id()
    if not campus_id and getattr(g, "user_role", None) != "super_admin":
        return jsonify({"code": "CAMPUS_SELECTION_REQUIRED", "error": MSG.CAMPUS_REQUIRED}), 400
    # same rule as the list: with no campus in the request (guest browsing) nothing is hidden
    if campus_id and item.get("campus_id") and item.get("campus_id") != campus_id:
        return jsonify({"error": MSG.MENU_ITEM_NOT_FOUND}), 404
    _apply_campus_availability(db, item, campus_id)

    groups = (
        db.table("menu_item_variation_groups")
        .select("*")
        .eq("menu_item_id", item_id)
        .order("sort_order")
        .execute()
    ) or []
    for group in groups:
        options = (
            db.table("menu_item_variation_options")
            .select("*")
            .eq("variation_group_id", group["id"])
            .order("sort_order")
            .execute()
        ) or []
        _attach_cushions(db, "menu_item_variation_options", options)
        group["options"] = options
    item["variation_groups"] = groups

    capacity, _, at_capacity = _kitchen_stats(db, campus_id)
    counts = _daily_item_counts(db)
    _enrich_item(item, counts, at_capacity)
    _attach_review_stats([item], _review_stats(db, [item_id]))

    _attach_cushions(db, "menu_items", [item])
    return jsonify(item), 200


@menu_bp.route("/items/<item_id>/addons", methods=["GET"])
@optional_auth
def get_item_addons(item_id):
    """
    Get add-on groups (e.g. "Sides", "Sauces") for a menu item, each with its
    available add-ons. Use this to render the required-selection popup before
    an item is added to the cart.
    ---
    tags: [Menu]
    security: []
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
    responses:
      200:
        description: List of addon groups, each with an `addons` array
      404:
        description: Menu item not found
    """
    db = get_user_client() if getattr(g, 'user_id', None) else get_db()
    existing, err = fetch_or_403(db, "menu_items", item_id, select="id,deleted_at,campus_id", not_found_msg=MSG.MENU_ITEM_NOT_FOUND)
    if err:
        return err
    if existing.get("deleted_at"):
        return jsonify({"error": MSG.MENU_ITEM_NOT_FOUND}), 404

    from app.routes.events import _get_campus_id
    campus_id = _get_campus_id()
    if not campus_id and getattr(g, 'user_role', None) != 'super_admin':
        return jsonify({'code': 'CAMPUS_SELECTION_REQUIRED', 'error': MSG.CAMPUS_REQUIRED}), 400
    if existing.get('campus_id') and existing['campus_id'] != campus_id and getattr(g, 'user_role', None) != 'super_admin':
        return jsonify({'error': MSG.MENU_ITEM_NOT_FOUND}), 404
    groups_q = db.table("menu_addon_groups").select("*").eq("menu_item_id", item_id)
    if not campus_id and getattr(g, 'user_role', None) != 'super_admin':
        return jsonify({'code': 'CAMPUS_SELECTION_REQUIRED', 'error': MSG.CAMPUS_REQUIRED}), 400
    if existing.get('campus_id') and existing['campus_id'] != campus_id and getattr(g, 'user_role', None) != 'super_admin':
        return jsonify({'error': MSG.MENU_ITEM_NOT_FOUND}), 404
    groups_q = groups_q.or_(f"campus_id.eq.{campus_id},campus_id.is.null") if campus_id else groups_q.is_("campus_id", "null")
    groups = groups_q.order("sort_order").execute() or []
    for group in groups:
        addons_q = (
            db.table("menu_addons")
            .select("id,name,description,price,is_available,sort_order")
            .eq("group_id", group["id"])
            .eq("is_archived", "false")
        )
        addons_q = addons_q.or_(f"campus_id.eq.{campus_id},campus_id.is.null") if campus_id else addons_q.is_("campus_id", "null")
        group["addons"] = addons_q.order("sort_order").execute() or []

    _attach_cushions(db, "menu_addons", [a for group in groups for a in group["addons"]])
    return jsonify({"addon_groups": groups}), 200


@menu_bp.route("/items/<item_id>/addon-groups", methods=["POST"])
@require_role("admin")
def create_addon_group(item_id):
    """
    Create a required (or optional) add-on group on a menu item, e.g.
    "Sides" with min_select=3, max_select=3, is_required=true (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          required: [name]
          properties:
            name: {type: string, example: "Sides"}
            is_required: {type: boolean, default: false}
            min_select: {type: integer, default: 0}
            max_select: {type: integer, default: 1}
            sort_order: {type: integer, default: 0}
    responses:
      201:
        description: Add-on group created
      400:
        description: Missing required field
      404:
        description: Menu item not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_items", item_id, select="id,campus_id", not_found_msg=MSG.MENU_ITEM_NOT_FOUND)
    if err:
        return err

    data = _json_body()
    if not data.get("name"):
        return jsonify({"error": MSG.MENU_ADDON_NAME_REQUIRED}), 400
    try:
        min_select = int(data.get("min_select", 0))
        max_select = int(data.get("max_select", 1))
        sort_order = int(data.get("sort_order", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "'min_select'/'max_select'/'sort_order' must be integers"}), 400
    if max_select < min_select:
        return jsonify({"error": MSG.MENU_ADDON_MAX_SELECT_INVALID}), 400

    campus_id = existing.get("campus_id")
    record = {
        "menu_item_id": item_id,
        "name": data["name"],
        "is_required": bool(data.get("is_required", False)),
        "min_select": min_select,
        "max_select": max_select,
        "sort_order": sort_order,
    }
    if campus_id:
        record["campus_id"] = campus_id
    result = db.table("menu_addon_groups").insert(record).execute()
    return jsonify(result[0] if isinstance(result, list) else result), 201


@menu_bp.route("/items/<item_id>/addon-groups/<group_id>", methods=["PATCH"])
@require_role("admin")
def update_addon_group(item_id, group_id):
    """
    Update an add-on group (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
    responses:
      200:
        description: Add-on group updated
      404:
        description: Add-on group not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_addon_groups", group_id, select="id,menu_item_id,min_select,max_select", not_found_msg=MSG.MENU_ADDON_GROUP_NOT_FOUND)
    if err:
        return err
    if str(existing.get("menu_item_id")) != str(item_id):
        return jsonify({"error": MSG.MENU_ADDON_GROUP_NOT_FOUND}), 404

    data = _json_body()
    allowed = {"name", "is_required", "min_select", "max_select", "sort_order"}
    update = {k: v for k, v in data.items() if k in allowed}
    if not update:
        return jsonify({"error": MSG.MENU_NO_VALID_FIELDS}), 400
    try:
        if "sort_order" in update:
            update["sort_order"] = int(update["sort_order"])
        if "min_select" in update or "max_select" in update:
            min_select = int(update.get("min_select", existing["min_select"]))
            max_select = int(update.get("max_select", existing["max_select"]))
            update["min_select"], update["max_select"] = min_select, max_select
    except (TypeError, ValueError):
        return jsonify({"error": "'min_select'/'max_select'/'sort_order' must be integers"}), 400
    if "min_select" in update and update["max_select"] < update["min_select"]:
        return jsonify({"error": MSG.MENU_ADDON_MAX_SELECT_INVALID}), 400
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    result, err = update_or_403(db, "menu_addon_groups", group_id, update)
    if err:
        return err
    return jsonify(result[0] if isinstance(result, list) else result), 200


@menu_bp.route("/items/<item_id>/addon-groups/<group_id>", methods=["DELETE"])
@require_role("admin")
def delete_addon_group(item_id, group_id):
    """
    Permanently delete an add-on group and all its linked add-ons (admin only).
    Cascades: menu_addons with group_id = this group are also deleted (ON DELETE CASCADE).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
    responses:
      200:
        description: Add-on group deleted
      404:
        description: Add-on group not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_addon_groups", group_id, select="id,menu_item_id", not_found_msg=MSG.MENU_ADDON_GROUP_NOT_FOUND)
    if err:
        return err
    if str(existing.get("menu_item_id")) != str(item_id):
        return jsonify({"error": MSG.MENU_ADDON_GROUP_NOT_FOUND}), 404
    try:
        result = db.table("menu_addon_groups").eq("id", group_id).eq("menu_item_id", item_id).delete().execute()
    except SupabaseError as e:
        if e.details.get("code") == "23503":
            # customers have ordered add-ons from this group: the order history must keep pointing at them
            return jsonify({"error": "This group has been ordered before, so it cannot be deleted. Archive its add-ons instead."}), 409
        raise
    if not result:
        return jsonify({"error": MSG.UPDATE_NOT_PERMITTED}), 403
    return jsonify({"message": MSG.MENU_ADDON_GROUP_DELETED}), 200


@menu_bp.route("/items", methods=["POST"])
@require_role("admin")
def create_item():
    """
    Create a new menu item (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [name, category_id, price]
          properties:
            name: {type: string}
            category_id: {type: string}
            price: {type: number}
            hp_earn_value: {type: integer}
            description: {type: string}
            daily_limit: {type: integer, description: "Max servings per day (null = unlimited)"}
    responses:
      201:
        description: Item created
      400:
        description: Missing required field
    """
    db = get_user_client()
    data = _json_body()
    for f in ["name", "category_id", "price"]:
        if data.get(f) is None:
            return jsonify({"error": f"'{f}' is required"}), 400

    validation_error = _validate_item_fields(data)
    if validation_error:
        return jsonify({'error': validation_error}), 400
    data["is_available"] = data.get("is_available", True)
    if "hp_multiplier" in data:
        try:
            data["hp_multiplier"] = float(data["hp_multiplier"])
        except (TypeError, ValueError):
            return jsonify({"error": "hp_multiplier must be 0.5, 1.0, or 2.0"}), 400
        if data["hp_multiplier"] not in {0.5, 1.0, 2.0}:
            return jsonify({"error": "hp_multiplier must be 0.5, 1.0, or 2.0"}), 400
    import re as _re, uuid as _uuid
    if not data.get("slug"):
        base = _re.sub(r"[^a-z0-9]+", "-", data["name"].lower()).strip("-")[:50]
        data["slug"] = f"{base}-{_uuid.uuid4().hex[:5]}"
    # Whitelist: must match menu_items columns exactly as they exist in Supabase
    MENU_ITEM_COLUMNS = {
        "name", "slug", "category_id", "price", "hp_earn_value", "description",
        "tags", "daily_limit", "is_available", "image_url", "is_featured",
        "hp_multiplier", "is_secret",
    }
    safe = {k: v for k, v in data.items() if k in MENU_ITEM_COLUMNS}
    if safe.get("image_url") and not is_cms_image_url(safe["image_url"]):
        return jsonify({"error": MSG.UPLOAD_URL_INVALID}), 400
    campus_id = resolve_scoped_campus_id(data.get('campus_id'))
    category_error = _category_matches_scope(db, data['category_id'], campus_id)
    if category_error:
        return category_error
    if campus_id and "campus_id" not in safe:
        safe["campus_id"] = campus_id
    writer, err = _cushion_write(db, data, safe, campus_id, safe.get('price'))
    if err:
        return err
    try:
        result = writer.table("menu_items").insert(safe).execute()
    except Exception as exc:
        return jsonify({"error": MSG.MENU_ITEM_CREATE_FAILED.format(error=str(exc)[:120])}), 400
    created = result[0] if isinstance(result, list) else result
    _log_menu_admin_action(g.user_id, "menu_items", created.get("id"), "create", after_data=safe)
    return jsonify(created), 201


@menu_bp.route("/items/<item_id>/image", methods=["POST"])
@require_role("admin")
def update_menu_item_image(item_id):
    """Update menu item image with Cloudinary URL."""
    data = _json_body()
    image_url = data.get("image_url")
    if not image_url:
        return jsonify({"error": "image_url is required"}), 400
    if not is_cms_image_url(image_url):
        return jsonify({"error": MSG.UPLOAD_URL_INVALID}), 400

    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_items", item_id, select="id", not_found_msg="Menu item not found")
    if err:
        return err
    result, err = update_or_403(db, "menu_items", item_id, {"image_url": image_url, "updated_at": datetime.now(timezone.utc).isoformat()})
    if err:
        return err
    return jsonify({"image_url": image_url}), 200


@menu_bp.route("/items/<item_id>", methods=["PATCH"])
@require_role("admin")
def update_item(item_id):
    """
    Update a menu item (admin only). Supports setting or clearing daily_limit.
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: body
        name: body
        schema:
          properties:
            name: {type: string}
            price: {type: number}
            hp_earn_value: {type: integer}
            is_available: {type: boolean}
            description: {type: string}
            daily_limit: {type: integer, description: "Set to null to remove daily limit"}
    responses:
      200:
        description: Item updated
    """
    # Whitelist for PATCH: only columns that exist in menu_items (Supabase source of truth)
    MENU_ITEM_UPDATE_COLUMNS = {
        "name", "slug", "category_id", "price", "hp_earn_value", "description",
        "tags", "image_url", "is_featured", "hp_multiplier",
        "is_available", "daily_limit", "is_secret",
    }
    db = get_user_client()
    data = _json_body()
    # Fetch before-state for audit and sell-out detection
    before, err = fetch_or_403(db, "menu_items", item_id, select="id,name,is_available,campus_id,price", not_found_msg="Menu item not found")
    if err:
        return err
    safe_data = {k: v for k, v in data.items() if k in MENU_ITEM_UPDATE_COLUMNS}
    validation_error = _validate_item_fields(safe_data)
    if validation_error:
        return jsonify({'error': validation_error}), 400
    if 'category_id' in safe_data:
        category_error = _category_matches_scope(db, safe_data['category_id'], before.get('campus_id'))
        if category_error:
            return category_error
    if safe_data.get("image_url") and not is_cms_image_url(safe_data["image_url"]):
        return jsonify({"error": MSG.UPLOAD_URL_INVALID}), 400
    if "hp_multiplier" in safe_data:
        try:
            safe_data["hp_multiplier"] = float(safe_data["hp_multiplier"])
        except (TypeError, ValueError):
            return jsonify({"error": "hp_multiplier must be 0.5, 1.0, or 2.0"}), 400
        if safe_data["hp_multiplier"] not in {0.5, 1.0, 2.0}:
            return jsonify({"error": "hp_multiplier must be 0.5, 1.0, or 2.0"}), 400
    safe_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    writer, err = _cushion_write(db, data, safe_data, before.get('campus_id'), safe_data.get('price', before.get('price')))
    if err:
        return err
    try:
        result, err = update_or_403(writer, "menu_items", item_id, safe_data)
    except SupabaseError as e:
        if e.details.get("code") == "23505":
            return jsonify({"error": "slug already exists"}), 400
        raise
    if err:
        return err
    if 'is_available' in safe_data and before.get('campus_id'):
        db.table('menu_item_availability').upsert({'menu_item_id': item_id, 'campus_id': before['campus_id'], 'is_available': safe_data['is_available'], 'updated_at': safe_data['updated_at']}, on_conflict='menu_item_id,campus_id').execute()
    data = safe_data  # use safe_data for audit below
    updated = result[0] if isinstance(result, list) else result
    # Audit log
    _log_menu_admin_action(g.user_id, "menu_items", item_id, "update",
                           before_data={"is_available": before.get("is_available"), "name": before.get("name")},
                           after_data={k: v for k, v in data.items() if k != "updated_at"})
    # Sell-out notification: is_available just became False
    was_available = before.get("is_available", True)
    now_available = data.get("is_available")
    if now_available is False and was_available:
        _notify_sellout(item_id, before.get("name", "Item"), before.get("campus_id"))
    return jsonify(updated), 200


@menu_bp.route("/items/<item_id>/availability", methods=["PATCH"])
@require_role("admin", "kitchen")
def update_item_availability(item_id):
    """
    Update this campus's availability for a menu item — on/off, daily cap,
    price override, ordering window. Scoped to the caller's own campus.
    """
    db = get_user_client()
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": MSG.JSON_OBJECT_REQUIRED}), 400
    campus_id = resolve_scoped_campus_id(data.get("campus_id"))
    if not campus_id:
        return jsonify({"error": MSG.CAMPUS_ID_REQUIRED}), 400

    if not validate_uuid(str(campus_id)):
        return jsonify({"error": MSG.INVALID_CAMPUS_ID}), 400

    parent, err = fetch_or_403(db, 'menu_items', item_id, select='id,campus_id,deleted_at', not_found_msg=MSG.MENU_ITEM_NOT_FOUND)
    if err:
        return err
    if parent.get('deleted_at') or parent.get('campus_id') not in (None, campus_id):
        return jsonify({'error': MSG.MENU_ITEM_NOT_FOUND}), 404
    validation_error = _validate_item_fields(data)
    if validation_error:
        return jsonify({'error': validation_error}), 400
    if data.get('price_override') is not None:
        try:
            value = float(data['price_override'])
            if isinstance(data['price_override'], bool) or not math.isfinite(value) or value < 0:
                raise ValueError()
            data['price_override'] = value
        except (TypeError, ValueError, OverflowError):
            return jsonify({'error': MSG.MENU_PRICE_OVERRIDE_INVALID}), 400
    import re
    for field in ('opens_at', 'closes_at'):
        if data.get(field) is not None and not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?', str(data[field])):
            return jsonify({'error': MSG.MENU_TIME_FIELD_INVALID.format(field=field)}), 400
    if 'available_weekdays' in data:
        try:
            data['available_weekdays'] = validate_weekdays(data['available_weekdays'])
        except ValueError as exc:
            return jsonify({'error': str(exc)}), 400
    AVAILABILITY_FIELDS = {"is_available", "daily_limit", "price_override", "opens_at", "closes_at", "available_weekdays"}
    safe = {k: v for k, v in data.items() if k in AVAILABILITY_FIELDS}
    if not safe:
        return jsonify({"error": MSG.MENU_AVAILABILITY_FIELDS_REQUIRED}), 400
    safe["updated_at"] = datetime.now(timezone.utc).isoformat()

    result = db.table("menu_item_availability").upsert(
        {"menu_item_id": item_id, "campus_id": campus_id, **safe},
        on_conflict="menu_item_id,campus_id",
    )
    updated = result[0] if isinstance(result, list) else result

    if safe.get("is_available") is False:
        item = db.table("menu_items").select("name").eq("id", item_id).single().execute()
        if item:
            _notify_sellout(item_id, item.get("name", "Item"), campus_id)

    return jsonify(updated), 200


@menu_bp.route("/items/bulk-availability", methods=["PATCH"])
@require_role("admin", "kitchen")
def bulk_update_availability():
    """
    Bulk update availability for multiple menu items (admin/kitchen).
    Use during a rush when multiple items sell out simultaneously.
    """
    db = get_user_client()
    data = _json_body()
    item_ids = data.get("item_ids")
    if not item_ids or not isinstance(item_ids, list):
        return jsonify({"error": MSG.MENU_ITEM_IDS_REQUIRED}), 400
    if "is_available" not in data:
        return jsonify({"error": MSG.MENU_AVAILABILITY_REQUIRED}), 400

    campus_id = resolve_scoped_campus_id(data.get("campus_id"))
    if not campus_id:
        return jsonify({"error": "campus_id is required"}), 400

    if not isinstance(data['is_available'], bool):
        return jsonify({'error': MSG.MENU_AVAILABILITY_BOOLEAN_REQUIRED}), 400
    is_available = data['is_available']
    updated = []
    failed = []
    now_ts = datetime.now(timezone.utc).isoformat()
    for item_id in item_ids:
        try:
            parent, err = fetch_or_403(db, 'menu_items', item_id, select='id,campus_id,deleted_at', not_found_msg=MSG.MENU_ITEM_NOT_FOUND)
            if err or parent.get('deleted_at') or parent.get('campus_id') not in (None, campus_id):
                failed.append({'id': item_id, 'error': MSG.MENU_ITEM_NOT_FOUND})
                continue
            if parent.get('campus_id') == campus_id and getattr(g, 'user_role', None) in ('admin', 'super_admin'):
                db.table('menu_items').eq('id', item_id).update({'is_available': is_available, 'updated_at': now_ts}).execute()
            db.table("menu_item_availability").upsert({
                "menu_item_id": item_id,
                "campus_id": campus_id,
                "is_available": is_available,
                "updated_at": now_ts,
            }, on_conflict="menu_item_id,campus_id").execute()
            updated.append(item_id)
            if not is_available:
                item = db.table("menu_items").select("name").eq("id", item_id).single().execute()
                if item:
                    _notify_sellout(item_id, item.get("name", "Item"), campus_id)
        except Exception as exc:
            failed.append({"id": item_id, "error": str(exc)})

    return jsonify({
        "updated_count": len(updated),
        "failed_count": len(failed),
        "is_available": is_available,
        "updated": updated,
        "failed": failed,
    }), 200


@menu_bp.route("/items/<item_id>/archive", methods=["POST"])
@require_role("admin")
def archive_item(item_id):
    """
    Soft-archive a menu item (admin only). Order history is preserved.
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
    responses:
      200:
        description: Item archived
    """
    db = get_user_client()
    before, err = fetch_or_403(db, "menu_items", item_id, select="id,name,is_available,campus_id", not_found_msg="Menu item not found")
    if err:
        return err
    now_ts = datetime.now(timezone.utc).isoformat()
    result, err = update_or_403(db, "menu_items", item_id, {"deleted_at": now_ts, "is_available": False})
    if err:
        return err
    _log_menu_admin_action(g.user_id, "menu_items", item_id, "archive",
                           before_data={"is_available": before.get("is_available"), "name": before.get("name")},
                           after_data={"is_available": False, "deleted_at": now_ts})
    # Sell-out notification only if item was previously available
    if before.get("is_available", True):
        _notify_sellout(item_id, before.get("name", "Item"), before.get("campus_id"))
    return jsonify({"message": MSG.MENU_ITEM_ARCHIVED, "item": result[0] if isinstance(result, list) else result}), 200


@menu_bp.route("/items/<item_id>/variation-groups", methods=["POST"])
@require_role("admin")
def create_variation_group(item_id):
    """
    Create a variation group on a menu item (admin only).
    Use this when a combo lets customers pick which side accompanies their meal.
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          required: [name]
          properties:
            name: {type: string, example: "Choose your side"}
            is_required: {type: boolean, default: false}
            min_selections: {type: integer, default: 0}
            max_selections: {type: integer, default: 1}
            sort_order: {type: integer, default: 0}
    responses:
      201:
        description: Variation group created
      400:
        description: Missing required field
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_items", item_id, select="id,campus_id", not_found_msg=MSG.MENU_ITEM_NOT_FOUND)
    if err:
        return err
    data = _json_body()
    if not data.get("name"):
        return jsonify({"error": MSG.MENU_ADDON_NAME_REQUIRED}), 400
    try:
        min_selections = int(data.get("min_selections", 0))
        max_selections = int(data.get("max_selections", 1))
        sort_order = int(data.get("sort_order", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "'min_selections'/'max_selections'/'sort_order' must be integers"}), 400
    if max_selections < min_selections:
        return jsonify({"error": MSG.MENU_ADDON_MAX_SELECT_INVALID}), 400

    campus_id = existing.get("campus_id")
    record = {
        "menu_item_id": item_id,
        "name": data["name"],
        "is_required": bool(data.get("is_required", False)),
        "min_selections": min_selections,
        "max_selections": max_selections,
        "sort_order": sort_order,
    }
    if campus_id:
        record["campus_id"] = campus_id
    result = db.table("menu_item_variation_groups").insert(record).execute()
    return jsonify(result[0] if isinstance(result, list) else result), 201


@menu_bp.route("/items/<item_id>/variation-groups/<group_id>", methods=["PATCH"])
@require_role("admin")
def update_variation_group(item_id, group_id):
    """
    Update a variation group (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
    responses:
      200:
        description: Group updated
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_item_variation_groups", group_id, select="id,menu_item_id,min_selections,max_selections", not_found_msg="Variation group not found")
    if err:
        return err
    if str(existing.get("menu_item_id")) != str(item_id):
        return jsonify({"error": "Variation group not found"}), 404
    data = _json_body()
    allowed = {"name", "is_required", "min_selections", "max_selections", "sort_order"}
    update = {k: v for k, v in data.items() if k in allowed}
    if not update:
        return jsonify({"error": MSG.MENU_NO_VALID_FIELDS}), 400
    if "min_selections" in update or "max_selections" in update:
        try:
            min_sel = int(update.get("min_selections", existing["min_selections"]))
            max_sel = int(update.get("max_selections", existing["max_selections"]))
        except (TypeError, ValueError):
            return jsonify({"error": "'min_selections'/'max_selections' must be integers"}), 400
        if max_sel < min_sel:
            return jsonify({"error": MSG.MENU_ADDON_MAX_SELECT_INVALID}), 400
        update["min_selections"], update["max_selections"] = min_sel, max_sel
    if "sort_order" in update:
        try:
            update["sort_order"] = int(update["sort_order"])
        except (TypeError, ValueError):
            return jsonify({"error": "'sort_order' must be an integer"}), 400
    result, err = update_or_403(db, "menu_item_variation_groups", group_id, update)
    if err:
        return err
    return jsonify(result[0] if isinstance(result, list) else result), 200


@menu_bp.route("/items/<item_id>/variation-groups/<group_id>/options", methods=["POST"])
@require_role("admin")
def create_variation_option(item_id, group_id):
    """
    Add a choice option to a variation group (admin only).
    E.g. "Coleslaw" (free), "Plantain" (+₦200).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          required: [name]
          properties:
            name: {type: string, example: "Coleslaw"}
            price_delta: {type: number, default: 0, description: "Extra charge for this choice"}
            is_available: {type: boolean, default: true}
            sort_order: {type: integer, default: 0}
    responses:
      201:
        description: Option created
      400:
        description: Missing required field
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_item_variation_groups", group_id, select="id,menu_item_id,campus_id", not_found_msg="Variation group not found")
    if err:
        return err
    if str(existing.get("menu_item_id")) != str(item_id):
        return jsonify({"error": "Variation group not found"}), 404
    data = _json_body()
    if not data.get("name"):
        return jsonify({"error": MSG.MENU_ADDON_NAME_REQUIRED}), 400
    try:
        price_delta = float(data.get("price_delta", 0))
        sort_order = int(data.get("sort_order", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "'price_delta'/'sort_order' must be numbers"}), 400

    campus_id = existing.get("campus_id")
    record = {
        "variation_group_id": group_id,
        "name": data["name"],
        "price_delta": price_delta,
        "is_available": bool(data.get("is_available", True)),
        "sort_order": sort_order,
    }
    if campus_id:
        record["campus_id"] = campus_id
    writer, err = _cushion_write(db, data, record, campus_id, price_delta)
    if err:
        return err
    result = writer.table("menu_item_variation_options").insert(record).execute()
    return jsonify(result[0] if isinstance(result, list) else result), 201


@menu_bp.route("/items/<item_id>/variation-groups/<group_id>/options/<option_id>", methods=["PATCH"])
@require_role("admin")
def update_variation_option(item_id, group_id, option_id):
    """
    Update a variation option (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
      - in: path
        name: option_id
        type: string
        required: true
      - in: body
        name: body
        schema:
          properties:
            name: {type: string}
            price_delta: {type: number}
            is_available: {type: boolean}
            sort_order: {type: integer}
    responses:
      200:
        description: Option updated
      404:
        description: Not found
    """
    db = get_user_client()
    data = _json_body()
    allowed = {"name", "price_delta", "is_available", "sort_order"}
    update = {k: v for k, v in data.items() if k in allowed}
    existing, err = fetch_or_403(db, "menu_item_variation_options", option_id, select="id,variation_group_id,campus_id,price_delta", not_found_msg="Variation option not found")
    if err:
        return err
    if str(existing.get("variation_group_id")) != str(group_id):
        return jsonify({"error": "Variation option not found"}), 404
    if not update and "cushion_amount" not in data:
        return jsonify({"error": MSG.MENU_NO_VALID_FIELDS}), 400
    try:
        if "price_delta" in update:
            update["price_delta"] = float(update["price_delta"])
        if "sort_order" in update:
            update["sort_order"] = int(update["sort_order"])
    except (TypeError, ValueError):
        return jsonify({"error": "'price_delta'/'sort_order' must be numbers"}), 400
    parent, err = fetch_or_403(db, 'menu_item_variation_groups', group_id, select='id,menu_item_id,campus_id', not_found_msg='Variation group not found')
    if err:
        return err
    if str(parent.get('menu_item_id')) != str(item_id) or parent.get('campus_id') != existing.get('campus_id'):
        return jsonify(error='Variation group not found'), 404
    writer, err = _cushion_write(db, data, update, existing.get('campus_id'), update.get('price_delta', existing.get('price_delta')))
    if err:
        return err
    result, err = update_or_403(writer, "menu_item_variation_options", option_id, update)
    if err:
        return err
    return jsonify(result[0] if isinstance(result, list) else result), 200


@menu_bp.route("/items/<item_id>/variation-groups/<group_id>/options/<option_id>", methods=["DELETE"])
@require_role("admin")
def delete_variation_option(item_id, group_id, option_id):
    """
    Delete a variation option (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
      - in: path
        name: option_id
        type: string
        required: true
    responses:
      200:
        description: Option deleted
      404:
        description: Not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_item_variation_options", option_id, select="id,variation_group_id", not_found_msg="Variation option not found")
    if err:
        return err
    if str(existing.get("variation_group_id")) != str(group_id):
        return jsonify({"error": "Variation option not found"}), 404
    result = db.table("menu_item_variation_options").eq("id", option_id).delete().execute()
    if not result:
        return jsonify({"error": MSG.UPDATE_NOT_PERMITTED}), 403
    return jsonify({"message": "Variation option deleted"}), 200


@menu_bp.route("/items/<item_id>/variation-groups/<group_id>", methods=["DELETE"])
@require_role("admin")
def delete_variation_group(item_id, group_id):
    """
    Delete a variation group and all its options (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: path
        name: group_id
        type: string
        required: true
    responses:
      200:
        description: Group deleted
      404:
        description: Not found
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_item_variation_groups", group_id, select="id,menu_item_id", not_found_msg="Variation group not found")
    if err:
        return err
    if str(existing.get("menu_item_id")) != str(item_id):
        return jsonify({"error": "Variation group not found"}), 404
    # the options go with the group (ON DELETE CASCADE on variation_group_id)
    result = db.table("menu_item_variation_groups").eq("id", group_id).delete().execute()
    if not result:
        return jsonify({"error": MSG.UPDATE_NOT_PERMITTED}), 403
    return jsonify({"message": "Variation group and all options deleted"}), 200


@menu_bp.route("/addons", methods=["GET"])
@optional_auth
def list_addons():
    """
    List available add-on items — optional extras customers can append to any order
    (not tied to a specific combo or main item).
    ---
    tags: [Menu]
    security: []
    responses:
      200:
        description: List of add-ons
    """
    from app.routes.events import _get_campus_id
    campus_id = _get_campus_id()
    if not campus_id and getattr(g, 'user_role', None) != 'super_admin':
        return jsonify({'code': 'CAMPUS_SELECTION_REQUIRED', 'error': MSG.CAMPUS_REQUIRED}), 400
    db = get_user_client() if getattr(g, 'user_id', None) else get_db()
    addons = (
        db.table("menu_addons")
        .select("*")
        .eq("is_archived", "false")
        .eq("is_available", "true")
        .is_("group_id", "null")
        .order("sort_order")
        .execute()
    ) or []
    campus_id = _get_campus_id()
    if campus_id:
        addons = [a for a in addons if not a.get("campus_id") or a.get("campus_id") == campus_id]
    else:
        addons = [a for a in addons if not a.get("campus_id")]
    _attach_cushions(db, "menu_addons", addons)
    return jsonify(addons), 200


@menu_bp.route("/addons", methods=["POST"])
@require_role("admin")
def create_addon():
    """
    Create an add-on item (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [name, price]
          properties:
            name: {type: string, example: "Extra Sauce"}
            description: {type: string}
            price: {type: number}
            is_available: {type: boolean, default: true}
            sort_order: {type: integer, default: 0}
            group_id: {type: string, description: "Optional — links this add-on into a menu item's add-on group (e.g. 'Sides'). Omit for a global/flat add-on."}
    responses:
      201:
        description: Add-on created
      400:
        description: Missing required field
    """
    db = get_user_client()
    data = _json_body()
    for f in ["name", "price"]:
        if data.get(f) is None:
            return jsonify({"error": f"'{f}' is required"}), 400
    try:
        price = float(data["price"])
        sort_order = int(data.get("sort_order", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "'price' must be a number and 'sort_order' an integer"}), 400
    if data.get("group_id"):
        group_existing, err = fetch_or_403(db, "menu_addon_groups", data["group_id"], select="id,campus_id", not_found_msg="Add-on group not found")
        if err:
            return err

    campus_id = group_existing.get('campus_id') if data.get('group_id') else resolve_scoped_campus_id(data.get('campus_id'))
    record = {
        "name": data["name"],
        "description": data.get("description", ""),
        "price": price,
        "is_available": bool(data.get("is_available", True)),
        "is_archived": False,
        "sort_order": sort_order,
    }
    if campus_id:
        record["campus_id"] = campus_id
    if data.get("group_id"):
        record["group_id"] = data["group_id"]
    writer, err = _cushion_write(db, data, record, campus_id, price)
    if err:
        return err
    result = writer.table("menu_addons").insert(record).execute()
    return jsonify(result[0] if isinstance(result, list) else result), 201


@menu_bp.route("/addons/<addon_id>", methods=["PATCH"])
@require_role("admin")
def update_addon(addon_id):
    """
    Update an add-on item (admin only).
    ---
    tags: [Menu]
    parameters:
      - in: path
        name: addon_id
        type: string
        required: true
    responses:
      200:
        description: Add-on updated
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_addons", addon_id, select="id,campus_id,price", not_found_msg="Add-on not found")
    if err:
        return err
    data = _json_body()
    allowed = {"name", "description", "price", "is_available", "sort_order", "group_id"}
    update = {k: v for k, v in data.items() if k in allowed}
    if not update and "cushion_amount" not in data:
        return jsonify({"error": MSG.MENU_NO_VALID_FIELDS}), 400
    try:
        if "price" in update:
            update["price"] = float(update["price"])
        if "sort_order" in update:
            update["sort_order"] = int(update["sort_order"])
    except (TypeError, ValueError):
        return jsonify({"error": "'price' must be a number and 'sort_order' an integer"}), 400
    if update.get("group_id"):
        group_existing, err = fetch_or_403(db, "menu_addon_groups", update["group_id"], select="id,campus_id", not_found_msg="Add-on group not found")
        if err:
            return err
        if group_existing.get('campus_id') != existing.get('campus_id'):
            return jsonify(error='Add-on group must belong to the same campus'), 400
    writer, err = _cushion_write(db, data, update, existing.get('campus_id'), update.get('price', existing.get('price')))
    if err:
        return err
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    result, err = update_or_403(writer, "menu_addons", addon_id, update)
    if err:
        return err
    return jsonify(result[0] if isinstance(result, list) else result), 200


@menu_bp.route("/addons/<addon_id>/archive", methods=["POST"])
@require_role("admin")
def archive_addon(addon_id):
    """
    Archive an add-on item (admin only).
    ---
    tags: [Menu]
    responses:
      200:
        description: Add-on archived
    """
    db = get_user_client()
    existing, err = fetch_or_403(db, "menu_addons", addon_id, select="id", not_found_msg="Add-on not found")
    if err:
        return err
    result, err = update_or_403(db, "menu_addons", addon_id, {"is_archived": True, "is_available": False, "updated_at": datetime.now(timezone.utc).isoformat()})
    if err:
        return err
    return jsonify({"message": MSG.MENU_ADDON_ARCHIVED, "addon": result[0] if isinstance(result, list) else result}), 200


@menu_bp.route("/kitchen-capacity", methods=["GET"])
def get_kitchen_capacity():
    """
    Get the kitchen's current daily order capacity and today's order count.
    ---
    tags: [Menu]
    security: []
    responses:
      200:
        description: Kitchen capacity info
    """
    db = get_user_client()
    capacity, orders_today, at_capacity = _kitchen_stats(db)
    return jsonify({
        "daily_order_capacity": capacity,
        "orders_today": orders_today,
        "is_at_capacity": at_capacity,
    }), 200


@menu_bp.route("/kitchen-capacity", methods=["PATCH"])
@require_role("admin")
def set_kitchen_capacity():
    """
    Set the kitchen's daily order capacity (admin only).
    Pass null to remove the limit entirely.
    ---
    tags: [Menu]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          properties:
            daily_order_capacity:
              type: integer
              description: "Max orders the kitchen will accept today. null = no cap."
    responses:
      200:
        description: Capacity updated
      400:
        description: Invalid value
    """
    db = get_user_client()
    data = _json_body()
    cap = data.get("daily_order_capacity")
    campus_id = resolve_scoped_campus_id(data.get("campus_id"))
    if not campus_id:
        return jsonify({"error": "campus_id is required"}), 400
    now_iso = datetime.now(timezone.utc).isoformat()

    if cap is None:
        db.table("kitchen_settings").upsert(
            {"key": "daily_order_capacity", "campus_id": campus_id, "value": "", "updated_at": now_iso, "updated_by": g.user_id},
            on_conflict="key,campus_id",
        ).execute()
        return jsonify({"daily_order_capacity": None, "message": MSG.MENU_CAPACITY_LIMIT_REMOVED}), 200

    if not isinstance(cap, int) or isinstance(cap, bool) or cap < 1:
        return jsonify({"error": MSG.MENU_CAPACITY_POSITIVE}), 400
    db.table("kitchen_settings").upsert(
        {"key": "daily_order_capacity", "campus_id": campus_id, "value": str(cap), "updated_at": now_iso, "updated_by": g.user_id},
        on_conflict="key,campus_id",
    ).execute()
    _, orders_today, at_capacity = _kitchen_stats(db, campus_id)
    return jsonify({
        "daily_order_capacity": cap,
        "orders_today": orders_today,
        "is_at_capacity": at_capacity,
    }), 200
