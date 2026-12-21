import { Link } from 'react-router-dom';
import { CalendarDays, Flame, Gift, Store, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, FeatureTile, LoopPath, PageHero, PullQuote, SectionHead, StatRow } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import APP_CONFIG from '@/config/app.config';

const META = metaForPath('/about');
const TRAIL = trailFor(META.path);

const WAYS = [
  { icon: Flame, title: 'Food', body: 'Discover and order meals, enjoy shared food experiences and engage with a growing menu.', to: '/food' },
  { icon: Gift, title: 'Holy Points', body: 'Participate in the rewards ecosystem and earn value through eligible activities within the platform.', to: '/holy-points' },
  { icon: CalendarDays, title: 'Events', body: 'Discover and participate in experiences, gatherings and activities happening around campus.', to: '/events' },
  { icon: Store, title: 'Businesses and marketplace', body: 'Access a growing network of businesses and offerings serving student communities as the marketplace becomes available.', to: '/explore/marketplace' },
  { icon: Users, title: 'Community', body: 'Build relationships, participate with friends and become part of a more connected student network.', to: '/businesses' },
];

const BELIEFS = [
  'Food can bring people together.',
  'Participation creates belonging.',
  'Students deserve easier ways to discover what is happening around them.',
  'Businesses and organisers deserve better ways to reach student communities.',
];

/**
 * About Holy Grills.
 *
 * The company description page. Copy is fixed by the reconciliation brief, and
 * every date in it is a fact the company supplied (founding 7 January 2025,
 * online operations from 25 January 2026). The physical outlet's opening and
 * closing dates are deliberately absent — they have not been established, and
 * the brief forbids inventing them.
 *
 * Layout: a photographic hero, a dated band, then alternating cream/dark beds so
 * nine sections of company narrative never read as one continuous column of
 * text. Rendered inside the shared Layout: a signed-in customer reads this with
 * the tab bar intact, a visitor reads it with the public header.
 */
