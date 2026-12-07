import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, ChevronRight, ClipboardList, Layers3,
  MessageSquare, Plus, RefreshCw, Settings2, Users, Clock3, Trophy,
} from 'lucide-react';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { useCampus } from '@/lib/campusContext';
import { msg } from '@/lib/messages';
import { nudgeOutcome, NUDGE_COPY } from './nudge';
import TeamHeader from './TeamHeader';
import AlarmCard from './AlarmCard';
import PageHelp from './PageHelp';
import TeamDialog, { type TeamDialogState } from './TeamDialog';
import EntryEditor, { Status } from './EntryEditor';
import Scoreboard from './Scoreboard';
import type { LateDetail } from './TickRow';
import { weekDays } from './TickRow';
import { teamApi, monday, prettyDate, shiftWeek, clock } from './api';
import type { Entry } from './types';
import './team.css';

const shortDate = (raw: string) => new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short' }).format(new Date(raw));
/** Time left, phrased the way someone would say it out loud. */
const timeLeft = (due: string) => {
  const ms = new Date(due).getTime() - Date.now();
  if (ms <= 0) return msg('FE_TEAM_TIME_REVIEWED', 'reviewed');
  const hours = Math.floor(ms / 3600000);
  if (hours < 1) return msg('FE_TEAM_TIME_MIN', '{n} min left', { n: Math.max(1, Math.floor(ms / 60000)) });
  if (hours < 48) return msg('FE_TEAM_TIME_HOURS', '{n}h left', { n: hours });
  return msg('FE_TEAM_TIME_DAYS', '{n} days left', { n: Math.floor(hours / 24) });
};

