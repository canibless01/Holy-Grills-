import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, ChevronDown, Gift, Send, Star, TrendingUp, Utensils, Users,
} from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PageHead } from '@/components/public/PublicUI';
import { liveApi } from '@/lib/liveApi';
import {
  TIER_DEFAULTS, mergeLiveTiers, tierRangeLabel, type PublicTier,
} from '@/content/hpTiers';

const META = metaForPath('/holy-points');
const TRAIL = trailFor(META.path);

const EARN = [
  { icon: Utensils, title: 'Order food', body: 'HP lands once the order is delivered. Pending first, then active.' },
  { icon: TrendingUp, title: 'Keep a streak', body: 'Weekly check-ins and orders in consecutive weeks build a streak.' },
  { icon: CalendarDays, title: 'Attend events', body: 'Check in at events that carry HP and it lands in your account.' },
  { icon: Star, title: 'Reviews and referrals', body: 'A review or a friend who joins can both earn.' },
  { icon: Gift, title: 'Birthdays', body: 'A birthday gift every year, and it grows with your tier.' },
];

const SPEND = [
  { icon: Utensils, title: 'Food, sides and rewards', body: 'Redeem inside the platform on rewards and eligible add-ons.' },
  { icon: CalendarDays, title: 'Event tickets', body: 'Use HP at registration on paid events that enable it.', to: '/explore/events' },
  { icon: Users, title: 'The leaderboard', body: 'See who is showing up most, with a Hall of Fame for the top.', to: '/leaderboard' },
];

const LIFECYCLE = [
  { title: 'Earn', body: 'An order, a check-in, a completed streak week.' },
  { title: 'Pending', body: 'Recorded, not yet spendable while the activity completes.' },
  { title: 'Active', body: 'Live balance. Spend it, or send it to another student.' },
];

const TIER_STYLE: Record<string, { ring: string; tint: string; dot: string }> = {
  ember: { ring: 'border-amber-500/30', tint: 'from-amber-500/10', dot: 'bg-amber-500' },
  flame: { ring: 'border-orange-500/35', tint: 'from-orange-500/12', dot: 'bg-orange-500' },
  blaze: { ring: 'border-primary/40', tint: 'from-primary/15', dot: 'bg-primary' },
  holy: { ring: 'border-accent/50', tint: 'from-accent/20', dot: 'bg-accent' },
};

/**
 * Holy Points, explained on one screen.
 *
 * The four tiers are the centre of the page. Everything else is a compact list,
 * not a wall of cards: how a point moves, what earns it, what it buys, how it can
 * be sent to another student, and where the streaks and monthly benefits sit.
 *
 * Thresholds and multipliers come from the programme (GET /hp/tiers) with the
 * backend defaults as the pre-render fallback. Transfer rules come from
 * hp.py: active HP only, minimum 10 HP, three delivered orders before you can
 * send, and same campus only. No rates or naira values are invented.
 */
