import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Flame, Gift, Store, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, Chip, CTAStrip, PageHead, Section } from '@/components/public/PublicUI';

const META = metaForPath('/our-ecosystem');
const TRAIL = trailFor(META.path);

const PARTS = [
  {
    icon: Flame,
    title: 'Food',
    status: 'Live',
    body: 'Grilled meals, loaded plates and sides, ordered online. This is the everyday reason people open Holy Grills.',
    to: '/food',
  },
  {
    icon: Gift,
    title: 'Holy Points',
    status: 'Live',
    body: 'Participation earns HP. HP buys food rewards and takes money off event tickets.',
    to: '/holy-points',
  },
  {
    icon: CalendarDays,
    title: 'Events',
    status: 'Live',
    body: 'Discover what is on, register in a tap, get a QR ticket, check in and earn HP for showing up.',
    to: '/explore/events',
  },
  {
    icon: Store,
    title: 'Marketplace',
    status: 'Not yet',
    body: 'Campus businesses and products in one place. The platform is built; it is not open to customers yet.',
    to: '/explore/marketplace',
  },
  {
    icon: Users,
    title: 'Community',
    status: 'Live',
    body: 'Students, organisers and businesses in one network — each part gives the next one a reason to exist.',
    to: '/businesses',
  },
];

export default function OurEcosystem() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Our Ecosystem"
          title="Five parts. One platform."
          lead="Food gets you in the door. Points, events and businesses are what make it worth coming back."
          trail={TRAIL}
        />

        <div className="grid gap-2.5 sm:grid-cols-2">
          {PARTS.map((part) => (
            <Link key={part.title} to={part.to} className="group flex flex-col rounded-2xl border border-border bg-card p-4 transition-transform hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <part.icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <Chip variant={part.status === 'Live' ? 'gold' : 'soft'}>{part.status}</Chip>
              </div>
              <p className="mt-2.5 text-sm font-bold text-foreground">{part.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{part.body}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-bold text-primary">
                Open <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>

        <Section eyebrow="How it compounds" title="Discover → participate → benefit → return">
          <Card className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              Someone orders. They earn points. Points make the next order or ticket cheaper. They come back, and they
              bring someone. The more students, organisers and businesses take part, the more there is to come back for.
            </p>
          </Card>
        </Section>

        <CTAStrip
          title="Start with a plate."
          body="Order once and the rest of it makes sense."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/explore', label: 'Explore Holy Grills' }}
        />
      </div>
    </>
  );
}
