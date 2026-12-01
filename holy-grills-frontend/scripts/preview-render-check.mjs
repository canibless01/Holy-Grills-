import { build } from 'esbuild';
import path from 'node:path';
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
const m = await import(out + '?t=' + Date.now());
let failed = 0;
const check = (name, hay, needle) => {
  const ok = hay.includes(needle);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
};
console.log('--- rendered markup ---');
['Adaeze Okonkwo', 'Exceptional', 'Strong Impact', 'Share on WhatsApp', 'Outstanding', 'not costed',
 'Chidi Eze', 'Weekly', 'Monthly', 'Committed', 'Actually spent'].forEach(s =>
  check(s, m.html, s));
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
console.log('--- the ladder is gone, and the month screen says what it does ---');
[['ladder copy removed', !/two matching months/i.test(m.html)],
 ['the costs face names its three figures', /Committed/.test(m.html) && /Actually spent/.test(m.html) && /Outstanding/.test(m.html)],
 ['provenance is shown per cost', /Where each cost comes from/.test(m.html)],
 ['lifetime milestones are not offered', !/lifetime milestone/i.test(m.html) || /withdrawn/i.test(m.html)],
 ['no undefined or NaN in markup', !/undefined|NaN/.test(m.html)],
].forEach(([name, ok]) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); });

console.log(`\n${m.html.length} chars rendered, ${failed} missing`);
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log('preview renders as expected');
