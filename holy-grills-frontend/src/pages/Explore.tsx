import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Flame, Gift, Store, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, FeatureTile, PageHero, PullQuote, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import { AVAILABILITY_TONE, EXPLORE_DESTINATIONS } from '@/config/publicNav';

const META = metaForPath('/explore');
const TRAIL = trailFor(META.path);

const DESTINATION_ICONS: Record<string, JSX.Element> = {
  '/food': <Flame className="w-5 h-5" aria-hidden="true" />,
  '/holy-points': <Gift className="w-5 h-5" aria-hidden="true" />,
  '/events': <CalendarDays className="w-5 h-5" aria-hidden="true" />,
  '/explore/marketplace': <Store className="w-5 h-5" aria-hidden="true" />,
};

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
  const [first, second, ...rest] = EXPLORE_DESTINATIONS;

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          size="compact"
          tone="dark"
          trail={TRAIL}
          eyebrow="Explore"
          title="Everything inside Holy Grills."
          accent="One ecosystem, five parts."
          lead="Food, rewards, events, businesses and the community around them — not a set of unrelated services. Here is what each part is, and what you can use today."
          actions={
            <>
              <Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                <Flame className="h-4 w-4" aria-hidden="true" /> Order Food
              </Link>
              <Link to="/holy-points" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                How Holy Points work
              </Link>
            </>
          }
        />

        <section aria-labelledby="parts-heading">
          <SectionHead
            eyebrow="The five parts"
            title="Pick the one you need today."
            lead="Each card states what it is and whether it is live, developing or awaiting activation. Nothing on this page is aspirational marketing — the labels come from the same config the navigation reads."
          />

          <div className="mt-4 grid gap-3 lg:grid-cols-12">
            {[first, second].map((item, index) => (
              <div key={item.to} className="lg:col-span-6">
                <Link
                  to={item.to}
                  className="group relative flex h-full min-h-[13rem] flex-col justify-between overflow-hidden rounded-3xl border border-border bg-card p-5 shadow-card transition-transform hover:-translate-y-0.5 sm:p-6"
                >
                  <div
                    className={`pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full blur-3xl transition-opacity group-hover:opacity-100 ${index === 0 ? 'bg-primary/20' : 'bg-accent/20'}`}
                    aria-hidden="true"
                  />
                  <div className="relative">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-cta text-white shadow-glow">
                        {DESTINATION_ICONS[item.to] || <Flame className="h-5 w-5" aria-hidden="true" />}
                      </span>
                      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${AVAILABILITY_TONE[item.availability].chip}`}>
                        {item.status}
                      </span>
                    </div>
                    <h3 className="mt-4 font-heading text-xl font-extrabold text-foreground">{item.label}</h3>
                    <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{item.blurb}</p>
                  </div>
                  <span className="relative mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-primary">
                    Open {item.label} <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {rest.map((item) => (
              <FeatureTile
                key={item.to}
                icon={DESTINATION_ICONS[item.to] || <Flame className="w-5 h-5" aria-hidden="true" />}
                title={item.label}
                body={item.blurb}
                to={item.to}
                action={`Open ${item.label}`}
                status={item.status}
              />
            ))}
          </div>
        </section>

        <Bed tone="cream">
          <div id="community" className="grid scroll-mt-24 gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip><Users className="w-3 h-3" aria-hidden="true" /> Community &amp; participation</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-foreground sm:text-2xl">
                The part that makes the rest matter.
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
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
                <Link to="/events" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Events</Link>
                <Link to="/businesses" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">For Businesses &amp; Partners</Link>
                <Link to="/our-ecosystem" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">Our Ecosystem</Link>
              </div>
            </div>
            <div className="lg:col-span-5">
              <PullQuote cite="How the platform is designed">
                Students participate, businesses reach them, and the community gets a reason to come back.
              </PullQuote>
              <div className="mt-2 flex justify-end">
                <MascotStandee mascot="hips" className="w-32 sm:w-40" alt="Holy Grills mascot with hands on hips" />
              </div>
            </div>
          </div>
        </Bed>

        <CTAPanel
          title="Ready to eat?"
          body="You do not need to understand the whole platform to order food. Pick your campus, browse what is available and check out — as a guest or signed in."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/holy-points', label: 'How Holy Points work' }}
          mascot={<MascotStandee mascot="cheering" className="w-24 sm:w-32" alt="Holy Grills mascot cheering" />}
        />
      </div>
    </>
  );
}
