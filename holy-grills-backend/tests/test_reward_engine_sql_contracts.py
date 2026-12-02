"""Static contracts on the reward-engine SQL that no Python test could catch.

The cash-approval bug is worth a file of its own. Every Python test around it
passed: the route asked for the right RPC, the payload carried `paid`, a cash
row was detected by amount. None of that executes SQL. The function it called
could not run — eleven positional arguments to a fourteen-argument function,
one slot out — and it took a real Postgres to notice.

These tests read the SQL and refuse the shapes that make that possible:

  * a positional call to `hg_record_reward_expenditure`, which has fourteen
    parameters and is trivially mis-ordered silently
  * `basis` written as 'committed', which the table's CHECK rejects and the
    ledger totals do not count
  * a category list that omits something the engine writes

They are not a substitute for running the database. They are the cheap
net for the specific mistakes that have already happened once.
"""
import pathlib
import re

import pytest

MIGRATIONS = pathlib.Path(__file__).resolve().parents[1] / 'migrations'
ENGINE = MIGRATIONS / 'reward-engine'


def _sql_files():
    return sorted(MIGRATIONS.glob('*.sql')) + sorted(ENGINE.glob('*.sql'))


def _read(path):
    return path.read_text(encoding='utf-8')


def _calls(text, name):
    """Every call site of `name(`, excluding its own definition."""
    out = []
    for match in re.finditer(rf'(?:PERFORM|:=|SELECT)\s+(?:public\.)?{name}\s*\(', text):
        start = match.end()
        depth, i = 1, start
        while i < len(text) and depth:
            if text[i] == '(':
                depth += 1
            elif text[i] == ')':
                depth -= 1
            i += 1
        out.append(text[start:i - 1])
    return out


def test_every_expenditure_call_names_its_arguments():
    """Fourteen positional parameters, several of them numeric or uuid. A call
    that relies on position is one edit away from passing a campus id where an
    integer belongs — which is exactly what happened."""
    offenders = []
    for path in _sql_files():
        if path.name == 'reward-engine-complete.sql':
            continue  # generated from the parts
        for call in _calls(_read(path), 'hg_record_reward_expenditure'):
            if '=>' not in call and call.strip():
                first = ' '.join(call.split())[:70]
                offenders.append(f'{path.name}: {first}')
    assert not offenders, 'positional calls to hg_record_reward_expenditure:\n' + '\n'.join(offenders)


def test_basis_is_never_spelled_committed():
    """The table allows ('commitment', 'actual'). 'committed' is rejected by the
    CHECK and ignored by the totals, so it fails twice: once loudly at insert,
    and silently in the report if it ever got through."""
    bad = []
    for path in _sql_files():
        for line_no, line in enumerate(_read(path).splitlines(), 1):
            stripped = line.strip()
            if stripped.startswith('--'):
                continue  # prose may quote the wrong spelling while explaining it
            if "'committed'" in line:
                bad.append(f'{path.name}:{line_no}: {stripped[:80]}')
    assert not bad, "basis written as 'committed':\n" + '\n'.join(bad)


def test_the_ledger_accepts_every_category_the_engine_writes():
    """A category the expenditure CHECK omits makes the write fail at runtime.
    This compares what the final constraint allows with what the engine passes
    to the ledger writer as p_category."""
    combined = _read(ENGINE / 'reward-engine-complete.sql')

    check = re.search(
        r"hg_reward_expenditure_category_check\s*\n?\s*CHECK \(category IN \(([^)]*)\)\)",
        combined)
    assert check, 'could not find the expenditure category constraint'
    allowed = {v.strip().strip("'") for v in check.group(1).split(',')}

    written = set()
    for call in _calls(combined, 'hg_record_reward_expenditure'):
        m = re.search(r"p_category\s*=>\s*'([a-z_]+)'", call)
        if m:
            written.add(m.group(1))
    # Thin trigger wrappers pass their own literal positionally; catch those
    # by looking for the first quoted argument of a PERFORM call.
    for match in re.finditer(r"PERFORM public\.hg_record_reward_expenditure\(\s*'([a-z_]+)'", combined):
        written.add(match.group(1))

    missing = written - allowed
    assert not missing, (
        f'categories the engine writes but the ledger rejects: {sorted(missing)}\n'
        f'allowed: {sorted(allowed)}')


def test_cash_is_approved_by_the_function_that_runs():
    """The cash approval must pass named arguments, use the commitment spelling,
    and be exercised at apply time. Compiling is not running."""
    part = _read(MIGRATIONS / '20261203100000_reward_engine_part18_cash_approval_runs.sql')
    calls = _calls(part, 'hg_record_reward_expenditure')
    assert calls, 'the cash approval does not write to the ledger at all'
    for call in calls:
        assert 'p_category' in call and '=>' in call, 'cash approval calls the ledger positionally'
        assert "'commitment'" in call, 'the unpaid basis is wrong'
        assert "p_basis" in call
    # and it proves itself by running
    assert 'PERFORM public.hg_approve_team_cash' in part or 'public.hg_approve_team_cash(' in part
    assert 'cash approval runs' in part or 'RAISE NOTICE' in part


def test_the_built_file_contains_every_part_once():
    combined = _read(ENGINE / 'reward-engine-complete.sql')
    found = re.findall(r'PART (\d+) of (\d+)', combined)
    assert found, 'no part banners found'
    numbers = sorted({int(n) for n, _ in found})
    total = int(found[0][1])
    assert numbers == list(range(1, total + 1)), f'parts out of order or missing: {numbers}'


# ---------------------------------------------------------------------------
#  Fourth round: faults that only appeared when the engine met a real database.
#
#  All four compiled. Three of them meant a function could never run; the
#  fourth meant a cost report was quietly wrong for every loyalty point.
# ---------------------------------------------------------------------------

