/**
 * Two narrow Vite plugins that let the preview mount the REAL admin chrome
 * (AdminLayout → AdminHeader → AdminSidebar) without standing up a backend.
 *
 * They only rewrite the two context modules, and only for the preview server
 * (serve-preview.mjs loads them; the real dev server does not). Every other
 * module — the layout, the header, the design system — is the shipping code.
 *
 * Each transform keeps the real file's types and helpers, drops only its
 * provider + hook, and re-exports the preview pair under the same names, so
 * `useHolyGrill()` and `useCampus()` inside AdminHeader and
 * AdminCampusSelector resolve to fixture data with no call-site changes.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MOCKS = resolve(here, 'contextMocks.tsx').replace(/\\/g, '/');

const PROVIDER = 'export const HolyGrillProvider';
const HOOK = 'export const useHolyGrill';
const CAMPUS_PROVIDER = 'export const CampusProvider';
const CAMPUS_HOOK = 'export const useCampus';

/**
 * Everything above the provider export. These two files end with
 * `<Provider/>` then `<hook>`; truncating at the provider keeps every type,
 * constant and helper above it and drops exactly the pair being replaced.
 * If the file shape ever changes the marker lookup fails and we serve the
 * real module untouched — the preview then breaks loudly instead of lying.
 */
function headBefore(source, marker) {
  const at = source.indexOf(marker);
  return at === -1 ? null : source.slice(0, at);
}

function makePlugin(name, file, providerMarker, reexport) {
  return {
    name,
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith(file)) return null;
      const head = headBefore(code, providerMarker);
      if (head === null) return null;
      return { code: head + reexport(), map: null };
    },
  };
}

export function previewContextMocks() {
  return [
    makePlugin(
      'preview-holygrill-context',
      '/lib/HolyGrillContext.tsx',
      PROVIDER,
      () =>
        `export { PreviewHolyGrillProvider as HolyGrillProvider, ` +
        `usePreviewHolyGrill as ${HOOK.replace('export const ', '')} } from '${MOCKS}';\n`,
    ),
    makePlugin(
      'preview-campus-context',
      '/lib/campusContext.tsx',
      CAMPUS_PROVIDER,
      () =>
        `export { PreviewCampusProvider as CampusProvider, ` +
        `usePreviewCampus as ${CAMPUS_HOOK.replace('export const ', '')} } from '${MOCKS}';\n`,
    ),
  ];
}
