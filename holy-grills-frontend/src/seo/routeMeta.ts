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
import { NEWS_POSTS } from '@/content/newsPosts';

/** Canonical origin, the same value the SPA uses for canonical/og:url. */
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
  /**
   * Keep this route out of search results while it stays available to people.
   * The page is still pre-rendered and still linked internally; it just carries
   * `noindex, follow` and is left out of the sitemap, so a brand search returns
   * one page (the homepage) instead of two competing ones.
   */
  noindex?: boolean;
  /** Per-route social image, overriding APP_CONFIG.seo.defaultImage. */
  image?: string;
  /**
   * Ask for the "| <app name>" suffix. Off by default, on purpose: the brand
   * belongs to the homepage, and a subpage title that repeats it competes with
   * the homepage for a brand search. Every other page keeps its own topical
   * title ("Campus Events", "Holy Points & Tiers"), so it is findable for what
   * it is without being the answer to "Holy Grills".
   */
  brandSuffix?: boolean;
  /**
   * Kept for older entries: a title that was written as a complete sentence.
   * It now behaves like every other title (no suffix), so the flag is inert;
   * leaving it in place keeps the copy's intent visible.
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
    image: '/og/home.jpg',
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
    // verbatim from src/pages/OurStory.tsx, 59 chars, so no brand suffix
    bareTitle: true,
    // The brand is the homepage's job; this title says what the page is.
    title: 'Our Story: Food, Friendship & Campus Connection',
    description:
      "Holy Grills connects students with campus life, starting with shared food at FUTA, Akure. Read our story, mission, vision and values.",
    image: '/og/home.jpg',
    path: '/our-story',
  },
  '/menu': {
    lastModified: '2026-12-07',
    // verbatim from src/pages/Menu.tsx
    title: 'Meals, Grills & Sides at FUTA, Akure',
    description:
      'Explore the live Holy Grills menu at FUTA, Akure: flame-grilled favourites, meals and sides to share. See current dishes and delivery options.',
    image: '/og/food.jpg',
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
    title: 'Selling on the Marketplace',
    description:
      'A seller’s own page: what you have on sale in the campus marketplace, and the orders waiting for you.',
    path: '/vendor',
  },
  // ── Public company + ecosystem pages (2026-12 reconciliation) ──────────
  // One entry per public page: unique title, unique description, canonical
  // path. The pre-render writes exactly this head, and useSEO reproduces it at
  // runtime from the same object, so the two can never disagree.
  '/explore': {
    lastModified: '2026-12-21',
    title: 'Explore',
    description:
      'Food, Holy Points, events, marketplace and community: what each part of the Holy Grills ecosystem is, and what you can use today.',
    path: '/explore',
  },
  '/explore/events': {
    lastModified: '2026-12-21',
    title: 'Events & Tickets',
    description:
      'How Holy Grills events work: ticket tiers, paying with Holy Points, QR admission, group tickets, refunds, and HP for checking in.',
    image: '/og/events.jpg',
    path: '/explore/events',
  },
  '/explore/marketplace': {
    lastModified: '2026-12-21',
    title: 'Marketplace',
    description:
      'The Holy Grills marketplace is being built to connect students with campus businesses and products. It is not open yet.',
    path: '/explore/marketplace',
  },
  '/about': {
    lastModified: '2026-12-21',
    title: 'About: Food, Friendship and Campus Life',
    description:
      'Discover Holy Grills, the student ecosystem connecting food, people, businesses, events and experiences to make campus life more engaging and rewarding.',
    image: '/og/about.jpg',
    path: '/about',
  },
  '/our-founder': {
    lastModified: '2026-12-21',
    title: 'Blessing Oluwasegun (Canibless)',
    description:
      'Blessing Oluwasegun, known as Canibless, founded Holy Grills at FUTA with two friends. A mechanical engineering student, brand strategist and lead designer at Canibless.',
    image: '/og/founder.jpg',
    path: '/our-founder',
  },
  '/our-ecosystem': {
    lastModified: '2026-12-21',
    title: 'The Campus Ecosystem',
    description:
      'How Holy Grills connects students with food, rewards, events, businesses and experiences through one connected campus participation ecosystem.',
    path: '/our-ecosystem',
  },
  '/food': {
    lastModified: '2026-12-21',
    // A real page, linked from Explore and reachable by anyone: a crawler, an
    // assistant reading the site, or a person who followed an old link. It stays
    // indexable, and it simply does not lead with the brand, so "Holy Grills"
    // returns the homepage instead of an ordering page.
    title: 'Food & Ordering: How an Order Reaches You',
    description:
      'The menu, the fire and how an order gets from the grill to your hostel gate around FUTA, Akure. Guest checkout available.',
    image: '/og/food.jpg',
    path: '/food',
  },
  '/holy-points': {
    lastModified: '2026-12-21',
    title: 'Holy Points & Tiers',
    description:
      'Holy Points (HP) reward orders, events, streaks, reviews and referrals. See how HP is earned and spent, and compare the four tiers, Ember, Flame, Blaze and Holy, with their HP thresholds, earning multipliers and monthly benefits.',
    path: '/holy-points',
  },
  '/businesses': {
    lastModified: '2026-12-21',
    title: 'For Businesses & Partners',
    description:
      'Work with Holy Grills to reach student communities: campus campaigns, event partnerships, catering and marketplace participation when it opens.',
    path: '/businesses',
  },
  '/contact': {
    lastModified: '2026-12-21',
    title: 'Contact Us',
    description:
      'Talk to the Holy Grills team about an order, catering, hosting an event, selling on the marketplace or a partnership. One message reaches the same team.',
    path: '/contact',
  },
  '/news': {
    lastModified: '2026-12-21',
    title: 'News & Stories',
    description:
      'Company updates, product stories, campus life, events and technology from Holy Grills, written by the team building the ecosystem.',
    image: '/og/home.jpg',
    path: '/news',
  },
  '/terms': {
    title: 'Terms & Privacy',
    description:
      'The terms of service and privacy policy for ordering from Holy Grills: accounts, payments, delivery, refunds and how we handle your data.',
    path: '/terms',
  },
};

/**
 * Article metadata, derived from the ONE content list. Adding a story to
 * `src/content/newsPosts.ts` gives it a pre-rendered page, its own head and a
 * sitemap entry with no second edit, and no chance of the sitemap advertising a
 * URL the app does not render.
 */
