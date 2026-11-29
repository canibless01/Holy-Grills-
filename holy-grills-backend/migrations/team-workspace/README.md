# Team workspace — the four files to run, in this order

Everything the team workspace needs, in one folder so you can copy it in one go
instead of hunting through `migrations/` (164 files deep).

| # | File | What it creates |
|---|------|-----------------|
| 1 | [`01_team_workspace.sql`](01_team_workspace.sql) | The core: responsibilities, members, weeks, entries, settings, audit, notices, and `hg_team_workspace` (everything except ticks). |
| 2 | [`02_team_campus_seed_backfill.sql`](02_team_campus_seed_backfill.sql) | Gives every campus a settings row, so a fresh campus is not read-only. |
| 3 | [`03_team_accountability.sql`](03_team_accountability.sql) | Reminders, escalation, nudges: the "who has not logged" half. |
| 4 | [`04_team_daily_checkins.sql`](04_team_daily_checkins.sql) | Ticks: a tap per day, the reason drawer answers, the day-by-day scoreboard, three reminders a day, and the catch-up window. |

These are byte-identical copies of the files in `../` — same names with the
timestamp replaced by a step number, so the order is obvious. The originals stay
where the migration runner expects them.

## Running them

```bash
psql "$DATABASE_URL" -f migrations/team-workspace/01_team_workspace.sql
psql "$DATABASE_URL" -f migrations/team-workspace/02_team_campus_seed_backfill.sql
psql "$DATABASE_URL" -f migrations/team-workspace/03_team_accountability.sql
psql "$DATABASE_URL" -f migrations/team-workspace/04_team_daily_checkins.sql
```

All four are **re-runnable**: they add columns with `IF NOT EXISTS`, replace
functions with `CREATE OR REPLACE`, and never drop data. Running the set twice is
safe and is tested on PostgreSQL 16.

Or paste all four into the Supabase SQL editor in that order — they are plain
SQL with no meta-commands.
