"""
Cart routes — persistent per-user cart management.

CUSTOMIZATION MODEL DOCUMENTATION:
  - Customization options (selected variations, preparation notes) are stored inside the
    `cart_items.options` (JSONB) column on the client side (Option B snapshot model).
"""

from flask import Blueprint, request, jsonify, g
from app.middleware.auth import require_auth
from app.db import get_user_client
from app.messages import MSG
from datetime import datetime, timezone

cart_bp = Blueprint("cart", __name__)


@cart_bp.route("", methods=["GET"])
@require_auth
def get_cart():
    """
    Get the authenticated user's cart with current item prices.
    ---
    tags: [Cart]
    responses:
      200:
        description: Cart contents and subtotal
        schema:
          properties:
            items: {type: array}
            subtotal: {type: number}
            item_count: {type: integer}
    """
    db = get_user_client()
    items = (
        db.table("cart_items")
        .select("*,menu_items(id,name,price,image_url,is_available,hp_earn_value,hp_earn,hp_multiplier)")
        .eq("user_id", g.user_id)
        .order("created_at")
        .execute()
    ) or []

    campus_id = getattr(g, 'campus_id', None)
    item_ids = sorted({item['menu_item_id'] for item in items if item.get('menu_item_id')})
    availability_rows = (db.table('menu_item_availability')
        .select('menu_item_id,is_available,daily_limit,price_override,opens_at,closes_at,available_weekdays')
        .eq('campus_id', campus_id).in_('menu_item_id', item_ids).execute() or []) if campus_id and item_ids else []
    availability = {row['menu_item_id']: row for row in availability_rows}

    subtotal = 0.0
    hp_earn_preview = 0
    has_unavailable = False
    for item in items:
        menu = item.get("menu_items") or {}
        if menu:
            from app.routes.menu import _apply_campus_availability
            _apply_campus_availability(db, menu, campus_id, availability=availability.get(item['menu_item_id']))
        from app.services.order_service import _resolve_item_variations, _resolve_item_addons
        invalid_choices = False
        try:
            variations, resolved_variations = _resolve_item_variations(db, dict(menu, id=item['menu_item_id']), item.get('selected_variations') or [])
            addons, resolved_addons = _resolve_item_addons(db, dict(menu, id=item['menu_item_id']), item.get('selected_addons') or [])
            menu['base_price'] = menu.get('price', 0)
            menu['price'] = round(float(menu['base_price']) + float(variations) + addons, 2)
            item['modifier_summary'] = [v['option_name'] for v in resolved_variations] + [a['name_snapshot'] for a in resolved_addons]
        except ValueError as exc:
            invalid_choices = True
            item['selection_error'] = str(exc)
        qty = float(item.get("quantity", 1))
        subtotal += qty * float(menu.get("price", 0))
        hp_earn_preview += int(qty) * int(menu.get("hp_earn_value") or menu.get("hp_earn") or 0)
        # Surface unavailability flag on each item
        item["is_unavailable"] = invalid_choices or not bool(menu.get("is_available", True))
        if item["is_unavailable"]:
            has_unavailable = True

    return jsonify({
        "items": items,
        "subtotal": round(subtotal, 2),
        "item_count": len(items),
        "hp_earn_preview": hp_earn_preview,
        "has_unavailable_items": has_unavailable,
    }), 200


