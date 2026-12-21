import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check, Clock, Loader2, Store, Truck, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, FeatureTile, PageHero, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';

const META = metaForPath('/explore/marketplace');
const TRAIL = trailFor(META.path);

const BUILDING = [
  'A place to discover businesses and offerings.',
  'A connection between students and relevant sellers.',
  'More opportunities for businesses to reach student communities.',
  'A wider commerce layer within the Holy Grills ecosystem.',
];

/**
 * Marketplace — the public information page.
 *
 * The functional marketplace lives at /marketplace and is behind the
 * `marketplace_general` feature flag. This page is the honest public statement:
 * what is being built, and that it is **not** open yet. There are no sample
 * products, sellers or checkout buttons here, because showing invented listings
 * would advertise a service customers cannot use.
 *
 * "Notify me" uses the existing Fire Feast Squad newsletter endpoint — the same
 * subscription mechanism, not a second one.
 */
export default function ExploreMarketplace() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const subscribe = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email) return;
    setBusy(true);
    try {
      await liveApi.storefront.subscribeNewsletter({ email, source: 'marketplace-interest' });
      setDone(true);
      toast({ title: "You're on the list", description: 'We will tell you when the marketplace opens.' });
    } catch {
      toast({ title: 'That did not go through', description: 'Please try again in a moment.', variant: 'destructive' });
    }
    setBusy(false);
  };

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          tone="dark"
          trail={TRAIL}
          eyebrow="Marketplace"
          title="More to discover."
          accent="More ways to connect."
          lead="Students interact with many businesses and services throughout their university experience. The Holy Grills marketplace is being developed to create a more connected way for students to discover products, businesses and offerings serving their communities."
          actions={
            <>
              <Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                Order Food
              </Link>
              <Link to="/businesses" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                Partner with Holy Grills
              </Link>
            </>
          }
          footnotes="Status: developed · awaiting activation. Nothing here is a live marketplace."
          aside={
            <div className="rounded-3xl border border-white/20 bg-white/[0.07] p-5">
              <p className="inline-flex items-center gap-1.5 rounded-full border border-[#F2B84B]/40 bg-[#F2B84B]/15 px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#F2B84B]">
                <Clock className="h-3 w-3" aria-hidden="true" /> Not open yet
              </p>
              <p className="mt-3 text-xs leading-relaxed text-beige-soft/85">
                The marketplace infrastructure has been built, but it is not activated for general use. There are no
                listings, sellers or checkout until the company turns it on.
              </p>
              <div className="mt-4 flex justify-end">
                <MascotStandee mascot="thinking" className="w-20" alt="Holy Grills mascot thinking" />
              </div>
            </div>
          }
        />

        <Bed tone="gold">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/70 text-foreground shadow-sm">
              <BellRing className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-heading text-lg font-extrabold text-foreground">Not open yet — and we say so.</h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Nothing on Holy Grills should imply a service is live before it is. The marketplace is developed
                infrastructure awaiting activation, so this page explains the intent instead of showing fake listings.
              </p>
            </div>
          </div>
        </Bed>

        <section id="building" aria-label="What we are building" className="scroll-mt-24">
          <SectionHead
            eyebrow="What we are building"
            title="A commerce layer for campus life."
            lead="It is intended to extend the ecosystem beyond Holy Grills' own food operation and create opportunities for other businesses to participate in the student network."
          />
          <div className="mt-4 grid gap-4 lg:grid-cols-12">
            <ul className="grid gap-2 lg:col-span-7">
              {BUILDING.map((item, index) => (
                <li key={item} className="flex items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-card">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-heading text-[11px] font-extrabold tabular-nums text-primary">
                    {index + 1}
                  </span>
                  <span className="text-sm text-foreground">{item}</span>
                </li>
              ))}
            </ul>
            <div className="overflow-hidden rounded-3xl border border-border lg:col-span-5">
              <img src="/photos/catering-fire.jpg" alt="Students being served food at a campus grill" loading="lazy" decoding="async" className="h-48 w-full object-cover sm:h-56" />
              <div className="bg-card p-4">
                <p className="text-sm font-bold text-foreground">Built to sit alongside ordering, rewards and events.</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">One account, one platform, more of campus life.</p>
              </div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FeatureTile icon={<Store className="h-5 w-5" aria-hidden="true" />} title="Businesses" body="A route into campus communities that is more than a flyer." />
            <FeatureTile icon={<Users className="h-5 w-5" aria-hidden="true" />} title="Students" body="One place to find what is actually available nearby." />
            <FeatureTile icon={<Truck className="h-5 w-5" aria-hidden="true" />} title="Commerce" body="Built to sit alongside ordering, rewards and events." />
          </div>
        </section>

        <Bed tone="cream" id="available">
          <div className="grid gap-5 sm:grid-cols-12 sm:items-center">
            <div className="sm:col-span-8">
              <Chip>In the meantime</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-foreground sm:text-2xl">What is available today.</h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                Food ordering, Holy Points, events and the community are live. If you are here for food, the menu is
                the place to start.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Open the menu</Link>
                <Link to="/holy-points" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">Holy Points</Link>
                <Link to="/events" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">Events</Link>
              </div>
            </div>
            <div className="flex justify-center sm:col-span-4">
              <MascotStandee mascot="hips" className="w-28 sm:w-32" alt="Holy Grills mascot with hands on hips" />
            </div>
          </div>
        </Bed>

        <Bed tone="brand">
          <div className="grid gap-5 sm:grid-cols-12 sm:items-center">
            <div className="sm:col-span-6">
              <h2 id="notify-heading" className="font-heading text-xl font-extrabold text-white sm:text-2xl">Get the update when it opens.</h2>
              <p className="mt-1.5 text-sm text-white/80">Leave an email and we will tell you when the marketplace goes live. No other use of it.</p>
            </div>
            <div className="sm:col-span-6">
              {done ? (
                <p className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/40 bg-white/15 px-4 py-3 text-xs font-bold text-white">
                  <Check className="h-4 w-4" aria-hidden="true" /> You&rsquo;re on the list.
                </p>
              ) : (
                <form onSubmit={subscribe} className="flex gap-2">
                  <label htmlFor="marketplace-notify-email" className="sr-only">Your email</label>
                  <input
                    id="marketplace-notify-email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="Your email"
                    className="min-w-0 flex-1 rounded-full border-0 bg-white px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-white/60"
                  />
                  <button type="submit" disabled={busy} className="shrink-0 rounded-full border border-white/40 bg-white/15 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Notify me'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </Bed>

        <CTAPanel
          title="Talk to us about the marketplace."
          body="If you run a business that serves students, we would rather hear from you now than after launch."
          primary={{ to: '/businesses', label: 'Partner with Holy Grills' }}
          secondary={{ to: '/explore', label: 'Back to Explore' }}
          mascot={<MascotStandee mascot="waving" className="w-24 sm:w-32" alt="Holy Grills mascot waving" />}
        />
      </div>
    </>
  );
}