export default function About() {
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
          tone="image"
          image="/photos/one-grill-story.jpg"
          imagePosition="center"
          trail={TRAIL}
          eyebrow="About Holy Grills"
          title="More than food."
          accent="More ways to connect."
          lead="Holy Grills is a student ecosystem built around campus participation. We connect students to the people, businesses, events, opportunities and experiences that make campus life more engaging and rewarding."
          actions={
            <>
              <Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                Order Food
              </Link>
              <Link to="/our-ecosystem" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                Explore the ecosystem
              </Link>
            </>
          }
        />

        <StatRow
          items={[
            { value: '7 Jan 2025', label: 'The beginning', note: 'A community before it was a kitchen' },
            { value: '25 Jan 2026', label: 'Online operations', note: 'Ordering moved onto the platform' },
            { value: 'FUTA, Akure', label: 'First campus', note: 'Adebuji · Awosika · West Gate axis' },
            { value: 'One platform', label: 'Built to scale', note: 'Many university communities, one system' },
          ]}
        />

        <Bed tone="cream" id="where-it-started">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-7">
              <Chip>Where it started</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-foreground sm:text-2xl">
                A community before it was a kitchen.
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  Holy Grills began on 7 January 2025, with an idea and the decision to start building something
                  around it. We began by creating a community, introducing the brand and bringing students together
                  around the idea of sharing good food and experiences.
                </p>
                <p>
                  Our first physical food operation was around the FUTA campus in Akure, Nigeria — around the
                  Adebuji and Awosika hostel area with CMS behind, on the West Gate axis.
                </p>
                <p>
                  We started with a simple setup and the determination to learn by doing. We experimented with
                  different grilled meals, ingredients, recipes and ways of serving students. Every order taught us
                  something about customer preferences, product quality, pricing and operations. It was our testing
                  ground.
                </p>
                <p className="font-semibold text-foreground">
                  But one thing became increasingly clear: the relationship we were building with students mattered
                  just as much as the meals we served.
                </p>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-3xl border border-border shadow-card">
                <img src="/photos/campus-grill.jpg" alt="Students eating grilled food around a fire at a FUTA hostel block" loading="lazy" decoding="async" className="h-56 w-full object-cover sm:h-72" />
              </div>
              <PullQuote cite="What the first months taught us">
                The meals got students to the grill. The relationships kept them coming back.
              </PullQuote>
            </div>
          </div>
        </Bed>

        <Bed tone="dark" id="online-transition">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-7">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#F2B84B]">January 25, 2026</p>
              <h2 className="mt-1 font-heading text-xl font-extrabold text-white sm:text-2xl">
                Moving beyond the physical kitchen.
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-beige-soft/85">
                <p>On 25 January 2026, we transitioned into online operations.</p>
                <p>
                  This allowed us to rethink how students could discover our menu, place orders and interact with the
                  brand. We refined our products, improved our preparation processes and began developing a more
                  flexible operating model.
                </p>
                <p>
                  We also explored new products beyond our original grilled offerings. One of these was Loaded Spag, a
                  signature spaghetti meal combining ingredients such as beef, hot dogs, plantain and vegetables.
                </p>
                <p>
                  We wanted to build a business that could learn from its customers, test new ideas and improve
                  without depending entirely on expensive physical expansion. That same thinking influenced our
                  technology.
                </p>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-white/15 bg-white/[0.06] p-5">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/60">From then to now</p>
                <LoopPath steps={['Community', 'Grill', 'Online', 'Platform']} invert />
                <p className="mt-4 text-xs leading-relaxed text-beige-soft/70">
                  The food is still the start. The platform is what lets every part of the relationship live in one
                  place.
                </p>
              </div>
            </div>
          </div>
        </Bed>

        <section id="digital-infrastructure" aria-labelledby="digital-heading" className="scroll-mt-24">
          <SectionHead
            eyebrow="Technology"
            title="Building the digital infrastructure."
            lead="We recognised that the larger vision for Holy Grills required more than an online food menu."
          />
          <div className="mt-4 grid gap-4 lg:grid-cols-12">
            <div className="rounded-3xl border border-border bg-card p-5 shadow-card lg:col-span-7">
              <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  We needed a digital platform capable of supporting food ordering, customer relationships, rewards,
                  events and other forms of campus participation. We therefore began building our own digital
                  infrastructure, with the intention of supporting multiple university communities through a unified
                  platform rather than creating a separate system for every campus.
                </p>
                <p>
                  The platform brings together food discovery and ordering, customer accounts, Holy Points, community
                  participation and event functionality.
                </p>
                <p>
                  Our events functionality provides another way for students to discover and participate in
                  experiences around them. Our marketplace has been developed as a future layer for connecting students
                  with businesses and products beyond Holy Grills — it is not yet activated for customers.
                </p>
              </div>
            </div>
            <div className="relative overflow-hidden rounded-3xl border border-border lg:col-span-5">
              <img src="/photos/hostel-feast.jpg" alt="Students sharing a Holy Grills meal around a table in a hostel room" loading="lazy" decoding="async" className="h-56 w-full object-cover lg:h-full" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#160d09]/90 via-transparent to-transparent" aria-hidden="true" />
              <p className="absolute inset-x-0 bottom-0 p-5 text-sm font-bold leading-snug text-white">
                One platform. Food, rewards, events, businesses — and the community around them.
              </p>
            </div>
          </div>
        </section>

        <Bed tone="cream" id="more-ways">
          <SectionHead
            eyebrow="Participation"
            title="More ways to participate."
            lead="We see food as a powerful starting point because people naturally come together around meals. But we don't believe the relationship should end after an order is delivered."
          />
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {WAYS.map((way) => (
              <FeatureTile key={way.title} icon={<way.icon className="h-5 w-5" aria-hidden="true" />} title={way.title} body={way.body} to={way.to} action={`Open ${way.title}`} />
            ))}
            <div className="flex flex-col justify-center rounded-3xl border border-primary/25 bg-primary/[0.06] p-5">
              <p className="font-heading text-sm font-extrabold text-foreground">Each one creates another reason to participate.</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">And another opportunity to connect.</p>
              <MascotStandee mascot="peace" className="mt-2 w-20" alt="Holy Grills mascot" />
            </div>
          </div>
        </Bed>

        <Bed tone="fire" id="beliefs">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip tone="fire">What we believe</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-white sm:text-2xl">
                The belief under the brand.
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">
                Our work is guided by a simple belief: people should have more opportunities to connect with the
                communities around them.
              </p>
              <ul className="mt-4 space-y-2">
                {BELIEFS.map((belief) => (
                  <li key={belief} className="flex items-start gap-2.5 rounded-2xl border border-white/30 bg-white/10 px-4 py-3 text-sm font-semibold text-white">
                    <Flame className="mt-0.5 h-4 w-4 shrink-0 text-white" aria-hidden="true" />
                    {belief}
                  </li>
                ))}
              </ul>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-white/85">
                We are not building simply to become another food outlet on campus. We are building an ecosystem in
                which food, participation, community and commerce can reinforce one another.
              </p>
            </div>
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-white/25 bg-white/10 p-5">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/70">Our mission</p>
                <p className="mt-1.5 text-sm leading-relaxed text-white">{APP_CONFIG.brand.mission}</p>
                <div className="my-4 h-px bg-white/25" aria-hidden="true" />
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/70">Our vision</p>
                <p className="mt-1.5 text-sm leading-relaxed text-white">{APP_CONFIG.brand.vision}</p>
              </div>
            </div>
          </div>
        </Bed>

        <section id="where-next" aria-labelledby="where-next-heading" className="scroll-mt-24 overflow-hidden rounded-3xl border border-border bg-card shadow-card">
          <div className="relative h-40 sm:h-52">
            <img src="/photos/hostel-table.jpg" alt="Two students sharing a Holy Grills meal at a hostel table" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#160d09]/95 via-[#160d09]/40 to-transparent" aria-hidden="true" />
            <div className="absolute inset-x-0 bottom-0 p-5">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">Where we're going</p>
              <h2 id="where-next-heading" className="font-heading text-lg font-extrabold text-white sm:text-xl">One campus at a time.</h2>
            </div>
          </div>
          <div className="space-y-3 p-5 text-sm leading-relaxed text-muted-foreground sm:p-6">
            <p>
              We started at FUTA in Akure, but our ambition extends beyond one university. We want to build a
              connected network across universities, creating more ways for students to discover opportunities,
              engage with businesses, participate in experiences and build relationships throughout their campus
              journeys.
            </p>
            <p>
              As we grow, food will remain an important part of our foundation. But the ecosystem will continue to
              create new ways for students and the communities around them to interact.
            </p>
            <p className="font-semibold text-foreground">
              Because ultimately, what we&rsquo;re building is about more than what&rsquo;s on the plate. It&rsquo;s
              about what can happen when people come together.
            </p>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">{APP_CONFIG.tagline}</p>
          </div>
        </section>

        <CTAPanel
          title="Come and see."
          body="Order a plate, read how Holy Points work, or talk to us about working together."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/our-ecosystem', label: 'Explore the ecosystem' }}
          mascot={<MascotStandee mascot="waving" className="w-24 sm:w-32" alt="Holy Grills mascot waving" />}
        />

        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="font-bold">Read more:</span>
          <Link to="/our-story" className="font-bold text-primary">Our Story</Link>
          <span aria-hidden="true">·</span>
          <Link to="/our-founder" className="font-bold text-primary">Our Founder</Link>
          <span aria-hidden="true">·</span>
          <Link to="/news" className="font-bold text-primary">News &amp; Stories</Link>
          <span aria-hidden="true">·</span>
          <Link to="/businesses" className="font-bold text-primary">For Businesses &amp; Partners</Link>
        </p>
      </div>
    </>
  );
}