export default function TeamWorkspace({ embedded = false }: { embedded?: boolean }) {
  const { user, isLoading } = useHolyGrill();
  const { adminCampusId } = useCampus();
  const scope = user?.role === 'super_admin' ? (adminCampusId || (!embedded ? (user?.campus_id || user?.profile?.campus_id) : null)) : (user?.campus_id || user?.profile?.campus_id);
  const [week, setWeek] = useState<string | undefined>();
  const [tab, setTab] = useState('dash');
  // Every tab keeps a ref so the strip can bring the chosen one into view on a
  // phone, where seven tabs are wider than the screen.
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => { tabRefs.current[tab]?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [tab]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<TeamDialogState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const writing = useRef(false);
  const pendingNudge = useRef<Record<string, string>>({});
  const intent = useRef<{ key: string; id: string } | null>(null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['team-workspace', user?.id, scope, week],
    queryFn: () => teamApi.snapshot(week),
    enabled: !!user && !isLoading && (user.role !== 'super_admin' || !!scope),
    staleTime: 30000, refetchOnWindowFocus: false, retry: 1,
  });
  const data = query.data;

  useEffect(() => { setSelected(null); setDialog(null); setError(''); }, [scope, week, user?.id]);

  const mutate = async (action: string, values: Record<string, unknown>) => {
    if (writing.current) return false;
    writing.current = true; setBusy(true); setError('');
    const key = JSON.stringify({ action, values, scope, actor: user?.id });
    if (intent.current?.key !== key) intent.current = { key, id: crypto.randomUUID() };
    try {
      await teamApi.save(action, values, intent.current.id);
      if (['save', 'submit'].includes(action) && data) sessionStorage.removeItem('hg_team_draft:' + data.actor_id + ':' + values.id);
      intent.current = null;
      await client.invalidateQueries({ queryKey: ['team-workspace', user?.id] });
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : msg('FE_TEAM_SAVE_FAILED', 'Your change could not be saved. Your draft is still here; please retry.'));
      return false;
    } finally { writing.current = false; setBusy(false); }
  };
  const open = (kind: string, item?: any) => { setError(''); setDialog({ kind, item }); };

  /**
   * Remind one person, at most once a day (the server holds the limit).
   *
   * The server answers `{status}` and refuses silently in three cases that must
   * not look like success: the week is closed, the member already submitted, or
   * they were already nudged today. Reading only "did I get a reply" turned all
   * three into "nudged" in the UI, so a reviewer walked away believing a
   * reminder had been sent when nothing was. `nudgeOutcome` decides which.
   */
  const nudge = async (memberId: string) => {
    const key = 'hg_team_nudge:' + memberId;
    setError('');
    try {
      const result: any = await teamApi.nudge(memberId, pendingNudge.current[key] || (pendingNudge.current[key] = crypto.randomUUID()));
      delete pendingNudge.current[key];
      await client.invalidateQueries({ queryKey: ['team-scoreboard'] });
      const outcome = nudgeOutcome(result);
      // Say why nothing was sent: silence here reads as "it worked".
      if (outcome !== 'sent') setError(msg(NUDGE_COPY[outcome].key, NUDGE_COPY[outcome].fallback));
      return outcome === 'sent';
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : msg('FE_TEAM_NUDGE_FAILED', 'The nudge could not be sent. Try again.'));
      return false;
    }
  };

  /** Chase one empty day. Separate key and separate daily limit from `nudge`. */
  const nudgeDay = async (memberId: string, day: string) => {
    const key = 'hg_team_nudge_day:' + memberId + ':' + day;
    setError('');
    try {
      const result: any = await teamApi.nudgeDay(memberId, day, pendingNudge.current[key] || (pendingNudge.current[key] = crypto.randomUUID()));
      delete pendingNudge.current[key];
      await client.invalidateQueries({ queryKey: ['team-scoreboard'] });
      const outcome = nudgeOutcome(result);
      if (outcome !== 'sent') setError(msg(NUDGE_COPY[outcome].key, NUDGE_COPY[outcome].fallback));
      return outcome === 'sent';
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : msg('FE_TEAM_NUDGE_FAILED', 'The nudge could not be sent. Try again.'));
      return false;
    }
  };

  /** One tap, one day, one tick target — the member's own record. */
  /** Change how far back a missed day may be recorded. Admin-only on the server. */
  const [catchUp, setCatchUp] = useState<number>(2);
  useEffect(() => {
    const stored = (data?.settings as { catch_up_days?: number } | null | undefined)?.catch_up_days;
    if (typeof stored === 'number') setCatchUp(stored);
  }, [data?.settings]);
  const saveCatchUp = async (days: number) => {
    const previous = catchUp;
    setCatchUp(days);
    setBusy(true); setError('');
    try {
      await teamApi.setCatchUp(days, Number((data?.settings as { version?: number })?.version || 0), crypto.randomUUID());
      await client.invalidateQueries({ queryKey: ['team-workspace', user?.id] });
    } catch (failure) {
      setCatchUp(previous);
      setError(failure instanceof Error ? failure.message : msg('FE_TEAM_SAVE_FAILED', 'Your change could not be saved. Your draft is still here; please retry.'));
    } finally { setBusy(false); }
  };

  const checkin = async (targetId: string, day: string, done: boolean, detail?: LateDetail) => {
    if (!ownEntry) return false;
    const key = 'hg_team_checkin:' + targetId + ':' + day + ':' + done + ':' + (detail?.note || '');
    setError(''); setBusy(true);
    try {
      await teamApi.checkin({ target_id: targetId, day, done, version: ownEntry.version,
        note: detail?.note || '',
        // Answers travel only when they were actually given.
        told_teammate: detail?.toldTeammate ?? null, told_lead: detail?.toldLead ?? null,
        evidence: detail?.evidence || '' },
        pendingNudge.current[key] || (pendingNudge.current[key] = crypto.randomUUID()));
      delete pendingNudge.current[key];
      await client.invalidateQueries({ queryKey: ['team-workspace', user?.id] });
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : msg('FE_TEAM_SAVE_FAILED', 'Your change could not be saved. Your draft is still here; please retry.'));
      return false;
    } finally { setBusy(false); }
  };

  if (user?.role === 'super_admin' && !scope) {
    return <section className="mx-auto max-w-sm rounded-2xl border border-border bg-card p-5">
      <h1 className="font-heading text-base font-extrabold">{msg('FE_TEAM_CHOOSE_CAMPUS', 'Choose a campus for the team workspace')}</h1>
      <p className="mt-1.5 text-xs text-muted-foreground">{msg('FE_TEAM_CAMPUS_HINT_SHORT', 'Team targets belong to one campus.')}</p>
      {!embedded && <Link className="mt-3 inline-flex rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white" to="/admin?section=teamworkspace">{msg('FE_TEAM_OPEN_ADMIN', 'Open campus selector')}</Link>}
    </section>;
  }
  if (isLoading || query.isPending) {
    return <div className="mx-auto max-w-6xl space-y-3 p-4" role="status" aria-label={msg('FE_TEAM_LOADING', 'Getting your week ready…')}>
      <div className="h-14 animate-pulse rounded-2xl bg-secondary" />
      <div className="h-24 animate-pulse rounded-2xl bg-secondary" />
      <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-secondary" />)}</div>
    </div>;
  }
  if (query.isError || !data) {
    return <section className="mx-auto mt-6 max-w-sm rounded-2xl border border-border bg-card p-5">
      <h1 className="font-heading text-base font-extrabold">{msg('FE_TEAM_UNAVAILABLE', 'Your team workspace could not open')}</h1>
      <p role="alert" className="mt-1.5 text-xs text-muted-foreground">{query.error instanceof Error ? query.error.message : msg('FE_TEAM_MEMBERSHIP_HELP', 'An administrator can assign your team responsibility. Your student account is still available.')}</p>
      <div className="mt-3 flex gap-2">
        <button className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-bold" onClick={() => query.refetch()}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />{msg('FE_TEAM_RETRY', 'Retry')}</button>
        <Link className="inline-flex rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white" to="/">{msg('FE_TEAM_STUDENT_PAGE', 'Student page')}</Link>
      </div>
    </section>;
  }

  const currentWeek = data.week?.week_start || week || monday();
  const ownEntry = data.entries.find((e) => e.member_id === data.member_id);
  const selectedEntry = data.entries.find((e) => e.id === selected);
  const entry = selectedEntry || (tab === 'mine' ? ownEntry : undefined);
  const roleFor = (id: string) => data.responsibilities.find((r) => r.id === id)?.name || '';
  const allContent = data.entries.flatMap((e) => (e.content || []).map((c) => ({ ...c, owner: data.members.find((m) => m.id === e.member_id)?.name, approved: e.status === 'approved' })));
  const ready = allContent.filter((c) => ['ready', 'scheduled', 'published'].includes(c.status)).length;
  const coverage = allContent.length ? Math.round((ready / allContent.length) * 100) : 0;
  const pending = data.entries.filter((e) => e.status === 'submitted');
  const dueRaw = data.week && (data.week.reopened_until && new Date(data.week.reopened_until) > new Date(data.week.due_at) ? data.week.reopened_until : data.week.due_at);
  const weekClosed = !!dueRaw && Date.now() >= new Date(dueRaw).getTime();
  const inCount = data.entries.filter((e) => ['submitted', 'approved'].includes(e.status)).length;
  const name = user?.profile?.nickname || user?.nickname || user?.full_name?.split(' ')[0] || msg('FE_TEAM_FRIEND', 'friend');

  const ownTargets = ownEntry?.targets.filter((t) => t.cadence !== 'daily') || [];
  const ownFilled = ownTargets.filter((t) => {
    const r = ownEntry?.results[t.id];
    return r && r.actual !== '' && r.actual !== undefined && !!(!t.evidence_required || r.evidence);
  }).length;
  const ownMissingProof = ownTargets.filter((t) => {
    const r = ownEntry?.results[t.id];
    return t.evidence_required && r && r.actual !== '' && !r.evidence;
  }).length;
  const blockers = (data.logs || []).filter((l) => l.kind === 'incident' && l.status !== 'resolved').length;
  const contentGoal = data.week?.coverage_target ?? data.settings.coverage_target;

  const menu = [
    { id: 'dash', label: msg('FE_TEAM_TAB_TODAY', 'Dashboard'), icon: ClipboardList },
    ...(data.member_id ? [{ id: 'mine', label: msg('FE_TEAM_MY_WEEK', 'My week'), icon: Trophy }] : []),
    { id: 'team', label: msg('FE_TEAM_TEAM_LABEL', 'Team'), icon: Users },
    { id: 'content', label: msg('FE_TEAM_CONTENT_BOARD', 'Content readiness'), icon: Layers3 },
    { id: 'log', label: msg('FE_TEAM_TEAM_LOG', 'Team log'), icon: MessageSquare },
    ...(data.reviewer ? [{ id: 'review', label: msg('FE_TEAM_REVIEW_QUEUE', 'Review queue'), icon: CheckCircle2 }] : []),

    ...(data.admin ? [{ id: 'manage', label: msg('FE_TEAM_MANAGE', 'Manage the team'), icon: Settings2 }] : []),
  ];
  const badgeFor = (id: string) => (id === 'review' && pending.length > 0 ? pending.length : 0);

  const main = (
    <div className={embedded ? 'space-y-3' : 'mx-auto max-w-6xl space-y-3 px-3 py-3 sm:px-4'}>
      {/* Week strip: deadline, time left, and the four numbers that matter. */}
      <section className="rounded-2xl bg-gradient-dark text-white">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${weekClosed ? 'bg-white/10 text-white/60' : 'bg-accent/20 text-accent'}`}>
              <Clock3 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-white/55">
                {weekClosed ? msg('FE_TEAM_REVIEW_DUE', 'Review call — logging stays open') : msg('FE_TEAM_THIS_WEEK_DEADLINE', 'This week’s finish line')}
              </p>
              <p className="truncate font-heading text-[13px] font-extrabold sm:text-sm">
                {dueRaw ? prettyDate(dueRaw) : msg('FE_TEAM_WEEK_NOT_OPEN', 'This week has not been opened yet')}
                {dueRaw && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 align-middle text-[9px] font-bold text-accent">{timeLeft(dueRaw)}</span>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            {[
              { value: `${inCount}/${data.entries.length}`, label: msg('FE_TEAM_UPDATES_IN', 'Updates in') },
              ...(data.reviewer ? [{ value: String(pending.length), label: msg('FE_TEAM_TO_REVIEW', 'To review') }] : []),
              { value: `${coverage}%`, label: msg('FE_TEAM_CONTENT_READY', 'Content ready') },
              ...(blockers > 0 ? [{ value: String(blockers), label: msg('FE_TEAM_OPEN_BLOCKERS_SHORT', 'Blockers') }] : []),
            ].map((stat) => (
              <div key={stat.label} className="text-center">
                <p className="font-heading text-[15px] font-extrabold leading-none tabular-nums">{stat.value}</p>
                <p className="mt-1 text-[9px] uppercase tracking-wide text-white/55">{stat.label}</p>
              </div>
            ))}
            <div className="flex items-center">
              <button aria-label={msg('FE_TEAM_PREVIOUS_WEEK', 'Previous week')} onClick={() => setWeek(shiftWeek(currentWeek, -7))} className="grid h-7 w-7 place-items-center rounded-md hover:bg-white/10"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /></button>
              <span className="px-0.5 text-[10px] font-bold tabular-nums text-white/70">{shortDate(currentWeek)}</span>
              <button aria-label={msg('FE_TEAM_NEXT_WEEK', 'Next week')} onClick={() => setWeek(shiftWeek(currentWeek, 7))} className="grid h-7 w-7 place-items-center rounded-md hover:bg-white/10"><ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
              <button aria-label={msg('FE_TEAM_REFRESH', 'Refresh team progress')} disabled={query.isFetching} onClick={() => query.refetch()} className="grid h-7 w-7 place-items-center rounded-md hover:bg-white/10 disabled:opacity-50"><RefreshCw className={`h-3 w-3 ${query.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" /></button>
            </div>
          </div>
        </div>
        {!data.week && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-3.5 py-2 text-[11px] text-white/70">
            {msg('FE_TEAM_OPEN_WEEK_HELP_SHORT', 'Open the week to copy everyone’s targets and set the deadline.')}
            {data.admin && <button className="rounded-md bg-accent px-2 py-1 text-[10px] font-extrabold text-[#35190c]" onClick={() => open('week', { week_start: currentWeek })}>{msg('FE_TEAM_OPEN_WEEK', 'Open this week')}</button>}
          </div>
        )}
      </section>

      {/* One row of tabs. No sidebar pushing the work off screen.
          Seven tabs do not fit a phone, so the row scrolls; the fade on the right
          is the only thing telling you that, and the active tab is scrolled into
          view so tapping does not leave it half off the edge. */}
      <nav aria-label={msg('FE_TEAM_NAV', 'Team navigation')}
        className="relative -mx-3 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
        <div className="flex w-max items-center gap-1 sm:w-full">
          {menu.map((m) => (
            <button key={m.id} ref={(el) => { tabRefs.current[m.id] = el; }}
              onClick={() => { setTab(m.id); setSelected(null); }} aria-current={tab === m.id ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition ${tab === m.id ? 'bg-primary text-white' : 'border border-border bg-card text-muted-foreground hover:text-foreground'}`}>
              <m.icon className="h-3.5 w-3.5" aria-hidden="true" />{m.label}
              {badgeFor(m.id) > 0 && <span className={`rounded-full px-1.5 text-[9px] ${tab === m.id ? 'bg-white/25' : 'bg-primary text-white'}`}>{badgeFor(m.id)}</span>}
            </button>
          ))}
          {(tab === 'team' || tab === 'review') && (
            <select aria-label={msg('FE_TEAM_FILTER_RESPONSIBILITY', 'Filter responsibilities')} value={filter} onChange={(e) => setFilter(e.target.value)}
              className="ml-auto hidden max-w-[160px] rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-bold md:block">
              <option value="">{msg('FE_TEAM_ALL_RESPONSIBILITIES', 'All team responsibilities')}</option>
              {data.responsibilities.map((r) => <option value={r.id} key={r.id}>{r.name}</option>)}
            </select>
          )}
        </div>
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent sm:hidden" />
      </nav>

      {/* Every page says what it is for and what to do first, folded away. */}
      <PageHelp tab={tab} />

      {error && !dialog && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">{error}</p>}

      {tab === 'dash' && (
        <Dashboard
          name={name} ownEntry={ownEntry} ownFilled={ownFilled} ownTotal={ownTargets.length} ownMissingProof={ownMissingProof}
          weekClosed={weekClosed} weekOpen={!!data.week} pending={pending.length} reviewer={data.reviewer} admin={data.admin}
          coverage={coverage} contentGoal={contentGoal}
          members={data.members} entries={data.entries} memberId={data.member_id} roleFor={roleFor}
          onMine={() => { setSelected(ownEntry?.id || null); setTab('mine'); }}
          onSelect={(id) => { setSelected(id); setTab('mine'); }}
          onReview={() => setTab('review')} onTeam={() => setTab('team')} onContent={() => setTab('content')}
          onOpenWeek={() => open('week', { week_start: currentWeek })}
        />
      )}

      {/* The member's own alarm, once a day at their own time. Its own request,
          so a slow alarm never holds up the screen. Only for people who are on
          the team: an alarm for a job you do not have is noise. */}
      {tab === 'dash' && data.member_id && <AlarmCard />}

      {tab === 'mine' && entry && (
        <EntryEditor key={entry.id + ':' + entry.version} entry={entry} data={data} busy={busy}
          onSave={mutate} onReview={() => open('review', entry)} onTargets={() => open('targets', entry)}
          onCheckin={entry.member_id === data.member_id ? checkin : undefined}
          onBack={() => { setSelected(null); setTab('dash'); }} />
      )}
      {tab === 'mine' && !entry && (
        <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
          {msg('FE_TEAM_NOT_ASSIGNED', 'You are not assigned a team responsibility yet. An administrator can assign one from Manage the team.')}
        </p>
      )}

      {tab === 'team' && (
        <div className="space-y-3">
          {/* Every person, every day, in one place: this is the screen a review
              reads. Members see it too — lagging is visible, which is the point.
              Reviewers also get the chase action on each empty day. */}
          <Scoreboard week={currentWeek} memberId={data.member_id} busy={busy}
            onNudge={nudge} onNudgeDay={nudgeDay}
            onOpen={(memberId) => {
              const target = data.entries.find((e) => e.member_id === memberId);
              if (target) { setSelected(target.id); setTab('mine'); }
            }} />
          <details className="rounded-2xl border border-border bg-card" open={false}>
              <summary className="cursor-pointer px-3 py-2 text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                {msg('FE_TEAM_WEEK_GRID', 'Week at a glance')}
              </summary>
              <div className="p-3 pt-0">
                <MembersGrid members={data.members} entries={data.entries} memberId={data.member_id} filter={filter} roleFor={roleFor}
                  ticksFor={(id) => data.responsibilities.find((r) => r.id === id)?.daily_targets || {}}
                  days={weekDays(data)}
                  reviewOnly={false} onSelect={(id) => { setSelected(id); setTab('mine'); }} />
              </div>
            </details>
        </div>
      )}

      {tab === 'review' && (
        <div className="space-y-3">
          {/* The queue is the opposite question to the Team tab: not "how is
              everyone doing", but "what is waiting on me". It used to render the
              team scoreboard again, so the badge that sent you here landed on the
              same screen. Only people with a submission appear. */}
          <div className="rounded-2xl border border-border bg-card p-3">
            <h2 className="font-heading text-sm font-extrabold">
              {pending.length ? msg('FE_TEAM_REVIEW_WAITING', '{n} update(s) waiting for you', { n: pending.length })
                : msg('FE_TEAM_REVIEW_CAUGHT_UP', 'You’re caught up')}
            </h2>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {pending.length ? msg('FE_TEAM_REVIEW_QUEUE_HELP', 'Open an update to read the work, the reasons for any late day, and the proof attached.')
                : msg('FE_TEAM_NO_PENDING_REVIEW', 'You’re caught up. New submissions will appear here.')}
            </p>
          </div>
          <MembersGrid members={data.members} entries={data.entries} memberId={data.member_id} filter={filter} roleFor={roleFor}
            ticksFor={(id) => data.responsibilities.find((r) => r.id === id)?.daily_targets || {}}
            days={weekDays(data)}
            reviewOnly onSelect={(id) => { setSelected(id); setTab('mine'); }} />
        </div>
      )}

      {tab === 'content' && (
        <div className="space-y-3">
          <section className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-muted-foreground">{msg('FE_TEAM_NEXT_WEEK_CONTENT', 'Next week’s content')}</p>
              <p className="mt-0.5 font-heading text-lg font-extrabold leading-none">
                {ready}<span className="text-sm text-muted-foreground">/{allContent.length}</span>
                <span className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{msg('FE_TEAM_MARKED_READY', 'marked ready')}</span>
              </p>
              <div className="mt-1.5 h-1 w-40 max-w-full overflow-hidden rounded-full bg-secondary">
                <span className={`block h-full rounded-full ${coverage >= contentGoal ? 'bg-success' : 'bg-primary'}`} style={{ width: `${Math.min(100, coverage)}%` }} />
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-heading text-sm font-extrabold tabular-nums">{msg('FE_TEAM_GOAL_PERCENT', 'Goal {n}%', { n: contentGoal })}</p>
              {ownEntry && <button className="mt-1 rounded-lg border border-border px-2 py-1 text-[10px] font-bold" onClick={() => { setSelected(ownEntry.id); setTab('mine'); }}>{msg('FE_TEAM_ADD_CONTENT', 'Add content')}</button>}
            </div>
          </section>
          {allContent.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-xs text-muted-foreground">
              {msg('FE_TEAM_CONTENT_EMPTY_INLINE', 'Plan what goes out next week — creative, caption, date. It shows on the Content readiness tab.')}
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {allContent.map((c, i) => (
                <article key={c.id + ':' + i} className="overflow-hidden rounded-xl border border-border bg-card">
                  {c.asset_url
                    ? <img src={c.asset_url} alt={c.title} loading="lazy" className="h-28 w-full object-cover" />
                    : <div className="flex h-14 items-center justify-center bg-secondary"><Layers3 className="h-5 w-5 text-muted-foreground/40" aria-hidden="true" /></div>}
                  <div className="p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[9px] font-extrabold uppercase tracking-wide text-primary"><span className="truncate">{c.channel}</span><span className="shrink-0 text-muted-foreground">{c.publish_date}</span></div>
                    <h3 className="mt-0.5 line-clamp-2 text-[12px] font-extrabold leading-snug">{c.title || msg('FE_TEAM_UNTITLED', 'Untitled')}</h3>
                    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border pt-1.5">
                      <span className="truncate text-[10px] text-muted-foreground">{c.owner}</span>
                      <Status status={c.approved ? 'approved' : c.status} />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'log' && (
        <section className="rounded-2xl border border-border bg-card p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="font-heading text-sm font-extrabold">{msg('FE_TEAM_TEAM_LOG', 'Team log')}</h2>
            <button disabled={!data.week} title={!data.week ? msg('FE_TEAM_LOG_NEEDS_WEEK', 'Open this week before adding a team log entry.') : undefined}
              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[10px] font-bold transition hover:bg-secondary disabled:opacity-50" onClick={() => open('log')}>
              <Plus className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_ADD_LOG', 'Add entry')}
            </button>
          </div>
          {data.logs.length === 0
            ? <p className="mt-2 text-[11px] text-muted-foreground">{msg('FE_TEAM_NO_LOGS_SHORT', 'Nothing logged yet. Decisions, actions and incidents land here.')}</p>
            : <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {data.logs.map((log) => (
                <article key={log.id} className="rounded-xl border border-border p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">{log.kind} · {log.private ? msg('FE_TEAM_PRIVATE', 'Private') : msg('FE_TEAM_SHARED', 'Shared')}</p>
                    <Status status={log.status} />
                  </div>
                  <h3 className="mt-0.5 text-[12px] font-extrabold leading-snug">{log.title}</h3>
                  {log.body && <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-[10px] text-muted-foreground">{log.body}</p>}
                  <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border pt-1.5">
                    <p className="truncate text-[10px] text-muted-foreground">{data.members.find((m) => m.profile_id === log.owner_id)?.name || msg('FE_TEAM_NO_OWNER', 'Unassigned')}{log.due_at ? ' · ' + prettyDate(log.due_at) : ''}</p>
                    {(data.reviewer || log.author_id === data.actor_id) && <button className="shrink-0 text-[10px] font-extrabold text-primary" onClick={() => open('log', log)}>{msg('FE_TEAM_UPDATE', 'Update')}</button>}
                  </div>
                </article>
              ))}
            </div>}
        </section>
      )}

      {tab === 'manage' && data.admin && (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate font-heading text-sm font-extrabold">{msg('FE_TEAM_PEOPLE', 'People & responsibilities')}</h2>
              <button className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-[10px] font-extrabold text-white" onClick={() => open('member')}><Plus className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_ADD_MEMBER', 'Add member')}</button>
            </div>
            <div className="mt-2 divide-y divide-border">
              {data.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold">{m.name}</p>
                    <p className="truncate text-[10px] text-muted-foreground">{roleFor(m.responsibility_id)} · {m.active ? msg('FE_TEAM_ACTIVE', 'Active') : msg('FE_TEAM_PAUSED', 'Paused')}{m.can_review ? ' · ' + msg('FE_TEAM_REVIEWER', 'Reviewer') : ''}</p>
                  </div>
                  <button className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] font-bold" onClick={() => open('member', m)}>{msg('FE_TEAM_EDIT', 'Edit')}</button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate font-heading text-sm font-extrabold">{msg('FE_TEAM_RESPONSIBILITY_TEMPLATES', 'Responsibility templates')}</h2>
              <button className="rounded-lg border border-border px-2 py-1 text-[10px] font-bold" onClick={() => open('responsibility')}>{msg('FE_TEAM_NEW_RESPONSIBILITY', 'New responsibility')}</button>
            </div>
            <div className="mt-1 divide-y divide-border">
              {data.responsibilities.map((r) => (
                <button key={r.id} className="flex w-full items-center justify-between gap-2 py-1.5 text-left" onClick={() => open('responsibility', r)}>
                  <span className="min-w-0"><span className="block truncate text-[12px] font-bold">{r.name}</span><span className="text-[10px] text-muted-foreground">{r.targets.length} {msg('FE_TEAM_ASSIGNED_TARGETS', 'starting targets')} · {r.active ? msg('FE_TEAM_ACTIVE', 'Active') : msg('FE_TEAM_PAUSED', 'Paused')}</span></span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate font-heading text-sm font-extrabold">{msg('FE_TEAM_REMINDERS_RHYTHM', 'Reminders & weekly rhythm')}</h2>
              <button className="rounded-lg border border-border px-2 py-1 text-[10px] font-bold" onClick={() => open('rule')}>{msg('FE_TEAM_ADD_REMINDER', 'Add reminder')}</button>
            </div>
            <div className="mt-1 divide-y divide-border">
              {data.rules.map((r) => (
                <button key={r.id} className="flex w-full items-center justify-between gap-2 py-1.5 text-left" onClick={() => open('rule', r)}>
                  <span className="min-w-0"><span className="block truncate text-[12px] font-bold">{r.title}</span><span className="text-[10px] text-muted-foreground">{r.responsibility_id ? roleFor(r.responsibility_id) : msg('FE_TEAM_ALL_RESPONSIBILITIES', 'All team responsibilities')} · {r.weekdays.map((d) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d - 1]).join(' ')} · {clock(r.minute_of_day)}</span></span>
                  <Status status={r.enabled ? 'active' : 'paused'} />
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border pt-2">
              <button className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[10px] font-bold" onClick={() => open('settings')}><Settings2 className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_WORKSPACE_SETTINGS', 'Workspace rhythm')}</button>
              {/* How far back a missed day can still be recorded. Next to the
                  people, because it is a team decision about leniency, and it is
                  the one number a leader is most likely to want to change. */}
              <label className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[10px] font-bold">
                <span className="text-muted-foreground">{msg('FE_TEAM_TICK_CATCH_UP_LABEL', 'Days you can still record')}</span>
                <select value={catchUp} disabled={busy}
                  onChange={(e) => void saveCatchUp(Number(e.target.value))}
                  aria-label={msg('FE_TEAM_TICK_CATCH_UP_LABEL', 'Days you can still record')}
                  className="rounded-md border border-border bg-background px-1 py-0.5 text-[10px] font-extrabold">
                  {[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <button className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-[10px] font-bold" onClick={() => open('week', data.week || { week_start: currentWeek })}><CalendarDays className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_WEEK_SETUP', 'Set the week’s deadline')}</button>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-3.5">
            <h2 className="font-heading text-sm font-extrabold">{msg('FE_TEAM_CHANGE_HISTORY', 'Recent change history')}</h2>
            {data.audit.length === 0
              ? <p className="mt-1 text-[10px] text-muted-foreground">{msg('FE_TEAM_NO_HISTORY', 'Changes to targets, people and deadlines appear here.')}</p>
              : <div className="mt-1 max-h-48 space-y-1 overflow-y-auto pr-1">{data.audit.slice(0, 20).map((a) => <p className="text-[10px] leading-snug text-muted-foreground" key={a.id}><span className="font-bold text-foreground">{a.action}</span> · {data.members.find((m) => m.profile_id === a.actor_id)?.name || msg('FE_TEAM_ADMINISTRATOR', 'Administrator')} · {prettyDate(a.created_at)}</p>)}</div>}
          </section>
        </div>
      )}
    </div>
  );

  const shell = embedded ? main : <div className="min-h-screen bg-background"><TeamHeader subtitle={data.week ? msg('FE_TEAM_WEEK_LABEL', 'Week of {date}', { date: shortDate(currentWeek) }) : undefined} />{main}</div>;
  return <>
    {shell}
    {dialog && <TeamDialog key={dialog.kind + ':' + (dialog.item?.id || 'new')} dialog={dialog} data={data} busy={busy} error={error} onClose={() => setDialog(null)} onSave={mutate} />}
  </>;
}

/**
 * Dashboard — the page a person lands on. It answers two questions in order:
 * "what do I still owe?" and "who do I need to chase?". Nothing else.
 *
 * Previous landing page: greeting paragraph, three stacked cells of explanation,
 * a person's whole feed below, and the actual task buried two navigations deep.
 */
function Dashboard({ name, ownEntry, ownFilled, ownTotal, ownMissingProof, weekClosed, weekOpen, pending, reviewer, admin,
  coverage, contentGoal, members, entries, memberId, roleFor, onMine, onSelect, onReview, onTeam, onContent, onOpenWeek }: {
  name: string; ownEntry?: Entry; ownFilled: number; ownTotal: number; ownMissingProof: number;
  weekClosed: boolean; weekOpen: boolean; pending: number; reviewer: boolean; admin: boolean;
  coverage: number; contentGoal: number; members: any[]; entries: Entry[]; memberId: string | null;
  roleFor: (id: string) => string;
  onMine: () => void; onSelect: (entryId: string) => void;
  onReview: () => void; onTeam: () => void; onContent: () => void; onOpenWeek: () => void;
}) {
  const outstanding = entries.filter((e) => e.status !== 'approved' && e.status !== 'submitted');
  return (
    <div className="grid gap-2.5 lg:grid-cols-3">
      {/* Your own line: the only thing most members ever need. */}
      <section className="rounded-2xl border border-primary/25 bg-primary/[0.04] p-3.5 lg:col-span-2">
        {!weekOpen ? (
          <>
            <p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-primary">{msg('FE_TEAM_WEEK_NOT_OPEN', 'This week has not been opened yet')}</p>
            <h2 className="mt-1 font-heading text-base font-extrabold">{msg('FE_TEAM_OPEN_TO_START', 'Open the week to start collecting update.')}</h2>
            {admin && <button onClick={onOpenWeek} className="mt-2.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-extrabold text-white">{msg('FE_TEAM_OPEN_WEEK', 'Open this week')}</button>}
          </>
        ) : !ownEntry ? (
          <>
            <p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-primary">{msg('FE_TEAM_BRAND_SPACE', 'Holy Grills · Together, behind the scenes')}</p>
            <h2 className="mt-1 font-heading text-base font-extrabold">{msg('FE_TEAM_GREETING', 'Hey {name}. Let’s move things forward.', { name })}</h2>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{msg('FE_TEAM_NOT_ASSIGNED_SHORT', 'You have no team responsibility yet. An administrator assigns one from Manage the team.')}</p>
            {reviewer && <button onClick={onReview} className="mt-2.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-extrabold text-white">{msg('FE_TEAM_REVIEW_CTA', '{n} update(s) waiting for your review', { n: pending })}</button>}
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-primary">{msg('FE_TEAM_YOUR_KPIS', 'Your KPIs this week')}</p>
              <p className="mt-1 font-heading text-xl font-extrabold leading-none tabular-nums">
                {ownFilled}<span className="text-sm text-muted-foreground">/{ownTotal}</span>
                <span className="ml-2 align-middle text-[11px] font-bold text-muted-foreground">{weekClosed
                  ? msg('FE_TEAM_REVIEW_PASSED_SHORT', 'Review has passed — you can still log the rest of the week.')
                  : ownMissingProof > 0
                    ? msg('FE_TEAM_MISSING_PROOF', '{n} target(s) still need proof.', { n: ownMissingProof })
                    : ownFilled === ownTotal
                      ? msg('FE_TEAM_READY_SUBMIT_TITLE', 'All in — ready to submit.')
                      : msg('FE_TEAM_FILL_TARGETS', 'Add your result for {n} more target(s).', { n: ownTotal - ownFilled })}</span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Status status={ownEntry.status} />
                <span className="text-[10px] text-muted-foreground">{roleFor(members.find((m) => m.id === ownEntry.member_id)?.responsibility_id)}</span>
              </div>
            </div>
            <button onClick={onMine} disabled={!weekOpen}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-extrabold text-white disabled:opacity-50">
              {ownFilled === 0 ? msg('FE_TEAM_START_UPDATING', 'Start your update')
                : ownFilled === ownTotal ? msg('FE_TEAM_REVIEW_AND_SUBMIT', 'Review & submit') : msg('FE_TEAM_CONTINUE_UPDATE', 'Continue update')}
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* Numbers that fit in one glance. */}
      <section className="grid grid-cols-2 gap-2.5">
        <button onClick={onContent} className="rounded-2xl border border-border bg-card p-3 text-left transition hover:border-primary/40">
          <p className="text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">{msg('FE_TEAM_CONTENT_READY', 'Content ready')}</p>
          <p className="mt-1 font-heading text-xl font-extrabold leading-none tabular-nums">{coverage}%</p>
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-secondary"><span className={`block h-full rounded-full ${coverage >= contentGoal ? 'bg-success' : 'bg-primary'}`} style={{ width: `${Math.min(100, coverage)}%` }} /></span>
          <p className="mt-1 text-[9px] text-muted-foreground">{msg('FE_TEAM_GOAL_PERCENT', 'Goal {n}%', { n: contentGoal })}</p>
        </button>
        {reviewer ? (
          <button onClick={onReview} className="rounded-2xl border border-border bg-card p-3 text-left transition hover:border-primary/40">
            <p className="text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">{msg('FE_TEAM_TO_REVIEW', 'To review')}</p>
            <p className="mt-1 font-heading text-xl font-extrabold leading-none tabular-nums">{pending}</p>
            <p className="mt-1 text-[9px] text-muted-foreground">{pending > 0 ? msg('FE_TEAM_WAITING_ON_YOU', 'Waiting on you') : msg('FE_TEAM_NOTHING_WAITING', 'Nothing waiting')}</p>
          </button>
        ) : (
          <button onClick={onTeam} className="rounded-2xl border border-border bg-card p-3 text-left transition hover:border-primary/40">
            <p className="text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">{msg('FE_TEAM_UPDATES_IN', 'Updates in')}</p>
            <p className="mt-1 font-heading text-xl font-extrabold leading-none tabular-nums">{entries.filter((e) => ['submitted', 'approved'].includes(e.status)).length}<span className="text-sm text-muted-foreground">/{entries.length}</span></p>
            <p className="mt-1 text-[9px] text-muted-foreground">{outstanding.length} {msg('FE_TEAM_STILL_OPEN', 'still open')}</p>
          </button>
        )}
      </section>

      {/* The team as a strip — scannable, not a wall of cards. */}
      <section className="rounded-2xl border border-border bg-card p-3.5 lg:col-span-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-sm font-extrabold">{msg('FE_TEAM_WHO_IS_WHERE', 'Who is where')}</h2>
          <button onClick={onTeam} className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-primary">
            {msg('FE_TEAM_VIEW_ALL', 'View all')}<ChevronRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {members.filter((m) => m.active).slice(0, 6).map((m) => {
            const e = entries.find((x) => x.member_id === m.id);
            const weekly = e?.targets.filter((t) => t.cadence !== 'daily') || [];
            const logged = weekly.filter((t) => { const r = e?.results[t.id]; return r && r.actual !== '' && r.actual !== undefined; }).length;
            const pct = weekly.length ? Math.round((logged / weekly.length) * 100) : 0;
            return (
              <button key={m.id} disabled={!e} onClick={() => e && onSelect(e.id)}
                className="flex min-w-0 items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-left transition hover:border-primary/40 disabled:opacity-60">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-secondary text-[10px] font-extrabold">{m.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('')}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    <span className="truncate text-[11px] font-extrabold">{m.name}</span>
                    {m.id === memberId && <span className="shrink-0 rounded bg-primary/10 px-1 text-[8px] font-extrabold text-primary">{msg('FE_TEAM_YOU', 'YOU')}</span>}
                  </span>
                  <span className="truncate text-[9px] text-muted-foreground">{roleFor(m.responsibility_id)}</span>
                </span>
                <span className="shrink-0 text-[9px] font-bold tabular-nums text-muted-foreground">{logged}/{weekly.length}</span>
                <span className="h-1 w-8 shrink-0 overflow-hidden rounded-full bg-secondary"><span className={`block h-full rounded-full ${pct >= 100 ? 'bg-success' : 'bg-primary'}`} style={{ width: pct + '%' }} /></span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/** Team page as a compact grid of people — one row of facts each. */
function MembersGrid({ members, entries, memberId, filter, roleFor, reviewOnly, onSelect, ticksFor, days }: {
  members: any[]; entries: Entry[]; memberId: string | null; filter: string; roleFor: (id: string) => string;
  reviewOnly: boolean; onSelect: (entryId: string) => void;
  ticksFor: (responsibilityId: string) => Record<string, { days: number[] }>;
  days: string[];
}) {
  const rows = members
    .filter((m) => m.active && (!filter || m.responsibility_id === filter))
    .filter((m) => !reviewOnly || entries.some((e) => e.member_id === m.id && e.status === 'submitted'));
  if (rows.length === 0) {
    return <p className="rounded-2xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
      {reviewOnly ? msg('FE_TEAM_NO_PENDING_REVIEW', 'You’re caught up. New submissions will appear here.') : msg('FE_TEAM_INVITE_FIRST', 'Bring your people into the workspace.')}
    </p>;
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((m) => {
        const e = entries.find((x) => x.member_id === m.id);
        const weekly = e?.targets.filter((t) => t.cadence !== 'daily') || [];
        const logged = weekly.filter((t) => { const r = e?.results[t.id]; return r && r.actual !== '' && r.actual !== undefined; }).length;
        const pct = weekly.length ? Math.round((logged / weekly.length) * 100) : 0;
        // A tick role is judged on days, not percentages: how many expected days so
        // far have no tick. That is the one number a lead acts on in a review.
        const specs = ticksFor(m.responsibility_id);
        const tickIds = Object.keys(specs);
        const expectedDays = days.filter((d) => { const n = new Date(`${d}T12:00:00Z`).getUTCDay(); return [1, 2, 3, 4, 5, 6].includes(n === 0 ? 7 : n); });
        const behind = tickIds.length
          ? expectedDays.filter((d) => !tickIds.some((id) => Number(((e as any)?.daily_results?.[d]?.[id]?.count) ?? 0) > 0)).length
          : 0;
        return (
          <button key={m.id} disabled={!e} onClick={() => e && onSelect(e.id)}
            className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 text-left transition hover:border-primary/40 disabled:opacity-60">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-secondary text-[10px] font-extrabold">{m.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('')}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[12px] font-extrabold">{m.name}</span>
                {m.id === memberId && <span className="shrink-0 rounded bg-primary/10 px-1 text-[8px] font-extrabold text-primary">{msg('FE_TEAM_YOU', 'YOU')}</span>}
              </span>
              <span className="block truncate text-[9px] text-muted-foreground">{roleFor(m.responsibility_id)}</span>
              <span className="mt-1 flex items-center gap-1.5">
                {tickIds.length ? (
                  <>
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary"><span className="block h-full rounded-full bg-primary" style={{ width: `${days.length ? ((days.length - behind) / days.length) * 100 : 0}%` }} /></span>
                    <span className={`shrink-0 text-[9px] font-bold tabular-nums ${behind > 1 ? 'text-amber-700' : behind ? 'text-foreground' : 'text-success'}`}>
                      {behind ? msg('FE_TEAM_MEMBER_BEHIND', '{n} day(s) behind', { n: behind }) : msg('FE_TEAM_MEMBER_CAUGHT_UP', 'caught up')}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary"><span className={`block h-full rounded-full ${pct >= 100 ? 'bg-success' : 'bg-primary'}`} style={{ width: pct + '%' }} /></span>
                    <span className="shrink-0 text-[9px] font-bold tabular-nums text-muted-foreground">{logged}/{weekly.length}</span>
                  </>
                )}
              </span>
            </span>
            <span className="shrink-0"><Status status={e?.status || 'not_reported'} /></span>
          </button>
        );
      })}
    </div>
  );
}
