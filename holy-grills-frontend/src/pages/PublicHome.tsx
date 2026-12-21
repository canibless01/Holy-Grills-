import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight, CalendarDays, Check, Flame, Gift, Loader2, Mail, Store, Utensils,
} from 'lucide-react';
import { PublicHero } from '@/components/public/PublicHero';
import { ArrowMore, Card, CTAStrip, Chip, ImageBand, Rail, Section, Thumb } from '@/components/public/PublicUI';
import FlameMark from '@/components/FlameMark';
import { useCampus } from '@/lib/campusContext';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';
import { formatNaira } from '@/lib/hgUtils';
import { menuImage } from '@/lib/menuImages';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import APP_CONFIG from '@/config/app.config';

const HP_TILES = [
  { icon: Flame, title: 'Earn on orders', body: 'Every plate counts.', to: '/holy-points' },
  { icon: CalendarDays, title: 'Show up', body: 'Events and streaks add HP.', to: '/explore/events' },
  { icon: Gift, title: 'Spend it', body: 'Rewards and ticket discounts.', to: '/holy-points#using-hp' },
  { icon: Utensils, title: 'Tiers', body: 'Ember to Holy.', to: '/holy-points#tiers' },
];

const INSIDE = [
  { icon: Flame, title: 'Food', body: 'The menu, prices and availability, live from the kitchen.', to: '/food', cta: 'Explore Food' },
  { icon: CalendarDays, title: 'Events', body: 'What is on, how tickets work, paying with HP.', to: '/explore/events', cta: 'Explore Events' },
  { icon: Store, title: 'Marketplace', body: 'Campus businesses, in one place. Not open yet.', to: '/explore/marketplace', cta: 'See the plan' },
  { icon: Gift, title: 'Holy Points', body: 'How participation earns, and what it unlocks.', to: '/holy-points', cta: 'How HP works' },
];

/**
 * PublicHome — the visitor homepage.
 *
 * Deliberately the same page as the signed-in home, minus the account widgets:
 * hero → menu rail → Holy Points → reviews → newsletter, then the few public-only
 * blocks a visitor actually needs (what is inside, who we are). No marketing
 * bands, no mascots, no invented photography.
 *
 * First paint is complete: the hero is a repo image, the first menu card and the
 * first review are static markup, and everything else either renders from that
 * static base or fills in when the API answers. A visitor never watches a
 * skeleton where a heading should be.
 */
