import { build } from 'esbuild';
import path from 'node:path';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const root = process.cwd();
// Renders the preview app to markup with no browser: this sandbox has none,
// and an unrendered screen is one that has never been checked.
const out = path.join(root, 'node_modules/.cache/preview-render.mjs');
await build({
  entryPoints: [path.join(root, 'scripts/fixtures/preview-render.tsx')],
  bundle: true, outfile: out, format: 'esm', platform: 'node', jsx: 'automatic',
  logLevel: 'error', absWorkingDir: root,
  // The browser preview swaps these two context modules via a Vite plugin; the
  // SSR render has to swap them the same way or the real header throws.
  alias: {
    '@/lib/HolyGrillContext': path.join(root, 'scripts/fixtures/ctx-holygrill.ts'),
    '@/lib/campusContext': path.join(root, 'scripts/fixtures/ctx-campus.ts'),
    '@': path.join(root, 'src'),
  },
  // esbuild resolves the most specific key, but the plain alias above would
  // also catch these paths; keep them explicit so order is not load-bearing.
  external: ['react', 'react-dom', 'react-dom/server', 'react-router-dom', 'lucide-react', 'framer-motion'],
  define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: 'http://x/api' }) },
});
// The bundle now contains the shipping components, which reach src/lib/utils.ts
// and evaluate `window.self !== window.top` at module scope. ESM evaluates the
// bundle before any statement in the entry can install a shim, so the window has
// to exist here, in the importer, before the dynamic import.
if (typeof globalThis.window === 'undefined') {
  const win = {
    navigator: { userAgent: 'node', language: 'en-GB', languages: ['en-GB'] },
    location: { href: 'http://localhost/preview.html', hash: '', pathname: '/preview.html', search: '' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    innerWidth: 1280, innerHeight: 900, scrollTo() {},
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
  };
  win.self = win;
  win.top = win;
  // localStorage is read at module scope too (remembered sidebar collapse and
  // the small UI preference stores), so it has to exist before the import.
  const mem = {};
  const storage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; },
    clear: () => { for (const k of Object.keys(mem)) delete mem[k]; },
  };
  win.localStorage = storage;
  win.sessionStorage = storage;
  globalThis.localStorage = storage;
  globalThis.sessionStorage = storage;
  globalThis.window = win;
  // framer-motion (used by the real chrome) does DOM instanceof checks during
  // render. Give it inert constructors so those checks answer "no".
  class FakeNode {}
  for (const name of ['Element', 'HTMLElement', 'SVGElement', 'Node', 'HTMLIFrameElement', 'HTMLDivElement']) {
    if (typeof globalThis[name] === 'undefined') {
      globalThis[name] = name === 'Node' ? FakeNode : class extends FakeNode {};
      win[name] = globalThis[name];
    }
  }
  // Node defines navigator as a getter-only global; only fill it in if absent.
  if (typeof globalThis.navigator === 'undefined') globalThis.navigator = win.navigator;
  globalThis.document = {
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {} } }),
    addEventListener() {}, removeEventListener() {},
    documentElement: { style: {} }, head: { appendChild() {} }, body: { appendChild() {} },
    querySelector: () => null, querySelectorAll: () => [],
  };
}

const m = await import(out + '?t=' + Date.now());
let failed = 0;
const check = (name, hay, needle) => {
  const ok = hay.includes(needle);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
};
// What this first mark-up CAN say. Both screens now mount the shipping
// components, and those load their data in `useEffect` — which never runs in a
// static render. So this pass proves the shells, the copy that is not
// data-dependent, and that nothing throws on the way in. Everything that is a
// function of the fixture data is asserted below against the real DOM, where
// the same components have actually loaded.
console.log('--- static markup: the shells render, nothing throws ---');
[['monthly reviews mounts', /Programme month/i.test(m.html)],
 ['rewards mounts', /What it costs/.test(m.html)],
 ['no crash text', !/undefined|NaN/.test(m.html)],
 ['ladder copy removed', !/two matching months/i.test(m.html)],
].forEach(([name, ok]) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); });
console.log('--- the monthly WhatsApp message (the specified template) ---');
['Good morning', 'Your Contribution This Month — November', 'Sign-ups: 14', 'Completed orders: 9',
 'Promotional shares: 11/12', 'Videos: 4', 'Your Performance', 'Score: 100/100',
 'Level: Exceptional', 'Your Rewards', '1,500 HP', '3 free side credits', '₦2,000 meal discount',
 '4 videos created — 1,000 HP', 'Best Creative — 1st', 'Credited automatically',
 'Thank you for carrying the Holy Grills flag', '— Holy Grills']
 .forEach(s => check(s, m.monthly, s));

console.log('--- a month that earned nothing prints no reward block ---');
const nkem = m.monthlyNone;
[['no "Your Rewards" heading', !nkem.includes('Your Rewards')],
 ['no zero-value HP row', !nkem.includes('0 HP')],
 ['no free side row', !nkem.includes('free side credit')],
 ['no meal discount row', !nkem.includes('meal discount')],
 ['says so instead', nkem.includes('no package')],
 ['still carries the score', nkem.includes('Score: 0/100')],
].forEach(([name, ok]) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); });
console.log('--- the weekly message still carries the month ---');
['Month to date (2026-11), measured whole', 'not by adding the weeks together',
 'score 100/100 · Exceptional'].forEach(s => check(s, m.weekly, s));

