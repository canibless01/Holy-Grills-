import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicPage } from '@/components/public/PublicPage';
import { NEWS_POSTS_BY_DATE, formatNewsDate } from '@/content/newsPosts';

const META = metaForPath('/news');
const TRAIL = trailFor(META.path);

/**
 * News & Stories index.
 *
 * Every article is rendered here as a real link with its own summary, so the
 * index is a usable page for a reader and a crawlable path for a search engine.
 * Content lives in `src/content/newsPosts.ts` — one source, seven routes.
 */
export default function News() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />
      <PublicPage
        eyebrow="News & Stories"
        title="What we are building, and why."
        trail={TRAIL}
        intro="Company updates, product stories, campus life, events and the technology underneath — written by the team, in the order things actually happened."
      >
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {NEWS_POSTS_BY_DATE.map((post) => (
            <li key={post.slug}>
              <Link
                to={`/news/${post.slug}`}
                className="flex h-full flex-col rounded-2xl bg-card border border-border p-5 shadow-card hover:border-primary/40 transition-colors"
              >
                <span className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-primary">
                  {post.category}
                </span>
                <h2 className="font-heading font-extrabold text-base text-foreground mt-1.5 leading-snug">{post.title}</h2>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{post.description}</p>
                <span className="mt-auto pt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                    <time dateTime={post.published}>{formatNewsDate(post.published)}</time>
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-primary">
                    Read <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <p className="max-w-3xl text-xs text-muted-foreground">
          We publish when there is something worth saying. Numbers appear with the timeframe they belong to and
          are never presented as current live metrics.
        </p>
      </PublicPage>
    </>
  );
}
