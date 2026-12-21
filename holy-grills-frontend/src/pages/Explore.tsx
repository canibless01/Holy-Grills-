import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicPage } from '@/components/public/PublicPage';
import { AVAILABILITY_TONE, EXPLORE_DESTINATIONS } from '@/config/publicNav';

const META = metaForPath('/explore');
const TRAIL = trailFor(META.path);

/**
 * Explore — the hub behind the header's Explore control.
 *
 * It answers "what is in here, and what can I actually use?" in one screen: the
 * five parts of the ecosystem, each with its real availability, each linking to
 * the page that owns the detail. The header dropdown and the footer read the same
 * model (`src/config/publicNav.ts`), so the three surfaces cannot drift.
 *
 * The `community` anchor is the destination used by the nav's "Community &
 * participation" entry, which is why the section carries an id.
 */
export default function Explore() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />
      <PublicPage
        eyebrow="Explore"
        title="Everything inside Holy Grills."
        trail={TRAIL}
        intro="Food, rewards, events, businesses and the community around them — one ecosystem, not a set of unrelated services. Here is what each part is, and what you can use today."
      >
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {EXPLORE_DESTINATIONS.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className="group flex h-full flex-col rounded-2xl bg-card border border-border p-5 shadow-card hover:border-primary/40 transition-colors"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="font-heading font-extrabold text-base text-foreground">{item.label}</span>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${AVAILABILITY_TONE[item.availability].chip}`}>
                    {item.status}
                  </span>
                </span>
                <span className="mt-2 text-sm text-muted-foreground leading-relaxed">{item.blurb}</span>
                <span className="mt-auto pt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                  Open <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <section id="community" aria-labelledby="community-heading" className="max-w-3xl scroll-mt-24">
          <span className="hg-eyebrow">Community &amp; participation</span>
          <h2 id="community-heading" className="font-heading font-extrabold text-lg sm:text-xl text-foreground mt-0.5">
            The part that makes the rest matter.
          </h2>
          <div className="mt-3 space-y-3 text-sm text-muted-foreground leading-relaxed">
            <p>
              Holy Grills started as a community before it was a kitchen, and participation is still the point.
              Students can order together, show up to events, earn Holy Points for eligible activity, and bring
              other people in — the platform is built to make those interactions easier, not to replace them.
            </p>
            <p>
              For organisers and businesses, the same network is a way to reach students where they already are:
              through food, through events and through the people who take part.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/events" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-border bg-card text-sm font-bold text-foreground">
              Events
            </Link>
            <Link to="/businesses" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-border bg-card text-sm font-bold text-foreground">
              For Businesses &amp; Partners
            </Link>
            <Link to="/our-ecosystem" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-border bg-card text-sm font-bold text-foreground">
              Our Ecosystem
            </Link>
          </div>
        </section>

        <section className="max-w-3xl rounded-3xl bg-gradient-dark text-beige-soft p-6 sm:p-8 shadow-card">
          <h2 className="font-heading font-extrabold text-xl text-white">Ready to eat?</h2>
          <p className="mt-2 text-sm leading-relaxed">
            You do not need to understand the whole platform to order food. Pick your campus, browse what is
            available and check out — as a guest or signed in.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link to="/menu" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-gradient-cta text-white text-sm font-bold">
              Order Food
            </Link>
            <Link to="/holy-points" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full border border-white/25 text-sm font-bold text-white">
              How Holy Points work
            </Link>
          </div>
        </section>
      </PublicPage>
    </>
  );
}
