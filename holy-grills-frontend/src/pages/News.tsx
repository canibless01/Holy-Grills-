import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, PageHead, Section, Thumb } from '@/components/public/PublicUI';
import { newsImage } from '@/config/publicImages';
import { NEWS_POSTS_BY_DATE, formatNewsDate } from '@/content/newsPosts';

const META = metaForPath('/news');
const TRAIL = trailFor(META.path);

/**
 * News & Stories index.
 *
 * Every article is a real link with its own summary, so the index works for a
 * reader and for a crawler. Content is static (`src/content/newsPosts.ts`), which
 * means the whole index renders without an API call.
 */
export default function News() {
  const [lead, ...rest] = NEWS_POSTS_BY_DATE;

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="News & Stories"
          title="What we are building, and why."
          lead="Updates from the team, in the order things actually happened."
          trail={TRAIL}
        />

        {lead && (
          <Link to={`/news/${lead.slug}`} className="group grid overflow-hidden rounded-2xl border border-border bg-card sm:grid-cols-12">
            <Thumb src={newsImage(0).src} alt="" className="h-40 sm:col-span-5 sm:h-full" />
            <div className="flex flex-col p-4 sm:col-span-7 sm:p-5">
              <span className="hg-eyebrow">{lead.category}</span>
              <h2 className="mt-0.5 font-heading text-lg font-extrabold leading-snug text-foreground">{lead.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{lead.description}</p>
              <span className="mt-auto inline-flex items-center gap-2 pt-3 text-[11px] text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                <time dateTime={lead.published}>{formatNewsDate(lead.published)}</time>
              </span>
            </div>
          </Link>
        )}

        <Section eyebrow="Archive" title="Everything published" sub="Short archive. We only post when there is something to say.">
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((post, index) => (
              <li key={post.slug}>
                <Card className="flex h-full flex-col p-4">
                  <span className="hg-eyebrow">{post.category}</span>
                  <h3 className="mt-0.5 text-sm font-bold leading-snug text-foreground">{post.title}</h3>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">{post.description}</p>
                  <div className="mt-auto flex items-center justify-between pt-3">
                    <time dateTime={post.published} className="text-[11px] text-muted-foreground">{formatNewsDate(post.published)}</time>
                    <Link to={`/news/${post.slug}`} className="inline-flex items-center gap-1 text-[11px] font-bold text-primary">
                      Read <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
