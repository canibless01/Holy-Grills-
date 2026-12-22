import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Gift, TrendingUp, Calendar, Star, Lock, ChevronRight, HelpCircle, Send, Check, Sparkles } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { isFeatureEnabled } from '@/lib/featureConfig';
import { getTierProgress } from '@/lib/hgUtils';
import HpDisplay from '@/components/HpDisplay';
import HpHistoryLedger from '@/components/HpHistoryLedger';
import HpTransferModal from '@/components/HpTransferModal';
import HpEducationSkeleton from '@/components/skeletons/HpEducationSkeleton';
import TierIcon from '@/components/TierIcon';
import ScreenHeader from '@/components/app/ScreenHeader';

const EARN_WAYS = [
  { icon: Sparkles, title: 'Order food', body: 'Every plate earns HP.', to: '/menu' },
  { icon: TrendingUp, title: 'Login streaks', body: 'Come back. Your bonus grows.', to: '/streak' },
  { icon: Calendar, title: 'Show up at events', body: 'Check in. Earn HP.', to: '/events' },
  { icon: Star, title: 'Reviews and referrals', body: 'Review or refer. Both earn it.', to: '/referrals' },
];

/**
 * Holy Points, explained and lived on one screen.
 *
 * The balance is the hero, the send action is a brand panel rather than a white
 * card, and everything below is a single vertical story: what earns, how the
 * tiers work, what it buys, what moved. Section headers are uppercase rails so
 * the page reads as chapters instead of a pile of equal boxes.
 */
export default function HpEducation() {
  const { hpBalance } = useHolyGrill();
  const [showTransfer, setShowTransfer] = useState(false);
  const [backendTiers, setBackendTiers] = useState(null);
  const hpTransferEnabled = isFeatureEnabled('hp_transfer', true);
  useEffect(() => {
    liveApi.hp.getTiers().then(setBackendTiers).catch(() => setBackendTiers(null));
  }, []);

  if (!hpBalance) return <HpEducationSkeleton />;

  const tierInfo = getTierProgress(hpBalance.hp_earned_120day);
  const tierList = (Array.isArray(backendTiers) ? [...backendTiers] : [])
    .sort((a, b) => (a.sort_order ?? a.min_points ?? 0) - (b.sort_order ?? b.min_points ?? 0))
    .filter((t) => t.is_active !== false);

  const FAQ = [
    { q: 'What is the difference between Active and Pending HP?', a: 'Pending is on its way. It becomes Active once your order is delivered, and Active is what you can spend.' },
    { q: 'Do my Holy Points expire?', a: 'Keep showing up and they stay with you. Go quiet for a long stretch and they slowly fade.' },
    { q: 'How do tiers and multipliers work?', a: 'You climb from Ember to Flame to Blaze to Holy. Each tier makes your points work harder. Stay active to keep your tier.' },
    { q: 'Where do I spend my HP?', a: 'On event tickets, rewards, and challenges with exclusive prizes.' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <ScreenHeader eyebrow="How HP work" title="Show up. Get rewarded." subtitle="Everything HP does, on one page." />

      <HpDisplay hpBalance={hpBalance} />

      {/* Sending points is the liveliest thing on this page, so it gets a brand
          panel and a real button instead of another white row. */}
      {hpTransferEnabled && (
        <button
          type="button"
          onClick={() => setShowTransfer(true)}
          className="group relative w-full overflow-hidden rounded-3xl bg-gradient-cta p-4 text-left text-white shadow-glow transition-transform active:scale-[0.99]"
        >
          <div className="absolute -right-6 -top-8 h-28 w-28 rounded-full bg-white/15 blur-xl" aria-hidden="true" />
          <div className="relative flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <Send className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-heading text-base font-extrabold">Send HP to a friend</div>
              <p className="text-xs text-white/85">Split the pot. Same campus, one tap.</p>
            </div>
            <span className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-primary">
              Send
            </span>
          </div>
        </button>
      )}

      <section className="space-y-3">
        <SectionRail title="How you earn" />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {EARN_WAYS.map((way) => (
            <Link
              key={way.title}
              to={way.to}
              className="group flex items-start gap-3 rounded-2xl border border-border/70 bg-gradient-to-br from-primary/[0.07] to-transparent p-3.5 transition-all hover:border-primary/30 hover:shadow-card"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-white">
                <way.icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-foreground">{way.title}</div>
                <p className="mt-0.5 text-xs text-muted-foreground">{way.body}</p>
              </div>
              <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <SectionRail title="Tiers and multipliers" trailing={tierInfo.next ? `${tierInfo.remaining} HP to ${tierInfo.next.name}` : 'Top tier'} />
        <div className="space-y-2">
          {tierList.map((tier) => {
            const slug = tier.slug || tier.id;
            const isCurrent = tierInfo.current.id === tier.id || tierInfo.current.slug === slug;
            const isPassed = (hpBalance.hp_earned_120day || 0) >= (tier.min_points || 0);
            const multiplier = tier.earn_multiplier ?? tier.earn_multiplier_snapshot ?? 1;
            return (
              <div
                key={tier.id || slug}
                className={`flex items-center gap-3 rounded-2xl border p-3.5 transition-all ${
                  isCurrent ? 'border-primary/40 bg-primary/[0.07] shadow-card' : 'border-border/70 bg-card/60'
                }`}
              >
                <TierIcon slug={slug} tier={tier} className="h-7 w-7 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-foreground">
                    {tier.name}
                    {isCurrent && <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white align-middle">you</span>}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{(tier.min_points || 0).toLocaleString()} HP earned in 120 days</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-heading text-sm font-bold tabular-nums text-primary">{Number(multiplier).toFixed(2)}×</div>
                  <div className="text-[9px] uppercase tracking-wide text-muted-foreground">earn rate</div>
                </div>
                {isPassed
                  ? <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                  : <Lock className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />}
              </div>
            );
          })}
        </div>
      </section>

      <Link
        to="/rewards"
        className="flex items-center gap-3 rounded-2xl border border-border/70 bg-gradient-to-r from-accent/15 via-transparent to-transparent p-4 transition-all hover:border-accent/40 hover:shadow-card"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/20">
          <Gift className="h-5 w-5 text-accent-foreground" aria-hidden="true" />
        </div>
        <div className="flex-1">
          <div className="text-sm font-bold text-foreground">Spend your HP</div>
          <p className="text-xs text-muted-foreground">Tickets, rewards, challenges.</p>
        </div>
        <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      </Link>

      <HpHistoryLedger />

      <section className="space-y-3">
        <SectionRail title="Questions" icon={HelpCircle} />
        <div className="space-y-2">
          {FAQ.map((item) => (
            <details key={item.q} className="group cursor-pointer rounded-2xl border border-border/70 bg-card/70 p-4">
              <summary className="flex list-none items-center justify-between text-sm font-bold text-foreground">
                {item.q}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <HpTransferModal initialRecipient={null} open={showTransfer} onClose={() => setShowTransfer(false)} />
    </div>
  );
}

/** One uppercase rail per section, so the page reads as chapters. */
function SectionRail({ title, trailing, icon: Icon }: { title: string; trailing?: string; icon?: typeof HelpCircle }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-muted-foreground">
        {Icon ? <Icon className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> : <span className="h-1 w-1 rounded-full bg-primary" aria-hidden="true" />}
        {title}
      </h2>
      {trailing && <span className="shrink-0 text-[11px] font-bold text-primary">{trailing}</span>}
    </div>
  );
}
