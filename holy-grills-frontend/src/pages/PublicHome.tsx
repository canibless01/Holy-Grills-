import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight, CalendarDays, Check, ChevronRight, Flame, Gift, Loader2, Mail, MapPin,
  ShoppingBag, Store, Users,
} from 'lucide-react';
import BrandHero from '@/components/public/BrandHero';
import MealCard from '@/components/public/MealCard';
import { PublicCard } from '@/components/public/PublicPage';
import TestimonialSlider from '@/components/TestimonialSlider';
import MascotStandee from '@/components/mascot/MascotStandee';
import { useCampus } from '@/lib/campusContext';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';
import APP_CONFIG from '@/config/app.config';

/**
 * PublicHome — the homepage a visitor sees before signing in.
 *
 * Structure follows the reconciliation brief's eleven sections, in order, built
 * from the existing design system (same cards, radii, shadows, eyebrow scale,
 * gradient CTA, mascot) so the public page and the customer app are visibly the
 * same product.
 *
 * Rendering rules:
 *   · Every heading, paragraph and call to action is static markup, so the
 *     build-time pre-render ships a complete, understandable page with no API
 *     call. That is what crawlers and slow phones see first.
 *   · Only the *content* that belongs to the backend is fetched — menu items,
 *     events, reviews, the newsletter subscription — and each section has a
 *     composed fallback (copy + route) instead of an empty hole or a spinner.
 *   · Nothing is hardcoded from the catalogue: prices, availability and images
 *     come from the API and are never guessed.
 *   · A guest with no campus chosen gets no menu/event requests (the API is
 *     campus-scoped), and the sections simply route them to /menu, where the
 *     existing campus gate asks for one.
 */
