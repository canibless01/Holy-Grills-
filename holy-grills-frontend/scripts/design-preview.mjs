/**
 * design-preview — serve the hand-built state sheet with the real stylesheet.
 *
 * `docs/design/progressive-profiling-states.html` describes the signup split
 * states with the same class names the components use. This copies it into
 * `dist/` with the current hashed stylesheet swapped in, so opening it on the
 * running static server shows the real colours, spacing and type rather than an
 * approximation.
 *
 * Usage: node scripts/design-preview.mjs   (run after `npm run build`)
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, '..', 'docs', 'design', 'progressive-profiling-states.html');
const dist = join(root, 'dist');

const assets = readdirSync(join(dist, 'assets'));
const css = assets.find((name) => /^index-.*\.css$/.test(name));
if (!css) {
  console.error('[design-preview] no built stylesheet found — run npm run build first');
  process.exit(1);
}

const html = readFileSync(source, 'utf8').replace('href="/assets/index.css"', `href="/assets/${css}"`);
writeFileSync(join(dist, 'design-preview.html'), html);
console.log(`[design-preview] wrote dist/design-preview.html using /assets/${css}`);
console.log('[design-preview] open it at /design-preview.html on the static server (PORT=4174 by default)');
