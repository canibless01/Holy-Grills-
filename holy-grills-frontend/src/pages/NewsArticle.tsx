import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, ChevronLeft } from 'lucide-react';
import SEO from '@/components/SEO';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, PageHead } from '@/components/public/PublicUI';
import { NEWS_POSTS_BY_DATE, findNewsPost, formatNewsDate } from '@/content/newsPosts';
import PageNotFound from '@/lib/PageNotFound';

/**
 * One news article. Static content, so an unknown slug is a real 404 rather than
 * an empty page — a crawler should not index a URL with nothing behind it.
 */
export default function NewsArticle() {
  const { slug } = useParams();
  const post = slug ? findNewsPost(slug) : undefined;

  if (!post) return <PageNotFound />;

  const path = `/news/${post.slug}`;
  const related = NEWS_POSTS_BY_DATE.filter((item) => item.slug !== post.slug).slice(0, 3);

  return (
    <>
      <SEO title={post.title} description={post.description} path={path} type="article" jsonLd={pageJsonLdFor(path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow={post.category}
          title={post.title}
          lead={post.description}
          trail={trailFor(path)}
        />

        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border pb-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            <time dateTime={post.published}>{formatNewsDate(post.published)}</time>
          </span>
          <span aria-hidden="true">·</span>
          <span>Holy Grills team</span>
        </p>

        <article className="mx-auto max-w-3xl space-y-3 text-sm leading-relaxed text-muted-foreground">
          {post.blocks.map((block, index) => {
            if (block.type === 'h2') {
              return (
                <h2 key={index} className="pt-2 font-heading text-base font-extrabold text-foreground sm:text-lg">
                  {block.text}
                </h2>
              );
            }
            if (block.type === 'ul') {
              return (
                <ul key={index} className="space-y-1.5">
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
                <blockquote key={index} className="rounded-xl border-l-4 border-primary bg-muted/40 px-4 py-3 text-sm font-semibold text-foreground">
                  {block.text}
                </blockquote>
              );
            }
            return <p key={index}>{block.text}</p>;
          })}
        </article>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Link to="/news" className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> All stories
          </Link>
          <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Explore the Menu</Link>
          <span className="ml-auto text-[11px] text-muted-foreground">Published by the Holy Grills team</span>
        </div>

        <section aria-labelledby="related-heading">
          <h2 id="related-heading" className="mb-2 font-heading text-lg font-extrabold text-foreground">Keep reading</h2>
          <ul className="grid gap-2.5 sm:grid-cols-3">
            {related.map((item) => (
              <li key={item.slug}>
                <Card className="flex h-full flex-col p-4">
                  <span className="hg-eyebrow">{item.category}</span>
                  <p className="mt-0.5 text-sm font-bold leading-snug text-foreground">{item.title}</p>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
                  <Link to={`/news/${item.slug}`} className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-bold text-primary">
                    Read <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
