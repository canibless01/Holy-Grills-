import { Check, Clock3, ArrowRight, Flame } from 'lucide-react';

/**
 * ProgressRing — one glance instead of four rows of boxes.
 * Text and a label always accompany the ring, so the meaning never depends on
 * colour alone.
 */
export function ProgressRing({ value, size = 68, stroke = 7, label, caption }: { value: number; size?: number; stroke?: number; label?: string; caption?: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value || 0)));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;
  return (
    <div className="flex items-center gap-3">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-secondary" />
          <circle
            cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
            className={clamped >= 100 ? 'stroke-success transition-[stroke-dasharray] duration-500' : 'stroke-primary transition-[stroke-dasharray] duration-500'}
          />
        </svg>
        <span className={`absolute inset-0 flex items-center justify-center font-heading font-extrabold tabular-nums ${size <= 48 ? 'text-[10px]' : 'text-sm'}`}>{clamped}%</span>
      </div>
      {(label || caption) && (
        <div className="min-w-0">
          {label && <p className="font-heading text-sm font-extrabold leading-tight">{label}</p>}
          {caption && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{caption}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * NextStepCard — answers "what am I meant to do here?" in one sentence with one
 * button. The team page previously opened on a wall of inputs with no statement
 * of what was expected.
 */
export function NextStepCard({ tone = 'primary', kicker, title, body, action, onAction, secondary }: {
  tone?: 'primary' | 'success' | 'warning' | 'muted';
  kicker?: string;
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
  secondary?: React.ReactNode;
}) {
  const tones = {
    primary: 'bg-primary/5 border-primary/25',
    success: 'bg-success/5 border-success/25',
    warning: 'bg-amber-500/5 border-amber-500/30',
    muted: 'bg-secondary/60 border-border',
  } as const;
  const badge = {
    primary: 'bg-primary/15 text-primary',
    success: 'bg-success/15 text-success',
    warning: 'bg-amber-500/15 text-amber-700',
    muted: 'bg-secondary text-muted-foreground',
  } as const;
  const Icon = tone === 'success' ? Check : tone === 'warning' ? Clock3 : Flame;
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${tones[tone]}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${badge[tone]}`}>
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          {kicker && <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-muted-foreground">{kicker}</p>}
          <p className="mt-0.5 font-heading text-[15px] font-extrabold leading-snug sm:text-base">{title}</p>
          {body && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{body}</p>}
          {(action || secondary) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {action && onAction && (
                <button onClick={onAction} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-extrabold text-white transition active:scale-[.98] hover:opacity-90">
                  {action}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {secondary}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
