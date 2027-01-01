import { Check, BellRing, Camera, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { msg } from '@/lib/messages';
import type { TickTarget, TickTargets } from './types';

/**
 * One tick target = one row of days.
 *
 * A tick answers "did you do it?" without a keyboard. Counting is allowed when the
 * task has a number in it (four designs, five posts): tap until the day's count is
 * met, and the square fills. Missed days are not lost — they stay tappable for a
 * couple of days, and a late tick is marked as late rather than pretending it was
 * on time.
 *
 * Two modes, one component, so the member's screen and the reviewer's screen can
 * never drift:
 *   • onTick given  → the member's own taps (buttons).
 *   • onChase given → the reviewer's read: empty days are the only thing you can
 *                     press, and pressing one chases that exact day.
 */
export default function TickRow({ tick, onTick, onChase, chasing, disabled = false, name = '', compact = false }: {
  tick: TickTarget;
  onTick?: (day: string, next: number, detail?: LateDetail) => void;
  onChase?: (day: string) => void;
  chasing?: string[];
  disabled?: boolean;
  name?: string;
  compact?: boolean;
}) {
  // Which past day is being explained. A day logged late is still logged — it
  // just has to say why, so the review never reads as if it arrived on time.
  const [late, setLate] = useState<string | null>(null);
  const [isLate, setIsLate] = useState(false);
  const [why, setWhy] = useState('');
  // Asked only when a day is being recorded after the fact. Null means "not
  // answered yet", which is honest; a member can save with them unanswered.
  const [toldTeammate, setToldTeammate] = useState<boolean | null>(null);
  const [toldLead, setToldLead] = useState<boolean | null>(null);
  const [proof, setProof] = useState('');
  const today = watToday();
  const need = Math.max(1, tick.need || 1);
  const counts = tick.counts || {};
  const evidenceDays = new Set(tick.evidence_days || []);
  const days = Object.keys(counts).sort();
  if (!days.length) return null;

  // "done" means days settled, not taps taken: a two-a-day target finishes on
  // its sixth day, it does not have twelve of six. Cap per day, count days.
  const doneDays = days.filter((d) => (counts[d] || 0) >= need).length;
  const total = doneDays;
  const open = days.filter((d) => (counts[d] || 0) < need);
  const behind = open.filter((d) => d < today).length;
  const needsProof = tick.proof_days > 0 && total >= need && evidenceDays.size < tick.proof_days;

  return (
    <li className="px-3 py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h4 className="min-w-0 flex-1 truncate text-[12px] font-extrabold">{tick.title}</h4>
        <p className={`shrink-0 text-[10px] font-bold tabular-nums ${behind > 1 ? 'text-amber-700' : 'text-muted-foreground'}`}>
          {total}{tick.expected ? `/${tick.expected}` : ''} {msg('FE_TEAM_TICK_DONE', 'done')}
          {behind > 0 && <span className="text-amber-700"> · {msg('FE_TEAM_TICK_BEHIND', '{n} day(s) open', { n: behind })}</span>}
        </p>
      </div>

      <ul className="mt-1.5 flex flex-wrap gap-1" role="list">
        {days.map((day) => {
          const count = counts[day] || 0;
          const done = count >= need;
          const isToday = day === today;
          const late = done && (tick.late_days || []).includes(day);
          const canMakeup = !done && day < today && (tick.makeup_days || 0) >= daysAgo(day) && daysAgo(day) > 0;
          const base = `relative grid h-8 w-8 place-items-center rounded-lg border text-[10px] font-extrabold tabular-nums transition ${
            done ? (late ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-success/30 bg-success/15 text-success')
              : isToday ? 'border-primary/40 bg-primary/[0.04] text-foreground'
              : canMakeup ? 'border-dashed border-amber-300 text-amber-700'
              : 'border-dashed border-border text-muted-foreground'}`;
          const dot = (
            <>
              <span className="sr-only">{dayLabel(day)}</span>
              <span aria-hidden="true" className="text-[8px] font-bold uppercase leading-none opacity-70">{weekdayInitial(day)}</span>
              <span aria-hidden="true" className="leading-none">{Number(day.slice(8, 10))}</span>
              {need > 1 && count > 0 && !done && <span aria-hidden="true" className="absolute bottom-0.5 text-[7px] font-extrabold tabular-nums opacity-80">{count}/{need}</span>}
            </>
          );

          // The reviewer: only empty days are pressable, and each is chased once.
          if (onChase) {
            const already = (chasing || []).includes(day);
            if (done) return <li key={day} className={base} aria-label={`${dayLabel(day)} — ${msg('FE_TEAM_DAY_DONE', 'done')}`}>{dot}</li>;
            return (
              <li key={day}>
                <button type="button" onClick={() => onChase(day)} disabled={already}
                  title={already ? msg('FE_TEAM_DAY_NUDGED', 'Already nudged about this day') : msg('FE_TEAM_DAY_CHASE', 'Nudge {name} about this day', { name })}
                  aria-label={already ? `${dayLabel(day)} — ${msg('FE_TEAM_DAY_NUDGED', 'Already nudged about this day')}` : msg('FE_TEAM_DAY_CHASE', 'Nudge {name} about this day', { name: name || 'them' })}
                  className={`${base} group hover:border-amber-400 hover:bg-amber-50 disabled:cursor-default`}>
                  {dot}
                  <BellRing className="absolute -right-1 -top-1 hidden h-2.5 w-2.5 text-amber-600 group-hover:block" aria-hidden="true" />
                </button>
              </li>
            );
          }

          // No handler at all means a read-only row. A disabled row is different:
          // the squares must still exist (a closed week is still readable and
          // tappable-looking), they just refuse the tap. Collapsing both into a
          // dead <li> is what left "My week" with no buttons and no late-day path.
          if (!onTick) {
            return <li key={day} className={base} aria-label={`${dayLabel(day)} — ${done ? msg('FE_TEAM_DAY_DONE', 'done') : msg('FE_TEAM_DAY_MISSED', 'nothing logged')}`}>{dot}</li>;
          }

          return (
            <li key={day}>
              <button type="button" disabled={disabled || (!done && !isToday && !canMakeup)}
                onClick={() => {
                  // One rule, in one place: see tapIntent below.
                  const intent = tapIntent({ day, today, done, explained: isLate });
                  if (intent === 'clear') { setIsLate(false); return onTick(day, 0); }
                  if (intent === 'explain') return setLate(day);
                  return onTick(day, Math.min(need, count + 1));
                }}
                aria-label={done
                  ? `${dayLabel(day)} — ${msg('FE_TEAM_TICK_UNSET', 'tap to clear this day')}`
                  : `${dayLabel(day)} — ${need > 1 ? msg('FE_TEAM_TICK_ADD', 'tap to add one ({count} of {need})', { count, need }) : msg('FE_TEAM_DAY_TAP', 'tap to mark this day done')}`}
                className={`${base} hover:border-primary/50 active:scale-95 disabled:opacity-45`}>
                {dot}
                {done && <Check className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-success p-[1px] text-white" aria-hidden="true" />}
                {!done && canMakeup && <RotateCcw className="absolute -right-1 -top-1 h-2.5 w-2.5 text-amber-600" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>

      {late && onTick && (
        <form className="mt-2 rounded-lg border border-amber-300 bg-amber-50/60 p-2"
          onSubmit={(e) => { e.preventDefault(); onTick(late, Math.min(need, (counts[late] || 0) + 1)); setLate(null); setWhy(''); }}>
          <p className="text-[10px] font-extrabold text-amber-900">
            {msg('FE_TEAM_TICK_LATE_TITLE', 'Record {day}', { day: dayLabel(late) })}
          </p>
          <p className="text-[9px] font-bold text-amber-800">{msg('FE_TEAM_TICK_LATE_HELP', 'Add it as late — one line on why is enough.')}</p>
          <input autoFocus disabled={disabled} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300}
            placeholder={msg('FE_TEAM_TICK_LATE_PLACEHOLDER', 'Why did that day miss?')}
            aria-label={msg('FE_TEAM_TICK_LATE_PLACEHOLDER', 'Why did that day miss?')}
            className="mt-1.5 w-full rounded-lg border border-amber-300 bg-card px-2 py-1 text-[11px] outline-none focus:border-primary/50" />
          {/* Two questions, not a lecture: saying nothing to nobody is visible,
              which is the whole point of asking. */}
          <div className="mt-1.5 grid gap-1 sm:grid-cols-2">
            <YesNo label={msg('FE_TEAM_TICK_TOLD_TEAMMATE', 'Did you tell a teammate?')}
              value={toldTeammate} onChange={setToldTeammate} disabled={disabled} name={`mate-${tick.target_id}-${late}`} />
            <YesNo label={msg('FE_TEAM_TICK_TOLD_LEAD', 'Did you tell your team lead?')}
              value={toldLead} onChange={setToldLead} disabled={disabled} name={`lead-${tick.target_id}-${late}`} />
          </div>
          <input value={proof} onChange={(e) => setProof(e.target.value)} disabled={disabled} maxLength={2000}
            placeholder={msg('FE_TEAM_TICK_LATE_ADD_PROOF', 'Screenshot (optional)')}
            aria-label={msg('FE_TEAM_TICK_LATE_ADD_PROOF', 'Screenshot (optional)')}
            className="mt-1.5 w-full rounded-lg border border-border bg-card px-2 py-1 text-[10px] outline-none focus:border-primary/50" />
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <button type="submit" className="rounded-lg bg-primary px-2.5 py-1 text-[10px] font-extrabold text-white">
              {msg('FE_TEAM_TICK_LATE_SAVE', 'Save late')}
            </button>
            <button type="button" onClick={() => { setLate(null); setWhy(''); }}
              className="rounded-lg border border-border px-2 py-1 text-[10px] font-bold">
              {msg('FE_TEAM_TICK_LATE_CANCEL', 'Cancel')}
            </button>
          </div>
        </form>
      )}

      {!compact && (
        <p className="mt-1 text-[9px] font-bold text-muted-foreground">
          {tick.today && (counts[today] || 0) < need
            ? msg('FE_TEAM_TICK_TODAY_OPEN', 'Today is still open.')
            : msg('FE_TEAM_TICK_TODAY_DONE', 'Today is done.')}
          {behind > 0 && <> · {msg('FE_TEAM_TICK_CATCH_UP', 'you can still record the last {n} day(s)', { n: Math.min(behind, tick.makeup_days) })}</>}
          {needsProof && <> · <span className="text-amber-700">{msg('FE_TEAM_TICK_PROOF', '{n} screenshot(s) needed this week', { n: tick.proof_days })}</span></>}
        </p>
      )}
    </li>
  );
}

/** What a late day carries: why, whether anyone was told, and any proof. */
export type LateDetail = { note: string; toldTeammate: boolean | null; toldLead: boolean | null; evidence: string };

/**
 * What one tap on a day square means.
 *
 *   clear   — it is already ticked, so the tap takes the tick off.
 *   explain — a past day with nothing on it: ask why first, because the record
 *             has to say it was logged late rather than quietly backdating it.
 *   add     — today, or a day already explained once: just count it.
 *
 * Keeping this out of the click handler makes the rule readable on its own and
 * testable without a browser, which is the only way it gets checked at all.
 */
export function tapIntent({ day, today, done, explained }: {
  day: string; today: string; done: boolean; explained: boolean;
}): 'clear' | 'explain' | 'add' {
  if (done) return 'clear';
  if (day < today && !explained) return 'explain';
  return 'add';
}

/** One etiquette question: two taps, no typing, and "not answered" is allowed. */
function YesNo({ label, value, onChange, disabled, name }: {
  label: string; value: boolean | null; onChange: (v: boolean) => void; disabled?: boolean; name: string;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-[9px] font-bold text-amber-900">{label}</legend>
      <div className="mt-0.5 flex gap-1">
        {[true, false].map((v) => (
          <label key={String(v)}
            className={`cursor-pointer rounded-md border px-1.5 py-0.5 text-[9px] font-extrabold ${
              value === v ? 'border-primary bg-primary text-white' : 'border-amber-300 bg-card text-amber-900'}`}>
            <input type="radio" name={name} className="sr-only" disabled={disabled}
              checked={value === v} onChange={() => onChange(v)} />
            {v ? msg('FE_TEAM_TICK_ANSWER_YES', 'Yes') : msg('FE_TEAM_TICK_ANSWER_NO', 'No')}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The member's own words for the days they logged late.
 *
 * A late day is flagged by the square's colour; this is the part that makes it
 * reviewable rather than just marked. It is a plain sentence per day and never
 * grows into a form: the reason is short, and one line is the whole requirement.
 */
export function LateNotes({ title, notes, told }: {
  title?: string; notes?: Record<string, string>;
  /** ISO day → whether they told a teammate / their lead. */
  told?: Record<string, { teammate: boolean | null; lead: boolean | null }>;
}) {
  const days = Object.keys(notes || {}).sort();
  if (!days.length) return null;
  const answer = (v: boolean | null | undefined) => (v === true
    ? msg('FE_TEAM_TICK_ANSWER_YES', 'Yes') : v === false
      ? msg('FE_TEAM_TICK_ANSWER_NO', 'No') : msg('FE_TEAM_TICK_NOT_REPORTED', 'not answered'));
  return (
    <ul className="mt-1 space-y-0.5">
      {days.map((day) => {
        const a = told?.[day];
        return (
          <li key={day} className="text-[10px] leading-snug text-amber-800">
            <span className="font-extrabold">{title ? `${title} · ${dayLabel(day)}` : dayLabel(day)}:</span>{' '}
            {notes![day]}
            {a && (
              <span className="ml-1 text-amber-700">
                ({msg('FE_TEAM_TICK_TOLD_TEAMMATE_SHORT', 'teammate')} {answer(a.teammate)},
                {' '}{msg('FE_TEAM_TICK_TOLD_LEAD_SHORT', 'lead')} {answer(a.lead)})
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Today in Lagos, as YYYY-MM-DD — the same day the server counts against. */
export function watToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const fmt = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', ...options }).format(new Date(`${day}T12:00:00Z`));

export const dayLabel = (day: string) => fmt(day, { weekday: 'long', day: 'numeric', month: 'short' });
export const weekdayInitial = (day: string) => fmt(day, { weekday: 'narrow' });
const daysAgo = (day: string) => Math.round((Date.parse(`${watToday()}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 864e5);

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

/** Which of this person's targets are ticks (set by the migration). */
export function ticksOf(data: { responsibilities: { id: string; daily_targets?: TickTargets }[] }, responsibilityId?: string) {
  return data.responsibilities.find((r) => r.id === responsibilityId)?.daily_targets || {};
}

/** The days a target is expected on, as ISO weekday numbers. */
export function expectedDays(raw?: Record<string, unknown>): number[] {
  const days = (raw as { days?: number[] } | undefined)?.days;
  return Array.isArray(days) ? days : [1, 2, 3, 4, 5, 6];
}

export { Camera };
