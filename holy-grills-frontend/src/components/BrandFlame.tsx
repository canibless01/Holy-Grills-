/**
 * BrandFlame, the local brand glyph for public pages.
 *
 * A solid flame, drawn in the page's own colour so it can sit on a brand panel
 * without another network request. It is deliberately a filled shape rather than
 * a thin outline icon, and it is never laid over photography as a watermark.
 *
 * Decorative, so it is hidden from assistive tech. When the owner supplies the
 * real meat-on-fire mark, replace the paths here and every public placeholder
 * follows.
 */
export default function BrandFlame({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8c0-5.39-2.59-10.2-6.5-13.33Z"
        fill="currentColor"
      />
      <path
        d="M11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8Z"
        fill="#ffffff"
        fillOpacity="0.28"
      />
    </svg>
  );
}
