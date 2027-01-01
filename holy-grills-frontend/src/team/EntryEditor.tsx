import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronDown, LockKeyhole, Plus, Save, Send, Trash2 } from 'lucide-react';
import ImageUploader from '@/components/admin/ImageUploader';
import { msg } from '@/lib/messages';
import TickRow, { weekDays, ticksOf, type LateDetail } from './TickRow';
import type { Entry, ContentItem, TeamData, Target, TickSpec } from './types';
import { prettyDate, shiftWeek, watDate } from './api';
const isoWeekday = (day: string) => { const n = new Date(`${day}T12:00:00Z`).getUTCDay(); return n === 0 ? 7 : n; };
import { ProgressRing } from './TeamBits';
import EvidenceField, { EvidenceThumb } from './EvidenceField';

export function Status({ status }: { status: string }) {
  const labels: Record<string, string> = {
    reported: msg('FE_TEAM_REPORTED', 'Reported'), draft: msg('FE_TEAM_DRAFT', 'Draft'),
    submitted: msg('FE_TEAM_AWAITING_REVIEW', 'Awaiting review'), changes_requested: msg('FE_TEAM_CHANGES_REQUESTED', 'Changes requested'),
    approved: msg('FE_TEAM_APPROVED', 'Approved'), not_reported: msg('FE_TEAM_NOT_REPORTED', 'Not reported'),
    on_track: msg('FE_TEAM_ON_TRACK', 'On track'), watch: msg('FE_TEAM_WATCH', 'Watch'), below_target: msg('FE_TEAM_BELOW_TARGET', 'Below target'),
    active: msg('FE_TEAM_ACTIVE', 'Active'), paused: msg('FE_TEAM_PAUSED', 'Paused'),
    open: msg('FE_TEAM_OPEN', 'Open'), in_progress: msg('FE_TEAM_IN_PROGRESS', 'In progress'), resolved: msg('FE_TEAM_RESOLVED', 'Resolved'),
  };
  const tone = ['approved', 'on_track', 'resolved'].includes(status)
    ? 'bg-success/10 text-success'
    : ['watch', 'changes_requested', 'below_target', 'in_progress'].includes(status)
      ? 'bg-amber-500/10 text-amber-700'
      : status === 'submitted' ? 'bg-primary/10 text-primary' : 'bg-secondary text-muted-foreground';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${tone}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {labels[status] || status.replaceAll('_', ' ')}
    </span>
  );
}

/** The three questions worth asking alongside the numbers. One line each. */
const NOTES: Array<[string, string, string]> = [
  ['completed', msg('FE_TEAM_NOTE_COMPLETED_SHORT', 'What you finished'), msg('FE_TEAM_NOTE_COMPLETED', 'What did you complete this week?')],
  ['blockers', msg('FE_TEAM_NOTE_BLOCKERS_SHORT', 'What is blocking you'), msg('FE_TEAM_NOTE_BLOCKERS', 'What is blocking you?')],
  ['next_week', msg('FE_TEAM_NOTE_NEXT_WEEK_SHORT', 'First thing next week'), msg('FE_TEAM_NOTE_NEXT_WEEK', 'What is your focus next week?')],
];

const unitLabel = (t: Target) => (t.unit === 'percent' ? '%' : t.unit === 'count' ? '' : ` ${t.unit}`);
const goalLine = (t: Target) => (t.tracking_only
  ? msg('FE_TEAM_TRACK_ONLY_LINE', 'Just report the number — there is no fixed goal.')
  : `${t.direction === 'higher' ? msg('FE_TEAM_AT_LEAST', 'At least') : msg('FE_TEAM_AT_MOST', 'At most')} ${t.target}${unitLabel(t)}`);

/**
 * One KPI = one row: the question, your number, your proof. Nothing else.
 *
 * The previous card-per-KPI layout put a bordered box, a status pill, a goal
 * sentence, a progress sentence and a meter around each single number, so five
 * KPIs needed most of a screen of scrolling to answer. A row is ~56px, which
 * puts the whole week — questions, numbers, proof, progress — on one screen and
 * lets people compare rows at a glance, which is the only thing that matters on
 * this page.
 */
