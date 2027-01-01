/**
 * Stands in for `@/lib/campusContext` when esbuild renders the preview for the
 * render check — the same swap the Vite plugin performs for the browser.
 */
export { PreviewCampusProvider as CampusProvider, usePreviewCampus as useCampus } from '../../preview/contextMocks';
