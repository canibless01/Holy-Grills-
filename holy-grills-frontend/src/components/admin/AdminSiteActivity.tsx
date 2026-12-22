import { useEffect, useRef, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { watCalendarDay } from '@/lib/watCalendar';
import { msg } from '@/lib/messages';
import { body, Skeleton } from './ui/AdminKit';
import EngagementInsights from './EngagementInsights';
import CommunityPulse from './CommunityPulse';
import { Link, useSearchParams } from 'react-router-dom';

export default function AdminSiteActivity() {
  const [from, setFrom] = useState(() => watCalendarDay(-29));
  const [to, setTo] = useState(() => watCalendarDay());
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') === 'community' ? 'community' : 'activity';
  const setView = (next: string) => setSearchParams(previous => { const values = new URLSearchParams(previous); values.set('view', next); return values; });
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  useEffect(() => {
    if (view !== 'activity') return;
    const current = ++generation.current;
    setData(null); setError(''); setLoading(true);
    if (!from || !to || from > to) {
      setError(msg('FE_ANALYTICS_RANGE_INVALID', 'Choose a valid start and end date, with the start no later than the end.'));
      setLoading(false); return;
    }
    liveApi.analytics.users({ from_date: from, to_date: to }).then(value => {
      if (generation.current === current) setData(body(value));
    }).catch(failure => {
      if (generation.current === current) setError(failure.message || msg('FE_PLATFORM_LOAD_FAILED', "We couldn't load this page. Please try again."));
    }).finally(() => { if (generation.current === current) setLoading(false); });
    return () => { generation.current++; };
  }, [from, to, retry, view]);
  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><div className="flex gap-2 items-center"><Activity className="w-5 h-5 text-primary" /><h1 className="font-heading text-2xl font-extrabold">{msg('FE_SITE_ACTIVITY', 'Site activity')}</h1></div>
        <p className="text-sm text-muted-foreground mt-2">{msg('FE_ACTIVITY_SCOPE', 'Visits, student activity and the journey to payment. Dates use Lagos time and the selected campus.')}</p></div>
      {view === 'activity' && <button type="button" onClick={() => setRetry(n => n + 1)} disabled={loading} className="flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-bold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{msg('FE_ADMIN_DASHBOARD_REFRESH', 'Refresh now')}</button>}
    </header>
    <nav className="flex flex-wrap gap-2" aria-label={msg('FE_COMMUNITY_TABS', 'Activity views')}><button aria-pressed={view === 'activity'} onClick={() => setView('activity')} className={`rounded-full px-4 py-2 text-sm font-bold ${view === 'activity' ? 'bg-primary text-white' : 'border border-border'}`}>{msg('FE_SITE_ACTIVITY', 'Site activity')}</button><button aria-pressed={view === 'community'} onClick={() => setView('community')} className={`rounded-full px-4 py-2 text-sm font-bold ${view === 'community' ? 'bg-primary text-white' : 'border border-border'}`}>{msg('FE_COMMUNITY_LIVE', 'Community pulse')}</button><Link to="/admin?section=hp" className="rounded-full border border-border px-4 py-2 text-sm font-bold">{msg('FE_HP_SOURCE_REPORT', 'HP balances by source')}</Link></nav>
    {view === 'community' ? <CommunityPulse /> : <>
    <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4">
      <label className="text-xs font-bold min-w-0">{msg('FE_ACTIVITY_FROM', 'From date')}<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className="block w-full min-w-0 max-w-full mt-2 rounded-xl border border-border bg-background p-2.5 text-sm" /></label>
      <label className="text-xs font-bold min-w-0">{msg('FE_ACTIVITY_TO', 'To date')}<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className="block w-full min-w-0 max-w-full mt-2 rounded-xl border border-border bg-background p-2.5 text-sm" /></label>
      <div className="col-span-2 flex flex-wrap gap-2">{[7, 30].map(days => <button key={days} type="button" onClick={() => { setFrom(watCalendarDay(1 - days)); setTo(watCalendarDay()); }} className="rounded-full border border-primary/20 bg-primary/5 px-4 py-2.5 text-xs font-bold text-primary">{msg('FE_ACTIVITY_LAST_DAYS', 'Last {days} days', { days })}</button>)}</div>
    </div>
    {loading ? <div role="status" aria-label={msg('FE_ACTIVITY_LOADING', 'Loading site activity…')}><Skeleton className="h-64" /></div> : error ? <div role="alert" className="rounded-2xl border border-destructive/30 bg-card p-5 space-y-3"><p>{error}</p><button onClick={() => setRetry(n => n + 1)} className="font-bold text-primary underline">{msg('FE_LOOKUP_RETRY', 'Retry')}</button></div> : <EngagementInsights data={data} />}
    </>}
  </div>;
}
