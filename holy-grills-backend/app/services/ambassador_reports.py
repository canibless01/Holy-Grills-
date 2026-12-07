"""Verified roster and shareable weekly summaries, read in one database call."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from flask import current_app, has_request_context
from app.messages import MSG
from app.services.ambassador_service import AmbassadorError, parse_month

WAT=ZoneInfo('Africa/Lagos')
def week_start(value=None):
    try:
        day=date.fromisoformat(value) if value else datetime.now(WAT).date()
    except (ValueError,TypeError):
        raise AmbassadorError(MSG.AMBASSADOR_REPORT_RANGE)
    return day-timedelta(days=day.weekday())

def insights(db,actor_id,scope,month=None,week=None,only=None):
    result=db.rpc('hg_ambassador_insights',{'p_actor':actor_id,'p_scope':scope,'p_month':parse_month(month),'p_week':week_start(week).isoformat(),'p_only':only})
    if isinstance(result,dict) and result.get('error'):
        raise AmbassadorError(MSG.RESOURCE_ACCESS_DENIED if result['error']=='forbidden' else MSG.AMBASSADOR_REPORT_RANGE,status=403 if result['error']=='forbidden' else 400)
    if not isinstance(result,dict) or not isinstance(result.get('ambassadors'),list):
        raise AmbassadorError(MSG.SERVICE_UNAVAILABLE,status=503)
    origin=current_app.config.get('FRONTEND_URL','').rstrip('/')
    for row in result['ambassadors']:
        code=(row.get('profile') or {}).get('referral_code')
        from urllib.parse import urlencode
        row['tracking_link']=origin+'/register?'+urlencode({'ref':code}) if code else None
    return result

def weekly(db,actor_id,scope,week=None):
    start=week_start(week)
    month=start.strftime('%Y-%m')
    data=insights(db,actor_id,scope,month,start.isoformat())
    rows=[];monthly=[]
    for item in data['ambassadors']:
        profile=item['profile'];metrics=item['week']
        name=profile.get('nickname') or profile.get('full_name') or MSG.AMBASSADOR_REPORT_PERSON
        rows.append({'ambassador_id':item['ambassador']['profile_id'],'name':name,**metrics})
        # The month block the insights call has always returned and this report
        # has always thrown away. It is NOT a sum of weeks: the monthly
        # participation figure divides by the whole month's assignments, so a
        # silent week still counts against it. That is the point.
        m=item.get('month') or {}
        monthly.append({'ambassador_id':item['ambassador']['profile_id'],'name':name,
                        'signups':m.get('signups',0),'orders':m.get('orders',0),
                        'assigned_count':m.get('assigned_count',0),
                        'shared_count':m.get('shared_count',0),
                        'completion_rate':m.get('completion_rate',0),
                        'score':m.get('score'),'level':m.get('level') or 'none',
                        'level_label':m.get('level_label') or MSG.AMBASSADOR_LEVEL_NONE})
    totals={k:sum(row.get(k,0) for row in rows) for k in ('signups','orders','retained_order_value','assigned_count','shared_count')}
    month_totals={k:sum(row.get(k,0) for row in monthly) for k in ('signups','orders','assigned_count','shared_count')}
    lines=[MSG.AMBASSADOR_WEEKLY_TITLE.format(start=data['week_start'],end=data['week_end']),
           MSG.AMBASSADOR_WEEKLY_TOTAL.format(**totals)]
    lines += [MSG.AMBASSADOR_WEEKLY_ROW.format(**row) for row in rows]
    # Month to date, appended rather than replacing the week: the week is what
    # just happened, the month is where they stand.
    if monthly:
        lines += ['',MSG.AMBASSADOR_WEEKLY_MONTH_TITLE.format(month=month)]
        lines += [MSG.AMBASSADOR_WEEKLY_MONTH_ROW.format(
            **{**row, 'level': row['level_label'],
               'score_text': (MSG.AMBASSADOR_WEEKLY_MONTH_SCORE.format(score=row['score'])
                              if row['score'] is not None else MSG.AMBASSADOR_WEEKLY_MONTH_UNGRADED)})
            for row in monthly]
        lines += [MSG.AMBASSADOR_WEEKLY_MONTH_NOTE]
    else:
        lines += ['',MSG.AMBASSADOR_WEEKLY_MONTH_NONE.format(month=month)]
    return {'week_start':data['week_start'],'week_end':data['week_end'],'month':month,'as_of':data.get('as_of'),
            'order_basis':data['order_basis'],'share_basis':data['share_basis'],
            'ambassadors':rows,'totals':totals,
            'month_rows':monthly,'month_totals':month_totals,
            'share_text':'\n\n'.join(lines)}


# ---------------------------------------------------------------------------
# The monthly report an admin sends an ambassador on WhatsApp.
#
# It is built from the MONTHLY dataset - the review row and the reward summary
# for that month - and never from summed weekly reports. A month is not four
# weeks added together: participation divides by the whole month's assignments,
# so a week nobody touched still counts. Adding the weeks up would quietly
# reward the wrong people.
#
# The template is fixed. What varies is which lines appear:
#   - a category that was not earned is left out, not shown as zero
#   - a month with no score at all omits the whole reward block
#   - the admin may edit the text before it is sent, and the edit is what is
#     sent; the original is kept alongside it so the difference is reviewable
# ---------------------------------------------------------------------------

def monthly_report(db, ambassador_id: str, month: str, actor_id: str | None = None) -> dict:
    """One ambassador, one month, one message ready to send."""

    month = parse_month(month)
    # One scoped read replaces the per-metric HTTP waterfall. A report must
    # never call build_review/evaluate_milestones: those can issue rewards.
    scope = None
    if has_request_context():
        from app.middleware.auth import resolve_scoped_campus_id
        scope = resolve_scoped_campus_id()
    payload = db.rpc('hg_ambassador_monthly_report_data', {
        'p_actor': actor_id, 'p_scope': scope,
        'p_ambassador': ambassador_id, 'p_month': month,
    })
    if not isinstance(payload, dict):
        raise AmbassadorError(MSG.SERVICE_UNAVAILABLE, status=503)
    error = payload.get('error')
    if error:
        status = {'forbidden': 403, 'not_found': 404, 'range': 400}.get(error, 503)
        message = MSG.RESOURCE_ACCESS_DENIED if status == 403 else MSG.AMBASSADOR_NOT_FOUND if status == 404 else MSG.AMBASSADOR_REPORT_RANGE if status == 400 else MSG.SERVICE_UNAVAILABLE
        raise AmbassadorError(message, status=status)
    metrics = payload.get('metrics') or {}
    review = payload.get('review') or {}
    summary = payload.get('summary') or {}
    exceptional = payload.get('exceptional') or {}
    profile = payload.get('profile') or {}
    name = profile.get('nickname') or profile.get('full_name') or MSG.AMBASSADOR_REPORT_PERSON
    phone = (payload.get('ambassador') or {}).get('whatsapp_phone') or profile.get('phone')

    # The authoritative figures for the month. The review row carries what was
    # measured; the reward summary carries what the grade is worth.
    perf = review.get('performance') or {}
    score = perf.get('score', review.get('score'))
    level = review.get('level') or 'none'
    level_label = (summary.get('level_label')
                   or (MSG.AMBASSADOR_LEVEL_NONE if level == 'none' else level))

    signups = metrics.get('signups') or 0
    orders = metrics.get('orders') or 0
    shared = metrics.get('shared_count') or 0
    assigned = metrics.get('assigned_count') or 0
    rate = metrics.get('completion_rate') or 0

    package = summary.get('performance') or {}
    hp = int(package.get('hp') or 0)
    sides = int(package.get('free_sides') or 0)
    meal = package.get('meal_discount') or 0
    wallet_credit = package.get('wallet_credit') or 0

    video = exceptional.get('video') or {}
    video_hp = int(video.get('hp') or 0)
    videos = int(video.get('videos') or 0)

    recognitions = exceptional.get('recognitions') or []
    if isinstance(recognitions, dict):
        recognitions = recognitions.get('awards') or []

    month_name = _month_name(month)
    lines: list[str] = [MSG.AMBASSADOR_MONTHLY_GREETING, '']
    lines.append('*' + MSG.AMBASSADOR_MONTHLY_CONTRIBUTION.format(month_name=month_name) + '*')

    # ── Contribution ──────────────────────────────────────────────────────
    # Every figure that exists is shown; a figure that does not exist is left
    # out entirely rather than printed as a zero somebody has to interpret.
    lines.append('• ' + MSG.AMBASSADOR_MONTHLY_SIGNUPS.format(signups=signups))
    lines.append('• ' + MSG.AMBASSADOR_MONTHLY_ORDERS.format(orders=orders))
    if assigned:
        lines.append('• ' + MSG.AMBASSADOR_MONTHLY_SHARES.format(
            shared_count=shared, assigned_count=assigned,
            completion_rate=_pct(rate)))
    if videos:
        lines.append('• ' + MSG.AMBASSADOR_MONTHLY_VIDEOS.format(videos=videos))

    # ── Performance ───────────────────────────────────────────────────────
    lines.append('')
    lines.append('*' + MSG.AMBASSADOR_MONTHLY_PERFORMANCE + '*')
    if score is not None:
        lines.append(MSG.AMBASSADOR_MONTHLY_SCORE.format(score=_num(score)))
        lines.append(MSG.AMBASSADOR_MONTHLY_LEVEL.format(level=level_label))

    # ── Rewards ───────────────────────────────────────────────────────────
    # A month that earned nothing gets no reward block at all. Listing
    # "0 HP, 0 sides, ₦0" would read as a list of things taken away.
    earned = []
    if hp > 0:
        earned.append(MSG.AMBASSADOR_MONTHLY_HP.format(hp=_num(hp)))
    if sides > 0:
        earned.append(MSG.AMBASSADOR_MONTHLY_SIDES.format(
            sides=sides, plural='' if sides == 1 else 's'))
    if meal > 0:
        earned.append(MSG.AMBASSADOR_MONTHLY_MEAL.format(meal=_money(meal)))
    if wallet_credit > 0:
        earned.append(MSG.AMBASSADOR_MONTHLY_WALLET.format(amount=f'{float(wallet_credit):,.2f}'))
    if video_hp > 0:
        earned.append(MSG.AMBASSADOR_MONTHLY_VIDEO_AWARD.format(
            videos=videos, plural='' if videos == 1 else 's', hp=_num(video_hp)))

    if earned or recognitions:
        lines.append('')
        lines.append('*' + MSG.AMBASSADOR_MONTHLY_REWARDS + '*')
        for item in earned:
            lines.append('• ' + item)
        for rec in recognitions:
            lines.append('• ' + MSG.AMBASSADOR_MONTHLY_RECOGNITION.format(
                label=rec.get('label') or rec.get('recognition') or ''))
        lines.append('')
        lines.append(MSG.AMBASSADOR_MONTHLY_CREDITED)
    else:
        lines.append('')
        lines.append(MSG.AMBASSADOR_MONTHLY_NO_PACKAGE)

    lines.append('')
    lines.append(MSG.AMBASSADOR_MONTHLY_THANKS)
    lines.append(MSG.AMBASSADOR_MONTHLY_SIGNATURE)

    text = '\n'.join(lines)

    report_id = None
    if actor_id:
        try:
            saved = db.table('hg_ambassador_monthly_reports').insert({
                'ambassador_id': ambassador_id, 'month': month,
                'generated_text': text, 'generated_by': actor_id,
                'score': None if score is None else float(score),
                'level': level,
            }).execute()
            saved = saved[0] if isinstance(saved, list) and saved else saved
            report_id = (saved or {}).get('id')
        except Exception:  # a report is not worth failing a screen over
            pass

    return {
        'ambassador_id': ambassador_id,
        'report_id': report_id,
        'name': name,
        'phone': phone,
        'month': month,
        'month_name': month_name,
        'score': None if score is None else float(score),
        'level': level,
        'level_label': level_label,
        'message': text,
        # Named so a caller can tell "nothing earned" from "nothing recorded":
        # the first gets an honest empty report, the second gets a "no record".
        'has_record': score is not None or bool(review.get('id')),
        'earned': {
            'hp': hp, 'free_sides': sides, 'meal_discount': float(meal or 0),
            'video_hp': video_hp, 'videos': videos, 'wallet_credit': float(wallet_credit or 0),
            'recognitions': [r.get('label') or r.get('recognition') for r in recognitions],
        },
        'counted': {'signups': signups, 'orders': orders, 'shared_count': shared,
                    'assigned_count': assigned, 'completion_rate': rate},
    }


def _pct(value) -> str:
    """33.3, not 33.333333. Percentages are shown to one decimal."""
    try:
        return f'{round(float(value), 1):g}'
    except (TypeError, ValueError):
        return '0'


def _num(value) -> str:
    """1,500 — thousands separated, because "15000 HP" is misread at a glance.

    Trailing zeroes are dropped, so a whole count stays whole: 1500 -> "1,500",
    not "1,500.00". A score with a genuine half point keeps it.
    """
    try:
        n = float(value)
    except (TypeError, ValueError):
        return '0'
    if n == int(n):
        return f'{int(n):,}'
    return f'{n:,.2f}'.rstrip('0').rstrip('.')


def _money(value) -> str:
    """2,000 - thousands separated, because this is the number people read twice."""
    try:
        return f'{float(value):,.0f}'
    except (TypeError, ValueError):
        return '0'


def _month_name(month: str) -> str:
    names = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
             'August', 'September', 'October', 'November', 'December']
    try:
        return names[int(month[5:7]) - 1]
    except (ValueError, IndexError):
        return month


def monthly_view(db, actor_id, scope, month):
    """Every ambassador's month in one read, for the Monthly reporting tab.

    The month block is the one the insights call already returns; it is read
    directly, not reconstructed by adding weeks together. The two give
    different answers and only this one is truthful.
    """
    month = parse_month(month)
    data = insights(db, actor_id, scope, month)
    rows = []
    for item in data['ambassadors']:
        profile = item['profile']
        m = item.get('month') or {}
        rows.append({
            'ambassador_id': item['ambassador']['profile_id'],
            'name': profile.get('nickname') or profile.get('full_name') or MSG.AMBASSADOR_REPORT_PERSON,
            'campus_id': (item['ambassador'] or {}).get('campus_id'),
            'signups': m.get('signups', 0),
            'orders': m.get('orders', 0),
            'assigned_count': m.get('assigned_count', 0),
            'shared_count': m.get('shared_count', 0),
            'completion_rate': m.get('completion_rate', 0),
            'score': m.get('score'),
            'level': m.get('level') or 'none',
            'level_label': m.get('level_label') or MSG.AMBASSADOR_LEVEL_NONE,
            'graded': m.get('score') is not None,
        })

    # Strongest first: the screen is read top-down and the month's best work
    # should not be buried under an alphabetical list.
    rows.sort(key=lambda r: (r['score'] if r['score'] is not None else -1), reverse=True)
    totals = {k: sum(r.get(k, 0) for r in rows)
              for k in ('signups', 'orders', 'assigned_count', 'shared_count')}
    graded = [r for r in rows if r['graded']]
    return {
        'month': month,
        'month_name': _month_name(month),
        'ambassadors': rows,
        'totals': totals,
        'graded_count': len(graded),
        'ungraded_count': len(rows) - len(graded),
        'average_score': (round(sum(float(r['score']) for r in graded) / len(graded), 1)
                          if graded else None),
        'basis': ('The month as a whole. Participation divides by every assignment '
                  'in the month, so a quiet week still counts against it.'),
    }
