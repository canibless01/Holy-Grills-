import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Coins, Gift, TrendingUp, AlertTriangle, Check, X, ArrowRight, Loader2,
  RefreshCw, Lock, Unlock, ShieldCheck, Flame,
} from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { Card, SectionHeader, Pill } from './AdminShared';
import StaffPanelSkeleton from '@/components/skeletons/StaffPanelSkeleton';
import { toast } from '@/components/ui/use-toast';

/**
 * The reward engine's two faces, on one screen:
 *
 *   THE LADDER  — who is on which tier, why, and where it is about to move.
 *                 Read-only by default; a manual hold is possible but it is an
 *                 override, so it asks for a reason and says so afterwards.
 *
 *   THE MONEY   — what rewards cost, what is only promised, what is awaiting a
 *                 decision, and what nobody has collected. Commitments are
 *                 never shown as spend: a ₦2,000 voucher nobody uses costs ₦0.
 */
const naira = (v: any) => '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 });
const thisMonth = () => new Date().toISOString().slice(0, 7);

// The design system's own pill vocabulary — no invented tone names.
type PillTone = 'flame' | 'cocoa' | 'green' | 'amber' | 'red' | 'outline' | 'blue';
const TONE: Record<string, PillTone> = {
  strong_impact: 'green',
  solid_impact: 'blue',
  growing_impact: 'amber',
  needs_support: 'red',
};

