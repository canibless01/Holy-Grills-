/**
 * Preview transports — what the network would return if it were there.
 *
 * The preview used to re-implement each screen with its own fixture widgets.
 * That meant the pictures showed *a* layout, not the one that ships: a defect in
 * AdminRewards could not appear in a screenshot of the preview, because the
 * preview never rendered AdminRewards.
 *
 * These two plugins fix that by cutting the network out instead of the screen:
 *
 *   fixtureApiTransport   replaces `apiClient` with a fixture-backed object, so
 *                         the real `liveApi` methods run, the real components
 *                         load them, and the real loading/error/empty states are
 *                         exercised.
 *   screenshotRenderMocks puts the preview app in screenshot mode: every
 *                         unreadable async state is skipped, so a still frame
 *                         shows the finished screen rather than a skeleton.
 *   previewClock          pins "today" to the fixture month. The components
 *                         start on `thisMonth()`, and the fixtures are November
 *                         — without this the screen opens on December with a
 *                         month input that disagrees with the data on it.
 *
 * Neither touches the shipping code path: `serve-preview.mjs` loads only the
 * first, and the screenshot script only the second.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(here, 'fixtures.ts').replace(/\\/g, '/');
const TRANSPORT = resolve(here, 'fixtureTransport.ts').replace(/\\/g, '/');

/**
 * Replace only the `export const apiClient = { ... }` object, keeping every
 * other export (API_BASE_URL, getToken, setTokens, ApiError, …) intact — they
 * are imported all over the app and a truncated module would break the chrome.
 *
 * Anchored on the last export in the file. If the shape ever changes the marker
 * lookup misses and the real module is served untouched, which fails loudly in
 * the preview rather than quietly faking it.
 */
export function previewFixtureTransport() {
  return {
    name: 'preview-fixture-transport',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/lib/apiClient.ts')) return null;
      const at = code.indexOf('export const apiClient = {');
      if (at === -1) return null;
      // Find the end of the object literal — the first `\n};` after the start.
      // Everything after it (login, isAuthenticated, …) must survive: truncating
      // the file dropped those exports and broke the app with
      // "does not provide an export named 'login'".
      const end = code.indexOf('\n};', at);
      if (end === -1) return null;
      const head = code.slice(0, at);
      const tail = code.slice(end + 3);
      return {
        code:
          head +
          `export { previewApiClient as apiClient } from ${JSON.stringify(TRANSPORT)};\n` +
          tail,
        map: null,
      };
    },
  };
}

/**
 * Screenshot mode. The capture runs faster than the fixtures resolve, so a
 * still frame would otherwise catch skeletons and spinners. Setting a flag the
 * fixture transport reads lets it answer synchronously.
 *
 * `serve-preview.mjs` loads this one too, because the headless render check
 * drives the same page: a check that reads a skeleton proves nothing about the
 * screen. It only removes a 40 ms wait — the fixtures are the same either way.
 */
export function previewScreenshotMode() {
  return {
    name: 'preview-screenshot-mode',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/preview/fixtureTransport.ts')) return null;
      return { code: 'globalThis.__HG_PREVIEW_STILL__ = true;\n' + code, map: null };
    },
  };
}

/**
 * Pin the browser's idea of today to the fixture month.
 *
 * The shipping screens open on `thisMonth()` and the fixtures are one fixed
 * month. When the two disagree — which they will for every month after the
 * fixtures were written — the month input says December and the data says
 * November, and the picture reads as a bug that is not in the product. The
 * fix belongs in the preview, not in the components: the real screen must keep
 * defaulting to the real current month.
 */
export function previewClock(monthIso = '2026-11-15T09:00:00Z') {
  const pinned = new Date(monthIso).getTime();
  return {
    name: 'preview-clock',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/preview/main.tsx')) return null;
      return {
        code:
          `// Preview only: freeze the clock so the month the screens open on is the\n` +
          `// month the fixtures describe.\n` +
          `{ const RealDate = Date; const PINNED = ${pinned};\n` +
          `  const Frozen = function (...args: any[]) {\n` +
          `    return args.length ? new (RealDate as any)(...args) : new (RealDate as any)(PINNED);\n` +
          `  } as any;\n` +
          `  Frozen.now = () => PINNED; Frozen.parse = RealDate.parse; Frozen.UTC = RealDate.UTC;\n` +
          `  Frozen.prototype = RealDate.prototype; (globalThis as any).Date = Frozen; }\n` +
          code,
        map: null,
      };
    },
  };
}

export function previewFixturePlugins() {
  return [previewFixtureTransport(), previewClock()];
}

export { FIXTURES };
