import { Link } from 'react-router-dom';
import { ArrowRight, Building2, CalendarDays, Handshake } from 'lucide-react';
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
  },
  {
    icon: CalendarDays,
    title: 'Event organisers',
    body: 'List the event, sell tiers, add registration questions, scan people in.',
  },
];

/**
 * For Businesses & Partners — what we can actually do, in the reader's words.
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
              <Link to="/contact" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">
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
              <Card key={way.title} className="p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <way.icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-foreground">{way.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{way.body}</p>
              </Card>
            ))}
          </div>
        </Section>

        <Section eyebrow="Catering" title="Tell us the date, the headcount and the setting">
          <Card className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              Catering is agreed per event, because a 20-person meeting and a 200-person hall are different jobs. We did
              67 registered guests on 27 November 2026 — that is the only catering number we will put our name to.
            </p>
            <Link to="/contact" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
              Plan a catering job <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Card>
        </Section>

        <Section eyebrow="How we work" title="Straight answers up front">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Card className="p-4">
              <p className="text-sm font-bold text-foreground">We will not quote numbers we cannot show.</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Launch figures (about 1,000 visits and 176 active users in the first month, no paid ads) are given with
                their timeframe. They are not current live metrics.
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-sm font-bold text-foreground">The marketplace is not open yet.</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                It is built and waiting. We will not list your business on a page students cannot buy from until it is
                switched on.
              </p>
            </Card>
          </div>
        </Section>

        <CTAStrip
          title="Have something in mind?"
          body="A sponsorship, a stall, a campaign or a catered event — tell us the shape of it."
          primary={{ to: '/contact', label: 'Contact Holy Grills' }}
          secondary={{ to: '/our-founder', label: 'Meet the founder' }}
        />
      </div>
    </>
  );
}
