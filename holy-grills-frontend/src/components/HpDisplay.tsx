import { Flame } from 'lucide-react';
import { getTierProgress } from '@/lib/hgUtils';
import FlameMark from '@/components/FlameMark';
import TierIcon from '@/components/TierIcon';

export default function HpDisplay({ hpBalance, compact = false }) {
  if (!hpBalance) return null;
  const tierInfo = getTierProgress(hpBalance.hp_earned_120day);

  if (compact) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-primary/20 bg-accent/10 px-3 py-2">
        <span className="font-bold text-lg tabular-nums text-foreground">{hpBalance.active ?? 0}</span>
        <span className="text-[10px] font-bold uppercase tracking-wide text-primary">active</span>
        <span className="font-bold text-lg tabular-nums text-accent-foreground">{hpBalance.pending ?? 0}</span>
        <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">pending</span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-gradient-dark p-5 text-white overflow-hidden relative">
      {/* Flame decoration */}
      <FlameMark className="absolute -right-4 -top-4 w-20 h-20 opacity-10" />

      <div className="mb-4 flex items-start justify-between gap-3 relative">
        <div className="text-xs font-bold uppercase tracking-[0.14em] text-accent">Holy Points</div>
        <div className="text-right shrink-0">
          <TierIcon slug={tierInfo.current.slug} tier={tierInfo.current} className="w-8 h-8 text-3xl ml-auto" />
          <div className="text-sm font-bold mt-0.5">{tierInfo.current.name}</div>
          <div className="text-[10px] text-white/70">{tierInfo.current.earn_multiplier}x multiplier</div>
        </div>
      </div>

      {/* The two figures are the point of the page, so they are set as figures on
          the panel itself rather than tucked into a chip. */}
      <div className="mb-4 grid max-w-xs grid-cols-2 gap-3">
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-heading text-5xl font-extrabold leading-none tabular-nums text-white">{hpBalance.active ?? 0}</span>
            <span className="text-sm font-bold text-white/60">HP</span>
          </div>
          <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white/60">Active</div>
        </div>
        <div className="border-l border-white/15 pl-3">
          <div className="flex items-baseline gap-1.5">
            <span className={`font-heading text-5xl font-extrabold leading-none tabular-nums ${(hpBalance.pending ?? 0) > 0 ? 'text-accent' : 'text-white/40'}`}>{hpBalance.pending ?? 0}</span>
            <span className="text-sm font-bold text-white/60">HP</span>
          </div>
          <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white/60">Pending</div>
        </div>
      </div>

      {/* Tier Progress */}
      {tierInfo.next && (
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-white/70 flex items-center gap-1.5">Progress to {tierInfo.next.name} <TierIcon slug={tierInfo.next.slug} tier={tierInfo.next} className="w-3.5 h-3.5 text-xs" /></span>
            <span className="font-bold text-accent">{tierInfo.remaining} HP to go</span>
          </div>
          <div className="h-2 rounded-full bg-black/30 overflow-hidden">
            <div className="h-full bg-gradient-cta rounded-full transition-all duration-500" style={{ width: `${tierInfo.progress}%` }} />
          </div>
        </div>
      )}

      {/* Pending unlock hint. The number lives in the chip above, not here. */}
      {hpBalance.pending > 0 && (
        <div className="mt-3 rounded-xl bg-primary/20 border border-primary/30 p-3 text-xs">
          <div className="flex items-center gap-1.5 text-accent font-semibold mb-1">
            <Flame className="w-3 h-3" />
            Order food to unlock pending HP
          </div>
          <p className="text-white/70">Every ₦1,000 food spend unlocks 30 HP from your pending pool.</p>
        </div>
      )}
    </div>
  );
}