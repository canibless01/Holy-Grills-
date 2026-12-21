import { Link } from 'react-router-dom';
import { ArrowRight, Mail } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { BrandPanel, Card, Chip, CTAStrip, PageHead, Section, Steps, usePhoto } from '@/components/public/PublicUI';
import FlameMark from '@/components/FlameMark';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import FOUNDER from '@/config/founder';

const META = metaForPath('/our-founder');
const TRAIL = trailFor(META.path);

const BUILT = [
  'The first student community, before there was a menu.',
  'Physical food operations around FUTA.',
  'The product and pricing that survived real orders.',
  'Online operations, from 25 January 2026.',
  'Ordering, accounts and the customer platform.',
  'Holy Points and the participation rules.',
  'Events, ticketing and check-in.',
  'The ground for a marketplace and more campuses.',
];

/**
 * Our Founder.
 *
 * Role and work only — no credentials, awards or biography that the company has
 * not confirmed. The portrait is expected at `public/photos/founder-portrait.jpg`
 * (see `publicImages.ts`); until it exists the frame shows the brand mark rather
 * than a stock face.
 */
export default function OurFounder() {
  const [photoFailed] = usePhoto(PUBLIC_IMAGES.founder.src);

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Our Founder"
          title={FOUNDER.name}
          lead={`${FOUNDER.role} · Holy Grills LTD`}
          trail={TRAIL}
          actions={<Link to="/contact" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground"><Mail className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" /> Contact the team</Link>}
        />

        <div className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-border bg-gradient-brand">
              {!photoFailed ? (
                <img
                  src={PUBLIC_IMAGES.founder.src}
                  alt={PUBLIC_IMAGES.founder.alt}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              ) : (
                <BrandPanel>
                  <div className="relative flex h-full w-full flex-col justify-between p-4 text-white">
                    <FlameMark className="h-9 w-9 opacity-70" />
                    <div>
                      <p className="font-heading text-base font-extrabold leading-tight">{FOUNDER.name}</p>
                      <p className="mt-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/70">{FOUNDER.role}</p>
                    </div>
                  </div>
                </BrandPanel>
              )}
            </div>
          </div>
          <div className="sm:col-span-8">
            <Chip>The role</Chip>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {FOUNDER.shortName} runs Holy Grills end to end: brand, business development, product and the technology
              underneath. That means talking to customers, testing the menu, and building the platform the company runs
              on.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              The approach has been the same since the first grill — learn from real orders, then build the next thing
              properly.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Card className="p-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Leading</p>
                <p className="mt-0.5 text-xs font-semibold leading-relaxed text-foreground">Brand, product, operations and the platform.</p>
              </Card>
              <Card className="p-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Based in</p>
                <p className="mt-0.5 text-xs font-semibold leading-relaxed text-foreground">Akure, Nigeria. On campus at FUTA.</p>
              </Card>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/about" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">About the company</Link>
              <Link to="/our-ecosystem" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">The ecosystem</Link>
            </div>
          </div>
        </div>

        <Section eyebrow="Building Holy Grills" title="What the work has covered">
          <Steps steps={BUILT} />
        </Section>

        <Section eyebrow="Working with the team" title="Businesses, organisers and campus communities">
          <Card className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              Partnerships, catering, events and campus collaboration are handled directly by the team the founder
              leads. Tell us what you have in mind and we will tell you plainly whether it fits.
            </p>
            <Link to="/businesses" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
              For businesses &amp; partners <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Card>
        </Section>

        <CTAStrip
          title="Get in touch."
          body="Catering, partnerships, sponsorship or a campus collaboration — contact details are in the footer."
          primary={{ to: '/contact', label: 'Contact Holy Grills' }}
          secondary={{ to: '/businesses', label: 'For partners' }}
        />
      </div>
    </>
  );
}
