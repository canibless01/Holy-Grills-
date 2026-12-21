import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Store, Truck, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, Chip, ImageBand, Notice, PageHead, Section } from '@/components/public/PublicUI';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';

const META = metaForPath('/explore/marketplace');
const TRAIL = trailFor(META.path);

/**
 * Marketplace — the honest status page.
 *
 * The functional marketplace is `/marketplace`, behind a feature flag. This page
 * says what is being built, that it is not open, and offers one way to hear when
 * it is: the same newsletter endpoint the rest of the site uses.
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
      toast({ title: 'That did not go through', description: 'Try again in a moment.', variant: 'destructive' });
    }
    setBusy(false);
  };

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Marketplace"
          title="Campus businesses, in one place."
          lead="The marketplace is built. It is not open yet — so there is nothing to buy here today."
          trail={TRAIL}
          status="Awaiting activation"
        />

        <ImageBand image={PUBLIC_IMAGES.marketplace} ratio="h-44 sm:h-56">
          <Chip variant="glass"><Store className="h-3 w-3" aria-hidden="true" /> In development</Chip>
          <p className="mt-1.5 font-heading text-lg font-extrabold text-white sm:text-xl">One place to find what students actually buy.</p>
        </ImageBand>

        <Notice>
          No listings, sellers or checkout until it is switched on. We would rather say that than show you a shop you
          cannot use.
        </Notice>

        <Section eyebrow="What it will be" title="Three things it has to get right">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {[
              { icon: Store, title: 'Businesses', body: 'A route into campus that is more than a flyer.' },
              { icon: Users, title: 'Students', body: 'One place to see what is nearby and actually available.' },
              { icon: Truck, title: 'Everything else', body: 'It sits next to ordering, rewards and events, not apart.' },
            ].map((item) => (
              <Card key={item.title} className="p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <item.icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-foreground">{item.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
              </Card>
            ))}
          </div>
        </Section>

        <Section eyebrow="While you wait" title="What is live today">
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-muted-foreground">Food ordering, Holy Points and events are all running.</p>
            <div className="flex flex-wrap gap-2">
              <Link to="/menu" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Open the menu</Link>
              <Link to="/explore/events" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">How events work</Link>
            </div>
          </Card>
        </Section>

        <Section eyebrow="Updates" title="Tell me when it opens">
          {done ? (
            <p className="inline-flex items-center gap-2 rounded-full border border-success/40 bg-success/15 px-4 py-2.5 text-xs font-bold text-success">
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> You&rsquo;re on the list.
            </p>
          ) : (
            <form onSubmit={subscribe} className="flex max-w-md gap-2">
              <label htmlFor="marketplace-notify-email" className="sr-only">Your email</label>
              <input
                id="marketplace-notify-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Your email"
                className="min-w-0 flex-1 rounded-full border border-border bg-card px-4 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <button type="submit" disabled={busy} className="shrink-0 rounded-full bg-gradient-cta px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Notify me'}
              </button>
            </form>
          )}
          <p className="mt-2 text-xs text-muted-foreground">One email when it launches. That is the whole use of it.</p>
        </Section>

        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm font-bold text-foreground">Run a business that serves students?</p>
          <Link to="/businesses" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">Talk to us now</Link>
        </Card>
      </div>
    </>
  );
}
