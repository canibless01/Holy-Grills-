import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const dir = await mkdtemp(join(tmpdir(), 'hg-interruption-'));
try {
  const file = join(dir, 'lease.mjs');
  await build({ entryPoints: [fileURLToPath(new URL('../src/lib/interruptionLease.ts', import.meta.url))], outfile: file, format: 'esm' });
  const { claimInterruption: claim, releaseInterruption: release } = await import(pathToFileURL(file));
  assert.equal(claim('promo'), true);
  assert.equal(claim('push'), false, 'a second automatic prompt waits');
  release('push');
  assert.equal(claim('kitchen'), false, 'only the owner can release');
  release('promo');
  assert.equal(claim('kitchen'), true);
  release('kitchen');
  assert.equal(claim('push'), true);
  release('push');
  console.log('PASS exclusive interruption claims and owner-only release');
} finally { await rm(dir, { recursive: true, force: true }); }
