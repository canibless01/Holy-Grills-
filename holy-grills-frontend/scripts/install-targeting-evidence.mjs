#!/usr/bin/env node
/**
 * install-targeting evidence: the same chip, three devices.
 *
 *   node scripts/install-targeting-evidence.mjs
 *
 * Screens land in docs/evidence/install-targeting/:
 *   01-android-chip.png            the profile row on an Android user agent
 *   02-android-sidebar.png         the same chip in the account sidebar
 *   03-android-download-page.png   where that chip goes: /android
 *   04-android-help-sheet.png      the sheet the streak "How to install" opens
 *   05-ios-chip.png                the profile row on an iPhone
 *   06-ios-home-screen-sheet.png   what that chip opens: Add to Home Screen
 *   07-desktop-help-sheet.png      a desktop browser, for comparison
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
const OUT = join(root, '..', 'docs', 'evidence', 'install-targeting');
const ORIGIN = process.env.EVIDENCE_ORIGIN || 'http://127.0.0.1:4180';
const API_HOST = 'holygrills-production.up.railway.app';

const UA = {
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  desktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

mkdirSync(OUT, { recursive: true });

const campus = { id: '11111111-1111-4111-8111-111111111111', name: 'FUTA, Akure' };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': '*',
};
const me = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'jane@example.com',
  full_name: 'Jane Doe',
  role: 'student',
  campus_id: campus.id,
  phone: '08031234567',
  profile_completed: true,
  profile_missing: [],
  profile: {
    role: 'student', campus_id: campus.id, department: 'Computer Science', department_id: 'd1',
    faculty: 'School of Computing', academic_level: '300L', academic_level_id: 'l3',
    date_of_birth: '2004-05-01', phone: '08031234567',
  },
  wallet: { balance: 1200, currency: 'NGN' },
  tier: null,
  hp_balance: 4200,
};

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

async function open(path, userAgent) {
  const page = await browser.newPage();
  await page.setUserAgent(userAgent);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
    if (requestPath === '/auth/registration-options') return reply({ campuses: [campus], campus_id: campus.id, departments: [], levels: [] });
    if (requestPath === '/auth/addresses') return reply([]);
    if (requestPath === '/hp/balance' || requestPath === '/hp') return reply({ hp_balance: 4200, hp_earned_120day: 4200 });
    if (requestPath === '/hp/ledger') return reply({ entries: [] });
    if (requestPath === '/hp/tiers') return reply([]);
    if (requestPath === '/streak') return reply({});
    if (requestPath === '/notifications') return reply({ notifications: [], unread_count: 0 });
    if (requestPath === '/cart') return reply({ items: [], subtotal: 0 });
    return reply({});
  });

  await page.goto(`${ORIGIN}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('text/Get the app, text/Install', { timeout: 15000 }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 1800));
  return page;
}

const chipText = (page) => page.evaluate(() => {
  const nodes = [...document.querySelectorAll('a, button')];
  const chip = nodes.find((el) => /^(Get the app|Install)$/.test((el.textContent || '').trim()));
  return chip ? chip.textContent.trim() : '';
});

// 1. Android ----------------------------------------------------------------
{
  const page = await open('/profile', UA.android);
  const label = await chipText(page);
  check(label === 'Get the app', `Android is offered the app, and the chip says so (${label || 'nothing'})`);
  await page.evaluate(() => {
    [...document.querySelectorAll('a, button')].find((el) => (el.textContent || '').trim() === 'Get the app')?.scrollIntoView({ block: 'center' });
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  await page.screenshot({ path: `${OUT}/01-android-chip.png` });

  // The sidebar renders the same component, so it says the same thing.
  await page.evaluate(() => {
    document.querySelector('[aria-label="Your account"]')?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 900));
  const sidebarLabel = await page.evaluate(() => {
    const drawer = document.querySelector('.fixed.inset-0.z-\\[60\\]') || document.body;
    const chip = [...drawer.querySelectorAll('a, button')].find((el) => /^(Get the app|Install)$/.test((el.textContent || '').trim()));
    return chip ? chip.textContent.trim() : '';
  });
  check(sidebarLabel === 'Get the app', `the sidebar chip says the same thing (${sidebarLabel || 'nothing'})`);
  await page.screenshot({ path: `${OUT}/02-android-sidebar.png` });
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '') === 'Your account')?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 500));

  await page.evaluate(() => {
    [...document.querySelectorAll('a, button')].find((el) => (el.textContent || '').trim() === 'Get the app')?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const url = new URL(page.url());
  check(url.pathname === '/android', `tapping it lands on the download page (${url.pathname})`);
  await page.screenshot({ path: `${OUT}/03-android-download-page.png` });
  await page.close();
}

// 2. Android help sheet (the streak "How to install" path) ------------------
{
  const page = await open('/profile', UA.android);
  await page.evaluate(() => window.dispatchEvent(new Event('hg:install-help')));
  await new Promise((resolve) => setTimeout(resolve, 900));
  const text = await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText || '');
  check(/Holy Grills for Android/.test(text), 'the Android help sheet is about the Android app');
  check(/Open the download page/.test(text), 'and it has the download page');
  await page.screenshot({ path: `${OUT}/04-android-help-sheet.png` });
  await page.close();
}

// 3. iPhone -----------------------------------------------------------------
{
  const page = await open('/profile', UA.ios);
  const label = await chipText(page);
  check(label === 'Install', `iPhone gets the install ask, worded for the home screen (${label || 'nothing'})`);
  await page.evaluate(() => {
    [...document.querySelectorAll('a, button')].find((el) => (el.textContent || '').trim() === 'Install')?.scrollIntoView({ block: 'center' });
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  await page.screenshot({ path: `${OUT}/05-ios-chip.png` });
  await page.evaluate(() => {
    [...document.querySelectorAll('a, button')].find((el) => (el.textContent || '').trim() === 'Install')?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const text = await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText || '');
  check(/Add to Home Screen/i.test(text), 'tapping it opens the Add to Home Screen steps');
  check(/In Safari, tap Share/.test(text), 'with the Share step first');
  await page.screenshot({ path: `${OUT}/06-ios-home-screen-sheet.png` });
  await page.close();
}

// 4. Desktop ----------------------------------------------------------------
{
  const page = await open('/profile', UA.desktop);
  const label = await chipText(page);
  check(label === 'Install', `desktop still sees a plain Install (${label || 'nothing'})`);
  await page.evaluate(() => window.dispatchEvent(new Event('hg:install-help')));
  await new Promise((resolve) => setTimeout(resolve, 900));
  const text = await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText || '');
  check(/browser menu/i.test(text), 'and the browser-menu help, not the Android download');
  check(!/Holy Grills for Android/.test(text), 'desktop is not sent to the APK');
  await page.screenshot({ path: `${OUT}/07-desktop-help-sheet.png` });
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
