import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CalendarDays, Check, ChevronRight, Gift, Loader2, Mail, MapPin, ShoppingBag, Users, Utensils } from 'lucide-react';
import { PublicHero } from '@/components/public/PublicHero';
import { BrandPanel, CTAStrip } from '@/components/public/PublicUI';
import HeroCarousel from '@/components/HeroCarousel';
import AutoScrollCarousel from '@/components/AutoScrollCarousel';
import KitchenStatusBox from '@/components/KitchenStatusBox';
import SquadOrderEducation from '@/components/SquadOrderEducation';
import StorefrontSlider from '@/components/storefront/StorefrontSlider';
import TestimonialSlider from '@/components/TestimonialSlider';
import EarlySupportersSlider from '@/components/storefront/EarlySupportersSlider';
import CateringCard from '@/components/CateringCard';
import { useCampus } from '@/lib/campusContext';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { liveApi } from '@/lib/liveApi';
import { menuImage } from '@/lib/menuImages';
import { toast } from '@/components/ui/use-toast';
import APP_CONFIG from '@/config/app.config';

const HP_TILES = [
  { icon: ShoppingBag, title: 'Earn on orders', body: 'Every plate counts.' },
  { icon: CalendarDays, title: 'Show up', body: 'Events and streaks add HP.' },
  { icon: Gift, title: 'Spend it', body: 'Food, sides and tickets.' },
  { icon: Users, title: 'Climb tiers', body: 'Ember to Holy.' },
];

// Shown only until the live catalogue answers, so the rail is never blank.
const MENU_TEASER = [
  { name: 'Loaded Spag', note: 'The signature plate', art: 'from-[#E2401A] to-[#6A1F00]', icon: Utensils },
  { name: 'Grills', note: 'Chicken and skewers', art: 'from-[#F2B84B] to-[#B21F05]', icon: Utensils },
  { name: 'Sides and fries', note: 'The plate that disappears', art: 'from-[#E2571E] to-[#3B1509]', icon: Utensils },
  { name: 'Combos', note: 'Built to share', art: 'from-[#A8301A] to-[#160D09]', icon: Users },
];

/**
 * PublicHome: the guest homepage.
 *
 * It follows the signed-in home in the same order. Hero, campus, kitchen status,
 * the menu rail, banners, Holy Points, Squad Orders, how it is made, reviews,
 * early supporters, catering, newsletter.
 *
 * Three rules held the design together:
 *   · sections that carry backend content render the app's own components, so a
 *     change in the admin shows up here with no second implementation;
 *   · nothing is invented. If a feed is empty, the section is absent instead of
 *     being filled with placeholder statistics;
 *   · the menu rail is image led and centre aligned, and every card opens the
 *     dish it shows.
 */
