import { useEffect, useState } from 'react';
import { buildWhatsAppShareUrl } from '../src/lib/whatsappShare';
import { Card, Pill, SectionHeader } from '../src/components/admin/AdminShared';
import {
  AMBASSADORS, COST_REPORT, WEEK_REPORT, MONTH, label, monthlyShareText,
} from './fixtures';

type Tone = 'flame' | 'cocoa' | 'green' | 'amber' | 'red' | 'outline' | 'blue';
const TONE: Record<string, Tone> = {
  exceptional: 'green', strong_impact: 'blue', active: 'amber', starter: 'cocoa', none: 'outline',
};
const naira = (v: number) => '₦' + Number(v || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 });

/** Tabs of the preview: the three surfaces the brief asks about. */
const TABS = [
  { id: 'reviews', label: 'Monthly Reviews' },
  { id: 'report', label: 'Ambassador reports' },
  { id: 'costs', label: 'Reward ledger' },
] as const;

export default function PreviewApp({ initialTab = 'reviews' }: { initialTab?: (typeof TABS)[number]['id'] }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>(initialTab);
  const [selected, setSelected] = useState(AMBASSADORS[0].profile_id);
  const person = AMBASSADORS.find(a => a.profile_id === selected) || AMBASSADORS[0];

  return (
    <div className="min-h-screen bg-background p-4 md:p-8 space-y-5">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-primary" />
          <h1 className="font-heading text-xl font-extrabold">Holy Grills · Admin</h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Preview with sample data — the same components, laid out the way the review screen will use them.
        </p>
      </header>

      <nav className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`rounded-full px-4 py-2 text-sm font-bold border ${
              tab === t.id ? 'bg-primary text-white border-primary' : 'bg-card border-border'}`}>
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'reviews' && (
        <ReviewsTab selected={selected} onSelect={setSelected} person={person} />
      )}
      {tab === 'report' && <ReportTab />}
      {tab === 'costs' && <CostsTab />}

      <footer className="pt-4 text-[11px] text-muted-foreground border-t border-border">
        Sample data. Figures are internally consistent: Adaeze's 14 sign-ups and 9 delivered orders score 100/100,
        which is Exceptional, which owes 1,500 HP + 3 sides + ₦2,000.
      </footer>
    </div>
  );
}

