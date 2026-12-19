import AndroidDownloadCard from '@/components/android/AndroidDownloadCard';
import { useResumeEffect } from '@/hooks/useResumeEffect';
import { lazy, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChevronRight, TrendingUp, Gift, Mail, Check, Trophy, Zap, Loader2, Flame } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { useCampus } from '@/lib/campusContext';
import { toast } from '@/components/ui/use-toast';
import MenuItemCard from '@/components/MenuItemCard';
import HeroCarousel from '@/components/HeroCarousel';
import AutoScrollCarousel from '@/components/AutoScrollCarousel';
import TestimonialSlider from '@/components/TestimonialSlider';
import KitchenClosedPopup from '@/components/KitchenClosedPopup';
import type { KitchenStatus } from '@/components/KitchenStatusBox';
import KitchenStatusBox from '@/components/KitchenStatusBox';
import OrderSuggestionCard from '@/components/OrderSuggestionCard';
import ActiveOrderCard from '@/components/ActiveOrderCard';
import SquadOrderEducation from '@/components/SquadOrderEducation';
import StorefrontSlider from '@/components/storefront/StorefrontSlider';
import GiftCampaignTeaser from '@/components/GiftCampaignTeaser';
import EarlySupportersSlider from '@/components/storefront/EarlySupportersSlider';
import CateringCard from '@/components/CateringCard';
import SEO from '@/components/SEO';
import CountUp from '@/components/CountUp';
import MascotStandee from '@/components/mascot/MascotStandee';
import FlameMark from '@/components/FlameMark';
import ModalPortal from '@/components/ModalPortal';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { msg } from '@/lib/messages';
import { useCurrentRank } from '@/hooks/useCurrentRank';
const Dashboard = lazy(() => import('@/pages/Dashboard'));

const HOLY_POINTS_FEATURES = [
  { icon: Flame, title: 'Earn on orders', body: 'Every plate counts.', to: '/menu' },
  { icon: Trophy, title: 'Leaderboard', body: 'Climb the ranks.', to: '/leaderboard' },
  { icon: Gift, title: 'Redeem rewards', body: 'Free sides, drops.', to: '/rewards' },
  { icon: Zap, title: 'Streak bonus', body: 'Keep showing up.', popup: 'streak' },
];