export default function PublicHome() {
  const { campusId } = useCampus();
  const storefront = useStorefrontContent('sections');

  const [featured, setFeatured] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  const reviews = (storefront.data || [])
    .filter((section: any) => section.section_type === 'testimonial' && section.is_active !== false)
    .map((section: any) => ({
      text: section.content?.review || section.subtitle || section.title || '',
      name: section.content?.name || section.title || '',
      rating: section.content?.rating,
    }))
    .filter((review) => review.text)
    .slice(0, 3);

  useEffect(() => {
    if (!campusId) { setFeatured([]); return; }
    let live = true;
    liveApi.menu
      .getItems({ campus_id: campusId, available_only: 'true' })
      .then((response: any) => {
        if (!live) return;
        const available = (response?.items || []).filter((item: any) => item.is_available !== false && !item.is_sold_out);
        const picks = available.filter((item: any) => item.is_featured);
        setFeatured((picks.length ? picks : available).slice(0, 8));
      })
      .catch(() => { if (live) setFeatured([]); });
    return () => { live = false; };
  }, [campusId]);

  const handleNewsletter = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email) return;
    setSubscribing(true);
    try {
      await liveApi.storefront.subscribeNewsletter({ email, source: 'website' });
      setSubscribed(true);
      toast({ title: "You're in ❤️‍🔥", description: 'Watch your inbox.' });
    } catch {
      toast({ title: 'Newsletter subscription failed.', variant: 'destructive' });
    }
    setSubscribing(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="space-y-7"
    >
      <PublicHero />

      {/* Menu — same rail as the app, with one static card so it is never empty. */}
      <Section
        eyebrow="Menu"
        title="Made for sharing"
        sub="Fan favourites from the fire."
        action={<ArrowMore to="/menu" label="Full menu" />}
      >
        <Rail label="Featured menu items">
          <li className="w-40 shrink-0 snap-start">
            <Link to="/menu" className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card">
              <Thumb src={PUBLIC_IMAGES.loadedSpag.src} alt={PUBLIC_IMAGES.loadedSpag.alt} className="aspect-square" />
              <div className="flex flex-1 flex-col p-3">
                <p className="text-sm font-bold leading-snug text-foreground">Loaded Spag</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">Beef, hot dogs, plantain, vegetables.</p>
                <p className="mt-auto pt-2 text-[11px] font-bold text-primary">Today&rsquo;s price on the menu</p>
              </div>
            </Link>
          </li>
          {[
            { name: 'Grilled favourites', note: 'Chicken and skewers, straight off the fire.' },
            { name: 'Fries & wings', note: 'The plate that disappears first.' },
          ].map((item) => (
            <li key={item.name} className="w-40 shrink-0 snap-start">
              <Link to="/menu" className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card">
                <Thumb alt={item.name} className="aspect-square" />
                <div className="flex flex-1 flex-col p-3">
                  <p className="text-sm font-bold leading-snug text-foreground">{item.name}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{item.note}</p>
                  <p className="mt-auto pt-2 text-[11px] font-bold text-primary">See it on the menu</p>
                </div>
              </Link>
            </li>
          ))}
          {featured.map((item) => (
            <li key={item.id} className="w-40 shrink-0 snap-start">
              <Link to={`/menu/${item.id}`} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card">
                <Thumb src={menuImage(item.image_url, 320)} alt={item.name} className="aspect-square" />
                <div className="flex flex-1 flex-col p-3">
                  <p className="text-sm font-bold leading-snug text-foreground">{item.name}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{formatNaira(item.price)}</p>
                  <p className="mt-auto pt-2 text-[11px] font-semibold text-success">Available</p>
                </div>
              </Link>
            </li>
          ))}
        </Rail>
      </Section>

      {/* Holy Points — the app's own gradient panel, public wording. */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-cta p-5 text-white shadow-card sm:p-6">
        <FlameMark className="absolute -right-5 -top-5 h-28 w-28 opacity-10" />
        <div className="relative">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">Holy Points</span>
          <h2 className="mb-1 mt-1 font-heading text-xl font-extrabold">Eat. Earn. Come Back. ❤️‍🔥</h2>
          <p className="mb-4 max-w-md text-sm text-white/80">Points on what you order, what you attend, and who you bring. Spend them on food and tickets.</p>
          <div className="grid grid-cols-2 gap-2.5">
            {HP_TILES.map((tile) => (
              <Link key={tile.title} to={tile.to} className="rounded-xl border border-white/40 p-3.5 transition-colors hover:bg-white/5">
                <tile.icon className="mb-1.5 h-5 w-5 text-white" aria-hidden="true" />
                <div className="text-sm font-bold text-white">{tile.title}</div>
                <div className="text-xs leading-relaxed text-white/75">{tile.body}</div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Reviews — one static quote for first paint and crawlers, live ones after. */}
      <Section eyebrow="Reviews" title="Straight from students" sub="From the people we cook for.">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <Card className="p-4">
            <div className="mb-2 flex gap-0.5 text-primary" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((star) => <Flame key={star} className="h-3.5 w-3.5" />)}
            </div>
            <p className="text-sm leading-relaxed text-foreground">&ldquo;Food is where it begins. Participation is the point.&rdquo;</p>
            <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">The Holy Grills belief</p>
          </Card>
          {reviews.map((review) => (
            <Card key={review.text} className="p-4">
              <div className="mb-2 flex gap-0.5 text-primary" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((star) => <Flame key={star} className="h-3.5 w-3.5" />)}
              </div>
              <p className="text-sm leading-relaxed text-foreground">&ldquo;{review.text}&rdquo;</p>
              <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{review.name || 'Holy Grills customer'}</p>
            </Card>
          ))}
          {reviews.length === 0 && (
            <Card className="flex flex-col justify-center p-4">
              <p className="text-sm font-bold text-foreground">Ordered before?</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Reviews come from real orders. Leave yours after your next delivery.</p>
              <Link to="/menu" className="mt-2 text-xs font-bold text-primary">Order and review →</Link>
            </Card>
          )}
        </div>
      </Section>

      {/* What is inside — the public-only part, kept to four compact cards. */}
      <Section
        eyebrow="What's inside"
        title="A lot to show up for"
        sub="Everything you can use today, and the one thing you cannot yet."
        action={<ArrowMore to="/explore" label="Explore" />}
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {INSIDE.map((item) => (
            <Link key={item.title} to={item.to} className="group flex flex-col rounded-2xl border border-border bg-card p-4 transition-transform hover:-translate-y-0.5">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <item.icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-bold text-foreground">{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-bold text-primary">
                {item.cta} <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </Section>

      {/* Who we are — two sentences and one photo, not a company essay. */}
      <div className="grid overflow-hidden rounded-3xl border border-border bg-card lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ImageBand image={PUBLIC_IMAGES.students} ratio="aspect-[16/10] lg:aspect-auto lg:h-full" rounded="rounded-none" className="h-full border-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/70">FUTA · Akure</p>
            <p className="font-heading text-lg font-extrabold text-white">Started with one grill.</p>
          </ImageBand>
        </div>
        <div className="p-5 lg:col-span-5 sm:p-6">
          <Chip>Who we are</Chip>
          <h2 className="mt-2 font-heading text-lg font-extrabold leading-snug text-foreground">More than food. More ways to connect.</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            Holy Grills is a student ecosystem built around campus participation: food first, then rewards, events and
            the businesses students already use.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold text-muted-foreground">
            <span className="rounded-full border border-border px-2.5 py-1">Since 7 Jan 2025</span>
            <span className="rounded-full border border-border px-2.5 py-1">Online since 25 Jan 2026</span>
            <span className="rounded-full border border-border px-2.5 py-1">176 active users in month one</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/about" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Our story</Link>
            <Link to="/our-founder" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">Meet the founder</Link>
          </div>
        </div>
      </div>

      {/* Newsletter — the app's dark end-of-page card. */}
      <div className="rounded-3xl bg-gradient-dark p-5 text-white shadow-card">
        <div className="mb-3 flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10">
            <Mail className="h-4 w-4 text-accent" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-accent">Fire Feast Squad</span>
            <span className="text-sm font-semibold">Get the drops first.</span>
            <span className="mt-0.5 block text-xs text-white/60">New plates, events and offers.</span>
          </div>
        </div>
        {subscribed ? (
          <div className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-success/40 bg-success/20 px-4 py-2.5 text-xs font-bold text-success">
            <Check className="h-3.5 w-3.5" aria-hidden="true" /> You&rsquo;re in ❤️‍🔥.
          </div>
        ) : (
          <form onSubmit={handleNewsletter} className="flex max-w-lg gap-2">
            <label htmlFor="public-newsletter-email" className="sr-only">Your email</label>
            <input
              id="public-newsletter-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Your email"
              className="min-w-0 flex-1 rounded-full border-0 bg-card px-4 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
            <button type="submit" disabled={subscribing} className="shrink-0 rounded-full bg-gradient-cta px-5 py-2.5 text-sm font-bold text-white transition-transform active:scale-95 disabled:opacity-60">
              {subscribing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : "I'm In"}
            </button>
          </form>
        )}
      </div>

      <CTAStrip
        title="Hungry now? The fire is already on."
        body="Order as a guest, or create an account for order history, Holy Points and rewards."
        primary={{ to: '/menu', label: 'Order Food' }}
        secondary={{ to: '/track-orders', label: 'Track an order' }}
      />

      <p className="pb-1 text-center text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">{APP_CONFIG.tagline}</p>
    </motion.div>
  );
}
