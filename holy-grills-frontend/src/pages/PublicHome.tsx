import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight, CalendarDays, Check, ChevronRight, Gift, Loader2, Mail, ShoppingBag, Star, Users,
} from 'lucide-react';
import { PublicHero } from '@/components/public/PublicHero';
import { BrandMark, Card, CTAStrip, Section } from '@/components/public/PublicUI';
import HeroCarousel from '@/components/HeroCarousel';
import AutoScrollCarousel from '@/components/AutoScrollCarousel';
import MenuItemCard from '@/components/MenuItemCard';
import SquadOrderEducation from '@/components/SquadOrderEducation';
import StorefrontSlider from '@/components/storefront/StorefrontSlider';
import TestimonialSlider from '@/components/TestimonialSlider';
import EarlySupportersSlider from '@/components/storefront/EarlySupportersSlider';
import CateringCard from '@/components/CateringCard';
import { useCampus } from '@/lib/campusContext';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';
import APP_CONFIG from '@/config/app.config';

const HP_TILES = [
  { icon: ShoppingBag, title: 'Earn on orders', body: 'Every plate counts.', to: '/holy-points#earn' },
  { icon: CalendarDays, title: 'Show up', body: 'Events and streaks add HP.', to: '/explore/events' },
  { icon: Gift, title: 'Spend it', body: 'Rewards and ticket discounts.', to: '/holy-points#using-hp' },
  { icon: Users, title: 'Climb tiers', body: 'Ember to Holy.', to: '/holy-points#tiers' },
];

/**
 * PublicHome — the guest homepage.
 *
 * It is the signed-in home, for visitors: the same hero, the same live menu rail,
 * the same Holy Points panel, Squad Orders, how-it's-made, the auto-scrolling
 * reviews, the First Believers and catering, ending on the newsletter. Only two
 * things differ — the account widgets are replaced with a sign-in prompt, and a
 * short company strip points at About / Ecosystem / Founder / News.
 *
 * What guests can do without an account is deliberately unchanged: browse, add to
 * a cart, order as a guest, start a squad, read reviews. Only account-bound
 * surfaces (balance, streaks, order history) ask them to sign in.
 */
