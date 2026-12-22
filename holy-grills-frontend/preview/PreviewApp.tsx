import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, BadgeCheck, BarChart3,
  CalendarDays, Check, CircleDollarSign, ClipboardCheck, Coins, Download,
  Flame, Gift, LayoutGrid, MessageSquare, Pencil, Receipt, Search, Share2,
  RefreshCw, Sparkles, Trophy, Users, Video, Wallet, X,
} from 'lucide-react';
import {
  Card, Pill, SectionTitle, Segmented, StatTile, EmptyState,
} from '@/components/admin/ui/AdminKit';
import AdminLayout from '@/components/admin/AdminLayout';
import AdminRewards from '@/components/admin/AdminRewards';
import AdminAmbassadorReviews from '@/components/admin/AdminAmbassadorReviews';
import AdminAmbassadorPromo from '@/components/admin/AdminAmbassadorPromo';
import { ADMIN_SECTIONS } from '@/lib/adminSections';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';
import {
  AMBASSADORS, BANDS, COST_REPORT, GRANT_FEED, HP_RATE, MONTH, MONTH_NAME, MONTH_ROWS,
  PACKAGE_TABLE, REDEMPTIONS, SCORE_MODEL, SIDES, TEAM_KPIS, TEAM_MEMBERS, TEAM_PROPOSAL,
  VIDEO_STEPS, WEEK_END, WEEK_REPORT, WEEK_ROWS, WEEK_START, label, monthlyShareText, scoreParts,
} from './fixtures';

type Tone = 'flame' | 'cocoa' | 'green' | 'amber' | 'red' | 'outline' | 'blue';
const TONE: Record<string, Tone> = {
  exceptional: 'green', strong_impact: 'blue', active: 'amber', starter: 'cocoa', none: 'outline',
};
const naira = (v: number) =>
  '₦' + Number(v || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));

/* ── The five sections the sidebar exposes ──────────────────────────────── */
type SectionId = 'ambassadorreviews' | 'ambassadorpromo' | 'performance' | 'settings';

/**
 * These ids are the REAL sidebar ids from src/lib/adminSections.ts, so the
 * sidebar highlights the section you are actually looking at:
 *
 *   ambassadorreviews → Ambassador Programme → Monthly Reviews
 *   ambassadorpromo   → Ambassador Programme → Promo Distribution  (carries D)
 *   performance       → HP & Rewards         → Rewards & Performance (A, F, G)
 *   settings          → Config               → Settings            (decision 1)
 */
/** Human label for a real section id, from the real section list. */
function labelOf(id: string) {
  return ADMIN_SECTIONS.find(s => s.id === id)?.label || 'Rewards';
}

const GROUP_OF: Record<SectionId, string> = {
  ambassadorreviews: 'Ambassador Programme',
  ambassadorpromo: 'Ambassador Programme',
  performance: 'HP & Rewards',
  settings: 'Config',
};

/**
 * The real sidebar keeps one group open at a time, closed by default. When a
 * section is chosen from outside the sidebar (deep link, preview hash) its
 * group has to be opened or the active item stays hidden.
 */
function openGroupFor(id: SectionId) {
  const label = GROUP_OF[id];
  if (!label) return;
  requestAnimationFrame(() => {
    const header = [...document.querySelectorAll('aside button')].find(
      b => b.textContent?.trim().toLowerCase() === label.toLowerCase(),
    ) as HTMLButtonElement | undefined;
    if (!header) return;
    // The chevron rotates 90° when the group is open — read it, don't guess.
    const isOpen = !!header.querySelector('svg')?.classList.contains('rotate-90');
    if (!isOpen) header.click();
  });
}

const TITLES: Record<SectionId, { title: string; subtitle: string }> = {
  ambassadorreviews: { title: 'Monthly Reviews', subtitle: `${MONTH_NAME} ${MONTH.slice(0, 4)} · Ambassador performance` },
  ambassadorpromo: { title: 'Promo Distribution', subtitle: 'Promos, and the weekly and monthly reports' },
  performance: { title: 'Rewards & Performance', subtitle: 'Issued, spent and outstanding · students, team and ambassadors' },
  settings: { title: 'Settings', subtitle: 'Reward rules · fixed, never calculated by hand' },
};

export default function PreviewApp({ initialTab = 'ambassadorreviews' }: { initialTab?: SectionId }) {
  // The real sidebar offers every admin section; this preview renders four.
  // Selecting another one shows a short note instead of crashing — the sidebar
  // must never be a dead end just because the preview is smaller than the app.
  const known = (id: string): id is SectionId => (Object.keys(TITLES) as SectionId[]).includes(id as SectionId);

  const [active, setActive] = useState<SectionId>(() => {
    const fromHash = (typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '');
    return known(fromHash) ? fromHash : initialTab;
  });
  const [otherId, setOtherId] = useState<string | null>(null);

  // The hash IS the section, so a reviewer can link straight to one.
  const select = (id: string) => {
    if (!known(id)) { setOtherId(id); return; }
    setOtherId(null);
    setActive(id);
    if (typeof window === 'undefined') return;
    window.history.replaceState(null, '', `#${id}`);
    // The real sidebar collapses every group except the active one. A section
    // chosen from outside the sidebar therefore has to open its own group, or
    // the highlight sits inside a closed drawer. Clicking the group header is
    // how that already works — no sidebar change needed.
    openGroupFor(id);
  };

  // The sidebar collapses inactive groups. On first paint the active section
  // must be visible, or the screen has no visible highlight.
  useEffect(() => { openGroupFor(active); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AdminLayout
      active={active}
      onSelect={(id: string) => select(id)}
      onNavigate={() => {}}
      title={otherId ? labelOf(otherId) : TITLES[active].title}
      subtitle={otherId ? 'Not part of this preview' : TITLES[active].subtitle}
      onSignOut={() => {}}
    >
      <div className="space-y-4">
        <PreviewBanner />
        {otherId && <NotInPreview id={otherId} onBack={() => select('ambassadorreviews')} />}
        {/* THE REAL SCREENS.

            These are the shipping components, not preview reproductions. The
            preview-only Vite plugin replaces `apiClient` with a fixture
            transport, so `liveApi` runs unchanged and these screens go through
            their real loading, empty and error states. A layout bug here is the
            bug that ships — which is the whole point of looking at it. */}
        {!otherId && active === 'ambassadorreviews' && <AdminAmbassadorReviews />}
        {!otherId && active === 'ambassadorpromo' && <AdminAmbassadorPromo />}
        {!otherId && active === 'performance' && <AdminRewards />}
        {!otherId && active === 'settings' && <SettingsSection />}
      </div>
    </AdminLayout>
  );
}

/* A thin, honest strip — this is a preview, not the live panel. */
function PreviewBanner() {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-secondary/60 px-3 py-2">
      <Pill tone="amber"><BarChart3 className="h-3 w-3" /> Preview</Pill>
      <span className="text-[11px] font-semibold text-muted-foreground">
        Sample data on the shipping components. Monthly Reviews, Promo Distribution and
        Rewards &amp; Performance are the real screens; Settings is a description of the rules.
      </span>
      <span className="ml-auto hidden text-[11px] font-bold text-muted-foreground sm:inline">
        {MONTH} · FUTA
      </span>
    </div>
  );
}

