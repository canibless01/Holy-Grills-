import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, Chip, CTAStrip, ImageBand, PageHead, Section } from '@/components/public/PublicUI';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import APP_CONFIG from '@/config/app.config';

const META = metaForPath('/about');
const TRAIL = trailFor(META.path);

const FACTS = [
  { label: 'Founded', value: '7 January 2025' },
  { label: 'First campus', value: 'FUTA, Akure' },
  { label: 'Online since', value: '25 January 2026' },
  { label: 'Built for', value: 'University communities' },
];

/**
 * About — the company in one screen.
 *
 * Same facts as before (founding date, campus, online transition, the ambition to
 * serve more universities), told in the reader's language: short sentences, no
 * policy prose, no repeated mission statements. Everything the brief says must not
 * be invented — physical outlet dates, credentials, awards — stays out.
 */
export default function About() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="About Holy Grills"
          title="More than food. More ways to connect."
          lead="Holy Grills is a student ecosystem built around campus participation. Food is where it starts."
          trail={TRAIL}
          actions={
            <>
              <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Order Food</Link>
              <Link to="/our-ecosystem" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">The ecosystem</Link>
            </>
          }
        />

        <ImageBand image={PUBLIC_IMAGES.food} ratio="h-44 sm:h-56">
          <Chip variant="glass">Since 7 January 2025</Chip>
          <p className="mt-1.5 font-heading text-lg font-extrabold text-white sm:text-xl">One grill, a hostel block, and a lot of students.</p>
        </ImageBand>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {FACTS.map((fact) => (
            <Card key={fact.label} className="p-3.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{fact.label}</p>
              <p className="mt-0.5 font-heading text-sm font-extrabold text-foreground">{fact.value}</p>
            </Card>
          ))}
        </div>

        <Section eyebrow="How it started" title="A community before a kitchen">
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Holy Grills began on 7 January 2025 with a community and a grill near the Adebuji and Awosika hostels at
              FUTA, on the West Gate side. The first months were a testing ground: different cuts, different recipes,
              different ways of serving people.
            </p>
            <p>
              What we learned was simple. The food got people to the grill; the relationships brought them back. That is
              still the whole idea.
            </p>
          </div>
        </Section>

        <Section eyebrow="25 January 2026" title="From the grill to the platform">
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              We moved ordering online, which meant we could stop guessing. The menu, the prices and the kitchen status
              started living in one place instead of in DMs.
            </p>
            <p>
              It also meant we could build the rest: accounts, Holy Points, events, and a marketplace for the businesses
              students already use. Same kitchen, bigger job.
            </p>
          </div>
        </Section>

        <Section eyebrow="What we are building" title="One campus at a time">
          <Card className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              We started at FUTA. The plan is one platform across universities, not a separate website per campus — so
              whatever works here can work on the next campus without starting over.
            </p>
            <p className="mt-2 text-sm font-bold text-foreground">
              Because what we&rsquo;re building is about more than what&rsquo;s on the plate.
            </p>
            <p className="mt-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">{APP_CONFIG.tagline}</p>
          </Card>
        </Section>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <span className="font-bold">Next:</span>
          <Link to="/our-founder" className="font-bold text-primary">Our Founder</Link>
          <span aria-hidden="true">·</span>
          <Link to="/our-story" className="font-bold text-primary">Our Story</Link>
          <span aria-hidden="true">·</span>
          <Link to="/news" className="font-bold text-primary">News &amp; Stories</Link>
          <Link to="/businesses" className="ml-auto inline-flex items-center gap-1 font-bold text-primary">
            Work with us <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>

        <CTAStrip
          title="Come and eat."
          body="The best way to understand Holy Grills is to order something."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/our-ecosystem', label: 'See the ecosystem' }}
        />
      </div>
    </>
  );
}
