# Team workspace — one file to run

**Short version: open [`team-workspace-complete.sql`](team-workspace-complete.sql),
copy the whole thing, paste it into the Supabase SQL editor, run it once.**

That single file is all four parts below, in order, with nothing left out. Use it
unless you have a reason not to: the Supabase editor often runs only the first
statement of a multi-statement paste, and the parts build on each other, so a
partial run leaves a database that looks installed but is not.

The four parts are kept separately for the migration runner and for reading one
piece at a time. They are generated from the dated files in `../` by
`build-complete.py`, which also regenerates the single file — edit a part, run
`python3 build-complete.py`, and the two cannot drift.

| # | File | What it creates |
|---|------|-----------------|
| 1 | [`01_team_workspace.sql`](01_team_workspace.sql) | The core: responsibilities, members, weeks, entries, settings, audit, notices, and `hg_team_workspace` (everything except ticks). |
| 2 | [`02_team_campus_seed_backfill.sql`](02_team_campus_seed_backfill.sql) | Gives every campus a settings row, so a fresh campus is not read-only. |
| 3 | [`03_team_accountability.sql`](03_team_accountability.sql) | Reminders, escalation, nudges: the "who has not logged" half. |
| 4 | [`04_team_daily_checkins.sql`](04_team_daily_checkins.sql) | Ticks: a tap per day, the reason drawer answers, the day-by-day scoreboard, three reminders a day, and the catch-up window. |

These copies are identical to the dated files in `../` — same content with the
timestamp replaced by a step number, so the order is obvious. The originals stay
where the migration runner expects them. `build-complete.py` refreshes the copies
before it builds the single file, so all three always agree.

## Running them

```bash
psql "$DATABASE_URL" -f migrations/team-workspace/01_team_workspace.sql
psql "$DATABASE_URL" -f migrations/team-workspace/02_team_campus_seed_backfill.sql
psql "$DATABASE_URL" -f migrations/team-workspace/03_team_accountability.sql
psql "$DATABASE_URL" -f migrations/team-workspace/04_team_daily_checkins.sql
```

Every file here is **re-runnable**: tables and indexes use `IF NOT EXISTS`,
functions use `CREATE OR REPLACE`, triggers are dropped before being recreated,
and nothing drops a table or deletes a row. Running the set twice is safe.

That is verified, not assumed: each build is run twice against an empty database
with `ON_ERROR_STOP=1`, and any error on either run fails the check. Earlier
versions of these files were reported as clean because `psql` writes errors to
stderr and the check was reading stdout — missing `IF NOT EXISTS` on nine tables
went unnoticed for that reason. Check stderr too.

Or paste all four into the Supabase SQL editor in that order — they are plain
SQL with no meta-commands.

## How tick targets are decided

A member's daily taps come from `team_responsibilities.daily_targets`. Nothing
edits that field directly: a target is a tick when its **Reporting frequency** is
set to "Daily log" in the target editor, and a trigger
(`hg_team_sync_daily_targets`) keeps `daily_targets` in step on every save. Switch
a target back to weekly and its tick row disappears.

Without that trigger, a role edited after part 4 shipped could show a Daily log
target nobody could tick — the field was only ever filled by a one-time backfill.
