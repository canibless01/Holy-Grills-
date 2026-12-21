import { Link } from 'react-router-dom';
import { ArrowRight, Building2, CalendarDays, Handshake, Store, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicActions, PublicPage, PublicSection } from '@/components/public/PublicPage';

const META = metaForPath('/businesses');
const TRAIL = trailFor(META.path);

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
      <PublicPage
        eyebrow="For Businesses & Partners"
        title="Connect with the campus community."
        trail={TRAIL}
        intro="Holy Grills is building a student ecosystem that brings together food, participation, businesses, events and experiences."
      >
        <div className="max-w-3xl space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
          <p>
            We recognise that businesses and organisers need more effective ways to reach students, build
            relationships and encourage meaningful engagement. Holy Grills is developing a platform that makes
            these connections easier.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <section className="rounded-2xl bg-card border border-border p-5 shadow-card">
            <span className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-primary" aria-hidden="true" />
              <h2 className="font-heading font-extrabold text-base text-foreground">Opportunities for businesses</h2>
            </span>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Depending on the service and partnership arrangement, opportunities may include:
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              <li>Reaching relevant student communities.</li>
              <li>Business campaigns and promotions.</li>
              <li>Participation-driven engagement.</li>
              <li>Marketplace participation when it activates.</li>
              <li>Student-focused communication.</li>
              <li>Collaboration with community initiatives.</li>
            </ul>
          </section>

          <section className="rounded-2xl bg-card border border-border p-5 shadow-card">
            <span className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-primary" aria-hidden="true" />
              <h2 className="font-heading font-extrabold text-base text-foreground">Opportunities for event organisers</h2>
            </span>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Organisers can work with Holy Grills to reach student communities:
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              <li>Connecting events with student communities.</li>
              <li>Promoting relevant experiences.</li>
              <li>Supporting registration and participation.</li>
              <li>Exploring event partnerships and catering.</li>
            </ul>
          </section>
        </div>

        <PublicSection eyebrow="Catering" title="Feeding a gathering" id="catering">
          <p>
            Holy Grills catered for a campus event on 27 November 2026 with approximately 67 registered users and
            participants on the platform. That is a single event, not a general claim about capacity or reach.
          </p>
          <p>
            Catering requirements, menu and arrangements are agreed per event. Tell us the date, the headcount
            and the setting and we will come back with what is possible.
          </p>
        </PublicSection>

        <PublicSection eyebrow="Straight answers" title="What we will not claim" id="honesty">
          <p>
            We will not publish reach figures, guaranteed attendance or campaign outcomes we cannot evidence.
            Numbers reported for the platform (for example visits and active users in the first weeks after
            launch) are always given with their timeframe and are never presented as current live metrics.
          </p>
          <p>
            The marketplace exists in our infrastructure but is not yet activated for general use. We will say so
            until it is.
          </p>
        </PublicSection>

        <section className="rounded-3xl bg-gradient-dark text-beige-soft p-6 sm:p-8 max-w-3xl shadow-card">
          <span className="flex items-center gap-2 text-accent">
            <Handshake className="w-4 h-4" aria-hidden="true" />
            <span className="text-[11px] font-extrabold uppercase tracking-[0.14em]">Let&rsquo;s work together</span>
          </span>
          <h2 className="font-heading font-extrabold text-xl text-white mt-1.5">
            We are interested in collaborations that create genuine value.
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-beige-soft">
            Value for students first, and for the communities around them. If that is what you are building, we
            would like to hear about it.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link to="/contact" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-gradient-cta text-white text-sm font-bold">
              Contact Holy Grills
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link to="/explore/marketplace" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full border border-white/25 text-sm font-bold text-white">
              <Store className="w-4 h-4" aria-hidden="true" />
              Marketplace status
            </Link>
          </div>
        </section>

        <div className="max-w-3xl">
          <PublicActions
            primary={{ to: '/our-ecosystem', label: 'How the ecosystem fits together' }}
            secondary={{ to: '/events', label: 'See events' }}
          />
          <p className="mt-3 text-xs text-muted-foreground flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            Prefer to talk first? Contact details are on the Contact page and in the footer.
          </p>
        </div>
      </PublicPage>
    </>
  );
}
