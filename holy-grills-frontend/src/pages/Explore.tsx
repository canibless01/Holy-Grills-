import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, CalendarDays, Gift, Store, Users, Utensils } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PageHead } from '@/components/public/PublicUI';
import { EXPLORE_DESTINATIONS } from '@/config/publicNav';

const META = metaForPath('/explore');
const TRAIL = trailFor(META.path);

const ICONS: Record<string, JSX.Element> = {
  '/food': <Utensils className="h-4 w-4" aria-hidden="true" />,
  '/holy-points': <Gift className="h-4 w-4" aria-hidden="true" />,
  '/explore/events': <CalendarDays className="h-4 w-4" aria-hidden="true" />,
  '/explore/marketplace': <Store className="h-4 w-4" aria-hidden="true" />,
  '/explore#community': <Users className="h-4 w-4" aria-hidden="true" />,
};

/**
 * Explore: the index of the five parts, as one editorial list.
 *
 * One row per part, status word included, so it reads as a contents page rather
 * than five competing cards. The header menu and footer read the same model
 * (`src/config/publicNav.ts`), so the three surfaces cannot drift apart.
 */
export default function Explore() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-7">
        <PageHead
          eyebrow="Explore"
          title="Everything inside Holy Grills."
          lead="Five parts, one platform. Each line says what it is and whether you can use it today."
          trail={TRAIL}
        />

        <ol className="divide-y divide-border border-y border-border">
          {EXPLORE_DESTINATIONS.map((item, index) => (
            <li key={item.to}>
              <Link to={item.to} className="group flex items-start gap-3 py-4 sm:items-center sm:gap-5">
                <span className="mt-0.5 hidden w-6 shrink-0 text-[10px] font-extrabold tabular-nums text-muted-foreground sm:block">
                  0{index + 1}
                </span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  {ICONS[item.to] || <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-extrabold text-foreground group-hover:text-primary">{item.label}</span>
                    <span className={`text-[9px] font-extrabold uppercase tracking-wider ${
                      item.availability === 'awaiting-activation' ? 'text-muted-foreground' : 'text-success'
                    }`}>{item.status}</span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{item.blurb}</span>
                </span>
                <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-primary transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 sm:mt-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>

        <section id="community" aria-labelledby="community-heading" className="rounded-3xl bg-gradient-dark p-5 text-white sm:p-6">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-accent">Community</span>
          <h2 id="community-heading" className="mt-1 font-heading text-xl font-extrabold leading-snug">
            Participation is the point.
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-white/80">
            Holy Grills started as a community before it was a kitchen. Order together, show up to events, earn HP for
            what you do, and bring people with you. The platform is built to make that easier, not to replace it.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/events" className="rounded-full bg-white px-4 py-2.5 text-xs font-bold text-foreground">See What&rsquo;s Happening</Link>
            <Link to="/businesses" className="rounded-full border border-white/40 px-4 py-2.5 text-xs font-bold text-white">Work with us</Link>
            <Link to="/our-ecosystem" className="rounded-full border border-white/40 px-4 py-2.5 text-xs font-bold text-white">The ecosystem</Link>
          </div>
        </section>
      </div>
    </>
  );
}
