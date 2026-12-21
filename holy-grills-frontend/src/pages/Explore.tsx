import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Gift, Store, Users, Utensils } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, Chip, PageHead, Section } from '@/components/public/PublicUI';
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
 * Explore — one screen that says what is inside and what is live.
 *
 * Five compact cards, each linking to the page that owns the detail. The header
 * menu and the footer read the same model (`src/config/publicNav.ts`), so the
 * three surfaces cannot drift apart.
 */
export default function Explore() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Explore"
          title="Everything inside Holy Grills."
          lead="Five parts, one platform. Each card tells you what it is and whether you can use it today."
          trail={TRAIL}
        />

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {EXPLORE_DESTINATIONS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group flex flex-col rounded-2xl border border-border bg-card p-4 transition-transform hover:-translate-y-0.5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  {ICONS[item.to] || <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </span>
                <Chip variant={item.availability === 'awaiting-activation' ? 'soft' : 'gold'}>{item.status}</Chip>
              </div>
              <p className="mt-2.5 text-sm font-bold text-foreground">{item.label}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.blurb}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-bold text-primary">
                Open <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>

        <Section id="community" eyebrow="Community" title="Participation is the point">
          <Card className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              Holy Grills started as a community before it was a kitchen. Order together, show up to events, earn HP for
              what you do, and bring people with you — the platform is built to make that easier, not to replace it.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/events" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">See events</Link>
              <Link to="/businesses" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">Work with us</Link>
              <Link to="/our-ecosystem" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">The ecosystem</Link>
            </div>
          </Card>
        </Section>
      </div>
    </>
  );
}
