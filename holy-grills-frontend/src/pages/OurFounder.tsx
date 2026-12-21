import { Link } from 'react-router-dom';
import { ArrowRight, Mail } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { BrandPanel, PageHead, usePhoto } from '@/components/public/PublicUI';
import FlameMark from '@/components/FlameMark';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import FOUNDER from '@/config/founder';

const META = metaForPath('/our-founder');
const TRAIL = trailFor(META.path);

const WORKED_ON = [
  'The first student community, before there was a menu.',
  'Physical food operations around FUTA.',
  'The menu and pricing that survived real orders.',
  'Online ordering, from January 2026.',
  'Accounts, Holy Points and the customer platform.',
  'Events, ticketing and check-in.',
  'The ground for a marketplace and more campuses.',
];

/**
 * Our Founder.
 *
 * A person, not a list of achievements: who he is, the brand work he does outside
 * Holy Grills, and the team around him. Only owner-confirmed details appear, and
 * the portrait slot falls back to the brand flame mark rather than a stock face.
 */
export default function OurFounder() {
  const [photoFailed] = usePhoto(PUBLIC_IMAGES.founder.src);

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-7">
        <PageHead
          eyebrow="Our Founder"
          title={FOUNDER.name}
          lead={`${FOUNDER.role}, Holy Grills. Known as ${FOUNDER.nickname}.`}
          trail={TRAIL}
        />

        <div className="grid gap-4 sm:grid-cols-12">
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
                    <FlameMark className="h-9 w-9 opacity-90" />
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
            <p className="text-sm leading-relaxed text-muted-foreground">
              {FOUNDER.shortName} studies mechanical engineering at FUTA and goes by the nickname{' '}
              <span className="font-semibold text-foreground">{FOUNDER.nickname}</span>. Outside Holy Grills he is a brand
              strategist, helping businesses build detailed plans for positioning themselves in the hearts of their
              prospects. He is also the lead designer at {FOUNDER.brand}, the design brand behind the name.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Holy Grills started with a grill outside a hostel and a group of students who wanted better food around
              campus. {FOUNDER.shortName} founded the company and leads it today, and he is one part of the team that
              keeps it running: the kitchen, the riders, the people answering messages and the team building the
              platform.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              The approach has been the same since the first plate. Cook it properly, listen to what students actually
              say, then build the next thing well.
            </p>

            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4 text-xs">
              <div>
                <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Studies</dt>
                <dd className="mt-0.5 font-semibold text-foreground">{FOUNDER.discipline}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Brand work</dt>
                <dd className="mt-0.5 font-semibold text-foreground">{FOUNDER.brandRole} at {FOUNDER.brand}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">At Holy Grills</dt>
                <dd className="mt-0.5 font-semibold text-foreground">{FOUNDER.role}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Based in</dt>
                <dd className="mt-0.5 font-semibold text-foreground">Akure, Nigeria</dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/contact" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">
                <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Contact the team
              </Link>
              <Link to="/about" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">
                About the company
              </Link>
            </div>
          </div>
        </div>

        <section aria-labelledby="work-heading">
          <h2 id="work-heading" className="font-heading text-base font-extrabold text-foreground">What the team has built so far</h2>
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {WORKED_ON.map((item) => (
              <li key={item} className="flex items-start gap-2 py-2 text-xs leading-relaxed text-muted-foreground">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="partners-heading" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 id="partners-heading" className="font-heading text-base font-extrabold text-foreground">Working with us</h2>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Catering, events and campus partnerships are handled by the team. Tell us what you have and we will tell you
            where it fits.
          </p>
          <Link to="/businesses" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary">
            For businesses and partners <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </section>

      </div>
    </>
  );
}
