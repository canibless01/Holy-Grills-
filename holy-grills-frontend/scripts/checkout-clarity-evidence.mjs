#!/usr/bin/env node
/**
 * Checkout clarity evidence: the four fixes, captured on the real build.
 *
 *   1. the profiling pop-up, compact enough to read in one screen
 *   2. the squad picker open by itself on a qualifying cart, with a real answer
 *      when the shopper has no squads yet
 *   3. the squad picker with squads, showing the tag dropdown
 *   4. guest details on a signed-in guest order, prefilled from the account
 *
 * Nothing here creates an order or touches a real account: the API is stubbed
 * through request interception, the same approach as
 * scripts/progressive-profiling-evidence.mjs.
 *
 * Prerequisites (one time, outside the repo):
 *   mkdir -p /tmp/shot && cd /tmp/shot && npm i @sparticuz/chromium puppeteer-core
 *   python3 scripts/nss-stub.py
 *   node -e "import('@sparticuz/chromium').then(m=>m.default.executablePath())"
 *
 * Build and serve first:
 *   npm run build && PORT=4180 node scripts/serve-static.mjs
 *
 * Run:
 *   node scripts/checkout-clarity-evidence.mjs
 *
 * Screenshots land in docs/evidence/checkout-clarity/.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/tmp/shot/');
const chromium = require('@sparticuz/chromium').default;
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '..', 'docs', 'evidence', 'checkout-clarity');
const ORIGIN = process.env.EVIDENCE_ORIGIN || 'http://127.0.0.1:4180';
const API_HOST = 'holygrills-production.up.railway.app';

mkdirSync(OUT, { recursive: true });

const campus = { id: '11111111-1111-4111-8111-111111111111', name: 'FUTA, Akure' };
const userId = '99999999-9999-4999-8999-999999999999';
const gate = { id: '33333333-3333-4333-8333-333333333333', name: 'West Gate', base_fee: 500, is_active: true };
const meals = [
  { id: 'meal-1', name: 'Jollof and chicken', price: 2500 },
  { id: 'meal-2', name: 'Fried rice and turkey', price: 3000 },
  { id: 'meal-3', name: 'Peppered wings', price: 1800 },
  { id: 'meal-4', name: 'Beef suya', price: 2000 },
];
const cartItems = meals.map((meal) => ({
  id: `row-${meal.id}`,
  campus_id: campus.id,
  quantity: 1,
  menu_item_id: meal.id,
  menu_items: { id: meal.id, name: meal.name, price: meal.price, is_available: true },
}));
const subtotal = meals.reduce((sum, meal) => sum + meal.price, 0);

const incompleteProfile = () => ({
  role: 'student', campus_id: campus.id, department: null, department_id: null,
  academic_level: null, academic_level_id: null, date_of_birth: null, phone: '08012345678',
});

const me = (profile) => ({
  id: userId,
  email: 'jane@futa.edu.ng',
  full_name: 'Jane Doe',
  role: 'student',
  campus_id: campus.id,
  phone: '08012345678',
  profile_completed: false,
  profile_missing: ['department', 'academic_level', 'date_of_birth'],
  profile: { ...profile },
  wallet: { balance: 0, currency: 'NGN' },
  tier: null,
  hp_balance: 0,
});

const browser = await puppeteer.launch({
  executablePath: '/tmp/chromium',
  headless: 'shell',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--single-process', '--no-zygote'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/nssstub' },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

const squadsWith = (squads) => (squads.length ? squads : []);

async function openCheckout({ squads = [] } = {}) {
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
  page.on('request', (req) => {
    if (!req.url().includes(API_HOST)) return req.continue();
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: CORS, body: '' });
    const path = new URL(req.url()).pathname.replace('/api', '');
    const reply = (body, status = 200) => req.respond({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

    if (path === '/auth/me') return reply(me(incompleteProfile()));
    if (path === '/campuses') return reply([campus]);
    if (path === '/auth/registration-options') {
      return reply({
        campuses: [campus], campus_id: campus.id,
        departments: [
          { id: 'd1', name: 'Computer Science', faculty: 'School of Computing' },
          { id: 'd2', name: 'Software Engineering', faculty: 'School of Computing' },
          { id: 'd3', name: 'Biochemistry', faculty: 'School of Sciences' },
        ],
        levels: [{ id: 'l1', name: '100L', value: '100L' }, { id: 'l2', name: '200L', value: '200L' }, { id: 'l3', name: '300L', value: '300L' }],
      });
    }
    if (path === '/cart') return reply({ items: cartItems, subtotal });
    if (path === '/wallet') return reply({ balance: 0, hp_balance: 0 });
    // squad_orders is a canonical flag: an empty list would read as "off".
    if (path === '/storefront/feature-flags') {
      return reply([
        { feature_name: 'squad_orders', is_active: true, campus_id: null },
        { feature_name: 'free_side_credits', is_active: false, campus_id: null },
      ]);
    }
    if (path === '/storefront/sections') return reply({ sections: [] });
    if (path === '/storefront/banners') return reply({ banners: [] });
    if (path === '/storefront/early-supporters') return reply({ supporters: [] });
    if (path.startsWith('/free-sides')) return reply({ total_credits: 0, available_sides: [], active_selections: [] });
    if (path === '/auth/addresses') return reply([]);
    if (path === '/delivery/gates') return reply([gate]);
    if (path === '/delivery/hostels') return reply([]);
    if (path === '/delivery/calculate-fee') return reply({ delivery_fee: 500, fee: 500, gate });
    if (path.startsWith('/orders/reward-options')) return reply({ delivery: [], hp: [] });
    if (path === '/orders/quote') {
      return reply({ subtotal, delivery_fee: 500, total_amount: subtotal + 500, squad_discount: 0, available_delivery_rewards: [], available_hp_rewards: [] });
    }
    // The squad section asks for the shopper's squads. Empty is the case that
    // used to render nothing at all; two squads is the normal picker.
    if (path === '/squads') return reply(squadsWith(squads));
    if (path.startsWith('/squads/')) return reply({ roster: [] });
    if (path === '/notifications') return reply({ notifications: [], unread_count: 0 });
    if (path.includes('window-status') || path.includes('capacity')) return reply({ is_open: true, remaining: 50 });
    if (path.startsWith('/orders')) return reply({ orders: [] });
    return reply({});
  });
  return page;
}

const clickText = (text) => (page) => page.evaluate((text) => {
  const target = [...document.querySelectorAll('button, a')]
    .find((el) => (el.textContent || '').trim().toLowerCase().includes(text.toLowerCase()));
  target?.click();
}, text);

const textOnPage = (page) => page.evaluate(() => document.body.innerText);

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
};

/** Scroll the element that contains `text` into view, then shoot the viewport. */
async function shotAround(name, page, text) {
  await page.evaluate((text) => {
    const node = [...document.querySelectorAll('section, div')]
      .find((el) => (el.textContent || '').includes(text) && el.getBoundingClientRect().height < 900);
    node?.scrollIntoView({ block: 'start' });
  }, text);
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`  ${name}.png`);
}

