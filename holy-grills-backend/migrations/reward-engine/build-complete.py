"""Concatenate the five reward-engine parts into reward-engine-complete.sql.

Run from this directory after editing any part:  python3 build-complete.py

The parts are copies of the dated migrations in ../; this script refreshes those
copies first, so the single file can never drift from the files the migration
runner uses. Same pattern as migrations/team-workspace/.
"""
import pathlib
import shutil

SRC = pathlib.Path(__file__).resolve().parent
MIG = SRC.parent

PARTS = [
    ('20261201090000_reward_engine_section1_meal_discount_prize.sql',
     '01_meal_vouchers.sql', 'PART 1 of 8  —  Meal vouchers: 60 days, and team members too',
     'The 14-day default expired food rewards before most people could use them.\n'
     '-- Adds recipient_kind so a team member can receive one, and refuses a\n'
     '-- non-team profile instead of treating them as an ambassador.'),
    ('20261201090200_reward_engine_section3_ambassador_score.sql',
     '02_ambassador_score.sql', 'PART 2 of 8  —  The score: 30 sign-ups + 40 orders + 30 consistency',
     'Proportional inside each band, capped at full marks. Thresholds are settings;\n'
     '-- the weights are policy and stay in code. Writes the score onto the monthly\n'
     '-- review row rather than inventing a second place to look.'),
    ('20261202090000_reward_engine_part3_tier_movement.sql',
     '03_tier_movement.sql', 'PART 3 of 8  —  The ladder moves on its own',
     'Two consecutive months before a tier moves, so nobody flaps. A manual\n'
     '-- override is HELD, never overwritten: the next automatic run records what\n'
     '-- the measurement says and leaves the human decision alone.'),
    ('20261202091000_reward_engine_part4_birthdays_for_everyone.sql',
     '04_birthdays_for_everyone.sql', 'PART 4 of 8  —  Birthdays for everybody, not just students',
     'Drops the role = student filter from the scan, the celebration, the monthly\n'
     '-- report and the same-day miss check. A campus-less profile gets a campus\n'
     '-- through hg_birthday_campus(), so platform staff are celebrated too.\n'
     '--\n'
     '-- This part REPLACES the miss check that 20261201090100_..._section2 adds,\n'
     '-- which is why that file is not included in this single file: the version\n'
     '-- here is the current one, and shipping both would show a reader the old\n'
     '-- student-only filter being silently overridden further down.'),
    ('20261202092000_reward_engine_part5_cost_ledger.sql',
     '05_cost_ledger.sql', 'PART 5 of 8  —  The ledger: what rewards cost, and what they only cost if used',
     'Commitment vs actual, ingredient-only costing for free sides, the HP rate as\n'
     '-- a setting (default ₦0.185/pt), and a report that separates spend from\n'
     '-- promises. Every trigger is wrapped: a ledger problem can never fail an\n'
     '-- order.'),
    ('20261202094000_reward_engine_part7_team_rewards.sql',
     '07_team_rewards.sql', 'PART 6 of 8  —  Team rewards: prepare, approve, record',
     'Reuses the team workspace answer. Preparing proposes and commits nothing;\n'
     '-- approving is the only step that moves money, and it issues through the\n'
     '-- existing HP / credit / voucher paths. A second approval is refused inside\n'
     '-- the function, so a double click or two open screens cannot pay twice.'),
    ('20261202093000_reward_engine_part6_grant_history_backfill.sql',
     '06_grant_history.sql', 'PART 7 of 8  —  What has already been granted',
     'Parts 1-5 capture from the moment they run, so a report for a past month\n'
     '-- would read zero. This backfills every ambassador grant, voucher and free\n'
     '-- side credit already issued, marks it origin = seed so a reconstructed\n'
     '-- figure can never be mistaken for an observed one, and is idempotent.'),
    ('20261202095000_reward_engine_part8_voucher_extension.sql',
     '08_voucher_extension.sql', 'PART 8 of 8  —  The vouchers already issued on the old 14-day default',
     'Changing a default is not retroactive. This extends vouchers that are still\n'
     '-- active to created_at + 60 days, once each, logged in\n'
     '-- hg_internal.voucher_extensions, and never revives one that already lapsed.\n'
     '-- Dry-run first: SELECT public.hg_extend_active_vouchers(60, true);'),
]

for source, copy, *_ in PARTS:
    shutil.copyfile(MIG / source, SRC / copy)

head = (SRC / 'header.txt').read_text()
blocks = []
for index, (_, copy, title, note) in enumerate(PARTS, start=1):
    body = (SRC / copy).read_text().rstrip('\n')
    blocks.append(
        '-- ╔══════════════════════════════════════════════════════════════════════════╗\n'
        f'-- ║  {title:<72}║\n'
        '-- ╚══════════════════════════════════════════════════════════════════════════╝\n'
        f'-- {note}\n'
        f'-- Source: migrations/reward-engine/{copy}\n\n'
        f'{body}\n\n')

out = SRC / 'reward-engine-complete.sql'
out.write_text(head + ''.join(blocks))
count = out.read_text().count('-- ╔══')
print(f'wrote {out.name}: {out.stat().st_size} bytes, {count} parts')
