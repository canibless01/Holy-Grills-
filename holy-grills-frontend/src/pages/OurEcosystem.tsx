import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, CalendarDays, Gift, Store, Users, Utensils } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { CTAStrip, Chip, Notice, PageHead, Section } from '@/components/public/PublicUI';

const META = metaForPath('/our-ecosystem');
const TRAIL = trailFor(META.path);

const PARTS = [
  {
    key: 'food',
    icon: Utensils,
    title: 'Food',
    status: 'Live',
    body: 'Grilled meals, loaded plates and sides, ordered online. The everyday reason people open Holy Grills.',
    connects: 'Every order is where HP starts.',
    to: '/food',
  },
  {
    key: 'points',
    icon: Gift,
    title: 'Holy Points',
    status: 'Live',
    body: 'Participation earns HP. HP buys food rewards and takes money off event tickets.',
    connects: 'HP turns a purchase into progress.',
    to: '/holy-points',
  },
  {
    key: 'events',
    icon: CalendarDays,
    title: 'Events',
    status: 'Live',
    body: 'Discover what is on, register in a tap, get a QR ticket, check in and earn HP for showing up.',
    connects: 'Check-ins are the second way to earn.',
    to: '/explore/events',
  },
  {
    key: 'marketplace',
    icon: Store,
    title: 'Marketplace',
    status: 'Not yet',
    body: 'Campus businesses and products in one place. The platform is built; it is not open to customers yet.',
    connects: 'Built, waiting for activation.',
    to: '/explore/marketplace',
  },
  {
    key: 'community',
    icon: Users,
    title: 'Community',
    status: 'Live',
    body: 'Students, organisers and businesses in one network — each part gives the next one a reason to exist.',
    connects: 'People make every other part work.',
    to: '/businesses',
  },
];

// Five points on one loop, clockwise from the top. rx/ry are percentages of the
// container so the diagram scales with its column instead of using fixed pixels.
const ORBIT = [
  { left: 50, top: 6 },
  { left: 88, top: 36 },
  { left: 74, top: 86 },
  { left: 26, top: 86 },
  { left: 12, top: 36 },
];

const LOOP = [
  { step: 'Discover', body: 'Something on the menu or the events board catches an eye.' },
  { step: 'Participate', body: 'Order, register, check in, review, refer a friend.' },
  { step: 'Benefit', body: 'HP lands, a tier steps up, the next order or ticket costs less.' },
  { step: 'Return', body: 'People come back — and bring someone with them.' },
];

export default function OurEcosystem() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-7">
        <PageHead
          eyebrow="Our Ecosystem"
          title="Five parts. One platform."
          lead="Food gets you in the door. Points, events, businesses and community are what make it worth coming back."
          trail={TRAIL}
          actions={
            <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Explore the Menu</Link>
          }
        />

        {/* The ecosystem as one connected loop, not five unrelated cards. */}
        <section aria-labelledby="map-heading">
          <span className="hg-eyebrow">The map</span>
          <h2 id="map-heading" className="font-heading text-xl font-extrabold text-foreground">Everything runs through one account</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Sign in once and the same account carries your orders, your points, your tickets and your standing. Each part
            feeds the next — that is the whole design.
          </p>

          <div className="relative mt-5 hidden h-[440px] rounded-3xl border border-border bg-gradient-to-br from-card via-card to-primary/5 md:block">
            <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="eco-loop" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#F2B84B" stopOpacity="0.7" />
                  <stop offset="55%" stopColor="#E2571E" stopOpacity="0.5" />
                  <stop offset="100%" stopColor="#A8301A" stopOpacity="0.35" />
                </linearGradient>
              </defs>
              <ellipse cx="50" cy="50" rx="40" ry="42" fill="none" stroke="url(#eco-loop)" strokeWidth="0.4" strokeDasharray="2 2" />
            </svg>

            <div className="absolute left-1/2 top-1/2 w-40 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-primary/25 bg-card px-4 py-3 text-center shadow-card">
              <span className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
                <Utensils className="h-4 w-4 text-primary" aria-hidden="true" />
              </span>
              <p className="mt-1 text-xs font-extrabold text-foreground">One account</p>
              <p className="text-[10px] leading-tight text-muted-foreground">Orders · HP · Tickets · Status</p>
            </div>

            {PARTS.map((part, index) => {
              const spot = ORBIT[index];
              return (
                <Link
                  key={part.key}
                  to={part.to}
                  style={{ left: `${spot.left}%`, top: `${spot.top}%` }}
                  className="group absolute w-[172px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-3 transition-transform hover:-translate-y-[calc(50%+2px)] hover:border-primary/40"
                >
                  <div className="flex items-center justify-between gap-1">
                    <part.icon className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider ${
                      part.status === 'Live' ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
                    }`}>{part.status}</span>
                  </div>
                  <p className="mt-1.5 text-xs font-extrabold text-foreground">{part.title}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{part.connects}</p>
                </Link>
              );
            })}
          </div>

          {/* Mobile: the same five parts as a connected vertical path. */}
          <ol className="mt-4 space-y-3 border-l border-border pl-5 md:hidden">
            {PARTS.map((part) => (
              <li key={part.key} className="relative">
                <span className="absolute -left-[27px] top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-primary/50 bg-card" aria-hidden="true" />
                <Link to={part.to} className="block rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                      <part.icon className="h-4 w-4 text-primary" aria-hidden="true" /> {part.title}
                    </span>
                    <Chip variant={part.status === 'Live' ? 'gold' : 'soft'}>{part.status}</Chip>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{part.body}</p>
                  <p className="mt-1.5 text-[11px] font-bold text-primary">{part.connects}</p>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        {/* Each part in full, as editorial rows rather than a card grid. */}
        <Section eyebrow="Part by part" title="What each piece actually does" sub="Statuses are real: LIVE means usable today.">
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {PARTS.map((part) => (
              <Link key={part.key} to={part.to} className="group flex flex-col gap-2 p-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:gap-4">
                <div className="flex items-center gap-2 sm:w-44 sm:shrink-0">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <part.icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-extrabold text-foreground">{part.title}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider ${
                    part.status === 'Live' ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
                  }`}>{part.status}</span>
                </div>
                <p className="flex-1 text-xs leading-relaxed text-muted-foreground">{part.body}</p>
                <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-primary transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 sm:block" aria-hidden="true" />
              </Link>
            ))}
          </div>
          <div className="mt-2.5">
            <Notice>
              The marketplace is built and not yet open to customers. When it activates, the same account carries it —
              no second sign-up.
            </Notice>
          </div>
        </Section>

        <Section eyebrow="How it compounds" title="Discover → participate → benefit → return">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {LOOP.map((stage, index) => (
              <div key={stage.step} className="relative rounded-2xl border border-border bg-card p-4">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary/60 tabular-nums">0{index + 1}</span>
                <p className="mt-0.5 text-sm font-extrabold text-foreground">{stage.step}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{stage.body}</p>
                {index < LOOP.length - 1 && (
                  <ArrowRight className="absolute -right-2 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-border lg:block" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            The more students, organisers and businesses take part, the more there is to come back for.
          </p>
        </Section>

        <CTAStrip
          title="Start with a plate."
          body="Order once and the rest of it makes sense."
          primary={{ to: '/menu', label: 'Find Your Plate' }}
          secondary={{ to: '/explore', label: 'Explore Holy Grills' }}
        />
      </div>
    </>
  );
}
