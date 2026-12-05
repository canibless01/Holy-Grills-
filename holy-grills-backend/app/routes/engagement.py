"""Opt-in page measurement; aggregate reports remain staff/campus scoped."""
from flask import Blueprint,request,jsonify,g
from app.db import get_db
from app.messages import MSG
from app.middleware.auth import optional_auth,require_role
from app.middleware.rate_limit import rate_limit
from app.services import engagement_reporting
engagement_bp=Blueprint('engagement',__name__)

@engagement_bp.route('/page-view',methods=['POST'])
@optional_auth
@rate_limit(120,60)
def page_view():
    result=engagement_reporting.record_page(get_db(),request.get_json(silent=True),getattr(g,'user_id',None))
    if not isinstance(result,dict):
        return jsonify({'error':MSG.SERVICE_UNAVAILABLE}),503
    if result.get('error'):
        forbidden=isinstance(result,dict) and result.get('error')=='forbidden'
        return jsonify({'error':MSG.RESOURCE_ACCESS_DENIED if forbidden else MSG.ENGAGEMENT_EVENT_INVALID}),403 if forbidden else 400
    return jsonify(result),200

@engagement_bp.route('/report',methods=['GET'])
@require_role('admin')
def engagement_report():
    from app.routes.analytics import _date_range,_scoped_campus
    try:
        _,_,start,end=_date_range(30);scope=_scoped_campus()
    except ValueError:return jsonify({'error':MSG.ANALYTICS_INVALID_DATE}),400
    result=engagement_reporting.report(get_db(),g.user_id,scope,start,end)
    if not isinstance(result,dict):
        return jsonify({'error':MSG.SERVICE_UNAVAILABLE}),503
    if result.get('error'):
        denied=isinstance(result,dict) and result.get('error')=='forbidden'
        return jsonify({'error':MSG.RESOURCE_ACCESS_DENIED if denied else MSG.ANALYTICS_INVALID_DATE}),403 if denied else 400
    return jsonify(result),200


@engagement_bp.route('/community', methods=['GET'])
@require_role('admin')
def community_activity():
    from datetime import datetime
    from app.middleware.auth import resolve_scoped_campus_id
    from app.db import SupabaseError
    try:
        month = request.args.get('month')
        if month:
            parsed = datetime.strptime(month, '%Y-%m')
            if parsed.strftime('%Y-%m') != month:
                raise ValueError('month')
            month = parsed.date().isoformat()
        birth_offset = int(request.args.get('birth_offset', '0'))
        streak_offset = int(request.args.get('streak_offset', '0'))
        if min(birth_offset, streak_offset) < 0:
            raise ValueError('offset')
        result = get_db().rpc('hg_community_activity', {'p_actor': g.user_id, 'p_scope': resolve_scoped_campus_id(),
            'p_month': month, 'p_birth_offset': birth_offset, 'p_streak_offset': streak_offset, 'p_limit': 50})
    except (TypeError, ValueError):
        return jsonify({'error': MSG.INVALID_DATE_FORMAT}), 400
    except SupabaseError:
        return jsonify({'error': MSG.SERVICE_UNAVAILABLE}), 503
    if not isinstance(result, dict):
        return jsonify({'error': MSG.SERVICE_UNAVAILABLE}), 503
    if result.get('error'):
        forbidden = result['error'] == 'forbidden'
        return jsonify({'error': MSG.RESOURCE_ACCESS_DENIED if forbidden else MSG.INVALID_INPUT}), 403 if forbidden else 400
    return jsonify(result), 200


@engagement_bp.route('/birthday-outreach', methods=['GET', 'PUT'])
@require_role('admin', 'community_manager')
def birthday_outreach():
    from datetime import datetime
    from app.middleware.auth import resolve_scoped_campus_id
    from app.db import SupabaseError
    from app.services.community_outreach import defaults, validate
    try:
        month = request.args.get('month')
        day = request.args.get('day')
        if day:
            day = datetime.strptime(day, '%Y-%m-%d').date().isoformat()
        if month:
            parsed = datetime.strptime(month, '%Y-%m')
            if parsed.strftime('%Y-%m') != month: raise ValueError('month')
            month = parsed.date().isoformat()
        offset = int(request.args.get('offset', '0'))
        if offset < 0 or offset > 2147483647: raise ValueError('offset')
        body = request.get_json(silent=True) if request.method == 'PUT' else None
        if request.method == 'PUT' and not isinstance(body, dict): raise ValueError('body')
        values = validate(body.get('settings')) if body is not None else None
        expected = body.get('expected_updated_at') if body else None
        if expected:
            from app.utils.admin_helpers import as_instant
            expected = as_instant(expected)
        result = get_db().rpc('hg_birthday_outreach', {'p_actor': g.user_id, 'p_scope': resolve_scoped_campus_id(),
            'p_month': month, 'p_day': day, 'p_offset': offset, 'p_values': values, 'p_expected': expected})
    except (TypeError, ValueError):
        return jsonify({'error': MSG.COMMUNITY_OUTREACH_INVALID}), 400
    except SupabaseError:
        return jsonify({'error': MSG.SERVICE_UNAVAILABLE}), 503
    if not isinstance(result, dict): return jsonify({'error': MSG.SERVICE_UNAVAILABLE}), 503
    error = result.get('error')
    if error:
        message, status = {'forbidden': (MSG.RESOURCE_ACCESS_DENIED,403), 'campus_required': (MSG.COMMUNITY_OUTREACH_CAMPUS,400),
                           'changed': (MSG.COMMUNITY_OUTREACH_CHANGED,409)}.get(error, (MSG.COMMUNITY_OUTREACH_INVALID,400))
        return jsonify({'error': message}), status
    result['settings'] = {**defaults(), **(result.get('settings') or {})}
    return jsonify(result), 200
