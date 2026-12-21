import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check, Loader2, Store, Truck, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicActions, PublicPage, PublicSection } from '@/components/public/PublicPage';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';

const META = metaForPath('/explore/marketplace');
const TRAIL = trailFor(META.path);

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
      <PublicPage
        eyebrow="Marketplace"
        title="More to discover. More ways to connect."
        trail={TRAIL}
        status="Developed · awaiting activation"
        intro="Students interact with many businesses and services throughout their university experience. The Holy Grills marketplace is being developed to create a more connected way for students to discover products, businesses and offerings serving their communities."
      >
        <div className="max-w-3xl rounded-2xl border border-border bg-card p-5 shadow-card">
          <p className="flex items-center gap-2 text-sm font-bold text-foreground">
            <BellRing className="w-4 h-4 text-primary" aria-hidden="true" />
            Not open yet
          </p>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            The marketplace infrastructure has been built, but it is not activated for general use. Nothing on
            Holy Grills should imply it is a live service until the company turns it on — so there are no
            listings, sellers or checkout here yet.
          </p>
        </div>

        <PublicSection eyebrow="What we are building" title="A commerce layer for campus life" id="building">
          <ul className="space-y-2">
            <li>A place to discover businesses and offerings.</li>
            <li>A connection between students and relevant sellers.</li>
            <li>More opportunities for businesses to reach student communities.</li>
            <li>A wider commerce layer within the Holy Grills ecosystem.</li>
          </ul>
          <p>
            It is intended to extend the ecosystem beyond Holy Grills&rsquo; own food operation and create
            opportunities for other businesses to participate in the student network.
          </p>
        </PublicSection>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { icon: Store, title: 'Businesses', body: 'A route into campus communities that is more than a flyer.' },
            { icon: Users, title: 'Students', body: 'One place to find what is actually available nearby.' },
            { icon: Truck, title: 'Commerce', body: 'Built to sit alongside ordering, rewards and events.' },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl bg-card border border-border p-4 shadow-card">
              <item.icon className="w-4 h-4 text-primary" aria-hidden="true" />
              <h2 className="font-heading font-extrabold text-sm text-foreground mt-1.5">{item.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{item.body}</p>
            </div>
          ))}
        </section>

        <PublicSection eyebrow="In the meantime" title="What is available today" id="available">
          <p>
            Food ordering, Holy Points, events and the community are live. If you are here for food, the menu is
            the place to start.
          </p>
          <Link to="/menu" className="inline-flex items-center gap-1 text-sm font-bold text-primary">
            Open the menu →
          </Link>
        </PublicSection>

        <section aria-labelledby="notify-heading" className="rounded-3xl bg-gradient-dark p-6 text-white shadow-card max-w-3xl">
          <h2 id="notify-heading" className="font-heading font-extrabold text-lg">Get the update when it opens</h2>
          <p className="mt-1.5 text-sm text-white/80">
            Leave an email and we will tell you when the marketplace goes live. No other use of it.
          </p>
          {done ? (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-success/40 bg-success/20 px-4 py-2.5 text-xs font-bold text-success">
              <Check className="w-3.5 h-3.5" aria-hidden="true" /> You&rsquo;re on the list.
            </p>
          ) : (
            <form onSubmit={subscribe} className="mt-4 flex flex-col sm:flex-row gap-2">
              <label htmlFor="marketplace-notify-email" className="sr-only">Your email</label>
              <input
                id="marketplace-notify-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Your email"
                className="flex-1 px-4 py-3 rounded-full text-foreground text-sm bg-card border-0 focus:outline-none focus:ring-2 focus:ring-accent/50"
              />
              <button type="submit" disabled={busy} className="px-5 py-3 rounded-full bg-gradient-cta text-white font-bold text-sm disabled:opacity-60">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : 'Notify me'}
              </button>
            </form>
          )}
        </section>

        <div className="max-w-3xl">
          <PublicActions
            primary={{ to: '/businesses', label: 'Partner with Holy Grills' }}
            secondary={{ to: '/explore', label: 'Back to Explore' }}
          />
        </div>
      </PublicPage>
    </>
  );
}
