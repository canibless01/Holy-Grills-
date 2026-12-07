from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from uuid import UUID
from flask import Blueprint, current_app, jsonify, request, g
from app.db import get_db
from app.middleware.auth import require_auth, resolve_scoped_campus_id
from app.messages import MSG
from app.services.team_workspace import ERRORS, decorate

team_workspace_bp = Blueprint('team_workspace', __name__)
# How far back a missed day can still be recorded. Its own action because it is
# read on the daily check-in screen, not on the week-settings form.
CATCH_UP = 'catch_up'
ACTIONS = frozenset({'member','responsibility','settings','week','save','submit','review','targets','log','rule','nudge','nudge_day','checkin','escalation', CATCH_UP})


def today_wat():
    """The date in Lagos, not the server's own day.

    A check-in for "today" arrives as the member's local date. Between 00:00 and
    01:00 WAT that is still yesterday in UTC, so comparing against date.today()
    would reject the tap they just made.
    """
    return datetime.now(ZoneInfo('Africa/Lagos')).date()


def response(result):
    if not isinstance(result, dict):
        return jsonify({'error': MSG.SERVICE_UNAVAILABLE}), 503
    if result.get('error'):
        status, key = ERRORS.get(result['error'], (400, 'TEAM_INVALID'))
        return jsonify({'error': getattr(MSG, key), 'code': result['error']}), status
    return jsonify(decorate(result)), 200


def _snapshot(scope, extra=None, repaired=False):
    """Read the workspace, self-healing a campus that has no settings row yet.

    A campus created before the seed migration (or between the campus insert and
    its seed) has no team_settings row, and the read RPC answers
    `campus_required` for everyone on it. Rather than making people wait for a
    nightly job, seed once here and retry. The seed is a no-op on any campus that
    already has settings, so this cannot undo an administrator's edits, and the
    retry is bounded to one attempt.
    """
    data = {'week': request.args.get('week'), **(extra or {})}
    params = {'p_actor': g.user_id, 'p_scope': scope, 'p_action': 'snapshot', 'p_data': data}
    result = get_db().rpc('hg_team_workspace', params)
    if (not repaired and isinstance(result, dict) and result.get('error') in ('campus_required',)
            and scope is not None):
        try:
            get_db().rpc('hg_team_seed_campus', {'p_campus': scope})
        except Exception as exc:                               # noqa: BLE001
            current_app.logger.warning('team snapshot: seed deferred for %s: %s', scope, exc)
            return result
        result = get_db().rpc('hg_team_workspace', params)
    return result


def _nudge_copy(db, actor_id, member_id, day=None):
    """Build the nudge text from the registry, with the member's real details.

    The SQL function only decides *whether* a nudge may be sent (same campus, a
    reviewer, an open week, at most once a day). The words come from
    app/messages.py, so the copy has one home and can be reworded without a
    migration. Returns (None, None) when the member cannot be resolved.
    """
    membership = (db.table('team_memberships').select('campus_id,responsibility_id,profile_id')
                    .eq('id', member_id).single().execute())
    if not membership:
        return None, None
    member = db.table('profiles').select('nickname,full_name').eq('id', membership['profile_id']).single().execute() or {}
    actor = db.table('profiles').select('nickname,full_name').eq('id', actor_id).single().execute() or {}
    role = db.table('team_responsibilities').select('name').eq('id', membership['responsibility_id']).single().execute() or {}
    start = today_wat() - timedelta(days=today_wat().weekday())
    week = (db.table('team_weeks').select('due_at,reopened_until')
              .eq('campus_id', membership['campus_id']).eq('week_start', start.isoformat())
              .single().execute()) or {}
    closes = week.get('reopened_until') or week.get('due_at')
    deadline = 'this week'
    if closes:
        deadline = datetime.fromisoformat(closes.replace('Z', '+00:00')).astimezone(
            ZoneInfo('Africa/Lagos')).strftime('%a %d %b, %H:%M WAT')
    first = lambda row, fallback: (row.get('nickname') or (row.get('full_name') or fallback).split(' ')[0])
    values = {'nickname': first(member, 'friend'), 'responsibility': role.get('name') or 'team',
              'actor': first(actor, 'Your lead'), 'deadline': deadline}
    if day:
        # A day nudge names the day, because "Tuesday is still empty" is the whole
        # point: it tells the person exactly what the reviewer cannot see.
        values['day'] = datetime.fromisoformat(day).strftime('%A %d %b')
        return MSG.TEAM_DAY_NUDGE_TITLE.format(**values), MSG.TEAM_DAY_NUDGE_BODY.format(**values)
    return MSG.TEAM_NUDGE_TITLE.format(**values), MSG.TEAM_NUDGE_BODY.format(**values)


