import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Chip, CTAStrip, ImageBand, Notice, PageHead, Section } from '@/components/public/PublicUI';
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

// Every milestone is a fact already on record — no projected openings, no awards.
const TIMELINE = [
  {
    when: '7 January 2025',
    title: 'A grill and a community',
    body: 'Holy Grills opens near the Adebuji and Awosika hostels at FUTA, on the West Gate side. The first months are a testing ground: different cuts, different recipes, different ways of serving people.',
    tag: 'Where it started',
  },
  {
    when: 'Early 2025',
    title: 'The food got people to the grill',
    body: 'The relationships brought them back. That realisation shaped everything after it: the food is the entry point, participation is the point.',
    tag: 'What we learned',
  },
  {
    when: '25 January 2026',
    title: 'Ordering moves online',
    body: 'The menu, the prices and the kitchen status start living in one place instead of in DMs — and the platform can finally stop guessing.',
    tag: 'The platform',
  },
  {
    when: 'Since then',
    title: 'Points, events and a marketplace',
    body: 'Accounts, Holy Points, campus events and a marketplace for the businesses students already use. Same kitchen, bigger job.',
    tag: 'What grew',
  },
  {
    when: 'Next',
    title: 'One platform, more universities',
    body: 'One platform across universities rather than a separate website per campus, so whatever works here can work on the next campus without starting over.',
    tag: 'Where this goes',
  },
];

/**
 * About — the company as a journey.
 *
 * Reads top to bottom as a story: intro, origin image, the timeline, then three
 * short editorial sections on what Holy Grills is, why the platform exists, and
 * where it goes next. Every date and place is one already on record; nothing is
 * projected or invented.
 */
export default function About() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-7">
        <PageHead
          eyebrow="About Holy Grills"
          title="More than food. More ways to connect."
          lead="Holy Grills is a student ecosystem built around campus participation. Food is where it starts."
          trail={TRAIL}
          actions={
            <>
              <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Explore the Menu</Link>
              <Link to="/our-ecosystem" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">The ecosystem</Link>
            </>
          }
        />

        <ImageBand image={PUBLIC_IMAGES.food} ratio="h-48 sm:h-64">
          <Chip variant="glass">Since 7 January 2025</Chip>
          <p className="mt-1.5 max-w-md font-heading text-xl font-extrabold leading-snug text-white sm:text-2xl">
            One grill, a hostel block, and a lot of students.
          </p>
        </ImageBand>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {FACTS.map((fact) => (
            <div key={fact.label} className="border-l-2 border-primary/30 pl-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">{fact.label}</p>
              <p className="mt-0.5 font-heading text-sm font-extrabold text-foreground">{fact.value}</p>
            </div>
          ))}
        </div>

        {/* The journey as one vertical track. */}
        <section aria-labelledby="journey-heading">
          <span className="hg-eyebrow">The journey</span>
          <h2 id="journey-heading" className="font-heading text-xl font-extrabold text-foreground">From one grill to a campus platform</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Five moments that explain how Holy Grills got here — and what it is trying to become.
          </p>

          <ol className="relative mt-5 space-y-6 border-l border-border pl-6 sm:pl-8">
            {TIMELINE.map((entry, index) => (
              <li key={entry.when} className="relative">
                <span
                  className={`absolute -left-[31px] top-1 flex h-4 w-4 items-center justify-center rounded-full border-2 sm:-left-[39px] ${
                    index === TIMELINE.length - 1 ? 'border-accent bg-accent' : 'border-primary/50 bg-card'
                  }`}
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-primary">{entry.when}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{entry.tag}</span>
                </div>
                <h3 className="mt-1 font-heading text-base font-extrabold text-foreground">{entry.title}</h3>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">{entry.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Three editorial reads, not duplicated cards. */}
        <div className="grid gap-3 lg:grid-cols-3">
          <article className="rounded-2xl border border-border bg-card p-5">
            <span className="hg-eyebrow">What it is</span>
            <h3 className="mt-1 font-heading text-base font-extrabold text-foreground">A campus ecosystem</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Food, Holy Points, events, a marketplace and a community — five parts of one account. Each one makes
              the next easier: eat, earn, show up, meet people, come back.
            </p>
            <Link to="/our-ecosystem" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
              See how they connect <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </article>
          <article className="rounded-2xl border border-border bg-card p-5">
            <span className="hg-eyebrow">Why the platform</span>
            <h3 className="mt-1 font-heading text-base font-extrabold text-foreground">Less guessing, more cooking</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Online ordering replaced a stream of DMs with one menu, one kitchen status and one record of what was
              ordered. That freed the kitchen to do the part that matters.
            </p>
            <Link to="/food" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
              How ordering works <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </article>
          <article className="rounded-2xl border border-border bg-card p-5">
            <span className="hg-eyebrow">What we learned</span>
            <h3 className="mt-1 font-heading text-base font-extrabold text-foreground">Relationships keep people</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              The food brought students to the grill. Being known brought them back. Every feature since has been
              judged on whether it strengthens that.
            </p>
            <Link to="/our-founder" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
              Meet the founder <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </article>
        </div>

        <Section eyebrow="Not yet, and we will not pretend otherwise" title="What is still ahead">
          <Notice>
            Holy Grills trades on one campus today. A physical outlet, new campuses and partner businesses are plans,
            not launches — each one gets announced when it is real, not before.
          </Notice>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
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
        </Section>

        <div className="relative overflow-hidden rounded-3xl bg-gradient-dark p-6 text-white">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-accent">One campus at a time</p>
          <p className="mt-2 max-w-xl font-heading text-lg font-extrabold leading-snug">
            {APP_CONFIG.tagline}
          </p>
          <p className="mt-1 max-w-xl text-sm text-white/75">
            The best way to understand Holy Grills is still to order something.
          </p>
        </div>

        <CTAStrip
          title="Come and eat."
          body="Browse the menu, or see what the ecosystem includes before you do."
          primary={{ to: '/menu', label: 'Find Your Plate' }}
          secondary={{ to: '/our-ecosystem', label: 'See the ecosystem' }}
        />
      </div>
    </>
  );
}
