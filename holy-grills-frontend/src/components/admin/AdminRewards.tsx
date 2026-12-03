import { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Coins, Gift, TrendingUp, AlertCircle, Check, X, Loader2,
  RefreshCw, ShieldCheck, Flame, Wallet, Receipt, CircleDollarSign,
} from 'lucide-react';
import { watDateKey } from '@/lib/watCalendar';
import { liveApi } from '@/lib/liveApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { formatNaira, formatWalletMoney } from '@/lib/hgUtils';
import {
  Card, Skeleton, EmptyState, SectionTitle, StatTile, Segmented, Pill, body,
} from './ui/AdminKit';
import WalletGrantModal from './WalletGrantModal';
import { msg } from '@/lib/messages';
import AmbassadorRewardPackages from './AmbassadorRewardPackages';
import WalletRewardMetrics from './WalletRewardMetrics';
import { toast } from '@/components/ui/use-toast';

/**
 * Rewards & Performance — one section of the admin panel, not a page of its own.
 *
 * The AdminHeader above this already prints the section name and its
 * description, so this component starts at the controls. Printing the title
 * again was the reason it read as a separate app bolted onto the panel.
 *
 * Two faces:
 *   THE MONTH  — every ambassador's grade, the package behind it, and the one
 *                action that grades and pays together. Fixed-rule rewards issue
 *                themselves; there is nothing here to remember afterwards.
 *   THE MONEY  — what rewards cost. Four figures that must never be added
 *                together: issued, redeemed, still owed, unpublished.
 *
 * Grades are MONTHLY. There is no current tier and no streak: those were
 * withdrawn along with the lifetime milestones that fed them.
 */

// The design system's tone vocabulary, keyed by the grade names in the database.
const TONE: Record<string, 'flame' | 'green' | 'blue' | 'amber' | 'outline'> = {
  exceptional: 'flame',
  strong_impact: 'green',
  active: 'blue',
  starter: 'amber',
  none: 'outline',
};

