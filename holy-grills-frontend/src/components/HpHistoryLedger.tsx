import { useState, useEffect, useMemo } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, Users, Wallet, Flame, Utensils, CalendarCheck,
  Star, Cake, Dices, Send, Gift, Sparkles,
} from 'lucide-react';
import { mockApi } from '@/lib/mockApi';
import { formatDateTime } from '@/lib/hgUtils';
import HpHistorySkeleton from '@/components/skeletons/HpHistorySkeleton';
import MascotStandee from '@/components/mascot/MascotStandee';

/**
 * HP history, written the way a student would say it.
 *
 * The ledger used to print the database vocabulary (`wallet_topup`, `streak`,
 * `referral`) and a truncated transaction id next to every row. Neither means
 * anything to the person reading it: the first is an internal name, the second
 * is support-desk information they can get from the team if they ever need it.
 * Each row now carries a friendly name and an icon for where the points came
 * from, and the id is gone.
 */
const SOURCE_LABELS: Record<string, string> = {
  referral: 'A friend joined',
  referral_bonus: 'Referral bonus',
  wallet_topup: 'Wallet top up',
  streak: 'Streak check-in',
  check_in: 'Streak check-in',
  order: 'Order delivered',
  order_delivered: 'Order delivered',
  event: 'Event check-in',
  event_checkin: 'Event check-in',
  review: 'Review left',
  birthday: 'Birthday gift',
  spin: 'Spin prize',
  wheel: 'Spin prize',
  transfer: 'Sent to a friend',
  transfer_in: 'From a friend',
  redemption: 'Reward redeemed',
  reward_redemption: 'Reward redeemed',
  challenge: 'Challenge completed',
  signup: 'Welcome bonus',
  admin_grant: 'Gift from the team',
  adjustment: 'Adjustment',
};

const SOURCE_ICONS: Record<string, typeof Flame> = {
  referral: Users,
  referral_bonus: Users,
  wallet_topup: Wallet,
  streak: Flame,
  check_in: Flame,
  order: Utensils,
  order_delivered: Utensils,
  event: CalendarCheck,
  event_checkin: CalendarCheck,
  review: Star,
  birthday: Cake,
  spin: Dices,
  wheel: Dices,
  transfer: Send,
  transfer_in: Send,
  redemption: Gift,
  reward_redemption: Gift,
  challenge: Sparkles,
  signup: Sparkles,
  admin_grant: Gift,
  adjustment: Sparkles,
};

const TYPE_LABELS: Record<string, string> = {
  earn: 'Earned',
  spend: 'Spent',
  unlock: 'Unlocked',
  expire: 'Expired',
  reward: 'Reward',
  refund: 'Refund',
  transfer: 'Transfer',
  grant: 'Gift',
  decay: 'Expired',
};

/** Turn any backend spelling into the label a person reads. */
const prettyName = (txn: any): { label: string; Icon: typeof Flame } => {
  const key = String(txn.source || txn.type || '').toLowerCase();
  const label = SOURCE_LABELS[key] || (txn.description ? String(txn.description) : TYPE_LABELS[key] || 'Holy Points');
  return { label, Icon: SOURCE_ICONS[key] || Sparkles };
};

export default function HpHistoryLedger() {
  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await mockApi.hp.getTransactions({ limit: 200 });
        const list = res?.transactions || res?.items || (Array.isArray(res) ? res : []);
        if (!cancelled) setTxns(list);
      } catch { /* ignore */ }
      if (!cancelled) setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, []);

  const types = useMemo(() => {
    const set = new Set(txns.map((t) => t.type).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [txns]);

  const filtered = filter === 'all' ? txns : txns.filter((t) => t.type === filter);

  if (loading) return <HpHistorySkeleton />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-bold text-lg text-foreground">HP History</h2>
        <span className="hg-caption">{txns.length} transactions</span>
      </div>

      {/* Filter pills */}
      <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1">
        {types.map((t) => (
          <button
            key={t}
            onClick={() => setFilter(t)}
            className={`flex-shrink-0 px-3 py-1.5 rounded-pill text-xs font-bold transition-all ${filter === t ? 'bg-gradient-cta text-white' : 'bg-card text-muted-foreground border border-border'}`}
          >
            {t === 'all' ? 'All' : TYPE_LABELS[t] || t}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-10">
          <MascotStandee mascot="waving" className="w-24 h-24 mx-auto mb-1" alt="No HP transactions yet" />
          <p className="text-sm text-muted-foreground">No HP transactions yet</p>
          <p className="text-xs text-muted-foreground mt-1">Order food to start earning Holy Points.</p>
        </div>
      ) : (
        <div className="space-y-1.5 max-h-[420px] overflow-y-auto scrollbar-hide -mx-1 px-1">
          {filtered.map((t) => {
            const positive = (t.amount || 0) > 0;
            const isSpend = t.type === 'spend' || t.type === 'transfer' || t.type === 'decay';
            const credit = positive && !isSpend;
            const { label, Icon } = prettyName(t);
            return (
              <div key={t.id} className="flex items-center gap-3 p-3 rounded-xl bg-card border border-border">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${credit ? 'tone-success' : 'tone-error'}`}>
                  <Icon className={`w-4 h-4 ${credit ? 'text-success' : 'text-destructive'}`} aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-foreground truncate">{label}</div>
                  <div className="text-[10px] text-muted-foreground flex items-center gap-1.5">
                    <span>{TYPE_LABELS[t.type] || 'Holy Points'}</span>
                    <span>· {formatDateTime(t.created_date || t.created_at)}</span>
                  </div>
                </div>
                <div className={`flex items-center gap-1 font-bold text-sm whitespace-nowrap ${credit ? 'text-success' : 'text-destructive'}`}>
                  {credit ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                  {credit ? '+' : ''}{t.amount || 0} HP
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
