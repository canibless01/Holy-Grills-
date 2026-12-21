import { Link } from 'react-router-dom';
import { ArrowRight, Building2, CalendarDays, Handshake, Utensils } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, Chip, CTAStrip, ImageBand, PageHead, Section } from '@/components/public/PublicUI';
import { PUBLIC_IMAGES } from '@/config/publicImages';

const META = metaForPath('/businesses');
const TRAIL = trailFor(META.path);

const WAYS = [
  {
    icon: Building2,
    title: 'Businesses',
    body: 'Campaigns, promotions and student-focused communication. Marketplace participation when it opens.',
    to: '/contact?topic=marketplace',
    label: 'Sell with us',
  },
  {
    icon: CalendarDays,
    title: 'Event organisers',
    body: 'List the event, sell tiers, add registration questions, scan people in.',
    to: '/contact?topic=event',
    label: 'Host an event',
  },
  {
    icon: Utensils,
    title: 'Catering',
    body: 'A hall, a hostel, a department night. The kitchen travels.',
    to: '/contact?topic=catering',
    label: 'Plan catering',
  },
];

/**
 * For Businesses & Partners, what we can actually do, in the reader's words.
 *
 * No reach guarantees, no attendance promises, no "what we will not claim" meta
 * commentary: just the three ways people work with us, the one catering fact we
 * can stand behind, and how to start.
 */
export default function Businesses() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="For Businesses & Partners"
          title="Get in front of students where they already are."
          lead="Three ways to work with Holy Grills: as a business, as an event organiser, or for catering."
          trail={TRAIL}
          actions={
            <>
              <Link to="/contact?topic=partnership" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">
                <Handshake className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" /> Talk to us
              </Link>
              <Link to="/explore/marketplace" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">Marketplace status</Link>
            </>
          }
        />

        <ImageBand image={PUBLIC_IMAGES.catering} ratio="h-44 sm:h-56">
          <Chip variant="glass">Since 2025</Chip>
          <p className="mt-1.5 font-heading text-lg font-extrabold text-white sm:text-xl">Feeding a campus, one gathering at a time.</p>
        </ImageBand>

        <Section eyebrow="Ways in" title="Pick what you are">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {WAYS.map((way) => (
              <Link key={way.title} to={way.to} className="group block">
                <Card className="h-full p-4 transition-colors group-hover:border-primary/40">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <way.icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-bold text-foreground">{way.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{way.body}</p>
                  <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary">
                    {way.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </Card>
              </Link>
            ))}
          </div>
        </Section>

        <Section eyebrow="Catering" title="Tell us the date, the headcount and the setting">
          <Card className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              Catering is agreed per event, because a 20-person meeting and a 200-person hall are different jobs. We
              catered an event for 67 registered guests on 27 November 2026.
            </p>
            <Link to="/contact?topic=catering" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
              Plan a catering job <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Card>
        </Section>

        <CTAStrip
          title="Feeding a crowd?"
          body="Tell us the date, the headcount and the setting. We will tell you what we can do."
          primary={{ to: '/contact?topic=catering', label: 'Plan a catering job' }}
          secondary={{ to: '/our-founder', label: 'Meet the founder' }}
        />
      </div>
    </>
  );
}