export default function HolyPoints() {
  const [tiers, setTiers] = useState<PublicTier[]>(TIER_DEFAULTS);

  useEffect(() => {
    let live = true;
    liveApi.hp
      .getTiers()
      .then((rows: any) => {
        if (!live) return;
        setTiers(mergeLiveTiers(Array.isArray(rows) ? rows : []));
      })
      .catch(() => { /* the configured defaults are already on screen */ });
    return () => { live = false; };
  }, []);

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-8 sm:space-y-7">
        <PageHead
          eyebrow="Holy Points"
          title="Participation has its rewards."
          lead="Holy Points (HP) reward the things you already do around campus: ordering, showing up, keeping a streak, bringing a friend."
          trail={TRAIL}
          actions={
            <Link to="/register" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Start earning</Link>
          }
        />

        {/* How a point travels, as one compact rail. */}
        <section aria-labelledby="lifecycle-heading">
          <h2 id="lifecycle-heading" className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
            How a point travels
          </h2>
          <ol className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2">
            {LIFECYCLE.map((stage, index) => (
              <li key={stage.title} className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-extrabold text-primary">{index + 1}</span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-foreground">{stage.title}</p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{stage.body}</p>
                </div>
                {index < LIFECYCLE.length - 1 && (
                  <ArrowRight className="ml-auto hidden h-3.5 w-3.5 shrink-0 text-border sm:block" aria-hidden="true" />
                )}
              </li>
            ))}
          </ol>
        </section>

        {/* The ladder. */}
        <section id="tiers" aria-labelledby="tiers-heading">
          <span className="hg-eyebrow">Membership</span>
          <h2 id="tiers-heading" className="font-heading text-lg font-extrabold text-foreground">Four tiers, one ladder</h2>
          <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted-foreground">
            Your tier follows the HP you earn inside a rolling 120 day window, not your balance, so spending points never
            demotes you. Everyone starts at Ember.
          </p>

          <ol className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {tiers.map((tier, index) => {
              const style = TIER_STYLE[tier.slug] || TIER_STYLE.ember;
              return (
                <li key={tier.slug} className={`flex flex-col rounded-2xl border ${style.ring} bg-gradient-to-b ${style.tint} to-card p-4`}>
                  <div className="flex items-center gap-2">
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${style.dot} text-[10px] font-extrabold text-white`}>{index + 1}</span>
                    <h3 className="font-heading text-base font-extrabold text-foreground">{tier.name}</h3>
                    <span className="ml-auto rounded-full bg-foreground/5 px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-foreground">{tier.multiplier.toFixed(2)}×</span>
                  </div>
                  <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-primary">{tierRangeLabel(tier, tiers)}</p>
                  <p className="mt-1 text-xs leading-relaxed text-foreground/80">{tier.summary}</p>
                  <ul className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2.5">
                    {tier.benefits.map((benefit) => (
                      <li key={benefit} className="flex gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                        <span className={`mt-1.5 h-1 w-1 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" />
                        {benefit}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Higher tiers earn faster and add a birthday gift. Monthly benefits arrive once a month, and your dashboard
            shows your own tier and what comes next.
          </p>
        </section>

        {/* Earning and spending as compact rows, not cards. */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="earn-heading">
            <div className="flex items-baseline justify-between">
              <h2 id="earn-heading" className="font-heading text-base font-extrabold text-foreground">What adds to your balance</h2>
              <Link to="/menu" className="text-[11px] font-bold text-primary">Menu</Link>
            </div>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {EARN.map((item) => (
                <li key={item.title} className="flex gap-3 py-2.5">
                  <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-bold text-foreground">{item.title}</p>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="spend-heading">
            <div className="flex items-baseline justify-between">
              <h2 id="spend-heading" className="font-heading text-base font-extrabold text-foreground">What HP buys</h2>
              <Link to="/rewards" className="text-[11px] font-bold text-primary">Rewards</Link>
            </div>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {SPEND.map((item) => (
                <li key={item.title} className="flex gap-3 py-2.5">
                  <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-bold text-foreground">{item.title}</p>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* HP transfer, the one part most people do not know about. */}
        <section id="transfer" aria-labelledby="transfer-heading" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 id="transfer-heading" className="font-heading text-base font-extrabold text-foreground">You can send HP to another student</h2>
          </div>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            You can send Holy Points to another student. It lands straight away, both of you see it in your HP history,
            and you can add a short note.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">Minimum 10 HP, at least three delivered orders, and the same campus.</p>
        </section>

        {/* Streaks and monthly benefits, collapsed by default. */}
        <section aria-labelledby="beyond-heading">
          <h2 id="beyond-heading" className="font-heading text-base font-extrabold text-foreground">Streaks, rewards and the monthly reset</h2>
          <div className="mt-2 divide-y divide-border border-y border-border">
            {[
              { title: 'Weekly streaks', body: 'A Monday to Sunday week with your check-ins intact can pay pending HP, and the weekly reward steps up at 25, 40, 60 and 80 HP before holding at the top level. A missed day can be repaired by qualifying activity on the day itself.' },
              { title: 'Food order streaks', body: 'At least one delivered food order per calendar week keeps the food streak alive. Miss a required week and it resets.' },
              { title: 'Rewards you can claim', body: 'Redeemable food rewards, birthday HP and graduation bonuses sit behind your account, so the platform can track what was issued and what is still available.' },
              { title: 'Monthly benefits', body: 'Flame receives bonus HP each month. Blaze and Holy receive a side credit. Holy also carries the monthly free delivery benefit.' },
            ].map((row) => (
              <details key={row.title} className="group py-2.5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-bold text-foreground">
                  {row.title}
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{row.body}</p>
              </details>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4 text-xs">
          <Link to="/faq" className="font-bold text-primary">Holy Points questions, answered in the FAQ</Link>
          <span className="text-muted-foreground" aria-hidden="true">·</span>
          <Link to="/explore/events" className="font-bold text-primary">Events that carry HP</Link>
          <span className="text-muted-foreground" aria-hidden="true">·</span>
          <Link to="/leaderboard" className="font-bold text-primary">Leaderboard</Link>
        </div>

      </div>
    </>
  );
}
