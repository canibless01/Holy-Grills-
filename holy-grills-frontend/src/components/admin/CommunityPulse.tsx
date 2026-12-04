import { useEffect, useState } from 'react';
import { Copy, Phone, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiClient } from '@/lib/apiClient';
import { msg } from '@/lib/messages';
import { watCalendarDay } from '@/lib/watCalendar';

export default function CommunityPulse() {
  const [month, setMonth] = useState(() => watCalendarDay().slice(0, 7));
  const [birthOffset, setBirthOffset] = useState(0);
  const [streakOffset, setStreakOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [copyError, setCopyError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true; setData(null); setError(''); setCopied(false);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { setError(msg('FE_COMMUNITY_CHOOSE_MONTH', 'Choose a birthday month.')); return; }
    apiClient.get('/engagement/community', { month, birth_offset: birthOffset, streak_offset: streakOffset }).then(value => { if (active) setData(value); })
      .catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [month, birthOffset, streakOffset, retry]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(msg('FE_COMMUNITY_PR_COPY', 'Checked in this week: {count}. Keep your streak going. Bring your people. We bring the fire.', { count: data.streak_total })); setCopied(true); }
    catch { setCopyError(msg('FE_COMMUNITY_COPY_ERROR', 'Copy failed. Please try again.')); }
  };
  const pager = (offset: number, total: number, change: (value: number) => void) => total > 50 ? <div className="flex items-center justify-end gap-3 mt-4 text-xs"><button aria-label={msg('FE_COMMUNITY_PREVIOUS', 'Previous page')} disabled={!offset} onClick={() => change(Math.max(0, offset - 50))} className="rounded-full border p-2 disabled:opacity-30"><ChevronLeft className="w-4 h-4" /></button><span>{offset + 1}–{Math.min(offset + 50, total)} / {total}</span><button aria-label={msg('FE_COMMUNITY_NEXT', 'Next page')} disabled={offset + 50 >= total} onClick={() => change(offset + 50)} className="rounded-full border p-2 disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button></div> : null;
  return <div className="space-y-5">
    <div className="flex flex-wrap gap-3 justify-between items-center"><h2 className="font-heading font-extrabold text-xl">{msg('FE_COMMUNITY_LIVE', 'Community pulse')}</h2><button type="button" onClick={() => setRetry(n => n + 1)} className="rounded-full border px-4 py-2 text-xs font-bold">{msg('FE_ADMIN_DASHBOARD_REFRESH', 'Refresh now')}</button></div>
    <label className="text-xs font-bold">{msg('FE_COMMUNITY_MONTH', 'Birthday month')}<input className="block mt-1 rounded-xl border border-border bg-background px-3 py-2 text-sm" type="month" value={month} onChange={event => { setBirthOffset(0); setMonth(event.target.value); }} /></label>
    {error ? <p role="alert" className="rounded-xl border border-destructive/30 p-4">{error} <button onClick={() => setRetry(n => n + 1)} className="underline">{msg('FE_LOOKUP_RETRY', 'Retry')}</button></p> : !data ? <p role="status">{msg('FE_COMMUNITY_LOADING', 'Loading community pulse…')}</p> : <>
      {copyError && <p role="alert" className="text-xs text-destructive">{copyError}</p>}
      <section className="rounded-2xl bg-card border border-primary/20 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">{msg('FE_COMMUNITY_STREAKS', 'Streaks this week')}</h3><p className="text-xs text-muted-foreground mt-1">{msg('FE_COMMUNITY_WEEK_OF', 'Week of {date}', { date: data.week_start })}</p></div><button onClick={copy} className="flex items-center gap-2 rounded-full bg-primary/10 text-primary px-3 py-2 text-xs font-bold"><Copy className="w-3.5 h-3.5" />{copied ? msg('FE_COMMUNITY_COPIED', 'Copied') : msg('FE_COMMUNITY_COPY', 'Copy community update')}</button></div>
        <div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-primary/5 p-4"><strong className="text-2xl font-extrabold tabular-nums">{data.streak_total}</strong><p className="text-xs text-muted-foreground mt-1">{msg('FE_COMMUNITY_ACTIVE_STREAKS', 'Active this week')}</p></div><div className="rounded-xl bg-primary/5 p-4"><strong className="text-2xl font-extrabold tabular-nums">{data.checked_today}</strong><p className="text-xs text-muted-foreground mt-1">{msg('FE_COMMUNITY_CHECKED_TODAY', 'Checked in today')}</p></div></div>
        <div className="divide-y divide-border">{data.streaks.map(person => <div key={person.id} className="flex justify-between items-center gap-3 py-3"><div className="min-w-0"><p className="text-sm font-bold break-words">{person.name}</p><p className="text-[11px] text-muted-foreground">{msg('FE_COMMUNITY_CYCLE', 'Cycle week {week}', { week: person.cycle_week_number })}</p></div><span className="text-sm font-bold tabular-nums whitespace-nowrap">{person.checked_days}/7</span></div>)}</div>
        {!data.streak_total && <p className="text-sm text-muted-foreground">{msg('FE_COMMUNITY_NO_STREAKS', 'No student check-ins this week yet.')}</p>}
        {pager(streakOffset, data.streak_total, setStreakOffset)}
        <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{msg('FE_COMMUNITY_BASIS', 'What counts?')}</summary><p className="mt-2">{msg('FE_COMMUNITY_STREAK_BASIS', 'Active means at least one checked or reclaimed day in the current Lagos week. It is not a promise of a weekly reward.')}</p></details>
      </section>
      <section className="rounded-2xl bg-card border border-border p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap gap-3 justify-between items-center"><h3 className="font-bold">{msg('FE_COMMUNITY_BIRTHDAYS', 'Birthdays')} · {data.birthday_total}</h3></div>
        <div className="grid sm:grid-cols-2 gap-3">{data.birthdays.map(person => <article key={person.id} className="rounded-xl border border-border p-4"><div className="flex items-start justify-between gap-3"><h4 className="font-bold text-sm break-words">{person.name}</h4><span className="shrink-0 rounded-full bg-accent/30 px-2.5 py-1 text-xs font-bold">{person.birthday}</span></div><p className="text-xs text-muted-foreground mt-2">{[person.faculty, person.department].filter(Boolean).join(' · ')}</p>{person.phone && <a className="flex items-center gap-1.5 text-xs font-bold text-primary mt-3" href={`tel:${person.phone}`}><Phone className="w-3.5 h-3.5" />{person.phone}</a>}</article>)}</div>
        {!data.birthday_total && <p className="text-sm text-muted-foreground">{msg('FE_COMMUNITY_NO_BIRTHDAYS', 'No birthdays recorded for this month.')}</p>}
        {pager(birthOffset, data.birthday_total, setBirthOffset)}
        <p className="text-[11px] text-muted-foreground">{msg('FE_COMMUNITY_BIRTHDAY_LIVE', 'Live profile list. Ask before sharing a birthday photo.')}</p>
        <details className="text-xs"><summary className="font-bold cursor-pointer">{msg('FE_COMMUNITY_MAIL', 'Monthly email status')}</summary><div className="space-y-2 mt-3">{data.birthday_reports.length ? data.birthday_reports.map((report, index) => <p key={index}>{report.state === 'accepted' ? msg('FE_COMMUNITY_ACCEPTED', 'Provider accepted') : report.state} · {report.provider || '—'} · {new Date(report.updated_at).toLocaleDateString()} · {report.people_at_send} {msg('FE_COMMUNITY_PEOPLE_SNAPSHOT', 'listed at send time')}</p>) : <p>{msg('FE_COMMUNITY_NOT_QUEUED', 'No email record for this month.')}</p>}</div></details>
      </section>
    </>}
  </div>;
}
