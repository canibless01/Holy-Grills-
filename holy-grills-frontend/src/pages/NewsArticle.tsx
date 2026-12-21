import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, ChevronLeft } from 'lucide-react';
import SEO from '@/components/SEO';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, ImageTile, PageHero, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import { NEWS_POSTS_BY_DATE, findNewsPost, formatNewsDate } from '@/content/newsPosts';
import PageNotFound from '@/lib/PageNotFound';

const COVERS = [
  '/photos/one-grill-story.jpg',
  '/photos/campus-grill.jpg',
  '/photos/hostel-table.jpg',
  '/photos/hostel-feast.jpg',
  '/photos/catering-fire.jpg',
];

/**
 * A single News & Stories article.
 *
 * The route is `/news/:slug` and the content is static, so an unknown slug is a
 * real 404 (PageNotFound) rather than an empty page — a crawler should not index
 * a URL that has nothing behind it.
 *
 * Metadata is per-article: unique title, description, canonical and an Article
 * block whose author and publisher resolve to the one company identity.
 */
export default function NewsArticle() {
  const { slug } = useParams();
  const post = slug ? findNewsPost(slug) : undefined;

  if (!post) return <PageNotFound />;

  const path = `/news/${post.slug}`;
  const trail = trailFor(path);
  const index = NEWS_POSTS_BY_DATE.findIndex((item) => item.slug === post.slug);
  const cover = COVERS[(index < 0 ? 0 : index) % COVERS.length];
  const related = NEWS_POSTS_BY_DATE.filter((item) => item.slug !== post.slug).slice(0, 3);

  return (
    <>
      <SEO
        title={post.title}
        description={post.description}
        path={path}
        type="article"
        jsonLd={pageJsonLdFor(path)}
      />

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          size="compact"
          tone="image"
          image={cover}
          imagePosition="center"
          trail={trail}
          eyebrow={post.category}
          title={post.title}
          lead={post.description}
          footnotes={
            <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                <time dateTime={post.published}>{formatNewsDate(post.published)}</time>
              </span>
              <span aria-hidden="true">·</span>
              <span>Holy Grills team</span>
            </span>
          }
        />

        <article className="mx-auto max-w-3xl">
          <div className="rounded-3xl border border-border bg-card p-5 shadow-card sm:p-8">
            <div className="space-y-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
              {post.blocks.map((block, blockIndex) => {
                if (block.type === 'h2') {
                  return (
                    <h2 key={blockIndex} className="pt-2 font-heading text-lg font-extrabold text-foreground sm:text-xl">
                      {block.text}
                    </h2>
                  );
                }
                if (block.type === 'ul') {
                  return (
                    <ul key={blockIndex} className="space-y-2">
                      {block.items.map((item) => (
                        <li key={item} className="flex items-start gap-2.5">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  );
                }
                if (block.type === 'quote') {
                  return (
                    <blockquote key={blockIndex} className="rounded-2xl border-l-4 border-primary bg-gradient-soft px-5 py-4 font-heading text-base font-extrabold leading-snug text-foreground">
                      {block.text}
                    </blockquote>
                  );
                }
                return <p key={blockIndex}>{block.text}</p>;
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-5">
              <Link to="/news" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-4 py-2.5 text-xs font-bold text-foreground">
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> All stories
              </Link>
              <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">
                Order Food
              </Link>
              <span className="ml-auto text-[11px] text-muted-foreground">Published by the Holy Grills team</span>
            </div>
          </div>
        </article>

        <section aria-labelledby="related-heading">
          <SectionHead eyebrow="Keep reading" title="More from Holy Grills." />
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {related.map((item, relatedIndex) => (
              <li key={item.slug}>
                <ImageTile
                  to={`/news/${item.slug}`}
                  image={COVERS[(relatedIndex + 2) % COVERS.length]}
                  alt=""
                  kicker={item.category}
                  title={item.title}
                  meta={<time dateTime={item.published}>{formatNewsDate(item.published)}</time>}
                  body={item.description}
                />
              </li>
            ))}
          </ul>
        </section>

        <Bed tone="cream">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-heading text-base font-extrabold text-foreground">Want the next story first?</p>
              <p className="mt-1 text-sm text-muted-foreground">The Fire Feast Squad hears everything early.</p>
            </div>
            <div className="flex items-center gap-3">
              <Link to="/contact" className="rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                Join the squad <ArrowRight className="ml-1 inline h-4 w-4" aria-hidden="true" />
              </Link>
              <MascotStandee mascot="waving" className="hidden w-20 sm:block" alt="Holy Grills mascot waving" />
            </div>
          </div>
        </Bed>
      </div>
    </>
  );
}