@cart_bp.route("", methods=["POST"])
@require_auth
def add_to_cart():
    """
    Add an item to the cart. If the item already exists, quantity is incremented.
    ---
    tags: [Cart]
    parameters:
      - in: body
        name: body
        required: true
        schema:
          required: [menu_item_id]
          properties:
            menu_item_id: {type: string}
            quantity: {type: integer, default: 1}
            notes: {type: string, description: "Special preparation notes"}
    responses:
      201:
        description: Item added
      200:
        description: Item already in cart — quantity updated
      404:
        description: Menu item not found
    """
    db = get_user_client()
    data = request.get_json(force=True) or {}
    menu_item_id = (data.get("menu_item_id") or "").strip()
    if not menu_item_id:
        return jsonify({"error": MSG.CART_MENU_ITEM_REQUIRED}), 400

    try:
        quantity = max(1, min(50, int(data.get("quantity", 1))))
    except (ValueError, TypeError, OverflowError):   # "abc", None, "", and Infinity (json accepts it) -> clean 400
        return jsonify({"error": MSG.CART_QUANTITY_INVALID}), 400
    # Notes are stored inside the `options` jsonb column (cart_items has no `notes` column)
    notes = data.get("notes", "")

    selected_variations = data.get("selected_variations") or []
    selected_addons = data.get("selected_addons") or []

    campus_id = getattr(g, 'campus_id', None)
    menu_item = (
        db.table("menu_items")
        .select("id,name,price,is_available,campus_id")
        .eq("id", menu_item_id)
        .is_("deleted_at", "null")
        .single()
        .execute()
    )
    if not menu_item:
        return jsonify({"error": MSG.MENU_ITEM_NOT_FOUND}), 404
    if campus_id and menu_item.get("campus_id") not in (None, campus_id):
        return jsonify({"error": MSG.CART_MENU_ITEM_NOT_FOUND}), 404

    now = datetime.now(timezone.utc).isoformat()

    # Deduplication check: compare menu_item_id and customization equality (selected_variations and selected_addons)
    user_items = (
        db.table("cart_items")
        .select("id,quantity,options,selected_variations,selected_addons")
        .eq("user_id", g.user_id)
        .eq("menu_item_id", menu_item_id)
        .execute()
    ) or []

    existing = None
    for item in user_items:
        existing_options = item.get('options') or {}
        if not isinstance(existing_options, dict):
            import json
            try:
                existing_options = json.loads(existing_options)
            except (ValueError, TypeError):
                existing_options = {}
        item_vars = item.get("selected_variations") or []
        item_addons = item.get("selected_addons") or []
        if item.get("options") and isinstance(item.get("options"), dict):
            if not item_vars and item["options"].get("selected_variations"):
                item_vars = item["options"]["selected_variations"]
            if not item_addons and item["options"].get("selected_addons"):
                item_addons = item["options"]["selected_addons"]

        if item_vars == selected_variations and item_addons == selected_addons and existing_options.get("notes", "") == notes:
            existing = item
            break

    if existing:
        new_qty = min(50, existing["quantity"] + quantity)
        existing_opts = existing.get("options") or {}
        if isinstance(existing_opts, str):
            import json as _json
            try:
                existing_opts = _json.loads(existing_opts)
            except Exception:
                existing_opts = {}
        update_payload = {"quantity": new_qty, "updated_at": now}
        if notes:
            existing_opts["notes"] = notes
            update_payload["options"] = existing_opts
        if selected_variations:
            update_payload["selected_variations"] = selected_variations
        if selected_addons:
            update_payload["selected_addons"] = selected_addons
        db.table("cart_items").eq("id", existing["id"]).update(update_payload)
        return jsonify({"message": MSG.CART_ITEM_UPDATED, "quantity": new_qty}), 200

    options_payload = {}
    if notes:
        options_payload["notes"] = notes
    if selected_variations:
        options_payload["selected_variations"] = selected_variations
    if selected_addons:
        options_payload["selected_addons"] = selected_addons

    insert_payload = {
        "user_id": g.user_id,
        "menu_item_id": menu_item_id,
        "quantity": quantity,
        "options": options_payload,
        "selected_variations": selected_variations,
        "selected_addons": selected_addons,
        "added_at": now,
        "created_at": now,
        "updated_at": now,
    }
    if campus_id:
        insert_payload["campus_id"] = campus_id
    try:
        result = db.table("cart_items").insert(insert_payload)
        return jsonify({
            "message": MSG.CART_ITEM_ADDED,
            "item": result[0] if isinstance(result, list) else result,
        }), 201
    except Exception as e:
        err_str = str(e)
        if "23505" in err_str or "duplicate" in err_str.lower() or "unique" in err_str.lower():
            # Concurrent double-add occurred — fall back to update path. The unique constraint is on
            # (user_id, menu_item_id, options_hash), where options_hash is generated from
            # (selected_variations, selected_addons) — so a customer can legitimately have several rows
            # for the same menu item with different variant/add-on choices. .single() below would match
            # more than one of those, and PostgREST's "exactly one row" contract just returns None rather
            # than erroring, silently skipping the merge. Fetch every candidate row instead and match the
            # exact variant/add-on combination in Python, where list/dict equality isn't affected by JSON
            # key-ordering the way a PostgREST eq= filter on a JSON column could be.
            candidates = (
                db.table("cart_items")
                .select("id,quantity,options,selected_variations,selected_addons")
                .eq("user_id", g.user_id)
                .eq("menu_item_id", menu_item_id)
                .execute()
            ) or []
            cur = next(
                (
                    c for c in candidates
                    if (c.get("selected_variations") or []) == (selected_variations or [])
                    and (c.get("selected_addons") or []) == (selected_addons or [])
                ),
                None,
            )
            if cur:
                new_qty = min(50, cur["quantity"] + quantity)
                update_payload = {"quantity": new_qty, "updated_at": now}
                if notes:
                    existing_opts = cur.get("options") or {}
                    if isinstance(existing_opts, str):
                        import json as _json
                        try:
                            existing_opts = _json.loads(existing_opts)
                        except Exception:
                            existing_opts = {}
                    existing_opts["notes"] = notes
                    update_payload["options"] = existing_opts
                if selected_variations:
                    update_payload["selected_variations"] = selected_variations
                if selected_addons:
                    update_payload["selected_addons"] = selected_addons
                db.table("cart_items").eq("id", cur["id"]).update(update_payload)
                return jsonify({"message": MSG.CART_ITEM_UPDATED, "quantity": new_qty}), 200
        raise


