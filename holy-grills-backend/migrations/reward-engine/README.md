# Reward & Performance Engine — one file to run

**Short version: open [`reward-engine-complete.sql`](reward-engine-complete.sql),
copy the whole thing, paste it into the Supabase SQL editor, run it once.**

That single file is every part, in order, with nothing left out. Use it
unless you have a reason not to: the Supabase editor often runs only the first
statement of a multi-statement paste, and the parts build on each other, so a
partial run leaves a database that looks installed but is not.

The parts are kept separately for the migration runner and for reading one piece
at a time. They are generated from the dated files in `../` by
`build-complete.py`, which also regenerates the single file — edit a part, run
`python3 build-complete.py`, and the two cannot drift.

| # | File | What it creates |
|---|------|-----------------|
| 1 | [`01_meal_vouchers.sql`](01_meal_vouchers.sql) | 60-day vouchers, `recipient_kind`, and a grant function that accepts a verified team member. |
| 2 | [`02_ambassador_score.sql`](02_ambassador_score.sql) | The score: 30 sign-ups + 40 orders + 30 consistency, with configurable thresholds and three columns on the monthly review. |
| 3 | _(removed)_ | The permanent tier and its two-consecutive-months rule. Deleted by part 8 — see below. |
| 4 | [`03_birthdays_for_everyone.sql`](03_birthdays_for_everyone.sql) | Drops the `role = 'student'` filter everywhere, resolves a campus for campus-less profiles, adds the any-role birthday index. |
| 5 | [`04_cost_ledger.sql`](04_cost_ledger.sql) | `hg_reward_expenditure`, ingredient cost on `free_side_items`, four capture triggers, and the cost report. |
| 6 | [`05_team_rewards.sql`](05_team_rewards.sql) | Team rewards: prepare from the team workspace automatically, **a person approves**, and only then is anything issued. A second approval is refused. |
| 7 | [`06_grant_history.sql`](06_grant_history.sql) | Backfills every ambassador grant, voucher and free-side credit already issued, marked `origin = 'seed'`, so past months are not blank. Idempotent. |
| 7 | [`07_voucher_extension.sql`](07_voucher_extension.sql) | The vouchers already issued on the old 14-day default. Extends the still-active ones to `created_at + 60`, once each, logged. **Dry-run first.** |
| 8 | [`08_monthly_levels.sql`](08_monthly_levels.sql) | **Starter / Active / Strong Impact / Exceptional, per month, never carried over.** Renames the threshold settings in place, adds `level` to the monthly review, drops `score_tier`, and **deletes the tier state table, its history and the anti-flap rule.** |
| 9 | [`09_level_packages.sql`](09_level_packages.sql) | What each grade is worth: 250/500/1,000/1,500 HP with sides and meal value, editable without a deploy. Plus `hg_ambassador_reward_summary()` and the free-side cost basis. |
| 10 | [`10_grant_stacking.sql`](10_grant_stacking.sql) | A reward is unique by ambassador + month + category + **reason**, so a package, a video milestone and a recognition can all pay in one month without a duplicate override. |
| 11 | [`11_exceptional_activities.sql`](11_exceptional_activities.sql) | Video milestones (1→250, 2→500, 3→750, 4→1,000, monthly) and Best Creative / Outstanding Contribution, with a reason required to change a default. |
| 12 | [`12_automatic_issuance.sql`](12_automatic_issuance.sql) | **The package pays itself.** Fixed-rule rewards — the grade's package and the video milestone — issue automatically once a month is graded. Idempotent three ways, so a re-run pays once. |
| 13 | [`13_remove_lifetime_milestones.sql`](13_remove_lifetime_milestones.sql) | **3 / 5 / 10 / 15 customers is withdrawn.** Deletes the definitions, claims and grants, drops the functions, narrows the source vocabulary, and refuses a lifetime milestone at insert time. |
| 14 | [`14_monthly_reports_and_team_cash.sql`](14_monthly_reports_and_team_cash.sql) | The monthly WhatsApp message as generated *and* as sent, so an edit before sending stays visible. Plus cash as a team-compensation category, with approval and payment kept separate. |

