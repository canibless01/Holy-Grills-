import { Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatWalletMoney } from '@/lib/hgUtils';
import { msg } from '@/lib/messages';

export default function AmbassadorPerks({ value }: { value: any }) {
  if (!Array.isArray(value?.packages)) return null;
  return <section className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
    <div className="flex items-center justify-between gap-2"><h4 className="font-heading text-sm font-extrabold">{msg('FE_AMB_PERKS_TITLE', 'Your monthly perks')}</h4>
      <Link to="/wallet" className="inline-flex items-center gap-1 text-xs font-bold text-primary"><Wallet className="h-3.5 w-3.5" />{msg('FE_AMB_VIEW_WALLET', 'View wallet')}</Link></div>
    <p className="text-xs text-muted-foreground">{msg('FE_AMB_PERKS_NOTE', 'Your verified monthly grade decides your package. Wallet credit gives you more ways to enjoy Holy Grills.')}</p>
    <div className="grid grid-cols-2 gap-2">{value.packages.filter(p => p.found).map(pack => <div key={pack.level} className={`rounded-xl border p-3 ${value.level === pack.level ? 'border-primary bg-card' : 'bg-card border border-border/70'}`}>
      <h5 className="capitalize text-xs font-extrabold">{pack.level.replaceAll('_', ' ')}</h5>
      <p className="text-[11px] text-muted-foreground mt-2">{pack.hp_amount} HP · {pack.free_sides} {msg('FE_AMB_SIDES', 'Free sides')}</p>
      <p className="text-[11px] mt-1">{msg('FE_ADMIN_AMBASSADOR_GRANT_MEAL', 'Meal discount')}: <b>{formatWalletMoney(pack.meal_discount)}</b></p>
      {pack.wallet_credit > 0 && <p className="text-xs text-primary font-bold mt-2">{formatWalletMoney(pack.wallet_credit)} {msg('FE_AMB_WALLET_CREDIT', 'Wallet credit')}</p>}
    </div>)}</div>
  </section>;
}
