import { useEffect, useState } from 'react';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';

export default function HpSourceReconciliation({ range }: { range: Record<string, string> }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const from = range.from_date; const to = range.to_date; const campus = range.campus_id;
  useEffect(() => {
    let active = true; setData(null); setError('');
    liveApi.analytics.hpReconciliation({ from_date: from, to_date: to, ...(campus ? { campus_id: campus } : {}) }).then(result => { if (active) setData(result); }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [from, to, campus, retry]);
  return <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
    <h2 className="font-bold">{msg('FE_HP_SOURCE_REPORT', 'HP balances by source')}</h2>
    <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{msg('FE_HP_SOURCE_HELP', 'How to read this')}</summary><p className="mt-2">{msg('FE_HP_REPORT_BASIS', 'Active and pending balances are current. Awards and spending use the selected period. Pending awards are not spendable; source balances use the unspent ledger amounts.')}</p></details>
    {error ? <p role="alert" className="text-destructive">{error} <button type="button" className="underline" onClick={() => setRetry(n => n + 1)}>{msg('FE_LOOKUP_RETRY', 'Retry')}</button></p> : !data ? <p role="status">{msg('FE_HP_REPORT_LOADING', 'Loading HP reconciliation…')}</p> : <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <div><span>{msg('FE_HP_ACTIVE_SHORT', 'Active HP')}</span><strong className="block">{Number(data.profile_active_balance).toLocaleString()}</strong></div>
        <div><span>{msg('FE_HP_LEDGER_SHORT', 'Ledger HP')}</span><strong className="block">{Number(data.ledger_active_remaining).toLocaleString()}</strong></div>
        <div><span>{msg('FE_HP_PENDING_SHORT', 'Pending HP')}</span><strong className="block">{Number(data.pending_amount).toLocaleString()}</strong></div>
        <div><span>{msg('FE_HP_DIFFERENCE_SHORT', 'Difference')}</span><strong className="block">{Number(data.active_balance_difference).toLocaleString()}</strong></div>
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[22rem] text-left text-xs"><thead><tr><th>{msg('FE_HP_SOURCE', 'Source')}</th><th>{msg('FE_HP_LEDGER_SHORT', 'Ledger HP')}</th><th>{msg('FE_HP_PENDING_SHORT', 'Pending HP')}</th><th>{msg('FE_HP_AWARDED_SHORT', 'Awarded')}</th></tr></thead><tbody>{(data.sources || []).map(row => <tr className="border-t" key={row.source}><td className="py-3 capitalize">{String(row.source).replaceAll('_', ' ')}</td><td>{Number(row.active_remaining).toLocaleString()}</td><td>{Number(row.pending).toLocaleString()}</td><td>{Number(row.active_awarded_in_period).toLocaleString()}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}