## One deliberate omission

`20261201090100_reward_engine_section2_birthday.sql` is **not** in this single
file. Part 4 replaces its miss check, and the version in part 4 is the current
one. Shipping both would show a reader the old student-only filter being
silently overridden a page later. It is still a live migration for the runner,
and it is harmless there — part 4 supersedes it whenever both are applied.

## Running the parts separately

```bash
psql "$DATABASE_URL" -f migrations/reward-engine/01_meal_vouchers.sql
psql "$DATABASE_URL" -f migrations/reward-engine/02_ambassador_score.sql
psql "$DATABASE_URL" -f migrations/reward-engine/03_birthdays_for_everyone.sql
psql "$DATABASE_URL" -f migrations/reward-engine/04_cost_ledger.sql
psql "$DATABASE_URL" -f migrations/reward-engine/05_team_rewards.sql
psql "$DATABASE_URL" -f migrations/reward-engine/06_grant_history.sql
psql "$DATABASE_URL" -f migrations/reward-engine/07_voucher_extension.sql
psql "$DATABASE_URL" -f migrations/reward-engine/08_monthly_levels.sql
psql "$DATABASE_URL" -f migrations/reward-engine/09_level_packages.sql
psql "$DATABASE_URL" -f migrations/reward-engine/10_grant_stacking.sql
psql "$DATABASE_URL" -f migrations/reward-engine/11_exceptional_activities.sql
psql "$DATABASE_URL" -f migrations/reward-engine/12_automatic_issuance.sql
psql "$DATABASE_URL" -f migrations/reward-engine/13_remove_lifetime_milestones.sql
psql "$DATABASE_URL" -f migrations/reward-engine/14_monthly_reports_and_team_cash.sql
```

Run them **in that order**. Part 4 must come after anything that defined a
birthday function before it; the monthly levels must come before the packages
that price them, and both before anything that issues against a grade. Part 13
removes what an older part 12 added, and is written to be correct whether or not
that older part was ever applied.

## What issues automatically, and what still needs a person

This is the line the engine draws, and part 12 is where it is enforced:

| Reward | Who decides the amount | Who issues it |
|---|---|---|
| The grade's package (HP, free sides, meal discount) | The package table | **The rule, automatically** once the month is graded |
| Video milestone | The step table | **The rule, automatically** when the count is recorded |
| Best Creative / Outstanding Contribution | A named admin picks the person and award | Granted when the decision is recorded, with a reason |
| Any adjustment, extra grant, or appreciation | A named admin | The admin, with a reason |
| Team reward (HP, credits, meal, cash) | Prepared from KPIs; approved by a person | The approver |

The distinction is not "automatic is risky". It is **fixed rule versus
judgement**: anything whose amount comes from a table needs no name, and
anything a person chose needs one.

## Why the permanent tier is gone

An earlier draft of this work had a tier you held: a `tier` column, a
`since` date, a movement history, a Hold override, and a rule that a level only
moved after two consecutive months agreed.

That is a rank. What the business asked for is a **grade** — a statement about
one month:

```
  0-19  no standard reward      Starter 20-39      Active 40-59
  Strong Impact 60-79           Exceptional 80-100
```

Somebody can be Exceptional in November and Starter in December, and that is
correct, not a failure to smooth out. So part 8 deletes the tier table, the
history, the anti-flap rule and the Hold/Release functions. Nothing about a
previous month can influence the next one, because there is nowhere for it to
be remembered: the grade lives on `ambassador_monthly_reviews`, one row per
ambassador per month.

## What pays, and when

| Step | Automatic? |
|---|---|
| Fetch the month's sign-ups, orders and participation | **yes** — `hg_ambassador_insights` |
| Score it (30 + 40 + 30) | **yes** on the 1st, 06:00 WAT |
| Grade it | **yes**, from the score |
| Work out what the grade is worth | **yes** — it is prepared, not paid |
| Video milestone HP | admin records the count; the HP is **looked up** |
| Best Creative / Outstanding | admin picks the person; the HP is **looked up** |
| Issue any of it | **no. A named admin approves, every time.** |

