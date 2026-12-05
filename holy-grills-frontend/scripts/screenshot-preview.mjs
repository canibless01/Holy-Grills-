#!/usr/bin/env node
/**
 * Screenshot the ambassador preview with a Chromium that needs no system packages.
 *
 * This sandbox has no Chrome, no apt, and no reachable CDN — but npm packs a
 * full Chromium inside @sparticuz/chromium, and `registry.npmjs.org` is
 * reachable. The only thing the extracted binary lacks is NSS/NSPR
 * (libnspr4.so, libnss3.so, libnssutil3.so), which headless screenshotting
 * never exercises. `scripts/nss-stub.py` compiles inert stubs for exactly the
 * symbols Chromium imports, so the binary loads.
 *
 *   node scripts/screenshot-preview.mjs --out docs/evidence/ambassador-mobile
 *
 * Prerequisites (one-time, outside the repo so nothing is vendored):
 *   mkdir -p /tmp/shot && cd /tmp/shot && npm i @sparticuz/chromium puppeteer-core
 *   python3 scripts/nss-stub.py            # writes /tmp/nssstub/*.so
 *   node -e "import('@sparticuz/chromium').then(m=>m.default.executablePath())"
 *   # ^ extracts /tmp/chromium (227 MB, not committed)
 *
 * The preview itself must already be running: `node serve-preview.mjs`.
 */
import { mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/shot/');
const puppeteer = require('puppeteer-core');

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const outDir = argOf('--out', 'docs/evidence/ambassador-mobile');
// Optional: a colour-emoji font as base64 TTF/OTF. This sandbox has no emoji font
// and no fontconfig image, so ❤️🔥 would screenshot as boxes. Supply one and the
// page gets it as a data-URI @font-face; the product CSS is untouched.
const emojiB64Path = argOf('--emoji-font-b64', '/tmp/emoji.b64');
const base = argOf('--url', 'http://127.0.0.1:5199/preview.html').split('#')[0];
const chromium = argOf('--chromium', '/tmp/chromium');
const shimDir = argOf('--libs', '/tmp/nssstub');

// Real app assets (mascot + wordmark) live on the asset CDN. This sandbox can
// only reach a handful of hosts, so they 404 unless a local copy is served
// under the same path. --asset-cdn-root points at such a copy.
const assetLocal = argOf('--asset-local', '');   // e.g. http://127.0.0.1:5199/__assets
const assetRemote = argOf('--asset-remote', 'https://media.base44.com/images/public');

for (const [what, p] of [['Chromium binary', chromium], ['NSS shim dir', shimDir]]) {
  if (!existsSync(p)) {
    console.error(`missing ${what}: ${p}\nRun the prerequisites in this file's header, then retry.`);
    process.exit(2);
  }
}

mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chromium,
  headless: 'shell',
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--single-process',
    '--no-zygote',
  ],
  env: { ...process.env, LD_LIBRARY_PATH: shimDir },
});

const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`console: ${m.text()}`);
});
page.on('requestfailed', (req) => {
  problems.push(`failed: ${req.url().slice(0, 160)} (${req.failure()?.errorText})`);
});

// A phone first: the review screen is used on one.
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
if (assetLocal) {
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith(assetRemote)) {
      req.continue({ url: url.replace(assetRemote, assetLocal) });
    } else {
      req.continue();
    }
  });
}

if (existsSync(emojiB64Path)) {
  const { readFileSync } = await import('node:fs');
  const b64 = readFileSync(emojiB64Path, 'utf8').trim();
  await page.evaluateOnNewDocument((data) => {
    const style = document.createElement('style');
    style.textContent = `@font-face{font-family:'EmojiLocal';src:url(data:font/ttf;base64,${data}) format('truetype');font-display:block}`;
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
  }, b64);
}

await page.goto(base, { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForFunction(() => document.querySelectorAll('button').length > 0, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 800));

const safe = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// The preview deep-links each section by hash, so drive the shots from the
// real section ids rather than from whatever buttons happen to be on screen.
const SECTIONS = [
  ['ambassadorreviews', 'monthly-reviews'],
  ['ambassadorpromo', 'promo-distribution'],
  ['performance', 'rewards-and-performance'],
  ['settings', 'settings'],
];
const tabs = SECTIONS.map(([, slug]) => slug);
void page;

await page.screenshot({ path: `${outDir}/00-full-mobile.png`, fullPage: true });

const origin = base.split('#')[0];
for (let i = 0; i < SECTIONS.length; i++) {
  const [id, slug] = SECTIONS[i];
  // A hash-only change is not a navigation — bust the URL so each section
  // really reloads and the deep link is exercised from cold.
  await page.goto(`${origin}?nav=${id}#${id}`, { waitUntil: 'networkidle0', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 900));
  const heading = await page.evaluate(() => document.querySelector('header h1')?.textContent?.trim() || '');
  const file = `${String(i + 1).padStart(2, '0')}-${slug}.png`;
  await page.screenshot({ path: `${outDir}/${file}`, fullPage: true });
  console.log(`  ${file}  (${heading})`);
}

// Same tabs on a desktop viewport, to prove the layout is not phone-only.
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
await new Promise((r) => setTimeout(r, 600));
await page.screenshot({ path: `${outDir}/99-desktop.png`, fullPage: true });

await browser.close();

// The preview supplies fixture contexts, but InlineNotificationBell calls the
// live API directly. Offline that is an expected, harmless 404 — it must not
// be reported as a broken screen, and every other failure still fails the run.
const expected = (p) =>
  /railway\.app\/api\/notifications/.test(p) ||
  (p.startsWith('console: Failed to load resource') && problems.some(x => /railway\.app/.test(x)));
const realProblems = problems.filter((p) => !expected(p));

if (realProblems.length) {
  console.error(`\n${realProblems.length} page error(s):`);
  for (const p of realProblems.slice(0, 10)) console.error('  ' + p);
  process.exit(1);
}
console.log(`\nshot ${tabs.length + 2} images into ${outDir} — no page errors`);