// 1. The compact pop-up -------------------------------------------------------
{
  const page = await openCheckout();
  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 600));
  const box = await page.evaluate(() => {
    const card = document.querySelector('[role="dialog"] section');
    const rect = card?.getBoundingClientRect();
    return rect ? { height: Math.round(rect.height), viewport: window.innerHeight } : null;
  });
  check(!!box, 'the profiling pop-up renders over the dashboard');
  check(box && box.height <= 640, `the pop-up fits a phone screen (${box?.height}px of ${box?.viewport}px)`);
  const dialogText = await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText || '');
  check(/STEP 1 OF 3/i.test(dialogText), 'the compact header still names the step');
  check(!/Each answer saves on its own/.test(dialogText), 'the trailing sales line is gone');
  await page.screenshot({ path: `${OUT}/01-profile-popup-compact.png` });
  console.log('  01-profile-popup-compact.png');
  await page.close();
}

// 1b. The checkout choice pop-up, same compact frame -------------------------
{
  const page = await openCheckout();
  await page.goto(`${ORIGIN}/checkout`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 600));
  const box = await page.evaluate(() => {
    const card = document.querySelector('[role="dialog"] section');
    const rect = card?.getBoundingClientRect();
    return rect ? { height: Math.round(rect.height) } : null;
  });
  check(box && box.height <= 480, `the complete-or-guest choice fits in half a phone screen (${box?.height}px)`);
  await page.screenshot({ path: `${OUT}/02-checkout-choice-compact.png` });
  console.log('  02-checkout-choice-compact.png');
  await page.close();
}