@cart_bp.route("/<item_id>", methods=["PATCH"])
@require_auth
def update_cart_item(item_id):
    """
    Update quantity or notes for a cart item. Setting quantity to 0 removes it.
    ---
    tags: [Cart]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
      - in: body
        name: body
        schema:
          properties:
            quantity: {type: integer}
            notes: {type: string}
    responses:
      200:
        description: Cart item updated or removed
      404:
        description: Cart item not found
    """
    db = get_user_client()
    existing = (
        db.table("cart_items")
        .select("id,quantity,options")
        .eq("id", item_id)
        .eq("user_id", g.user_id)
        .single()
        .execute()
    )
    if not existing:
        return jsonify({"error": MSG.CART_ITEM_NOT_FOUND}), 404

    data = request.get_json(force=True) or {}
    qty = None
    if "quantity" in data:
        try:
            qty = int(data["quantity"])
        except (ValueError, TypeError, OverflowError):
            return jsonify({"error": MSG.CART_QUANTITY_INVALID}), 400
        if qty <= 0:
            db.table("cart_items").eq("id", item_id).delete()
            return jsonify({"message": MSG.CART_ITEM_REMOVED}), 200

    update = {}
    if qty is not None:
        update["quantity"] = max(1, min(50, qty))
    # Notes are stored inside options jsonb (no `notes` column on cart_items)
    if "notes" in data:
        current = existing.get("options") or {}
        if isinstance(current, str):
            import json as _json
            try:
                current = _json.loads(current)
            except Exception:
                current = {}
        current["notes"] = data["notes"]
        update["options"] = current
    update["updated_at"] = datetime.now(timezone.utc).isoformat()

    result = db.table("cart_items").eq("id", item_id).update(update)
    return jsonify({
        "message": MSG.CART_ITEM_UPDATED,
        "item": result[0] if isinstance(result, list) else result,
    }), 200


@cart_bp.route("/<item_id>", methods=["DELETE"])
@require_auth
def remove_cart_item(item_id):
    """
    Remove a single item from the cart.
    ---
    tags: [Cart]
    parameters:
      - in: path
        name: item_id
        type: string
        required: true
    responses:
      200:
        description: Item removed
      404:
        description: Cart item not found
    """
    db = get_user_client()
    existing = (
        db.table("cart_items")
        .select("id")
        .eq("id", item_id)
        .eq("user_id", g.user_id)
        .single()
        .execute()
    )
    if not existing:
        return jsonify({"error": MSG.CART_ITEM_NOT_FOUND}), 404

    db.table("cart_items").eq("id", item_id).delete()
    return jsonify({"message": MSG.CART_ITEM_REMOVED}), 200


@cart_bp.route("", methods=["DELETE"])
@require_auth
def clear_cart():
    """
    Remove all items from the authenticated user's cart.
    ---
    tags: [Cart]
    responses:
      200:
        description: Cart cleared
    """
    db = get_user_client()
    db.table("cart_items").eq("user_id", g.user_id).delete()
    return jsonify({"message": MSG.CART_CLEARED}), 200