for (const post of NEWS_POSTS) {
  ROUTE_META[`/news/${post.slug}`] = {
    lastModified: post.published,
    // Article titles are complete sentences; the brand suffix would push them
    // past the ~60 characters search results display.
    bareTitle: true,
    title: post.title,
    description: post.description,
    path: `/news/${post.slug}`,
  };
}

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

/**
 * The exact <title> the SPA writes at runtime (mirrors useSEO).
 *
 * Only a page that asks for it (`brandSuffix`) gets "| Holy Grills". The homepage
 * uses the app default, which leads with the brand, and is the one page a brand
 * search should return. This is the whole point of the flag: a page can stay
 * fully indexable and still not be the brand answer.
 */
export function documentTitle(meta: RouteMeta): string {
  if (meta.useAppDefaultTitle) return APP_CONFIG.seo.defaultTitle;
  return meta.brandSuffix ? `${meta.title} | ${APP_CONFIG.name}` : meta.title;
}

/**
 * Fully resolved head data for a route, used by the pre-render, which runs no
 * effects and therefore cannot rely on useSEO to compose anything.
 */
export function headFor(path: string): {
  title: string;
  description: string;
  path: string;
  image?: string;
  noindex?: boolean;
} {
  const meta = metaForPath(path);
  return {
    title: documentTitle(meta),
    description: meta.description,
    path: meta.path,
    noindex: meta.noindex,
    // Always absolute: useSEO runs APP_CONFIG.seo.defaultImage through
    // absoluteUrl() too, so the static tag and the runtime tag agree.
    image: absoluteUrl(meta.image || APP_CONFIG.seo.defaultImage),
  };
}

/** The pre-rendered routes, in sitemap order. */
export const PRERENDER_ROUTES = [
  '/',
  '/menu',
  '/food',
  '/events',
  '/marketplace',
  '/faq',
  '/our-story',
  '/terms',
  // Public company + ecosystem pages (2026-12 reconciliation).
  '/explore',
  '/explore/events',
  '/explore/marketplace',
  '/about',
  '/our-founder',
  '/our-ecosystem',
  '/holy-points',
  '/businesses',
  '/contact',
  '/news',
  ...NEWS_POSTS.map((post) => `/news/${post.slug}`),
  // `/vendor` is a seller's own page. It stays out of the sitemap on purpose:
  // it is personal, not something to rank. The route still exists and is still
  // pre-rendered nowhere, see publicSitemap() below.
  '/vendor',
];

/** One production sitemap from the same public routes that are actually rendered. */
export function publicSitemap(): string {
  const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const urls = PRERENDER_ROUTES.filter(path => path !== '/vendor' && !ROUTE_META[path]?.noindex).map(path => {
    const meta = ROUTE_META[path];
    if (!meta) throw new Error(`Missing public metadata: ${path}`);
    return `  <url><loc>${xml(SITE_ORIGIN + path)}</loc>${meta.lastModified ? `<lastmod>${meta.lastModified}</lastmod>` : ''}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
