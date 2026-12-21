import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, ChevronRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Thumb } from '@/components/public/PublicUI';
import { newsImage } from '@/config/publicImages';
import { NEWS_POSTS_BY_DATE, formatNewsDate } from '@/content/newsPosts';

const META = metaForPath('/news');
const TRAIL = trailFor(META.path);

const slugify = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/**
 * News & Stories — an editorial index.
 *
 * One featured story, then every remaining article grouped under its real
 * category in compact listing rows. All seven articles are links with their own
 * titles, summaries and dates in the first paint, so the page reads as a
 * magazine and indexes as an archive. Content stays in `src/content/newsPosts.ts`;
 * no URL, category, date or summary is changed here.
 */
export default function News() {
  const [lead, ...rest] = NEWS_POSTS_BY_DATE;

  const groups = rest.reduce<Record<string, typeof rest>>((accumulator, post) => {
    (accumulator[post.category] = accumulator[post.category] || []).push(post);
    return accumulator;
  }, {});
  const categories = Object.keys(groups);

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        {/* Masthead */}
        <header>
          <span className="hg-eyebrow">News &amp; Stories</span>
          <h1 className="mt-1 max-w-3xl font-heading text-2xl font-extrabold leading-tight text-foreground sm:text-3xl">
            What we are building, and why.
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Updates from the team, in the order things actually happened. Short archive — we only publish when there is
            something to say.
          </p>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Link to="/" className="hover:text-foreground">Home</Link>
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            <span aria-current="page">News</span>
          </div>
        </header>

        {/* Featured story */}
        {lead && (
          <article className="group relative overflow-hidden rounded-3xl border border-border bg-card">
            <Link to={`/news/${lead.slug}`} className="grid sm:grid-cols-12">
              <div className="relative sm:col-span-7">
                <Thumb src={newsImage(0).src} alt="" className="h-52 w-full sm:h-full" />
                <span className="absolute left-3 top-3 rounded-full bg-foreground/85 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-background">
                  Featured story
                </span>
              </div>
              <div className="flex flex-col gap-2 p-5 sm:col-span-5 sm:p-6">
                <span className="hg-eyebrow">{lead.category}</span>
                <h2 className="font-heading text-xl font-extrabold leading-snug text-foreground group-hover:text-primary">
                  {lead.title}
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">{lead.description}</p>
                <div className="mt-auto flex items-center gap-3 pt-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    <time dateTime={lead.published}>{formatNewsDate(lead.published)}</time>
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-primary">
                    Read the story <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </Link>
          </article>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Archive, grouped by real category */}
          <div className="space-y-5 lg:col-span-8">
            <div className="flex items-end justify-between gap-2">
              <h2 className="font-heading text-lg font-extrabold text-foreground">The archive</h2>
              <span className="text-[11px] text-muted-foreground">{rest.length} more stories</span>
            </div>

            {categories.map((category) => (
              <section key={category} id={slugify(category)} aria-labelledby={`${slugify(category)}-heading`}>
                <div className="mb-1.5 flex items-center gap-2 border-b border-border pb-1.5">
                  <h3 id={`${slugify(category)}-heading`} className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">
                    {category}
                  </h3>
                  <span className="text-[10px] font-bold text-muted-foreground">{groups[category].length}</span>
                </div>
                <ul className="divide-y divide-border/70">
                  {groups[category].map((post) => (
                    <li key={post.slug}>
                      <Link to={`/news/${post.slug}`} className="group flex gap-3 py-3 sm:gap-4">
                        <div className="hidden w-24 shrink-0 overflow-hidden rounded-xl sm:block">
                          <Thumb src={newsImage(0).src} alt="" className="h-16 w-full" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <time dateTime={post.published} className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                              {formatNewsDate(post.published)}
                            </time>
                          </div>
                          <h4 className="mt-0.5 text-sm font-bold leading-snug text-foreground group-hover:text-primary">{post.title}</h4>
                          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{post.description}</p>
                        </div>
                        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-border transition-all group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* Side rail */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-border bg-card p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">Sections</p>
              <ul className="mt-2 space-y-1.5">
                {categories.map((category) => (
                  <li key={category}>
                    <a href={`#${slugify(category)}`} className="flex items-center justify-between gap-2 text-xs font-semibold text-foreground hover:text-primary">
                      {category}
                      <span className="text-[10px] font-bold text-muted-foreground">{groups[category].length}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl bg-gradient-dark p-4 text-white">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-accent">Follow the story</p>
              <p className="mt-1 font-heading text-base font-extrabold leading-snug">The whole company, page by page.</p>
              <div className="mt-2.5 flex flex-col gap-1.5 text-xs">
                <Link to="/about" className="inline-flex items-center gap-1 font-bold text-white/85 hover:text-white">
                  About Holy Grills <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
                <Link to="/our-founder" className="inline-flex items-center gap-1 font-bold text-white/85 hover:text-white">
                  Our Founder <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
                <Link to="/our-ecosystem" className="inline-flex items-center gap-1 font-bold text-white/85 hover:text-white">
                  The Ecosystem <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4">
              <p className="text-sm font-bold text-foreground">Something happening on campus?</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Tell us about it and we will see if it belongs here.</p>
              <Link to="/contact" className="mt-2 inline-flex text-xs font-bold text-primary">Get in touch →</Link>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
