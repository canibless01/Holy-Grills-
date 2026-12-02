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
