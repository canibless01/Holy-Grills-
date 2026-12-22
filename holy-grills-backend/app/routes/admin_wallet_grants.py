"""Individual wallet grants from the existing scoped admin user drawer."""
from flask import Blueprint, g, jsonify, request
from app.db import get_db, SupabaseError
from app.messages import MSG
from app.middleware.auth import require_role, resolve_scoped_campus_id
from app.utils.validators import validate_uuid
from app.services import wallet_credit_grants

admin_wallet_grants_bp = Blueprint('admin_wallet_grants', __name__)


@admin_wallet_grants_bp.route('/users/<user_id>/wallet-grants', methods=['POST'])
@require_role('admin')
def grant_wallet_credit(user_id):
    data = request.get_json(silent=True)
    if not validate_uuid(user_id) or not isinstance(data, dict) or not validate_uuid(data.get('request_id')):
        return jsonify({'error': MSG.WALLET_REWARD_INVALID}), 400
    if data.get('recipient_id', user_id) != user_id:
        return jsonify({'error': MSG.WALLET_REWARD_INVALID}), 400
    try:
        value = wallet_credit_grants.amount(data.get('amount'))
        reason = data.get('reason')
        if not isinstance(reason, str) or not reason.strip() or len(reason.strip()) > 500:
            raise ValueError('reason')
        db = get_db()
        recipient = db.table('profiles').select('id,campus_id,is_active').eq('id', user_id).single().execute()
        if not recipient or not recipient.get('is_active'):
            return jsonify({'error': MSG.RESOURCE_NOT_FOUND}), 404
        scope = resolve_scoped_campus_id()
        if scope and recipient.get('campus_id') != scope:
            return jsonify({'error': MSG.RESOURCE_ACCESS_DENIED}), 403
        result = db.rpc('hg_issue_wallet_credit', {
            'p_actor': g.user_id, 'p_user': user_id, 'p_amount': value,
            'p_reason': reason.strip(), 'p_request': data['request_id'],
            'p_source': 'manual', 'p_source_ref': None,
        })
    except (TypeError, ValueError):
        return jsonify({'error': MSG.WALLET_REWARD_INVALID}), 400
    except SupabaseError as error:
        message, status = wallet_credit_grants.database_error(error)
        return jsonify({'error': message}), status
    return jsonify({'grant': result}), 200 if result.get('replayed') else 201
