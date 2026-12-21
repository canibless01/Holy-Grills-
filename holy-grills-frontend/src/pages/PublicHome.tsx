import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight, CalendarDays, Check, ChevronRight, Flame, Gift, Loader2, Mail, MapPin,
  ShoppingBag, Store, Users, Utensils,
} from 'lucide-react';
import MascotStandee from '@/components/mascot/MascotStandee';
import TestimonialSlider from '@/components/TestimonialSlider';
import { BrandHero } from '@/components/public/BrandHero';
import {
  Bed, CTAPanel, Chip, FeatureTile, ImageTile, LoopPath, PullQuote, SectionHead, StatRow,
} from '@/components/public/PublicUI';
import { useCampus } from '@/lib/campusContext';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { liveApi } from '@/lib/liveApi';
import { toast } from '@/components/ui/use-toast';
import { formatNaira } from '@/lib/hgUtils';
import { menuImage } from '@/lib/menuImages';
import APP_CONFIG from '@/config/app.config';

const FOOD_PHOTO = '/photos/hostel-table.jpg';
const GRILL_PHOTO = '/photos/catering-fire.jpg';
const BRAND_ART = '/brand/mascot-yummy.jpg';

/**
 * PublicHome — the visitor homepage.
 *
 * Composition, not a card list: an image hero, a dark marquee band, then
 * alternating beds (cream → paper → dark → fire → paper → cream → brand) with
 * real imagery, oversized numerals, the mascot art and one full-width call to
 * action. It borrows the signed-in homepage's devices — the fire gradient panel,
 * the dark brand bed, the mascot standee, image cards with scrims — so the public
 * site reads as the same product.
 *
 * Rendering rules are unchanged: every heading, paragraph and CTA is static
 * markup (the pre-render ships a finished page), and only backend-owned content
 * (menu items, events, reviews, newsletter) is fetched, each with a composed
 * fallback instead of a spinner.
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
        setFeatured((picks.length ? picks : available).slice(0, 3));
      })
      .catch(() => { if (live) setFeatured([]); })
      .finally(() => { if (live) setMenuLoading(false); });
    return () => { live = false; };
  }, [campusId]);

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

  const dateLabel = (value?: string) => {
    if (!value) return 'Upcoming';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return 'Upcoming';
    return date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="space-y-5 sm:space-y-7"
    >
      {/* 1 — HERO */}
      <BrandHero />

      {/* Marquee band — the five parts of one platform, in one continuous line. */}
      <div className="-mx-4 overflow-hidden bg-gradient-dark py-3 sm:mx-0 sm:rounded-2xl">
        <div className="hg-marquee flex w-max items-center text-[10px] font-extrabold uppercase tracking-[0.18em]">
          {[0, 1].map((copy) => (
            <ul key={copy} aria-hidden={copy === 1} className="flex items-center gap-6 pr-6 text-white/80">
              {[
                { label: 'Food', muted: false },
                { label: 'Holy Points', muted: false },
                { label: 'Events', muted: false },
                { label: 'Marketplace · soon', muted: true },
                { label: 'Community', muted: false },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-6">
                  <span className={item.muted ? 'text-white/45' : 'text-white'}>{item.label}</span>
                  <span className="h-1 w-1 rounded-full bg-[#F2B84B]" aria-hidden="true" />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      {/* 2 — WHY IT MATTERS */}
      <Bed tone="cream">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <SectionHead
              eyebrow="Why it matters"
              title="More than what’s on your plate."
              lead="Campus life is full of people to meet, businesses to discover, events to experience and opportunities to explore — but much of it goes unnoticed when it is scattered across different channels."
            />
            <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>
                Holy Grills brings more of these experiences together, creating easier ways for students to
                discover what’s happening around them, participate and build meaningful connections.
              </p>
            </div>
            <div className="mt-5">
              <PullQuote cite="The idea behind the platform">Food brings people together. Participation creates more reasons to connect.</PullQuote>
            </div>
          </div>
          <div className="relative lg:col-span-5">
            <div className="relative overflow-hidden rounded-3xl border border-border bg-card shadow-card">
              <img src={BRAND_ART} alt="Holy Grills mascot holding a grilled heart with flames" loading="lazy" decoding="async" className="h-56 w-full object-cover sm:h-72" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#160d09]/90 to-transparent p-4">
                <p className="font-heading text-sm font-extrabold text-white">Made With More Than Flame</p>
                <p className="text-[11px] text-white/70">Faith. Love. Energy. Flavor.</p>
              </div>
            </div>
            <MascotStandee mascot="thumbsup" className="absolute -bottom-6 -left-4 w-20 sm:w-24" alt="Holy Grills mascot giving a thumbs up" />
          </div>
        </div>
      </Bed>

      {/* 3 — WHERE TO START */}
      <section aria-labelledby="start-heading">
        <SectionHead
          eyebrow="Where to start"
          title="Find your way into Holy Grills."
          lead="Four parts of the same platform. Start with the one that is useful to you today."
          action={<Link to="/explore" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground hover:border-primary/40">Open Explore <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" /></Link>}
        />
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureTile icon={<Flame className="w-5 h-5" aria-hidden="true" />} title="Food" body="Discover meals, explore the menu and order food." to="/food" action="Explore Food" />
          <FeatureTile icon={<Gift className="w-5 h-5" aria-hidden="true" />} title="Holy Points" body="The rewards and participation system behind every order." to="/holy-points" action="Explore Holy Points" />
          <FeatureTile icon={<CalendarDays className="w-5 h-5" aria-hidden="true" />} title="Events" body="Discover experiences happening around student communities." to="/events" action="Explore Events" status="Active" />
          <FeatureTile icon={<Store className="w-5 h-5" aria-hidden="true" />} title="Marketplace" body="A developing commerce layer for campus businesses and products." to="/explore/marketplace" action="Learn about it" status="Awaiting activation" />
        </div>
      </section>

      {/* 4 — FOOD */}
      <Bed tone="dark">
        <SectionHead
          invert
          eyebrow="Food"
          title="Good food is where it begins."
          lead="Open-flame grilled favourites, sides and Loaded Spag — freshly prepared and made for sharing."
          action={<Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Open the menu <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" /></Link>}
        />
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {featured.length > 0 ? featured.map((item) => (
            <ImageTile
              key={item.id}
              to={`/menu/${item.id}`}
              image={menuImage(item.image_url, 480)}
              alt={item.name}
              kicker={item.is_available === false || item.is_sold_out ? 'Sold out' : 'Available now'}
              title={item.name}
              meta={<span className="font-extrabold text-white">{formatNaira(item.price)}</span>}
            />
          )) : (
            <>
              <ImageTile to="/menu" image={FOOD_PHOTO} alt="Holy Grills plates with grilled chicken, chips and plantain" kicker="Signature" title="Loaded Spag" body="Spaghetti with beef, hot dogs, plantain and vegetables." meta="See live price on the menu" />
              <ImageTile to="/menu" image={GRILL_PHOTO} alt="Students holding plates of grilled chicken and chips at a campus grill" kicker="From the grill" title="Flame-grilled favourites" body="Marinated, then cooked over open fire and basted to the end." meta="See live price on the menu" />
              <div className="flex flex-col justify-between rounded-3xl border border-white/12 bg-white/[0.06] p-5">
                <div>
                  <Chip tone="dark"><Utensils className="w-3 h-3" aria-hidden="true" /> The live menu</Chip>
                  <p className="mt-3 text-sm leading-relaxed text-beige-soft/85">
                    {menuLoading
                      ? 'Checking what is available right now…'
                      : campusId
                        ? 'Nothing is listed as available at this moment. The menu always shows current prices and availability.'
                        : 'Pick your campus on the menu page and the live list loads for it — prices and availability always come from the kitchen.'}
                  </p>
                </div>
                <Link to="/menu" className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#F2B84B]">
                  Open the live menu <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </>
          )}
        </div>
      </Bed>

      {/* 5 — HOLY POINTS */}
      <Bed tone="fire">
        <div className="grid gap-7 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <Chip tone="fire">Holy Points</Chip>
            <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-white sm:text-2xl lg:text-[1.9rem]">
              Participation should have its rewards.
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">
              Holy Points (HP) are the Holy Grills participation and rewards ecosystem. Eligible activity earns
              points; points open rewards inside the platform. No rates are quoted here — your account always
              shows the live rules.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:max-w-lg">
              {[
                { icon: ShoppingBag, title: 'Order food', body: 'Every plate counts.' },
                { icon: Flame, title: 'Keep a streak', body: 'Showing up pays.' },
                { icon: CalendarDays, title: 'Attend events', body: 'Check in, earn HP.' },
                { icon: Users, title: 'Review & refer', body: 'Bring your people.' },
              ].map((feature) => (
                <div key={feature.title} className="rounded-2xl border border-white/35 bg-white/10 p-3.5">
                  <feature.icon className="h-5 w-5 text-white" aria-hidden="true" />
                  <div className="mt-1.5 text-sm font-bold text-white">{feature.title}</div>
                  <div className="text-[11px] leading-relaxed text-white/80">{feature.body}</div>
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link to="/holy-points" className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-3 text-sm font-bold text-foreground">How HP works</Link>
              <Link to="/register" className="inline-flex items-center gap-1.5 rounded-full border border-white/40 px-5 py-3 text-sm font-bold text-white">Create an account</Link>
            </div>
          </div>
          <div className="flex justify-center lg:col-span-5 lg:justify-end">
            <MascotStandee mascot="cheering" className="w-40 sm:w-52" alt="Holy Grills mascot cheering" />
          </div>
        </div>
      </Bed>

      {/* 6 — EVENTS */}
      <section aria-labelledby="events-heading">
        <SectionHead
          eyebrow="Events"
          title="There’s more happening around campus."
          lead="Gatherings, experiences and organised activities — another reason to be part of campus life."
          action={<Link to="/events" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground hover:border-primary/40">Explore Events <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" /></Link>}
        />
        {events.length > 0 ? (
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {events.map((event) => (
              <li key={event.id}>
                <Link to={`/events/${event.id}`} className="group flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-card transition-transform hover:-translate-y-0.5">
                  <div className="flex items-center gap-3 border-b border-border bg-gradient-soft px-4 py-3">
                    <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-cta text-white shadow-glow">
                      <span className="font-heading text-base font-extrabold leading-none">{dateLabel(event.event_date).split(' ')[0]}</span>
                      <span className="text-[9px] font-bold uppercase">{dateLabel(event.event_date).split(' ')[1] || ''}</span>
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-primary">Event</p>
                      <h3 className="truncate font-heading text-sm font-extrabold text-foreground">{event.title || event.name}</h3>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    {event.location && (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {event.location}
                      </p>
                    )}
                    <span className="mt-auto pt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                      View event <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4">
            <Bed tone="cream" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-xl">
                <h3 className="font-heading font-extrabold text-lg text-foreground">Events are live on the platform.</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  What is listed depends on your campus and the day. Open the events page to see what is on, or
                  talk to us about bringing your own event to Holy Grills.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Link to="/events" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">See events</Link>
                <Link to="/businesses" className="rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground">Host with us</Link>
              </div>
            </Bed>
          </div>
        )}
      </section>

      {/* 7 — REVIEWS (genuine, backend-managed; absent while none are published) */}
      {testimonials.length > 0 && (
        <Bed tone="cream">
          <SectionHead eyebrow="Reviews" title="Straight from students." lead="From the people we cook for." />
          <div className="mt-4">
            <TestimonialSlider testimonials={testimonials} />
          </div>
        </Bed>
      )}

      {/* 8 — NEWSLETTER */}
      <Bed tone="brand">
        <div className="grid gap-5 sm:grid-cols-12 sm:items-center">
          <div className="sm:col-span-7">
            <Chip tone="glass"><Mail className="w-3 h-3" aria-hidden="true" /> Fire Feast Squad</Chip>
            <h2 className="mt-3 font-heading text-xl font-extrabold text-white sm:text-2xl">Get the drops first.</h2>
            <p className="mt-1.5 text-sm text-white/80">The squad hears everything early — new plates, events and drops.</p>
          </div>
          <div className="sm:col-span-5">
            {subscribed ? (
              <p className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/40 bg-white/15 px-4 py-3 text-xs font-bold text-white">
                <Check className="h-4 w-4" aria-hidden="true" /> You’re in ❤️‍🔥
              </p>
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
                  className="min-w-0 flex-1 rounded-full border-0 bg-white px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-white/60"
                />
                <button type="submit" disabled={subscribing} className="shrink-0 rounded-full border border-white/40 bg-white/15 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
                  {subscribing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : "I'm In"}
                </button>
              </form>
            )}
          </div>
        </div>
      </Bed>

      {/* 9 — COMPANY */}
      <section aria-labelledby="company-heading" className="grid gap-4 lg:grid-cols-12 lg:items-stretch">
        <div className="relative overflow-hidden rounded-3xl border border-border lg:col-span-5">
          <img src="/photos/one-grill-story.jpg" alt="Holy Grills grill set up at a FUTA hostel, students waiting for their food" loading="lazy" decoding="async" className="h-56 w-full object-cover object-right lg:h-full" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#160d09]/90 via-[#160d09]/25 to-transparent" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 p-5">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">Since 7 January 2025</p>
            <p className="font-heading text-lg font-extrabold text-white">From one grill at FUTA to a campus platform.</p>
          </div>
        </div>
        <div className="lg:col-span-7">
          <Bed tone="paper" className="h-full">
            <SectionHead
              eyebrow="The company"
              title="More than food. More ways to connect."
              lead="Holy Grills is building a student ecosystem around campus participation."
            />
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>
                We connect students with the food, people, businesses, events and opportunities around them —
                and starting at FUTA in Akure, we are building towards a connected network that can serve student
                communities across universities.
              </p>
            </div>
            <div className="mt-5">
              <LoopPath steps={['Discover', 'Participate', 'Benefit', 'Return']} />
            </div>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link to="/about" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">About Holy Grills</Link>
              <Link to="/our-ecosystem" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-5 py-3 text-sm font-bold text-foreground">See the ecosystem</Link>
            </div>
          </Bed>
        </div>
      </section>

      {/* Launch proof — real figures, inside their timeframe. */}
      <StatRow
        items={[
          { value: '7 Jan 2025', label: 'Founded', note: 'Community first, kitchen second' },
          { value: '25 Jan 2026', label: 'Went online', note: 'Ordering moved to the platform' },
          { value: '~1,000', label: 'Launch-month visits', note: 'Nov 2026 · no paid ads' },
          { value: '176', label: 'Active users', note: 'First ~30 days · not current live figures' },
        ]}
      />

      {/* 10 — CLOSING */}
      <CTAPanel
        title="Ready when you are."
        body="Order as a guest, or create an account for order history, Holy Points and rewards. Either way, the fire is already on."
        primary={{ to: '/menu', label: 'Order Food' }}
        secondary={{ to: '/track-orders', label: 'Track an order' }}
        mascot={<MascotStandee mascot="waving" className="w-28 sm:w-36" alt="Holy Grills mascot waving" />}
      />

      <p className="pb-2 text-center text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">{APP_CONFIG.tagline}</p>
    </motion.div>
  );
}
