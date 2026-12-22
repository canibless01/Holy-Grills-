import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Check, Globe2, Gift, TrendingUp, ArrowUpRight } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { formatNaira } from '@/lib/hgUtils';
import { msg } from '@/lib/messages';

/**
 * Student-dashboard card for users carrying the Campus Ambassador tag.
 *
 * Renders nothing for everyone else, and only ever shows the signed-in user's
 * own programme data (the endpoint and RLS both enforce ownership).
 *
 * It stops at this month. The perks table that used to sit at the bottom listed
 * what every perk pays, which is programme copy, not this ambassador's own
 * numbers; the card now ends at their own monthly metric row.
 */
export default function AmbassadorProgrammeCard() {
  const [data, setData] = useState<any | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    liveApi.ambassadors.myProgramme()
      .then((d) => { if (active && d?.is_ambassador) setData(d); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!data) return null;

  const copy = () => {
    if (!data.tracking_link) return;
    navigator.clipboard.writeText(data.tracking_link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const month = data.month_activity || {};
  const discounts = data.meal_discounts || [];
  const reached = Array.isArray(data.milestones) ? data.milestones.filter((m: any) => m.reached) : [];

  return (
    <section className="overflow-hidden rounded-3xl bg-gradient-dark text-white shadow-card">
      <div className="relative px-4 pt-4">
        <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-primary/40 blur-2xl" aria-hidden="true" />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-accent">
              <Globe2 className="h-3 w-3" aria-hidden="true" />
              {msg('FE_AMBASSADOR_CARD_TITLE', 'Campus Ambassador')}
            </div>
            <h3 className="mt-1 font-heading text-lg font-extrabold leading-tight">Your programme</h3>
          </div>
          <span className="shrink-0 rounded-full bg-white/12 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white/80">{data.month}</span>
        </div>

        {/* This month leads: it is the number that moves. */}
        <div className="relative mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-white/10 p-3 text-center">
          <div>
            <div className="font-heading text-xl font-extrabold tabular-nums">{month.signups ?? 0}</div>
            <div className="text-[9px] font-bold uppercase tracking-wide text-white/60">{msg('FE_ADMIN_AMBASSADOR_SIGNUPS', 'Signups')}</div>
          </div>
          <div className="border-x border-white/15">
            <div className="font-heading text-xl font-extrabold tabular-nums">{month.orders ?? 0}</div>
            <div className="text-[9px] font-bold uppercase tracking-wide text-white/60">{msg('FE_ADMIN_AMBASSADOR_ORDERS', 'Referred orders').split(' ')[0]} orders</div>
          </div>
          <div>
            <div className="font-heading text-xl font-extrabold tabular-nums">{month.shared_count ?? 0}</div>
            <div className="text-[9px] font-bold uppercase tracking-wide text-white/60">shares · {month.completion_rate ?? 0}%</div>
          </div>
        </div>

        <div className="relative mt-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-white/50">
          <TrendingUp className="h-3 w-3" aria-hidden="true" />
          {msg('FE_AMBASSADOR_MONTH_ACTIVITY', 'This month')}
        </div>
      </div>

      <div className="mt-4 space-y-2.5 bg-card p-4 text-foreground">
        <button
          type="button"
          onClick={copy}
          className="flex w-full items-center gap-2 rounded-2xl border border-border bg-gradient-to-r from-primary/[0.07] to-transparent px-3 py-2.5 text-left transition-colors hover:border-primary/40"
        >
          <span className="min-w-0 flex-1 truncate text-xs text-foreground">{data.tracking_link}</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-extrabold text-primary">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? msg('FE_AMBASSADOR_LINK_COPIED', 'Tracking link copied') : msg('FE_AMBASSADOR_COPY_LINK', 'Copy link')}
          </span>
        </button>

        <div className="grid grid-cols-3 gap-2 text-center">
          <MiniStat label={msg('FE_AMBASSADOR_STAT_SIGNUPS', 'Attributed signups')} value={data.lifetime?.total_signups ?? 0} />
          <MiniStat label={msg('FE_AMBASSADOR_STAT_ORDERS', 'Completed referred orders')} value={data.lifetime?.total_orders ?? 0} />
          <MiniStat label={msg('FE_AMBASSADOR_STAT_REFERRAL_HP', 'HP from referrals')} value={data.referral_hp_earned ?? 0} />
        </div>

        {reached.length > 0 && (
          <div className="space-y-1 rounded-2xl border border-success/25 bg-success/[0.07] p-2.5">
            <div className="text-[9px] font-extrabold uppercase tracking-wide text-success">
              {msg('FE_AMBASSADOR_MILESTONE_PROGRESS', 'Milestone progress')}
            </div>
            {reached.slice(0, 3).map((m: any) => (
              <div key={m.milestone.id} className="flex justify-between gap-2 text-[11px]">
                <span className="truncate text-foreground">{m.milestone.metric} ≥ {m.milestone.threshold}</span>
                <span className="shrink-0 font-bold text-success">{m.claim?.status?.replace('_', ' ') || 'reached'}</span>
              </div>
            ))}
          </div>
        )}

        {discounts.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">
              <Gift className="h-3 w-3" aria-hidden="true" />{msg('FE_AMBASSADOR_MEAL_DISCOUNTS', 'Your meal discounts')}
            </div>
            {discounts.map((d: any) => (
              <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-gradient-to-r from-accent/[0.08] to-transparent p-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-bold">{d.code} · {formatNaira(d.max_meal_value)}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {d.uses_remaining}/{d.uses_total} {msg('FE_ADMIN_AMBASSADOR_GRANT_USES', 'Number of uses').toLowerCase()} ·{' '}
                    {msg('FE_AMBASSADOR_DISCOUNT_EXPIRES', 'Expires')} {String(d.expires_at).slice(0, 10)}
                  </div>
                </div>
                <span className={`shrink-0 text-[10px] font-extrabold uppercase ${
                  d.status === 'active' ? 'text-success' : d.status === 'expired' ? 'text-muted-foreground' : 'text-primary'}`}>
                  {d.status === 'active' ? 'active'
                    : d.status === 'expired' ? msg('FE_AMBASSADOR_DISCOUNT_EXPIRED', 'Expired')
                    : msg('FE_AMBASSADOR_DISCOUNT_REDEEMED', 'Redeemed')}
                </span>
              </div>
            ))}
          </div>
        )}

        <Link to="/referrals" className="flex items-center justify-center gap-1 rounded-full border border-border py-2 text-[11px] font-bold text-primary">
          Share your link and earn <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function MiniStat({ label, value }: { label: string; value: any }) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/40 px-1 py-2">
      <div className="font-heading text-base font-extrabold tabular-nums">{value}</div>
      <div className="text-[8px] font-bold uppercase leading-tight tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}
