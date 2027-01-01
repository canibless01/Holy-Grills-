#!/usr/bin/env node
/**
 * leaderboard-layout evidence: the Rewards leaderboard tab, header and all.
 *
 *   node scripts/leaderboard-layout-evidence.mjs
 *
 * One screenshot lands in docs/evidence/leaderboard-layout/:
 *   01-rewards-leaderboard-no-prizes-pill.png
 *
 * The API is stubbed through request interception, so no account is touched.
 * Build and serve first: npm run build && PORT=4180 node scripts/serve-static.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/tmp/shot/');
const chromium = require('@sparticuz/chromium').default;
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '..', 'docs', 'evidence', 'leaderboard-layout');
const ORIGIN = process.env.EVIDENCE_ORIGIN || 'http://127.0.0.1:4180';
const API_HOST = 'holygrills-production.up.railway.app';

mkdirSync(OUT, { recursive: true });

const campus = { id: '11111111-1111-4111-8111-111111111111', name: 'FUTA, Akure' };
const userId = '99999999-9999-4999-8999-999999999999';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

const profile = {
  role: 'student', campus_id: campus.id, department: 'Computer Science', department_id: 'd1',
  faculty: 'School of Computing', academic_level: '300L', academic_level_id: 'l3',
  date_of_birth: '2004-05-01', phone: '08012345678',
};

const me = {
  id: userId,
  email: 'jane@example.com',
  full_name: 'Jane Doe',
  role: 'student',
  campus_id: campus.id,
  phone: '08012345678',
  profile_completed: true,
  profile_missing: [],
  profile,
  wallet: { balance: 1200, currency: 'NGN' },
  tier: null,
  hp_balance: 4200,
};

const names = ['Nkem A.', 'Tunde O.', 'Jane Doe', 'Bisi K.', 'Chidi E.', 'Ada N.', 'Femi L.'];
const rankings = names.map((name, index) => ({
  rank: index + 1,
  user_id: index === 2 ? userId : `user-${index}`,
  full_name: name,
  hp_total: 5200 - index * 380,
  tier_slug: ['legend', 'griller', 'griller', 'spark', 'spark', 'spark', 'spark'][index],
  streak_days: 12 - index,
}));

const browser = await puppeteer.launch({
  executablePath: '/tmp/chromium',
  headless: 'shell',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--single-process', '--no-zygote'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/nssstub' },
});

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
};

const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(({ campusId }) => {
  localStorage.setItem('hg_cookie_consent', JSON.stringify({ necessary: true, analytics: false, at: Date.now() }));
  localStorage.setItem('hg_remember', '1');
  localStorage.setItem('hg_access_token', 'test-token');
  localStorage.setItem('hg_refresh_token', 'test-refresh');
  localStorage.setItem('hg_user_campus_id', campusId);
  localStorage.setItem('hg_campus_id', campusId);
}, { campusId: campus.id });

await page.setRequestInterception(true);
page.on('request', (request) => {
  if (!request.url().includes(API_HOST)) return request.continue();
  if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: CORS, body: '' });
  const requestPath = new URL(request.url()).pathname.replace('/api', '');
  const reply = (body, status = 200) => request.respond({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

  if (requestPath === '/auth/me') return reply(me);
  if (requestPath === '/campuses') return reply([campus]);
  if (requestPath === '/leaderboard') return reply({ rankings, period_type: 'weekly' });
  if (requestPath === '/leaderboard/my-rank') return reply({ rank_entry: rankings[2] });
  if (requestPath === '/leaderboard/squad') return reply({ rankings: [] });
  if (requestPath === '/leaderboard/hall-of-fame' || requestPath === '/leaderboard/hall-of-fame/inductees') return reply({ inductees: [] });
  if (requestPath === '/hp/tiers') return reply([]);
  if (requestPath === '/hp/exclusive-spin' || requestPath === '/hp/exclusive-spin/status') return reply({ total_spins: 0 });
  if (requestPath.startsWith('/storefront/feature-flags')) return reply([]);
  if (requestPath === '/notifications') return reply({ notifications: [], unread_count: 0 });
  if (requestPath === '/cart') return reply({ items: [], subtotal: 0 });
  return reply({});
});

await page.goto(`${ORIGIN}/rewards?tab=leaderboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((resolve) => setTimeout(resolve, 2500));

// The reset countdown belongs to the weekly board; the tab opens on the month.
await page.evaluate(() => {
  [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'This Week')?.click();
});
await new Promise((resolve) => setTimeout(resolve, 1200));

const state = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim());
  const body = document.body.innerText;
  return {
    prizesPill: buttons.some((label) => label === 'Prizes'),
    howPrizes: /How Prizes Work/.test(body),
    countdown: /Resets in \d+d \d+h/.test(body),
    podium: /Nkem A\./.test(body),
  };
});

check(!state.prizesPill, 'the header has no Prizes pill');
check(!state.howPrizes, 'the "How Prizes Work" sheet is gone');
check(state.countdown, 'the weekly reset countdown is still the header action');
check(state.podium, 'the leaderboard itself still renders');

await page.screenshot({ path: `${OUT}/01-rewards-leaderboard-no-prizes-pill.png` });
console.log('  01-rewards-leaderboard-no-prizes-pill.png');

await browser.close();
console.log(`evidence -> ${OUT}`);
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log('\nCHECKS OK');
}
