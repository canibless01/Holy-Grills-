import { useQuery } from '@tanstack/react-query';
import { BellRing, Check, Flame, Loader2, Clock3 } from 'lucide-react';
import { useState } from 'react';
import { msg } from '@/lib/messages';
import { teamApi } from './api';
import type { ScoreRow } from './types';
import TickRow, { LateNotes } from './TickRow';

/**
 * Scoreboard — the brand manager's screen.
 *
 * The question this answers is not "what did everyone type" (that is the team's
 * own job) but "who has finished, who has gone quiet, and can I nudge them".
 * One row per person, sorted by who has delivered most consistently, with the
 * only action that belongs here: a nudge.
 *
 * Two deliberate limits:
 *   • A nudge is offered only when it can actually help — the person has not
 *     submitted, the week is still open, and they have not already been nudged
 *     today. The button explains itself instead of failing on the server.
 *   • Nothing here edits anyone's numbers. Verifying is reading; correcting is
 *     the member's own job, which is why every row links into their update.
 */
export default function Scoreboard({ week, memberId, onOpen, onNudge, onNudgeDay, busy }: {
  week?: string;
  memberId: string | null;
  onOpen: (entryId: string) => void;
  onNudge: (memberId: string) => Promise<boolean>;
  /** Chase one empty day. Its own daily limit, separate from the week nudge. */
  onNudgeDay?: (memberId: string, day: string) => Promise<boolean>;
  busy: boolean;
}) {
  const query = useQuery({ queryKey: ['team-scoreboard', week], queryFn: () => teamApi.scoreboard(week), staleTime: 30000 });
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState<string | null>(null);
  // Days nudged in this session, per person. The server keeps the real limit;
  // this only stops the button being pressed twice while the page is open.
  const [daySent, setDaySent] = useState<Record<string, string[]>>({});

  if (query.isPending) {
    return <div className="space-y-2" role="status" aria-label={msg('FE_TEAM_LOADING', 'Getting your week ready…')}>
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-secondary" />)}
    </div>;
  }
  if (query.isError || !query.data) {
    return <p role="alert" className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
      {msg('FE_TEAM_SCOREBOARD_UNAVAILABLE', 'The scoreboard could not load. The Team tab still shows everyone’s progress.')}
      <button className="ml-2 font-extrabold text-primary" onClick={() => query.refetch()}>{msg('FE_TEAM_RETRY', 'Retry')}</button>
    </p>;
  }

  const rows = query.data.rows;
  // Declared before anything that reads it: the empty-day count below runs its
  // callback immediately, so a later `const` would throw at render.
  const days = query.data.days || [];
  const done = rows.filter((r) => r.submitted).length;
  const open = rows.length - done;
  const quiet = rows.filter((r) => !r.submitted && r.done_this_week === 0).length;
  // Days the reviewer could still chase: past or today, empty, on a tick target.
  const openDays = rows.reduce((n, r) => n + (r.ticks || []).reduce((m, tick) =>
    m + days.filter((d) => (tick.counts?.[d] || 0) < Math.max(1, tick.need || 1)).length, 0), 0);

  const send = async (row: ScoreRow) => {
    setSending(row.member_id);
    const ok = await onNudge(row.member_id);
    setSending(null);
    if (ok) setSent((s) => ({ ...s, [row.member_id]: true }));
  };
  const chase = async (row: ScoreRow, day: string, targetId: string) => {
    if (!onNudgeDay) return;
    setSending(`${row.member_id}:${day}`);
    const ok = await onNudgeDay(row.member_id, day);
    setSending(null);
    if (ok) {
      const key = row.member_id + ':' + targetId;
      setDaySent((s) => ({ ...s, [key]: [...(s[key] || []), day] }));
    }
  };

  return (
    <div className="space-y-2.5">
      <section className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-border bg-card px-3.5 py-2.5">
        <p className="text-[11px] font-extrabold">
          {done}<span className="text-muted-foreground">/{rows.length}</span>
          <span className="ml-1.5 font-bold text-muted-foreground">{msg('FE_TEAM_SCORE_DONE', 'in')}</span>
        </p>
        <p className="text-[11px] font-extrabold">
          {open}<span className="ml-1.5 font-bold text-muted-foreground">{msg('FE_TEAM_SCORE_OPEN', 'still open')}</span>
        </p>
        {openDays > 0 && (
          <p className="text-[11px] font-extrabold text-amber-700">
            {openDays}<span className="ml-1.5 font-bold">{msg('FE_TEAM_SCORE_DAYS', 'empty day(s) to chase')}</span>
          </p>
        )}
        {quiet > 0 && (
          <p className="text-[11px] font-extrabold text-amber-700">
            {quiet}<span className="ml-1.5 font-bold">{msg('FE_TEAM_SCORE_QUIET', 'nothing logged yet')}</span>
          </p>
        )}
        <p className="ml-auto text-[10px] text-muted-foreground">{msg('FE_TEAM_SCORE_HINT', 'Sorted by weeks delivered on time.')}</p>
      </section>

      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {rows.map((row) => {
          const mine = row.member_id === memberId;
          const ticks = row.ticks || [];
          const tickRow = ticks.length > 0;
          const behind = ticks.reduce((n, tick) => n + (tick.missed || []).length, 0);
          const nudged = row.nudged_today || sent[row.member_id];
          const canNudge = !row.submitted && !nudged;
          return (
            <li key={row.member_id} className={`px-3 py-2.5 ${mine ? 'bg-primary/[0.03]' : ''}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-secondary text-[10px] font-extrabold">
                  {row.name.split(' ').map((n) => n[0]).slice(0, 2).join('')}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5">
                    <span className="truncate text-[12px] font-extrabold">{row.name}</span>
                    {mine && <span className="shrink-0 rounded bg-primary/10 px-1 text-[8px] font-extrabold text-primary">{msg('FE_TEAM_YOU', 'YOU')}</span>}
                    {row.on_time_weeks > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[9px] font-extrabold text-primary" title={msg('FE_TEAM_STREAK_HINT', '{n} week(s) in a row delivered on time', { n: row.on_time_weeks })}>
                        <Flame className="h-2.5 w-2.5" aria-hidden="true" />{row.on_time_weeks}
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[10px] text-muted-foreground">{row.responsibility}</p>
                </div>

                {/* The status and the action are one cluster, hard against each
                    other. Spread across a full-width row they read as unrelated
                    and the gap between them looked like a missing element. */}
                <div className="ml-auto flex shrink-0 items-center gap-2">
                {tickRow ? (
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                    behind > 1 ? 'bg-amber-500/10 text-amber-700'
                    : behind ? 'bg-secondary text-foreground' : 'bg-success/10 text-success'}`}>
                    {behind ? msg('FE_TEAM_SCORE_BEHIND', '{n} behind', { n: behind }) : msg('FE_TEAM_MEMBER_CAUGHT_UP', 'caught up')}
                  </span>
                ) : (
                  <div className="flex w-20 shrink-0 items-center gap-1.5">
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
                      <span className={`block h-full rounded-full ${row.submitted ? 'bg-success' : 'bg-primary'}`}
                        style={{ width: `${row.total ? Math.round((row.done_this_week / row.total) * 100) : 0}%` }} />
                    </span>
                    <span className="shrink-0 text-[9px] font-bold tabular-nums text-muted-foreground">{row.done_this_week}/{row.total}</span>
                  </div>
                )}

                {tickRow ? null : row.submitted ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-extrabold text-success">
                    <Check className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_SCORE_IN', 'In')}
                  </span>
                ) : nudged ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                    <BellRing className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_SCORE_NUDGED', 'Nudged')}
                  </span>
                ) : row.done_this_week === 0 ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                    <Clock3 className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_SCORE_NOTHING', 'Nothing logged')}
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-extrabold text-primary">{msg('FE_TEAM_SCORE_PARTIAL', 'In progress')}</span>
                )}

                {/* Beside the name, not on a line of its own: as a sibling after
                    the tick grid this drifted to the far left under an empty
                    row, which read as a missing button. */}
                <div className="flex shrink-0 items-center gap-1">
                  <button onClick={() => onOpen(row.member_id)}
                    className="rounded-lg border border-border px-2 py-1 text-[10px] font-bold transition hover:bg-secondary">
                    {msg('FE_TEAM_SCORE_VIEW', 'View')}
                  </button>
                  {canNudge && (
                    <button onClick={() => void send(row)} disabled={busy || sending === row.member_id}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-[10px] font-extrabold text-white transition disabled:opacity-50">
                      {sending === row.member_id
                        ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        : <BellRing className="h-3 w-3" aria-hidden="true" />}
                      {msg('FE_TEAM_NUDGE', 'Nudge')}
                    </button>
                  )}
                </div>
                </div>
              </div>

              {tickRow && (
                <ul className="mt-1.5 divide-y divide-border rounded-xl border border-border/70 sm:ml-11">
                  {ticks.map((tick) => (
                    <TickRow key={tick.target_id} tick={tick} compact name={row.name}
                      chasing={daySent[row.member_id + ':' + tick.target_id] || []}
                      disabled={busy || row.submitted}
                      onChase={onNudgeDay && !row.submitted ? (day) => void chase(row, day, tick.target_id) : undefined} />
                  ))}
                </ul>
              )}

              {/* What the member said about a day they logged late. Reading it is
                  the reviewer's whole job: the day counts, but it did not arrive
                  on time, and the reason is right here rather than a click away. */}
              {tickRow && ticks.some((tick) => Object.keys(tick.late_notes || {}).length > 0 || Object.keys(tick.told_days || {}).length > 0) && (
                <div className="sm:ml-11">
                  {ticks.map((tick) => <LateNotes key={tick.target_id} title={tick.title} notes={tick.late_notes} told={tick.told_days} />)}
                </div>
              )}

            </li>
          );
        })}
      </ul>

      <p className="text-[9px] leading-snug text-muted-foreground">
        {msg('FE_TEAM_NUDGE_LIMIT', 'One nudge per person per day, sent in-app and by push. It never changes their numbers.')}
      </p>
    </div>
  );
}