export default function Home() {
  const navigate = useNavigate();
  const { campusId } = useCampus();
  const { hpBalance, addToCart, isAuthenticated, streak, user } = useHolyGrill();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tourStep, setTourStep] = useState<number | null>(null);
  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    const pendingKey = 'hg_onboarding_tour_pending';
    if (localStorage.getItem(pendingKey) === '1' || searchParams.get('tour') === '1') {
      setTourStep(0);
      localStorage.removeItem(pendingKey);
      if (searchParams.has('tour')) { const next = new URLSearchParams(searchParams); next.delete('tour'); setSearchParams(next, { replace: true }); }
    }
  }, [isAuthenticated, user?.id]);
  const finishTour = () => setTourStep(null);
  const [kitchenStatus, setKitchenStatus] = useState<KitchenStatus | null>(null);
  const [featuredItems, setFeaturedItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [showStreakPopup, setShowStreakPopup] = useState(false);
  const [showKitchenDetails, setShowKitchenDetails] = useState(false);
  const myRank = useCurrentRank();
  const storefront = useStorefrontContent('sections');
  const testimonials = (storefront.data || []).filter(s => s.section_type === 'testimonial' && s.is_active !== false).map(s => ({
    text: s.content?.review || s.subtitle || s.title || '', name: s.content?.name || s.title || '', rating: s.content?.rating,
  }));

  // The backend may return the rank under different keys — normalise it so the
  // tile shows the real number whenever the user has one.
  // Holy Points banner — ONLY the large banner card carries the CTA gradient
  // (red → yellow). The four feature tiles inside are outline-only (no fill),
  // so the gradient stays on one surface instead of repeating per card.
  const rankRaw = myRank?.rank ?? myRank?.position ?? myRank?.my_rank ?? myRank?.current_rank ?? myRank?.user_rank;
  const rankNo = rankRaw && typeof rankRaw === 'object' ? (rankRaw.rank ?? rankRaw.position ?? null) : rankRaw;
  const myRankValue = typeof rankNo === 'number' && rankNo > 0 ? rankNo : null;

  useResumeEffect((background) => {
    if (!campusId) return;
    let live = true;
    if (!background) { setFeaturedItems([]); setLoading(true); }
    const load = async () => {
      try {
        const items = await liveApi.menu.getItems({ campus_id: campusId, available_only: 'true' });
        if (!live) return;
        // Filter for featured items client-side, fallback to any available
        // items so the carousel always has content.
        const all = items.items || [];
        let featured = all.filter((i) => i.is_featured && i.is_available !== false);
        if (!featured.length) featured = all.filter((i) => i.is_available !== false);
        setFeaturedItems(featured);

      } catch (e) { console.error(e); }
      if (live) setLoading(false);
    };
    load();
    // Safety net — the storefront must never be trapped behind the spinner if
    // a backend call is slow or unresponsive.
    const deadline = setTimeout(() => setLoading(false), 6000);
    return () => { live = false; clearTimeout(deadline); };
  }, [campusId, isAuthenticated]);

  const handleQuickAdd = async (item) => {
    const detail = await liveApi.menu.getItem(item.id);
    const addons = await liveApi.menu.getAddons(item.id);
    const hasRequired = (detail.variation_groups || []).some((vg) => vg.is_required) || (addons.addon_groups || []).some((ag) => ag.is_required);
    if (!hasRequired) {
      await addToCart({ menu_item_id: item.id, quantity: 1 });
      toast({ title: msg('FE_HOME_ADDED_TO_YOUR_CART', 'Added to your cart'), description: msg('FE_HOME_NAME_IS_READY_TO_CHECKOUT', '{name} is ready to checkout.', { name: item.name }), sound: 'cart_add' });
    } else {
      navigate(`/menu/${item.id}`);
    }
  };

  const handleCta = () => navigate('/menu');

  // Real backend newsletter subscribe — POST /api/storefront/newsletter.
  const handleNewsletter = async (e) => {
    e.preventDefault();
    if (!email) return;
    setSubscribing(true);
    try {
      await liveApi.storefront.subscribeNewsletter({ email, source: 'website' });
      setSubscribed(true);
      toast({ title: msg('FE_HOME_YOU_RE_IN', "You're in ❤️‍🔥"), description: msg('FE_HOME_WATCH_YOUR_INBOX', 'Watch your inbox.') });
    } catch (e) {
      toast({ title: msg('FE_HOME_NEWSLETTER_SUBSCRIPTION_FAILED', 'Newsletter subscription failed.'), variant: 'destructive' });
    }
    setSubscribing(false);
  };

  return (
    <>
      <SEO />
      {tourStep !== null && (
        <ModalPortal>
          <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-5" role="presentation">
            <section role="dialog" aria-modal="true" aria-labelledby="welcome-tour-title" className="w-full max-w-sm rounded-3xl bg-card p-6 shadow-xl animate-slide-up">
              <div className="text-xs font-bold uppercase tracking-wider text-primary">Welcome tour · {tourStep + 1} of 4</div>
              <h2 id="welcome-tour-title" className="mt-2 font-heading text-xl font-extrabold">{['Choose your campus', 'Explore the menu', 'Discover what is happening', 'Track orders and earn rewards'][tourStep]}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{['Your campus keeps menus, availability and offers relevant to you.', 'Browse the live menu, choose your meal and add it to your cart.', 'Find campus events and marketplace listings in Discover.', 'Follow orders, build your Holy Points balance and use rewards when they are available.'][tourStep]}</p>
              <div className="mt-6 flex items-center justify-between gap-3">
                <button type="button" onClick={finishTour} className="text-sm font-semibold text-muted-foreground">Skip tour</button>
                <button type="button" autoFocus onClick={() => tourStep === 3 ? finishTour() : setTourStep(tourStep + 1)} className="rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground">{tourStep === 3 ? 'Get started' : 'Next'}</button>
              </div>
            </section>
          </div>
        </ModalPortal>
      )}

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="space-y-7">

      <HeroCarousel onCta={handleCta} />
      <AndroidDownloadCard />


      <OrderSuggestionCard />

      {/* 2. Kitchen Radar — live box shared with the menu page */}
      <KitchenStatusBox onStatus={setKitchenStatus} onClosedDetails={() => setShowKitchenDetails(true)} />

      {isAuthenticated && (
      <>
      <div className="grid grid-cols-3 gap-2">
        <Link to="/dashboard" className="flex flex-col items-start gap-1 rounded-xl bg-card border border-border px-2.5 py-2.5 hover:border-primary/40 active:scale-95 transition">
          <Flame className="w-3.5 h-3.5 text-primary" />
          <div className="font-heading font-extrabold text-base text-foreground leading-none tabular-nums"><CountUp value={hpBalance?.active || 0} /></div>
          <div className="text-[10px] text-muted-foreground font-medium leading-tight truncate w-full">Holy Points</div>
        </Link>
        <Link to="/leaderboard" className="flex flex-col items-start gap-1 rounded-xl bg-card border border-border px-2.5 py-2.5 hover:border-primary/40 active:scale-95 transition">
          <TrendingUp className="w-3.5 h-3.5 text-accent" />
          <div className="font-heading font-extrabold text-base text-foreground leading-none tabular-nums">{myRankValue != null ? <>#{<CountUp value={myRankValue} />}</> : '—'}</div>
          <div className="text-[10px] text-muted-foreground font-medium leading-tight truncate w-full">{myRank?.period_type === 'all_time' ? 'Overall Rank' : 'Monthly Rank'}</div>
        </Link>
        <ActiveOrderCard />
      </div>
      <Dashboard embedded />
      </>
      )}

      {/* Campus-scoped food is loaded only after a selection. */}
      {!campusId && !isAuthenticated && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
          <div><h2 className="font-heading font-bold text-sm">Find food on your campus</h2><p className="text-xs text-muted-foreground">Choose your campus to see its menu.</p></div>
          <Link to="/menu" className="shrink-0 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">See menu</Link>
        </div>
      )}
      {/* 3. Featured menu */}
      {featuredItems.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <div>
              <span className="hg-eyebrow">Menu</span>
              <h2 className="font-heading font-extrabold text-lg text-foreground flex items-center gap-1.5">Made for sharing</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Fan favourites from the fire.</p>
            </div>
            <Link to="/menu" className="text-xs font-bold text-primary flex items-center gap-0.5">
              Full menu <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <AutoScrollCarousel speed={30}>
            {[...featuredItems, ...featuredItems].map((item, i) => (
              <div key={`${item.id}-${i}`} className="w-44 flex-shrink-0 snap-start flex">
                <MenuItemCard item={item} onAdd={handleQuickAdd} />
              </div>
            ))}
          </AutoScrollCarousel>
        </div>
      )}

      <HeroCarousel placement="home" />
      <GiftCampaignTeaser campusId={campusId} authenticated={isAuthenticated} />
      <StorefrontSlider sectionType="promo" variant="poster" headline={msg('FE_STOREFRONT_PROMOTIONS', 'From the grill')} />


      {/* 4. Squad Orders — right after the menu */}
      <SquadOrderEducation />

      {/* 5. How it's made — process-stage slider (backend-driven) */}
      <StorefrontSlider sectionType="how_its_made" variant="landscape" eyebrow="How it's made" headline="Made the long way." subline="The care behind every plate." />

      {/* 6b. Home-placement promo carousel + posters — placed here so the two
          big image blocks don't stack right after the featured menu. */}

      {/* 6. Holy Points banner — gradient on the large card only; the inner
          feature tiles are outline-only, per the reference design */}
      <div className="rounded-3xl relative overflow-hidden shadow-card bg-gradient-cta">
        <div className="relative p-6 sm:p-8">
          <FlameMark className="absolute -right-6 -top-6 w-28 h-28 opacity-10" />
          <div className="relative">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">Holy Points</span>
            <h2 className="font-heading font-extrabold text-xl mt-1 mb-2 flex items-center gap-1.5 text-white">Eat. Earn. Come Back ❤️‍🔥.</h2>
            <p className="text-sm text-white/80 max-w-md mb-5">
              Earned by eating. Spent everywhere.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {HOLY_POINTS_FEATURES.map((f) => {
                const streakDays = streak?.streak_count ?? streak?.current_streak ?? streak?.days ?? streak?.count ?? 0;
                const content = (
                  <>
                    <div className="flex items-center justify-between mb-1.5">
                      <f.icon className={`w-5 h-5 text-white ${f.popup === 'streak' ? 'animate-flame-flicker' : ''}`} />
                      {f.popup === 'streak' && isAuthenticated && (
                      <span className="text-lg font-heading font-extrabold text-white"><CountUp value={streakDays} /></span>
                    )}
                  </div>
                  <div className="font-bold text-sm mb-0.5 text-white">{f.title}</div>
                  <div className="text-xs text-white/75 leading-relaxed">{f.body}</div>
                </>
                );
                if (f.popup === 'streak') {
                  return (
                    <button key={f.title} onClick={() => setShowStreakPopup(true)} className="text-left rounded-xl bg-transparent border border-white/40 p-4 hover:bg-white/5 active:scale-95 transition-all">
                      {content}
                    </button>
                  );
                }
                return (
                  <Link key={f.title} to={f.to} className="rounded-xl bg-transparent border border-white/40 p-4 hover:bg-white/5 active:scale-95 transition-all">
                    {content}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 7. What's inside — guest-only introduction. */}
      {!isAuthenticated && (
        <StorefrontSlider sectionType="whats_inside" variant="compact" eyebrow="What's inside" headline="A lot to show up for." subline="The perks behind the login." />
      )}

      {/* 8. The First Believers — early supporters slider */}
      <EarlySupportersSlider />

      {/* 9. Catering — single backend-driven card (image + text + CTA) */}
      <CateringCard />

      {/* 10. Reviews */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="hg-eyebrow">Reviews</span>
            <h2 className="font-heading font-extrabold text-lg text-foreground flex items-center gap-1.5">Straight from students.</h2>
            <p className="text-xs text-muted-foreground mt-0.5">From the people we cook for.</p>
          </div>
        </div>
        <TestimonialSlider testimonials={testimonials} />
      </div>

      {/* 11. Fire Feast Squad — newsletter. Kept on the dark brand bed (it is
          the end-of-page sign-off and should stand apart from the cards above). */}
      {/* Newsletter — compact 2-row layout: icon + text on one line, input + button on the next */}
      <div className="rounded-3xl bg-gradient-dark p-5 text-white shadow-card">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4 text-accent" />
          </div>
          <div className="leading-tight">
            <span className="text-[10px] font-bold uppercase tracking-wider text-accent block">Fire Feast Squad</span>
            <span className="text-sm font-semibold">Get the drops first.</span>
            <span className="text-xs text-white/60 block mt-0.5">The squad hears everything early.</span>
          </div>
        </div>
        {subscribed ? (
          <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-success/20 border border-success/40 text-success text-xs font-bold w-full justify-center">
            <Check className="w-3.5 h-3.5" /> You're in ❤️‍🔥.
          </div>
        ) : (
          <form onSubmit={handleNewsletter} className="flex gap-2">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email"
              className="flex-1 px-4 py-2.5 rounded-full text-foreground text-sm bg-card border-0 focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
            <button type="submit" disabled={subscribing} className="px-5 py-2.5 rounded-full bg-gradient-cta text-white font-bold text-sm whitespace-nowrap disabled:opacity-60 active:scale-95 transition">
              {subscribing ? <Loader2 className="w-4 h-4 animate-spin" /> : "I'm In"}
            </button>
          </form>
        )}
      </div>

      {/* Waving mascot — last thing before the footer */}
      <div className="flex justify-center py-8">
        <MascotStandee mascot="waving" className="w-36 h-36" alt="Holy Grills mascot waving" />
      </div>
      </motion.div>

      {showStreakPopup && (
        <ModalPortal>
        <div className="fixed inset-0 z-50 hg-scrim flex items-end sm:items-center justify-center p-4" onClick={() => setShowStreakPopup(false)}>
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="bg-card rounded-3xl p-6 w-full max-w-sm text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end mb-1">
              <button onClick={() => setShowStreakPopup(false)} className="text-muted-foreground text-xs font-bold">✕</button>
            </div>
            <motion.div
              animate={{ scale: [1, 1.1, 1], rotate: [0, -3, 3, 0] }}
              transition={{ duration: 1.5, repeat: Infinity }}
              className="w-16 h-16 rounded-full bg-gradient-cta flex items-center justify-center mx-auto mb-3"
            >
              <FlameMark className="w-9 h-9" />
            </motion.div>
            <h3 className="font-heading font-extrabold text-base text-foreground flex items-center justify-center gap-1.5">Your Streak 🔥</h3>
            <motion.div
              key={streak?.streak_count ?? streak?.current_streak ?? 0}
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 200 }}
              className="font-heading font-extrabold text-4xl text-primary my-2"
            >
              <CountUp value={streak?.streak_count ?? streak?.current_streak ?? streak?.days ?? streak?.count ?? 0} />
            </motion.div>
            <p className="text-xs text-muted-foreground">Keep showing up. Your HP multiplier grows with every order.</p>
            <button onClick={() => { setShowStreakPopup(false); navigate('/menu'); }} className="mt-4 w-full py-3 rounded-full bg-gradient-cta text-white font-bold text-sm active:scale-95 transition">Keep it burning →</button>
          </motion.div>
        </div>
        </ModalPortal>
      )}

      <KitchenClosedPopup status={kitchenStatus} scheduledWindows={kitchenStatus?.scheduled_windows || []} requested={showKitchenDetails} onClose={() => setShowKitchenDetails(false)} />
    </>
  );
}
