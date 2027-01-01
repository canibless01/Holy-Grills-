import { Activity, ArrowRight, Eye, Footprints, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { msg } from '@/lib/messages';

const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const display = (value: unknown) => number(value)?.toLocaleString() ?? '—';
const missing = (before: unknown, after: unknown) => number(before) !== null && number(after) !== null && Number(after) <= Number(before) ? Number(before) - Number(after) : null;

export default function EngagementInsights({ data, compact = false }: { data: any; compact?: boolean }) {
  const value = data?.engagement;
  const funnel = value?.funnel;
  const stages = [
    { label: msg('FE_FUNNEL_MENU_SHORT', 'Menu'), value: funnel?.menu_visitors },
    { label: msg('FE_FUNNEL_CHECKOUT_SHORT', 'Checkout'), value: funnel?.checkout_after_menu },
    { label: msg('FE_FUNNEL_PAID_SHORT', 'Paid'), value: funnel?.paid_linked_accounts },
  ];
  const rows = [
    { label: msg('FE_ENGAGEMENT_ACTIVE', 'Active students'), value: value?.active_users, icon: Activity },
    { label: msg('FE_ENGAGEMENT_VISITORS', 'Opt-in visitors'), value: value?.visitors, icon: Users },
    { label: msg('FE_ENGAGEMENT_VIEWS', 'Page visits'), value: value?.page_views, icon: Eye },
    { label: msg('FE_ACTIVITY_SIGNUPS', 'New student accounts'), value: value?.new_signups, icon: Footprints },
  ];
  return <section className="rounded-2xl border border-primary/20 bg-card p-4 sm:p-5 space-y-5 min-w-0">
    <div className="flex flex-wrap justify-between items-start gap-3"><div><p className="text-[10px] uppercase tracking-widest text-primary font-extrabold">{msg('FE_ACTIVITY_EYEBROW', 'Community pulse')}</p><h2 className="font-heading font-extrabold text-lg mt-1">{msg('FE_ENGAGEMENT_INSIGHTS', 'Student activity and visits')}</h2></div>
      {compact && <Link to="/admin?section=activity" className="flex items-center gap-1 text-primary text-xs font-bold">{msg('FE_ACTIVITY_OPEN', 'View activity report')}<ArrowRight className="w-4 h-4" /></Link>}</div>
    <details className="text-xs text-muted-foreground leading-relaxed"><summary className="cursor-pointer">{msg('FE_ACTIVITY_ABOUT', 'About these numbers')}</summary><p className="mt-2">{msg('FE_ENGAGEMENT_BASIS', 'Page visits are measured only after analytics consent. Active users are observed student accounts, independent of purchases. Historical traffic before tracking began is unavailable.')}</p></details>
    {!value ? <p role="status" className="text-sm text-muted-foreground">{msg('FE_ENGAGEMENT_EMPTY', 'No activity observations are available for this period yet.')}</p> : <>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">{rows.map(row => <div key={row.label} className="rounded-xl border border-border bg-background/60 p-3 min-w-0"><row.icon aria-hidden="true" className="h-4 w-4 text-primary mb-3" /><dt className="text-[11px] text-muted-foreground">{row.label}</dt><dd className="font-heading font-extrabold text-2xl tabular-nums mt-1">{display(row.value)}</dd></div>)}</dl>
      {compact ? <p className="text-xs text-muted-foreground">{msg('FE_ACTIVITY_OVERVIEW_PERIOD', 'Last 30 days · open the report for page rankings, daily activity and observed drop-off.')}</p> : <>
        <div className="rounded-2xl bg-primary/5 p-4 space-y-4"><h3 className="font-bold text-sm">{msg('FE_ACTIVITY_JOURNEY', 'From browsing to payment')}</h3>
          <ol className="grid grid-cols-3 gap-2">{stages.map((stage, index) => <li key={stage.label} className="min-w-0"><span className="text-[10px] text-primary font-extrabold">0{index + 1}</span><p className="text-xs text-muted-foreground mt-1 whitespace-nowrap">{stage.label}</p><strong className="block text-xl font-extrabold tabular-nums mt-1">{display(stage.value)}</strong></li>)}</ol>
          <dl className="grid sm:grid-cols-2 gap-3 border-t border-primary/10 pt-3 text-xs"><div><dt>{msg('FE_ACTIVITY_BEFORE_CHECKOUT', 'Without checkout')}</dt><dd className="font-bold mt-1">{display(missing(funnel?.menu_visitors, funnel?.checkout_after_menu))}</dd></div><div><dt>{msg('FE_ACTIVITY_BEFORE_PAYMENT', 'Without linked payment')}</dt><dd className="font-bold mt-1">{display(missing(funnel?.checkout_after_menu, funnel?.paid_linked_accounts))}</dd></div></dl>
          <details className="text-[11px] text-muted-foreground leading-relaxed"><summary className="cursor-pointer">{msg('FE_ACTIVITY_MEASURED', 'How it is measured')}</summary><p className="mt-2">{msg('FE_ENGAGEMENT_FUNNEL_HELP', 'Observed visitor funnel: menu → checkout → paid linked account, in order. Guest payments without a linked account are not included in the final step.')} {msg('FE_ACTIVITY_DROPOFF_BASIS', 'These are observations within this period, not confirmed abandoned carts or reasons for leaving. One visitor can use several devices.')}</p></details>
        </div>
        <div><h3 className="font-bold text-sm mb-3">{msg('FE_ACTIVITY_PAGES', 'Pages people visited')}</h3>
          {Array.isArray(value.pages) && value.pages.length ? <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr className="text-muted-foreground"><th scope="col" className="pb-3">{msg('FE_ACTIVITY_PAGE', 'Page')}</th><th scope="col" className="pb-3 text-right">{msg('FE_ENGAGEMENT_VIEWS', 'Page visits')}</th><th scope="col" className="pb-3 text-right">{msg('FE_ENGAGEMENT_VISITORS', 'Opt-in visitors')}</th></tr></thead><tbody>{value.pages.map(row => <tr key={row.path} className="border-t border-border"><th scope="row" className="py-3 font-semibold break-all pr-3">{row.path}</th><td className="text-right tabular-nums">{display(row.views)}</td><td className="text-right tabular-nums">{display(row.visitors)}</td></tr>)}</tbody></table></div> : <p className="text-sm text-muted-foreground">{msg('FE_ACTIVITY_NO_PAGES', 'No consented page visits recorded in this period.')}</p>}
        </div>
        <details className="rounded-xl border border-border p-4"><summary className="font-bold text-sm cursor-pointer">{msg('FE_ACTIVITY_DAILY', 'Daily activity breakdown')}</summary><div className="overflow-x-auto mt-4"><table className="w-full min-w-[30rem] text-xs text-left"><thead><tr>{[['FE_ENGAGEMENT_DATE','Date'],['FE_ENGAGEMENT_ACTIVE','Active students'],['FE_ENGAGEMENT_VISITORS','Opt-in visitors'],['FE_ENGAGEMENT_VIEWS','Page visits'],['FE_ENGAGEMENT_CHECKINS','Daily check-ins']].map(([key,label]) => <th scope="col" className="p-2" key={key}>{msg(key,label)}</th>)}</tr></thead><tbody>{(value.daily || []).map(day => <tr key={day.day} className="border-t border-border"><th scope="row" className="p-2 font-normal whitespace-nowrap">{day.day}</th><td>{display(day.active_users)}</td><td>{display(day.visitors)}</td><td>{display(day.page_views)}</td><td>{display(day.checkins)}</td></tr>)}</tbody></table></div></details>
        <div className="flex flex-wrap items-center gap-3 text-xs"><h3 className="font-bold">{msg('FE_ENGAGEMENT_STREAKS', 'Recorded weekly streak outcomes')}</h3><p>{msg('FE_ENGAGEMENT_QUALIFIED', 'Qualified weeks')}: <strong>{display(value.streaks?.qualified_weeks)}</strong></p><p>{msg('FE_ENGAGEMENT_FAILED', 'Weeks below the requirement')}: <strong>{display(value.streaks?.failed_weeks)}</strong></p></div>
      </>}
    </>}
  </section>;
}
