import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CalendarDays, Check, ChevronRight, Gift, Loader2, Mail, MapPin, ShoppingBag, Users } from 'lucide-react';
import { PublicHero } from '@/components/public/PublicHero';
import { CTAStrip, Thumb } from '@/components/public/PublicUI';
import HeroCarousel from '@/components/HeroCarousel';
import KitchenStatusBox from '@/components/KitchenStatusBox';
import SquadOrderEducation from '@/components/SquadOrderEducation';
import StorefrontSlider from '@/components/storefront/StorefrontSlider';
import TestimonialSlider from '@/components/TestimonialSlider';
import EarlySupportersSlider from '@/components/storefront/EarlySupportersSlider';
import CateringCard from '@/components/CateringCard';
import AndroidDownloadCard from '@/components/android/AndroidDownloadCard';
import { useCampus } from '@/lib/campusContext';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';
import { PUBLIC_IMAGES } from '@/config/publicImages';

const HP_TILES = [
  { icon: ShoppingBag, title: 'Earn on orders', body: 'Every plate counts.' },
  { icon: CalendarDays, title: 'Show up', body: 'Events and streaks add HP.' },
  { icon: Gift, title: 'Spend it', body: 'Food, sides and tickets.' },
  { icon: Users, title: 'Climb tiers', body: 'Ember to Holy.' },
];

/**
 * The three ways into the menu. Static on purpose: the guest should see a
 * finished first screen before any campus is picked or any request answers.
 * These are categories, never dishes, and every one opens the menu page.
 */
const CATEGORY_CARDS = [
  { name: 'Loaded Spag', note: 'The signature plate', image: PUBLIC_IMAGES.categoryLoadedSpag },
  { name: 'Protein', note: 'Grilled on open flame', image: PUBLIC_IMAGES.categoryProtein },
  { name: 'Sides', note: 'Fries, plantain and more', image: PUBLIC_IMAGES.categorySides },
];

/**
 * CategoryRail: one large card at a time on a phone, easing to the next every
 * few seconds so the rail feels alive, and a still, centred row of three on
 * desktop. Touch or pointer contact pauses the rotation.
 */
