# Reward & Performance Engine — one file to run

**Short version: open [`reward-engine-complete.sql`](reward-engine-complete.sql),
copy the whole thing, paste it into the Supabase SQL editor, run it once.**

That single file is all eight parts, in order, with nothing left out. Use it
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
| 3 | [`03_tier_movement.sql`](03_tier_movement.sql) | `ambassador_tier_state`, `ambassador_tier_history`, and the evaluation functions: automatic movement, manual hold, release. |
| 4 | [`04_birthdays_for_everyone.sql`](04_birthdays_for_everyone.sql) | Drops the `role = 'student'` filter everywhere, resolves a campus for campus-less profiles, adds the any-role birthday index. |
| 5 | [`05_cost_ledger.sql`](05_cost_ledger.sql) | `hg_reward_expenditure`, ingredient cost on `free_side_items`, four capture triggers, and the cost report. |
| 6 | [`06_team_rewards.sql`](06_team_rewards.sql) | Team rewards: prepare from the team workspace automatically, **a person approves**, and only then is anything issued. A second approval is refused. |
| 7 | [`07_grant_history.sql`](07_grant_history.sql) | Backfills every ambassador grant, voucher and free-side credit already issued, marked `origin = 'seed'`, so past months are not blank. Idempotent. |
| 8 | [`08_voucher_extension.sql`](08_voucher_extension.sql) | The vouchers already issued on the old 14-day default. Extends the still-active ones to `created_at + 60`, once each, logged. **Dry-run first.** |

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
psql "$DATABASE_URL" -f migrations/reward-engine/03_tier_movement.sql
psql "$DATABASE_URL" -f migrations/reward-engine/04_birthdays_for_everyone.sql
psql "$DATABASE_URL" -f migrations/reward-engine/05_cost_ledger.sql
psql "$DATABASE_URL" -f migrations/reward-engine/06_team_rewards.sql
psql "$DATABASE_URL" -f migrations/reward-engine/07_grant_history.sql
psql "$DATABASE_URL" -f migrations/reward-engine/08_voucher_extension.sql
```

Run them **in that order**. Part 3 needs the thresholds part 2 seeds, and part 4
must come after anything that defined a birthday function before it.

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