/* ── The month's review: who performed, at what level, owed what ─────────── */
function ReviewsTab({ selected, onSelect, person }: {
  selected: string; onSelect: (id: string) => void; person: typeof AMBASSADORS[number];
}) {
  return (
    <div className="space-y-4">
      <Card>
        <SectionHeader title={`${MONTH} — every ambassador, this month only`}
          action={<Pill tone="outline">{AMBASSADORS.length} active</Pill>} />
        <p className="text-xs text-muted-foreground mb-3">
          Each row is one month. Nothing carries into December — a new month starts from zero.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase text-muted-foreground border-b border-border">
                <th className="py-2 pr-3">Ambassador</th>
                <th className="py-2 pr-3 text-right">Sign-ups</th>
                <th className="py-2 pr-3 text-right">Orders</th>
                <th className="py-2 pr-3 text-right">Shares</th>
                <th className="py-2 pr-3 text-right">Score</th>
                <th className="py-2 pr-3">Level</th>
                <th className="py-2 text-right">Package</th>
              </tr>
            </thead>
            <tbody>
              {AMBASSADORS.map(a => (
                <tr key={a.profile_id} onClick={() => onSelect(a.profile_id)}
                  className={`border-b border-border/60 cursor-pointer hover:bg-muted/50 ${
                    a.profile_id === selected ? 'bg-muted/60' : ''}`}>
                  <td className="py-2.5 pr-3">
                    <div className="font-bold">{a.full_name}</div>
                    <div className="text-[11px] text-muted-foreground">{a.nickname}</div>
                  </td>
                  <td className="py-2.5 pr-3 text-right">{a.month.signups}</td>
                  <td className="py-2.5 pr-3 text-right">{a.month.orders}</td>
                  <td className="py-2.5 pr-3 text-right">{a.month.shared_count}/{a.month.assigned_count}</td>
                  <td className="py-2.5 pr-3 text-right font-bold">{a.score}</td>
                  <td className="py-2.5 pr-3"><Pill tone={TONE[a.level]}>{label(a.level)}</Pill></td>
                  <td className="py-2.5 text-right text-xs">
                    {a.package.hp ? <>{a.package.hp.toLocaleString()} HP · {a.package.free_sides} sides · {naira(a.package.meal_discount)}</> : <span className="text-muted-foreground">none</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <SectionHeader title="The score, explained" />
          <div className="space-y-2 text-sm">
            <Bar label="Sign-ups (30)" value={person.month.signups / 14 * 30} tone="bg-blue-500" />
            <Bar label="Orders (40)" value={person.month.orders / 9 * 40} tone="bg-green-500" />
            <Bar label="Participation (30)" value={person.month.completion_rate / 100 * 30} tone="bg-amber-500" />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {person.nickname} scored <b className="text-foreground">{person.score}/100</b>. On this
            scale 20-39 is Starter, 40-59 Active, 60-79 Strong Impact, 80+ Exceptional.
          </p>
        </Card>

        <Card>
          <SectionHeader title="What the grade is worth" action={<Pill tone={TONE[person.level]}>{label(person.level)}</Pill>} />
          <ul className="text-sm space-y-1.5">
            <li className="flex justify-between"><span>HP</span><b>{person.package.hp.toLocaleString()}</b></li>
            <li className="flex justify-between"><span>Free side credits</span><b>{person.package.free_sides}</b></li>
            <li className="flex justify-between"><span>Meal discount</span><b>{naira(person.package.meal_discount)}</b></li>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            {person.level === 'none'
              ? 'Below the Starter line, so no standard package applies. An admin may still grant by hand.'
              : 'Issued automatically once the month is graded. Nothing for anyone to click.'}
          </p>
        </Card>

        <Card>
          <SectionHeader title="Exceptional activity" action={<Pill tone="outline">on top, not in the score</Pill>} />
          <ul className="text-sm space-y-1.5">
            <li className="flex justify-between"><span>Videos verified</span><b>{person.video.videos}</b></li>
            <li className="flex justify-between"><span>Video reward</span><b>{person.video.hp.toLocaleString()} HP</b></li>
            {person.recognitions.length
              ? person.recognitions.map(r => (
                  <li key={r.label} className="flex justify-between"><span>{r.label}</span><b>{r.hp_awarded.toLocaleString()} HP</b></li>
                ))
              : <li className="text-muted-foreground text-xs">No recognition this month</li>}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            A video never raises the score. A good videographer must not outrank somebody who did the job.
          </p>
        </Card>
      </div>

      <Card>
        <SectionHeader title="The three ways rewards arrive" />
        <div className="grid gap-3 md:grid-cols-3 text-sm">
          <div className="rounded-xl bg-muted p-3">
            <div className="font-bold mb-1">Automatic</div>
            <p className="text-xs text-muted-foreground">Monthly package and video milestones. Calculated and granted; recorded in the ledger against the month.</p>
          </div>
          <div className="rounded-xl bg-muted p-3">
            <div className="font-bold mb-1">A person decides</div>
            <p className="text-xs text-muted-foreground">Best Creative, Outstanding Contribution — the admin picks the recipient, the value comes from the table.</p>
          </div>
          <div className="rounded-xl bg-muted p-3">
            <div className="font-bold mb-1">A person adjusts</div>
            <p className="text-xs text-muted-foreground">Any amount can be changed, but the change needs a reason and is recorded against the admin.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Bar({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div>
      <div className="flex justify-between text-xs mb-1"><span>{label}</span><span className="font-bold">{Math.round(value)}/30</span></div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div className={`h-full ${tone}`} style={{ width: `${Math.min(100, value / 30 * 100)}%` }} />
      </div>
    </div>
  );
}

/* ── Weekly and monthly reporting, plus the share action ─────────────────── */
function ReportTab() {
  const [view, setView] = useState<'week' | 'month'>('month');
  const [who, setWho] = useState(AMBASSADORS[0].profile_id);
  const person = AMBASSADORS.find(a => a.profile_id === who) || AMBASSADORS[0];
  const generated = view === 'week' ? WEEK_REPORT.share_text : monthlyShareText(person);
  // An admin can edit before sending; regenerating (different person/month) resets the draft.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? generated;
  useEffect(() => { setDraft(null); }, [generated]);

  return (
    <div className="space-y-4">
      <Card>
        <SectionHeader title="Ambassador contribution" action={
          <div className="flex gap-1 rounded-full bg-muted p-1">
            {(['week', 'month'] as const).map(v => (
              <button key={v} onClick={() => setView(v)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${view === v ? 'bg-card shadow' : ''}`}>
                {v === 'week' ? 'Weekly' : 'Monthly'}
              </button>
            ))}
          </div>
        } />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase text-muted-foreground border-b border-border">
                <th className="py-2 pr-2">Ambassador</th>
                <th className="py-2 pr-2 text-right">Sign-<br />ups</th>
                <th className="py-2 pr-2 text-right">Orders</th>
                <th className="py-2 text-right">Shared /<br />assigned</th>
                {view === 'month' && <th className="py-2 text-right">Score</th>}
              </tr>
            </thead>
            <tbody>
              {view === 'week'
                ? WEEK_REPORT.ambassadors.map(r => (
                    <tr key={r.ambassador_id} className="border-b border-border/60">
                      <td className="py-2 pr-2 font-bold">{r.name}</td>
                      <td className="py-2 pr-2 text-right">{r.signups}</td>
                      <td className="py-2 pr-2 text-right">{r.orders}</td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <b>{r.shared_count}</b><span className="text-muted-foreground">/{r.assigned_count}</span>
                      </td>
                    </tr>
                  ))
                : WEEK_REPORT.month_rows.map((r, i) => (
                    <tr key={r.ambassador_id} onClick={() => setWho(r.ambassador_id)}
                      className={`border-b border-border/60 cursor-pointer hover:bg-muted/50 ${r.ambassador_id === who ? 'bg-muted/60' : ''}`}>
                      <td className="py-2 pr-2 font-bold">
                        {r.name}
                        <div className="mt-1"><Pill tone={TONE[AMBASSADORS[i].level]}>{r.level_label}</Pill></div>
                      </td>
                      <td className="py-2 pr-2 text-right">{r.signups}</td>
                      <td className="py-2 pr-2 text-right">{r.orders}</td>
                      <td className="py-2 pr-2 text-right whitespace-nowrap">
                        <b>{r.shared_count}</b><span className="text-muted-foreground">/{r.assigned_count}</span>
                      </td>
                      <td className="py-2 text-right text-base font-bold">{r.score}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {view === 'week'
            ? 'The week just gone, as it has always been reported.'
            : "The month as measured — not the weeks added up. Four assigned and shared in one week and nothing after is 100% summed, but 33% as a month."}
        </p>
      </Card>

      <Card>
        <SectionHeader title={view === 'week' ? 'Weekly report' : 'Monthly report'}
          action={<Pill tone="outline">{view === 'week' ? WEEK_REPORT.week_start : MONTH}</Pill>} />

        {/* The four steps the admin actually takes, in order. */}
        <ol className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <li className="whitespace-nowrap rounded-full bg-foreground px-2.5 py-1 font-bold text-background">
            1 &nbsp;Ambassador: {person.nickname}
          </li>
          <li aria-hidden className="hidden sm:inline">→</li>
          <li className="whitespace-nowrap rounded-full bg-muted px-2.5 py-1 font-bold">2 &nbsp;Month: {MONTH}</li>
          <li aria-hidden className="hidden sm:inline">→</li>
          <li className="whitespace-nowrap rounded-full bg-muted px-2.5 py-1 font-bold">3 &nbsp;Generate</li>
          <li aria-hidden className="hidden sm:inline">→</li>
          <li className="whitespace-nowrap rounded-full bg-muted px-2.5 py-1 font-bold">4 &nbsp;Edit, then share</li>
        </ol>

        <p className="mb-2 text-[11px] font-bold uppercase text-muted-foreground">
          Preview — edit anything before sending
        </p>
        <textarea value={text} onChange={e => setDraft(e.target.value)}
          rows={Math.min(40, Math.max(12, text.split('\n').length + 3))}
          aria-label="Message to send"
          className="w-full rounded-xl border border-border bg-muted/40 p-3 text-sm whitespace-pre-wrap" />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <a href={buildWhatsAppShareUrl(text, person.whatsapp_phone)} target="_blank" rel="noopener noreferrer"
            className="rounded-full bg-foreground px-3 py-1.5 text-xs font-bold text-background no-underline">
            Share on WhatsApp → opens {person.nickname}'s chat
          </a>
          <button onClick={() => navigator.clipboard?.writeText(text)}
            className="rounded-full border border-border px-3 py-1.5 text-xs font-bold">
            Copy {view === 'week' ? 'report' : 'message'}
          </button>
        </div>

        <p className="mt-2 text-[11px] text-muted-foreground">
          Only what {person.nickname} actually earned this month is in the message — zero and unearned
          categories are left out rather than printed as nil. Same mechanism as promotional sharing:
          {' '}<code>buildWhatsAppShareUrl(caption, phone)</code> builds a <code>wa.me</code> link to the
          ambassador's own number with the message already in it.
        </p>
      </Card>
    </div>
  );
}

/* ── The ledger, and where each cost comes from ──────────────────────────── */
function CostsTab() {
  const t = COST_REPORT.totals;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <div className="text-[11px] uppercase text-muted-foreground">Committed</div>
          <div className="font-heading text-2xl font-extrabold">{naira(t.committed)}</div>
          <p className="text-xs text-muted-foreground mt-1">Everything promised. Not money spent.</p>
        </Card>
        <Card>
          <div className="text-[11px] uppercase text-muted-foreground">Actually spent</div>
          <div className="font-heading text-2xl font-extrabold text-primary">{naira(t.spent)}</div>
          <p className="text-xs text-muted-foreground mt-1">Redeemed. This is the real cost so far.</p>
        </Card>
        <Card>
          <div className="text-[11px] uppercase text-muted-foreground">Outstanding</div>
          <div className="font-heading text-2xl font-extrabold">{naira(t.outstanding)}</div>
          <p className="text-xs text-muted-foreground mt-1">Issued, not yet used. May never be used.</p>
        </Card>
      </div>

      <Card>
        <SectionHeader title="Where each cost comes from" />
        <div className="space-y-3">
          {COST_REPORT.categories.map(c => (
            <div key={c.category} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-bold capitalize">{c.category.replace('_', ' ')}</div>
                <div className="text-xs">
                  committed <b>{naira(c.issued_cost)}</b> · spent <b>{naira(c.redeemed_cost)}</b> ·
                  outstanding <b>{naira(c.outstanding_cost)}</b>
                </div>
              </div>
              <div className="mt-2 h-2 rounded-full bg-muted overflow-hidden flex">
                <div className="bg-primary" style={{ width: `${c.issued_cost ? c.redeemed_cost / c.issued_cost * 100 : 0}%` }} />
                <div className="bg-amber-400" style={{ width: `${c.issued_cost ? c.outstanding_cost / c.issued_cost * 100 : 0}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{c.how}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionHeader title="Free sides — the cost is on the side itself" />
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase text-muted-foreground border-b border-border">
              <th className="py-2">Side</th><th className="py-2 text-right">Ingredient cost</th><th className="py-2 text-right">Redeemed</th><th className="py-2 text-right">Actual cost</th>
            </tr>
          </thead>
          <tbody>
            {[['Coleslaw', 550, 2, 1100], ['Plantain', 700, 2, 1400], ['Gizzard', 900, 1, 900],
              ['Fries', 0, 0, 0]].map(([name, cost, n, total]) => (
              <tr key={String(name)} className="border-b border-border/60">
                <td className="py-2 font-bold">{name}</td>
                <td className="py-2 text-right">{(cost as number) ? naira(cost as number) : <Pill tone="red">not costed</Pill>}</td>
                <td className="py-2 text-right">{n}</td>
                <td className="py-2 text-right">{(cost as number) ? naira(total as number) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          One number to enter per side — the ingredient cost. No ingredient list, no separate accounting step:
          the redemption finds the side, reads its cost, and records it.
        </p>
      </Card>
    </div>
  );
}
