/**
 * Per-route SEO metadata (Track B)
 * ============================================================================
 * ONE source of truth for the head of every pre-rendered public route.
 *
 *   - the build-time pre-render (`scripts/prerender.mjs`) writes these tags
 *     into the static HTML, so a crawler that never runs JS still sees them;
 *   - the page component passes the same object to <SEO>, so the live SPA
 *     updates the title/description/canonical identically when a visitor
 *     navigates client-side.
 *
 * `title` is the PAGE-level title, exactly as passed to <SEO>; useSEO appends
 * "| <app name>" at runtime, and `headFor()` composes the same string here, so
 * the pre-rendered <title> and the title the SPA sets on navigation always
 * match. Routes whose component renders <SEO /> with no props (Home) use the
 * app defaults via `useAppDefaultTitle`.
 *
 * Copy marked "verbatim" already existed in the page before this workstream and
 * is unchanged.
 */
import APP_CONFIG from '@/config/app.config';
import { absoluteUrl } from '@/lib/seoJsonLd';

/** Canonical origin — the same value the SPA uses for canonical/og:url. */
export const SITE_ORIGIN = APP_CONFIG.domain;

export interface RouteMeta {
  /** Page-level title as passed to <SEO>; useSEO appends "| <app name>". */
  title: string;
  /** <meta name="description"> */
  description: string;
  /** Path used for the canonical URL (absolute, built from SITE_ORIGIN) */
  path: string;
  /** True when the page renders <SEO /> with no props, inheriting app defaults. */
  useAppDefaultTitle?: boolean;
  /** Absolute or app-relative social image; falls back to the template's tag */
  /** Per-route social image, overriding APP_CONFIG.seo.defaultImage. */
  image?: string;
  /**
   * Skip the "| <app name>" suffix. Some page titles are already complete
   * sentences (Our Story's is 59 characters on its own); appending the brand
   * pushed it past the ~60-character limit search results show.
   */
  bareTitle?: boolean;
  /** Actual content-edit date; never advanced merely because an APK is rebuilt. */
  lastModified?: string;
}

export const ROUTE_META: Record<string, RouteMeta> = {
  '/': {
    lastModified: '2026-12-07',
    title: APP_CONFIG.seo.defaultTitle,
    description: APP_CONFIG.seo.defaultDescription,
    path: '/',
    useAppDefaultTitle: true,
  },
  '/faq': {
    lastModified: '2026-12-07',
    title: 'FAQ',
    description:
      'What is Holy Grills? Learn about student connection, campus events, grilled food at FUTA, Akure, Holy Points, orders and delivery.',
    path: '/faq',
  },
  '/our-story': {
    lastModified: '2026-12-07',
    // verbatim from src/pages/OurStory.tsx — 59 chars, so no brand suffix
    bareTitle: true,
    title: 'Holy Grills — Food, Friendship & Campus Connection',
    description:
      "Holy Grills connects students with campus life, starting with shared food at FUTA, Akure. Read our story, mission, vision and values.",
    path: '/our-story',
  },
  '/menu': {
    lastModified: '2026-12-07',
    // verbatim from src/pages/Menu.tsx
    title: 'Meals, Grills & Sides at FUTA, Akure',
    description:
      'Explore the live Holy Grills menu at FUTA, Akure: flame-grilled favourites, meals and sides to share. See current dishes and delivery options.',
    path: '/menu',
  },
  '/events': {
    lastModified: '2026-12-07',
    title: 'Campus Events',
    description:
      'Discover campus events and shared experiences with Holy Grills at FUTA, Akure. Find something to join, bring your people and connect with campus life.',
    path: '/events',
  },
  '/marketplace': {
    title: 'Campus Marketplace',
    description:
      'The Holy Grills campus marketplace: vouchers, tickets, goodies and services listed by students and campus businesses.',
    path: '/marketplace',
  },
  '/vendor': {
    title: 'Selling on Holy Grills',
    description:
      'A seller’s own page: what you have on sale in the campus marketplace, and the orders waiting for you.',
    path: '/vendor',
  },
  '/terms': {
    title: 'Terms & Privacy',
    description:
      'The terms of service and privacy policy for ordering from Holy Grills: accounts, payments, delivery, refunds and how we handle your data.',
    path: '/terms',
  },
};

/** Metadata for a path, falling back to the app-wide SEO defaults. */
export function metaForPath(path: string): RouteMeta {
  return (
    ROUTE_META[path] || {
      title: APP_CONFIG.seo.defaultTitle,
      description: APP_CONFIG.seo.defaultDescription,
      path,
      useAppDefaultTitle: true,
    }
  );
}

/** The exact <title> the SPA writes at runtime (mirrors useSEO). */
export function documentTitle(meta: RouteMeta): string {
  if (meta.useAppDefaultTitle) return APP_CONFIG.seo.defaultTitle;
  return meta.bareTitle ? meta.title : `${meta.title} | ${APP_CONFIG.name}`;
}

/**
 * Fully resolved head data for a route — used by the pre-render, which runs no
 * effects and therefore cannot rely on useSEO to compose anything.
 */
export function headFor(path: string): { title: string; description: string; path: string; image?: string } {
  const meta = metaForPath(path);
  return {
    title: documentTitle(meta),
    description: meta.description,
    path: meta.path,
    // Always absolute: useSEO runs APP_CONFIG.seo.defaultImage through
    // absoluteUrl() too, so the static tag and the runtime tag agree.
    image: absoluteUrl(meta.image || APP_CONFIG.seo.defaultImage),
  };
}

/** The pre-rendered routes, in sitemap order. */
export const PRERENDER_ROUTES = [
  '/',
  '/menu',
  '/events',
  '/marketplace',
  '/vendor',
  '/faq',
  '/our-story',
  '/terms',
];

/** One production sitemap from the same public routes that are actually rendered. */
export function publicSitemap(): string {
  const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const urls = PRERENDER_ROUTES.filter(path => path !== '/vendor').map(path => {
    const meta = ROUTE_META[path];
    if (!meta) throw new Error(`Missing public metadata: ${path}`);
    return `  <url><loc>${xml(SITE_ORIGIN + path)}</loc>${meta.lastModified ? `<lastmod>${meta.lastModified}</lastmod>` : ''}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
