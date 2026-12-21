import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Newspaper } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, ImageTile, PageHero, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import { NEWS_POSTS_BY_DATE, formatNewsDate } from '@/content/newsPosts';

const META = metaForPath('/news');
const TRAIL = trailFor(META.path);

/** Editorial imagery, cycled so consecutive cards never repeat a photo. */
const COVERS = [
  '/photos/one-grill-story.jpg',
  '/photos/campus-grill.jpg',
  '/photos/hostel-table.jpg',
  '/photos/hostel-feast.jpg',
  '/photos/catering-fire.jpg',
];

/**
 * News & Stories index.
 *
 * Every article is rendered here as a real link with its own summary, so the
 * index is a usable page for a reader and a crawlable path for a search engine.
 * Content lives in `src/content/newsPosts.ts` — one source, seven routes.
 */
export default function News() {
  const [lead, ...rest] = NEWS_POSTS_BY_DATE;

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          size="compact"
          tone="brand"
          trail={TRAIL}
          eyebrow="News & Stories"
          title="What we are building,"
          accent="and why."
          lead="Company updates, product stories, campus life, events and the technology underneath — written by the team, in the order things actually happened."
          aside={
            lead ? (
              <Link to={`/news/${lead.slug}`} className="block rounded-3xl border border-white/20 bg-white/10 p-5 backdrop-blur-md transition-colors hover:bg-white/15">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">Latest story</p>
                <p className="mt-2 font-heading text-base font-extrabold leading-snug text-white">{lead.title}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-white/75">{lead.description}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-white">
                  Read it <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Link>
            ) : undefined
          }
        />

        {lead && (
          <section aria-label="Featured story">
            <SectionHead eyebrow="Featured" title="Start here." />
            <Link
              to={`/news/${lead.slug}`}
              className="group mt-3 grid overflow-hidden rounded-3xl border border-border bg-card shadow-card transition-transform hover:-translate-y-0.5 lg:grid-cols-12"
            >
              <div className="relative lg:col-span-7">
                <img src={COVERS[0]} alt="" loading="lazy" decoding="async" className="h-52 w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] sm:h-64 lg:h-full" />
                <span className="absolute left-4 top-4 rounded-full border border-white/25 bg-black/35 px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-white backdrop-blur-sm">
                  {lead.category}
                </span>
              </div>
              <div className="flex flex-col p-5 sm:p-6 lg:col-span-5">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  <time dateTime={lead.published}>{formatNewsDate(lead.published)}</time>
                </p>
                <h2 className="mt-2 font-heading text-xl font-extrabold leading-snug text-foreground sm:text-2xl">{lead.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{lead.description}</p>
                <span className="mt-auto inline-flex items-center gap-1 pt-4 text-xs font-bold text-primary">
                  Read the story <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </div>
            </Link>
          </section>
        )}

        <section aria-labelledby="archive-heading">
          <SectionHead eyebrow="The archive" title="Everything else we have published." lead="No filler posts — the archive is short because we only publish when there is something worth saying." />
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((post, index) => (
              <li key={post.slug}>
                <ImageTile
                  to={`/news/${post.slug}`}
                  image={COVERS[(index + 1) % COVERS.length]}
                  alt=""
                  kicker={post.category}
                  title={post.title}
                  meta={<time dateTime={post.published}>{formatNewsDate(post.published)}</time>}
                  body={post.description}
                />
              </li>
            ))}
          </ul>
        </section>

        <Bed tone="cream">
          <div className="grid gap-5 sm:grid-cols-12 sm:items-center">
            <div className="sm:col-span-8">
              <Chip><Newspaper className="h-3 w-3" aria-hidden="true" /> Editorial standard</Chip>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                We publish when there is something worth saying. Numbers appear with the timeframe they belong to and
                are never presented as current live metrics.
              </p>
            </div>
            <div className="flex justify-center sm:col-span-4">
              <MascotStandee mascot="thinking" className="w-24 sm:w-28" alt="Holy Grills mascot thinking" />
            </div>
          </div>
        </Bed>

        <CTAPanel
          title="More than reading."
          body="Order a plate, see how Holy Points work, or come to an event — the stories come from the same place."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/our-story', label: 'Our Story' }}
          mascot={<MascotStandee mascot="hips" className="w-24 sm:w-32" alt="Holy Grills mascot with hands on hips" />}
        />
      </div>
    </>
  );
}
