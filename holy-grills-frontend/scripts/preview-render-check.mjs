import { build } from 'esbuild';
import path from 'node:path';
const root = process.cwd();
// Renders the preview app to markup with no browser: this sandbox has none,
// and an unrendered screen is one that has never been checked.
const out = path.join(root, 'node_modules/.cache/preview-render.mjs');
await build({
  entryPoints: [path.join(root, 'scripts/fixtures/preview-render.tsx')],
  bundle: true, outfile: out, format: 'esm', platform: 'node', jsx: 'automatic',
  logLevel: 'error', absWorkingDir: root, alias: { '@': path.join(root, 'src') },
  external: ['react', 'react-dom', 'react-dom/server', 'lucide-react'],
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
console.log('--- the monthly WhatsApp message ---');
['HOLY GRILLS — 2026-11 AMBASSADOR REPORT', 'Hello Ada', 'Sign-ups generated: 14',
 'Completed orders: 9', 'Campaign sharing: 11/12', 'Score: 100/100', 'Level: Exceptional',
 '1,500 HP', '3 free side credits', '₦2,000 meal discount', 'Best Creative — 1st',
 'credited to your account automatically', 'Thank you for flying']
 .forEach(s => check(s, m.monthly, s));
console.log('--- the weekly message still carries the month ---');
['Month to date (2026-11), measured whole', 'not by adding the weeks together',
 'score 100/100 · Exceptional'].forEach(s => check(s, m.weekly, s));
console.log(`\n${m.html.length} chars rendered, ${failed} missing`);
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log('preview renders as expected');
