import { ArrowRightLeft, Coins, Gift, Wallet } from 'lucide-react';
import { formatWalletMoney } from '@/lib/hgUtils';
import { msg } from '@/lib/messages';

export default function WalletRewardMetrics({ value }: { value: any }) {
  if (!value) return null;
  if (['issued_all_time', 'in_circulation', 'net_spent', 'transferred'].some(key => typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0)) {
    return <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm">{msg('FE_AMB_WALLET_REPORT_UNAVAILABLE', 'Wallet reward figures are unavailable. Please refresh the report.')}</p>;
  }
  const rows = [
    { icon: Gift, label: msg('FE_AMB_WALLET_ISSUED', 'Reward credit issued · all time'), amount: value.issued_all_time },
    { icon: Wallet, label: msg('FE_AMB_WALLET_CIRCULATING', 'Reward credit still circulating'), amount: value.in_circulation },
    { icon: Coins, label: msg('FE_AMB_WALLET_SPENT', 'Reward credit redeemed · net'), amount: value.net_spent },
    { icon: ArrowRightLeft, label: msg('FE_AMB_WALLET_TRANSFERRED', 'Reward credit transferred · volume'), amount: value.transferred },
  ];
  return <section className="rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5 space-y-4">
    <div><h3 className="font-heading text-lg font-extrabold">{msg('FE_AMB_WALLET_REPORT', 'Wallet reward credits')}</h3>
      <p className="text-xs text-muted-foreground mt-1">{msg('FE_AMB_WALLET_REPORT_NOTE', 'Internal reward value, separate from paid funding. Transfers keep the same source and do not issue new credit. Super-admin test funds are excluded.')}</p></div>
    <dl className="grid grid-cols-2 xl:grid-cols-4 gap-3">{rows.map(row => <div key={row.label} className="rounded-xl bg-card border border-border p-3 min-w-0">
      <row.icon className="h-4 w-4 text-primary mb-3" /><dt className="text-[11px] text-muted-foreground font-bold leading-relaxed">{row.label}</dt>
      <dd className="font-heading font-extrabold text-lg tabular-nums break-words mt-1">{formatWalletMoney(row.amount)}</dd>
    </div>)}</dl>
    {Array.isArray(value.by_source) && value.by_source.length > 0 && <dl className="grid grid-cols-2 gap-2 text-xs">{value.by_source.map(source => <div key={source.source} className="rounded-xl border border-border bg-card/70 p-3"><dt className="font-bold capitalize">{source.source.replaceAll('_', ' ')}</dt><dd className="mt-1 tabular-nums">{formatWalletMoney(source.in_circulation)} {msg('FE_WALLET_STILL_AVAILABLE', 'still available')}</dd></div>)}</dl>}
    <p className="text-[11px] text-muted-foreground">{msg('FE_AMB_WALLET_ALLOCATION', 'Reward credit is spent first, oldest first. Refunds restore the reward-funded portion. Figures above are lifetime values; circulation is the current unspent balance.')}</p>
  </section>;
}
