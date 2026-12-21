import { Flame } from 'lucide-react';

/**
 * HpBalanceChip — the one way a Holy Points balance is shown.
 *
 * Active and pending always travel together, in that order, in one pill:
 * "325 active + 365 pending". They used to be written four different ways across
 * the header, the rewards page and the HP page, which made the same balance look
 * like four different numbers. Nothing here is derived: a missing side is simply
 * left out rather than shown as a zero.
 */
export default function HpBalanceChip({
  active,
  pending,
  tone = 'default',
  className = '',
}: {
  active?: number | null;
  pending?: number | null;
  /** 'default' on light surfaces, 'dark' on the brown panels, 'plain' for inline text. */
  tone?: 'default' | 'dark' | 'plain';
  className?: string;
}) {
  const activeValue = Number(active || 0);
  const pendingValue = Number(pending || 0);

  const skin =
    tone === 'dark'
      ? 'bg-white/15 border-white/25 text-white'
      : tone === 'plain'
        ? 'bg-transparent border-transparent text-foreground'
        : 'bg-primary/10 border-primary/20 text-primary';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums ${skin} ${className}`}
    >
      <Flame className={`h-3 w-3 shrink-0 ${tone === 'dark' ? 'text-accent' : 'text-primary'}`} aria-hidden="true" />
      <span className="whitespace-nowrap">
        {activeValue} active
        {pendingValue > 0 && (
          <span className={tone === 'dark' ? 'text-white/70' : 'text-muted-foreground'}> + {pendingValue} pending</span>
        )}
      </span>
    </span>
  );
}