export default function PublicHome() {
  const navigate = useNavigate();
  const { campusId } = useCampus();
  const storefront = useStorefrontContent('sections');

  const [featured, setFeatured] = useState<any[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [events, setEvents] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  const testimonials = (storefront.data || [])
    .filter((s: any) => s.section_type === 'testimonial' && s.is_active !== false)
    .map((s: any) => ({
      text: s.content?.review || s.subtitle || s.title || '',
      name: s.content?.name || s.title || '',
      rating: s.content?.rating,
    }))
    .filter((t) => t.text);

  // Menu preview — only when a campus is known; the API is campus-scoped.
  useEffect(() => {
    if (!campusId) { setFeatured([]); return; }
    let live = true;
    setMenuLoading(true);
    liveApi.menu
      .getItems({ campus_id: campusId, available_only: 'true' })
      .then((response: any) => {
        if (!live) return;
        const all = response?.items || [];
        const available = all.filter((item: any) => item.is_available !== false && !item.is_sold_out);
        const picks = available.filter((item: any) => item.is_featured);
        setFeatured((picks.length ? picks : available).slice(0, 4));
      })
      .catch(() => { if (live) setFeatured([]); })
      .finally(() => { if (live) setMenuLoading(false); });
    return () => { live = false; };
  }, [campusId]);

  // Events preview — same campus rule, and a failure simply leaves the section
  // on its editorial copy.
  useEffect(() => {
    if (!campusId) { setEvents([]); return; }
    let live = true;
    liveApi.events
      .list()
      .then((response: any) => {
        if (!live) return;
        const rows = Array.isArray(response) ? response : response?.events || response?.data || [];
        setEvents(Array.isArray(rows) ? rows.slice(0, 3) : []);
      })
      .catch(() => { if (live) setEvents([]); });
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
      className="space-y-9 sm:space-y-12"
    >
      {/* 1 — HERO */}
      <BrandHero />

      {/* 2 — WHY IT MATTERS */}
      <section aria-labelledby="why-heading" className="max-w-3xl">
        <span className="hg-eyebrow">Why it matters</span>
        <h2 id="why-heading" className="font-heading font-extrabold text-xl sm:text-2xl text-foreground mt-1">
          More than what&rsquo;s on your plate.
        </h2>
        <div className="mt-3 space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
          <p>
            Campus life is full of people to meet, businesses to discover, events to experience and
            opportunities to explore.
          </p>
          <p>
            But much of what happens around campus can go unnoticed when information and experiences are
            scattered across different channels.
          </p>
          <p>
            Holy Grills brings more of these experiences together, creating easier ways for students to
            discover what&rsquo;s happening around them, participate and build meaningful connections.
          </p>
        </div>
        <p className="mt-4 rounded-2xl border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground shadow-card">
          Food brings people together. Participation creates more reasons to connect.
        </p>
      </section>

      {/* 3 — WHERE TO START */}
      <section aria-labelledby="start-heading">
        <div className="max-w-3xl">
          <span className="hg-eyebrow">Where to start</span>
          <h2 id="start-heading" className="font-heading font-extrabold text-xl sm:text-2xl text-foreground mt-1">
            Find your way into Holy Grills.
          </h2>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            Four parts of the same platform. Start with the one that is useful to you today.
          </p>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <PublicCard title="Food" to="/food" action="Explore Food" icon={<Flame className="w-4 h-4 text-primary" aria-hidden="true" />}>
            Discover meals, explore our menu and order food.
          </PublicCard>
          <PublicCard title="Holy Points" to="/holy-points" action="Explore Holy Points" icon={<Gift className="w-4 h-4 text-primary" aria-hidden="true" />}>
            The rewards and participation system that makes eligible interactions more valuable.
          </PublicCard>
          <PublicCard title="Events" to="/events" action="Explore Events" icon={<CalendarDays className="w-4 h-4 text-primary" aria-hidden="true" />} status="Active">
            Discover and participate in experiences happening around student communities.
          </PublicCard>
          <PublicCard title="Marketplace" to="/explore/marketplace" action="Learn about it" icon={<Store className="w-4 h-4 text-muted-foreground" aria-hidden="true" />} status="Awaiting activation">
            A developing commerce layer designed to connect students with businesses and products serving
            their communities.
          </PublicCard>
        </div>
      </section>

      {/* 4 — FOOD EXPERIENCE */}
      <section aria-labelledby="food-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <span className="hg-eyebrow">Food</span>
            <h2 id="food-heading" className="font-heading font-extrabold text-xl sm:text-2xl text-foreground mt-1">
              Good food is where it begins.
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Food is an everyday part of student life, and we believe it can create more than a satisfying
              meal. Explore our menu and discover what is coming from the grill.
            </p>
          </div>
          <Link to="/menu" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
            Explore the Menu
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {featured.length > 0 && (
          <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
            {featured.map((item) => (
              <MealCard key={item.id} item={item} onOpen={() => navigate(`/menu/${item.id}`)} />
            ))}
          </div>
        )}

        {featured.length === 0 && (
          <p className="mt-4 rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-card">
            {menuLoading
              ? 'Loading what is available right now…'
              : campusId
                ? 'Nothing is listed as available at this moment. The live menu always shows current prices and availability.'
                : 'Choose your campus on the menu page to see what is available right now.'}{' '}
            <Link to="/menu" className="font-bold text-primary">Open the live menu →</Link>
          </p>
        )}
      </section>

      {/* 5 — HOLY POINTS */}
      <section aria-labelledby="hp-heading" className="rounded-3xl relative overflow-hidden shadow-card bg-gradient-cta">
        <div className="relative p-6 sm:p-8 text-white">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">Holy Points</span>
          <h2 id="hp-heading" className="font-heading font-extrabold text-xl sm:text-2xl mt-1">
            Participation should have its rewards.
          </h2>
          <p className="mt-2 text-sm text-white/85 max-w-xl leading-relaxed">
            Holy Points (HP) are part of the Holy Grills participation and rewards ecosystem. Through
            eligible activities, students can earn points and access benefits made available inside the
            platform.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 max-w-md">
            {[
              { icon: ShoppingBag, title: 'Order food', body: 'Every plate counts.' },
              { icon: Flame, title: 'Keep a streak', body: 'Showing up pays.' },
              { icon: CalendarDays, title: 'Attend events', body: 'Check in, earn HP.' },
              { icon: Users, title: 'Review & refer', body: 'Bring your people.' },
            ].map((feature) => (
              <div key={feature.title} className="rounded-xl border border-white/40 p-4">
                <feature.icon className="w-5 h-5 text-white" aria-hidden="true" />
                <div className="font-bold text-sm mt-1.5 text-white">{feature.title}</div>
                <div className="text-xs text-white/75 leading-relaxed">{feature.body}</div>
              </div>
            ))}
          </div>
          <Link to="/holy-points" className="mt-5 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white text-foreground text-sm font-bold">
            Discover Holy Points
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* 6 — EVENTS */}
      <section aria-labelledby="events-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <span className="hg-eyebrow">Events</span>
            <h2 id="events-heading" className="font-heading font-extrabold text-xl sm:text-2xl text-foreground mt-1">
              There&rsquo;s more happening around campus.
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              From gatherings and experiences to organised activities, events create opportunities for
              students to connect beyond their everyday routines.
            </p>
          </div>
          <Link to="/events" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-border bg-card text-sm font-bold text-foreground hover:border-primary/40 transition-colors">
            Explore Events
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {events.length > 0 && (
          <ul className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {events.map((event) => (
              <li key={event.id} className="rounded-2xl bg-card border border-border p-4 shadow-card">
                <p className="hg-eyebrow">{event.event_date ? new Date(event.event_date).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' }) : 'Upcoming'}</p>
                <h3 className="font-heading font-extrabold text-sm text-foreground mt-1">{event.title || event.name}</h3>
                {event.location && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <MapPin className="w-3 h-3" aria-hidden="true" /> {event.location}
                  </p>
                )}
                <Link to={`/events/${event.id}`} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary">
                  View event <ChevronRight className="w-3 h-3" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 7 — REVIEWS (genuine, backend-managed; hidden while none are published) */}
      {testimonials.length > 0 && (
        <section aria-labelledby="reviews-heading" className="space-y-3">
          <div>
            <span className="hg-eyebrow">Reviews</span>
            <h2 id="reviews-heading" className="font-heading font-extrabold text-xl sm:text-2xl text-foreground mt-1">
              Straight from students.
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">From the people we cook for.</p>
          </div>
          <TestimonialSlider testimonials={testimonials} />
        </section>
      )}

      {/* 8 — FIRE FEAST SQUAD / NEWSLETTER (existing backend subscription) */}
      <section aria-labelledby="newsletter-heading" className="rounded-3xl bg-gradient-dark p-5 sm:p-7 text-white shadow-card">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4 text-accent" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <span className="text-[10px] font-bold uppercase tracking-wider text-accent block">Fire Feast Squad</span>
            <h2 id="newsletter-heading" className="text-sm font-semibold">Get the drops first.</h2>
            <span className="text-xs text-white/60 block mt-0.5">The squad hears everything early.</span>
          </div>
        </div>
        {subscribed ? (
          <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-success/20 border border-success/40 text-success text-xs font-bold w-full justify-center">
            <Check className="w-3.5 h-3.5" aria-hidden="true" /> You&rsquo;re in ❤️‍🔥.
          </div>
        ) : (
          <form onSubmit={handleNewsletter} className="flex gap-2">
            <label htmlFor="public-newsletter-email" className="sr-only">Your email</label>
            <input
              id="public-newsletter-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Your email"
              className="flex-1 px-4 py-2.5 rounded-full text-foreground text-sm bg-card border-0 focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
            <button type="submit" disabled={subscribing} className="px-5 py-2.5 rounded-full bg-gradient-cta text-white font-bold text-sm whitespace-nowrap disabled:opacity-60 active:scale-95 transition">
              {subscribing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : "I'm In"}
            </button>
          </form>
        )}
      </section>

      {/* 9 — BRAND / MASCOT */}
      <div className="flex flex-col items-center gap-2 py-2">
        <MascotStandee mascot="waving" className="w-28 h-28" alt="Holy Grills mascot waving" />
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{APP_CONFIG.tagline}</p>
      </div>

      {/* 10 — COMPANY INTRODUCTION */}
      <section aria-labelledby="company-heading" className="rounded-3xl bg-card border border-border p-6 sm:p-8 shadow-card max-w-3xl">
        <span className="hg-eyebrow">The company</span>
        <h2 id="company-heading" className="font-heading font-extrabold text-xl sm:text-2xl text-foreground mt-1">
          More than food. More ways to connect.
        </h2>
        <div className="mt-3 space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>Holy Grills is building a student ecosystem around campus participation.</p>
          <p>
            We connect students with the food, people, businesses, events and opportunities around them,
            creating more ways to participate and find value in campus life.
          </p>
          <p>
            Starting at FUTA in Akure, we are building towards a connected network that can serve student
            communities across universities.
          </p>
        </div>
        <Link to="/about" className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-border text-sm font-bold text-foreground hover:border-primary/40 transition-colors">
          About Holy Grills
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </section>
    </motion.div>
  );
}