// 2. Squad picker, qualifying cart, no squads yet ----------------------------
{
  const page = await openCheckout({ squads: [] });
  await page.goto(`${ORIGIN}/checkout`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await clickText('Not now')(page);
  await new Promise((r) => setTimeout(r, 800));
  const body = await textOnPage(page);
  check(/Ready — 4 items, 3-6 allowed/.test(body), 'the squad bar states the count and the allowed range');
  check(/not in a squad yet/.test(body), 'a qualifying cart with no squads says so instead of showing a blank gap');
  check(/Create a squad/.test(body), 'and offers the way to make one');
  await shotAround('03-squad-open-empty-state', page, 'Squad Order');
  await page.close();
}

// 3. Squad picker with squads ------------------------------------------------
{
  const page = await openCheckout({
    squads: [
      { id: 'squad-1', name: 'Thursday Crew', member_count: 4 },
      { id: 'squad-2', name: 'Block C Boys', member_count: 3 },
    ],
  });
  await page.goto(`${ORIGIN}/checkout`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await clickText('Not now')(page);
  await page.waitForFunction(
    () => [...document.querySelectorAll('select')].some((s) => (s.textContent || '').includes('Thursday Crew')),
    { timeout: 10000 },
  ).catch(() => {});
  const options = await page.evaluate(() => {
    const select = [...document.querySelectorAll('select')].find((s) => (s.textContent || '').includes('Thursday Crew'));
    return select ? [...select.options].map((o) => o.textContent) : [];
  });
  check(options.includes('Thursday Crew') && options.includes('Block C Boys'), 'the squad dropdown lists the shopper’s squads without a tap');
  await shotAround('04-squad-picker-open', page, 'Squad Order');
  await page.close();
}

// 4. Guest details, prefilled from the account -------------------------------
{
  const page = await openCheckout();
  await page.goto(`${ORIGIN}/checkout`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await clickText('Continue as guest')(page);
  await new Promise((r) => setTimeout(r, 700));
  const fields = await page.evaluate(() => ({
    name: document.querySelector('input[autocomplete="name"]')?.value,
    phone: document.querySelector('input[autocomplete="tel"]')?.value,
    email: document.querySelector('input[autocomplete="email"]')?.value,
    heading: [...document.querySelectorAll('h3')].map((h) => h.textContent).join(' | '),
  }));
  check(fields.name === 'Jane Doe', `the guest name is prefilled from the account (${fields.name || 'empty'})`);
  check(fields.email === 'jane@futa.edu.ng', `the guest email is prefilled from the account (${fields.email || 'empty'})`);
  check(!!fields.phone, `the guest phone is prefilled from the account (${fields.phone || 'empty'})`);
  check(/for this guest order/i.test(fields.heading), 'the card says these details are for this guest order');
  await shotAround('05-guest-details-prefilled', page, 'guest order');
  await page.close();
}

await browser.close();
console.log(`evidence -> ${OUT}`);
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log('\nCHECKS OK');
}
