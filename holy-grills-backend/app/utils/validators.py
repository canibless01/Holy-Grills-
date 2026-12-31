"""
Input validation helpers shared across routes."""

import re
from datetime import datetime

_FALLBACK_PHONE_PATTERN = r'^(\+?234|0)[789]\d{9}$'


_EMAIL_LOCAL = r"[\w.+\-]+"
_EMAIL_DOMAIN = r"[\w.-]+\.[a-zA-Z]{2,}"
_EMAIL_RE = re.compile(rf"^{_EMAIL_LOCAL}@{_EMAIL_DOMAIN}$")


def validate_email(email: str) -> bool:
    return bool(_EMAIL_RE.match(email or ""))


def normalize_email(email) -> str | None:
    """One canonical form of an address, or None when it is not one.

    OneSignal keys an Email subscription by its token, so `a@b.com` and `a@b.com `
    (or `"a@b.com",`) are *different* identifiers: the subscription attaches to the
    tidy token while the send carries the messy one, and OneSignal flags the address
    as invalid and refuses delivery. Addresses reach us from form fields, CSV pastes,
    squad rosters and admin panels, so they are normalised at the boundary rather
    than trusted.

    Returns lowercase, stripped, single-@, no whitespace; None if it cannot be one.
    """
    if not isinstance(email, str):
        return None
    # Trim the junk a copy/paste or a CSV export leaves around an address.
    candidate = " ".join(email.strip().split()).strip("'\"<>,;:").strip().lower()
    if not candidate or len(candidate) > 254:
        return None
    # A comma, semicolon or inner space means a list or a typo, never one address.
    if any(ch in candidate for ch in (",", ";", " ", "\t", "\n")) or candidate.count("@") != 1:
        return None
    return candidate if _EMAIL_RE.match(candidate) else None


def normalize_nigerian_phone(phone) -> str | None:
    """One canonical form of a Nigerian mobile number.

    People type `08031234567`; almost nobody types `+2348031234567`, even though
    that is the form we store and the form the API used to demand. So the boundary
    accepts what a person actually types and stores one shape:

        08031234567    -> +2348031234567
        8031234567     -> +2348031234567
        +2348031234567 -> +2348031234567   (unchanged)
        2348031234567  -> +2348031234567
        "0803 123 4567" / "0803-123-4567" -> +2348031234567

    Blank (None, "", "   ") stays blank: an optional phone is not an error. A value
    this cannot place comes back unchanged, so the caller's pattern check still
    rejects it with the usual message instead of us inventing a number.
    """
    if phone is None:
        return None
    if not isinstance(phone, str):
        phone = str(phone)
    cleaned = re.sub(r"[\s\-()]", "", phone.strip())
    if not cleaned:
        return None
    digits = cleaned.lstrip("+")
    if not digits.isdigit():
        return cleaned
    if len(digits) == 11 and digits.startswith("0"):
        return "+234" + digits[1:]
    if len(digits) == 13 and digits.startswith("234"):
        return "+" + digits
    if len(digits) == 10 and digits[0] in "789":
        return "+234" + digits
    return cleaned


def validate_phone(phone: str, pattern: str = None) -> bool:
    """
    Validate a Nigerian phone number.

    If *pattern* is provided it is used directly.  Otherwise the function
    tries to read PHONE_REGEX_PATTERN from the current Flask app config.
    Falls back to the built-in default only when running outside an
    application context (tests, CLI).
    """
    cleaned = re.sub(r'[\s\-\(\)+]', '', phone)
    if pattern is None:
        try:
            from flask import current_app
            pattern = current_app.config["PHONE_REGEX_PATTERN"]
        except RuntimeError:
            # Outside application context — use built-in default
            pattern = _FALLBACK_PHONE_PATTERN
    return bool(re.match(pattern, cleaned))


def validate_uuid(value: str) -> bool:
    return bool(re.match(
        r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
        str(value).lower()
    ))


def validate_date(value: str) -> bool:
    try:
        datetime.strptime(value, '%Y-%m-%d')
        return True
    except (ValueError, TypeError):
        return False


def validate_password(pw: str) -> tuple:
    if len(pw) < 8:
        return False, 'Password must be at least 8 characters'
    if not re.search(r'[A-Za-z]', pw):
        return False, 'Password must contain at least one letter'
    if not re.search(r'\d', pw):
        return False, 'Password must contain at least one number'
    return True, ''


def sanitize_string(value: str, max_len: int = 500) -> str:
    if not isinstance(value, str):
        return ''
    return value.strip()[:max_len]


def validate_positive_number(value, field_name: str = 'value') -> tuple:
    try:
        n = float(value)
        if n <= 0:
            return False, f'{field_name} must be greater than 0'
        return True, ''
    except (TypeError, ValueError):
        return False, f'{field_name} must be a number'


def validate_hp_amount(amount) -> tuple:
    try:
        n = int(amount)
        if n <= 0:
            return False, 'HP amount must be a positive integer'
        if n > 100_000:
            return False, 'HP amount exceeds maximum single transaction limit'
        return True, ''
    except (TypeError, ValueError):
        return False, 'HP amount must be an integer'


def validate_choice(value, choices, field_name: str = 'value') -> tuple:
    """Validate that value is one of an explicit set of allowed choices
    (e.g. an enum-like status column). Used by admin update endpoints to
    reject arbitrary status/type strings before they hit the database."""
    if value not in choices:
        allowed = ', '.join(str(c) for c in choices)
        return False, f"{field_name} must be one of: {allowed}"
    return True, ''


def validate_non_negative_number(value, field_name: str = 'value') -> tuple:
    if isinstance(value, bool):
        return False, f'{field_name} must be a number'
    try:
        n = float(value)
    except (TypeError, ValueError):
        return False, f'{field_name} must be a number'
    if n != n or n in (float('inf'), float('-inf')):
        return False, f'{field_name} must be a finite number'
    if n < 0:
        return False, f'{field_name} must not be negative'
    return True, ''


def validate_datetime_order(starts_at: str, ends_at: str) -> tuple:
    """Validate ISO-8601 datetime strings and that starts_at < ends_at."""
    try:
        start = datetime.fromisoformat(str(starts_at).replace('Z', '+00:00'))
        end = datetime.fromisoformat(str(ends_at).replace('Z', '+00:00'))
    except (TypeError, ValueError):
        return False, 'starts_at/ends_at must be valid ISO-8601 datetimes'
    if start >= end:
        return False, 'starts_at must be before ends_at'
    return True, ''


def validate_order_items(items: list) -> tuple:
    if not items or not isinstance(items, list):
        return False, 'items must be a non-empty list'
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            return False, f'items[{i}] must be an object'
        if not item.get('menu_item_id'):
            return False, f'items[{i}].menu_item_id is required'
        if not validate_uuid(item['menu_item_id']):
            return False, f'items[{i}].menu_item_id is not a valid UUID'
        qty = item.get('quantity', 1)
        try:
            if int(qty) < 1 or int(qty) > 50:
                return False, f'items[{i}].quantity must be between 1 and 50'
        except (TypeError, ValueError):
            return False, f'items[{i}].quantity must be an integer'
    return True, ''
