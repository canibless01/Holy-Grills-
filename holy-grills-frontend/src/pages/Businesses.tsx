import { Link } from 'react-router-dom';
import { ArrowRight, Building2, CalendarDays, Handshake, MapPin, Store, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, PageHero, PullQuote, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';

const META = metaForPath('/businesses');
const TRAIL = trailFor(META.path);

const BUSINESS_OPPORTUNITIES = [
  'Reaching relevant student communities.',
  'Business campaigns and promotions.',
  'Participation-driven engagement.',
  'Marketplace participation when it activates.',
  'Student-focused communication.',
  'Collaboration with community initiatives.',
];

const ORGANISER_OPPORTUNITIES = [
  'Connecting events with student communities.',
  'Promoting relevant experiences.',
  'Supporting registration and participation.',
  'Exploring event partnerships and catering.',
];

/**
 * For Businesses & Partners.
 *
 * Written to be useful without over-claiming. It describes the kinds of
 * collaboration the platform is built to support, keeps the marketplace marked
 * as awaiting activation, and makes no promise about reach, attendance or
 * campaign outcomes — none of which can be evidenced.
 */
export default function Businesses() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          tone="image"
          image="/photos/catering-fire.jpg"
          imagePosition="center"
          trail={TRAIL}
          eyebrow="For Businesses & Partners"
          title="Connect with the"
          accent="campus community."
          lead="Holy Grills is building a student ecosystem that brings together food, participation, businesses, events and experiences. We recognise that businesses and organisers need more effective ways to reach students, build relationships and encourage meaningful engagement."
          actions={
            <>
              <Link to="/contact" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                <Handshake className="h-4 w-4" aria-hidden="true" /> Contact Holy Grills
              </Link>
              <Link to="/explore/marketplace" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                Marketplace status
              </Link>
            </>
          }
          footnotes="Catering, partnerships, sponsorships and campus collaboration — agreed case by case."
        />

        <section aria-labelledby="opportunities-heading">
          <SectionHead
            eyebrow="Opportunities"
            title="Two ways in, depending on what you do."
            lead="Depending on the service and partnership arrangement, the shape of the collaboration changes. Here is what each kind of partner can expect to discuss."
          />
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <article className="flex h-full flex-col rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-cta text-white shadow-glow">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="font-heading text-base font-extrabold leading-snug text-foreground sm:text-lg">Opportunities for businesses</h2>
              </div>
              <ul className="mt-4 space-y-2">
                {BUSINESS_OPPORTUNITIES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <Link to="/contact" className="mt-auto pt-5 inline-flex items-center gap-1 text-xs font-bold text-primary">
                Talk about a business partnership <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </article>

            <article className="flex h-full flex-col rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-brand text-white shadow-glow">
                  <CalendarDays className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="font-heading text-base font-extrabold leading-snug text-foreground sm:text-lg">Opportunities for event organisers</h2>
              </div>
              <ul className="mt-4 space-y-2">
                {ORGANISER_OPPORTUNITIES.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <Link to="/contact" className="mt-auto pt-5 inline-flex items-center gap-1 text-xs font-bold text-primary">
                Talk about an event <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </article>
          </div>
        </section>

        <Bed tone="dark" id="catering">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip tone="dark">Catering</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-white sm:text-2xl">Feeding a gathering.</h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-beige-soft/85">
                <p>
                  Holy Grills catered for a campus event on 27 November 2026 with approximately 67 registered users and
                  participants on the platform. That is a single event, not a general claim about capacity or reach.
                </p>
                <p>
                  Catering requirements, menu and arrangements are agreed per event. Tell us the date, the headcount
                  and the setting and we will come back with what is possible.
                </p>
              </div>
              <Link to="/contact" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                Plan a catering job <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-3xl border border-white/12">
                <img src="/photos/catering-fire.jpg" alt="Students holding plates of grilled chicken and chips at a campus event" loading="lazy" decoding="async" className="h-52 w-full object-cover sm:h-60" />
              </div>
              <PullQuote cite="27 November 2026 · campus event" invert>
                Catering is planned per event: date, headcount and setting first — then the menu.
              </PullQuote>
            </div>
          </div>
        </Bed>

        <Bed tone="cream" id="honesty">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip>Straight answers</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-foreground sm:text-2xl">What we will not claim.</h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  We will not publish reach figures, guaranteed attendance or campaign outcomes we cannot evidence.
                  Numbers reported for the platform (for example visits and active users in the first weeks after
                  launch) are always given with their timeframe and are never presented as current live metrics.
                </p>
                <p>
                  The marketplace exists in our infrastructure but is not yet activated for general use. We will say so
                  until it is.
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to="/explore/marketplace" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">
                  <Store className="h-3.5 w-3.5" aria-hidden="true" /> Marketplace status
                </Link>
                <Link to="/our-ecosystem" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">
                  How the ecosystem fits together
                </Link>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-border bg-card p-5 shadow-card">
                <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
                <p className="mt-2 font-heading text-sm font-extrabold text-foreground">Based around FUTA, Akure.</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Speaking directly with the team is the fastest route. Contact details are on the Contact page and in
                  the footer.
                </p>
                <div className="mt-3 flex justify-end">
                  <MascotStandee mascot="peace" className="w-20" alt="Holy Grills mascot" />
                </div>
              </div>
            </div>
          </div>
        </Bed>

        <Bed tone="fire">
          <div className="grid gap-5 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-9">
              <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/80">
                <Handshake className="h-4 w-4" aria-hidden="true" /> Let&rsquo;s work together
              </p>
              <h2 className="mt-2 font-heading text-xl font-extrabold text-white sm:text-2xl">
                We are interested in collaborations that create genuine value.
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">
                Value for students first, and for the communities around them. If that is what you are building, we
                would like to hear about it.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link to="/contact" className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-3 text-sm font-bold text-foreground">
                  Contact Holy Grills <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link to="/events" className="inline-flex items-center gap-1.5 rounded-full border border-white/40 px-5 py-3 text-sm font-bold text-white">
                  <Users className="h-4 w-4" aria-hidden="true" /> See events
                </Link>
              </div>
            </div>
            <div className="flex justify-center lg:col-span-3 lg:justify-end">
              <MascotStandee mascot="cheering" className="w-28 sm:w-36" alt="Holy Grills mascot cheering" />
            </div>
          </div>
        </Bed>

        <CTAPanel
          title="Have something in mind?"
          body="A sponsorship, a stall, a campaign, a catered event — tell us the shape of it and we will tell you honestly whether it fits."
          primary={{ to: '/contact', label: 'Contact Holy Grills' }}
          secondary={{ to: '/our-founder', label: 'Meet the founder' }}
          mascot={<MascotStandee mascot="waving" className="w-24 sm:w-32" alt="Holy Grills mascot waving" />}
        />
      </div>
    </>
  );
}
