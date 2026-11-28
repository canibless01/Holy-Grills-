import { Check, BellRing } from 'lucide-react';
import { msg } from '@/lib/messages';

/**
 * The week as a row of days — one square per day.
 *
 * The member taps a square to say "I did today". The brand manager reads the same
 * squares and only has to look for the empty ones. That is the whole feature: no
 * number to type, no second record to keep, and no explanation of what a blank
 * day means.
 *
 * Two modes, one component, so the two views can never drift:
 *   • onToggle set  → the member's own taps (buttons, pressed state).
 *   • onNudge set   → the reviewer's read: an empty day is the only thing you can
 *                     click, and clicking it chases that exact day.
 * Read-only when neither is given (used for a past week).
 */
/** Which of this person's targets are one-tap habits (set by the migration). */
export function habitsOf(data: { responsibilities: { id: string; daily_targets?: Record<string, string> }[] }, responsibilityId?: string) {
  return data.responsibilities.find((r) => r.id === responsibilityId)?.daily_targets || {};
}

export default function DayChecks({ days, checked, onToggle, onNudge, nudged = [], disabled = false, name = '' }: {
  days: string[];
  checked: string[];
  onToggle?: (day: string) => void;
  onNudge?: (day: string) => void;
  nudged?: string[];
  disabled?: boolean;
  name?: string;
}) {
  const today = watToday();
  if (!days.length) return null;
  const ticked = new Set(checked);

  return (
    <ul className="flex flex-wrap gap-1" role="list">
      {days.map((day) => {
        const done = ticked.has(day);
        const isToday = day === today;
        const label = dayLabel(day);
        const chase = !!onNudge && !done && !disabled;
        const common = `relative grid h-8 w-8 place-items-center rounded-lg border text-[10px] font-extrabold tabular-nums transition ${
          done ? 'border-success/30 bg-success/15 text-success'
            : isToday ? 'border-primary/40 bg-primary/[0.04] text-foreground'
            : 'border-dashed border-border text-muted-foreground'}`;

        const content = (
          <>
            <span className="sr-only">{label}</span>
            <span aria-hidden="true" className="text-[8px] font-bold uppercase leading-none opacity-70">{weekdayInitial(day)}</span>
            <span aria-hidden="true" className="leading-none">{Number(day.slice(8, 10))}</span>
          </>
        );

        if (onToggle && !disabled) {
          return (
            <li key={day}>
              <button type="button" onClick={() => onToggle(day)} aria-pressed={done}
                aria-label={`${label} — ${done ? msg('FE_TEAM_DAY_DONE', 'done') : msg('FE_TEAM_DAY_TAP', 'tap to mark this day done')}`}
                className={`${common} hover:border-primary/50 active:scale-95`}>
                {content}
                {done && <Check className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-success p-[1px] text-white" aria-hidden="true" />}
              </button>
            </li>
          );
        }

        if (chase) {
          const already = nudged.includes(day);
          return (
            <li key={day}>
              <button type="button" onClick={() => onNudge!(day)} disabled={already}
                title={already ? msg('FE_TEAM_DAY_NUDGED', 'Already nudged about this day') : msg('FE_TEAM_DAY_CHASE', 'Nudge {name} about this day', { name })}
                aria-label={already ? `${label} — ${msg('FE_TEAM_DAY_NUDGED', 'Already nudged about this day')}` : msg('FE_TEAM_DAY_CHASE', 'Nudge {name} about this day', { name: name || 'them' })}
                className={`${common} group hover:border-amber-400 hover:bg-amber-50 disabled:cursor-default disabled:hover:border-dashed disabled:hover:bg-transparent`}>
                {content}
                <BellRing className="absolute -right-1 -top-1 hidden h-2.5 w-2.5 text-amber-600 group-hover:block" aria-hidden="true" />
              </button>
            </li>
          );
        }

        return <li key={day} aria-label={`${label} — ${done ? msg('FE_TEAM_DAY_DONE', 'done') : msg('FE_TEAM_DAY_MISSED', 'nothing logged')}`}
          className={common}>{content}</li>;
      })}
    </ul>
  );
}

/** Every date in the open week up to today — the days a tap is allowed on. */
export function weekDays(data: { week: { period_start: string; period_end: string } | null }) {
  const week = data.week;
  if (!week) return [];
  const last = watToday() < week.period_end ? watToday() : week.period_end;
  const days: string[] = [];
  for (let d = week.period_start; d <= last; ) {
    days.push(d);
    const next = new Date(`${d}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    d = next.toISOString().slice(0, 10);
  }
  return days.length > 7 ? days.slice(-7) : days;
}

/** Today in Lagos, as YYYY-MM-DD — the same day the server scores against. */
export function watToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const fmt = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', ...options }).format(new Date(`${day}T12:00:00Z`));

export const dayLabel = (day: string) => fmt(day, { weekday: 'long', day: 'numeric', month: 'short' });
export const weekdayInitial = (day: string) => fmt(day, { weekday: 'narrow' });
