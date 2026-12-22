"""Manual customer outreach. A receipt records preparation, never message delivery."""
import re
from app.messages import MSG

TOKENS = re.compile(r'\{\{(first_name|nickname|name)\}\}')

def validate_template(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 2000:
        raise ValueError('template')
    remaining = TOKENS.sub('', value)
    if '{' in remaining or '}' in remaining:
        raise ValueError('template token')
    return value

def personalize(template, person):
    full_name = str(person.get('full_name') or '').strip()
    nickname = str(person.get('nickname') or '').strip()
    first_name = (full_name or nickname or MSG.CUSTOMER_OUTREACH_FRIEND).split()[0]
    names = {'name': full_name or nickname or MSG.CUSTOMER_OUTREACH_FRIEND,
             'first_name': first_name, 'nickname': nickname or first_name}
    return TOKENS.sub(lambda match: names[match[1]], template)

def run(db, actor, campus, action, data):
    from urllib.parse import quote
    result = db.rpc('hg_customer_outreach', {'p_actor': actor, 'p_scope': campus, 'p_action': action,
        'p_data': data, 'p_default_template': MSG.CUSTOMER_WELCOME_TEMPLATE})
    if not isinstance(result, dict):
        raise RuntimeError('Customer outreach unavailable')
    if action == 'share' and not result.get('error'):
        phone = result.get('phone') or ''
        if not re.fullmatch(r'[1-9]\d{7,14}', phone):
            raise RuntimeError('Invalid saved outreach phone')
        message = personalize(result['template'], result)
        result = {**result, 'message': message, 'url': 'https://wa.me/' + phone + '?text=' + quote(message, safe='')}
    return result
