/**
 * Page-level structured data for the public information pages.
 * ============================================================================
 * The global identity (one `Restaurant` block + one `WebSite` block) is emitted
 * on every page by `useSEO` and is covered by a build gate
 * (`scripts/test-brand-publication.mjs`: exactly one business block, identical
 * static and runtime). Nothing here may duplicate or contradict it — these
 * builders only *reference* it by `@id`.
 *
 * Rules applied:
 *   · only verified facts (company name, site, founder name and role, article
 *     metadata that we author ourselves);
 *   · no ratings, review counts, awards, prices or addresses that the company
 *     has not published;
 *   · breadcrumbs come from the same trail the page renders visibly.
 */
import APP_CONFIG from '@/config/app.config';
import { absoluteUrl } from '@/lib/seoJsonLd';

const businessId = () => `${APP_CONFIG.domain}/#business`;

/** BreadcrumbList for a public trail: [{label, to}] — `to` omitted on the last item. */
export const breadcrumbJsonLd = (trail: { label: string; to?: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: trail.map((crumb, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: crumb.label,
    ...(crumb.to ? { item: `${APP_CONFIG.domain}${crumb.to}` } : {}),
  })),
});

/** The founder as a Person, tied to the company identity rather than floating free. */
export const founderJsonLd = (name: string, path = '/our-founder') => ({
  '@context': 'https://schema.org',
  '@type': 'Person',
  '@id': `${APP_CONFIG.domain}${path}#founder`,
  name,
  alternateName: 'Canibless',
  jobTitle: 'Founder & CEO',
  worksFor: { '@id': businessId() },
  url: `${APP_CONFIG.domain}${path}`,
  ...(absoluteUrl('/og-cover.jpg') ? { image: absoluteUrl('/og-cover.jpg') } : {}),
});

/** An authored article. Author is the company, which is the honest attribution. */
export const articleJsonLd = ({
  title,
  description,
  path,
  published,
}: {
  title: string;
  description: string;
  path: string;
  published: string;
}) => ({
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: title,
  description,
  datePublished: published,
  dateModified: published,
  mainEntityOfPage: `${APP_CONFIG.domain}${path}`,
  url: `${APP_CONFIG.domain}${path}`,
  image: absoluteUrl('/og-cover.jpg'),
  author: { '@type': 'Organization', name: APP_CONFIG.name, url: APP_CONFIG.domain },
  publisher: { '@id': businessId() },
});

/** A list of the ecosystem surfaces, pointing at the real pages. */
export const ecosystemListJsonLd = (items: { label: string; to: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  itemListElement: items.map((item, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: item.label,
    url: `${APP_CONFIG.domain}${item.to}`,
  })),
});