@team_workspace_bp.route('', methods=['GET'])
@require_auth
def snapshot():
    return response(_snapshot(resolve_scoped_campus_id()))


@team_workspace_bp.route('/scoreboard', methods=['GET'])
@require_auth
def scoreboard():
    """Who has finished this week, who has not, and who has delivered on time."""
    week = request.args.get('week')
    try:
        week = date.fromisoformat(week) if week else None
    except ValueError:
        return jsonify({'error': MSG.TEAM_INVALID}), 400
    result = get_db().rpc('hg_team_scoreboard', {'p_actor': g.user_id, 'p_scope': resolve_scoped_campus_id(),
                                                 'p_week': week.isoformat() if week else None})
    return response(result)


@team_workspace_bp.route('/alarm', methods=['GET'])
@require_auth
def read_alarm():
    """The member's own daily alarm: one a day, at a time they choose.

    Separate from the three team notifications. Those ask whether the work got
    done; this one is the member's own nudge before they start or before they
    sleep. It is their row, so no review is involved.
    """
    return response(get_db().rpc('hg_team_alarm', {'p_actor': g.user_id, 'p_data': None}))


@team_workspace_bp.route('/alarm', methods=['POST'])
@require_auth
def save_alarm():
    """Save the alarm time and days. Only this member can set their own."""
    payload = request.get_json(silent=True) or {}
    minute = payload.get('minute_of_day')
    days = payload.get('days', [1, 2, 3, 4, 5, 6])
    if isinstance(minute, bool) or not isinstance(minute, int) or not 0 <= minute <= 1439:
        return jsonify({'error': MSG.TEAM_INVALID, 'code': 'invalid'}), 400
    if not isinstance(days, list) or len(days) > 7 or any(
            isinstance(d, bool) or not isinstance(d, int) or not 1 <= d <= 7 for d in days):
        return jsonify({'error': MSG.TEAM_INVALID, 'code': 'invalid'}), 400
    data = {k: payload[k] for k in ('minute_of_day', 'days', 'enabled', 'label', 'version') if k in payload}
    return response(get_db().rpc('hg_team_alarm', {'p_actor': g.user_id, 'p_data': data}))


@team_workspace_bp.route('/access', methods=['GET'])
@require_auth
def access():
    return response(get_db().rpc('hg_team_workspace', {'p_actor':g.user_id,'p_scope':resolve_scoped_campus_id(),'p_action':'access'}))


