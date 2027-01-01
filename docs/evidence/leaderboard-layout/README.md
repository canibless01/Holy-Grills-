# Rewards leaderboard: the header, without the second control

Captured from the real build at phone width (390 × 844 @2x) by
`scripts/leaderboard-layout-evidence.mjs`. The API is stubbed.

| Shot | What it shows |
| --- | --- |
| `01-rewards-leaderboard-no-prizes-pill.png` | The Leaderboard tab inside Rewards. The header now carries only the weekly reset countdown ("Resets in 3d 3h"); the "Prizes" pill and the "How Prizes Work" sheet it opened are gone. |

## Why it was removed

The pill sat next to the countdown as a second control of equal weight, and it
opened a four-row sheet that repeated what the page already says: the pink prize
badge on each rank, the podium, and the tab's own subtitle. Nothing was learned
from the sheet, and it made the tab look like it had two things to do.

What stayed, because it does the work: the reset countdown, the per-rank prize
badge (`LeaderboardPrizeBadge`, still behind the `leaderboard_prizes` flag), the
podium and the list.

Guard: `npm run test:leaderboard-layout` (9 checks, part of `npm run build`).
