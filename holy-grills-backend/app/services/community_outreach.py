"""Campus-scoped birthday outreach; scheduled scans only create durable staff notices."""
from datetime import datetime
from string import Formatter
from app.messages import MSG


def defaults():
    return {'advance_template': MSG.COMMUNITY_ADVANCE_TEMPLATE, 'birthday_template': MSG.COMMUNITY_BIRTHDAY_TEMPLATE,
            'birthday_reminders_enabled': True, 'birthday_reminder_time': '09:00',
            'promo_reminders_enabled': True, 'promo_reminder_time': '09:00', 'promo_reminder_days': [0, 2, 4]}


def validate(values):
    baseline = defaults()
    if not isinstance(values, dict) or set(values) != set(baseline):
        raise ValueError('settings')
    for key in ('advance_template', 'birthday_template'):
        text = values[key]
        if not isinstance(text, str) or not text.strip() or len(text) > 2000:
            raise ValueError('template')
        for _, field, spec, conversion in Formatter().parse(text):
            if field is not None and (field not in ('name', 'nickname', 'birthday', 'campus') or spec or conversion):
                raise ValueError('template token')
    for key in ('birthday_reminders_enabled', 'promo_reminders_enabled'):
        if not isinstance(values[key], bool): raise ValueError('toggle')
    for key in ('birthday_reminder_time', 'promo_reminder_time'):
        if not isinstance(values[key], str) or datetime.strptime(values[key], '%H:%M').strftime('%H:%M') != values[key]:
            raise ValueError('time')
    days = values['promo_reminder_days']
    if not isinstance(days, list) or not days or len(days) != len(set(days)) or any(type(day) is not int or day not in range(7) for day in days):
        raise ValueError('days')
    return values


def capture_reminders(db):
    rows = db.rpc('hg_community_outreach_due', {'p_defaults': defaults()})
    if not isinstance(rows, list): raise RuntimeError('Outreach scan unavailable')
    created = 0
    for row in rows:
        birthday = row['kind'] == 'birthday_tomorrow'
        title = MSG.COMMUNITY_BIRTHDAY_REMINDER_TITLE if birthday else MSG.COMMUNITY_PROMO_REMINDER_TITLE
        body = MSG.COMMUNITY_BIRTHDAY_REMINDER_BODY.format(names=row['names']) if birthday else MSG.COMMUNITY_PROMO_REMINDER_BODY
        result = db.rpc('hg_capture_community_staff_notice', {'p_staff': row['staff_id'], 'p_campus': row['campus_id'],
            'p_kind': row['kind'], 'p_title': title, 'p_body': body})
        if not isinstance(result, dict): raise RuntimeError('Outreach capture unavailable')
        created += int(result.get('created') or 0)
    return {'created': created}
