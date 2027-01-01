#!/usr/bin/env node
/**
 * Progressive profiling evidence: real screenshots plus a real request-level
 * walk through the flow.
 *
 * Same sandbox constraint as scripts/screenshot-preview.mjs and the same
 * recorded workaround: no system Chrome, no reachable CDN, but npm is reachable
 * and @sparticuz/chromium ships a full Chromium that only lacks NSS/NSPR, which
 * headless screenshotting never exercises.
 *
 * Prerequisites (one time, outside the repo):
 *   mkdir -p /tmp/shot && cd /tmp/shot && npm i @sparticuz/chromium puppeteer-core
 *   python3 scripts/nss-stub.py
 *   node -e "import('@sparticuz/chromium').then(m=>m.default.executablePath())"   # extracts /tmp/chromium
 *
 * Build and serve first:
 *   npm run build && PORT=4180 node scripts/serve-static.mjs
 *
 * Run:
 *   node scripts/progressive-profiling-evidence.mjs            # states + flow
 *   node scripts/progressive-profiling-evidence.mjs --states   # screenshots only
 *   node scripts/progressive-profiling-evidence.mjs --flow     # request checks only
 *
 * The API is stubbed through request interception: no account is created and no
 * order is placed. Screenshots land in docs/evidence/progressive-profiling/.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/tmp/shot/');
const chromium = require('@sparticuz/chromium').default;
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '..', 'docs', 'evidence', 'progressive-profiling');
const ORIGIN = process.env.EVIDENCE_ORIGIN || 'http://127.0.0.1:4180';
const API_HOST = 'holygrills-production.up.railway.app';
const MODE = process.argv.includes('--states')
  ? 'states'
  : process.argv.includes('--flow')
    ? 'flow'
    : process.argv.includes('--reload')
      ? 'reload'
      : 'both';

mkdirSync(OUT, { recursive: true });

const campus = { id: '11111111-1111-4111-8111-111111111111', name: 'FUTA, Akure' };
const departments = [
  { id: 'd1', name: 'Computer Science', faculty: 'School of Computing' },
  { id: 'd2', name: 'Software Engineering', faculty: 'School of Computing' },
  { id: 'd3', name: 'Mechanical Engineering', faculty: 'School of Engineering' },
  { id: 'd4', name: 'Biochemistry', faculty: 'School of Sciences' },
];
const levels = [
  { id: 'l1', name: '100L', value: '100L' },
  { id: 'l2', name: '200L', value: '200L' },
  { id: 'l3', name: '300L', value: '300L' },
];

const blankProfile = () => ({
  role: 'student', campus_id: campus.id, department: null, department_id: null,
  academic_level: null, academic_level_id: null, date_of_birth: null, phone: '+2348012345678',
});

function missingOf(profile) {
  const missing = [];
  if (!profile.department && !profile.department_id) missing.push('department');
  if (!profile.academic_level && !profile.academic_level_id) missing.push('academic_level');
  if (!profile.date_of_birth) missing.push('date_of_birth');
  return missing;
}

const meFor = (profile) => ({
  id: '99999999-9999-4999-8999-999999999999',
  email: 'jane@futa.edu.ng',
  full_name: 'Jane Doe',
  role: 'student',
  campus_id: campus.id,
  referral_code: 'JANE123',
  profile_completed: missingOf(profile).length === 0,
  profile_missing: missingOf(profile),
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

/** One page with the session, the cookie choice and the API stubs installed. */
async function openPage({ signedIn = true, profile = blankProfile(), onRequest = null } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(({ signedIn, campusId }) => {
    // The cookie strip and the promo flyer are first-load prompts; they are not
    // what this evidence is about.
    localStorage.setItem('hg_cookie_consent', JSON.stringify({ necessary: true, analytics: false, at: Date.now() }));
    if (!signedIn) return;
    localStorage.setItem('hg_remember', '1');
    localStorage.setItem('hg_access_token', 'test-token');
    localStorage.setItem('hg_refresh_token', 'test-refresh');
    localStorage.setItem('hg_user_campus_id', campusId);
    localStorage.setItem('hg_campus_id', campusId);
  }, { signedIn, campusId: campus.id });

  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    if (!url.includes(API_HOST)) return req.continue();
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: CORS, body: '' });
    const path = new URL(url).pathname.replace('/api', '');
    const reply = (body, status = 200) => req.respond({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
    if (onRequest && onRequest({ req, path, reply }) === true) return;

    if (path === '/auth/me') return reply(meFor(profile));
    if (path === '/auth/registration-options') return reply({ campuses: [campus], campus_id: campus.id, departments, levels });
    if (path === '/cart') return reply({ items: [], subtotal: 0 });
    if (path === '/storefront/sections') return reply({ sections: [] });
    if (path === '/storefront/banners') return reply({ banners: [] });
    if (path === '/storefront/early-supporters') return reply({ supporters: [] });
    if (path === '/notifications') return reply({ notifications: [] });
    if (path === '/auth/streak') return reply({});
    if (path.startsWith('/leaderboard')) return reply({});
    if (path.startsWith('/orders')) return reply({ orders: [] });
    return reply({});
  });
  return page;
}

