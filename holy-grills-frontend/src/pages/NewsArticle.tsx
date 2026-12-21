import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import SEO from '@/components/SEO';
import { PublicPage } from '@/components/public/PublicPage';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { NEWS_POSTS_BY_DATE, findNewsPost, formatNewsDate } from '@/content/newsPosts';
import PageNotFound from '@/lib/PageNotFound';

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
      <PublicPage eyebrow={post.category} title={post.title} trail={trail} intro={post.description}>
        <article className="max-w-3xl">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground border-b border-border pb-3">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              <time dateTime={post.published}>{formatNewsDate(post.published)}</time>
            </span>
            <span aria-hidden="true">·</span>
            <span>Holy Grills team</span>
          </p>

          <div className="mt-4 space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
            {post.blocks.map((block, index) => {
              if (block.type === 'h2') {
                return (
                  <h2 key={index} className="font-heading font-extrabold text-lg sm:text-xl text-foreground pt-3">
                    {block.text}
                  </h2>
                );
              }
              if (block.type === 'ul') {
                return (
                  <ul key={index} className="list-disc pl-5 space-y-1.5">
                    {block.items.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                );
              }
              if (block.type === 'quote') {
                return (
                  <blockquote key={index} className="border-l-2 border-primary pl-4 font-semibold text-foreground">
                    {block.text}
                  </blockquote>
                );
              }
              return <p key={index}>{block.text}</p>;
            })}
          </div>
        </article>

        <section aria-labelledby="related-heading" className="max-w-3xl">
          <h2 id="related-heading" className="font-heading font-extrabold text-lg text-foreground">More from Holy Grills</h2>
          <ul className="mt-3 space-y-2">
            {related.map((item) => (
              <li key={item.slug}>
                <Link
                  to={`/news/${item.slug}`}
                  className="flex items-start justify-between gap-3 rounded-2xl bg-card border border-border p-4 hover:border-primary/40 transition-colors"
                >
                  <span>
                    <span className="block text-[10px] font-extrabold uppercase tracking-[0.14em] text-primary">{item.category}</span>
                    <span className="block font-bold text-sm text-foreground mt-0.5">{item.title}</span>
                    <span className="block text-xs text-muted-foreground mt-1">{item.description}</span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-primary shrink-0 mt-1" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/news" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-border bg-card text-sm font-bold text-foreground">
              All stories
            </Link>
            <Link to="/menu" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
              Order Food
            </Link>
          </div>
        </section>
      </PublicPage>
    </>
  );
}