export default function AdminRewards() {
  const { user } = useHolyGrill();
  const canDecide = ['admin', 'super_admin'].includes(user?.role);
  const [month, setMonth] = useState(thisMonth());
  const [tab, setTab] = useState<'ladder' | 'costs'>('ladder');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [tiers, setTiers] = useState<any[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [ledger, setLedger] = useState<any>(null);
  const [queue, setQueue] = useState<any[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  const version = useRef(0);
  const monthRef = useRef(month);
  monthRef.current = month;

  const load = useCallback(async () => {
    const mine = ++version.current;
    setLoading(true); setLoadError(false);
    try {
      const [tierRes, ledgerRes, queueRes] = await Promise.all([
        liveApi.ambassadors.listTiers().catch(() => ({ tiers: [], labels: {} })),
        liveApi.admin.rewardLedger({ month }).catch(() => null),
        liveApi.admin.teamRewardQueue({ month }).catch(() => []),
      ]);
      if (mine !== version.current) return;
      setTiers(tierRes?.tiers || []);
      setLabels(tierRes?.labels || {});
      setLedger(ledgerRes);
      setQueue(queueRes || []);
    } catch (e: any) {
      if (mine === version.current) { setLoadError(true); toast({ title: e.message, variant: 'destructive' }); }
    } finally {
      if (mine === version.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => { void load(); return () => { version.current += 1; }; }, [load]);

  const guard = async (key: string, fn: () => Promise<any>, done: string) => {
    if (lock.current) return;
    lock.current = true; setBusy(key);
    try { await fn(); if (month === monthRef.current) { toast({ title: done }); await load(); } }
    catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { lock.current = false; setBusy(null); }
  };

  const evaluate = () => guard('evaluate', () => liveApi.ambassadors.evaluateTiers(month), 'Month evaluated');
  const prepare = () => guard('prepare', () => liveApi.admin.prepareTeamRewards({ month }), 'Team rewards prepared');

  const holdTier = (row: any) => {
    const next = window.prompt(
      `Hold ${row.profile?.full_name || 'this ambassador'} at a tier manually? The ladder will keep measuring but will not move them until released.\n\nType the tier: needs_support, growing_impact, solid_impact or strong_impact`,
      row.tier);
    if (!next) return;
    const note = window.prompt('Reason for the override (recorded against your name):', '');
    if (note === null) return;
    void guard(`hold-${row.profile_id}`, () => liveApi.ambassadors.setTier(row.profile_id, { tier: next.trim(), note }), 'Tier held');
  };

  const release = (row: any) => {
    if (!window.confirm(`Return ${row.profile?.full_name || 'this ambassador'} to automatic evaluation?`)) return;
    void guard(`release-${row.profile_id}`, () => liveApi.ambassadors.releaseTier(row.profile_id), 'Returned to the ladder');
  };

  const decide = (row: any, approve: boolean) => {
    const label = row.name || 'this member';
    const note = window.prompt(
      approve ? `Approve ${row.hp_amount} HP, ${row.free_side_credits} credit(s) and ${naira(row.meal_value)} for ${label}?\n\nNote (recorded with your name):`
              : `Decline the reward for ${label}?\n\nReason (kept on the record):`,
      '');
    if (note === null) return;
    void guard(`decide-${row.id}`,
      () => approve
        ? liveApi.admin.approveTeamReward(row.id, { note })
        : liveApi.admin.declineTeamReward(row.id, { note }),
      approve ? 'Reward issued and recorded' : 'Proposal declined');
  };

  if (loading) return <StaffPanelSkeleton />;

  const report = ledger?.report || {};
  const categories = report.categories || {};
  const outstanding = ledger?.outstanding || [];
  const uncosted = ledger?.uncosted_items || [];
  const pending = queue.filter(r => r.status === 'proposed');
  const decided = queue.filter(r => r.status !== 'proposed');

  return (
    <div className="space-y-6">
      <SectionHeader
        title={<span className="flex items-center gap-2"><Gift className="w-5 h-5 text-primary" /> Rewards &amp; Performance</span>}
        action={
          <div className="flex items-center gap-2">
            <input type="month" value={month} onChange={e => setMonth(e.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm" aria-label="Month" />
            <button onClick={() => void load()} className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted inline-flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        }
      />

      <div className="flex gap-1 rounded-xl bg-muted p-1 w-fit">
        {([['ladder', 'The ladder', TrendingUp], ['costs', 'What it costs', Coins]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition ${tab === id ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {loadError && (
        <Card className="border-destructive/40">
          <div className="flex items-start gap-3 text-sm">
            <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
            <p>This screen could not load. If the reward SQL has not been applied yet this is expected — run
              <code className="mx-1 rounded bg-muted px-1">migrations/reward-engine/reward-engine-complete.sql</code> first.</p>
          </div>
        </Card>
      )}

      {tab === 'ladder' && (
        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg">Ambassador ladder</h3>
                <p className="text-sm text-muted-foreground">
                  A tier describes measured performance. It never grants anything — money always needs a person.
                  Two matching months before a tier moves.
                </p>
              </div>
              {canDecide && (
                <button onClick={evaluate} disabled={busy === 'evaluate'}
                  className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-60 inline-flex items-center gap-1.5">
                  {busy === 'evaluate' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Flame className="w-3.5 h-3.5" />}
                  Evaluate {month}
                </button>
              )}
            </div>

            {tiers.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">
                No ambassador has been scored yet. Evaluate the month to start the ladder.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="py-2 pr-3">Ambassador</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Tier</th>
                      <th className="py-2 pr-3">Watching</th>
                      <th className="py-2 pr-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tiers.map(row => (
                      <tr key={row.profile_id} className="border-b border-border/60 last:border-0">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{row.profile?.full_name || row.profile_id.slice(0, 8)}</div>
                          {row.manual_tier && (
                            <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" /> held by an admin
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{Number(row.score || 0).toFixed(0)}<span className="text-muted-foreground">/100</span></td>
                        <td className="py-2.5 pr-3"><Pill tone={TONE[row.tier] || 'outline'}>{labels[row.tier] || row.tier}</Pill></td>
                        <td className="py-2.5 pr-3 text-muted-foreground">
                          {row.streak > 0
                            ? <span className="inline-flex items-center gap-1 text-xs"><ArrowRight className="w-3 h-3" />{row.streak} month(s) toward {labels[row.streak_tier] || row.streak_tier}</span>
                            : <span className="text-xs">—</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {canDecide && (row.manual_tier
                            ? <button onClick={() => release(row)} className="text-xs text-primary hover:underline inline-flex items-center gap-1"><Unlock className="w-3 h-3" /> Release</button>
                            : <button onClick={() => holdTier(row)} className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"><Lock className="w-3 h-3" /> Hold</button>)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg">Team rewards</h3>
                <p className="text-sm text-muted-foreground">
                  Prepared automatically from the team workspace. Nothing is paid until somebody approves it here.
                </p>
              </div>
              {canDecide && (
                <button onClick={prepare} disabled={busy === 'prepare'}
                  className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-60 inline-flex items-center gap-1.5">
                  {busy === 'prepare' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  Prepare {month}
                </button>
              )}
            </div>

            {pending.length === 0 && decided.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">Nothing prepared for this month yet.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {[...pending, ...decided].map(row => (
                  <div key={row.id} className="rounded-xl border border-border/70 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{row.name}</span>
                          <Pill tone={row.status === 'approved' ? 'green' : row.status === 'declined' ? 'outline' : 'amber'}>
                            {row.status}
                          </Pill>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{row.basis}</p>
                        <p className="mt-1.5 text-sm">
                          <span className="font-medium">{row.hp_amount} HP</span>
                          <span className="text-muted-foreground"> · {row.free_side_credits} credit(s)</span>
                          {Number(row.meal_value) > 0 && <span className="text-muted-foreground"> · {naira(row.meal_value)} meal</span>}
                        </p>
                        {row.decision_note && <p className="mt-1 text-xs italic text-muted-foreground">“{row.decision_note}”</p>}
                      </div>
                      {row.status === 'proposed' && canDecide && (
                        <div className="flex gap-2">
                          <button onClick={() => decide(row, true)} disabled={busy === `decide-${row.id}`}
                            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60 inline-flex items-center gap-1">
                            {busy === `decide-${row.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Approve
                          </button>
                          <button onClick={() => decide(row, false)} disabled={busy === `decide-${row.id}`}
                            className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-60 inline-flex items-center gap-1">
                            <X className="w-3 h-3" /> Decline
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'costs' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Actually spent</p>
              <p className="mt-1 font-display text-2xl">{naira(report.spend_naira ?? report.actual_total_naira)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Money and stock that genuinely moved.</p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Promised, not yet used</p>
              <p className="mt-1 font-display text-2xl">{naira(report.unredeemed_commitment_naira)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                A voucher nobody redeems costs ₦0. This is <strong>not</strong> spend.
              </p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Awaiting a decision</p>
              <p className="mt-1 font-display text-2xl">{pending.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Team reward proposals with no approval yet.</p>
            </Card>
          </div>

          <Card>
            <h3 className="font-display text-lg">By category</h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3 text-right">Promised</th>
                    <th className="py-2 pr-3 text-right">Spent</th>
                    <th className="py-2 text-right">Uncosted</th>
                  </tr>
                </thead>
                <tbody>
                  {['hp', 'free_side', 'meal_discount'].map(key => {
                    const c = categories[key] || {};
                    return (
                      <tr key={key} className="border-b border-border/60 last:border-0">
                        <td className="py-2.5 pr-3 capitalize">{key.replace('_', ' ')}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">{naira(c.committed_naira)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{naira(c.actual_naira)}</td>
                        <td className="py-2.5 text-right tabular-nums">
                          {Number(c.uncosted_rows || 0) > 0
                            ? <Pill tone="amber">{c.uncosted_rows}</Pill>
                            : <span className="text-muted-foreground">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              HP is costed at {naira(ledger?.hp_rate || 0.185)} per point. Free sides at ingredient cost only.
            </p>
          </Card>

          {(outstanding.length > 0 || uncosted.length > 0) && (
            <Card>
              <h3 className="font-display text-lg flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" /> Needs attention
              </h3>
              {uncosted.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                  <p className="text-sm font-medium">{uncosted.length} free side(s) have no ingredient cost</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Until they are costed, the free-side figure understates what the programme really costs.
                    {' '}{uncosted.slice(0, 6).map((i: any) => i.name).join(', ')}{uncosted.length > 6 ? '…' : ''}
                  </p>
                </div>
              )}
              {outstanding.length > 0 && (
                <div className="mt-3">
                  <p className="text-sm font-medium">Handed out and not yet used</p>
                  <ul className="mt-2 space-y-1 text-sm">
                    {outstanding.slice(0, 12).map((o: any) => (
                      <li key={`${o.kind}-${o.reference_id}`} className="flex justify-between gap-3 border-b border-border/50 py-1 last:border-0">
                        <span className="capitalize text-muted-foreground">{o.kind.replace('_', ' ')} · {o.label || '—'}</span>
                        <span className="tabular-nums">{o.units} unit(s){Number(o.committed_naira) > 0 && ` · ${naira(o.committed_naira)}`}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
