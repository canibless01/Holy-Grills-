"""Birthday rewards/notices share a durable annual receipt; staff mail uses the ops outbox.

The 30 Nov 2026 miss: Inioluwa Oluwateru was due a birthday award and got
nothing, while a celebrant on the same tier was paid. Two things made that both
possible and invisible.

Possible, because the per-user loop raised out of the whole batch on the first
failure. The scan is ordered by id, so whichever celebrant sorted last in that
batch was simply never reached — and the batch as a whole was reported as one
generic failure, so nothing else said otherwise.

Invisible, because a miss and a skip produced the same absence of output.

So the loop no longer abandons the batch: a failed celebrant is retried once in
the same run, then recorded as a named failure and the run carries on. Every
celebrant gets a line, either way.

Who is celebrated: everybody. Until part 5 of the reward engine the database
scan (and the celebration itself) filtered role = 'student', so team members,
kitchen staff, riders, admins and community managers were never on the list at
all. That filter is gone, and a profile with no campus now resolves one through
hg_birthday_campus, so platform staff are celebrated too rather than skipped.

The amount still comes from the tier ladder, resolved here: resolve_perk() first
(Ember 100 / Flame 150 / Blaze 200 / Holy 250), and the birthday_hp setting only
as the fallback for a tier that defines no perk. A flat setting winning outright
would flatten the ladder into one number for every tier.

A second run on the same day is safe: hg_process_birthday builds its receipt
from uuid5('…:birthday:<user>:<year>'), so a repeat is a replay, not a second
award. That is why the retry below cannot double-pay.
"""
from flask import current_app

from app.db import get_db
from app.services.feature_flags import is_feature_enabled
from app.services.tier_service import resolve_perk
from app.utils.settings import get_validated_setting

BATCH = 200
MAX_BATCHES = 20
RETRIES = 1


def _log(message, *args):
    current_app.logger.info('birthday_hp_awards: ' + message, *args)


def _award_one(db, person, results):
    """Award one celebrant. Returns 'awarded' | 'already' | 'skipped' | 'failed'."""
    user_id = person['id']
    amount = 0
    if is_feature_enabled('birthday_hp', person['campus_id']):
        # The tier ladder is the intended shape: 100 / 150 / 200 / 250 for
        # Ember / Flame / Blaze / Holy. A flat system setting would flatten it,
        # so the perk wins and the setting is only the fallback when a tier
        # defines no perk (2026-12-01: confirmed intended).
        base = int(get_validated_setting(
            db, 'birthday_hp',
            default=current_app.config.get('BIRTHDAY_HP', 150),
            minimum=0, campus_id=person['campus_id']))
        perk = resolve_perk(person['id'], 'birthday_hp')
        amount = int(perk) if perk is not None and perk > 0 else base
    else:
        # The flag turns the AWARD off, not the celebration: the notice and the
        # department wishes still go out at 0 HP.
        _log('no award for %s (birthday_hp is off for this campus)', user_id)
    last_error = None
    for attempt in range(RETRIES + 1):
        try:
            result = db.rpc('hg_process_birthday', {'p_user': user_id, 'p_hp': amount})
            if isinstance(result, dict) and result.get('skipped'):
                results['skipped_profiles'] += 1
                _log('skipped: %s (not due today, or no longer eligible)', user_id)
                return 'skipped'
            if isinstance(result, dict) and result.get('replayed'):
                results['already'] += 1
                _log('already: %s (receipt %s exists)', user_id, result.get('reference_id'))
                return 'already'
            if isinstance(result, dict) and result.get('processed'):
                results['processed'] += 1
                results['hp_awarded'] += int(result.get('hp_awarded') or 0)
                _log('awarded: %s %s HP', user_id, result.get('hp_awarded'))
                return 'awarded'
            last_error = 'unexpected reply: %r' % (result,)
        except Exception as exc:                                   # noqa: BLE001
            last_error = '%s: %s' % (type(exc).__name__, exc)
        if attempt < RETRIES:
            _log('retrying: %s after %s', user_id, last_error)

    results['failed'].append({'user_id': user_id, 'error': last_error})
    # Never abandon the batch. The next celebrant is somebody else's birthday.
    current_app.logger.error('birthday_hp_awards: failed for user %s after retry: %s',
                             user_id, last_error)
    return 'failed'


def process_birthdays():
    db = get_db()
    results = {'processed': 0, 'hp_awarded': 0, 'batches': 0,
               'skipped_profiles': 0, 'already': 0, 'failed': []}
    seen = set()
    for _ in range(MAX_BATCHES):
        people = db.rpc('hg_due_birthdays', {'p_limit': BATCH}) or []
        # A person who failed stays in the scan (their receipt was never
        # written), so without this the loop would retry them for ever.
        people = [p for p in people if p['id'] not in seen]
        if not people:
            break
        results['batches'] += 1
        for person in people:
            seen.add(person['id'])
            _award_one(db, person, results)
        if len(people) < BATCH:
            break
    else:
        # A bound is explicit; do not report a large unfinished batch as done.
        results['truncated'] = True
        current_app.logger.error(
            'birthday_hp_awards: stopped at the %s-batch bound with %s unprocessed; '
            'the next run continues from here', MAX_BATCHES, 'some celebrants')

    results['missed'] = _miss_check(db)
    _log('summary: %s awarded, %s already, %s skipped, %s failed, %s missed',
         results['processed'], results['already'],
         results['skipped_profiles'], len(results['failed']), len(results['missed']))
    if results['failed']:
        # Loud AND failed, but only after every celebrant was attempted. The
        # 30 Nov miss was invisible because the run neither named the person nor
        # failed; this does both. Raising here cannot lose anybody, because the
        # loop has already finished.
        current_app.logger.error(
            'birthday_hp_awards: %s celebrant(s) failed and were NOT paid: %s',
            len(results['failed']), [f['user_id'] for f in results['failed']])
        raise RuntimeError(
            'birthday_hp_awards: %s celebrant(s) unpaid: %s' % (
                len(results['failed']),
                ', '.join(f['user_id'] for f in results['failed'])))
    return results


def _miss_check(db):
    """Today's celebrants who show no birthday transaction after the run.

    Read-only. This is the same-day view the report asked for: if somebody was
    due today and has no award, they appear here even when the job believed it
    succeeded.
    """
    try:
        rows = db.rpc('hg_birthday_miss_check', {'p_day': None}) or []
    except Exception as exc:                                       # noqa: BLE001
        current_app.logger.warning('birthday_hp_awards: miss check unavailable: %s', exc)
        return []
    return [r for r in rows if isinstance(r, dict) and r.get('missing')]


def queue_monthly_report():
    db = get_db()
    result = db.rpc('hg_queue_birthday_reports', {})
    if not isinstance(result, dict):
        raise RuntimeError('Monthly birthday capture remains pending')
    from app.services.operations_email import dispatch_pending
    return {**result, 'delivery': dispatch_pending(db)}