The ledger then records it as a commitment when issued and as actual spend when
redeemed, so "promised" and "spent" never get added together by mistake.

Every file here is **re-runnable**: tables and indexes use `IF NOT EXISTS`,
functions use `CREATE OR REPLACE`, triggers are dropped before being recreated,
and nothing drops a table or deletes a row. Verified, not assumed — see below.

## What was actually verified

Against PostgreSQL 16 on a fixture database built to mirror the real column
shapes (profiles, orders, order_items, free_side_*, hp_transactions,
ambassador_*, team_memberships, hg_internal.birthday_celebrations):

- the single file ran **twice** with `ON_ERROR_STOP=1` and no errors on either run;
- **birthdays, every role** — the scan returned 5 due today across `student`,
  `kitchen`, `admin` and `super_admin`, including a profile with **no campus**;
  inactive profiles and people whose birthday is not today stayed out;
- the campus-less celebrant was **processed**, not skipped: 200 HP awarded, the
  receipt written against a resolved campus;
- re-running a celebration returned `replayed` and left **one** HP row — no
  double award;
- a department-less admin's wish went to the **campus team** (2 recipients); a
  student's stayed **department-scoped**;
- the miss check reported every role, and flagged the one genuinely unpaid
  celebrant while the rest read `missing = false`;
- **tier movement** — first evaluation moved immediately; a second month at the
  same tier changed nothing; **one bad month did not demote** (streak 1,
  `watching`); a month with no review row returned `no_review` and **did not
  demote**; a manual override **held** against a measurement that disagreed;
  release returned the ambassador to the ladder with both movements in history,
  each with its reason;
- **the ledger** — the rate read from the setting (0.185 → 100 HP cost 18.50,
  and changing it to 0.20 gave 20.00); a free-side credit recorded as
  `commitment`, its redemption on a real order as `actual` at ingredient cost;
  a **paid** order line was not costed; an **uncosted** free side produced a
  reported gap (4 unpriced units), never a reassuring zero; a meal discount
  recorded ₦4,000 commitment on issue and ₦2,000 actual only when a use was
  spent; re-upserting a credit did not double-count.

## The November seed is separate, and generated

November was discretionary, so it is not a migration: it is built from a roster.

```bash
cp roster.example.csv my-roster.csv     # fill in the real profile ids
python3 build-november-seed.py my-roster.csv > november-2026-seed.sql
```

The generated file contains **no HP value** — each award names a tier key
(`bonus` / `standard` / `entry`) and the amount is read from `system_settings`.
Every ambassador is guarded against a second award, so running it twice pays
once. Review the commented ROSTER block at the top before running it.

## Before running this against the live database

Run `PREFLIGHT-live-review.sql` first. It is read-only — every statement is a
SELECT, and the DO block only selects into local variables — and it answers the
four questions that decide whether this file can be applied safely:

1. Does every function it replaces already exist, and under which signature?
2. Is every table it alters present, and how many rows does each hold?
3. Would any existing row violate a constraint this file adds?
4. Is there anything in the two tables it drops?

The verdict is the last line. `ok` means no blocking condition was found. Any
`STOP` or `REVIEW` is a decision for a person, not something to work around.

It has to run before part 8, which means several columns it cares about do not
exist yet. That is why it uses dynamic SQL rather than plain selects: a SELECT
naming a missing column fails at parse time even inside a CASE, so the first
draft errored on exactly the database it was written to check.

## Known gaps, stated plainly

- **Free-side ingredient costs start empty.** Until items are costed (admin
  screen → `PUT /api/admin/rewards/free-side-costs`), the free-side cost report
  understates real cost. It reports the number of unpriced units rather than
  inventing naira.
- **Two HP sources are tracked, not all of them.** The ledger capture is scoped
  to `birthday` and `ambassador_grant`. Ordinary order-earned HP is a loyalty
  balance, not a reward-programme cost, and mixing them makes both unreadable.
- **Vouchers issued before part 1 still expire on the old 14-day default.** Changing
  the default is not retroactive; that backfill is still owed.
