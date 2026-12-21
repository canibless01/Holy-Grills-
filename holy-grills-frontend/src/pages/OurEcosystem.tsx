import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Flame, Gift, Store, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, PageHero, PullQuote, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';

const META = metaForPath('/our-ecosystem');
const TRAIL = trailFor(META.path);

const PARTS = [
  {
    icon: Flame,
    title: 'Food: the everyday connection',
    to: '/food',
    body: [
      'Food is an important part of student life. Holy Grills uses food as a recurring way to connect with students, build relationships and create opportunities for engagement.',
      'Our food operation includes grilled meals, creative food offerings and online ordering. Food is the commercial foundation and an important entry point into the wider ecosystem.',
    ],
    status: 'Available now',
  },
  {
    icon: Gift,
    title: 'Holy Points: making participation rewarding',
    to: '/holy-points',
    body: [
      'Holy Points are the rewards and participation system within Holy Grills. The system is designed to give eligible activities tangible value and encourage students to remain engaged with the ecosystem.',
      'Depending on the approved programme rules, activities may include qualifying purchases, referrals, reviews, events and other participation opportunities. The platform’s earning and redemption rules are always the authoritative source.',
    ],
    status: 'Active',
  },
  {
    icon: CalendarDays,
    title: 'Events: creating shared experiences',
    to: '/events',
    body: [
      'Events are an important way students participate in campus life. Holy Grills provides event-related functionality to support discovery and participation, with tools for relevant event-management activities.',
      'We want students to have more ways to discover what’s happening around them, and organisers to have better opportunities to reach student communities.',
    ],
    status: 'Active',
  },
  {
    icon: Store,
    title: 'Marketplace: extending campus commerce',
    to: '/explore/marketplace',
    body: [
      'The marketplace is a developing part of the Holy Grills ecosystem. Its purpose is to help students discover businesses, products and offerings serving their communities.',
      'The marketplace infrastructure has been developed but is awaiting activation, so it is not presented as a live service.',
    ],
    status: 'Awaiting activation',
  },
  {
    icon: Users,
    title: 'Community: participation beyond transactions',
    to: '/businesses',
    body: [
      'Holy Grills is not intended to be a collection of unrelated services — the different parts reinforce one another.',
      'Students can discover the brand through food, become part of the community, participate in events, benefit from eligible rewards and discover more opportunities through the platform. The objective is a continuous relationship between students and their campus communities.',
    ],
    status: 'Active',
  },
];

/** The participation loop, as a visible sequence rather than a decorative motif. */
const LOOP = ['Discover', 'Participate', 'Benefit', 'Return', 'Participate again'];

export default function OurEcosystem() {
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
          eyebrow="Our Ecosystem"
          title="One campus."
          accent="More ways to connect."
          lead="Holy Grills is designed around the idea that campus life becomes more rewarding when students have more opportunities to participate. Food creates everyday interaction. Holy Points encourage participation. Events create shared experiences. Businesses and the marketplace extend what is available."
          actions={
            <>
              <Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-3 text-sm font-bold text-foreground">
                Order Food
              </Link>
              <Link to="/explore" className="inline-flex items-center gap-1.5 rounded-full border border-white/35 px-5 py-3 text-sm font-bold text-white">
                Explore Holy Grills
              </Link>
            </>
          }
          aside={
            <div className="rounded-3xl border border-white/20 bg-white/10 p-5 backdrop-blur-md">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">The participation loop</p>
              <ol className="mt-3 space-y-2.5">
                {LOOP.map((step, index) => (
                  <li key={step} className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 font-heading text-[11px] font-extrabold tabular-nums text-white">
                      {index + 1}
                    </span>
                    <span className="text-xs font-semibold text-white/90">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          }
        />

        <Bed tone="cream">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip>The whole picture</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-foreground sm:text-2xl">
                Different parts of one student experience.
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>We are bringing together different parts of the student experience through a connected platform.</p>
                <p>
                  Food creates everyday interaction. Holy Points encourage participation. Events create shared
                  experiences. Businesses and the marketplace extend the opportunities available to students.
                </p>
                <p className="font-semibold text-foreground">Together, these elements form the Holy Grills ecosystem.</p>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-3xl border border-border shadow-card">
                <img src="/photos/hostel-feast.jpg" alt="Students sharing a Holy Grills meal together in a hostel room" loading="lazy" decoding="async" className="h-52 w-full object-cover sm:h-64" />
              </div>
              <PullQuote cite="How it compounds">
                Each interaction creates opportunities for further engagement.
              </PullQuote>
            </div>
          </div>
        </Bed>

        <section aria-labelledby="parts-heading">
          <SectionHead
            eyebrow="The parts"
            title="What the ecosystem is made of."
            lead="Five parts, each with an honest status. Nothing here is presented as live unless it is."
          />
          <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {PARTS.map((part, index) => (
              <article key={part.title} className={`flex flex-col rounded-3xl border border-border bg-card p-5 shadow-card ${index === 4 ? 'lg:col-span-2' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-cta text-white shadow-glow">
                      <part.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground">Part {index + 1}</p>
                      <h2 className="font-heading text-base font-extrabold leading-snug text-foreground">{part.title}</h2>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${part.status === 'Awaiting activation' ? 'border-amber-300/60 bg-amber-50 text-amber-700' : 'border-emerald-300/60 bg-emerald-50 text-emerald-700'}`}>
                    {part.status}
                  </span>
                </div>
                <div className={`mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground ${index === 4 ? 'lg:columns-2 lg:gap-8' : ''}`}>
                  {part.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                </div>
                <Link to={part.to} className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-primary">
                  Open <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        </section>

        <Bed tone="dark" id="loop">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip tone="dark">How it compounds</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-white sm:text-2xl">The participation loop.</h2>
              <p className="mt-2 text-sm leading-relaxed text-beige-soft/85">
                The ecosystem should become more valuable as more students, businesses and organisers participate.
              </p>
              <ol className="mt-4 flex flex-wrap items-center gap-2">
                {LOOP.map((step, index) => (
                  <li key={step} className="flex items-center gap-2">
                    <span className="rounded-full border border-white/20 bg-white/[0.08] px-3 py-1.5 text-xs font-bold text-white">
                      <span className="mr-1.5 tabular-nums text-[#F2B84B]">{index + 1}</span>
                      {step}
                    </span>
                    {index < LOOP.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-white/40" aria-hidden="true" />}
                  </li>
                ))}
              </ol>
            </div>
            <div className="flex justify-center lg:col-span-5 lg:justify-end">
              <MascotStandee mascot="cheering" className="w-36 sm:w-44" alt="Holy Grills mascot cheering" />
            </div>
          </div>
        </Bed>

        <CTAPanel
          title="Start with a plate."
          body="The ecosystem is easiest to understand from the inside: order once, create an account, and the rest follows."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/explore', label: 'Explore Holy Grills' }}
          mascot={<MascotStandee mascot="thumbsup" className="w-24 sm:w-32" alt="Holy Grills mascot giving a thumbs up" />}
        />
      </div>
    </>
  );
}
