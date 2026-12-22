import { motion } from 'framer-motion';
import { Check } from 'lucide-react';

// The 6 live production referral-milestone tiers (confirmed in Supabase via
// milestones rows, trigger_type='referral_count'). No student-facing endpoint
// exposes them, so they are kept as the documented live constants. The
// 75-referral tier awards less HP than the 50-referral tier by design.
export const MILESTONES = [
  { count: 5, hp: 150 },
  { count: 10, hp: 400 },
  { count: 20, hp: 750 },
  { count: 30, hp: 1200 },
  { count: 50, hp: 2500 },
  { count: 75, hp: 1500 },
];

/**
 * The milestone rewards as one progress path.
 *
 * Six stacked cards used to take most of a screen to say "you are three friends
 * away from the next bonus". The same information now sits on one rail: every
 * milestone as a node, the ones behind you ticked, the next one highlighted,
 * and a single line underneath saying how far it is.
 */
export default function ReferralMilestones({ referredCount = 0 }) {
  const nextIndex = MILESTONES.findIndex((m) => referredCount < m.count);
  const next = nextIndex >= 0 ? MILESTONES[nextIndex] : null;
  const lastReached = [...MILESTONES].reverse().find((m) => referredCount >= m.count);

  // The fill is measured between the dot you have just passed and the one you
  // are chasing, in the same six equal columns the dots live in. Progress inside
  // a gap is (referrals - previous milestone) / (next milestone - previous), so
  // 12 referrals reads as a fifth of the way from 10 to 20, not 60% of 20.
  const columns = MILESTONES.length;
  const nothingYet = nextIndex === 0;
  const reachedIndex = nextIndex === -1 ? columns - 1 : Math.max(0, nextIndex - 1);
  const base = nothingYet ? 0 : (MILESTONES[reachedIndex]?.count ?? 0);
  const target = next?.count ?? base;
  const withinGap = next && target > base ? Math.min(1, Math.max(0, (referredCount - base) / (target - base))) : 1;
  // Before the first milestone the fill runs from the left edge of the rail to
  // the first dot center. After it, from dot center to dot center.
  const passedCenter = nothingYet ? 0 : ((reachedIndex + 0.5) / columns) * 100;
  const nextCenter = ((Math.min(columns - 1, reachedIndex + 1) + 0.5) / columns) * 100;
  const percent = Math.min(100, passedCenter + withinGap * (nextCenter - passedCenter));

  return (
    <section className="rounded-2xl bg-card border border-border p-4 shadow-card">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-sm font-extrabold text-foreground">Milestone path</h2>
        <span className="text-[11px] font-bold text-muted-foreground tabular-nums">{referredCount} referred</span>
      </div>

      <div className="relative mt-4">
        {/* the rail, drawn behind the nodes */}
        <div className="absolute left-0 right-0 top-3 h-0.5 rounded-full bg-border" aria-hidden="true" />
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${percent}%` }}
          transition={{ type: 'spring', stiffness: 120, damping: 22 }}
          className="absolute left-0 top-3 h-0.5 rounded-full bg-gradient-cta"
          aria-hidden="true"
        />
        <ol className="relative grid grid-cols-6 gap-1">
          {MILESTONES.map((milestone, index) => {
            const reached = referredCount >= milestone.count;
            const isNext = index === nextIndex;
            return (
              <li key={milestone.count} className="flex flex-col items-center text-center">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[9px] font-extrabold ${
                    reached
                      ? 'border-success bg-success text-white'
                      : isNext
                        ? 'border-primary bg-card text-primary'
                        : 'bg-card border border-border text-muted-foreground'
                  }`}
                  aria-hidden="true"
                >
                  {reached ? <Check className="h-3 w-3" /> : milestone.count}
                </span>
                <span className={`mt-1.5 text-[10px] font-bold tabular-nums ${reached ? 'text-foreground' : isNext ? 'text-primary' : 'text-muted-foreground'}`}>
                  {milestone.count}
                </span>
                <span className="text-[9px] text-muted-foreground tabular-nums">{milestone.hp} HP</span>
              </li>
            );
          })}
        </ol>
        <span className="sr-only">
          Milestones at {MILESTONES.map((m) => `${m.count} referrals for ${m.hp} HP`).join(', ')}.
        </span>
      </div>

      <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
        {next
          ? `${next.count - referredCount} more friend${next.count - referredCount === 1 ? '' : 's'} to ${next.count}, and ${next.hp} HP lands.`
          : lastReached
            ? 'Every milestone cleared. Keep going, the referrals still count.'
            : 'Five friends is the first milestone.'}
      </p>
    </section>
  );
}
