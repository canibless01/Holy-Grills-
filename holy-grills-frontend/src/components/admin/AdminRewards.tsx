import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Coins, Gift, TrendingUp, AlertTriangle, Check, X, ArrowRight, Loader2,
  RefreshCw, ShieldCheck, Flame, Wallet, Receipt, Info,
} from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { Card, SectionHeader, Pill } from './AdminShared';
import StaffPanelSkeleton from '@/components/skeletons/StaffPanelSkeleton';
import { toast } from '@/components/ui/use-toast';

/**
 * Rewards & Performance — the whole platform, not one ambassador.
 *
 * Two faces, one screen:
 *
 *   THE MONTH   — every ambassador's grade for the month, the package that
 *                 grade is worth, and the button that grades and pays in one
 *                 step. Fixed-rule rewards issue themselves; there is nothing
 *                 here to remember to do afterwards.
 *
 *   THE MONEY   — what rewards cost. Four figures that must never be added
 *                 together: what was issued, what was redeemed, what is still
 *                 owed, and what was actually spent. A ₦2,000 voucher nobody
 *                 uses costs ₦0 — but it is still a liability until it expires.
 *
 * Grades are MONTHLY. There is no current tier, no ladder and no streak: those
 * were withdrawn, along with the lifetime milestones that fed them.
 */
const naira = (v: any) => '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 });
const thisMonth = () => new Date().toISOString().slice(0, 7);

// The design system's own pill vocabulary — no invented tone names.
type PillTone = 'flame' | 'cocoa' | 'green' | 'amber' | 'red' | 'outline' | 'blue';
const TONE: Record<string, PillTone> = {
  exceptional: 'flame',
  strong_impact: 'green',
  active: 'blue',
  starter: 'amber',
  none: 'outline',
};

const LEVEL_ORDER = ['exceptional', 'strong_impact', 'active', 'starter', 'none'];

