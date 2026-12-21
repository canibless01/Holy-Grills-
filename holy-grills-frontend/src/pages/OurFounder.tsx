import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicActions, PublicPage, PublicSection } from '@/components/public/PublicPage';
import FOUNDER from '@/config/founder';

const META = metaForPath('/our-founder');
const TRAIL = trailFor(META.path);

/**
 * Our Founder.
 *
 * A professional identity page: role, the work, and how the company has been
 * built. It contains no education, awards, credentials or personal history —
 * none of that has been verified, and the brief forbids inventing it. The name
 * comes from `src/config/founder.ts` so there is exactly one place to correct
 * spelling or order.
 *
 * There is no portrait yet. Rather than ship a placeholder face or a stock
 * photo, the page uses the brand's own composition and says plainly that the
 * portrait and verified professional links will be added once approved.
 */
export default function OurFounder() {
  return (
    <>
      <SEO
        title={META.title}
        description={META.description}
        path={META.path}
        jsonLd={pageJsonLdFor(META.path)}
      />
      <PublicPage
        eyebrow="Our Founder"
        title="The person behind Holy Grills"
        trail={TRAIL}
        intro="Holy Grills began with an idea about what food could make possible."
      >
        <section className="rounded-3xl bg-gradient-dark text-beige-soft p-6 sm:p-8 max-w-3xl shadow-card">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-accent">{FOUNDER.role}</p>
          <p className="font-heading font-extrabold text-2xl sm:text-3xl text-white mt-1">{FOUNDER.name}</p>
          <p className="mt-3 text-sm leading-relaxed text-beige-soft">
            What started as an effort to build a community around food has developed into a wider ambition to
            connect students with the people, businesses, events, opportunities and experiences around them.
          </p>
        </section>

        <PublicSection eyebrow="The role" title="Leading the vision, end to end" id="role">
          <p>
            As Founder and CEO of Holy Grills, {FOUNDER.shortName} leads the development of this vision,
            bringing together brand strategy, business development, product thinking and technology.
          </p>
          <p>
            The journey has involved learning directly from customers, testing products, refining operations
            and developing digital infrastructure to support a larger student ecosystem.
          </p>
          <p>
            Rather than treating technology as a separate part of the business, the company has approached it
            as a foundation for making the ecosystem scalable across university communities.
          </p>
        </PublicSection>

        <PublicSection eyebrow="Building Holy Grills" title="What the work has involved" id="building">
          <ul className="space-y-2">
            <li>Building an initial student community.</li>
            <li>Testing physical food operations around the FUTA campus.</li>
            <li>Refining products and the customer experience.</li>
            <li>Transitioning into online operations on 25 January 2026.</li>
            <li>Developing digital ordering and customer systems.</li>
            <li>Establishing Holy Points and participation mechanics.</li>
            <li>Developing events functionality.</li>
            <li>Building infrastructure for future marketplace and campus expansion.</li>
          </ul>
          <p>
            The founder&rsquo;s role is to lead the company as it develops from its initial food foundation into
            a broader participation ecosystem.
          </p>
        </PublicSection>

        <PublicSection eyebrow="Working with Holy Grills" title="Partnerships, events and the community" id="working-together">
          <p>
            Businesses, event organisers and student communities that want to work with Holy Grills deal
            directly with the team the founder leads.
          </p>
          <p className="text-xs text-muted-foreground">
            A professional portrait, an accurate biography and links to verified professional profiles will be
            added once the assets and details are approved. Nothing is presented here that the company has not
            confirmed.
          </p>
        </PublicSection>

        <div className="max-w-3xl space-y-3">
          <PublicActions
            primary={{ to: '/contact', label: 'Contact Holy Grills' }}
            secondary={{ to: '/businesses', label: 'For Businesses & Partners' }}
          />
          <p className="text-xs text-muted-foreground">
            Read more:{' '}
            <Link to="/about" className="font-bold text-primary">About Holy Grills</Link> ·{' '}
            <Link to="/our-story" className="font-bold text-primary">Our Story</Link> ·{' '}
            <Link to="/our-ecosystem" className="font-bold text-primary">Our Ecosystem</Link>
          </p>
        </div>
      </PublicPage>
    </>
  );
}
