/**
 * A nudge that was refused must not look sent.
 *
 * The RPC answers {status}: sent, skipped (week closed / already submitted) or
 * duplicate (already sent today). The UI used to check only "did I get a reply",
 * so all three showed as nudged and a reviewer believed a reminder went out when
 * nothing did.
 */
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Bundle the TypeScript first: this must run on the same Node the build uses,
// not only where .ts can be imported directly.
const temp = await mkdtemp(join(tmpdir(), 'hg-nudge-'));
const output = join(temp, 'nudge.mjs');
let nudgeOutcome, NUDGE_COPY;
try {
  await build({
    entryPoints: [resolve('src/team/nudge.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile: output,
  });
  ({ nudgeOutcome, NUDGE_COPY } = await import(pathToFileURL(output).href));
} finally {
  await rm(temp, { recursive: true, force: true });
}

const cases = [
  [{ status: 'sent' }, 'sent', 'a sent nudge is sent'],
  [{ status: 'skipped' }, 'skipped', 'a skipped nudge is NOT sent'],
  [{ status: 'duplicate' }, 'duplicate', 'an already-sent nudge is NOT sent twice'],
  [{ status: 'something_new' }, 'failed', 'an unknown status is not silently sent'],
  [{}, 'sent', 'a reply with no status predates the field, so trust it'],
  [null, 'failed', 'no reply at all is a failure'],
  [undefined, 'failed', 'undefined reply is a failure'],
];

let failures = 0;
for (const [input, expected, label] of cases) {
  const actual = nudgeOutcome(input);
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}  (${JSON.stringify(input)} -> ${actual})`);
}

// Every non-sent outcome must say something. Silence reads as success.
for (const outcome of ['duplicate', 'skipped', 'failed']) {
  const copy = NUDGE_COPY[outcome];
  const ok = Boolean(copy?.key && copy?.fallback);
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${outcome} has a message key and fallback`);
}

if (failures) {
  console.error(`\n[nudge] FAIL — ${failures} case(s); a refused nudge can still look sent\n`);
  process.exit(1);
}
console.log('\n[nudge] PASS — only a real nudge shows as sent; refusals say why\n');
