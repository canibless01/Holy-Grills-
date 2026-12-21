import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Chip, CTAStrip, ImageBand, PageHead, Section } from '@/components/public/PublicUI';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import APP_CONFIG from '@/config/app.config';

const META = metaForPath('/about');
const TRAIL = trailFor(META.path);

const FACTS = [
  { label: 'Founded', value: '7 January 2025' },
  { label: 'First campus', value: 'FUTA, Akure' },
  { label: 'Ordering online since', value: '25 January 2026' },
  { label: 'Our own site since', value: 'November 2026' },
];

// Every milestone here is already on record in the company story.
const TIMELINE = [
  {
    when: '7 January 2025',
    title: 'A name, a community, and a plan to feed students',
    body: 'Holy Grills starts as a student food community in Akure. No kitchen yet, just a brand and a group of people who wanted better food around campus.',
    tag: 'Where it started',
  },
  {
    when: 'July 2025',
    title: 'A table, an umbrella and a grill outside Adeboye Hostel',
    body: 'The first physical testing at FUTA. Everything was carried out, grilled, and carried home again. Grilled chicken one week, grilled potatoes another, suya cuts after that.',
    tag: 'First plates',
  },
  {
    when: '25 January 2026',
    title: 'Ordering moves online, through Selar',
    body: 'Students could not leave where they were to come to us, so ordering moved onto Selar, a third-party marketplace. The kitchen kept cooking and the orders started arriving online, but the shopfront still belonged to someone else.',
    tag: 'First online chapter',
  },
  {
    when: 'Second week of November 2026',
    title: 'Our own site goes live',
    body: 'holygrills.com launches with the menu, accounts, Holy Points and campus events in one place. The same kitchen, finally with a front door of its own.',
    tag: 'The platform',
  },
  {
    when: 'Next',
    title: 'The same platform, more universities',
    body: 'One platform across campuses rather than a separate website for each one, so whatever is built here can carry to the next campus.',
    tag: 'Where this goes',
  },
];

/**
 * About: the company as a journey.
 *
 * Intro, origin image, the record (dates and places), the timeline, and the three
 * things the first year actually taught the team. Every fact comes from the
 * company story already in the product (OurStory) and the recorded dates. The
 * wording avoids dashes and long policy sentences.
 */
export default function About() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-7">
        <PageHead
          eyebrow="About Holy Grills"
          title="Food is the entry point. Campus participation is the point."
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

        <section aria-labelledby="journey-heading">
          <span className="hg-eyebrow">The journey</span>
          <h2 id="journey-heading" className="font-heading text-xl font-extrabold text-foreground">From one grill to a campus platform</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Five moments that explain how Holy Grills got here and where it is going.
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

        <Section eyebrow="Before we came online" title="What the first year taught us">
          <div className="grid gap-3 lg:grid-cols-3">
            <article className="border-t-2 border-primary/30 pt-3">
              <h3 className="font-heading text-base font-extrabold text-foreground">Consistency beat variety</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                We spent months cooking whatever we felt like: grilled chicken, grilled potatoes, suya cuts. The plates
                that brought students back were never the most creative ones. Everyone said the secret was the baste.
                It was not. The secret was that the same plate tasted the same every time.
              </p>
            </article>
            <article className="border-t-2 border-primary/30 pt-3">
              <h3 className="font-heading text-base font-extrabold text-foreground">Students were not coming to us</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                The grill was outside a hostel and the food was good, and people still could not leave where they were
                to come and get it. That is what pushed ordering online in January 2026, and it is why delivery is
                treated as part of the meal, not an afterthought.
              </p>
            </article>
            <article className="border-t-2 border-primary/30 pt-3">
              <h3 className="font-heading text-base font-extrabold text-foreground">Sharing was the whole point</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Chicken and chips won because it is easy to share and easy to keep eating while the conversation keeps
                going. That is why Squad Orders and campus events exist now. The food gets people to the same table,
                and the table is what they come back for.
              </p>
            </article>
          </div>
        </Section>

        <Section eyebrow="What is honest today" title="Where the company stands">
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Holy Grills trades on one campus, FUTA in Akure. A physical outlet, new campuses and partner businesses
            are plans, not launches. Each one gets announced when it is real.
          </p>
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
          <p className="mt-2 max-w-xl font-heading text-lg font-extrabold leading-snug">{APP_CONFIG.tagline}</p>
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
