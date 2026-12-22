"""Wallet rewards, package configuration and source-aware financial reporting."""
from decimal import Decimal, InvalidOperation
import math
from app.db import SupabaseError
from app.messages import MSG
from app.services.ambassador_service import AmbassadorError, LEVELS

PACKAGE_FIELDS = ('hp_amount', 'free_sides', 'meal_discount', 'wallet_credit', 'validity_days', 'is_active')


def package_values(data):
    if not isinstance(data, dict) or set(data) != set(PACKAGE_FIELDS):
        raise ValueError('package')
    result = {}
    for key in PACKAGE_FIELDS:
        value = data[key]
        if key == 'is_active':
            if not isinstance(value, bool):
                raise ValueError('package')
            result[key] = value
            continue
        if isinstance(value, bool):
            raise ValueError('package')
        try:
            number = Decimal(str(value))
        except (InvalidOperation, ValueError, TypeError):
            raise ValueError('package') from None
        integer = key in ('hp_amount', 'free_sides', 'validity_days')
        maximum = 20 if key == 'free_sides' else 365 if key == 'validity_days' else 1000000
        if not number.is_finite() or number < (1 if key == 'validity_days' else 0) or number > maximum:
            raise ValueError('package')
        if integer and number != number.to_integral_value() or not integer and number != number.quantize(Decimal('0.01')):
            raise ValueError('package')
        result[key] = int(number) if integer else float(number)
    return result


def packages(db, campus_id):
    query = db.table('ambassador_level_packages').select('*')
    query = query.or_(f'campus_id.eq.{campus_id},campus_id.is.null') if campus_id else query.is_('campus_id', 'null')
    rows = query.order('level').execute() or []
    return {'packages': rows, 'campus_id': campus_id, 'levels': list(LEVELS)}


def save_package(db, actor_id, campus_id, level, values, expected):
    if level not in LEVELS:
        raise ValueError('level')
    try:
        return db.rpc('hg_set_ambassador_level_package', {
            'p_actor': actor_id, 'p_campus': campus_id, 'p_level': level,
            'p_values': package_values(values), 'p_expected': expected,
        })
    except SupabaseError as error:
        reason = str(error)
        if 'ambassador_package_changed' in reason:
            raise AmbassadorError(MSG.AMBASSADOR_PACKAGE_CHANGED, status=409) from None
        if 'ambassador_forbidden' in reason:
            raise AmbassadorError(MSG.RESOURCE_ACCESS_DENIED, status=403) from None
        if 'ambassador_package_invalid' in reason:
            raise ValueError('package') from None
        raise


def report(db, campus_id=None, month=None):
    data = db.rpc('hg_wallet_reward_report', {'p_campus': campus_id, 'p_month': month})
    keys = ('issued_all_time', 'issued_period', 'in_circulation', 'net_spent', 'transferred')
    if not isinstance(data, dict) or any(isinstance(data.get(key), bool) or not isinstance(data.get(key), (int, float)) or not math.isfinite(data[key]) or data[key] < 0 for key in keys):
        from app.services.reward_ledger import LedgerError
        raise LedgerError(MSG.REWARD_REPORT_UNAVAILABLE, status=503)
    return data


def operations_lines(db, row):
    """Use exact daily/weekly report bounds; failures never pretend to be zero."""
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo
    from app.utils.logger import get_logger
    try:
        payload = row.get('payload') or {}
        start, end = payload.get('period_start'), payload.get('period_end')
        if not start or not end:
            start = datetime.fromisoformat(payload['from']).replace(tzinfo=ZoneInfo('Africa/Lagos')).isoformat()
            end = (datetime.fromisoformat(payload['to']).replace(tzinfo=ZoneInfo('Africa/Lagos')) + timedelta(days=1)).isoformat()
        value = db.rpc('hg_wallet_reward_report', {'p_campus': row['campus_id'], 'p_start': start, 'p_end': end})
        return [MSG.OPERATIONS_WALLET_REWARD_TOTAL.format(issued=value['issued_period'], spent=value['net_spent_period'], remaining=value['in_circulation'])]
    except Exception:
        get_logger(__name__).warning('Wallet reward summary unavailable for operations report', exc_info=True)
        return [MSG.OPERATIONS_WALLET_REWARD_UNAVAILABLE]