@team_workspace_bp.route('/<action>', methods=['POST'])
@require_auth
def mutate(action):
    body = request.get_json(silent=True)
    if action not in ACTIONS or not isinstance(body, dict):
        return jsonify({'error':MSG.TEAM_INVALID}), 400
    try:
        request_id = str(UUID(str(body.get('request_id'))))
    except (ValueError,TypeError):
        return jsonify({'error':MSG.TEAM_REQUEST_REQUIRED}), 400
    values = {k:v for k,v in body.items() if k != 'request_id'}
    if action == 'escalation':
        # The pre-deadline "your week is still empty" reminder schedule.
        try:
            minute = int(values.get('escalation_minute'))
            version = int(values.get('version'))
        except (TypeError, ValueError):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        # Range is checked here as well as in SQL so a bad client gets a plain
        # 400 instead of a database error, and no round trip is spent on it.
        if not 0 <= minute <= 1439:
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        return response(get_db().rpc('hg_team_escalation', {
            'p_actor': g.user_id, 'p_minute': minute,
            'p_enabled': bool(values.get('escalation_enabled')), 'p_version': version}))
    if action in ('nudge', 'nudge_day'):
        member_id = values.get('member_id')
        try:
            member_id = str(UUID(str(member_id)))
        except (ValueError, TypeError):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        day = values.get('day')
        title, text = _nudge_copy(get_db(), g.user_id, member_id, day)
        if not title:
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        if action == 'nudge_day':
            try:
                # A day nudge is about one day of the current week; parse it here
                # so a malformed date is a plain 400 and never reaches the database.
                day = date.fromisoformat(str(day)).isoformat()
                if day > today_wat().isoformat():
                    raise ValueError
            except ValueError:
                return jsonify({'error': MSG.TEAM_INVALID}), 400
            return response(get_db().rpc('hg_team_nudge_day', {'p_actor': g.user_id, 'p_member': member_id,
                'p_day': day, 'p_request': request_id, 'p_title': title, 'p_body': text}))
        return response(get_db().rpc('hg_team_nudge', {'p_actor': g.user_id, 'p_member': member_id,
            'p_request': request_id, 'p_title': title, 'p_body': text}))
    if action == CATCH_UP:
        raw = values.get('catch_up_days')
        try:
            # int(2.5) is 2 in Python: a fractional window would silently become a
            # valid one, so the value has to be a whole number before it is cast.
            if isinstance(raw, bool) or (isinstance(raw, float) and not raw.is_integer()):
                raise ValueError
            days = int(raw)
            version = int(values.get('version'))
        except (TypeError, ValueError):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        # Range is checked here as well as in SQL: a leader typing 30 gets a plain
        # 400 explaining the limit rather than a database error after a round trip.
        if not 0 <= days <= 6:
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        return response(get_db().rpc('hg_team_set_catch_up', {
            'p_actor': g.user_id, 'p_scope': resolve_scoped_campus_id(),
            'p_days': days, 'p_version': version}))
    if action == 'checkin':
        # One tap, one day: tick or untick a daily habit target.
        try:
            target = str(UUID(str(values.get('target_id'))))
            version = int(values.get('version'))
            day = date.fromisoformat(str(values.get('day')))
        except (TypeError, ValueError):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        # `1 in (True, False)` is true in Python, so this must test the type:
        # a day is ticked by a real boolean and nothing else.
        if not isinstance(values.get('done'), bool):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        # An optional reason, used when a day is recorded after the fact. Kept
        # short on purpose: it is a sentence for the review, not a report.
        note = values.get('note')
        if note is not None and not isinstance(note, str):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        note = (note or '').strip()[:1000]
        # The etiquette answers, when the member gave them. Absent is fine and
        # means "not asked yet", so a plain tap never has to fill anything in.
        evidence = values.get('evidence')
        if evidence is not None and not isinstance(evidence, str):
            return jsonify({'error': MSG.TEAM_INVALID}), 400
        told = {}
        for key, param in (('told_teammate', 'p_told_teammate'), ('told_lead', 'p_told_lead')):
            value = values.get(key)
            if value is not None and not isinstance(value, bool):
                return jsonify({'error': MSG.TEAM_INVALID}), 400
            told[param] = value
        return response(get_db().rpc('hg_team_checkin', {'p_actor': g.user_id, 'p_target': target,
            'p_day': day.isoformat(), 'p_done': values['done'], 'p_version': version,
            'p_request': request_id, 'p_note': note, 'p_evidence': (evidence or '').strip()[:2000], **told}))
    return response(get_db().rpc('hg_team_workspace', {'p_actor':g.user_id,'p_scope':resolve_scoped_campus_id(),
        'p_action':action,'p_data':values,'p_request':request_id}))
