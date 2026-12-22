/**
 * Page-level structured data, resolved once per URL
 * ============================================================================
 * The build-time pre-render runs no React effects, so `useSEO`'s JSON-LD cannot
 * be written by the render itself. This module is the single place that maps a
 * public URL to its extra structured-data blocks, and it is used by BOTH:
 *
 *   · `scripts/prerender.mjs` — injection into the static HTML (crawlers);
 *   · each page's `<SEO jsonLd={...}>` — the same blocks at runtime (SPA
 *     navigation), so a client-side visit never drops or duplicates them.
 *
 * The global `Restaurant` and `WebSite` blocks are NOT here: they come from
 * `src/lib/seoJsonLd.ts` and are asserted by the build gate to be exactly one
 * each per page. Adding a page here only adds that page's own blocks.
 */
import { NEWS_POSTS, findNewsPost } from '@/content/newsPosts';
import FAQS from '@/content/faqs';
import APP_CONFIG from '@/config/app.config';
import FOUNDER from '@/config/founder';
import { EXPLORE_DESTINATIONS } from '@/config/publicNav';
import { TIER_DEFAULTS, tierRangeLabel } from '@/content/hpTiers';
import {
  articleJsonLd,
  breadcrumbJsonLd,
  ecosystemListJsonLd,
  founderJsonLd,
} from '@/lib/publicJsonLd';

export type Crumb = { label: string; to?: string };
type JsonLdBlock = Record<string, unknown>;

/** The visible breadcrumb trail for a public page. */
const TRAILS: Record<string, Crumb[]> = {
  '/explore': [{ label: 'Home', to: '/' }, { label: 'Explore' }],
  '/explore/events': [
    { label: 'Home', to: '/' },
    { label: 'Explore', to: '/explore' },
    { label: 'Events' },
  ],
  '/explore/marketplace': [
    { label: 'Home', to: '/' },
    { label: 'Explore', to: '/explore' },
    { label: 'Marketplace' },
  ],
  '/about': [{ label: 'Home', to: '/' }, { label: 'About Holy Grills' }],
  '/our-founder': [{ label: 'Home', to: '/' }, { label: 'Our Founder' }],
  '/our-ecosystem': [{ label: 'Home', to: '/' }, { label: 'Our Ecosystem' }],
  '/food': [{ label: 'Home', to: '/' }, { label: 'Food & Ordering' }],
  '/holy-points': [{ label: 'Home', to: '/' }, { label: 'Holy Points' }],
  '/businesses': [{ label: 'Home', to: '/' }, { label: 'For Businesses & Partners' }],
  '/news': [{ label: 'Home', to: '/' }, { label: 'News & Stories' }],
};

export function trailFor(path: string): Crumb[] {
  if (path.startsWith('/news/')) {
    const post = findNewsPost(path.slice('/news/'.length));
    return [
      { label: 'Home', to: '/' },
      { label: 'News & Stories', to: '/news' },
      ...(post ? [{ label: post.title }] : []),
    ];
  }
  return TRAILS[path] || [{ label: 'Home', to: '/' }];
}

/**
 * The extra blocks a public page carries. Pages that are not part of the public
 * information set (the homepage, menu, events, terms, the vendor page…) return an
 * empty list: they keep exactly the global identity they shipped with, and no
 * single-item breadcrumb is invented for them.
 */
export function pageJsonLdFor(path: string): JsonLdBlock[] {
  // The FAQ answers on the page are the FAQ answers in the markup, word for
  // word, because both read the same list. This is the block an assistant is
  // most likely to quote, so it must never drift from what a student reads.
  if (path === '/faq') {
    return [
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQS.map((entry) => ({
          '@type': 'Question',
          name: entry.q,
          acceptedAnswer: { '@type': 'Answer', text: entry.a },
        })),
      },
    ];
  }
  if (!TRAILS[path] && !path.startsWith('/news/')) return [];
  const trail = trailFor(path);
  const blocks: JsonLdBlock[] = [breadcrumbJsonLd(trail)];

  if (path === '/our-founder') blocks.push(founderJsonLd(FOUNDER.name));

  // The four tiers are individually described on the page, so they are also
  // individually listed here — a crawler can read each tier's range and rate
  // without parsing the visual ladder.
  if (path === '/holy-points') {
    blocks.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Holy Grills membership tiers',
      itemListElement: TIER_DEFAULTS.map((tier, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: `${tier.name} tier`,
        description: `${tierRangeLabel(tier, TIER_DEFAULTS)} earned in the 120-day window · ${tier.multiplier.toFixed(2)}× food HP. ${tier.summary}`,
        url: `${APP_CONFIG.domain}/holy-points#tiers`,
      })),
    });
  }

  if (path === '/our-ecosystem') {
    blocks.push(ecosystemListJsonLd(EXPLORE_DESTINATIONS.map(({ label, to }) => ({ label, to }))));
  }

  if (path.startsWith('/news/')) {
    const post = findNewsPost(path.slice('/news/'.length));
    if (post) {
      blocks.unshift(
        articleJsonLd({
          title: post.title,
          description: post.description,
          path,
          published: post.published,
        }) as JsonLdBlock,
      );
    }
  }

  // `/news` itself lists real articles: an ItemList helps a crawler see them as
  // a collection rather than seven unrelated links.
  if (path === '/news') {
    blocks.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: NEWS_POSTS.map((post, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: post.title,
        url: `${APP_CONFIG.domain}/news/${post.slug}`,
      })),
    });
  }

  return blocks;
}
