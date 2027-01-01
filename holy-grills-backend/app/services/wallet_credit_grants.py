"""Shared admin wallet-credit validation; financial writes remain in one RPC."""
from decimal import Decimal, InvalidOperation
from app.messages import MSG
from app.services.ambassador_service import AmbassadorError


def amount(value, allow_zero=False):
    if isinstance(value, bool):
        raise ValueError('amount')
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError('amount') from None
    if not number.is_finite() or number < (0 if allow_zero else Decimal('0.01')) or number > 1000000 or number != number.quantize(Decimal('0.01')):
        raise ValueError('amount')
    return float(number)


def database_error(error):
    message = str(error)
    if any(code in message for code in ('forbidden', 'insufficient_privilege')):
        return MSG.RESOURCE_ACCESS_DENIED, 403
    if any(code in message for code in ('already_issued', 'already_decided', 'already_paid', 'already_credited', 'intent_conflict', 'terms_changed', 'uq_amb_recognition_month')):
        return MSG.WALLET_REWARD_ALREADY_PROCESSED, 409
    if 'not_found' in message:
        return MSG.RESOURCE_NOT_FOUND, 404
    if any(code in message for code in ('invalid', 'adjustment_note_required', 'unknown_recognition')):
        return MSG.WALLET_REWARD_INVALID, 400
    return MSG.SERVICE_UNAVAILABLE, 503


def raise_database_error(error):
    message, status = database_error(error)
    raise AmbassadorError(message, status=status) from None
