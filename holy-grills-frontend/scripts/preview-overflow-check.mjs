/**
 * Does anything actually break at 390px?
 *
 * The render check proves each screen *renders*. This one measures whether the
 * rendering fits: it walks every admin screen at phone width and reports any
 * element that sticks out past the viewport, plus any text that is clipped
 * mid-word or spilled out of its own box.
 *
 * Measuring beats eyeballing. A screenshot shows one moment; this walks every
 * node on nine screens and names the culprit when there is one.
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = process.cwd();
// Same resolution as the render check: puppeteer-core is installed outside the
// project tree in this sandbox.
const puppeteer = createRequire('/tmp/shot/')('puppeteer-core');

const CHROME = process.env.PREVIEW_CHROME || '/tmp/chromium';
const LIBS = process.env.PREVIEW_LIBS || '/tmp/nssstub2';
const BASE = process.env.PREVIEW_URL || 'http://127.0.0.1:5199/preview.html';
const WIDTH = Number(process.env.PREVIEW_WIDTH || 390);
const HEIGHT = Number(process.env.PREVIEW_HEIGHT || 844);

const SCREENS = [
  ['dashboard', 'Dashboard'],
  ['analytics', 'Analytics'],
  ['performance', 'Rewards & Performance'],
  ['economics', 'Economics'],
  ['store', 'Store'],
  ['wallet', 'Wallet'],
  ['walletanalytics', 'Wallet analytics'],
  ['deliverycosts', 'Delivery costs'],
  ['ambassadors', 'Ambassadors'],
  ['teamworkspace', 'Team workspace'],
  ['rewards', 'HP rewards'],
  ['users', 'Users'],
  ['orders', 'Orders'],
];

if (!existsSync(CHROME)) {
  console.error(`missing ${CHROME} — this is not a pass.`);
  process.exit(2);
}

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'shell',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-gpu', '--single-process', '--no-zygote'],
  env: { ...process.env, LD_LIBRARY_PATH: LIBS },
});

const page = await browser.newPage();
// Desktop-shaped viewport at phone width. `isMobile: true` turns on Chrome's
// mobile emulation, which without a device scale widens the layout viewport to
// 600px and made an earlier version of this sweep measure the wrong screen.
await page.setViewport({ width: WIDTH, height: HEIGHT });
const actual = await page.evaluate(() => window.innerWidth);
if (actual !== WIDTH) { console.error(`viewport is ${actual}px, not ${WIDTH}px — refusing to measure the wrong screen`); process.exit(2); }
await page.goto(`${BASE}?nav=dashboard#dashboard`, { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise((r) => setTimeout(r, 800));
await selfTest(page);
console.log('     detector self-test passed (a real fault is visible to it)');

const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));

/**
 * Prove the detector can see a fault before trusting it to find none.
 *
 * The first version of this file scanned for `main`, which the panel does not
 * have, and reported "ok" for every screen while measuring nothing. It also
 * ran under mobile emulation, which widened the layout viewport to 600px, so
 * even a real fault would have looked like it fit. Both are fixed, and this
 * guard means a future silent break in the detector fails loudly instead.
 */
async function selfTest(page) {
  const seen = await page.evaluate(() => {
    const root = document.querySelector('main, body > div') || document.body;
    const make = (css, text) => {
      const d = document.createElement('div');
      d.style.cssText = css; d.textContent = text;
      root.appendChild(d);
      return d;
    };
    // Wider than whatever this run's viewport actually is, so the probe is a
    // real fault at 390px and at 1280px alike.
    const wide = make(`width:${window.innerWidth + 120}px;height:20px`, 'too wide');
    const clip = make('width:60px;overflow:hidden;white-space:nowrap',
      'this sentence is definitely wider than sixty pixels');
    const vw = window.innerWidth;
    const out = [];
    for (const el of [wide, clip]) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1) out.push('overflow');
      const st = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && st.textOverflow !== 'ellipsis'
          && st.overflowX !== 'visible') out.push('clip');
      el.remove();
    }
    return out;
  });
  if (seen.length < 2) {
    console.error('self-test failed: the detector did not see an injected overflow and clip');
    process.exit(2);
  }
}

let problems = 0;
let scanned = 0;
console.log(`\nMeasuring at ${WIDTH}px`);

for (const [id, label] of SCREENS) {
  await page.goto(`${BASE}?nav=${id}#${id}`, { waitUntil: 'networkidle0', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1000));

  // A sweep that scans nothing reports "ok" for every screen. Count what was
  // actually measured and refuse to pass on an empty page.
  const elementCount = await page.evaluate(() =>
    (document.querySelector('main, body > div') || document.body).querySelectorAll('*').length);
  if (elementCount < 50) {
    problems++;
    console.log(`FAIL ${label} rendered only ${elementCount} elements — nothing was measured`);
    continue;
  }
  scanned += elementCount;

  const found = await page.evaluate((vw) => {
    const out = [];
    const describe = (el) => {
      const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string'
        ? '.' + el.className.split(/\s+/).filter(Boolean).slice(0, 3).join('.') : ''}` +
        (text ? ` "${text}"` : '');
    };

    for (const el of document.querySelectorAll('main *, body > div *')) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;

      // 1. Sticks out past the right edge. Horizontal scrollers are exempt:
      //    a wide table you scroll is a design decision, not a broken layout.
      if (r.right > vw + 1) {
        let p = el.parentElement, scroller = false;
        while (p && p !== document.body) {
          const ps = getComputedStyle(p);
          if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') { scroller = true; break; }
          p = p.parentElement;
        }
        if (!scroller) out.push(`overflows right by ${Math.round(r.right - vw)}px — ${describe(el)}`);
      }

      // 2. Text clipped in its own box with no ellipsis and no scroll: the
      //    words are gone and the reader gets a fragment.
      if (el.children.length === 0 && (el.textContent || '').trim().length > 3) {
        const clipped = el.scrollWidth > el.clientWidth + 1;
        const hasEllipsis = style.textOverflow === 'ellipsis';
        const scrolls = style.overflowX === 'auto' || style.overflowX === 'scroll';
        if (clipped && !hasEllipsis && !scrolls && style.overflowX !== 'visible') {
          out.push(`text clipped ${el.scrollWidth - el.clientWidth}px with no ellipsis — ${describe(el)}`);
        }
      }

      // 3. An element narrower than its own text, reported as a zero-height
      //    box with content hanging below it.
      if (r.height > 0 && el.scrollHeight > el.clientHeight + 4 &&
          style.overflowY === 'hidden' && (el.textContent || '').trim().length > 40) {
        out.push(`text cut off vertically ${el.scrollHeight - el.clientHeight}px — ${describe(el)}`);
      }
    }
    // Same element often reported through several ancestors; keep the first.
    return [...new Set(out)].slice(0, 6);
  }, WIDTH);

  if (found.length) {
    problems += found.length;
    console.log(`\nFAIL ${label}`);
    found.forEach((f) => console.log(`     ${f}`));
  } else {
    console.log(`ok   ${label}`);
  }
}

await browser.close();
if (pageErrors.length) {
  problems += pageErrors.length;
  console.log('\npage errors:');
  pageErrors.forEach((e) => console.log(`  FAIL ${e}`));
}
console.log(`\n${problems} problem(s) at ${WIDTH}px across ${scanned} elements`);
if (problems) process.exit(1);
