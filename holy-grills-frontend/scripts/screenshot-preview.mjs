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
const base = argOf('--url', 'http://127.0.0.1:5199/preview.html');
const chromium = argOf('--chromium', '/tmp/chromium');
const shimDir = argOf('--libs', '/tmp/nssstub');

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

// A phone first: the review screen is used on one.
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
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
const tabs = await page.evaluate(() =>
  Array.from(document.querySelectorAll('button'))
    .map((b) => b.innerText.trim())
    .filter((t) => /review|weekly|monthly|ledger|reward|report|ambassador/i.test(t))
);

await page.screenshot({ path: `${outDir}/00-full-mobile.png`, fullPage: true });

for (let i = 0; i < tabs.length; i++) {
  const label = tabs[i];
  const hit = await page.evaluate((l) => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => x.innerText.trim() === l);
    if (!b) return false;
    b.click();
    return true;
  }, label);
  if (!hit) continue;
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({
    path: `${outDir}/${String(i + 1).padStart(2, '0')}-${safe(label)}.png`,
    fullPage: true,
  });
  console.log(`  ${String(i + 1).padStart(2, '0')}-${safe(label)}.png`);
}

// Same tabs on a desktop viewport, to prove the layout is not phone-only.
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
await new Promise((r) => setTimeout(r, 600));
await page.screenshot({ path: `${outDir}/99-desktop.png`, fullPage: true });

await browser.close();

if (problems.length) {
  console.error(`\n${problems.length} page error(s):`);
  for (const p of problems.slice(0, 10)) console.error('  ' + p);
  process.exit(1);
}
console.log(`\nshot ${tabs.length + 2} images into ${outDir} — no page errors`);
