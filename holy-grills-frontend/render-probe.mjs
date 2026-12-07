/**
 * Render probe — the only check of the tick row's real output.
 *
 * There is no browser in this environment, so the team screens were shipping
 * unrendered: `tsc` proves the types and nothing about what anyone sees. This
 * bundles the actual components and renders them to markup, then asserts the
 * things a person relies on — the reviewer's read, the member's tap, the reason
 * on a late day. Run it after touching anything under src/team.
 */
import { build } from 'esbuild';
import path from 'node:path';
const root = process.cwd();
const out = path.join(root, 'node_modules/.cache/team-render-probe.mjs');

await build({
  entryPoints: [path.join(root, 'scripts/fixtures/team-render-probe.tsx')], bundle: true, outfile: out, format: 'esm',
  platform: 'node', jsx: 'automatic', logLevel: 'error', absWorkingDir: root,
  alias: { '@': path.join(root, 'src') },
  external: ['react', 'react-dom', 'react-dom/server', 'lucide-react'],
  define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: 'http://x/api' }) },
});

const m = await import(out + '?t=' + Date.now());
const { tapIntent } = m;
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  (${JSON.stringify(got)})`);
};

const notes = m.renders.notes(), full = m.renders.full(), partial = m.renders.partial();

// "Done" is days settled, never taps taken: two-a-day over six days is 6/6,
// not 12/6 — the scoreboard once read "7/6 done", which is nonsense on sight.
check('a two-a-day week reads 6/6', /6\/6 done/.test(full), true);
check('counted week reads no more than its total', /12\/6/.test(full), false);
check('a partly done week reads 1/3', /1\/3 done/.test(partial), true);
// The reason is what makes a late day reviewable rather than just marked.
check('late reason appears', notes.includes('was at a funeral'), true);
check('late reason names its day', notes.includes('Tuesday 24 Nov'), true);
check('late reason names its target', notes.includes('Daily Status posting'), true);

// The tap rule, on its own: no browser, no guessing.
const today = '2026-11-26';
check('a ticked day taps to clear', tapIntent({ day: today, today, done: true, explained: false }), 'clear');
check('today is a plain tap', tapIntent({ day: today, today, done: false, explained: false }), 'add');
check('a missed past day asks why', tapIntent({ day: '2026-11-24', today, done: false, explained: false }), 'explain');
check('asked once, not every tap', tapIntent({ day: '2026-11-24', today, done: false, explained: true }), 'add');

console.log(failed ? `\n${failed} check(s) failed` : '\nall render checks passed');
process.exit(failed ? 1 : 0);
