"""Concatenate the reward-engine parts into reward-engine-complete.sql.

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
     'meal_vouchers.sql', 'PART 1 of {total}  —  Meal vouchers: 60 days, and team members too',
     'The 14-day default expired food rewards before most people could use them.\n'
     '-- Adds recipient_kind so a team member can receive one, and refuses a\n'
     '-- non-team profile instead of treating them as an ambassador.'),
    ('20261201090200_reward_engine_section3_ambassador_score.sql',
     'ambassador_score.sql', 'PART 2 of {total}  —  The score: 30 sign-ups + 40 orders + 30 consistency',
     'Proportional inside each band, capped at full marks. Thresholds are settings;\n'
     '-- the weights are policy and stay in code. Writes the score onto the monthly\n'
     '-- review row rather than inventing a second place to look.'),
    ('20261202091000_reward_engine_part4_birthdays_for_everyone.sql',
     'birthdays_for_everyone.sql', 'PART 3 of {total}  —  Birthdays for everybody, not just students',
     'Drops the role = student filter from the scan, the celebration, the monthly\n'
     '-- report and the same-day miss check. A campus-less profile gets a campus\n'
     '-- through hg_birthday_campus(), so platform staff are celebrated too.\n'
     '--\n'
     '-- This part REPLACES the miss check that 20261201090100_..._section2 adds,\n'
     '-- which is why that file is not included in this single file: the version\n'
     '-- here is the current one, and shipping both would show a reader the old\n'
     '-- student-only filter being silently overridden further down.'),
    ('20261202092000_reward_engine_part5_cost_ledger.sql',
     'cost_ledger.sql', 'PART 4 of {total}  —  The ledger: what rewards cost, and what they only cost if used',
     'Commitment vs actual, ingredient-only costing for free sides, the HP rate as\n'
     '-- a setting (default ₦0.185/pt), and a report that separates spend from\n'
     '-- promises. Every trigger is wrapped: a ledger problem can never fail an\n'
     '-- order.'),
    ('20261202094000_reward_engine_part7_team_rewards.sql',
     'team_rewards.sql', 'PART 5 of {total}  —  Team rewards: prepare, approve, record',
     'Reuses the team workspace answer. Preparing proposes and commits nothing;\n'
     '-- approving is the only step that moves money, and it issues through the\n'
     '-- existing HP / credit / voucher paths. A second approval is refused inside\n'
     '-- the function, so a double click or two open screens cannot pay twice.'),
    ('20261202093000_reward_engine_part6_grant_history_backfill.sql',
     'grant_history.sql', 'PART 6 of {total}  —  What has already been granted',
     'Parts 1-5 capture from the moment they run, so a report for a past month\n'
     '-- would read zero. This backfills every ambassador grant, voucher and free\n'
     '-- side credit already issued, marks it origin = seed so a reconstructed\n'
     '-- figure can never be mistaken for an observed one, and is idempotent.'),
    ('20261202095000_reward_engine_part8_voucher_extension.sql',
     'voucher_extension.sql', 'PART 7 of {total}  —  The vouchers already issued on the old 14-day default',
     'Changing a default is not retroactive. This extends vouchers that are still\n'
     '-- active to created_at + 60 days, once each, logged in\n'
     '-- hg_internal.voucher_extensions, and never revives one that already lapsed.\n'
     '-- Dry-run first: SELECT public.hg_extend_active_vouchers(60, true);'),
    ('20261202100000_reward_engine_part9_monthly_levels.sql',
     'monthly_levels.sql', 'PART 8 of {total}  —  The grade belongs to the month',
     'Starter / Active / Strong Impact / Exceptional, decided per month and never\n'
     '-- carried over. Replaces the permanent tier and deletes its state table, its\n'
     '-- history and the two-consecutive-months rule that contradicted this.'),
    ('20261202100100_reward_engine_part10_level_packages.sql',
     'level_packages.sql', 'PART 9 of {total}  —  What each grade is worth',
     'Seeded 250/500/1,000/1,500 HP with sides and meal value, editable without a\n'
     '-- deploy. Prepares; never issues. Also the free-side cost basis that makes a\n'
     '-- commitment priceable before it is spent.'),
    ('20261202100200_reward_engine_part11_grant_stacking.sql',
     'grant_stacking.sql', 'PART 10 of {total}  —  Rewards that stack',
     'A reward is unique by ambassador + month + category + REASON, so a month can\n'
     '-- pay a package, a video milestone and a recognition at once without one\n'
     '-- silently replacing another. The live issuance function is patched in place,\n'
     '-- not rewritten from a copy of it that is already out of date.\n'
     '--\n'
     '-- The lifetime-milestone source this part once allowed is removed in part 13.'),
    ('20261202100300_reward_engine_part12_exceptional_activities.sql',
     'exceptional_activities.sql', 'PART 11 of {total}  —  Videos and recognition',
     'Exceptional contribution is rewarded on top of the score, never inside it, so\n'
     '-- a good videographer cannot outrank somebody who did the job. Video counts\n'
     '-- are a table of steps; adjustments to a recognition need a reason.'),
    ('20261202100600_reward_engine_part14_automatic_issuance.sql',
     'automatic_issuance.sql', 'PART 12 of {total}  —  The package pays itself',
     'Reverses part 9\'s rule, narrowly. FIXED-RULE rewards now issue automatically:\n'
     '-- the package for the grade, and the video milestone for the recorded count.\n'
     '-- Their amounts come from tables, so no person chose them and no person is\n'
     '-- needed to remember them. Discretionary acts - recognition, adjustments,\n'
     '-- manual grants - still need a named admin and a reason.\n'
     '--\n'
     '-- Idempotent three ways: the unique index on ambassador+month+category+source,\n'
     '-- a deterministic idempotency key, and an explicit existence check. Running\n'
     '-- a month twice pays once, which the block at the end of the part proves.'),
    ('20261202100700_reward_engine_part15_remove_lifetime_milestones.sql',
     'remove_lifetime_milestones.sql', 'PART 13 of {total}  —  Lifetime milestones are gone',
     'The 3 / 5 / 10 / 15 customer ladder is withdrawn: no threshold of any kind may\n'
     '-- trigger a reward. Deletes the definitions, the claims and the grants they\n'
     '-- produced, drops the functions, narrows the grant vocabulary back, and adds\n'
     '-- a trigger so tomorrow cannot recreate one. Rows first, constraints second -\n'
     '-- the opposite order fails on a key instead of doing the job.'),
    ('20261202100800_reward_engine_part16_monthly_reports_and_team_cash.sql',
     'monthly_reports_and_team_cash.sql', 'PART 14 of {total}  —  Monthly reports, and cash for teams',
     'Stores the monthly WhatsApp message as generated AND as sent, so an edit made\n'
     '-- before sending stays visible instead of erasing what the rules said. Adds\n'
     '-- cash as a team-compensation category - the part part 5 promised and never\n'
     '-- shipped - with approval and payment kept as separate facts, because cash is\n'
     '-- handed over by a person and never converts into HP.'),
    ('20261202100900_reward_engine_part17_team_cash_proposals.sql',
     'team_cash_proposals.sql', 'PART 15 of {total}  —  Cash is proposed, not only approved',
     'Part 14 gave cash an approval path and no proposer: prepare only ever wrote\n'
     '-- HP rows, so approving cash meant inserting a proposal by hand. Prepare now\n'
     '-- raises a cash proposal at a threshold an admin sets, for the scheme amount\n'
     '-- and never a computed one. Shipped disabled. Also closes the hole where the\n'
     '-- HP approval would accept a cash row and account for none of it, and makes\n'
     '-- the queue actually return cash_amount - it lists its columns, so a new\n'
     '-- table column had never reached the screen.'),
    ('20261203100000_reward_engine_part18_cash_approval_runs.sql',
     'cash_approval_runs.sql', 'PART 16 of {total}  —  Cash approval could never succeed',
     'The cash approval passed eleven positional arguments to a fourteen-argument\n'
     '-- function, one slot out from the fifth onward, so Postgres resolved no such\n'
     '-- function and every approval raised before reading a value. The proposal\n'
     '-- stayed pending, so it read as a button that did nothing. Two more faults\n'
     '-- sat behind it: the unpaid basis was spelled committed where the table and\n'
     '-- its totals both say commitment, and the ledger table had never been told\n'
     '-- cash is a category it may hold. Named arguments now, and the migration\n'
     '-- calls the function on a real proposal and checks the ledger row, because\n'
     '-- compiling is not running and that is exactly what was mistaken for proof.'),
    ('20261203110000_reward_engine_part19_team_reward_path_corrections.sql',
     'team_reward_path_corrections.sql', 'PART 17 of {total}  —  The team reward path could not run',
     'Applying the engine to a real database found four more faults that had all\n'
     '-- compiled cleanly. Prepare selected e.coverage from team_entries, which has\n'
     '-- no such column, so no team reward was ever prepared. Approval granted\n'
     '-- credits with a NULL intent key, which the grant function rejects, so every\n'
     '-- credit-bearing approval failed. The HP ledger trigger guarded with\n'
     '-- reference_type NOT IN (...), which is NULL rather than true when the type is\n'
     '-- NULL - so ordinary order-earned loyalty points were being counted as reward\n'
     '-- programme spend. And the queue never returned category. Coverage is now\n'
     '-- derived the way the team page counts it, the intent key is the proposal id,\n'
     '-- NULL returns early, and the checks execute both paths inside a rolled-back\n'
     '-- sub-block instead of describing them.'),
]

# The copy's number is its position, so deleting or inserting a part cannot
# leave a file called 04_ holding what is now part 3.
#
# The total in "PART n of N" is computed, not typed. It was typed in fourteen
# places, and adding part 15 left fourteen files claiming there were fourteen.
TOTAL = len(PARTS)
PARTS = [((f'{i:02d}_' + copy), source, copy) + tuple(rest)
         for i, (source, copy, *rest) in enumerate(PARTS, start=1)]


def _total(text):
    return text.replace('{total}', str(TOTAL)) if isinstance(text, str) else text


def _total_note(text):
    return text.replace('{total}', str(TOTAL)) if isinstance(text, str) else text

for numbered, source, _copy, *_ in PARTS:
    shutil.copyfile(MIG / source, SRC / numbered)

head = (SRC / 'header.txt').read_text().replace('{total}', str(TOTAL))
blocks = []
for index, (numbered, _source, copy, title, note) in enumerate(PARTS, start=1):
    body = (SRC / numbered).read_text().rstrip('\n')
    blocks.append(
        '-- ╔══════════════════════════════════════════════════════════════════════════╗\n'
        f'-- ║  {_total(title):<72}║\n'
        '-- ╚══════════════════════════════════════════════════════════════════════════╝\n'
        f'-- {note}\n'
        f'-- Source: migrations/reward-engine/{numbered}\n\n'
        f'{body}\n\n')

out = SRC / 'reward-engine-complete.sql'
out.write_text(head + ''.join(blocks))
count = out.read_text().count('-- ╔══')
print(f'wrote {out.name}: {out.stat().st_size} bytes, {count} parts')
