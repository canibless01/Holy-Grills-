import { useRef, useState } from 'react';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';
import { watCalendarDay } from '@/lib/watCalendar';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';
import { toast } from '@/components/ui/use-toast';

/** The month a date falls in, as YYYY-MM. */
const monthOf = (d: string) => (d || new Date().toISOString()).slice(0, 7);

/**
 * The roster report, weekly or monthly.
 *
 * These are two different measurements, not two views of one number. A month is
 * NOT four weeks added together: participation divides by every assignment in
 * the month, so a week nobody touched still counts against it. Four perfect
 * weeks out of twelve is 33% for the month, not 100%.
 *
 * The weekly report is unchanged — it is the one already in use, and it is
 * verified rather than rebuilt.
 */
export default function AmbassadorWeeklyReport() {
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [week, setWeek] = useState(watCalendarDay());
  const [month, setMonth] = useState(monthOf(watCalendarDay()));
  const [report, setReport] = useState<any>(null);
  const [monthRows, setMonthRows] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setReport(null); setMonthRows(null);
    try {
      if (mode === 'week') {
        setReport(await liveApi.ambassadors.weeklyReport(week));
      } else {
        setMonthRows(await liveApi.ambassadors.monthlyView(month));
      }
    } catch (error: any) {
      toast({ title: error.message, variant: 'destructive' });
    } finally {
      lock.current = false; setBusy(false);
    }
  };

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); }
    catch { toast({ title: msg('FE_AMBASSADOR_CLIPBOARD_FAILED', 'Copy failed. Select and copy the link or caption instead.'), variant: 'destructive' }); }
  };

  const switchMode = (next: 'week' | 'month') => {
    setMode(next); setReport(null); setMonthRows(null);
  };

  return <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">{msg('FE_AMBASSADOR_WEEKLY_REPORT', 'Weekly ambassador report')}</h2>
      <div className="flex gap-1 rounded-xl bg-muted p-1 w-fit">
        {([['week', 'Weekly'], ['month', 'Monthly']] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => switchMode(id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${mode === id ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
    <p className="text-xs text-muted-foreground">{msg('FE_AMBASSADOR_REPORT_HELP', 'Delivered, paid orders after completed refunds. Sharing is confirmed manually; opening WhatsApp is not proof of a share.')}</p>

    <p className="text-xs text-muted-foreground">{msg('FE_AMBASSADOR_SHARE_CADENCE', 'Monday–Saturday · 6 shares per week. Shared counts are confirmed posts out of posts assigned, not the weekly target.')}</p>
    <div className="flex flex-wrap items-end gap-3">
      {mode === 'week' ? (
        <label className="text-xs font-bold">{msg('FE_AMBASSADOR_REPORT_WEEK', 'Week containing')}
          <input type="date" value={week} onChange={e => { setWeek(e.target.value); setReport(null); }} className="mt-1 block rounded-xl border p-2" />
        </label>
      ) : (
        <label className="text-xs font-bold">Month
          <input type="month" value={month} onChange={e => { setMonth(e.target.value); setMonthRows(null); }} className="mt-1 block rounded-xl border p-2" />
        </label>
      )}
      <button type="button" disabled={busy || (mode === 'week' ? !week : !month)} onClick={load}
        className="rounded-full bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
        {msg('FE_AMBASSADOR_REPORT_LOAD', 'Prepare report')}
      </button>
    </div>

    {report && <>
      <textarea readOnly aria-label={msg('FE_AMBASSADOR_WEEKLY_REPORT', 'Weekly ambassador report')} value={report.share_text} rows={8} className="w-full rounded-xl border p-3 text-sm" />
      <div className="flex flex-wrap gap-4 text-xs font-bold">
        <button type="button" onClick={() => void copy(report.share_text)} className="underline">{msg('FE_AMBASSADOR_REPORT_COPY', 'Copy report')}</button>
        <a href={buildWhatsAppShareUrl(report.share_text)} target="_blank" rel="noopener noreferrer" className="underline">{msg('FE_AMBASSADOR_REPORT_SHARE', 'Share report on WhatsApp')}</a>
      </div>
    </>}

    {monthRows && <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-muted/60 p-3">
          <div className="font-heading font-extrabold text-lg tabular-nums">{monthRows.graded_count}/{monthRows.ambassadors?.length ?? 0}</div>
          <div className="text-[9px] uppercase tracking-wide text-muted-foreground font-bold">Graded</div>
        </div>
        <div className="rounded-xl bg-muted/60 p-3">
          <div className="font-heading font-extrabold text-lg tabular-nums">{monthRows.average_score != null ? Number(monthRows.average_score).toFixed(1) : '—'}</div>
          <div className="text-[9px] uppercase tracking-wide text-muted-foreground font-bold">Average score</div>
        </div>
        <div className="rounded-xl bg-muted/60 p-3">
          <div className="font-heading font-extrabold text-lg tabular-nums">{monthRows.totals?.signups ?? 0}</div>
          <div className="text-[9px] uppercase tracking-wide text-muted-foreground font-bold">Sign-ups</div>
        </div>
        <div className="rounded-xl bg-muted/60 p-3">
          <div className="font-heading font-extrabold text-lg tabular-nums">{monthRows.totals?.orders ?? 0}</div>
          <div className="text-[9px] uppercase tracking-wide text-muted-foreground font-bold">Orders</div>
        </div>
      </div>

      {(monthRows.ambassadors ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No ambassador has a record for {monthRows.month_name}.</p>
      ) : (
        <div className="space-y-1">
          {(monthRows.ambassadors ?? []).map((r: any) => (
            <div key={r.ambassador_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 py-1.5 text-xs last:border-0">
              <span className="font-bold min-w-0 break-words">{r.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {r.graded ? `${Number(r.score).toFixed(0)}/100 · ${r.level_label}` : 'not graded'}
                {' · '}{r.signups} sign-ups · {r.orders} orders · {msg('FE_AMBASSADOR_SHARED_OF_ASSIGNED', '{shared} shared of {assigned} assigned', { shared: r.shared_count, assigned: r.assigned_count })}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">{monthRows.basis}</p>
    </>}
  </section>;
}
