import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const temp = await mkdtemp(join(tmpdir(), 'hg-prompts-'));
try {
  const file = join(temp, 'trigger.mjs');
  await build({ entryPoints: [fileURLToPath(new URL('../src/lib/pushPromptTrigger.ts', import.meta.url))], outfile: file, bundle: true, format: 'esm', platform: 'node', tsconfig: fileURLToPath(new URL('../tsconfig.json', import.meta.url)) });
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  globalThis.window = new EventTarget();
  window.localStorage = storage;
  window.sessionStorage = storage;
  const trigger = await import(pathToFileURL(file));
  assert.equal(trigger.isPushPromptEligible(), false, 'a fresh session is not eligible');
  let calls = 0;
  const unsubscribe = trigger.onPushPromptEligible(() => calls++);
  trigger.markPushPromptEligible();
  assert.equal(calls, 1, 'successful cart action notifies the mounted prompt');
  assert.equal(trigger.isPushPromptEligible(), true, 'eligibility survives remounts');
  unsubscribe();
  trigger.markPushPromptEligible();
  assert.equal(calls, 1, 'listeners can be removed');
  assert.equal(trigger.wasPushPromptDismissed(), false);
  trigger.dismissPushPromptForSession();
  assert.equal(trigger.wasPushPromptDismissed(), true, 'dismissal survives account changes in the session');
  console.log('PASS push prompt eligibility, event cleanup and session dismissal');
} finally { await rm(temp, { recursive: true, force: true }); }