def test_team_entries_is_never_read_for_a_coverage_column():
    """`team_entries` has no `coverage` column — it has targets and results.

    The old prepare function selected `e.coverage` and raised
    `column e.coverage does not exist` on every call, so no team reward was
    ever prepared by the engine.
    """
    schema = (MIGRATIONS / '20261127203322_team_workspace.sql').read_text()
    table = re.search(r'CREATE TABLE IF NOT EXISTS public\.team_entries \((.*?)\n\);',
                      schema, re.S)
    assert table, 'team_entries schema not found'
    assert not re.search(r'^\s*coverage\s', table.group(1), re.M), (
        'team_entries gained a coverage column; derive it again and drop the '
        'derivation in hg_prepare_team_rewards')

    for path in (ENGINE / '05_team_rewards.sql',):
        code = '\n'.join(re.sub(r'--.*$', '', line) for line in path.read_text().splitlines())
        assert not re.search(r'\be\.coverage\b', code), (
            f'{path.name} reads e.coverage, which does not exist')


def test_coverage_counts_weeks_with_no_entry():
    """A LEFT JOIN, so a member who filled one week out of four does not score 100%."""
    code = ENGINE / '05_team_rewards.sql'
    text = '\n'.join(re.sub(r'--.*$', '', line) for line in code.read_text().splitlines())
    block = re.search(r'FOR r IN(.*?)LOOP', text, re.S)
    assert block, 'the prepare loop was not found'
    assert 'LEFT JOIN LATERAL' in block.group(1), (
        'an inner join drops entry-less weeks from the denominator, which '
        'inflates coverage for anyone who skipped a week')


def test_team_credits_are_inserted_with_columns_the_table_actually_has():
    """The credit grant is a direct INSERT into free_side_credits.

    The previous call went through hg_grant_free_sides_atomic, which requires a
    non-NULL intent key and raises without one — so every approval carrying
    credits failed, and it recorded the grant as 'admin_grant', hiding that it
    came from a team reward.

    A direct INSERT is only safe if every column exists. Each one below is used
    by another insert already in this repository, so the list is checked against
    those rather than against the comment that describes it.
    """
    team = (ENGINE / '05_team_rewards.sql').read_text()
    body = re.search(r'FUNCTION public\.hg_approve_team_reward.*?\$function\$;', team, re.S).group(0)
    # The comment above the insert explains why the helper was dropped, so the
    # check reads code only — prose naming a mistake is not the mistake.
    code = '\n'.join(re.sub(r'--.*$', '', line) for line in body.splitlines())

    assert 'hg_grant_free_sides_atomic' not in code, (
        'the helper raises on a NULL intent key; if it is used again the key '
        'must be supplied')
    call = re.search(r'INSERT INTO public\.free_side_credits\s*\((.*?)\)\s*VALUES', body, re.S)
    assert call, 'no direct insert into free_side_credits found'
    columns = [c.strip() for c in call.group(1).split(',')]

    # Every column must appear in at least one other insert into this table,
    # which is the only evidence available here that it exists live.
    others = ''.join(
        path.read_text() for path in MIGRATIONS.glob('*.sql')
        if path.name != '20261202094000_reward_engine_part7_team_rewards.sql')
    for column in columns:
        assert re.search(rf'free_side_credits[^;]*?\b{column}\b', others, re.S | re.I), (
            f'{column} is not used by any other insert into free_side_credits; '
            'confirm it exists before shipping')

    assert "source" in columns and "'team_reward'" in body, (
        'the credit row should say why it was granted')
    assert 'expires_at' in columns, 'credits must expire like every other grant'


def test_the_hp_trigger_treats_null_reference_type_as_not_a_reward():
    """`NULL NOT IN (...)` is NULL, not true, so the guard used to fall through."""
    sql = (ENGINE / '04_cost_ledger.sql').read_text()
    body = re.search(r'FUNCTION public\.hg_ledger_hp_awarded.*?\$function\$;', sql, re.S)
    assert body, 'hg_ledger_hp_awarded not found'
    guard = body.group(0)
    assert 'NEW.reference_type IS NULL' in guard, (
        'without an explicit NULL check, ordinary order-earned HP is recorded '
        'as reward programme spend')


def test_the_queue_returns_category():
    """The screen groups by it; without it a cash row is only its amounts."""
    text = (ENGINE / '05_team_rewards.sql').read_text()
    # A comment may sit between the two lines; what matters is that the column
    # list carries p.category before the amounts.
    assert re.search(r'SELECT p\.id,.*?p\.status,.*?p\.category,', text, re.S), (
        'hg_team_reward_queue must list p.category')


def test_installed_checks_roll_back_by_raising_rather_than_deleting():
    """A check that writes HP and then deletes only the grant row pays somebody.

    Part 10 and part 12 used to clean up with DELETE statements, which could not
    reach the HP, vouchers, credits and ledger rows those grants created. The
    pattern now is a sub-block that raises a sentinel and is rolled back whole.
    """
    for name, sentinel in (('10_grant_stacking.sql', 'stacking_verified'),
                           ('12_automatic_issuance.sql', 'issuance_verified')):
        text = (ENGINE / name).read_text()
        assert sentinel in text, f'{name} lost its rollback sentinel'
        body = text[text.index('DO $verify$'):]
        code = '\n'.join(re.sub(r'--.*$', '', line) for line in body.splitlines())
        assert 'DELETE FROM public.ambassador_grants' not in code, (
            f'{name} still cleans up with DELETE, which leaves the rewards '
            'those grants produced on a real account')