export default function PublicHome() {
  const navigate = useNavigate();
  const { campusId, campus, campuses = [], selectCampus, openGate, campusesLoading } = useCampus();
  const { addToCart } = useHolyGrill();
  const storefront = useStorefrontContent('sections');
  const earlySupporters = useStorefrontContent('early-supporters');
  const banners = useStorefrontContent('banners');

  const [categories, setCategories] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [menuState, setMenuState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [email, setEmail] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  useEffect(() => {
    if (!campusId) { setCategories([]); setItems([]); setMenuState('idle'); return; }
    let live = true;
    setMenuState('loading');
    Promise.all([
      liveApi.menu.getCategories({ campus_id: campusId }).catch(() => []),
      liveApi.menu.getItems({ campus_id: campusId, available_only: 'true' }).catch(() => ({ items: [] })),
    ]).then(([categoryList, itemResult]) => {
      if (!live) return;
      setCategories(Array.isArray(categoryList) ? categoryList : categoryList?.categories || []);
      setItems(itemResult?.items || []);
      setMenuState('ready');
    });
    return () => { live = false; };
  }, [campusId]);

  const howSlides = (storefront.data || []).filter(
    (section: any) => section.section_type === 'how_its_made' && section.is_active !== false,
  );
  const testimonials = (storefront.data || [])
    .filter((section: any) => section.section_type === 'testimonial' && section.is_active !== false)
    .map((section: any) => ({
      text: section.content?.review || section.subtitle || section.title || '',
      name: section.content?.name || section.title || '',
      rating: section.content?.rating,
    }))
    .filter((review) => review.text);
  const supporters = earlySupporters.data || [];

  // One card per real category, using that category's first dish so the card has
  // both a picture and a destination.
  const categoryCards = categories
    .map((category: any) => {
      const inCategory = items.filter((item: any) =>
        item.category_id === category.id || item.menu_categories?.id === category.id);
      const withPhoto = inCategory.find((item: any) => item.image_url) || inCategory[0];
      return { category, item: withPhoto, count: inCategory.length };
    })
    .filter((entry: any) => entry.count > 0)
    .slice(0, 6);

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
      className="space-y-8"
    >
      <PublicHero />

      {/* Campus, then the kitchen. Both come before the menu, as in the app. */}
      <section aria-labelledby="campus-heading" className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p id="campus-heading" className="text-xs font-extrabold text-foreground">
              {campusId ? `Ordering from ${campus?.name || 'your campus'}` : 'Where are you ordering from?'}
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {campusId
                ? 'The menu, kitchen hours and prices follow this campus.'
                : 'Choose a campus and the menu, kitchen hours and delivery options load around you.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openGate('continue', 'prompt')}
            className="shrink-0 rounded-full border border-border px-3 py-1.5 text-[11px] font-bold text-foreground"
          >
            {campusId ? 'Change' : 'Choose campus'}
          </button>
        </div>

        {!campusId && !campusesLoading && campuses.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {campuses.slice(0, 4).map((option: any) => (
              <button
                key={option.id}
                type="button"
                onClick={() => selectCampus(option.id)}
                className="rounded-full bg-primary/10 px-3 py-1.5 text-[11px] font-bold text-primary"
              >
                {option.name}
              </button>
            ))}
          </div>
        )}
      </section>

      {campusId && <KitchenStatusBox />}

      {/* Menu rail: images first, centred, auto scrolling, one card per category. */}
      <section aria-labelledby="menu-heading">
        <div className="mx-auto max-w-2xl text-center">
          <span className="hg-eyebrow">Today&rsquo;s plates</span>
          <h2 id="menu-heading" className="font-heading text-lg font-extrabold text-foreground">
            {menuState === 'ready' && categoryCards.length ? 'What is coming off the grill' : 'Made for sharing'}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {campusId ? 'Tap a plate to open it.' : 'Pick your campus to see today\'s menu.'}
          </p>
        </div>

        <div className="mx-auto mt-4 max-w-4xl overflow-hidden">
          <div className="[mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
          {categoryCards.length > 0 ? (
            <AutoScrollCarousel speed={26}>
              {[...categoryCards, ...categoryCards].map((entry: any, index: number) => (
                <Link
                  key={`${entry.category.id}-${index}`}
                  to={entry.item ? `/menu/${entry.item.id}` : '/menu'}
                  className="group flex w-32 flex-shrink-0 snap-center flex-col items-center gap-2 px-1 text-center"
                >
                  <span className="relative block h-28 w-28 overflow-hidden rounded-full border border-border bg-muted">
                    {entry.item?.image_url ? (
                      <img
                        src={menuImage(entry.item.image_url)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <BrandPanel compact />
                    )}
                  </span>
                  <span className="w-full">
                    <span className="block truncate text-[11px] font-extrabold text-foreground">{entry.category.name}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{entry.item?.name || 'See the menu'}</span>
                  </span>
                </Link>
              ))}
            </AutoScrollCarousel>
          ) : (
            <AutoScrollCarousel speed={26}>
              {[...MENU_TEASER, ...MENU_TEASER].map((teaser, index) => (
                <Link
                  key={`${teaser.name}-${index}`}
                  to="/menu"
                  className="group flex w-32 flex-shrink-0 snap-center flex-col items-center gap-2 px-1 text-center"
                >
                  <span className={`relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br ${teaser.art}`}>
                    <teaser.icon className="h-7 w-7 text-white/80" aria-hidden="true" />
                  </span>
                  <span className="w-full">
                    <span className="block truncate text-[11px] font-extrabold text-foreground">{teaser.name}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{teaser.note}</span>
                  </span>
                </Link>
              ))}
            </AutoScrollCarousel>
          )}
          </div>
        </div>

        <div className="mt-3 flex justify-center">
          <Link to="/menu" className="inline-flex items-center gap-1 text-xs font-bold text-primary">
            Explore the menu <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {(banners.data?.length ?? 0) > 0 && <HeroCarousel placement="home" />}

      {/* Holy Points: no buttons here, the section is an invitation, not a gate. */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-cta p-5 text-white shadow-card sm:p-6">
        <div className="relative">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">Holy Points</span>
          <h2 className="mb-1 mt-1 font-heading text-xl font-extrabold">Eat. Earn. Come Back.</h2>
          <p className="mb-4 max-w-md text-sm text-white/80">
            Points on what you order, what you attend, and who you bring. Spend them on food and tickets.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            {HP_TILES.map((tile) => (
              <div key={tile.title} className="rounded-xl border border-white/30 p-3.5">
                <tile.icon className="mb-1.5 h-5 w-5 text-white" aria-hidden="true" />
                <div className="text-sm font-bold text-white">{tile.title}</div>
                <div className="text-xs leading-relaxed text-white/75">{tile.body}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <SquadOrderEducation />

      {howSlides.length > 0 ? (
        <StorefrontSlider
          sectionType="how_its_made"
          variant="landscape"
          eyebrow="How it is made"
          headline="Made the long way."
          subline="The care behind every plate."
        />
      ) : (
        <p className="mx-auto max-w-2xl text-center text-[11px] leading-relaxed text-muted-foreground">
          Deep marinade, open flame, repeated basting. Nothing boiled first.
        </p>
      )}

      {testimonials.length > 0 ? (
        <section aria-labelledby="reviews-heading">
          <div className="mb-2">
            <span className="hg-eyebrow">Reviews</span>
            <h2 id="reviews-heading" className="font-heading text-lg font-extrabold text-foreground">Straight from students</h2>
          </div>
          <TestimonialSlider testimonials={testimonials} />
        </section>
      ) : (
        <p className="mx-auto max-w-xl border-l-2 border-primary/30 pl-4 text-center text-sm italic leading-relaxed text-muted-foreground">
          &ldquo;Food is where it begins. Participation is the point.&rdquo;
          <span className="mt-1 block text-[10px] font-extrabold uppercase tracking-wider not-italic">The Holy Grills belief</span>
        </p>
      )}

      {supporters.length > 0 && <EarlySupportersSlider />}

      <CateringCard />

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
