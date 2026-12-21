import { Link } from 'react-router-dom';
import { CalendarDays, Flame, Gift, Store, Users, ArrowRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicPage, PublicSection } from '@/components/public/PublicPage';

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
      <PublicPage
        eyebrow="Our Ecosystem"
        title="One campus. More ways to connect."
        trail={TRAIL}
        intro="Holy Grills is designed around the idea that campus life becomes more rewarding when students have more opportunities to participate."
      >
        <div className="max-w-3xl space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
          <p>
            We are bringing together different parts of the student experience through a connected platform.
          </p>
          <p>
            Food creates everyday interaction. Holy Points encourage participation. Events create shared
            experiences. Businesses and the marketplace extend the opportunities available to students.
          </p>
          <p className="font-semibold text-foreground">
            Together, these elements form the Holy Grills ecosystem.
          </p>
        </div>

        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {PARTS.map((part) => (
            <li key={part.title} className="rounded-2xl bg-card border border-border p-5 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <span className="flex items-center gap-2">
                  <part.icon className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <h2 className="font-heading font-extrabold text-base text-foreground">{part.title}</h2>
                </span>
                <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                  {part.status}
                </span>
              </div>
              <div className="mt-2 space-y-2 text-sm text-muted-foreground leading-relaxed">
                {part.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              </div>
              <Link to={part.to} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                Open <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>

        <PublicSection eyebrow="How it compounds" title="The participation loop" id="loop">
          <p>Each interaction creates opportunities for further engagement.</p>
          <ol className="flex flex-wrap items-center gap-2">
            {LOOP.map((step, index) => (
              <li key={step} className="flex items-center gap-2">
                <span className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground shadow-card">
                  <span className="text-primary mr-1.5 tabular-nums">{index + 1}</span>
                  {step}
                </span>
                {index < LOOP.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />}
              </li>
            ))}
          </ol>
          <p>
            The ecosystem should become more valuable as more students, businesses and organisers participate.
          </p>
        </PublicSection>

        <div className="max-w-3xl flex flex-wrap gap-2.5">
          <Link to="/menu" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
            Order Food
          </Link>
          <Link to="/explore" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full border border-border bg-card text-sm font-bold text-foreground">
            Explore Holy Grills
          </Link>
        </div>
      </PublicPage>
    </>
  );
}