export default function AdminRewards() {
  const { user } = useHolyGrill();
  const canDecide = ['admin', 'super_admin'].includes(user?.role);
  const [month, setMonth] = useState(thisMonth());
  const [tab, setTab] = useState<'month' | 'costs'>('month');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [levels, setLevels] = useState<Record<string, string>>({});
  const [view, setView] = useState<any>(null);
  const [ledger, setLedger] = useState<any>(null);
  const [queue, setQueue] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [costDraft, setCostDraft] = useState<Record<string, string>>({});
  const [savingCost, setSavingCost] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);
  const lock = useRef(false);
  const version = useRef(0);
  const monthRef = useRef(month);
  monthRef.current = month;

  const load = useCallback(async () => {
    const mine = ++version.current;
    setLoading(true); setLoadError(false);
    try {
      const [levelRes, viewRes, ledgerRes, queueRes, itemRes] = await Promise.all([
        liveApi.ambassadors.listLevels().catch(() => ({ labels: {} })),
        liveApi.ambassadors.monthlyView(month).catch(() => null),
        liveApi.admin.rewardLedger({ month }).catch(() => null),
        liveApi.admin.teamRewardQueue({ month }).catch(() => []),
        liveApi.admin.getFreeSideItemsAdmin().catch(() => []),
      ]);
      if (mine !== version.current) return;
      setLevels(levelRes?.labels || {});
      setView(viewRes);
      setLedger(ledgerRes);
      setQueue(queueRes || []);
      setItems(Array.isArray(itemRes) ? itemRes : []);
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

  /**
   * Grade the month AND pay it.
   *
   * One button, because these are one decision. The rewards it grants are
   * fixed-rule: the package for each grade, plus the recorded video milestone.
   * Recognition is still a separate, named act. Safe to press twice — a second
   * run pays nobody twice.
   */
  const gradeMonth = async () => {
    if (!window.confirm(
      `Grade ${month} and issue the standard rewards?\n\n` +
      `Every active ambassador's score is measured, their grade set, and their package granted ` +
      `automatically. A second run will not pay anybody twice.`)) return;
    setGrading(true);
    try {
      const res = await liveApi.ambassadors.gradeMonth(month);
      const scored = res?.grading?.graded ?? 0;
      const issued = res?.grading?.issued ?? 0;
      toast({
        title: `${scored} ambassador(s) graded, ${issued} reward(s) issued`,
        description: issued === 0
          ? 'Nothing new to issue — this month had already been paid, or nothing had been earned yet.'
          : 'Awarded by the rules, not by hand. Nobody can forget a package this way.',
      });
      await load();
    } catch (e: any) {
      toast({ title: e.message, variant: 'destructive' });
    } finally {
      setGrading(false);
    }
  };

  const prepare = () => guard('prepare', () => liveApi.admin.prepareTeamRewards({ month }), 'Team rewards prepared');

  const decide = (row: any, approve: boolean) => {
    const label = row.name || 'this member';
    const hasCash = Number(row.cash_amount) > 0;
    const note = window.prompt(
      approve
        ? `Approve ${row.hp_amount} HP, ${row.free_side_credits} credit(s) and ${naira(row.meal_value)} for ${label}?` +
          (hasCash ? `\n\nPlus ${naira(row.cash_amount)} in cash, which is paid by hand after this.` : '') +
          `\n\nNote (recorded with your name):`
        : `Decline the reward for ${label}?\n\nReason (kept on the record):`,
      '');
    if (note === null) return;
    void guard(`decide-${row.id}`,
      () => approve
        ? liveApi.admin.approveTeamReward(row.id, { note })
        : liveApi.admin.declineTeamReward(row.id, { note }),
      approve ? 'Reward issued and recorded' : 'Proposal declined');
  };

  /**
   * Save one side's ingredient cost.
   *
   * One value per side, entered here and kept on the item. When a credit is
   * redeemed the ledger reads this saved figure - it is never re-derived from
   * the menu, so a price change tomorrow cannot rewrite what last month cost.
   * Blank clears it back to "not yet costed", which the report shows as a gap
   * rather than a reassuring zero.
   */
  const saveCost = async (item: any) => {
    const raw = costDraft[item.id];
    if (raw === undefined) return;
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      toast({ title: 'Enter a cost in naira, or leave it blank', variant: 'destructive' });
      return;
    }
    setSavingCost(item.id);
    try {
      await liveApi.admin.updateFreeSideItem(item.id, { ingredient_cost: value });
      setItems(rows => rows.map(r => (r.id === item.id ? { ...r, ingredient_cost: value } : r)));
      setCostDraft(d => { const next = { ...d }; delete next[item.id]; return next; });
      toast({ title: value === null ? 'Cost cleared' : `Ingredient cost saved — ${naira(value)}` });
    } catch (e: any) {
      toast({ title: e.message, variant: 'destructive' });
    } finally {
      setSavingCost(null);
    }
  };

  if (loading) return <StaffPanelSkeleton />;

  const report = ledger?.report || {};
  const categories = report.categories || {};
  const outstanding = ledger?.outstanding || [];
  const uncosted = ledger?.uncosted_items || [];
  const entries = ledger?.entries || [];
  const pending = queue.filter(r => r.status === 'proposed');
  const decided = queue.filter(r => r.status !== 'proposed');
  const rows = view?.ambassadors || [];
  const graded = rows.filter((r: any) => r.graded);
  const label = (k: string) => levels[k] || k.replace('_', ' ');

  // Issued vs redeemed vs outstanding vs spent. Four numbers that answer four
  // different questions, and that must never be collapsed into one "total".
  const issuedNaira = categories && Object.keys(categories).length
    ? Object.values(categories).reduce((s: number, c: any) => s + Number(c.committed_naira || 0), 0)
    : Number(report.committed_naira || 0);
  const spentNaira = Number(report.actual_total_naira ?? report.spend_naira ?? 0);
  const outstandingNaira = Number(report.unredeemed_commitment_naira || 0);

  return (
    <div className="space-y-6">
      <SectionHeader
        title={<span className="flex items-center gap-2"><Gift className="w-5 h-5 text-primary" /> Rewards &amp; Performance</span>}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <input type="month" value={month} onChange={e => setMonth(e.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm" aria-label="Month" />
            <button onClick={() => void load()} className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted inline-flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1 w-fit">
        {([['month', 'This month', TrendingUp], ['costs', 'What it costs', Coins]] as const).map(([id, text, Icon]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition ${tab === id ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
            <Icon className="w-4 h-4" /> {text}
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

      {tab === 'month' && (
        <div className="space-y-6">
          {/* ── The month at a glance ─────────────────────────────────── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 items-start">
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Graded</p>
              <p className="mt-1 font-display text-2xl tabular-nums">
                {graded.length}<span className="text-base text-muted-foreground">/{rows.length}</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Ambassadors with a score for {month}.</p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Average score</p>
              <p className="mt-1 font-display text-2xl tabular-nums">
                {view?.average_score != null ? Number(view.average_score).toFixed(1) : '—'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Across everyone graded this month.</p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Sign-ups</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{view?.totals?.signups ?? 0}</p>
              <p className="mt-1 text-xs text-muted-foreground">{view?.totals?.orders ?? 0} completed orders.</p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Awaiting a decision</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{pending.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Team proposals nobody has approved.</p>
            </Card>
          </div>

          {/* ── The month's roster ────────────────────────────────────── */}
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-lg">Ambassador grades — {view?.month_name || month}</h3>
                <p className="text-sm text-muted-foreground max-w-2xl">
                  A grade describes one month. It is not a rank and it does not carry over.
                  Grading also issues the standard package, so an ambassador's rewards appear
                  the moment their month is measured.
                </p>
              </div>
              {canDecide && (
                <button onClick={gradeMonth} disabled={grading}
                  className="rounded-full bg-gradient-cta px-4 py-2 text-sm font-medium text-white disabled:opacity-60 inline-flex items-center gap-1.5 shrink-0">
                  {grading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
                  Grade &amp; pay {month}
                </button>
              )}
            </div>

            {rows.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">
                No ambassador has a review for {month} yet. Reviews are created from the
                Monthly Reviews screen, then graded here.
              </p>
            ) : (
              <>
                {/* Cards below md: a five-column table at 390px is unreadable. */}
                <div className="mt-4 space-y-2 md:hidden">
                  {rows.map((r: any) => (
                    <div key={r.ambassador_id} className="rounded-xl border border-border/70 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium min-w-0 break-words">{r.name}</span>
                        <Pill tone={TONE[r.level] || 'outline'}>{label(r.level)}</Pill>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div><span className="text-muted-foreground">Score</span>
                          <p className="tabular-nums font-medium">{r.graded ? Number(r.score).toFixed(0) : '—'}</p></div>
                        <div><span className="text-muted-foreground">Sign-ups</span>
                          <p className="tabular-nums font-medium">{r.signups}</p></div>
                        <div><span className="text-muted-foreground">Shares</span>
                          <p className="tabular-nums font-medium">{r.shared_count}/{r.assigned_count}</p></div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="py-2 pr-3">Ambassador</th>
                        <th className="py-2 pr-3 text-right">Score</th>
                        <th className="py-2 pr-3">Grade</th>
                        <th className="py-2 pr-3 text-right">Sign-ups</th>
                        <th className="py-2 pr-3 text-right">Orders</th>
                        <th className="py-2 text-right">Shares</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r: any) => (
                        <tr key={r.ambassador_id} className="border-b border-border/60 last:border-0">
                          <td className="py-2.5 pr-3 font-medium">{r.name}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {r.graded
                              ? <>{Number(r.score).toFixed(0)}<span className="text-muted-foreground">/100</span></>
                              : <span className="text-muted-foreground">not graded</span>}
                          </td>
                          <td className="py-2.5 pr-3"><Pill tone={TONE[r.level] || 'outline'}>{label(r.level)}</Pill></td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">{r.signups}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">{r.orders}</td>
                          <td className="py-2.5 text-right tabular-nums">{r.shared_count}/{r.assigned_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className="mt-3 text-xs text-muted-foreground">{view?.basis}</p>
          </Card>

          {/* ── Team rewards ──────────────────────────────────────────── */}
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-lg">Team rewards</h3>
                <p className="text-sm text-muted-foreground max-w-2xl">
                  Prepared from the team workspace's own KPIs. Nothing is paid until somebody here approves it,
                  and cash is separate from HP, meal discounts and side credits — it never converts into them.
                </p>
              </div>
              {canDecide && (
                <button onClick={prepare} disabled={busy === 'prepare'}
                  className="rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60 inline-flex items-center gap-1.5 shrink-0">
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
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium break-words">{row.name}</span>
                          <Pill tone={row.status === 'approved' ? 'green' : row.status === 'declined' ? 'outline' : 'amber'}>
                            {row.status}
                          </Pill>
                          {Number(row.cash_amount) > 0 && (
                            <Pill tone="blue"><Wallet className="w-3 h-3 mr-1" />cash</Pill>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground break-words">{row.basis}</p>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                          <span className="font-medium">{row.hp_amount} HP</span>
                          <span className="text-muted-foreground">{row.free_side_credits} credit(s)</span>
                          {Number(row.meal_value) > 0 && <span className="text-muted-foreground">{naira(row.meal_value)} meal</span>}
                          {Number(row.cash_amount) > 0 && (
                            <span className="font-medium text-foreground">{naira(row.cash_amount)} cash</span>
                          )}
                        </div>
                        {Number(row.cash_amount) > 0 && row.status === 'approved' && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Cash is handed over in person, not by this screen.
                          </p>
                        )}
                        {row.decision_note && <p className="mt-1 text-xs italic text-muted-foreground break-words">“{row.decision_note}”</p>}
                      </div>
                      {row.status === 'proposed' && canDecide && (
                        <div className="flex gap-2 shrink-0">
                          <button onClick={() => decide(row, true)} disabled={busy === `decide-${row.id}`}
                            className="rounded-full bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground disabled:opacity-60 inline-flex items-center gap-1">
                            {busy === `decide-${row.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Approve
                          </button>
                          <button onClick={() => decide(row, false)} disabled={busy === `decide-${row.id}`}
                            className="rounded-full border border-border px-3 py-1.5 text-[11px] font-bold hover:bg-muted disabled:opacity-60 inline-flex items-center gap-1">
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

          {/* ── Where the grades come from ────────────────────────────── */}
          <Card>
            <h3 className="font-display text-lg">How a grade becomes money</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-start">
              {LEVEL_ORDER.filter(l => l !== 'none').map(lv => (
                <div key={lv} className="rounded-xl border border-border/70 p-3">
                  <Pill tone={TONE[lv] || 'outline'}>{label(lv)}</Pill>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {lv === 'starter' && '250 HP · 1 free side · ₦500 meal'}
                    {lv === 'active' && '500 HP · 2 free sides · ₦1,000 meal'}
                    {lv === 'strong_impact' && '1,000 HP · 2 free sides · ₦1,500 meal'}
                    {lv === 'exceptional' && '1,500 HP · 3 free sides · ₦2,000 meal'}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
              <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <p>
                A grade of <span className="font-medium text-foreground">No standard reward</span> (0–19) still records the
                score and the grade. It issues no package — but an admin may still grant appreciation by hand, with a reason.
                Package amounts live in the settings rulebook, so they can change without a deploy.
              </p>
            </div>
          </Card>
        </div>
      )}

      {tab === 'costs' && (
        <div className="space-y-6">
          {/* ── Four figures, four different questions ────────────────── */}
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4 items-start">
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Issued this month</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{naira(issuedNaira)}</p>
              <p className="mt-1 text-xs text-muted-foreground">What the rules granted. A promise, dated.</p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Redeemed</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{naira(spentNaira)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Money and stock that genuinely moved.</p>
            </Card>
            <Card>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Still owed</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{naira(outstandingNaira)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Live liability. A voucher nobody uses costs ₦0 — but it is owed until it expires.
              </p>
            </Card>
            <Card className={uncosted.length > 0 ? 'border-amber-500/40' : ''}>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Not yet priced</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{uncosted.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Free sides with no ingredient cost entered.</p>
            </Card>
          </div>

          {/* ── The arithmetic, shown honestly ────────────────────────── */}
          <Card>
            <h3 className="font-display text-lg flex items-center gap-2"><Receipt className="w-4 h-4 text-primary" /> The arithmetic</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Outstanding is not spend. Issued is not spend either. Only the middle line is money that left the business.
            </p>
            <div className="mt-3 space-y-1.5 text-sm max-w-md">
              <div className="flex justify-between gap-4 border-b border-border/50 py-1.5">
                <span className="text-muted-foreground">Issued</span>
                <span className="tabular-nums">{naira(issuedNaira)}</span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/50 py-1.5">
                <span className="text-muted-foreground">− Still owed</span>
                <span className="tabular-nums">{naira(outstandingNaira)}</span>
              </div>
              <div className="flex justify-between gap-4 py-1.5 font-medium">
                <span>= Redeemed</span>
                <span className="tabular-nums">{naira(spentNaira)}</span>
              </div>
            </div>
          </Card>

          {/* ── By category, with provenance ──────────────────────────── */}
          <Card>
            <h3 className="font-display text-lg">By category</h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3 text-right">Issued</th>
                    <th className="py-2 pr-3 text-right">Redeemed</th>
                    <th className="py-2 pr-3 text-right">Still owed</th>
                    <th className="py-2 text-right">Unpriced</th>
                  </tr>
                </thead>
                <tbody>
                  {['hp', 'free_side', 'meal_discount', 'cash'].map(key => {
                    const c = categories[key] || {};
                    const has = c.committed_naira != null || c.actual_naira != null;
                    return (
                      <tr key={key} className="border-b border-border/60 last:border-0">
                        <td className="py-2.5 pr-3 capitalize">{key.replace('_', ' ')}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">{naira(c.committed_naira)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{naira(c.actual_naira)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {has ? naira(Number(c.committed_naira || 0) - Number(c.actual_naira || 0)) : '—'}
                        </td>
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
              HP is costed at {naira(ledger?.hp_rate || 0.185)} per point. Free sides at ingredient cost only — never menu price.
              Cash is paid by hand and never converts into HP, meal discounts or side credits.
            </p>
          </Card>

          {/* ── Provenance: every cost says where it came from ────────── */}
          <Card>
            <h3 className="font-display text-lg">Where each cost came from</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Every line names its origin, the record behind it, and the basis it was priced on.
              A cost nobody can trace is a cost nobody can defend.
            </p>
            {entries.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No ledger rows for {month}.</p>
            ) : (
              <>
                <div className="mt-3 space-y-2 md:hidden">
                  {entries.slice(0, 40).map((e: any) => (
                    <div key={e.id} className="rounded-xl border border-border/70 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium capitalize break-words">{String(e.category || '').replace('_', ' ')}</span>
                        <span className="tabular-nums shrink-0">{naira(e.amount_naira)}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground break-words">
                        {e.origin || '—'} · {e.basis || '—'}
                        {e.reference_table ? ` · ${e.reference_table}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3">Origin</th>
                        <th className="py-2 pr-3">Basis</th>
                        <th className="py-2 pr-3">Record</th>
                        <th className="py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.slice(0, 100).map((e: any) => (
                        <tr key={e.id} className="border-b border-border/60 last:border-0">
                          <td className="py-2 pr-3 capitalize">{String(e.category || '').replace('_', ' ')}</td>
                          <td className="py-2 pr-3 text-muted-foreground">{e.origin || '—'}</td>
                          <td className="py-2 pr-3 text-muted-foreground">{e.basis || '—'}</td>
                          <td className="py-2 pr-3 text-xs text-muted-foreground">
                            {e.reference_table ? `${e.reference_table}${e.reference_id ? ' · ' + String(e.reference_id).slice(0, 8) : ''}` : '—'}
                          </td>
                          <td className="py-2 text-right tabular-nums">{naira(e.amount_naira)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          {/* ── Ingredient costs: the one place a side is priced ──────── */}
          <Card>
            <h3 className="font-display text-lg">Free-side ingredient costs</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              What each side costs to make — not what it sells for. One value per side, kept on the item.
              Entered here once; every redemption after that is priced from it, so last month's figure
              cannot change when a price moves.
            </p>
            {items.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No free-side items are set up yet.</p>
            ) : (
              <>
                <div className="mt-4 space-y-2 md:hidden">
                  {items.map((it: any) => {
                    const draft = costDraft[it.id];
                    return (
                      <div key={it.id} className="rounded-xl border border-border/70 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium min-w-0 break-words">{it.name}</span>
                          {it.ingredient_cost == null
                            ? <Pill tone="amber">not priced</Pill>
                            : <span className="tabular-nums text-sm shrink-0">{naira(it.ingredient_cost)}</span>}
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            type="number" min="0" step="0.01" inputMode="decimal"
                            value={draft ?? (it.ingredient_cost == null ? '' : String(it.ingredient_cost))}
                            onChange={e => setCostDraft(d => ({ ...d, [it.id]: e.target.value }))}
                            placeholder="Ingredient cost"
                            className="flex-1 min-w-0 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                            aria-label={`Ingredient cost for ${it.name}`} />
                          <button onClick={() => void saveCost(it)} disabled={savingCost === it.id || draft === undefined}
                            className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground disabled:opacity-40">
                            {savingCost === it.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Save'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="py-2 pr-3">Side</th>
                        <th className="py-2 pr-3 text-right">Current cost</th>
                        <th className="py-2 text-right">Set ingredient cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it: any) => {
                        const draft = costDraft[it.id];
                        return (
                          <tr key={it.id} className="border-b border-border/60 last:border-0">
                            <td className="py-2.5 pr-3 font-medium">{it.name}</td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">
                              {it.ingredient_cost == null
                                ? <Pill tone="amber">not priced</Pill>
                                : naira(it.ingredient_cost)}
                            </td>
                            <td className="py-2.5">
                              <div className="flex items-center justify-end gap-2">
                                <input
                                  type="number" min="0" step="0.01" inputMode="decimal"
                                  value={draft ?? (it.ingredient_cost == null ? '' : String(it.ingredient_cost))}
                                  onChange={e => setCostDraft(d => ({ ...d, [it.id]: e.target.value }))}
                                  placeholder="—"
                                  className="w-28 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-right tabular-nums"
                                  aria-label={`Ingredient cost for ${it.name}`} />
                                <button onClick={() => void saveCost(it)} disabled={savingCost === it.id || draft === undefined}
                                  className="rounded-full bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground disabled:opacity-40">
                                  {savingCost === it.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Save'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Blank means nobody has costed this side yet. The ledger reports it as a gap instead of
              counting it as free — an uncosted side is unknown, not cheap.
            </p>
          </Card>

          {/* ── Gaps ──────────────────────────────────────────────────── */}
          {(outstanding.length > 0 || uncosted.length > 0) && (
            <Card>
              <h3 className="font-display text-lg flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" /> Needs attention
              </h3>
              {uncosted.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                  <p className="text-sm font-medium break-words">{uncosted.length} free side(s) have no ingredient cost</p>
                  <p className="mt-0.5 text-xs text-muted-foreground break-words">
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
                        <span className="capitalize text-muted-foreground break-words">{o.kind.replace('_', ' ')} · {o.label || '—'}</span>
                        <span className="tabular-nums shrink-0">{o.units} unit(s){Number(o.committed_naira) > 0 && ` · ${naira(o.committed_naira)}`}</span>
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
