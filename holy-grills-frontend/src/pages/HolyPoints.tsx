import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays, ChevronDown, Gift, Loader2, Star, TrendingUp, Utensils, Users,
} from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, CTAStrip, Notice, PageHead, QandA, Section } from '@/components/public/PublicUI';
import { liveApi } from '@/lib/liveApi';
import {
  TIER_DEFAULTS, formatPoints, mergeLiveTiers, tierRangeLabel, type PublicTier,
} from '@/content/hpTiers';

const META = metaForPath('/holy-points');
const TRAIL = trailFor(META.path);

const EARN = [
  { icon: Utensils, title: 'Order food', body: 'Ordering earns HP once the order is delivered. It shows as pending first, then active.' },
  { icon: TrendingUp, title: 'Keep a streak', body: 'Weekly check-ins and orders in consecutive weeks build a streak; completed weeks pay pending HP.' },
  { icon: CalendarDays, title: 'Attend events', body: 'Check in at events that carry HP and it lands in your account.' },
  { icon: Star, title: 'Reviews and referrals', body: 'Leaving a review or bringing a friend can both earn.' },
  { icon: Gift, title: 'Birthdays', body: 'A birthday gift lands in your account each year, and it grows with your tier.' },
];

// Steps are shown as a connected three-stage path, not a stack of cards.
const LIFECYCLE = [
  { step: '1', title: 'Earn', body: 'An order, a check-in, a completed streak week.' },
  { step: '2', title: 'Pending', body: 'Recorded but not spendable until the activity completes.' },
  { step: '3', title: 'Active', body: 'Live balance. Spend it on food, sides or tickets.' },
];

const FAQ: [string, string][] = [
  ['Do guest orders earn HP?', 'No. HP lives in an account, so a guest checkout earns nothing — create an account and future orders count.'],
  ['When does HP become spendable?', 'When the activity completes. For an order that means after delivery, so a cancelled order cannot leave you with points.'],
  ['Where do I see my balance?', 'In your dashboard while you are signed in. That is the only place with the live numbers.'],
  ['Can HP expire?', 'Programme rules apply, and they are shown in your account rather than copied here.'],
  ['Can I use HP on event tickets?', 'Yes, on paid events that enable it — you choose it at registration and it comes off the ticket price.'],
  ['How do I move up a tier?', 'By earning HP inside the 120-day window. Each tier has a threshold, and a grace period protects status rather than dropping it the same day.'],
];

const TIER_STYLE: Record<string, { ring: string; tint: string; dot: string }> = {
  ember: { ring: 'border-amber-500/30', tint: 'from-amber-500/10', dot: 'bg-amber-500' },
  flame: { ring: 'border-orange-500/35', tint: 'from-orange-500/12', dot: 'bg-orange-500' },
  blaze: { ring: 'border-primary/40', tint: 'from-primary/15', dot: 'bg-primary' },
  holy: { ring: 'border-accent/50', tint: 'from-accent/20', dot: 'bg-accent' },
};

/**
 * Holy Points — the public explanation, including the four-tier ladder.
 *
 * Thresholds and multipliers are read from the programme (`GET /hp/tiers`) and
 * fall back to the values configured in the backend so the page is complete and
 * crawlable before the API answers. Perks are the `DEFAULT_TIER_PERKS` values —
 * no invented rates, no naira promises.
 */
