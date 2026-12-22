import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ADMIN_GROUPS } from '@/lib/adminSections';
import { msg } from '@/lib/messages';

export default function EcosystemReports() {
  const reports = [
    ['activity', 'FE_REPORT_ACTIVITY', 'Visits, page rankings, daily activity and the payment funnel.'],
    ['walletanalytics', 'FE_REPORT_WALLET', 'User balances, automatic funding, projections and circulating wallet rewards.'],
    ['performance', 'FE_REPORT_REWARDS', 'Ambassador packages, team payouts, reward commitments and actual costs.'],
    ['ambassadors', 'FE_REPORT_AMBASSADORS', 'Referral sign-ups, paid orders and each ambassador’s contribution.'],
    ['deliverycosts', 'FE_REPORT_DELIVERY', 'Customer delivery fees, rider costs and the cushion pool.'],
    ['hp', 'FE_REPORT_HP_SOURCES', 'Active and pending HP, reconciled by source.'],
    ['analytics', 'FE_REPORT_ANALYTICS', 'Sales, retention, HP sources, referrals and operational trends.'],
  ];
  const sections = ADMIN_GROUPS.flatMap(group => group.items);
  return <section className="space-y-3" aria-label={msg('FE_REPORTS_ECOSYSTEM', 'Explore the ecosystem')}>
    <div><h2 className="font-heading font-extrabold text-lg">{msg('FE_REPORTS_ECOSYSTEM', 'Explore the ecosystem')}</h2><p className="text-xs text-muted-foreground mt-1">{msg('FE_REPORTS_HELP', 'Open a report for the figures behind each part of Holy Grills. The selected campus follows you.')}</p></div>
    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">{reports.map(([id, key, description]) => {
      const section = sections.find(item => item.id === id);
      if (!section) return null;
      return <Link key={id} to={`/admin?section=${id}`} className="group rounded-2xl border border-border bg-card p-4 hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors">
        <div className="flex justify-between items-center gap-3"><section.icon aria-hidden="true" className="w-5 h-5 text-primary" /><ArrowUpRight aria-hidden="true" className="w-4 h-4 text-muted-foreground group-hover:text-primary" /></div><h3 className="font-extrabold text-sm mt-4">{section.label}</h3><p className="text-xs leading-relaxed text-muted-foreground mt-1.5">{msg(key, description)}</p>
      </Link>;
    })}</div>
  </section>;
}