const selectInLabel = (label, value) => (page) => page.evaluate((label, value) => {
  const holder = [...document.querySelectorAll('label')].find((l) => (l.textContent || '').toUpperCase().includes(label));
  // The card labels its fields with htmlFor, so follow the id before falling back
  // to a nested <select>. React needs the native setter plus a change event.
  const select = (holder?.htmlFor && document.getElementById(holder.htmlFor))
    || holder?.querySelector('select')
    || holder?.parentElement?.querySelector('select');
  if (!select) throw new Error(`no select for label ${label}`);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  setter.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}, label, value);

const clickText = (text) => (page) => page.evaluate((text) => {
  [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().includes(text))?.click();
}, text);
// The card's action names the next step, so press whatever step action is showing.
const clickStepAction = (page) => page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find((b) => /Continue to|Finish profile/.test(b.textContent || ''));
  button?.click();
});

// ---------------------------------------------------------------- states ----
async function shot(name, path, { signedIn = true, profile = blankProfile(), act = null, wait = 1400 } = {}) {
  const page = await openPage({ signedIn, profile });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e).slice(0, 160)));
  await page.goto(`${ORIGIN}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise((r) => setTimeout(r, wait));
  // The profiling card lives in a dialog now; wait for the prompt's turn.
  const hadDialog = signedIn
    ? await page.waitForSelector('[role="dialog"]', { timeout: 8000 }).then(() => true).catch(() => false)
    : false;
  if (act) { await act(page); await new Promise((r) => setTimeout(r, 500)); }
  // A fixed dialog over a long page composites badly in a full-page capture, so
  // dialog states are shot at viewport size.
  const dialogNow = hadDialog && await page.evaluate(() => !!document.querySelector('[role="dialog"]'));
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: !dialogNow });
  const heading = await page.evaluate(() => document.querySelector('h1,h2')?.textContent?.trim() || '');
  console.log(`  ${name}.png  [${heading}]${problems.length ? `  pageerror: ${problems[0]}` : ''}`);
  await page.close();
}

async function states() {
  const withDepartment = { ...blankProfile(), department: 'Computer Science', department_id: 'd1', faculty: 'School of Computing' };
  const withLevel = { ...withDepartment, academic_level: '300L', academic_level_id: 'l3' };
  const complete = { ...withLevel, date_of_birth: '2004-05-01' };

  await shot('01-signup-stage-one', '/register', { signedIn: false });
  await shot('02-step1-school-and-department', '/dashboard');
  await shot('03-step1-school-then-department', '/dashboard', {
    act: async (page) => {
      await selectInLabel('SCHOOL / FACULTY', 'School of Computing')(page);
      await new Promise((r) => setTimeout(r, 250));
      await selectInLabel('DEPARTMENT', 'd1')(page);
    },
  });
  await shot('04-step2-level', '/dashboard', { profile: withDepartment });
  await shot('05-step3-birthday', '/dashboard', { profile: withLevel });
  await shot('06-dashboard-complete-no-card', '/dashboard', { profile: complete });
  await shot('07-profile-card', '/profile');
  await shot('08-checkout-choice', '/checkout');
  await shot('09-checkout-guest-note', '/checkout', { act: clickText('Continue as guest') });
  await shot('10-checkout-complete-profile', '/checkout', { act: clickText('Complete profile and continue') });
  await shot('12-dashboard-reminder-after-later', '/dashboard', { act: clickText('Later') });
}

// ------------------------------------------------------------------ flow ----
async function flow() {
  const sent = [];
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`); };
  const profile = blankProfile();

  const page = await openPage({
    profile,               // same object the request handler mutates, so /auth/me reflects each save
    onRequest: ({ req, path, reply }) => {
      if (req.method() === 'POST' && path === '/auth/register') {
        sent.push({ what: 'register', body: JSON.parse(req.postData() || '{}') });
        reply({ access_token: 'tok', refresh_token: 'ref', user: { id: meFor(profile).id, role: 'student' } });
        return true;
      }
      if (req.method() === 'PATCH' && path === '/auth/profile') {
        const body = JSON.parse(req.postData() || '{}');
        sent.push({ what: 'profile-patch', body });
        if (body.department) {
          const dept = departments.find((d) => d.name === body.department);
          profile.department = dept.name; profile.department_id = dept.id; profile.faculty = dept.faculty;
        }
        if (body.academic_level) { profile.academic_level = body.academic_level; profile.academic_level_id = 'l3'; }
        if (body.date_of_birth) profile.date_of_birth = body.date_of_birth;
        reply({ message: 'Profile updated' });
        return true;
      }
      return false;
    },
  });
  page.on('pageerror', (e) => failures.push(`pageerror ${String(e).slice(0, 160)}`));

  // 1. Registration: identity only, promotion kept, campus sent.
  await page.goto(`${ORIGIN}/register`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('form button[type="submit"]');
  await page.type('input[autocomplete="name"]', 'Jane Doe');
  await page.type('input[type="email"]', 'jane@futa.edu.ng');
  await page.type('input[type="tel"]', '08012345678');
  const passwords = await page.$$('input[autocomplete="new-password"]');
  await passwords[0].type('Password1!');
  await passwords[1].type('Password1!');
  await page.evaluate(() => [...document.querySelectorAll('form input[type="checkbox"]')].forEach((b) => { if (!b.checked) b.click(); }));
  await page.select('form select', campus.id);
  await page.click('form button[type="submit"]');
  await new Promise((r) => setTimeout(r, 2500));

  const registration = sent.find((s) => s.what === 'register');
  check(!!registration, 'registration POST reached the backend');
  if (registration) {
    const b = registration.body;
    check(!!b.full_name && !!b.email && !!b.phone && !!b.password, 'identity fields are sent');
    check(b.campus_id === campus.id, 'campus is sent with the account');
    check(b.promotional_emails === true, 'the promotion opt-in is still sent');
    check(!('date_of_birth' in b) && !('department' in b) && !('academic_level' in b) && !('department_id' in b), 'no study fields or birthday at signup');
  }
  check(page.url().includes('/dashboard'), 'registration lands on the dashboard');

  // 2. Step one: school, then department, saved alone. The guided tour is the
  // first popup on a new account, so the profiling prompt waits for its turn:
  // skip the tour, then wait for the dialog rather than the page.
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'Skip')?.click();
  });
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('step 1 of 3'), { timeout: 15000 });
  check((await page.evaluate(() => document.querySelectorAll('select').length)) >= 2, 'step one shows the school and the department selects');
  await selectInLabel('SCHOOL / FACULTY', 'School of Computing')(page);
  await new Promise((r) => setTimeout(r, 250));
  await selectInLabel('DEPARTMENT', 'd1')(page);
  await new Promise((r) => setTimeout(r, 250));
  await clickStepAction(page);
  await new Promise((r) => setTimeout(r, 1500));

  // 3. Step two: level. Step three: birthday.
  await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('step 2 of 3'), { timeout: 15000 });
  await selectInLabel('LEVEL', 'l3')(page);
  await clickStepAction(page);
  await new Promise((r) => setTimeout(r, 1500));
  await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('step 3 of 3'), { timeout: 15000 });
  await page.evaluate(() => {
    const input = document.querySelector('input[type="date"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '2004-05-01');   // React listens to the native setter
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 250));
  await clickStepAction(page);
  await new Promise((r) => setTimeout(r, 1800));

  const patches = sent.filter((s) => s.what === 'profile-patch').map((s) => s.body);
  check(patches.length === 3, `three separate profile saves (got ${patches.length})`);
  check(JSON.stringify(patches[0]) === JSON.stringify({ department: 'Computer Science' }), `step 1 sends the department alone -> ${JSON.stringify(patches[0])}`);
  check(JSON.stringify(patches[1]) === JSON.stringify({ academic_level: '300L' }), `step 2 sends the level alone -> ${JSON.stringify(patches[1])}`);
  check(JSON.stringify(patches[2]) === JSON.stringify({ date_of_birth: '2004-05-01' }), `step 3 sends the birthday alone -> ${JSON.stringify(patches[2])}`);
  check(!(await page.evaluate(() => document.body.innerText.toLowerCase().includes('finish your profile'))), 'the card is gone once the profile is complete');

  // A new account opens the guided tour and a toast; clear both so the last
  // frame shows the finished dashboard, not an overlay.
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'Skip')?.click();
  });
  await new Promise((r) => setTimeout(r, 4500));
  await page.screenshot({ path: `${OUT}/11-flow-complete.png`, fullPage: true });
  await page.close();
  if (failures.length) {
    console.error(`\nFAILURES:\n- ${failures.join('\n- ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('\nFLOW OK');
}

// ---------------------------------------------------------------- reload ----
/**
 * The bug this proves is gone: on a page load, the pop-up used to mount for a
 * frame and disappear, because the first paint answered "profile incomplete"
 * before the session had loaded. A screenshot cannot prove the absence of a
 * flash, so this samples the DOM from before the first paint and records whether
 * the dialog ever existed, and when.
 */
async function reload() {
  const complete = { ...blankProfile(), department: 'Computer Science', department_id: 'd1', faculty: 'School of Computing', academic_level: '300L', academic_level_id: 'l3', date_of_birth: '2004-05-01' };
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`); };

  async function watch(path, profile, { reloads = 3, expectPopup }) {
    const page = await openPage({ profile });
    // Runs before any app code: sample the DOM on every mutation and on a rAF
    // loop until `stop`. That is finer-grained than any screenshot.
    await page.evaluateOnNewDocument(() => {
      window.__popupSamples = { seen: 0, firstSeenAt: null, exposedAt: null, stop: false };
      const isPrompt = () => [...document.querySelectorAll('[role="dialog"]')]
        .some((d) => /Finish your profile/i.test(d.textContent || ''));
      const sample = () => {
        if (window.__popupSamples.stop) return;
        if (isPrompt() && !window.__popupSamples.seen) {
          window.__popupSamples.seen = 1;
          window.__popupSamples.firstSeenAt = performance.now();
        }
        requestAnimationFrame(sample);
      };
      const observer = new MutationObserver(() => {
        if (window.__popupSamples.stop) return observer.disconnect();
        sample();
      });
      document.addEventListener('DOMContentLoaded', () => {
        observer.observe(document.body, { childList: true, subtree: true });
        window.__popupSamples.exposedAt = performance.now();
        sample();
      });
    });

    const results = [];
    for (let index = 0; index < reloads; index += 1) {
      if (index === 0) await page.goto(`${ORIGIN}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      else await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      await new Promise((resolve) => setTimeout(resolve, index === 0 ? 1600 : 2600));
      results.push(await page.evaluate(() => {
        const value = { ...window.__popupSamples };
        window.__popupSamples = { seen: 0, firstSeenAt: null, exposedAt: performance.now(), stop: false };
        return value;
      }));
    }

    console.log(`  ${path} complete profile, ${reloads} loads: ${results.map((r) => (r.seen ? `seen at ${Math.round(r.firstSeenAt)}ms` : 'never seen')).join(' | ')}`);
    if (expectPopup) {
      check(results.some((r) => r.seen), `${path}: a blank profile still gets the pop-up (control)`);
    } else {
      check(results.every((r) => !r.seen), `${path}: the pop-up is never mounted on reload with a finished profile`);
    }
    await page.close();
  }

  await watch('/dashboard', complete, { reloads: 3 });
  await watch('/profile', complete, { reloads: 2 });
  await watch('/checkout', complete, { reloads: 2 });
  // Control: the same page with a blank profile must still offer the pop-up, so
  // "never seen" above is the guard working and not the dialog being broken.
  await watch('/dashboard', blankProfile(), { reloads: 1, expectPopup: true });

  // Two frames for the record: the finished dashboard on a reload, and the
  // pop-up that a genuinely incomplete profile still gets.
  const page = await openPage({ profile: complete });
  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise((resolve) => setTimeout(resolve, 2200));
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'Skip')?.click();
  });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await page.screenshot({ path: `${OUT}/13-reload-complete-profile-no-popup.png`, fullPage: false });
  await page.close();

  const control = await openPage({ profile: blankProfile() });
  await control.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise((resolve) => setTimeout(resolve, 2200));
  await control.screenshot({ path: `${OUT}/14-reload-incomplete-profile-popup.png`, fullPage: false });
  await control.close();

  if (failures.length) {
    console.error(`\nFAILURES:\n- ${failures.join('\n- ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('\nRELOAD OK: a finished profile never flashes the pop-up; a blank one still gets it');
}

if (MODE === 'reload') {
  console.log('reload:');
  await reload();
} else {
  if (MODE !== 'flow') { console.log('states:'); await states(); }
  if (MODE !== 'states') { console.log('flow:'); await flow(); }
}
await browser.close();
console.log('evidence ->', OUT);