export default function HolyPoints() {
  const [tiers, setTiers] = useState<PublicTier[]>(TIER_DEFAULTS);
  const [tiersLive, setTiersLive] = useState(false);

  useEffect(() => {
    let live = true;
    liveApi.hp
      .getTiers()
      .then((rows: any) => {
        if (!live) return;
        const merged = mergeLiveTiers(Array.isArray(rows) ? rows : []);
        setTiers(merged);
        setTiersLive(Array.isArray(rows) && rows.length > 0);
      })
      .catch(() => { /* the configured defaults are already on screen */ });
    return () => { live = false; };
  }, []);

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Holy Points"
          title="Participation has its rewards."
          lead="Holy Points (HP) are how Holy Grills rewards people who keep showing up — orders, events, streaks, reviews and referrals."
          trail={TRAIL}
          actions={
            <>
              <Link to="/register" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Start earning</Link>
              <Link to="/login" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">See your balance</Link>
            </>
          }
        />

        <div className="relative overflow-hidden rounded-3xl bg-gradient-cta p-5 text-white shadow-card">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">The idea</span>
          <p className="mt-1 max-w-2xl font-heading text-lg font-extrabold leading-snug">
            Most loyalty cards stop at the till. This one counts what you do around campus too.
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">
            Spend HP on food and on event tickets. Your balance and the current rules are always in your account.
          </p>
        </div>

        {/* Earn → Pending → Active as one connected path. */}
        <section aria-labelledby="lifecycle-heading">
          <span className="hg-eyebrow">How a point travels</span>
          <h2 id="lifecycle-heading" className="font-heading text-lg font-extrabold text-foreground">Earn it, then it clears.</h2>
          <div className="relative mt-3 grid gap-2.5 sm:grid-cols-3">
            <span className="pointer-events-none absolute left-6 top-8 hidden h-px w-[calc(100%-3rem)] bg-gradient-to-r from-primary/40 via-accent/50 to-primary/10 sm:block" aria-hidden="true" />
            {LIFECYCLE.map((stage) => (
              <div key={stage.step} className="relative rounded-2xl border border-border bg-card p-4">
                <span className="mb-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-[11px] font-extrabold text-primary">{stage.step}</span>
                <p className="text-sm font-bold text-foreground">{stage.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{stage.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Your account shows pending and active HP side by side, so nothing appears or disappears without explanation.</p>
        </section>

        {/* The ladder — one connected track, every tier explained. */}
        <section id="tiers" aria-labelledby="tiers-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="hg-eyebrow">Membership</span>
              <h2 id="tiers-heading" className="font-heading text-lg font-extrabold text-foreground">Four tiers, one ladder</h2>
              <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted-foreground">
                Your tier follows the HP you earn inside a rolling 120-day window — not your balance, so spending your points never demotes you. Everyone starts at Ember.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {tiersLive ? <><span className="h-1.5 w-1.5 rounded-full bg-success" />Live programme</> : <><Loader2 className="h-3 w-3 animate-spin" />Configured default</>}
            </span>
          </div>

          <ol className="-mx-5 mt-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-5 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            <span className="pointer-events-none absolute left-5 top-9 hidden h-[calc(100%-4.5rem)] w-px bg-gradient-to-b from-amber-500/40 via-primary/40 to-accent/60 sm:block lg:left-6 lg:top-6 lg:h-px lg:w-[calc(100%-3rem)] lg:bg-gradient-to-r" aria-hidden="true" />
            {tiers.map((tier, index) => {
              const style = TIER_STYLE[tier.slug] || TIER_STYLE.ember;
              return (
                <li key={tier.slug} className={`relative flex w-[82%] shrink-0 snap-start flex-col rounded-2xl border sm:w-auto ${style.ring} bg-gradient-to-b ${style.tint} to-card p-4`}>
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

          <div className="mt-2.5">
            <Notice>
              {`Earning rates and monthly perks above are the programme defaults: food HP is multiplied at checkout, birthday HP lands in your birth month, and monthly perks are issued once per month — they are not cumulative across tiers. Your dashboard shows your own tier, progress and next threshold.`}
            </Notice>
          </div>
        </section>

        <Section eyebrow="Earning" title="What adds to your balance">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {EARN.map((item) => (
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

        <Section id="using-hp" eyebrow="Spending" title="What HP is for">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Card className="p-4">
              <Utensils className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Food, sides and rewards</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Rewards and eligible add-ons, redeemed inside the platform.</p>
            </Card>
            <Card className="p-4">
              <CalendarDays className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Event tickets</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Use HP to knock the price down on paid events that enable it.</p>
              <Link to="/explore/events" className="mt-2 inline-flex text-xs font-bold text-primary">How tickets work →</Link>
            </Card>
          </div>
          <div className="mt-2.5">
            <Notice>
              Active HP is spendable. Pending HP becomes active when the activity completes. Your account shows both.
            </Notice>
          </div>
        </Section>

        <Section eyebrow="Beyond the balance" title="Streaks, rewards and standing">
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {[
              { title: 'Weekly streaks', body: 'A Monday–Sunday week with your check-ins kept intact can pay pending HP, and the weekly reward steps up at 25, 40, 60 and 80 HP before holding at the top level. A missed day can be repaired by qualifying activity on the day itself — it is not a retroactive purchase.' },
              { title: 'Food-order streaks', body: 'At least one delivered food order per calendar week keeps the food streak alive. Miss a required week and it resets.' },
              { title: 'Rewards you can claim', body: 'Redeemable food rewards, birthday HP and graduation bonuses all sit behind your account, so the platform can track what was issued and what is still available.' },
              { title: 'The monthly reset', body: 'Monthly perks are issued once per month per eligible account. Flame receives HP; Blaze and Holy receive side credits; Holy also carries the monthly free-delivery benefit.' },
            ].map((row) => (
              <details key={row.title} className="group px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-foreground">
                  {row.title}
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{row.body}</p>
              </details>
            ))}
          </div>
        </Section>

        <Section
          eyebrow="Also worth knowing"
          title="Where participation shows up"
          action={<Link to="/faq" className="text-xs font-bold text-primary">All FAQs</Link>}
        >
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Link to="/leaderboard" className="rounded-2xl border border-border bg-card p-4">
              <TrendingUp className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Leaderboard</p>
              <p className="mt-0.5 text-xs text-muted-foreground">See who is showing up most.</p>
            </Link>
            <Link to="/rewards" className="rounded-2xl border border-border bg-card p-4">
              <Gift className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Rewards</p>
              <p className="mt-0.5 text-xs text-muted-foreground">What your balance can unlock.</p>
            </Link>
            <Link to="/events" className="rounded-2xl border border-border bg-card p-4">
              <Users className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Events</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Check in, earn, repeat.</p>
            </Link>
          </div>
        </Section>

        <Section eyebrow="Questions" title="Holy Points, answered">
          <QandA items={FAQ} />
        </Section>

        <CTAStrip
          title="Start earning."
          body="Create an account once, then order and show up — the balance follows you."
          primary={{ to: '/register', label: 'Start earning' }}
          secondary={{ to: '/login', label: 'Sign in' }}
        />
      </div>
    </>
  );
}
