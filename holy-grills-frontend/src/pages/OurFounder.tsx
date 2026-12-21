import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Flame, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, PageHero, PullQuote, SectionHead, StepRail } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import FOUNDER from '@/config/founder';

const META = metaForPath('/our-founder');
const TRAIL = trailFor(META.path);

const BUILDING_STEPS = [
  'Building an initial student community.',
  'Testing physical food operations around the FUTA campus.',
  'Refining products and the customer experience.',
  'Transitioning into online operations on 25 January 2026.',
  'Developing digital ordering and customer systems.',
  'Establishing Holy Points and participation mechanics.',
  'Developing events functionality.',
  'Building infrastructure for future marketplace and campus expansion.',
];

/**
 * FounderPortrait — the portrait frame.
 *
 * A real portrait is expected at `FOUNDER.photo`. The file is not in the
 * repository at the time of writing, so the frame first renders a brand monogram
 * (no stock face, no invented person) and swaps to the photograph the moment the
 * file is served. The probe runs in an effect, so the pre-render always ships the
 * monogram and never a broken image request.
 */
function FounderPortrait() {
  const [photoReady, setPhotoReady] = useState(false);

  useEffect(() => {
    if (!FOUNDER.photo) return;
    let live = true;
    const probe = new Image();
    probe.onload = () => { if (live) setPhotoReady(true); };
    probe.src = FOUNDER.photo;
    return () => { live = false; };
  }, []);

  return (
    <div className="relative mx-auto w-full max-w-sm">
      <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] border border-white/15 bg-gradient-dark shadow-card">
        {photoReady ? (
          <img
            src={FOUNDER.photo}
            alt={`${FOUNDER.name}, ${FOUNDER.role} of Holy Grills`}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-gradient-brand px-6 text-center">
            <img src="/brand/icon-mark.png" alt="" className="h-16 w-16 opacity-95" loading="lazy" decoding="async" aria-hidden="true" />
            <div>
              <p className="font-heading text-2xl font-extrabold leading-tight text-white">
                {FOUNDER.name}
              </p>
              <p className="mt-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/80">{FOUNDER.role}</p>
            </div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/55">Holy Grills LTD</p>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#160d09]/45 via-transparent to-transparent" aria-hidden="true" />
      </div>
      <div className="absolute -bottom-4 left-4 right-4 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-card">
        <p className="font-heading text-sm font-extrabold text-foreground">{FOUNDER.name}</p>
        <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-primary">{FOUNDER.role}</p>
      </div>
    </div>
  );
}

/**
 * Our Founder.
 *
 * A professional identity page: role, the work, and how the company has been
 * built. It contains no education, awards, credentials or personal history —
 * none of that has been verified, and the brief forbids inventing it. The name
 * comes from `src/config/founder.ts` so there is exactly one place to correct
 * spelling or order.
 *
 * The portrait frame is real furniture, not a decorative gap: it renders the
 * approved portrait when `FOUNDER.photo` resolves and a monogram until then, and
 * the copy never implies a biography the company has not confirmed.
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

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          tone="brand"
          trail={TRAIL}
          eyebrow="Our Founder"
          title="The person behind"
          accent="Holy Grills."
          lead="Holy Grills began with an idea about what food could make possible. What started as an effort to build a community around food has developed into a wider ambition to connect students with the people, businesses, events, opportunities and experiences around them."
          actions={
            <>
              <Link to="/contact" className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-3 text-sm font-bold text-foreground">
                Contact Holy Grills
              </Link>
              <Link to="/about" className="inline-flex items-center gap-1.5 rounded-full border border-white/35 px-5 py-3 text-sm font-bold text-white">
                About the company
              </Link>
            </>
          }
          aside={<FounderPortrait />}
        />

        <Bed tone="cream">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-7">
              <Chip>The role</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-foreground sm:text-2xl">
                Leading the vision, end to end.
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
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
              </div>
            </div>
            <div className="lg:col-span-5">
              <PullQuote cite={`${FOUNDER.name} · ${FOUNDER.role}`}>
                Food is where it begins. The platform exists so that participation — not just a transaction — is what
                people come back for.
              </PullQuote>
              <div className="mt-3 flex justify-end">
                <MascotStandee mascot="thinking" className="w-28 sm:w-36" alt="Holy Grills mascot thinking" />
              </div>
            </div>
          </div>
        </Bed>

        <section id="building" aria-labelledby="building-heading" className="scroll-mt-24">
          <SectionHead
            eyebrow="Building Holy Grills"
            title="What the work has involved."
            lead="Eight steps from a campus grill to a participation platform. The founder's role is to lead the company as it develops from its initial food foundation into a broader participation ecosystem."
          />
          <div className="mt-4">
            <StepRail steps={BUILDING_STEPS} />
          </div>
        </section>

        <Bed tone="dark">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip tone="dark">Working with Holy Grills</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-white sm:text-2xl">
                Partnerships, events and the community.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-beige-soft/85">
                Businesses, event organisers and student communities that want to work with Holy Grills deal
                directly with the team the founder leads.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link to="/businesses" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                  <Building2 className="h-4 w-4" aria-hidden="true" /> For Businesses &amp; Partners
                </Link>
                <Link to="/events" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                  <Users className="h-4 w-4" aria-hidden="true" /> Events
                </Link>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-3xl border border-white/12">
                <img src="/photos/catering-fire.jpg" alt="Holy Grills team serving students at a campus grill" loading="lazy" decoding="async" className="h-52 w-full object-cover sm:h-60" />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-beige-soft/60">
                A professional portrait, an accurate biography and links to verified professional profiles will be
                added once the assets and details are approved. Nothing is presented here that the company has not
                confirmed.
              </p>
            </div>
          </div>
        </Bed>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><Flame className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Read more:</span>
          <Link to="/about" className="font-bold text-primary">About Holy Grills</Link>
          <span aria-hidden="true">·</span>
          <Link to="/our-story" className="font-bold text-primary">Our Story</Link>
          <span aria-hidden="true">·</span>
          <Link to="/our-ecosystem" className="font-bold text-primary">Our Ecosystem</Link>
        </div>

        <CTAPanel
          title="Work with the team."
          body="Catering, partnerships, sponsorships, events and campus collaboration — tell us what you have in mind."
          primary={{ to: '/contact', label: 'Contact Holy Grills' }}
          secondary={{ to: '/businesses', label: 'For Businesses & Partners' }}
          mascot={<MascotStandee mascot="waving" className="w-24 sm:w-32" alt="Holy Grills mascot waving" />}
        />
      </div>
    </>
  );
}
