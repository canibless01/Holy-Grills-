"""Concatenate the four team-workspace parts into team-workspace-complete.sql.

Run from this directory after editing any part:  python3 build-complete.py
The parts are copies of the dated migrations; this script refreshes those
copies first so the single file can never drift from them.
"""
import pathlib, shutil, sys

SRC = pathlib.Path(__file__).resolve().parent
MIG = SRC.parent
PARTS = [
    ('20261127203322_team_workspace.sql', '01_team_workspace.sql', 'PART 1 of 5  —  The core workspace',
     'Responsibilities, members, weeks, entries, settings, audit, notices, and the\n-- hg_team_workspace function. Nothing here depends on the parts below.'),
    ('20261128051200_team_campus_seed_backfill.sql', '02_team_campus_seed_backfill.sql', 'PART 2 of 5  —  A settings row for every campus',
     'Without this a campus with no settings row reads as read-only. Safe to re-run.'),
    ('20261128090000_team_accountability.sql', '03_team_accountability.sql', 'PART 3 of 5  —  Reminders, escalation, nudges',
     'The "who has not logged" half: due candidates, the notice queue, and escalation.'),
    ('20261128120000_team_daily_checkins.sql', '04_team_daily_checkins.sql', 'PART 4 of 5  —  Daily ticks',
     'A tap per day, the reason drawer answers, the day-by-day scoreboard, three\n-- reminders a day, and the catch-up window. Replaces some functions from part 3.'),
    ('20261129_team_alarms.sql', '05_team_alarms.sql', 'PART 5 of 5  —  The daily alarm',
     'One reminder a day at a time the member picks, separate from the three team\n-- notifications that ask whether the work got done.'),
]

for source, copy, *_ in PARTS:
    shutil.copyfile(MIG / source, SRC / copy)

head = (SRC / 'header.txt').read_text()
blocks = []
for _, copy, title, note in PARTS:
    body = (SRC / copy).read_text().rstrip('\n')
    blocks.append(
        '-- ╔══════════════════════════════════════════════════════════════════════════╗\n'
        f'-- ║  {title:<72}║\n'
        '-- ╚══════════════════════════════════════════════════════════════════════════╝\n'
        f'-- {note}\n'
        f'-- Source: migrations/team-workspace/{copy}\n\n'
        f'{body}\n\n')

out = SRC / 'team-workspace-complete.sql'
out.write_text(head + ''.join(blocks))
print(f'wrote {out.name}: {out.stat().st_size} bytes, {len(blocks)} parts')
