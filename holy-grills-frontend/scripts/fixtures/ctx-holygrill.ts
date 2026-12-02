/**
 * Stands in for `@/lib/HolyGrillContext` when esbuild renders the preview for
 * the render check — the same swap the Vite plugin performs for the browser.
 * Only the two exports the admin chrome uses are needed.
 */
export { PreviewHolyGrillProvider as HolyGrillProvider, usePreviewHolyGrill as useHolyGrill } from '../../preview/contextMocks';