const thisMonth = () => watDateKey().slice(0, 7);
const naira2 = (v: any) => '₦' + Number(v || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function AdminRewards() {
  const { user } = useHolyGrill();
  const canDecide = ['admin', 'super_admin'].includes(user?.role);
  const [month, setMonth] = useState(thisMonth());
  const [tab, setTab] = useState('month');
  const [walletProposal, setWalletProposal] = useState<any>(null);
  // The provenance list is evidence, not the report: three rows answer "where
  // did this come from", and everything after that is scroll for its own sake.
  const [allEntries, setAllEntries] = useState(false);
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
    const [levelRes, viewRes, ledgerRes, queueRes, itemRes] = await Promise.allSettled([
      liveApi.ambassadors.listLevels(),
      liveApi.ambassadors.monthlyView(month),
      liveApi.admin.rewardLedger({ month }),
      liveApi.admin.teamRewardQueue({ month }),
      liveApi.admin.getFreeSideItemsAdmin(),
    ]);
    if (mine !== version.current) return;
    if (levelRes.status === 'fulfilled') setLevels((levelRes.value as any)?.labels || {});
    setView(viewRes.status === 'fulfilled' ? viewRes.value : null);
    const l = ledgerRes.status === 'fulfilled' ? body(ledgerRes.value) : null;
    setLedger(l);
    setQueue(queueRes.status === 'fulfilled' ? (queueRes.value as any[]) || [] : []);
    const it = itemRes.status === 'fulfilled' ? itemRes.value : [];
    setItems(Array.isArray(it) ? it : []);
    // The roster is the thing this screen is for; if only it failed, say so.
    if (viewRes.status === 'rejected' && ledgerRes.status === 'rejected') setLoadError(true);
    setLoading(false);
  }, [month]);

  useEffect(() => { void load(); return () => { version.current += 1; }; }, [load]);

  const guard = async (key: string, fn: () => Promise<any>, done: string) => {
    if (lock.current) return;
    lock.current = true; setBusy(key);
    try { await fn(); if (month === monthRef.current) { toast({ title: done }); await load(); } }
    catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { lock.current = false; setBusy(null); }
  };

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
        title: `${scored} graded, ${issued} reward${issued === 1 ? '' : 's'} issued`,
        description: issued === 0
          ? 'Nothing new — this month had already been paid, or nothing was earned yet.'
          : 'Awarded by the rules, not by hand.',
      });
      await load();
    } catch (e: any) {
      toast({ title: e.message, variant: 'destructive' });
    } finally { setGrading(false); }
  };

  // What the ledger actually knows: an approved cash proposal is either spent
  // or still owed. `cash_paid` comes from the expenditure row, so this is a
  // reading, not a second record that could drift.
  const paidMarker = (row: any) =>
    row.category === 'wallet_credit' ? msg('FE_TEAM_WALLET_PAID', 'Credited to wallet — no cash handover is due.') : row.cash_paid
      ? 'Cash recorded as paid — it has left the outstanding total.'
      : 'Cash approved but not yet paid — it is still counted as owed. Mark it paid once it is handed over.';

  const settle = (row: any) => {
    const note = window.prompt(
      `Mark ${formatNaira(row.cash_amount)} cash as paid to ${row.name || 'this member'}?\n\n` +
      'This records the handover. It does not move any balance — cash was never a balance.\n\n' +
      'Who handed it over, or any note (kept with your name):', '');
    if (note === null) return;
    void guard(`settle-${row.id}`,
      () => liveApi.admin.markTeamRewardCashPaid(row.id, { note }),
      'Cash marked as paid');
  };

  const decide = (row: any, approve: boolean) => {
    const hasCash = Number(row.cash_amount) > 0;
    // Cash is the one thing here that a screen cannot deliver. Approving it
    // records a commitment — money promised — and the ledger keeps showing it
    // as owed until somebody says it changed hands. So the screen asks, at the
    // moment of approval, rather than telling the admin afterwards that this
    // was their job: an unanswered question is how a promise becomes a number
    // nobody ever closes.
    const paidNow = hasCash && approve
      ? window.confirm(
          `Has the ${formatNaira(row.cash_amount)} cash already been handed over?\n\n` +
          'OK — yes, paid now (recorded as actual spend).\n' +
          'Cancel — not yet (recorded as owed; it stays in the outstanding total).')
      : false;
    const note = window.prompt(
      approve
        ? `Approve ${row.hp_amount} HP, ${row.free_side_credits} credit(s) and ${formatNaira(row.meal_value)} for ${row.name || 'this member'}?` +
          (hasCash
            ? `\n\nCash: ${formatNaira(row.cash_amount)} — ${paidNow ? 'recorded as paid' : 'recorded as still owed'}.`
            : '') +
          `\n\nNote (recorded with your name):`
        : `Decline the reward for ${row.name || 'this member'}?\n\nReason (kept on the record):`,
      '');
    if (note === null) return;
    void guard(`decide-${row.id}`,
      () => approve
        ? liveApi.admin.approveTeamReward(row.id, { note, paid: paidNow })
        : liveApi.admin.declineTeamReward(row.id, { note }),
      approve
        ? (hasCash && !paidNow ? 'Approved — cash recorded as still owed' : 'Reward issued and recorded')
        : 'Proposal declined');
  };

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
      toast({ title: value === null ? 'Cost cleared' : `Saved — ${formatNaira(value)} per side` });
    } catch (e: any) {
      toast({ title: e.message, variant: 'destructive' });
    } finally { setSavingCost(null); }
  };

  const report = ledger?.report || {};
  const categories = report.categories || {};
  const outstanding = ledger?.outstanding || [];
  const uncosted = ledger?.uncosted_items || [];
  const entries = ledger?.entries || [];
  const PREVIEW_ROWS = 3;
  const shownEntries = allEntries ? entries.slice(0, 100) : entries.slice(0, PREVIEW_ROWS);
  const pending = queue.filter(r => r.status === 'proposed');
  const decided = queue.filter(r => r.status !== 'proposed');
  const rows = view?.ambassadors || [];
  const graded = rows.filter((r: any) => r.graded);
  const label = (k: string) => levels[k] || (k || 'none').replace(/_/g, ' ');

  const issuedNaira = Object.keys(categories).length
    ? Object.values(categories).reduce((s: number, c: any) => s + Number(c?.committed_naira || 0), 0)
    : Number(report.committed_naira || 0);
  const spentNaira = Number(report.actual_total_naira ?? report.spend_naira ?? 0);
  const owedNaira = Number(report.unredeemed_commitment_naira || 0);
  const hpRate = Number(ledger?.hp_rate || 0.185);

  return (
    <div className="space-y-4">
      {walletProposal && <WalletGrantModal user={{ id: walletProposal.profile_id, full_name: walletProposal.name }} proposal={walletProposal} onClose={() => setWalletProposal(null)} onDone={() => { void load(); }} />}
      {/* ── Controls ──────────────────────────────────────────────────────
          One card, the way every other section does it: the tab switch and the
          period on the left, the action on the right. Nothing here restates
          what the header above already says. */}
      <Card className="p-3 flex flex-col lg:flex-row gap-2.5 lg:items-center">
        <Segmented
          options={[
            { id: 'month', label: 'This month', icon: TrendingUp },
            { id: 'costs', label: 'What it costs', icon: Coins },
          ]}
          value={tab}
          onChange={setTab}
        />
        <div className="flex items-center gap-2 lg:ml-auto">
          <input
            type="month" value={month} onChange={e => setMonth(e.target.value)}
            aria-label="Programme month"
            className="px-3 py-2 rounded-xl border border-border bg-card text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40" />
          <button onClick={() => void load()} disabled={loading}
            className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-secondary text-secondary-foreground text-xs font-bold hover:bg-primary/10 hover:text-primary active:scale-95 transition shrink-0 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </Card>

      {loadError ? (
        <Card>
          <EmptyState
            icon={AlertCircle}
            title="Rewards data unavailable"
            body="The reward tables could not be read. If the reward SQL has not been applied yet, run migrations/reward-engine/reward-engine-complete.sql first."
            action={
              <button onClick={() => void load()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-white text-xs font-bold active:scale-95 transition">
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </button>
            }
          />
        </Card>
      ) : loading ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
          </div>
          <Skeleton className="h-64" />
        </>
      ) : tab === 'month' ? (
        <>
          {canDecide && <AmbassadorRewardPackages onSaved={() => { void load(); }} />}
          {/* ── The month at a glance ─────────────────────────────────── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Graded', value: <>{graded.length}<span className="text-sm text-muted-foreground">/{rows.length}</span></>,
                sub: `Ambassadors with a score for ${view?.month_name || month}`, icon: Check, iconClass: 'text-success', iconBg: 'bg-success/15' },
              { label: 'Average score', value: view?.average_score != null ? Number(view.average_score).toFixed(1) : '—',
                sub: 'Across everyone graded', icon: Flame, iconClass: 'text-primary', iconBg: 'bg-primary/10' },
              { label: 'Sign-ups', value: view?.totals?.signups ?? 0,
                sub: `${view?.totals?.orders ?? 0} completed orders`, icon: TrendingUp, iconClass: 'text-info', iconBg: 'bg-info/10' },
              { label: 'Awaiting a decision', value: pending.length,
                sub: 'Team proposals not yet approved', icon: ShieldCheck, iconClass: 'text-accent-foreground', iconBg: 'bg-accent/25' },
            ].map((m, i) => (
              <motion.div key={m.label} className="h-full" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04, duration: 0.3 }}>
                <StatTile {...m} />
              </motion.div>
            ))}
          </div>

          {/* ── The roster ─────────────────────────────────────────────── */}
          <Card className="p-5">
            <SectionTitle
              icon={Gift}
              title={`Ambassador grades — ${view?.month_name || month}`}
              sub="A grade describes one month. It is not a rank and does not carry over."
              right={canDecide ? (
                <button onClick={gradeMonth} disabled={grading}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-cta text-white text-xs font-bold shadow-glow active:scale-95 transition disabled:opacity-60 shrink-0">
                  {grading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Flame className="w-3.5 h-3.5" />}
                  Grade &amp; pay
                </button>
              ) : null}
            />

            {rows.length === 0 ? (
              <EmptyState
                icon={Gift}
                title={`No reviews for ${view?.month_name || month}`}
                body="Reviews are created on the Monthly Reviews screen, then graded here."
              />
            ) : (
              <>
                {/* Cards below md. A six-column table at 390px is unreadable. */}
                <div className="space-y-2 md:hidden">
                  {rows.map((r: any) => (
                    <div key={r.ambassador_id} className="rounded-xl border border-border/70 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-sm min-w-0 break-words">{r.name}</span>
                        <Pill tone={TONE[r.level] || 'outline'}>{label(r.level)}</Pill>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                        <div><span className="text-muted-foreground">Score</span>
                          <p className="tabular-nums font-bold">{r.graded ? Number(r.score).toFixed(0) : '—'}</p></div>
                        <div><span className="text-muted-foreground">Sign-ups</span>
                          <p className="tabular-nums font-bold">{r.signups}</p></div>
                        <div><span className="text-muted-foreground">Shares</span>
                          <p className="tabular-nums font-bold">{r.shared_count}/{r.assigned_count}</p></div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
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
                          <td className="py-2.5 pr-3 font-bold text-foreground">{r.name}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {r.graded ? <>{Number(r.score).toFixed(0)}<span className="text-muted-foreground">/100</span></>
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
            {view?.basis && <p className="mt-3 text-[11px] text-muted-foreground">{view.basis}</p>}
          </Card>

          {/* ── Team rewards ───────────────────────────────────────────── */}
          <Card className="p-5">
            <SectionTitle
              icon={ShieldCheck}
              title="Team rewards"
              sub="Prepared from the team workspace KPIs. Nothing is paid until a person approves it."
              right={canDecide ? (
                <button onClick={() => void guard('prepare', () => liveApi.admin.prepareTeamRewards({ month }), 'Team rewards prepared')}
                  disabled={busy === 'prepare'}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-secondary text-secondary-foreground text-xs font-bold hover:bg-primary/10 hover:text-primary active:scale-95 transition shrink-0 disabled:opacity-50">
                  {busy === 'prepare' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  Prepare
                </button>
              ) : null}
            />

            {pending.length === 0 && decided.length === 0 ? (
              <EmptyState icon={ShieldCheck} title="Nothing prepared for this month"
                body="Prepare reads the team workspace and writes proposals. It moves no money." />
            ) : (
              <div className="space-y-2">
                {[...pending, ...decided].map(row => (
                  <div key={row.id} className="rounded-xl border border-border/70 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm break-words">{row.name}</span>
                          <Pill tone={row.status === 'approved' ? 'green' : row.status === 'declined' ? 'outline' : 'amber'}>
                            {row.status}
                          </Pill>
                          {Number(row.cash_amount) > 0 && (
                            <Pill tone="blue"><Wallet className="w-3 h-3" />{row.category === 'wallet_credit' ? msg('FE_AMB_WALLET_CREDIT', 'Wallet credit') : 'cash'}</Pill>
                          )}
                        </div>
                        {row.basis && <p className="mt-0.5 text-[11px] text-muted-foreground break-words">{row.basis}</p>}
                        {/* Zeros are omitted. A cash proposal carries no HP and no
                            credits by design, so printing "0 HP · 0 credit(s)" made a
                            clean money row look like a broken one. */}
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
                          {Number(row.hp_amount) > 0 && <span className="font-bold tabular-nums">{row.hp_amount} HP</span>}
                          {Number(row.free_side_credits) > 0 && <span className="text-muted-foreground tabular-nums">{row.free_side_credits} credit(s)</span>}
                          {Number(row.meal_value) > 0 && <span className="text-muted-foreground tabular-nums whitespace-nowrap">{formatNaira(row.meal_value)} meal</span>}
                          {Number(row.cash_amount) > 0 && <span className="font-bold tabular-nums whitespace-nowrap">{formatWalletMoney(row.cash_amount)} {row.category === 'wallet_credit' ? msg('FE_AMB_WALLET_CREDIT', 'Wallet credit') : 'cash'}</span>}
                        </div>
                        {Number(row.cash_amount) > 0 && row.status === 'approved' && (
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            {paidMarker(row)}
                          </p>
                        )}
                        {row.decision_note && <p className="mt-1 text-[11px] italic text-muted-foreground break-words">“{row.decision_note}”</p>}
                      </div>
                      {row.status === 'approved' && Number(row.cash_amount) > 0
                        && row.category !== 'wallet_credit' && !row.cash_paid && canDecide && (
                        <button onClick={() => settle(row)} disabled={busy === `settle-${row.id}`}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-primary/40 text-primary text-[11px] font-extrabold hover:bg-primary/5 active:scale-95 transition disabled:opacity-60 shrink-0">
                          {busy === `settle-${row.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wallet className="w-3 h-3" />} Mark paid
                        </button>
                      )}
                      {canDecide && row.category === 'cash' && Number(row.cash_amount) > 0 && (row.status === 'proposed' || row.status === 'approved' && !row.cash_paid) && (
                        <button onClick={() => setWalletProposal(row)} className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary shrink-0">{msg('FE_TEAM_PAY_WALLET', 'Pay to wallet')}</button>
                      )}
                      {row.status === 'proposed' && canDecide && (
                        <div className="flex gap-1.5 shrink-0">
                          <button onClick={() => decide(row, true)} disabled={busy === `decide-${row.id}`}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-primary text-white text-[11px] font-extrabold shadow-glow active:scale-95 transition disabled:opacity-60">
                            {busy === `decide-${row.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Approve
                          </button>
                          <button onClick={() => decide(row, false)} disabled={busy === `decide-${row.id}`}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-border text-muted-foreground text-[11px] font-extrabold hover:text-foreground active:scale-95 transition disabled:opacity-60">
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

        </>
      ) : (
        <>
          {/* ── The money, as four separate questions ─────────────────── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Issued this month', value: formatNaira(issuedNaira), sub: 'What the rules granted. A promise, dated.',
                icon: Receipt, iconClass: 'text-primary', iconBg: 'bg-primary/10' },
              { label: 'Redeemed', value: formatNaira(spentNaira), sub: 'Money and stock that genuinely moved.',
                icon: CircleDollarSign, iconClass: 'text-success', iconBg: 'bg-success/15' },
              { label: 'Still owed', value: formatNaira(owedNaira), sub: 'Live liability. A voucher nobody uses costs nothing — until it expires.',
                icon: Wallet, iconClass: 'text-accent-foreground', iconBg: 'bg-accent/25' },
              { label: 'Not yet priced', value: uncosted.length, sub: 'Free sides with no ingredient cost entered.',
                icon: AlertCircle, iconClass: 'text-destructive', iconBg: 'bg-destructive/10' },
            ].map((m, i) => (
              <motion.div key={m.label} className="h-full" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04, duration: 0.3 }}>
                <StatTile {...m} />
              </motion.div>
            ))}
          </div>

          {/* ── The arithmetic, plainly ───────────────────────────────── */}
          <Card className="p-5">
            <SectionTitle icon={Receipt} title="The arithmetic"
              sub="Outstanding is not spend. Issued is not spend either. One line here is money that left the business." />
            <div className="space-y-1.5 text-sm max-w-md">
              <div className="flex justify-between gap-4 border-b border-border/60 py-1.5">
                <span className="text-muted-foreground text-xs font-bold">Issued</span>
                <span className="tabular-nums whitespace-nowrap">{naira2(issuedNaira)}</span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 py-1.5">
                <span className="text-muted-foreground text-xs font-bold">− Still owed</span>
                <span className="tabular-nums whitespace-nowrap">{naira2(owedNaira)}</span>
              </div>
              <div className="flex justify-between gap-4 py-1.5">
                <span className="text-xs font-extrabold text-foreground">= Redeemed</span>
                <span className="tabular-nums whitespace-nowrap font-extrabold text-foreground">{naira2(spentNaira)}</span>
              </div>
            </div>
          </Card>

          {/* ── By category ───────────────────────────────────────────── */}
          <Card className="p-5">
            <SectionTitle icon={Coins} title="By category" sub="Per reward type: issued, redeemed, still owed, and rows nobody has priced." />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3 text-right">Issued</th>
                    <th className="py-2 pr-3 text-right">Redeemed</th>
                    <th className="py-2 pr-3 text-right whitespace-nowrap">Still owed</th>
                    <th className="py-2 text-right">Unpriced</th>
                  </tr>
                </thead>
                <tbody>
                  {['hp', 'free_side', 'meal_discount', 'wallet_credit', 'cash'].map(key => {
                    const c = categories[key] || {};
                    const money = key === 'wallet_credit' ? formatWalletMoney : formatNaira;
                    return (
                      <tr key={key} className="border-b border-border/60 last:border-0">
                        <td className="py-2.5 pr-3 font-bold capitalize text-foreground">{key.replace(/_/g, ' ')}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums whitespace-nowrap text-muted-foreground">{money(c.committed_naira)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums whitespace-nowrap">{money(c.actual_naira)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums whitespace-nowrap">
                          {Number(c.committed_naira || 0) - Number(c.actual_naira || 0) > 0
                            ? money(Number(c.committed_naira || 0) - Number(c.actual_naira || 0))
                            : <span className="text-muted-foreground">—</span>}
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
            <p className="mt-3 text-[11px] text-muted-foreground">
              HP is costed at {naira2(hpRate)} per point. Free sides at ingredient cost only, never menu price.
              Cash is paid by hand and never converts into HP, meal discounts or side credits.
            </p>
          </Card>

          <WalletRewardMetrics value={ledger?.wallet_credit} />

          {/* ── Ingredient costs ──────────────────────────────────────── */}
          <Card className="p-5">
            <SectionTitle icon={Gift} title="Free-side ingredient costs"
              sub="What each side costs to make. One value per side; every redemption after it is priced from this." />
            {items.length === 0 ? (
              <EmptyState icon={Gift} title="No free-side items"
                body="Items are set up under Stores & teams, then costed here." />
            ) : (
              <>
                <div className="space-y-2 md:hidden">
                  {items.map((it: any) => {
                    const draft = costDraft[it.id];
                    return (
                      <div key={it.id} className="rounded-xl border border-border/70 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-sm min-w-0 break-words">{it.name}</span>
                          {it.ingredient_cost == null
                            ? <Pill tone="red">not costed</Pill>
                            : <span className="tabular-nums whitespace-nowrap text-xs shrink-0 font-bold">{formatNaira(it.ingredient_cost)}</span>}
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <input type="number" min="0" step="0.01" inputMode="decimal"
                            value={draft ?? (it.ingredient_cost == null ? '' : String(it.ingredient_cost))}
                            onChange={e => setCostDraft(d => ({ ...d, [it.id]: e.target.value }))}
                            placeholder="Ingredient cost"
                            className="flex-1 min-w-0 rounded-xl border border-border bg-card px-2.5 py-1.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                            aria-label={`Ingredient cost for ${it.name}`} />
                          <button onClick={() => void saveCost(it)} disabled={savingCost === it.id || draft === undefined}
                            className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-40 active:scale-95 transition">
                            {savingCost === it.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Save'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                        <th className="py-2 pr-3">Side</th>
                        <th className="py-2 pr-3 text-right whitespace-nowrap">Current cost</th>
                        <th className="py-2 text-right">Set ingredient cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it: any) => {
                        const draft = costDraft[it.id];
                        return (
                          <tr key={it.id} className="border-b border-border/60 last:border-0">
                            <td className="py-2.5 pr-3 font-bold text-foreground">{it.name}</td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">
                              {it.ingredient_cost == null ? <Pill tone="red">not costed</Pill>
                                : <span className="tabular-nums whitespace-nowrap">{formatNaira(it.ingredient_cost)}</span>}
                            </td>
                            <td className="py-2.5">
                              <div className="flex items-center justify-end gap-2">
                                <input type="number" min="0" step="0.01" inputMode="decimal"
                                  value={draft ?? (it.ingredient_cost == null ? '' : String(it.ingredient_cost))}
                                  onChange={e => setCostDraft(d => ({ ...d, [it.id]: e.target.value }))}
                                  placeholder="—"
                                  className="w-28 rounded-xl border border-border bg-card px-2.5 py-1.5 text-sm text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                                  aria-label={`Ingredient cost for ${it.name}`} />
                                <button onClick={() => void saveCost(it)} disabled={savingCost === it.id || draft === undefined}
                                  className="rounded-full bg-primary px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-40 active:scale-95 transition">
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
            <p className="mt-3 text-[11px] text-muted-foreground">
              Blank means nobody has costed this side yet. The ledger reports it as a gap rather than counting it as free —
              an uncosted side is unknown, not cheap.
            </p>
          </Card>

          {/* ── Provenance ────────────────────────────────────────────── */}
          <Card className="p-5">
            <SectionTitle icon={Receipt} title="Where each cost came from"
              sub="Every line names its origin, the record behind it and the basis it was priced on."
              right={entries.length > PREVIEW_ROWS ? (
                <button onClick={() => setAllEntries(v => !v)}
                  aria-expanded={allEntries}
                  className="rounded-full border border-border px-3 py-1.5 text-[11px] font-extrabold text-muted-foreground hover:text-foreground active:scale-95 transition shrink-0">
                  {allEntries ? 'Show less' : `See all ${entries.length}`}
                </button>
              ) : null} />
            {entries.length === 0 ? (
              <EmptyState icon={Receipt} title={`No ledger rows for ${month}`}
                body="Rows appear as rewards are issued and redeemed." />
            ) : (
              <>
                <div className="space-y-2 md:hidden">
                  {(allEntries ? entries.slice(0, 40) : shownEntries).map((e: any) => (
                    <div key={e.id} className="rounded-xl border border-border/70 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-sm capitalize break-words">{String(e.category || '').replace(/_/g, ' ')}</span>
                        <span className="tabular-nums whitespace-nowrap text-xs font-bold shrink-0">{formatNaira(e.amount_naira)}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground break-words">
                        {e.origin || '—'} · {e.basis || '—'}{e.reference_table ? ` · ${e.reference_table}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3">Origin</th>
                        <th className="py-2 pr-3">Basis</th>
                        <th className="py-2 pr-3">Record</th>
                        <th className="py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownEntries.map((e: any) => (
                        <tr key={e.id} className="border-b border-border/60 last:border-0">
                          <td className="py-2 pr-3 capitalize font-bold text-foreground">{String(e.category || '').replace(/_/g, ' ')}</td>
                          <td className="py-2 pr-3 text-muted-foreground">{e.origin || '—'}</td>
                          <td className="py-2 pr-3 text-muted-foreground">{e.basis || '—'}</td>
                          <td className="py-2 pr-3 text-[11px] text-muted-foreground">
                            {e.reference_table ? `${e.reference_table}${e.reference_id ? ' · ' + String(e.reference_id).slice(0, 8) : ''}` : '—'}
                          </td>
                          <td className="py-2 text-right tabular-nums whitespace-nowrap">{formatNaira(e.amount_naira)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          {/* ── Gaps ─────────────────────────────────────────────────── */}
          {(outstanding.length > 0 || uncosted.length > 0) && (
            <Card className="p-5">
              <SectionTitle icon={AlertCircle} title="Needs attention" sub="Handed out and not yet used, and sides nobody has priced." />
              {uncosted.length > 0 && (
                <div className="rounded-xl border border-accent/40 bg-accent/10 p-3">
                  <p className="text-sm font-bold break-words">{uncosted.length} free side(s) have no ingredient cost</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground break-words">
                    Until they are costed, the free-side figure understates what the programme really costs.
                    {' '}{uncosted.slice(0, 6).map((i: any) => i.name).join(', ')}{uncosted.length > 6 ? '…' : ''}
                  </p>
                </div>
              )}
              {outstanding.length > 0 && (
                <div className="mt-3">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">Handed out, not yet used</p>
                  <ul className="mt-1.5 space-y-1">
                    {outstanding.slice(0, 12).map((o: any) => (
                      <li key={`${o.kind}-${o.reference_id}`} className="flex justify-between gap-3 border-b border-border/50 py-1 last:border-0 text-[11px]">
                        <span className="capitalize text-muted-foreground break-words">{o.kind.replace(/_/g, ' ')} · {o.label || '—'}</span>
                        <span className="tabular-nums whitespace-nowrap shrink-0">{o.units} unit(s){Number(o.committed_naira) > 0 && ` · ${formatNaira(o.committed_naira)}`}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
