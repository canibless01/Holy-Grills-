/**
 * test-leaderboard-layout - the leaderboard header carries one thing.
 * ==================================================================
 * The leaderboard lives inside Rewards as its own tab, and it arrived with a
 * "Prizes" pill that opened a "How Prizes Work" sheet. Next to the reset
 * countdown it read as a second control of equal weight, and the sheet repeated
 * what the rank badges already say row by row. The pill and the sheet are gone,
 * so the tab matches the rest of Rewards: a countdown, a podium, the list.
 *
 * This gate keeps them gone, and keeps what was doing the real work: the reset
 * countdown, the per-rank prize badge, and the feature flag that turns those
 * badges on and off.
 *
 * Run: `npm run test:leaderboard-layout` (part of `npm run build`).
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) throw new Error(message);
};

const leaderboard = read('src/pages/Leaderboard.tsx');
const rewards = read('src/pages/Rewards.tsx');

// 1. The pill and the sheet are gone --------------------------------------
ok(!/How Prizes Work/.test(leaderboard), 'the "How Prizes Work" sheet is not in the leaderboard');
ok(!/setShowPrizesModal/.test(leaderboard), 'no state is left behind for the removed sheet');
ok(!/>\s*Prizes\s*</.test(leaderboard), 'the Prizes pill is gone from the header');
ok(!/ModalPortal/.test(leaderboard), 'the leaderboard no longer imports a portal it does not use');

// 2. What was doing the work stays ----------------------------------------
ok(/Resets in \{countdown\.days\}d \{countdown\.hours\}h/.test(leaderboard),
  'the weekly reset countdown is still the header action');
ok(/<LeaderboardPrizeBadge rank=\{entry\.rank\} \/>/.test(leaderboard),
  'each rank still shows its prize badge, which is what said how prizes work');
ok(/isFeatureEnabled\('leaderboard_prizes', true\)/.test(leaderboard),
  'the admin flag still decides whether those badges show');

// 3. The tab is the leaderboard, and the header is not doubled -------------
ok(/<Leaderboard embedded \/>/.test(rewards), 'Rewards renders the leaderboard in the leaderboard tab');
ok(!/title="Leaderboard"[\s\S]{0,200}Prizes/.test(leaderboard), 'no second header control follows the title');

console.log(`PASS: the leaderboard tab is a countdown, a podium and a list, with no second prizes control (${checks} checks)`);