// ── The things this round changed, checked against the real components ──────
// A is only done if the ladder language is actually gone from the DOM, not
// just from the SQL: the copy was the last place "two matching months" lived.
console.log('--- lifetime milestones are not offered ---');
[['lifetime milestones are not offered', !/lifetime milestone/i.test(m.html) || /withdrawn/i.test(m.html)]]
  .forEach(([name, ok]) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); });

console.log(`\n${m.html.length} chars of static markup, ${failed} static check(s) failed`);

/* ── The loaded screens, in a real DOM ───────────────────────────────────────
 *
 * The static pass above cannot see data: the shipping components load theirs in
 * `useEffect`. So the second half drives the running preview through headless
 * Chromium and asserts against what the panel actually puts on screen. This is
 * the leg that would have caught the month rendering as
 * "/ambassadors/staff/reviews" — a string that only appears once data arrives.
 */
const puppeteer = createRequire('/tmp/shot/')('puppeteer-core');
const CHROME = process.env.PREVIEW_CHROME || '/tmp/chromium';
const LIBS = process.env.PREVIEW_LIBS || '/tmp/nssstub2';
const BASE = process.env.PREVIEW_URL || 'http://127.0.0.1:5199/preview.html';

const chromeAvailable = existsSync(CHROME) && existsSync(LIBS);

// Each entry may name a tab to click first: "not costed" only exists once the
// costs face is open, and a check that never opened it proves nothing.
const domChecks = [
  ['ambassadorreviews', 'monthly reviews', null, [
    ['a real ambassador name', /Adaeze Okonkwo/],
    ['the programme month, not a path', /2026-1\d/],
    ['no endpoint path leaked into the UI', (t) => !t.includes('/ambassadors/')],
    ['sharing completion', /SHARING COMPLETION/i],
    ['the review actions', /Recommend benefit/i],
  ]],
  ['ambassadorpromo', 'promo distribution', null, [
    ['the month\u2019s promo is listed, not the empty state', /1 message/],
    ['the caption is readable', /Holy Grills is on campus/],
    ['the action does not collide with the count', (t) => !/\d message · \d{4}-\d\dNew/.test(t)],
    ['no endpoint path leaked into the UI', (t) => !t.includes('/ambassadors/')],
  ]],
  ['performance', 'rewards & performance', null, [
    ['the grade table names a real grade', /Exceptional/],
    ['every band the admin can pick is named', /Strong Impact/],
    ['the month face is the default', /Ambassador grades/i],
    // The screen opens on `thisMonth()`; the fixtures are one fixed month. If
    // the preview clock is not pinned the input and the data disagree, and the
    // picture looks like a defect that is not in the product.
    ['the month on screen matches the data', /Ambassador grades — November/i],
    ['no undefined or NaN on screen', (t) => !/undefined|NaN/.test(t)],
    ['no endpoint path leaked into the UI', (t) => !t.includes('/ambassadors/')],
    // Cash arrives as its own proposal with no HP on it. A screen that filtered
    // proposals by HP would drop the one row somebody has to pay by hand.
    ['a cash-only proposal is still shown', /Sade Nwosu/],
    ['its amount is on the row', /\u20a66,250 cash/],
    ['the handover note is there', /handed over in person/i],
  ]],
  ['performance', 'rewards & performance', 'What it costs', [
    ['the costs face totals what is owed', /Outstanding/i],
    ['unpriced rows are flagged, not hidden', /not costed/i],
    ['the arithmetic is shown, not implied', /Redeemed/],
    ['no endpoint path leaked into the UI', (t) => !t.includes('/ambassadors/')],
  ]],
];

let domFailed = 0;
if (!chromeAvailable) {
  console.log('\n--- loaded screens SKIPPED: no headless Chromium ---');
  console.log(`    missing ${!existsSync(CHROME) ? CHROME : LIBS} — this is not a pass.`);
} else {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'shell',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-gpu', '--single-process', '--no-zygote'],
    env: { ...process.env, LD_LIBRARY_PATH: LIBS },
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 1000 });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));

  for (const [id, title, tab, checks] of domChecks) {
    console.log(`\n--- loaded screen: ${title}${tab ? ` · ${tab}` : ''} ---`);
    // A hash-only change is not a navigation; the query busts the SPA cache.
    await page.goto(`${BASE}?nav=${id}#${id}`, { waitUntil: 'networkidle0', timeout: 60000 });
    await new Promise((r) => setTimeout(r, 1200));
    if (tab) {
      const clicked = await page.evaluate((label) => {
        const btn = [...document.querySelectorAll('button')]
          .find((b) => b.textContent.trim() === label);
        if (btn) { btn.click(); return true; }
        return false;
      }, tab);
      if (!clicked) { domFailed++; console.log(`FAIL the "${tab}" tab is not on screen`); }
      await new Promise((r) => setTimeout(r, 600));
    }
    const text = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
    for (const [name, test] of checks) {
      const ok = typeof test === 'function' ? test(text) : test.test(text);
      if (!ok) domFailed++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
    }
  }
  await browser.close();
  if (pageErrors.length) {
    domFailed += pageErrors.length;
    console.log('\n--- page errors ---');
    pageErrors.forEach((e) => console.log(`FAIL ${e}`));
  }
}

const total = failed + domFailed;
console.log(`\n${total} check(s) failed (${failed} static, ${domFailed} loaded)`);
if (total) { console.error(`${total} check(s) failed`); process.exit(1); }
console.log('preview renders as expected');