/* ── 1. Monthly reviews ─────────────────────────────────────────────────── */

function ReviewsSection() {
  const [selected, setSelected] = useState(AMBASSADORS[0].profile_id);
  const [query, setQuery] = useState('');
  const person = AMBASSADORS.find(a => a.profile_id === selected) || AMBASSADORS[0];

  const rows = MONTH_ROWS.filter(r =>
    !query || r.name.toLowerCase().includes(query.toLowerCase()) || r.full_name.toLowerCase().includes(query.toLowerCase()),
  );

  const totalHp = AMBASSADORS.reduce((s, a) => s + a.package.hp + a.video.hp, 0);
  const graded = AMBASSADORS.filter(a => a.level !== 'none').length;
  const eligible = AMBASSADORS.filter(a => a.score >= 80).length;

  return (
    <>
      {/* KPI strip — the numbers an admin checks first */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Users} label="Active ambassadors" value={AMBASSADORS.length} sub={`${MONTH_NAME} · all campuses`} />
        <StatTile icon={Gift} label="Packages auto-issued" value={graded} sub="Fixed rule · no click" iconClass="text-success" iconBg="bg-success/15" />
        <StatTile icon={Trophy} label="Exceptional" value={eligible} sub="80+ this month" iconClass="text-accent-foreground" iconBg="bg-accent/25" />
        <StatTile icon={Coins} label="HP granted" value={totalHp.toLocaleString()} sub={`₦${(totalHp * HP_RATE).toFixed(2)} liability`} iconClass="text-primary" iconBg="bg-primary/10" />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* The league table */}
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <SectionTitle icon={ClipboardCheck} title={`${MONTH} — every ambassador`} sub="Each row is one month. Nothing carries over." />
            <div className="ml-auto flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Find ambassador"
                  aria-label="Find ambassador"
                  className="w-40 rounded-full border border-border bg-card py-1.5 pl-8 pr-3 text-xs font-semibold placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none sm:w-52"
                />
              </div>
              <Pill tone="outline">{rows.length}</Pill>
            </div>
          </div>

          {/* Phones get cards, not a squeezed table. Same data, same order. */}
          <div className="divide-y divide-border md:hidden">
            {rows.map(r => {
              const a = AMBASSADORS.find(x => x.profile_id === r.ambassador_id)!;
              const on = r.ambassador_id === selected;
              return (
                <button key={r.ambassador_id} onClick={() => setSelected(r.ambassador_id)}
                  className={`block w-full px-4 py-3 text-left transition-colors ${on ? 'bg-primary/5' : ''}`}>
                  <div className="flex items-center gap-2">
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[10px] font-extrabold ${
                      on ? 'bg-primary text-white' : 'bg-secondary'}`}>
                      {r.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold leading-tight">{r.full_name}</div>
                      <div className="mt-0.5"><Pill tone={TONE[r.level]}>{r.level_label}</Pill></div>
                    </div>
                    <div className="ml-auto text-right">
                      <div className="font-heading text-lg font-extrabold leading-none">{r.score}</div>
                      <div className="text-[9px] font-bold uppercase text-muted-foreground">score</div>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1.5 text-center">
                    {[
                      ['Sign-ups', r.signups],
                      ['Orders', r.orders],
                      ['Shares', `${r.shared_count}/${r.assigned_count}`],
                      ['Videos', r.videos || '—'],
                    ].map(([k, v]) => (
                      <div key={String(k)} className="rounded-lg bg-secondary/50 py-1">
                        <div className="text-[11px] font-extrabold tabular-nums">{v}</div>
                        <div className="text-[8px] font-bold uppercase text-muted-foreground">{k}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-muted-foreground">Package</span>
                    <span className="font-bold">
                      {a.package.hp
                        ? `${short(a.package.hp)} HP · ${a.package.free_sides} sides · ${naira(a.package.meal_discount)}`
                        : 'none'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2">Ambassador</th>
                  <th className="px-2 py-2 text-right">Sign-ups</th>
                  <th className="px-2 py-2 text-right">Orders</th>
                  <th className="px-2 py-2 text-right">Shares</th>
                  <th className="px-2 py-2 text-right">Videos</th>
                  <th className="px-2 py-2">Score</th>
                  <th className="px-4 py-2 text-right">Package</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const a = AMBASSADORS.find(x => x.profile_id === r.ambassador_id)!;
                  const on = r.ambassador_id === selected;
                  return (
                    <tr
                      key={r.ambassador_id}
                      onClick={() => setSelected(r.ambassador_id)}
                      className={`cursor-pointer border-b border-border/60 transition-colors last:border-0 ${
                        on ? 'bg-primary/5' : 'hover:bg-secondary/50'}`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className={`h-7 w-7 shrink-0 rounded-full text-[10px] font-extrabold leading-7 text-center ${
                            on ? 'bg-primary text-white' : 'bg-secondary text-foreground'}`}>
                            {r.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate font-bold leading-tight">{r.full_name}</div>
                            <div className="mt-0.5"><Pill tone={TONE[r.level]}>{r.level_label}</Pill></div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold">{r.signups}</td>
                      <td className="px-2 py-2.5 text-right font-semibold">{r.orders}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        <b>{r.shared_count}</b>
                        <span className="text-muted-foreground">/{r.assigned_count}</span>
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {r.videos ? <span className="inline-flex items-center gap-1 font-semibold"><Video className="h-3 w-3" />{r.videos}</span>
                          : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-secondary">
                            <div className={`h-full rounded-full ${r.score >= 80 ? 'bg-success' : r.score >= 60 ? 'bg-info' : r.score >= 40 ? 'bg-accent' : 'bg-muted-foreground/40'}`}
                              style={{ width: `${r.score}%` }} />
                          </div>
                          <b className="text-sm tabular-nums">{r.score}</b>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {a.package.hp
                          ? <span className="whitespace-nowrap text-xs font-bold">{short(a.package.hp)} HP · {a.package.free_sides} · {naira(a.package.meal_discount)}</span>
                          : <Pill tone="outline">none</Pill>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rows.length === 0 && <EmptyState icon={Search} title="No ambassador matches" body="Try a different name." />}

          <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
            <Pill tone="green"><BadgeCheck className="h-3 w-3" /> Issued automatically</Pill>
            <span className="text-[11px] text-muted-foreground">
              The package grants itself once the month is graded. Exceptional activity is added beside it, never inside the score.
            </span>
          </div>
        </Card>

        {/* The selected ambassador — score anatomy + what it pays */}
        <div className="space-y-4">
          <Card className="p-4">
            <div className="mb-3 flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-sm font-extrabold text-white">
                {person.nickname.slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate font-heading text-sm font-extrabold">{person.full_name}</div>
                <div className="text-[11px] font-semibold text-muted-foreground">{person.campus} · {MONTH_NAME}</div>
              </div>
              <div className="ml-auto text-right">
                <div className="font-heading text-2xl font-extrabold leading-none tabular-nums">{person.score}</div>
                <div className="text-[10px] font-bold uppercase text-muted-foreground">/ 100</div>
              </div>
            </div>

            <div className="space-y-2.5">
              {scoreParts(person).map(p => (
                <div key={p.key}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-[11px]">
                    <span className="font-bold">{p.title}</span>
                    <span className="tabular-nums text-muted-foreground">
                      <b className="text-foreground">{Math.round(p.points)}</b> / {p.weight}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary">
                    <motion.div
                      key={`${person.profile_id}-${p.key}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, (p.points / p.weight) * 100)}%` }}
                      transition={{ duration: 0.5, ease: 'easeOut' }}
                      className={`h-full rounded-full ${p.key === 'orders' ? 'bg-success' : p.key === 'signups' ? 'bg-info' : 'bg-accent'}`}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-1">
              {BANDS.map(b => (
                <Pill key={b.level} tone={b.level === person.level ? TONE[b.level] : 'outline'}>
                  {b.min}–{b.max} {label(b.level).replace('No standard reward', 'None')}
                </Pill>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <SectionTitle icon={Gift} title="What this grade pays" right={<Pill tone={TONE[person.level]}>{label(person.level)}</Pill>} />
            <div className="grid grid-cols-3 gap-2">
              {[
                { k: 'HP', v: person.package.hp ? person.package.hp.toLocaleString() : '—' },
                { k: 'Free sides', v: person.package.free_sides || '—' },
                { k: 'Meal off', v: person.package.meal_discount ? naira(person.package.meal_discount) : '—' },
              ].map(t => (
                <div key={t.k} className="rounded-xl border border-border bg-secondary/40 px-2.5 py-2">
                  <div className="text-[9px] font-extrabold uppercase tracking-wide text-muted-foreground">{t.k}</div>
                  <div className="truncate font-heading text-sm font-extrabold">{t.v}</div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {person.level === 'none'
                ? 'Below the Starter line: no standard package. An admin may still grant appreciation by hand.'
                : 'Granted automatically when the month was graded. The admin does not calculate it.'}
            </p>
          </Card>

          <Card className="p-4">
            <SectionTitle icon={Sparkles} title="Exceptional activity" right={<Pill tone="outline">stacks</Pill>} />
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-secondary/40 px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 font-semibold"><Video className="h-3.5 w-3.5 text-muted-foreground" /> Videos verified</span>
                <b>{person.video.videos || '—'}</b>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-secondary/40 px-2.5 py-1.5">
                <span className="font-semibold">Video reward</span>
                <b>{person.video.hp ? `${person.video.hp.toLocaleString()} HP` : '—'}</b>
              </div>
              {person.recognitions.length
                ? person.recognitions.map(r => (
                    <div key={r.label} className="flex items-center justify-between gap-2 rounded-lg bg-accent/15 px-2.5 py-1.5">
                      <span className="flex min-w-0 items-center gap-1.5 font-semibold"><Trophy className="h-3.5 w-3.5 shrink-0 text-accent-foreground" /><span className="truncate">{r.label}</span></span>
                      <b className="whitespace-nowrap">{r.hp_awarded.toLocaleString()} HP</b>
                    </div>
                  ))
                : <div className="rounded-lg border border-dashed border-border px-2.5 py-2 text-center text-[11px] text-muted-foreground">No recognition this month</div>}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              A video never raises the score. A good videographer must not outrank somebody who did the job.
            </p>
          </Card>
        </div>
      </div>

      {/* How rewards arrive — three lanes, side by side */}
      <div className="grid gap-3 md:grid-cols-3">
        {[
          { icon: BadgeCheck, tone: 'bg-success/15 text-success', title: 'Automatic', body: 'Monthly package and video milestones. Calculated and granted; recorded in the ledger against the month.' },
          { icon: Trophy, tone: 'bg-accent/25 text-accent-foreground', title: 'A person decides', body: 'Best Creative, Outstanding Contribution — the admin picks the recipient, the value is prefilled from settings.' },
          { icon: Pencil, tone: 'bg-info/10 text-info', title: 'A person adjusts', body: 'Any amount can be changed, but the change needs a reason and is recorded against the admin.' },
        ].map(l => (
          <Card key={l.title} className="p-4">
            <div className={`mb-2 grid h-8 w-8 place-items-center rounded-xl ${l.tone}`}><l.icon className="h-4 w-4" /></div>
            <div className="text-sm font-extrabold">{l.title}</div>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{l.body}</p>
          </Card>
        ))}
      </div>
    </>
  );
}

/* ── 2. Weekly + monthly reports, and the WhatsApp message ──────────────── */

function ReportSection() {
  const [view, setView] = useState<'week' | 'month'>('month');
  const [who, setWho] = useState(AMBASSADORS[0].profile_id);
  const [draft, setDraft] = useState<string | null>(null);
  const person = AMBASSADORS.find(a => a.profile_id === who) || AMBASSADORS[0];

  const generated = view === 'week' ? WEEK_REPORT.share_text : monthlyShareText(person);
  // Editing resets when the selection changes under it — never send August to Ada.
  const text = draft ?? generated;
  const rows = view === 'week' ? WEEK_ROWS : MONTH_ROWS;
  const totals = useMemo(() => ({
    signups: rows.reduce((s, r) => s + r.signups, 0),
    orders: rows.reduce((s, r) => s + r.orders, 0),
    shared: rows.reduce((s, r) => s + r.shared_count, 0),
    assigned: rows.reduce((s, r) => s + r.assigned_count, 0),
  }), [rows]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={CalendarDays} label={view === 'week' ? 'Week' : 'Month'} value={view === 'week' ? 'W48' : MONTH} sub={view === 'week' ? `${WEEK_START} → ${WEEK_END}` : `${MONTH_NAME} measured whole`} />
        <StatTile icon={Users} label="Sign-ups" value={totals.signups} sub="attributed" iconClass="text-info" iconBg="bg-info/10" />
        <StatTile icon={Check} label="Delivered orders" value={totals.orders} sub="net of refunds" iconClass="text-success" iconBg="bg-success/15" />
        <StatTile icon={Share2} label="Shares" value={`${totals.shared}/${totals.assigned}`} sub={`${Math.round((totals.shared / Math.max(1, totals.assigned)) * 100)}% of assignments`} iconClass="text-accent-foreground" iconBg="bg-accent/25" />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <SectionTitle icon={BarChart3} title="Ambassador contribution" sub={view === 'week' ? 'The week just gone, as it has always been reported.' : 'Monthly records — not weekly rows added up.'} />
          <div className="ml-auto">
            <Segmented
              value={view}
              onChange={id => { setView(id as 'week' | 'month'); setDraft(null); }}
              options={[{ id: 'week', label: 'Weekly' }, { id: 'month', label: 'Monthly' }]}
            />
          </div>
        </div>

        {/* Cards on phones — a 520px table can only shrink, not fit. */}
        <div className="divide-y divide-border md:hidden">
          {view === 'week'
            ? WEEK_ROWS.map(r => (
                <div key={r.ambassador_id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{r.name}</span>
                    <span className="text-[11px] font-bold">{naira(r.retained_order_value)}</span>
                  </div>
                  <div className="mt-1 flex gap-3 text-[10px] text-muted-foreground">
                    <span>{r.signups} sign-ups</span>
                    <span>{r.orders} orders</span>
                    <span>{r.shared_count}/{r.assigned_count} shares</span>
                  </div>
                </div>
              ))
            : MONTH_ROWS.map(r => (
                <button key={r.ambassador_id} onClick={() => { setWho(r.ambassador_id); setDraft(null); }}
                  className={`block w-full px-4 py-2.5 text-left transition-colors ${r.ambassador_id === who ? 'bg-primary/5' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{r.name}</span>
                    <span className="flex items-center gap-1.5">
                      <b className="text-sm tabular-nums">{r.score}</b>
                      <Pill tone={TONE[r.level]}>{r.level_label}</Pill>
                    </span>
                  </div>
                  <div className="mt-1 flex gap-3 text-[10px] text-muted-foreground">
                    <span>{r.signups} sign-ups</span>
                    <span>{r.orders} orders</span>
                    <span>{r.shared_count}/{r.assigned_count} shares</span>
                    <span>{r.videos || 0} videos</span>
                  </div>
                </button>
              ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2">Ambassador</th>
                <th className="px-2 py-2 text-right">Sign-ups</th>
                <th className="px-2 py-2 text-right">Orders</th>
                <th className="px-2 py-2 text-right">Shares</th>
                {view === 'month' && <th className="px-2 py-2 text-right">Videos</th>}
                {view === 'month' && <th className="px-2 py-2 text-right">Score</th>}
                <th className="px-4 py-2 text-right">{view === 'month' ? 'Level' : 'Retained'}</th>
              </tr>
            </thead>
            <tbody>
              {view === 'week'
                ? WEEK_ROWS.map(r => (
                    <tr key={r.ambassador_id} className="border-b border-border/60 last:border-0">
                      <td className="px-4 py-2.5 font-bold">{r.name}</td>
                      <td className="px-2 py-2.5 text-right font-semibold">{r.signups}</td>
                      <td className="px-2 py-2.5 text-right font-semibold">{r.orders}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right"><b>{r.shared_count}</b><span className="text-muted-foreground">/{r.assigned_count}</span></td>
                      <td className="px-4 py-2.5 text-right font-semibold">{naira(r.retained_order_value)}</td>
                    </tr>
                  ))
                : MONTH_ROWS.map(r => (
                    <tr key={r.ambassador_id} onClick={() => { setWho(r.ambassador_id); setDraft(null); }}
                      className={`cursor-pointer border-b border-border/60 transition-colors last:border-0 ${r.ambassador_id === who ? 'bg-primary/5' : 'hover:bg-secondary/50'}`}>
                      <td className="px-4 py-2.5 font-bold">{r.name}</td>
                      <td className="px-2 py-2.5 text-right font-semibold">{r.signups}</td>
                      <td className="px-2 py-2.5 text-right font-semibold">{r.orders}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right"><b>{r.shared_count}</b><span className="text-muted-foreground">/{r.assigned_count}</span></td>
                      <td className="px-2 py-2.5 text-right">{r.videos || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-2 py-2.5 text-right font-extrabold tabular-nums">{r.score}</td>
                      <td className="px-4 py-2.5 text-right"><Pill tone={TONE[r.level]}>{r.level_label}</Pill></td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
          {view === 'week'
            ? <>Same weekly numbers the Monday email has always sent.</>
            : <><b className="text-foreground">Never summed.</b> Four assigned and shared in one week and nothing after is 100% summed, but 33% as a month.</>}
        </div>
      </Card>

      {/* The composer — select, generate, edit, share */}
      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="h-fit p-4">
          <SectionTitle icon={MessageSquare} title={view === 'week' ? 'Weekly report' : 'Monthly report'} sub={view === 'week' ? WEEK_START : MONTH} />

          <ol className="mb-3 space-y-1.5 text-[11px]">
            {['Pick the ambassador', 'Pick the month', 'Generate', 'Edit, then share'].map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-extrabold ${
                  i < 2 ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground'}`}>{i + 1}</span>
                <span className={i < 2 ? 'font-bold' : 'text-muted-foreground'}>{s}</span>
              </li>
            ))}
          </ol>

          <div className="space-y-2">
            <label className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">Ambassador</label>
            <div className="space-y-1">
              {AMBASSADORS.slice(0, 4).map(a => (
                <button key={a.profile_id} onClick={() => { setWho(a.profile_id); setDraft(null); }}
                  className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs font-bold transition-colors ${
                    a.profile_id === who ? 'border-primary/50 bg-primary/5 text-foreground' : 'border-border hover:bg-secondary/60'}`}>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[9px] font-extrabold ${
                    a.profile_id === who ? 'bg-primary text-white' : 'bg-secondary'}`}>{a.nickname.slice(0, 2).toUpperCase()}</span>
                  <span className="truncate">{a.full_name}</span>
                  <span className="ml-auto text-[10px] font-semibold text-muted-foreground">{a.score}</span>
                </button>
              ))}
            </div>

            <label className="mt-2 block text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">Month</label>
            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs font-bold">
              <span className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5 text-muted-foreground" /> {view === 'week' ? `${WEEK_START} → ${WEEK_END}` : `${MONTH_NAME} ${MONTH.slice(0, 4)}`}</span>
              <Pill tone="outline">{MONTH}</Pill>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 rounded-xl bg-secondary/40 p-2.5 text-[11px]">
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Included</span><b>{[person.month.signups && 'sign-ups', person.month.orders && 'orders', person.month.shared_count && 'shares', person.video.videos && 'videos'].filter(Boolean).join(', ') || 'score only'}</b></div>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Rewards shown</span><b>{person.package.hp || person.package.free_sides || person.package.meal_discount ? 'earned only' : 'none earned'}</b></div>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Zeros printed</span><b className="text-success">never</b></div>
          </div>
        </Card>

        <Card className="flex min-w-0 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <SectionTitle icon={Wallet} title="Preview before sending" sub="Anything can be edited; the link rebuilds from the text." />
            <div className="ml-auto flex items-center gap-1.5">
              <Pill tone="green"><BadgeCheck className="h-3 w-3" /> {person.whatsapp_phone}</Pill>
            </div>
          </div>

          <div className="grid min-w-0 gap-0 lg:grid-cols-2">
            <textarea
              value={text}
              onChange={e => setDraft(e.target.value)}
              aria-label="Message to send"
              spellCheck={false}
              className="h-[420px] w-full resize-none border-0 border-b border-border bg-card p-4 text-[13px] leading-relaxed focus:outline-none lg:border-b-0 lg:border-r"
            />
            {/* A phone-shaped preview so the admin sees what lands in the chat */}
            <div className="bg-secondary/40 p-4">
              <div className="mx-auto max-w-[320px] rounded-[22px] border border-border bg-[#e6ded5] p-2 shadow-card">
                <div className="rounded-[16px] bg-[#f6f1ea] p-2">
                  <div className="mb-1.5 text-center text-[9px] font-bold text-muted-foreground">WhatsApp · {person.nickname}</div>
                  <div className="whitespace-pre-wrap break-words rounded-lg rounded-tl-none bg-white px-2.5 py-2 text-[10px] leading-snug text-[#1f1f1f] shadow-sm">
                    {text}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
            <a
              href={buildWhatsAppShareUrl(text, person.whatsapp_phone)}
              target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-cta px-4 py-2 text-xs font-extrabold text-white no-underline shadow-card active:scale-95"
            >
              <MessageSquare className="h-3.5 w-3.5" /> Share on WhatsApp
            </a>
            <button
              onClick={() => navigator.clipboard?.writeText(text)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-4 py-2 text-xs font-bold active:scale-95"
            >
              <Download className="h-3.5 w-3.5" /> Copy message
            </button>
            <button
              onClick={() => setDraft(null)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 py-2 text-xs font-bold text-muted-foreground active:scale-95"
            >
              <X className="h-3.5 w-3.5" /> Regenerate
            </button>
            <span className="ml-auto text-[11px] text-muted-foreground">
              Opens {person.nickname}'s direct chat, message already in it.
            </span>
          </div>
        </Card>
      </div>
    </>
  );
}

/* ── 3. Reward ledger ───────────────────────────────────────────────────── */

const PIE = ['#E70E0E', '#F2B84B', '#6A1F00'];

function PerformanceSection() {
  // The tab and the period share ONE compact controls card, the way every other
  // admin section does it — Segmented on the left, the month on the right. The
  // section title and description come from the header above, never repeated
  // here: reprinting them is what made this read as a bolted-on page.
  const [face, setFace] = useState<'money' | 'team'>('money');

  return (
    <>
      <Card className="p-3 flex flex-col lg:flex-row gap-2.5 lg:items-center">
        <Segmented
          value={face}
          onChange={id => setFace(id as 'money' | 'team')}
          options={[
            { id: 'money', label: 'What it costs', icon: Coins },
            { id: 'team', label: 'Team rewards', icon: Users },
          ]}
        />
        <div className="flex items-center gap-2 lg:ml-auto">
          <input type="month" defaultValue={MONTH} aria-label="Programme month"
            className="px-3 py-2 rounded-xl border border-border bg-card text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40" />
          <button className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-secondary text-secondary-foreground text-xs font-bold hover:bg-primary/10 hover:text-primary active:scale-95 transition shrink-0">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </Card>

      {face === 'team' ? <TeamSection /> : <MoneyFace />}
    </>
  );
}

function MoneyFace() {
  const t = COST_REPORT.totals;
  const usedPct = t.committed ? Math.round((t.spent / t.committed) * 100) : 0;

  return (
    <>
      {/* Two up on a phone, the way every other admin section tiles its
          figures. Three full-width cards pushed the first real table a whole
          screen down. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="relative overflow-hidden p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">Committed</div>
          <div className="font-heading text-xl sm:text-2xl font-extrabold tabular-nums">{naira(t.committed)}</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">Everything promised. Not money spent.</div>
          <CircleDollarSign className="absolute -bottom-2 -right-2 h-16 w-16 text-secondary" />
        </Card>
        <Card className="border-primary/30 bg-primary/[0.03] p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-primary">Actually spent</div>
          <div className="font-heading text-xl sm:text-2xl font-extrabold text-primary tabular-nums">{naira(t.spent)}</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-primary" style={{ width: `${usedPct}%` }} />
          </div>
          <div className="mt-1 text-[11px] font-semibold text-muted-foreground">{usedPct}% committed</div>
        </Card>
        <Card className="p-4 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">Outstanding</div>
          <div className="font-heading text-xl sm:text-2xl font-extrabold tabular-nums">{naira(t.outstanding)}</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">Issued, not yet used. May never be used.</div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <SectionTitle icon={Receipt} title="Where each cost comes from" sub="Issued · redeemed · still owed, per reward type" />
        </div>
        <div className="divide-y divide-border">
          {COST_REPORT.categories.map((c, i) => {
            const pct = c.issued_cost ? (c.redeemed_cost / c.issued_cost) * 100 : 0;
            return (
              <div key={c.category} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PIE[i % PIE.length] }} />
                  <span className="font-bold capitalize">{c.category.replace('_', ' ')}</span>
                  <Pill tone="outline" className="max-w-full truncate">{c.origin}</Pill>
                  <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums">
                    <span className="whitespace-nowrap">committed <b>{naira(c.issued_cost)}</b></span>
                    <span className="whitespace-nowrap text-primary">spent <b>{naira(c.redeemed_cost)}</b></span>
                    <span className="whitespace-nowrap text-muted-foreground">outstanding <b>{naira(c.outstanding_cost)}</b></span>
                  </div>
                </div>
                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                  <div className="h-full bg-accent" style={{ width: `${100 - pct}%` }} />
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{c.how}</p>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <SectionTitle icon={Gift} title="Free sides — cost lives on the side" sub="One number per side. No ingredients list." />
          </div>
          {/* At 390px four currency columns do not fit: a horizontal scroll here
              sliced the headers into "REDEEME D" / "ACTUA L COS". Cards below md,
              table above — the same pattern as every other table on this screen. */}
          <div className="divide-y divide-border md:hidden">
            {SIDES.map(s => (
              <div key={s.name} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold break-words">{s.name}</div>
                    <div className="text-[10px] text-muted-foreground">{s.category}</div>
                  </div>
                  {s.ingredient_cost
                    ? <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{naira(s.ingredient_cost)}/side</span>
                    : <Pill tone="red">not costed</Pill>}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-muted-foreground">Redeemed <b className="tabular-nums text-foreground">{s.redeemed}</b></span>
                  <span className="text-muted-foreground">Actual cost <b className="tabular-nums text-foreground">{s.ingredient_cost ? naira(s.actual) : '—'}</b></span>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2">Side</th>
                  <th className="px-2 py-2 text-right whitespace-nowrap">Ingredient cost</th>
                  <th className="px-2 py-2 text-right">Redeemed</th>
                  <th className="px-4 py-2 text-right whitespace-nowrap">Actual cost</th>
                </tr>
              </thead>
              <tbody>
                {SIDES.map(s => (
                  <tr key={s.name} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-bold">{s.name}</div>
                      <div className="text-[10px] text-muted-foreground">{s.category}</div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                      {s.ingredient_cost ? naira(s.ingredient_cost) : <Pill tone="red">not costed</Pill>}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{s.redeemed}</td>
                    <td className="px-4 py-2 text-right font-bold tabular-nums whitespace-nowrap">
                      {s.ingredient_cost ? naira(s.actual) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
            <Pill tone="red" className="mr-1.5">not costed</Pill>
            is a reported gap, not a freebie. The redemption finds the side, reads its cost, records it.
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <SectionTitle icon={Coins} title="Recent redemptions" sub="Who used what, and what it cost" />
          </div>
          <div className="divide-y divide-border md:hidden">
            {REDEMPTIONS.map(r => (
              <div key={r.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold break-words">{r.who}</div>
                    <div className="text-[10px] text-muted-foreground break-words">{r.source} · {r.kind}</div>
                  </div>
                  <span className="shrink-0 text-[11px] font-bold tabular-nums">{naira(r.cost)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-muted-foreground">{r.when}</span>
                  <span className="font-bold tabular-nums">{r.amount}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2">Who</th>
                  <th className="px-2 py-2">Source</th>
                  <th className="px-2 py-2 text-right whitespace-nowrap">Given</th>
                  <th className="px-4 py-2 text-right">Cost</th>
                </tr>
              </thead>
              <tbody>
                {REDEMPTIONS.map(r => (
                  <tr key={r.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-bold">{r.who}</div>
                      <div className="text-[10px] text-muted-foreground">{r.when}</div>
                    </td>
                    <td className="px-2 py-2">
                      <div className="truncate text-[11px] font-semibold">{r.source}</div>
                      <div className="text-[10px] text-muted-foreground">{r.kind}</div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right text-[11px] font-bold">{r.amount}</td>
                    <td className="px-4 py-2 text-right font-bold tabular-nums">{naira(r.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <SectionTitle icon={Sparkles} title="Grant feed" sub="Every grant, by source — stacking is normal, not an error" />
        </div>
        <div className="divide-y divide-border">
          {GRANT_FEED.map((g, i) => (
            <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <Pill tone={g.source === 'monthly_package' ? 'flame' : g.source === 'video_milestone' ? 'blue' : 'amber'}>
                {g.source.replace('_', ' ')}
              </Pill>
              <span className="text-sm font-bold">{g.who}</span>
              <span className="text-[11px] font-semibold text-muted-foreground">{g.rule}</span>
              <span className="ml-auto whitespace-nowrap text-xs font-extrabold">{g.value}</span>
              <span className="w-20 text-right text-[10px] text-muted-foreground">{g.at}</span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

/* ── 4. Team rewards ────────────────────────────────────────────────────── */

function TeamSection() {
  const [state, setState] = useState(TEAM_PROPOSAL.state);
  const p = TEAM_PROPOSAL;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={BarChart3} label="Team KPI score" value={`${p.kpi_score}/100`} sub="weighted across 4 KPIs" />
        <StatTile icon={Users} label="Members" value={p.members} sub={p.team} iconClass="text-info" iconBg="bg-info/10" />
        <StatTile icon={Gift} label="Proposed HP" value={p.proposed.hp.toLocaleString()} sub={`${p.proposed.sides} free sides`} iconClass="text-success" iconBg="bg-success/15" />
        <StatTile icon={Wallet} label="Cash (separate)" value={naira(p.proposed.cash)} sub="not HP, not sides" iconClass="text-accent-foreground" iconBg="bg-accent/25" />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <SectionTitle icon={BarChart3} title="KPI performance this month" sub="The existing KPI infrastructure, aggregated" />
          </div>
          <div className="divide-y divide-border">
            {TEAM_KPIS.map(k => (
              <div key={k.key} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-bold">{k.label}</span>
                  <Pill tone="outline">weight {k.weight}%</Pill>
                  <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
                    target <b className="text-foreground">{k.target}</b> · actual <b className="text-foreground">{k.actual}</b>
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                    <div className={`h-full rounded-full ${k.score >= 90 ? 'bg-success' : k.score >= 70 ? 'bg-info' : 'bg-accent'}`} style={{ width: `${k.score}%` }} />
                  </div>
                  <b className="w-8 text-right text-xs tabular-nums">{k.score}</b>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="h-fit p-4">
          <SectionTitle icon={ClipboardCheck} title="Reward proposal" sub={p.month} />
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-secondary/50 px-3 py-2">
              <span className="font-semibold text-muted-foreground">Team</span><b>{p.team}</b>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-secondary/50 px-3 py-2">
              <span className="font-semibold text-muted-foreground">HP</span><b>{p.proposed.hp.toLocaleString()}</b>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-secondary/50 px-3 py-2">
              <span className="font-semibold text-muted-foreground">Free sides</span><b>{p.proposed.sides}</b>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-accent/40 bg-accent/10 px-3 py-2">
              <span className="font-semibold">Cash</span><b>{naira(p.proposed.cash)}</b>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{p.rule}</p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {state === 'approved'
              ? <Pill tone="green"><BadgeCheck className="h-3 w-3" /> Approved by Funmi Adeyemi</Pill>
              : state === 'rejected'
                ? <Pill tone="red"><X className="h-3 w-3" /> Rejected — reason recorded</Pill>
                : <Pill tone="amber">Awaiting admin</Pill>}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button onClick={() => setState('approved')}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-success px-3 py-2 text-xs font-extrabold text-white active:scale-95">
              <Check className="h-3.5 w-3.5" /> Approve
            </button>
            <button onClick={() => setState('rejected')}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-destructive/40 px-3 py-2 text-xs font-extrabold text-destructive active:scale-95">
              <X className="h-3.5 w-3.5" /> Reject
            </button>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            Cash, HP and sides are three separate ledgers. Approving one never converts another.
          </p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <SectionTitle icon={Users} title="Per member" sub="Even split of the approved proposal" />
        </div>
        <div className="divide-y divide-border md:hidden">
          {TEAM_MEMBERS.map(m => (
            <div key={m.name} className="px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold break-words">{m.name}</div>
                  <div className="text-[10px] text-muted-foreground">{m.role}</div>
                </div>
                <span className="shrink-0 text-[11px] font-bold tabular-nums">{naira(m.cash)} cash</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span>KPI <b className="tabular-nums text-foreground">{m.kpis}</b></span>
                <span>HP <b className="tabular-nums text-foreground">{m.hp}</b></span>
                <span>Sides <b className="tabular-nums text-foreground">{m.sides}</b></span>
              </div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2">Member</th>
                <th className="px-2 py-2 text-right whitespace-nowrap">KPI</th>
                <th className="px-2 py-2 text-right">HP</th>
                <th className="px-2 py-2 text-right">Sides</th>
                <th className="px-4 py-2 text-right">Cash</th>
              </tr>
            </thead>
            <tbody>
              {TEAM_MEMBERS.map(m => (
                <tr key={m.name} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2">
                    <div className="font-bold">{m.name}</div>
                    <div className="text-[10px] text-muted-foreground">{m.role}</div>
                  </td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums">{m.kpis}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{m.hp}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{m.sides}</td>
                  <td className="px-4 py-2 text-right font-bold tabular-nums">{naira(m.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/* ── 5. Reward settings — the rulebook, not a form ──────────────────────── */

function SettingsSection() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {SCORE_MODEL.map(s => (
          <StatTile key={s.key} icon={BarChart3} label={s.title} value={`${s.weight}%`} sub={s.hint} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3">
            <SectionTitle icon={Trophy} title="Bands and packages" sub="The package follows the band. Nothing typed by hand." />
          </div>
          <div className="divide-y divide-border md:hidden">
            {BANDS.map(b => {
              const pkg = PACKAGE_TABLE[b.level];
              return (
                <div key={b.level} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold tabular-nums">{b.min}–{b.max}</span>
                    <Pill tone={TONE[b.level]}>{label(b.level)}</Pill>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span>HP <b className="tabular-nums text-foreground">{pkg.hp ? pkg.hp.toLocaleString() : '—'}</b></span>
                    <span>Sides <b className="tabular-nums text-foreground">{pkg.sides || '—'}</b></span>
                    <span>Meal off <b className="tabular-nums text-foreground">{pkg.naira ? naira(pkg.naira) : '—'}</b></span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2">Score</th>
                  <th className="px-2 py-2">Level</th>
                  <th className="px-2 py-2 text-right">HP</th>
                  <th className="px-2 py-2 text-right">Sides</th>
                  <th className="px-4 py-2 text-right whitespace-nowrap">Meal off</th>
                </tr>
              </thead>
              <tbody>
                {BANDS.map(b => {
                  const pkg = PACKAGE_TABLE[b.level];
                  return (
                    <tr key={b.level} className="border-b border-border/60 last:border-0">
                      <td className="px-4 py-2 font-bold tabular-nums">{b.min}–{b.max}</td>
                      <td className="px-2 py-2"><Pill tone={TONE[b.level]}>{label(b.level)}</Pill></td>
                      <td className="px-2 py-2 text-right tabular-nums">{pkg.hp ? pkg.hp.toLocaleString() : '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{pkg.sides || '—'}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{pkg.naira ? naira(pkg.naira) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
            0–19 records the score and issues no standard package. An admin may still grant appreciation.
          </p>
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <SectionTitle icon={Video} title="Video milestones" sub="Counted from the admin-entered number" />
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {VIDEO_STEPS.map(v => (
                <div key={v.videos} className="rounded-xl border border-border bg-secondary/40 px-2 py-2 text-center">
                  <div className="text-[10px] font-bold text-muted-foreground">{v.videos} video{v.videos === 1 ? '' : 's'}</div>
                  <div className="font-heading text-sm font-extrabold">{v.hp ? v.hp.toLocaleString() : '—'}</div>
                  <div className="text-[9px] font-bold uppercase text-muted-foreground">HP</div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Capped per month and never carried over. One row per month, so a re-run cannot double-pay.
            </p>
          </Card>

          <Card className="p-4">
            <SectionTitle icon={CircleDollarSign} title="Internal liability rate" sub="How HP becomes naira in the ledger" />
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-secondary/50 px-3 py-2">
                <div className="text-[9px] font-extrabold uppercase text-muted-foreground">per HP</div>
                <div className="font-heading text-lg font-extrabold">{naira(HP_RATE)}</div>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
              <div className="rounded-xl bg-secondary/50 px-3 py-2">
                <div className="text-[9px] font-extrabold uppercase text-muted-foreground">1,500 HP</div>
                <div className="font-heading text-lg font-extrabold">{naira(1500 * HP_RATE)}</div>
              </div>
              <p className="ml-auto max-w-[150px] text-[11px] leading-snug text-muted-foreground">
                A point costs nothing until it buys a meal.
              </p>
            </div>
          </Card>
        </div>
      </div>

      <Card className="p-4">
        <SectionTitle icon={AlertTriangle} title="Not in this system" sub="Deliberately absent, by instruction" />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            'Lifetime or acquisition milestones — no threshold triggers a reward',
            'No permanent rank, streak or “current tier” — the level is this month’s grade',
            'Nothing an admin has to add up by hand',
            'No second place to track sharing — Promo Distribution only',
          ].map(t => (
            <div key={t} className="flex items-start gap-1.5 rounded-xl border border-dashed border-border px-2.5 py-2 text-[11px] leading-snug text-muted-foreground">
              <X className="mt-0.5 h-3 w-3 shrink-0 text-destructive" /> {t}
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

/* Kept exported for the render check's snapshot helpers. */
export { ArrowDownRight, ArrowUpRight, Flame, LayoutGrid };

/* Any admin section the preview does not render. */
function NotInPreview({ id, onBack }: { id: string; onBack: () => void }) {
  return (
    <Card className="p-8">
      <div className="mx-auto max-w-md text-center">
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-secondary">
          <LayoutGrid className="h-5 w-5 text-muted-foreground" />
        </div>
        <h3 className="font-heading text-base font-extrabold">{labelOf(id)}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          This is the real admin sidebar, so every section is listed — but only the four the reward
          work touches are built in this preview. Nothing is missing from the panel itself.
        </p>
        <button onClick={onBack}
          className="mt-4 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 py-2 text-xs font-extrabold text-white active:scale-95">
          Back to Monthly Reviews
        </button>
      </div>
    </Card>
  );
}