export default function PublicHome() {
  const navigate = useNavigate();
  const { campusId } = useCampus();
  const { addToCart } = useHolyGrill();
  const storefront = useStorefrontContent('sections');
  const earlySupporters = useStorefrontContent('early-supporters');
  const banners = useStorefrontContent('banners');

  const [featured, setFeatured] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  const howSlides = (storefront.data || []).filter(
    (section: any) => section.section_type === 'how_its_made' && section.is_active !== false,
  );
  const supporters = earlySupporters.data || [];

  const reviews = (storefront.data || [])
    .filter((section: any) => section.section_type === 'testimonial' && section.is_active !== false)
    .map((section: any) => ({
      text: section.content?.review || section.subtitle || section.title || '',
      name: section.content?.name || section.title || '',
      rating: section.content?.rating,
    }))
    .filter((review) => review.text);

  useEffect(() => {
    if (!campusId) { setFeatured([]); setLoading(false); return; }
    let live = true;
    setLoading(true);
    liveApi.menu
      .getItems({ campus_id: campusId, available_only: 'true' })
      .then((response: any) => {
        if (!live) return;
        const all = response?.items || [];
        let picks = all.filter((item: any) => item.is_featured && item.is_available !== false);
        if (!picks.length) picks = all.filter((item: any) => item.is_available !== false).slice(0, 8);
        setFeatured(picks);
      })
      .catch(() => { if (live) setFeatured([]); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [campusId]);

  const handleQuickAdd = async (item: any) => {
    try {
      const detail = await liveApi.menu.getItem(item.id);
      const addons = await liveApi.menu.getAddons(item.id);
      const hasRequired = (detail.variation_groups || []).some((group: any) => group.is_required)
        || (addons.addon_groups || []).some((group: any) => group.is_required);
      if (hasRequired) { navigate(`/menu/${item.id}`); return; }
      await addToCart({ menu_item_id: item.id, quantity: 1 });
      toast({ title: 'Added to your cart', description: `${item.name} is ready to checkout.`, sound: 'cart_add' } as any);
    } catch {
      navigate(`/menu/${item.id}`);
    }
  };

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

      {/* Featured menu — the signed-in home's rail, with a crawlable first paint. */}
      <section aria-labelledby="featured-heading">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <span className="hg-eyebrow">Menu</span>
            <h2 id="featured-heading" className="font-heading text-lg font-extrabold text-foreground">Made for sharing</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Fan favourites from the fire.</p>
          </div>
          <Link to="/menu" className="flex shrink-0 items-center gap-0.5 text-xs font-bold text-primary">
            Explore the menu <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {featured.length > 0 ? (
          <AutoScrollCarousel speed={30}>
            {[...featured, ...featured].map((item, index) => (
              <div key={`${item.id}-${index}`} className="flex w-44 flex-shrink-0 snap-start">
                <MenuItemCard item={item} onAdd={handleQuickAdd} />
              </div>
            ))}
          </AutoScrollCarousel>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              { name: 'Loaded Spag', note: 'Beef, hot dogs, plantain, vegetables.' },
              { name: 'Grilled favourites', note: 'Chicken and skewers off the fire.' },
              { name: 'Fries & wings', note: 'The plate that disappears first.' },
              { name: 'Sides', note: 'Plantain, fries, extra sauce.' },
            ].map((item) => (
              <Link key={item.name} to="/menu" className="group flex flex-col rounded-2xl border border-border bg-card p-3.5 transition-colors hover:border-primary/40">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-foreground">{item.name}</p>
                  <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{item.note}</p>
                {loading && <span className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Finding today&rsquo;s plates…</span>}
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Home-placement banners load beneath the static hero — only once there is
          something published, so a quiet banner feed never leaves a loading strip
          in the page. */}
      {(banners.data?.length ?? 0) > 0 && <HeroCarousel placement="home" />}

      {/* Holy Points — the app's panel, public CTAs. */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-cta p-5 text-white shadow-card sm:p-6">
        <BrandMark className="absolute -right-4 -top-4 h-28 w-28 opacity-10" />
        <div className="relative">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">Holy Points</span>
          <h2 className="mb-1 mt-1 font-heading text-xl font-extrabold">Eat. Earn. Come Back.</h2>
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
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/holy-points" className="rounded-full bg-white px-4 py-2.5 text-xs font-bold text-foreground">Discover Holy Points</Link>
            <Link to="/login" className="rounded-full border border-white/40 px-4 py-2.5 text-xs font-bold text-white">Sign in to see your balance</Link>
          </div>
        </div>
      </div>

      <SquadOrderEducation />

      {/* How it's made — the real method, written down so it does not depend on a CMS row. */}
      <section aria-labelledby="method-heading">
        <span className="hg-eyebrow">The method</span>
        <h2 id="method-heading" className="font-heading text-lg font-extrabold text-foreground">Made the long way</h2>
        <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted-foreground">
          The Holy Flame Method: a deep marinade, open flame, repeated basting. Nothing boiled first. A process, not a slogan.
        </p>
        <ol className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { step: '01', title: 'Marinade', body: 'Deep, unhurried, before the fire is lit.' },
            { step: '02', title: 'Open flame', body: 'Char from real heat, never a boiled shortcut.' },
            { step: '03', title: 'Baste', body: 'Repeated, so the outside stays glossy and the inside stays juicy.' },
            { step: '04', title: 'Plate', body: 'Built to share — loaded spag, grills, sides.' },
          ].map((stage) => (
            <li key={stage.step} className="rounded-2xl border border-border bg-card p-3.5">
              <span className="text-[10px] font-extrabold tabular-nums text-primary/50">{stage.step}</span>
              <p className="mt-0.5 text-sm font-bold text-foreground">{stage.title}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{stage.body}</p>
            </li>
          ))}
        </ol>
        {howSlides.length > 0 && (
          <div className="mt-4">
            <StorefrontSlider sectionType="how_its_made" variant="landscape" eyebrow="From the kitchen" headline="Behind the plate." subline="Photos from the team." />
          </div>
        )}
      </section>

      {/* Reviews — one static quote for first paint, then the auto-scrolling slider. */}
      <section aria-labelledby="reviews-heading">
        <div className="mb-3">
          <span className="hg-eyebrow">Reviews</span>
          <h2 id="reviews-heading" className="font-heading text-lg font-extrabold text-foreground">Straight from students</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">From the people we cook for.</p>
        </div>
        <div className="mb-2.5 grid gap-2.5 sm:grid-cols-2">
          <Card className="p-4">
            <div className="mb-2 flex gap-0.5 text-primary" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((star) => <Star key={star} className="h-3.5 w-3.5 fill-current" />)}
            </div>
            <p className="text-sm leading-relaxed text-foreground">&ldquo;Food is where it begins. Participation is the point.&rdquo;</p>
            <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">The Holy Grills belief</p>
          </Card>
          <Card className="p-4">
            <p className="text-sm font-bold text-foreground">Ordered before?</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Reviews come from real orders. Leave yours after your next delivery.</p>
            <Link to="/menu" className="mt-2 inline-flex text-xs font-bold text-primary">Find your plate →</Link>
          </Card>
        </div>
        {reviews.length > 0 && <TestimonialSlider testimonials={reviews} />}
      </section>

      <section aria-labelledby="believers-heading">
        <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-5">
          <span className="hg-eyebrow">Since day one</span>
          <h2 id="believers-heading" className="mt-0.5 font-heading text-lg font-extrabold text-foreground">The First Believers</h2>
          <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted-foreground">
            They ordered before anyone else did. No paid ads — just a grill near the hostel blocks and students telling
            other students.
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-2xl bg-muted/50 p-3.5">
              <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">First 30 days</dt>
              <dd className="font-heading text-xl font-extrabold tabular-nums text-foreground">176</dd>
              <dd className="text-[11px] text-muted-foreground">active accounts</dd>
            </div>
            <div className="rounded-2xl bg-muted/50 p-3.5">
              <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Same window</dt>
              <dd className="font-heading text-xl font-extrabold tabular-nums text-foreground">~1,000</dd>
              <dd className="text-[11px] text-muted-foreground">site visits</dd>
            </div>
            <div className="rounded-2xl bg-muted/50 p-3.5">
              <dt className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Since</dt>
              <dd className="font-heading text-xl font-extrabold tabular-nums text-foreground">2025</dd>
              <dd className="text-[11px] text-muted-foreground">on one campus</dd>
            </div>
          </dl>
        </div>
        {supporters.length > 0 && (
          <div className="mt-4">
            <EarlySupportersSlider />
          </div>
        )}
      </section>

      <CateringCard />

      {/* Public-only: the company behind the food, kept to one compact strip. */}
      <Section
        eyebrow="More than food"
        title="One platform, more ways to participate"
        sub="Read how it started, what else is inside, and how to work with us."
        action={<Link to="/explore" className="text-xs font-bold text-primary">Explore</Link>}
      >
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { to: '/about', label: 'About Holy Grills', body: 'The story, the campus and what is coming next.' },
            { to: '/our-ecosystem', label: 'The Ecosystem', body: 'Food, points, events, marketplace and community.' },
            { to: '/our-founder', label: 'Our Founder', body: 'Who leads the company and what the work covers.' },
            { to: '/businesses', label: 'Partnerships', body: 'Catering, campaigns and campus collaborations.' },
          ].map((link) => (
            <Link key={link.to} to={link.to} className="group flex flex-col rounded-2xl border border-border bg-card p-4 transition-transform hover:-translate-y-0.5">
              <p className="text-sm font-bold text-foreground">{link.label}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{link.body}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-bold text-primary">
                Read on <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </Section>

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
        title="Find your plate."
        body="Order as a guest, start a squad with your people, or sign in to carry your points across every order."
        primary={{ to: '/menu', label: 'Explore the Menu' }}
        secondary={{ to: '/events', label: "See What's Happening" }}
      />

      <p className="pb-1 text-center text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">{APP_CONFIG.tagline}</p>
    </motion.div>
  );
}