function KpiRow({ index, target, result, score, disabled, onChange }: {
  target: Target;
  result: { actual: number | string; evidence: string };
  score?: { status: string; attainment: number | null };
  disabled: boolean;
  onChange: (patch: Partial<{ actual: number | string; evidence: string }>) => void;
  index: number;
}) {
  const hasNumber = result.actual !== '' && result.actual !== undefined && result.actual !== null;
  const done = hasNumber && (!target.evidence_required || !!result.evidence);
  const percent = !target.tracking_only && target.direction === 'higher' && Number(target.target) > 0
    ? Math.min(100, Math.max(0, (Number(result.actual || 0) / Number(target.target)) * 100))
    : null;

  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_84px] items-center gap-x-2.5 gap-y-2 px-3 py-2.5 transition-colors sm:grid-cols-[minmax(0,1fr)_84px_190px] ${done ? 'bg-success/[0.04]' : ''}`}>
      <div className="flex min-w-0 items-start gap-2">
        <span className={`mt-[3px] grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-extrabold tabular-nums ${done ? 'bg-success text-white' : 'bg-secondary text-muted-foreground'}`}>
          {done ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="text-[13px] font-bold leading-snug">{target.title}</h4>
            {score?.status && <Status status={score.status} />}
          </div>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{goalLine(target)}</p>
          {percent !== null && hasNumber && (
            <div className="mt-1 flex items-center gap-1.5" role="meter" aria-label={target.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
                <span className={`block h-full rounded-full transition-[width] ${percent >= 100 ? 'bg-success' : 'bg-primary'}`} style={{ width: `${percent}%` }} />
              </span>
              <span className="shrink-0 text-[9px] font-bold tabular-nums text-muted-foreground">{Math.round(percent)}%</span>
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        <label className="sr-only" htmlFor={`kpi-${target.id}`}>{target.title} — {msg('FE_TEAM_YOUR_NUMBER', 'Your result')}</label>
        <input
          id={`kpi-${target.id}`} type="number" min={0} max={target.unit === 'percent' ? 100 : 1000000} step="any" disabled={disabled}
          value={result.actual ?? ''} onChange={(e) => onChange({ actual: e.target.value })}
          placeholder={target.unit === 'percent' ? '%' : '—'} inputMode="decimal"
          className={`w-full rounded-lg border bg-background py-1.5 text-center font-heading text-[15px] font-extrabold tabular-nums outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60 ${done ? 'border-success/50' : 'border-border'}`}
        />
      </div>

      <div className="col-span-2 min-w-0 sm:col-span-1">
        <EvidenceField value={result.evidence || ''} onChange={(evidence) => onChange({ evidence })}
          required={!!target.evidence_required} disabled={disabled} label={target.title} />
      </div>
    </li>
  );
}

export default function EntryEditor({ entry, data, busy, onSave, onReview, onTargets, onBack, onCheckin }: {
  entry: Entry; data: TeamData; busy: boolean;
  onSave: (action: string, values: Record<string, unknown>) => Promise<boolean>;
  onReview: () => void; onTargets: () => void; onBack?: () => void;
  /** Tick or untick a day. `detail` explains a day recorded after the fact. */
  onCheckin?: (targetId: string, day: string, done: boolean, detail?: LateDetail) => Promise<boolean>;
}) {
  const own = entry.member_id === data.member_id;
  const storageKey = 'hg_team_draft:' + data.actor_id + ':' + entry.id;
  const [draft, setDraft] = useState<Entry>(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (own && v?.id === entry.id && typeof v.results === 'object' && Array.isArray(v.content) && v.narrative) return v;
    } catch { /* fall back to the server revision */ }
    return structuredClone(entry);
  });
  const [dirty, setDirty] = useState(false);
  const [more, setMore] = useState(false);
  const [day, setDay] = useState(() => {
    const today = watDate();
    return today < data.week!.period_start ? data.week!.period_start : today > data.week!.period_end ? data.week!.period_end : today;
  });
  const [saved, setSaved] = useState('');

  useEffect(() => {
    if (own && dirty) { try { sessionStorage.setItem(storageKey, JSON.stringify(draft)); } catch { /* draft stays in memory */ } }
  }, [draft, dirty, own, storageKey]);

  const update = (patch: Partial<Entry>) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true); setSaved(''); };
  const dueRaw = data.week && (data.week.reopened_until && new Date(data.week.reopened_until) > new Date(data.week.due_at) ? data.week.reopened_until : data.week.due_at);
  // Two different windows, and conflating them locked the week on Thursday.
  // `closed` is the REVIEW deadline: once it passes the update cannot be sent
  // for review until an administrator records a reopening. `editable` is
  // whether work can still be logged at all, and it does not stop at that
  // deadline — the work cycle runs to Sunday, so Friday and Saturday still get
  // their ticks and their numbers. What ends the day is the catch-up rule in
  // the database, not the Thursday call.
  const closed = !!dueRaw && Date.now() >= new Date(dueRaw).getTime();
  const conflict = draft.version !== entry.version;
  const editable = own && !conflict;

  const save = async (action: string) => {
    if (await onSave(action, { id: entry.id, version: draft.version, results: draft.results, daily_results: draft.daily_results || {}, narrative: draft.narrative, content: draft.content })) {
      sessionStorage.removeItem(storageKey); setDirty(false); setSaved(msg('FE_TEAM_SAVED', 'Your update is saved.'));
    }
  };

  const member = data.members.find((m) => m.id === entry.member_id);
  const responsibility = data.responsibilities.find((r) => r.id === member?.responsibility_id);
  const content = draft.content || [];
  // A tick target is answered by tapping days; it is not a number to type, so it
  // leaves the numeric list entirely. Everything else stays exactly as it was.
  const specs = ticksOf(data, member?.responsibility_id);
  const days = weekDays(data);
  const tickIds = new Set(Object.keys(specs));
  const tickTargets = draft.targets.filter((t) => tickIds.has(t.id) && t.cadence === 'daily');
  // Numbers for *other* daily targets (a posts-sent counter, for instance) stay in
  // the existing per-day drawer. Tick targets never appear there: a tick is a tap.
  const daily = draft.targets.filter((t) => t.cadence === 'daily' && !tickIds.has(t.id));
  const weekly = draft.targets.filter((t) => t.cadence !== 'daily' && !tickIds.has(t.id));
  const tickRows = tickTargets.map((t) => {
    const spec: TickSpec = specs[t.id] || { days: [1, 2, 3, 4, 5, 6] };
    const need = Math.max(1, spec.per_day || 1);
    const counts: Record<string, number> = {};
    const late: string[] = [];
    const evidence: string[] = [];
    days.forEach((day) => {
      const row = draft.daily_results?.[day]?.[t.id];
      counts[day] = Number((row as any)?.count ?? (row && row.actual !== '' ? 1 : 0)) || 0;
      if ((row as any)?.late) late.push(day);
      if (row?.evidence) evidence.push(day);
    });
    const passed = days.filter((day) => (spec.days || [1, 2, 3, 4, 5, 6]).includes(isoWeekday(day)));
    return {
      target_id: t.id, title: t.title, need,
      makeup_days: spec.makeup_days ?? 0, proof_days: spec.proof_days ?? 0,
      counts, missed: passed.filter((day) => counts[day] < need && day < watDate()),
      today: passed.includes(watDate()), today_count: counts[watDate()] || 0,
      evidence_days: evidence, late_days: late, expected: passed.length,
    };
  });
  const ticksDone = tickRows.reduce((n, r) => n + days.filter((d) => (r.counts[d] || 0) >= r.need).length, 0);
  const hasNumber = (t: Target) => { const r = draft.results[t.id]; return !!r && r.actual !== '' && r.actual !== undefined && r.actual !== null; };
  const filled = weekly.filter((t) => hasNumber(t) && (!t.evidence_required || !!draft.results[t.id].evidence)).length;
  const missingProof = weekly.filter((t) => hasNumber(t) && t.evidence_required && !draft.results[t.id].evidence).length;
  const unfilled = weekly.length - filled;
  const percentDone = weekly.length ? Math.round((filled / weekly.length) * 100) : 0;
  const setResult = (t: Target, patch: Partial<{ actual: number | string; evidence: string }>, isDaily: boolean) => {
    if (isDaily) {
      update({ daily_results: { ...(draft.daily_results || {}), [day]: { ...(draft.daily_results?.[day] || {}), [t.id]: { ...(draft.daily_results?.[day]?.[t.id] || { actual: '', evidence: '' }), ...patch } } } });
    } else {
      update({ results: { ...draft.results, [t.id]: { ...(draft.results[t.id] || { actual: '', evidence: '' }), ...patch } } });
    }
  };

  // Say what is actually true: the numbers can no longer be sent for review,
  // but the day can still be ticked. "Closed" for the whole screen was the lie
  // that made Friday look broken.
  const statusLine = closed
    ? msg('FE_TEAM_REVIEW_CLOSED_LOGGING_OPEN', 'Review deadline passed — the update can still be logged, and an administrator can reopen it for review.')
    : saved || (dirty
      ? msg('FE_TEAM_DRAFT_LOCAL', 'Draft kept on this device. Save it to share your progress.')
      : pendingLine(unfilled, missingProof, weekly.length));
  const canSubmit = editable && !busy && weekly.length > 0 && unfilled === 0;

  return (
    // Room under the last field so the sticky save bar never covers it: on a
    // phone the bar is always on screen, and it was hiding the last note input.
    <div className={own ? 'space-y-3 pb-24' : 'space-y-3'}>
      {entry.feedback && (
        <p className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-[11px] leading-snug">
          <span className="font-extrabold text-primary">{msg('FE_TEAM_REVIEW_FEEDBACK', 'From your reviewer')}: </span>
          <span className="whitespace-pre-wrap">{entry.feedback}</span>
        </p>
      )}

      {conflict && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px]">
          <p>{msg('FE_TEAM_DRAFT_CONFLICT', 'Your saved draft is based on an older version. Copy any work you need before loading the latest version.')}</p>
          <button className="mt-2 rounded-lg border border-amber-300 bg-card px-2.5 py-1.5 text-[10px] font-bold" onClick={() => { sessionStorage.removeItem(storageKey); setDraft(structuredClone(entry)); setDirty(false); }}>
            {msg('FE_TEAM_DISCARD_DRAFT', 'Discard draft and load latest')}
          </button>
        </div>
      )}

      {/* The whole update, on one screen. */}
      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3.5 py-2.5">
          {onBack && (
            <button type="button" onClick={onBack} aria-label={msg('FE_TEAM_BACK_OVERVIEW', 'Back to the team')}
              className="-ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-secondary hover:text-foreground">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {/* The ring is the first thing to go when space is short: the title
              and the status are what identify the screen on a phone. */}
          <ProgressRing value={percentDone} size={42} stroke={5} />
          <div className="min-w-0 flex-1 basis-[55%] sm:basis-0">
            <h2 className="truncate font-heading text-[15px] font-extrabold">
              {own ? msg('FE_TEAM_YOUR_KPIS', 'Your KPIs this week') : msg('FE_TEAM_THEIR_KPIS', '{name}’s week', { name: member?.name || msg('FE_TEAM_TEAM_LABEL', 'Team') })}
            </h2>
            <p className="truncate text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              {responsibility?.name || msg('FE_TEAM_TEAM_LABEL', 'Team')}
              <span className="mx-1.5 font-normal">·</span>
              {filled}/{weekly.length} {msg('FE_TEAM_FILLED', 'filled')}
              {dueRaw && <><span className="mx-1.5 font-normal">·</span>{msg('FE_TEAM_DUE_LABEL', 'Due {date}', { date: prettyDate(dueRaw) })}</>}
            </p>
          </div>
          {/* Status and the one action travel together, so they wrap as a unit
              instead of squeezing the name of the screen off the row. */}
          <div className="flex shrink-0 items-center gap-2">
            <Status status={entry.status} />
            {data.admin && (
              <button className="rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-bold transition hover:bg-secondary" onClick={onTargets}>
                {msg('FE_TEAM_EDIT_TARGETS_SHORT', 'Edit targets')}
              </button>
            )}
          </div>
        </header>

        {tickRows.length > 0 && (
          <div className="border-b border-border">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-3.5 pt-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                {msg('FE_TEAM_TICK_TITLE', 'Tick the days you did it')}
              </p>
              <p className="text-[10px] font-bold tabular-nums text-muted-foreground">
                {ticksDone > 0 ? msg('FE_TEAM_TICK_TICKED', '{n} day(s) ticked', { n: ticksDone }) : msg('FE_TEAM_TICK_NONE', 'Nothing ticked yet')}
              </p>
            </div>
            <ul className="divide-y divide-border">
              {tickRows.map((row) => (
                <TickRow key={row.target_id} tick={row} name={member?.name || ''}
                  disabled={!editable || busy}
                  onTick={onCheckin ? (day, next, detail) => {
                    // A day with a count is "add one"; clearing it is unticking.
                    // A late day carries its reason, the two answers, and any proof.
                    void onCheckin(row.target_id, day, next > 0, detail);
                  } : undefined} />
              ))}
            </ul>
          </div>
        )}

        <fieldset disabled={!editable || busy}>
          {weekly.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-[11px] text-muted-foreground">
              {msg('FE_TEAM_NO_TARGETS', 'No weekly targets have been assigned yet. Your lead can add them from Manage the team.')}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {weekly.map((t, i) => (
                <KpiRow key={t.id} index={i} target={t} disabled={!editable || busy}
                  result={draft.results[t.id] || { actual: '', evidence: '' }}
                  score={entry.scores?.[t.id]} onChange={(patch) => setResult(t, patch, false)} />
              ))}
            </ul>
          )}

          {/* Three questions, one line each — not a hidden drawer of eight. */}
          <div className="grid gap-2 border-t border-border bg-secondary/30 p-3 sm:grid-cols-3">
            {NOTES.map(([key, short, full]) => (
              <label key={key} className="min-w-0">
                <span className="text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">{short}</span>
                <input
                  maxLength={1800} value={draft.narrative[key] || ''} aria-label={full} placeholder={msg('FE_TEAM_OPTIONAL', 'Optional')}
                  onChange={(e) => update({ narrative: { ...draft.narrative, [key]: e.target.value } })}
                  className="mt-0.5 w-full rounded-lg border border-border bg-card px-2 py-1.5 text-[11px] outline-none focus:border-primary/50 disabled:opacity-60"
                />
              </label>
            ))}
          </div>

          {(daily.length > 0 || more) && (
            <div className="border-t border-border p-3">
              <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)}
                className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground hover:text-foreground">
                <ChevronDown className={`h-3 w-3 transition-transform ${more ? 'rotate-180' : ''}`} aria-hidden="true" />
                {daily.length > 0
                  ? msg('FE_TEAM_DAILY_SHOW', 'Daily log · {n} target(s)', { n: daily.length })
                  : msg('FE_TEAM_MORE_NOTES', 'More notes')}
              </button>
              {more && (
                <div className="mt-2.5 space-y-3">
                  {daily.length > 0 && (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-bold text-muted-foreground">{msg('FE_TEAM_DAILY_HELP', 'Log each day in this review period. All updates remain editable until the weekly deadline.')}</p>
                        <label className="flex items-center gap-1.5 text-[10px] font-bold">
                          <span className="sr-only">{msg('FE_TEAM_DAILY_DATE', 'Daily log date')}</span>
                          <input type="date" className="rounded-lg border border-border bg-card px-2 py-1 text-[11px]" min={data.week!.period_start}
                            max={watDate() < data.week!.period_end ? watDate() : data.week!.period_end} value={day} onChange={(e) => setDay(e.target.value)} />
                        </label>
                      </div>
                      <ul className="mt-1.5 divide-y divide-border rounded-xl border border-border">
                        {daily.map((t, i) => (
                          <KpiRow key={t.id} index={i} target={t} disabled={!editable || busy}
                            result={draft.daily_results?.[day]?.[t.id] || { actual: '', evidence: '' }}
                            score={entry.daily_scores?.[day]?.[t.id]} onChange={(patch) => setResult(t, patch, true)} />
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[['waiting', msg('FE_TEAM_NOTE_WAITING', 'What are you waiting on, and from whom?')],
                      ['unfinished', msg('FE_TEAM_NOTE_UNFINISHED', 'What didn’t get finished, and why?')],
                      ['current', msg('FE_TEAM_NOTE_CURRENT', 'What are you working on now?')],
                      ['improvement', msg('FE_TEAM_NOTE_IMPROVEMENT', 'What could we do better?')],
                      ['support', msg('FE_TEAM_NOTE_SUPPORT', 'What support do you need?')]].map(([key, label]) => (
                      <label key={key} className="min-w-0">
                        <span className="text-[10px] font-bold text-muted-foreground">{label}</span>
                        <input maxLength={1800} value={draft.narrative[key] || ''}
                          onChange={(e) => update({ narrative: { ...draft.narrative, [key]: e.target.value } })}
                          className="mt-0.5 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] outline-none focus:border-primary/50 disabled:opacity-60" />
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </fieldset>
      </section>

      {/* Next week's content: a strip of tiles, not a second form. */}
      <section className="rounded-2xl border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="min-w-0 truncate text-[12px] font-extrabold">
            {msg('FE_TEAM_NEXT_WEEK_CONTENT', 'Next week’s content')}
            <span className="ml-1.5 font-normal text-muted-foreground">{content.length}</span>
          </h3>
          {editable && (
            <button className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-extrabold transition hover:bg-secondary disabled:opacity-50"
              disabled={busy || content.length >= 50}
              onClick={() => update({ content: [...content, { id: crypto.randomUUID(), title: '', channel: 'WhatsApp', publish_date: shiftWeek(data.week!.week_start, 7), caption: '', asset_url: '', status: 'planned' }] })}>
              <Plus className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_ADD_CONTENT', 'Add content')}
            </button>
          )}
        </div>

        {content.length === 0 ? (
          <p className="mt-1.5 text-[10px] text-muted-foreground">
            {msg('FE_TEAM_CONTENT_EMPTY_INLINE', 'Plan what goes out next week — creative, caption, date. It shows on the Content readiness tab.')}
          </p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {content.map((c, i) => {
              const patch = (p: Partial<ContentItem>) => update({ content: content.map((x, n) => (n === i ? { ...x, ...p } : x)) });
              return (
                <fieldset key={c.id} disabled={!editable || busy} className="min-w-0 rounded-xl border border-border p-2">
                  <div className="flex items-center gap-1">
                    <input className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 text-[12px] font-extrabold outline-none placeholder:font-normal placeholder:text-muted-foreground focus:bg-secondary/60 disabled:opacity-60"
                      maxLength={200} placeholder={msg('FE_TEAM_CONTENT_NAME', 'Post or design title')} value={c.title} onChange={(e) => patch({ title: e.target.value })} />
                    {editable && (
                      <button type="button" aria-label={msg('FE_TEAM_REMOVE_CONTENT', 'Remove content item')} className="rounded-md p-1 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => update({ content: content.filter((_, n) => n !== i) })}>
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 grid grid-cols-2 gap-1.5">
                    <label className="min-w-0">
                      <span className="sr-only">{msg('FE_TEAM_CHANNEL', 'Channel')}</span>
                      <input className="w-full rounded-md border border-border bg-background px-1.5 py-1 text-[10px] outline-none focus:border-primary/50 disabled:opacity-60"
                        maxLength={100} placeholder={msg('FE_TEAM_CHANNEL', 'Channel')} value={c.channel} onChange={(e) => patch({ channel: e.target.value })} />
                    </label>
                    <label className="min-w-0">
                      <span className="sr-only">{msg('FE_TEAM_PUBLISH_DATE', 'Intended date')}</span>
                      <input type="date" className="w-full rounded-md border border-border bg-background px-1.5 py-1 text-[10px] outline-none focus:border-primary/50 disabled:opacity-60"
                        value={c.publish_date} onChange={(e) => patch({ publish_date: e.target.value })} />
                    </label>
                  </div>
                  <label className="mt-1 block">
                    <span className="sr-only">{msg('FE_TEAM_CAPTION', 'Caption')}</span>
                    <textarea className="w-full rounded-md border border-border bg-background px-1.5 py-1 text-[10px] outline-none focus:border-primary/50 disabled:opacity-60"
                      rows={2} maxLength={6000} placeholder={msg('FE_TEAM_CAPTION', 'Caption')} value={c.caption} onChange={(e) => patch({ caption: e.target.value })} />
                  </label>
                  <div className="mt-1.5 flex items-start gap-1.5">
                    <div className="min-w-0 flex-1">
                      {editable
                        ? <ImageUploader value={c.asset_url} onChange={(value) => patch({ asset_url: value })} folder="team-workspace" compact label={msg('FE_TEAM_CREATIVE', 'Public-ready creative')} />
                        : c.asset_url && <a href={c.asset_url} target="_blank" rel="noopener noreferrer" className="block"><img src={c.asset_url} alt={c.title} loading="lazy" className="max-h-24 w-full rounded-md object-contain" /></a>}
                    </div>
                    <label className="shrink-0">
                      <span className="sr-only">{msg('FE_TEAM_READINESS', 'Readiness')}</span>
                      <select className="rounded-md border border-border bg-background px-1 py-1 text-[10px] font-bold" value={c.status} onChange={(e) => patch({ status: e.target.value })}>
                        {['planned', 'ready', 'scheduled', 'published'].map((s) => <option key={s} value={s}>{msg('FE_TEAM_READINESS_' + s.toUpperCase(), s)}</option>)}
                      </select>
                    </label>
                  </div>
                </fieldset>
              );
            })}
          </div>
        )}
        <p className="mt-2 text-[9px] leading-snug text-muted-foreground">
          {msg('FE_TEAM_ASSET_PRIVACY_SHORT', 'Uploads are public-ready. Use a private link for anything sensitive.')}
        </p>
      </section>

      {data.reviewer && !own && entry.status === 'submitted' && (
        <button className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[13px] font-extrabold text-white sm:w-auto sm:px-5" onClick={onReview}>
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />{msg('FE_TEAM_REVIEW_UPDATE', 'Review this update')}
        </button>
      )}

      {/* Save bar states the one thing left to do, rather than going quiet. */}
      {own && (
        <div className="sticky bottom-2 z-10 rounded-xl border border-border bg-card/95 p-2 shadow-lg backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <p className={`min-w-0 truncate text-[10px] font-bold ${missingProof > 0 && !closed ? 'text-amber-700' : 'text-muted-foreground'}`}>{statusLine}</p>
            <div className="flex shrink-0 gap-1.5">
              <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-[11px] font-extrabold transition hover:bg-secondary disabled:opacity-50"
                disabled={!editable || busy} onClick={() => void save('save')}>
                <Save className="h-3.5 w-3.5" aria-hidden="true" />{entry.status === 'draft' ? msg('FE_TEAM_SAVE_DRAFT', 'Save draft') : msg('FE_TEAM_SAVE_UPDATE', 'Save update')}
              </button>
              <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11px] font-extrabold text-white transition disabled:opacity-50"
                disabled={!canSubmit} title={!canSubmit && editable ? msg('FE_TEAM_FILL_FIRST', 'Fill every KPI and attach its proof first.') : undefined}
                onClick={() => void save('submit')}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />{entry.status === 'draft' ? msg('FE_TEAM_SUBMIT_REVIEW', 'Submit for review') : msg('FE_TEAM_RESUBMIT', 'Resubmit for review')}
              </button>
            </div>
          </div>
        </div>
      )}
      {closed && !own && <p className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-[11px]"><LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{msg('FE_TEAM_CLOSED_SHORT', 'Closed for submissions.')}</p>}
      {!own && weekly.some((t) => draft.results[t.id]?.evidence) && (
        <div className="flex flex-wrap gap-2">
          {weekly.filter((t) => draft.results[t.id]?.evidence).map((t) => (
            <EvidenceThumb key={t.id} value={draft.results[t.id].evidence} label={t.title} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The single most useful sentence about where this update stands. */
function pendingLine(unfilled: number, missingProof: number, total: number) {
  if (total === 0) return msg('FE_TEAM_NO_TARGETS_SHORT', 'No KPIs assigned yet.');
  if (unfilled === 0) return msg('FE_TEAM_READY_SUBMIT_TITLE', 'All in — ready to submit.');
  if (missingProof > 0) return msg('FE_TEAM_MISSING_PROOF', '{n} target(s) still need proof.', { n: missingProof });
  return msg('FE_TEAM_FILL_TARGETS', 'Add your result for {n} more target(s).', { n: unfilled });
}
