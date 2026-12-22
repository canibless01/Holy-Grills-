"""Campus staff welcome queue; every actor/scope comes from verified middleware."""
from datetime import datetime
from uuid import UUID
import requests
from flask import Blueprint, request, jsonify, g
from app.db import get_db, SupabaseError
from app.messages import MSG
from app.middleware.auth import require_role, resolve_scoped_campus_id
from app.middleware.rate_limit import rate_limit
from app.services.customer_outreach import run, validate_template

customer_outreach_bp = Blueprint('customer_outreach', __name__)

def respond(action, data):
    try:
        result = run(get_db(), g.user_id, resolve_scoped_campus_id(), action, data)
    except SupabaseError as error:
        return jsonify({'error': MSG.CUSTOMER_OUTREACH_INVALID if error.status_code == 400 else MSG.SERVICE_UNAVAILABLE}), 400 if error.status_code == 400 else 503
    except (RuntimeError, requests.RequestException):
        return jsonify({'error': MSG.SERVICE_UNAVAILABLE}), 503
    error = result.get('error')
    if error:
        message, status = {'forbidden': (MSG.RESOURCE_ACCESS_DENIED, 403),
            'campus_required': (MSG.COMMUNITY_OUTREACH_CAMPUS, 400),
            'changed': (MSG.CUSTOMER_OUTREACH_CHANGED, 409),
            'already_shared': (MSG.CUSTOMER_OUTREACH_SHARED, 409),
            'phone': (MSG.CUSTOMER_OUTREACH_PHONE, 400)}.get(error, (MSG.CUSTOMER_OUTREACH_INVALID, 400))
        return jsonify({'error': message}), status
    return jsonify(result), 200

@customer_outreach_bp.route('', methods=['GET'])
@require_role('admin', 'community_manager')
def customers():
    view = request.args.get('view', 'pending'); query = request.args.get('q', '').strip()
    if view not in ('pending', 'shared') or len(query) > 100:
        return jsonify({'error': MSG.CUSTOMER_OUTREACH_INVALID}), 400
    data = {'view': view, 'q': query}
    try:
        after_at, after_id = request.args.get('after_at'), request.args.get('after_id')
        if after_at or after_id:
            instant = datetime.fromisoformat(after_at.replace('Z', '+00:00'))
            if not instant.tzinfo: raise ValueError('timezone')
            data['after'] = {'at': instant.isoformat(), 'id': str(UUID(after_id))}
    except (ValueError, TypeError, AttributeError):
        return jsonify({'error': MSG.CUSTOMER_OUTREACH_INVALID}), 400
    return respond('list', data)

@customer_outreach_bp.route('/template', methods=['PUT'])
@require_role('admin', 'community_manager')
def template():
    body = request.get_json(silent=True)
    try:
        if not isinstance(body, dict): raise ValueError('body')
        value = validate_template(body.get('template'))
        stamp = body.get('expected_updated_at')
        if stamp:
            from app.utils.admin_helpers import as_instant
            stamp = as_instant(stamp)
    except (TypeError, ValueError):
        return jsonify({'error': MSG.CUSTOMER_OUTREACH_INVALID}), 400
    return respond('settings', {'template': value, 'expected_updated_at': stamp})

@customer_outreach_bp.route('/<user_id>/<action>', methods=['POST'])
@require_role('admin', 'community_manager')
@rate_limit(60, 60)
def change(user_id, action):
    body = request.get_json(silent=True)
    try:
        if action not in ('share', 'restore') or not isinstance(body, dict): raise ValueError('action')
        data = {'user_id': str(UUID(user_id)), 'request_id': str(UUID(body.get('request_id')))}
        if action == 'restore': data['expected_version'] = str(UUID(body.get('expected_version')))
    except (ValueError, TypeError, AttributeError):
        return jsonify({'error': MSG.CUSTOMER_OUTREACH_INVALID}), 400
    return respond(action, data)