function CategoryRail() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const trackRef = useRef<HTMLUListElement | null>(null);
  const programmatic = useRef(false);
  const resumeTimer = useRef<number | null>(null);

  /** Hold the rotation for a moment after a real interaction, then carry on. */
  const pauseBriefly = () => {
    setPaused(true);
    if (resumeTimer.current) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setPaused(false), 7000);
  };

  useEffect(() => () => {
    if (resumeTimer.current) window.clearTimeout(resumeTimer.current);
  }, []);

  // Advance on every width. On a phone that scrolls the track; on desktop, where
  // all three fit, it moves the spotlight and the dots instead.
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => setActive((i) => (i + 1) % CATEGORY_CARDS.length), 3800);
    return () => window.clearInterval(id);
  }, [paused]);

  // Keep the track on the active card, but only when it can actually scroll.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    if (track.scrollWidth <= track.clientWidth + 8) return;
    const card = track.children[active] as HTMLElement | undefined;
    if (!card) return;
    programmatic.current = true;
    track.scrollTo({ left: card.offsetLeft - (track.clientWidth - card.clientWidth) / 2, behavior: 'smooth' });
    const timer = window.setTimeout(() => { programmatic.current = false; }, 700);
    return () => window.clearTimeout(timer);
  }, [active]);

  /** A swipe is the truth: read the nearest card and move the dots to it. */
  const syncFromScroll = () => {
    if (programmatic.current) return;
    const track = trackRef.current;
    if (!track) return;
    const center = track.scrollLeft + track.clientWidth / 2;
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    Array.from(track.children).forEach((child, index) => {
      const el = child as HTMLElement;
      const middle = el.offsetLeft + el.clientWidth / 2;
      const distance = Math.abs(middle - center);
      if (distance < best) {
        best = distance;
        nearest = index;
      }
    });
    setActive((prev) => (prev === nearest ? prev : nearest));
    pauseBriefly();
  };

  return (
    <div className="mt-4 sm:mt-6">
      <ul
        ref={trackRef}
        aria-label="Menu categories"
        onScroll={syncFromScroll}
        onPointerDown={pauseBriefly}
        onWheel={pauseBriefly}
        className="flex snap-x snap-mandatory items-start gap-4 overflow-x-auto px-[6%] pb-1 scrollbar-hide sm:justify-center sm:gap-10 sm:overflow-visible sm:px-0"
      >
        {CATEGORY_CARDS.map((card, index) => (
          <li key={card.name} className="w-[88%] max-w-[22rem] shrink-0 snap-center sm:w-40 sm:max-w-none lg:w-44">
            <Link to="/menu" className="group flex flex-col items-center gap-2.5 text-center">
              <Thumb
                src={card.image.src}
                alt={card.image.alt}
                className={`aspect-square w-full rounded-full border border-border shadow-card transition-all duration-500 ${
                  index === active ? 'ring-2 ring-primary ring-offset-4 ring-offset-background' : 'sm:opacity-90'
                }`}
              />
              <span className="w-full">
                <span className="block text-base font-extrabold text-foreground">{card.name}</span>
                <span className="block text-xs text-muted-foreground">{card.note}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex justify-center gap-1.5">
        {CATEGORY_CARDS.map((card, index) => (
          <button
            key={card.name}
            type="button"
            aria-label={`Show ${card.name}`}
            aria-pressed={index === active}
            onClick={() => {
              setActive(index);
              pauseBriefly();
            }}
            className={`h-1.5 rounded-full transition-all ${index === active ? 'w-5 bg-primary' : 'w-1.5 bg-border'}`}
          />
        ))}
      </div>
    </div>
  );
}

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
  const { campusId, openGate, campusesLoading } = useCampus();
  const { addToCart } = useHolyGrill();
  const storefront = useStorefrontContent('sections');
  const earlySupporters = useStorefrontContent('early-supporters');
  const banners = useStorefrontContent('banners');

  // Guests get the campus picker as a pop-up, the same gate the app uses, not a
  // permanent bar in the page. It asks once per visit and only when no campus is
  // already known.
  useEffect(() => {
    if (campusId || campusesLoading) return;
    const timer = setTimeout(() => openGate('continue', 'prompt'), 700);
    return () => clearTimeout(timer);
  }, [campusId, campusesLoading, openGate]);

  const [email, setEmail] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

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
  const hasCatering = (storefront.data || []).some(
    (section: any) => section.section_type === 'catering' && section.is_active !== false,
  );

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

      {/* Android / iOS install strip: the same soft banner the signed-in home
          carries. On Android it links to the APK, on iOS it opens the Add to
          Home Screen instructions, and it renders nothing on desktop. */}
      <AndroidDownloadCard />

      {campusId && <KitchenStatusBox />}

      {/* Guests without a campus get the picker as a pop-up on landing and this
          quiet strip underneath it, so the choice is still one tap away after
          the pop-up has been dismissed. Campus-specific content (today's kitchen
          status) appears as soon as one is picked. */}
      {!campusId && (
        <section aria-label="Choose your campus" className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-card">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10">
            <MapPin className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-foreground">Choose your campus</p>
            <p className="text-xs text-muted-foreground">One tap, and today&rsquo;s kitchen shows up here.</p>
          </div>
          <button
            type="button"
            onClick={() => openGate('continue', 'prompt')}
            className="shrink-0 rounded-full bg-gradient-cta px-3.5 py-2 text-xs font-bold text-white shadow-glow"
          >
            Pick campus
          </button>
        </section>
      )}

      {/* Menu rail: three static categories with their own photos, rotating on a phone. */}
      <section aria-labelledby="menu-heading">
        <div className="mx-auto max-w-2xl text-center">
          <span className="hg-eyebrow">Today&rsquo;s plates</span>
          <h2 id="menu-heading" className="font-heading text-lg font-extrabold text-foreground">
            Made for sharing
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Pick a category to see the whole menu.
          </p>
        </div>

        <CategoryRail />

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
        /* One line, so the method is still readable to a crawler before the kitchen
           publishes its slider. No heading, no card, no repeat of the real section. */
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Marinated, grilled on open flame, basted to the end.{' '}
          <Link to="/food" className="font-bold text-primary">
            How it is made
          </Link>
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
          &ldquo;Food is the entry point. Participation is the point.&rdquo;
          <span className="mt-1 block text-[10px] font-extrabold uppercase tracking-wider not-italic">The Holy Grills belief</span>
        </p>
      )}

      {supporters.length > 0 && <EarlySupportersSlider />}

      {hasCatering && <CateringCard />}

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
        body="Start a squad with your people, earn points as you go, or simply find your plate."
        primary={{ to: '/menu', label: 'Explore the Menu' }}
        secondary={{ to: '/events', label: "See What's Happening" }}
      />

    </motion.div>
  );
}
