"""Optional per-campus menu weekdays; evaluated against the fulfilment date."""
from datetime import date, datetime, timedelta, timezone
from app.messages import MSG
from app.utils.tz import today_wat


def validate_weekdays(value):
    if value is None:
        return None
    if (not isinstance(value, list) or not 1 <= len(value) <= 7
            or any(isinstance(day, bool) or not isinstance(day, int) or not 1 <= day <= 7 for day in value)
            or len(set(value)) != len(value)):
        raise ValueError(MSG.MENU_WEEKDAYS_INVALID)
    return sorted(value)


def available_on_day(availability, day=None):
    days = (availability or {}).get('available_weekdays')
    return days is None or (day or today_wat()).isoweekday() in days


def fulfilment_day(payload, resolved_scheduled_for=None):
    value = resolved_scheduled_for
    if value is None and payload.get('is_scheduled'):
        value = payload.get('scheduled_date') or payload.get('scheduled_for')
    if not value:
        return today_wat()
    try:
        if isinstance(value, str) and len(value) == 10:
            return date.fromisoformat(value)
        instant = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
        if instant.tzinfo is None:
            instant = instant.replace(tzinfo=timezone(timedelta(hours=1)))
        return instant.astimezone(timezone(timedelta(hours=1))).date()
    except (ValueError, TypeError):
        raise ValueError(MSG.ORDER_SCHEDULE_DATE_RANGE) from None
