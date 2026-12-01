"""Verified roster and shareable weekly summaries, read in one database call."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from flask import current_app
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
