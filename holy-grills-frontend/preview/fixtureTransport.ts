/**
 * A fixture-backed stand-in for `apiClient`.
 *
 * This is the *transport*, not the screen. `liveApi` is the real module and
 * every component is the real component — the only thing replaced is the call
 * that would leave the browser. So what the preview shows is what the app does
 * with the payloads the backend returns, including every loading and empty
 * state.
 *
 * Rules this file follows:
 *   - It returns the shape the ROUTE returns, not the shape the component
 *     wants. Where a real endpoint would be empty, it returns empty.
 *   - Unknown paths reject the way the network rejects, so a screen that was
 *     never wired shows its error state instead of pretending to work.
 *   - Nothing here is imported by the shipping app.
 *
 * Anything added to a real endpoint should be added here too, and the render
 * check will complain when a screen reads a key this file has not supplied.
 */
import {
  AMBASSADORS, COST_REPORT, GRANT_FEED, HP_RATE, MONTH, MONTH_NAME, MONTH_ROWS,
  SIDES, TEAM_MEMBERS, TEAM_PROPOSAL, WEEK_REPORT, WEEK_ROWS, label,
} from './fixtures';

/* Screenshot mode: answer on the microtask queue so a still frame never
   catches a skeleton. The real app is unaffected — this file is preview-only. */
const still = () => Boolean((globalThis as any).__HG_PREVIEW_STILL__);
const settle = <T,>(value: T): Promise<T> =>
  still() ? (Promise.resolve(value) as Promise<T>) : new Promise(r => setTimeout(() => r(value), 40));

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/* ── The ambassador programme endpoints ──────────────────────────────────── */

const LEVEL_LABELS: Record<string, string> = {
  exceptional: 'Exceptional',
  strong_impact: 'Strong Impact',
  active: 'Active',
  starter: 'Starter',
  none: 'No standard reward',
};

/** GET /ambassadors/staff/levels — the vocabulary, never a "current grade". */
const levels = () => ({
  labels: LEVEL_LABELS,
  order: ['starter', 'active', 'strong_impact', 'exceptional'],
});

/** GET /ambassadors/staff/monthly-view — the month block, not summed weeks. */
const monthlyView = (month: string) => {
  const rows = MONTH_ROWS.map(r => ({
    ambassador_id: r.ambassador_id,
    name: r.full_name,
    campus_id: 'c1',
    signups: r.signups,
    orders: r.orders,
    assigned_count: r.assigned_count,
    shared_count: r.shared_count,
    completion_rate: r.completion_rate,
    score: r.score,
    level: r.level,
    level_label: r.level_label,
    graded: r.score != null,
  }));
  const graded = rows.filter(r => r.graded);
  return {
    month,
    month_name: MONTH_NAME,
    ambassadors: rows,
    totals: {
      signups: rows.reduce((s, r) => s + r.signups, 0),
      orders: rows.reduce((s, r) => s + r.orders, 0),
      assigned_count: rows.reduce((s, r) => s + r.assigned_count, 0),
      shared_count: rows.reduce((s, r) => s + r.shared_count, 0),
    },
    graded_count: graded.length,
    ungraded_count: rows.length - graded.length,
    average_score: graded.length
      ? Number((graded.reduce((s, r) => s + Number(r.score), 0) / graded.length).toFixed(1))
      : null,
    basis: 'The month as a whole. Participation divides by every assignment in the month, '
      + 'so a quiet week still counts against it.',
  };
};

/**
 * GET /ambassadors/staff/reviews — one row per active ambassador.
 *
 * `videos_verified` is what the admin entered, which the video box reads back.
 */
const reviews = (month: string) => AMBASSADORS.map(a => ({
  id: `review-${a.profile_id}`,
  ambassador_id: a.profile_id,
  month,
  profile: {
    id: a.profile_id,
    full_name: a.full_name,
    nickname: a.nickname,
    campus_id: a.campus_id,
    whatsapp_phone: a.whatsapp_phone,
  },
  recommendation: 'none',
  decision: 'pending',
  decision_note: null,
  recommendation_note: null,
  assigned_count: a.month.assigned_count,
  seen_count: a.month.seen_count,
  shared_count: a.month.shared_count,
  completion_rate: a.month.completion_rate,
  signups_count: a.month.signups,
  orders_count: a.month.orders,
  share_target_progress: Math.round((a.month.shared_count / a.month.assigned_count) * 100),
  weekly_share_target: 4,
  videos_verified: a.video.videos,
  milestones: [],
  performance: { score: a.score },
  level: a.level,
}));

/** GET /ambassadors/staff/grants */
const grants = (ambassadorId?: string) => {
  const rows = GRANT_FEED.map((g, i) => ({
    id: `grant-${i}`,
    ambassador_id: AMBASSADORS.find(a => a.nickname === g.who)?.profile_id || AMBASSADORS[0].profile_id,
    month: MONTH,
    reward_category: g.source === 'exceptional_recognition' ? 'hp' : g.source === 'video_milestone' ? 'hp' : 'hp',
    source: g.source,
    amount: g.value,
    status: 'active',
    reason: g.rule,
    created_at: `2026-11-0${(i % 9) + 1}T09:00:00Z`,
    expires_at: null as string | null,
  }));
  return ambassadorId ? rows.filter(r => r.ambassador_id === ambassadorId) : rows;
};

/**
 * GET /ambassadors/staff/monthly-report/:id — the message, built from the same
 * monthly figures the screen shows. Mirrors the backend template; when the
 * backend template changes this must change with it, and the render check
 * compares the two.
 */
const monthlyReport = (ambassadorId: string, month: string) => {
  const a = AMBASSADORS.find(x => x.profile_id === ambassadorId) || AMBASSADORS[0];
  const earned: string[] = [];
  if (a.package.hp > 0) earned.push(`${a.package.hp.toLocaleString()} HP`);
  if (a.package.free_sides > 0) {
    earned.push(`${a.package.free_sides} free side credit${a.package.free_sides === 1 ? '' : 's'}`);
  }
  if (a.package.meal_discount > 0) earned.push(`₦${a.package.meal_discount.toLocaleString()} meal discount`);
  if (a.video.hp > 0) {
    earned.push(`${a.video.videos} video${a.video.videos === 1 ? '' : 's'} created — ${a.video.hp.toLocaleString()} HP`);
  }
  a.recognitions.forEach(r => earned.push(r.label));

  const lines = [
    'Good morning ❤️‍🔥',
    '',
    `*Your Contribution This Month — ${MONTH_NAME}*`,
    `• Sign-ups: ${a.month.signups}`,
    `• Completed orders: ${a.month.orders}`,
    `• Promotional shares: ${a.month.shared_count}/${a.month.assigned_count} (${Number(a.month.completion_rate.toFixed(1))}%)`,
  ];
  if (a.video.videos > 0) lines.push(`• Videos: ${a.video.videos}`);
  lines.push('', '*Your Performance*');
  lines.push(`Score: ${a.score}/100`);
  lines.push(`Level: ${LEVEL_LABELS[a.level]}`);
  if (earned.length) {
    lines.push('', '*Your Rewards*');
    earned.forEach(e => lines.push(`• ${e}`));
    lines.push('', 'Credited automatically. Nothing to claim.');
  } else {
    lines.push('', 'This month fell below the line for a standard reward, so there is no package — '
      + 'but your work still counted, and we would love to see you back next month.');
  }
  lines.push('', 'Thank you for carrying the Holy Grills flag on campus. Your consistency is the reason people trust us.');
  lines.push('— Holy Grills');

  return {
    report_id: `report-${ambassadorId}-${month}`,
    id: `report-${ambassadorId}-${month}`,
    ambassador_id: ambassadorId,
    name: a.full_name,
    phone: a.whatsapp_phone,
    month,
    month_name: MONTH_NAME,
    score: a.score,
    level: a.level,
    level_label: LEVEL_LABELS[a.level],
    message: lines.join('\n'),
    has_record: true,
    earned: {
      hp: a.package.hp,
      free_sides: a.package.free_sides,
      meal_discount: a.package.meal_discount,
      video_hp: a.video.hp,
      videos: a.video.videos,
      recognitions: a.recognitions.map(r => r.label),
    },
    counted: {
      signups: a.month.signups, orders: a.month.orders,
      shared_count: a.month.shared_count, assigned_count: a.month.assigned_count,
      completion_rate: a.month.completion_rate,
    },
  };
};

/** GET /ambassadors/staff/weekly-report */
const weeklyReport = () => WEEK_REPORT;

/* ── The ledger and team rewards ─────────────────────────────────────────── */

/** GET /admin/rewards/ledger — the report, the liability, and the rows. */
const ledger = () => {
  const categories: Record<string, any> = {};
  COST_REPORT.categories.forEach(c => {
    categories[c.category] = {
      committed_naira: c.issued_cost,
      actual_naira: c.redeemed_cost,
      uncosted_rows: c.category === 'free_side' ? 1 : 0,
    };
  });
  return {
    report: {
      month: MONTH,
      committed_naira: COST_REPORT.totals.committed,
      actual_total_naira: COST_REPORT.totals.spent,
      unredeemed_commitment_naira: COST_REPORT.totals.outstanding,
      categories,
    },
    outstanding: [
      { kind: 'meal_discount', reference_id: 'v1', label: 'HG-9F2K', recipient_id: 'amb-bisi', units: 1, committed_naira: 500 },
      { kind: 'free_side', reference_id: 'v2', label: 'monthly_review', recipient_id: 'amb-tunde', units: 2, committed_naira: 0 },
    ],
    uncosted_items: SIDES.filter(s => !s.ingredient_cost).map((s, i) => ({ id: `item-${i}`, name: s.name })),
    entries: GRANT_FEED.map((g, i) => ({
      id: `entry-${i}`,
      category: g.source === 'video_milestone' ? 'hp' : g.source === 'monthly_package' ? 'meal_discount' : 'hp',
      origin: g.source,
      basis: g.source === 'exceptional_recognition' ? 'manual' : 'automatic',
      reference_table: 'ambassador_grants',
      reference_id: `ref-${i}-abcdef`,
      amount_naira: g.source === 'exceptional_recognition' ? 370 : g.source === 'video_milestone' ? 185 : 2000,
      created_at: `2026-11-0${i + 1}T09:00:00Z`,
    })),
    hp_rate: HP_RATE,
  };
};

/** GET /admin/team-rewards */
const teamQueue = () => ({
  proposals: [
    {
      id: 'proposal-1',
      name: TEAM_MEMBERS[0].name,
      status: TEAM_PROPOSAL.state === 'awaiting_admin' ? 'proposed' : 'approved',
      basis: `KPI ${TEAM_PROPOSAL.kpi_score} · ${TEAM_PROPOSAL.team}`,
      hp_amount: 500,
      free_side_credits: 1,
      meal_value: 1500,
      cash_amount: 6250,
      month: MONTH,
      decision_note: null,
    },
    {
      id: 'proposal-2',
      name: TEAM_MEMBERS[1].name,
      status: 'approved',
      basis: `KPI 91 · ${TEAM_PROPOSAL.team}`,
      hp_amount: 500,
      free_side_credits: 1,
      meal_value: 1500,
      cash_amount: 6250,
      month: MONTH,
      decision_note: 'Steady through the whole month.',
    },
    // Cash arrives as its OWN proposal, which is how `hg_prepare_team_rewards`
    // now writes it: one row per member per month per category. It carries no
    // HP and no credits, so if the screen filtered on those it would hide the
    // one row that needs a person to hand money over.
    {
      id: 'proposal-3',
      name: TEAM_MEMBERS[2].name,
      status: 'proposed',
      basis: '96% coverage, at or above the 90% cash threshold. Amount is the scheme figure, not a calculation.',
      hp_amount: 0,
      free_side_credits: 0,
      meal_value: 0,
      cash_amount: 6250,
      month: MONTH,
      decision_note: null,
    },
  ],
});

/**
 * GET /ambassadors/staff/promo-messages — the promos sent this month.
 *
 * One message, so the screen shows its list rather than its empty state: an
 * empty state is already covered by the reviews screen, and what a reviewer
 * needs to see here is a real row, its caption and its per-ambassador links.
 */
const promoMessages = () => ([{
  id: 'promo-1',
  month: MONTH,
  caption: 'Holy Grills is on campus this week — order through my link and get your first side on the house: {{link}}',
  image_url: null,
  target_all: true,
  revision: 1,
  created_at: `${MONTH}-03T10:00:00Z`,
  assignment_count: AMBASSADORS.length,
  shared_count: 3,
}]);

/** GET /ambassadors/staff/promo-messages/:id/assignments — one per ambassador. */
const promoAssignments = () => AMBASSADORS.map((a, i) => ({
  id: `assign-${i}`,
  ambassador_id: a.profile_id,
  message_id: 'promo-1',
  status: i < 3 ? 'shared' : i === 3 ? 'seen' : 'assigned',
  shared_at: i < 3 ? `${MONTH}-05T12:00:00Z` : null,
  profile: {
    id: a.profile_id,
    full_name: a.full_name,
    nickname: a.nickname,
    referral_code: `${a.nickname.toUpperCase()}-HG`,
    whatsapp_phone: a.whatsapp_phone,
    ambassador_whatsapp: a.whatsapp_phone,
    phone: a.whatsapp_phone,
  },
}));

/** GET /free-sides/admin/items — the catalogue, with its ingredient costs. */
const freeSideItems = () => SIDES.map((s, i) => ({
  id: `item-${i}`,
  name: s.name,
  category: s.category,
  ingredient_cost: s.ingredient_cost || null,
  is_active: true,
  campus_id: 'c1',
}));

/* ── Routing ─────────────────────────────────────────────────────────────── */

/**
 * What a handler is given: the request, not the path alone.
 *
 * An earlier version passed the raw path string as the first argument, so a
 * handler that wanted a month was handed `/ambassadors/staff/reviews` and the
 * screen rendered that string where "2026-11" belongs. Months, ids and filters
 * come from `query` or `body`, never from the path.
 */
type Req = {
  path: string;
  body: any;
  method: string;
  query: URLSearchParams;
  /** The `month` query param, defaulted — the figure most routes want. */
  month: string;
};

type Route = (req: Req) => any;

const routes: Array<[RegExp, Route]> = [
  [/^\/ambassadors\/staff\/levels$/, () => levels()],
  [/^\/ambassadors\/staff\/levels\/[^/]+$/, ({ body }) => ({ level: body?.level ?? 'active' })],
  [/^\/ambassadors\/staff\/levels\/grade$/, () => ({ grading: { month: MONTH, graded: AMBASSADORS.length, issued: 0 } })],
  [/^\/ambassadors\/staff\/monthly-view$/, ({ month }) => monthlyView(month)],
  [/^\/ambassadors\/staff\/reviews$/, ({ month }) => ({ reviews: reviews(month) })],
  [/^\/ambassadors\/staff\/grants$/, ({ query }) => ({ grants: grants(query.get('ambassador_id') || undefined) })],
  [/^\/ambassadors\/staff\/promo-messages$/, () => ({ messages: promoMessages() })],
  [/^\/ambassadors\/staff\/promo-messages\/[^/]+\/assignments$/, () => ({ assignments: promoAssignments() })],
  [/^\/ambassadors\/staff\/assignments\/[^/]+$/, ({ body }) => ({
    assignment: { id: 'assign-0', status: body?.status ?? 'seen' },
  })],
  [/^\/ambassadors\/staff\/ambassadors\/[^/]+\/whatsapp$/, () => ({ ok: true })],
  [/^\/ambassadors\/staff\/weekly-report$/, () => weeklyReport()],
  [/^\/ambassadors\/staff\/monthly-report\/sent$/, () => ({ ok: true })],
  [/^\/ambassadors\/staff\/monthly-report\/[^/]+$/, ({ path, month }) => {
    // /ambassadors/staff/monthly-report/<ambassador_id>
    const amb = path.split('/')[4];
    return monthlyReport(amb || AMBASSADORS[0].profile_id, month);
  }],
  [/^\/ambassadors\/staff\/rewards\/[^/]+\/videos$/, ({ body }) => ({
    video: { month: body?.month ?? MONTH, videos: body?.videos ?? 0, hp: 0 },
    issued: [],
    skipped: [{ source: 'video_milestone', reason: 'already_issued' }],
  })],
  [/^\/ambassadors\/staff\/rewards\/[^/]+\/recognition$/, () => ({ hp_awarded: 2000, label: 'Best Creative — 1st', grant: { id: 'g1' } })],
  [/^\/admin\/rewards\/ledger$/, () => ledger()],
  [/^\/admin\/team-rewards$/, () => teamQueue()],
  [/^\/admin\/team-rewards\/prepare$/, () => ({ proposals: 2 })],
  [/^\/admin\/team-rewards\/[^/]+\/approve$/, () => ({ status: 'approved' })],
  [/^\/admin\/team-rewards\/[^/]+\/decline$/, () => ({ status: 'declined' })],
  [/^\/free-sides\/admin\/items$/, ({ method }) => (method === 'GET' ? freeSideItems() : { ok: true })],
  [/^\/free-sides\/admin\/items\/[^/]+$/, () => ({ ok: true })],
];

function match(req: Req) {
  for (const [pattern, handler] of routes) {
    if (pattern.test(req.path)) return handler(req);
  }
  return undefined;
}

const qs = (p?: Record<string, unknown>) => {
  if (!p) return '';
  const entries = Object.entries(p).filter(([, v]) => v !== undefined && v !== null);
  return entries.length ? '?' + entries.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&') : '';
};

function dispatch(method: string, rawPath: string, body?: unknown): Promise<any> {
  const [path, rawQuery] = rawPath.split('?');
  const query = new URLSearchParams(rawQuery || '');
  const month = query.get('month') || (body as any)?.month || MONTH;

  const hit = match({ path, body, method, query, month });
  if (hit === undefined) {
    // The honest failure: a screen calling an endpoint this file does not
    // supply shows its error state instead of silently rendering nothing.
    return Promise.reject(new Error(`preview: no fixture for ${method} ${path}`));
  }
  return settle(clone(hit));
}

/**
 * The object that takes `apiClient`'s place. Same five methods, same signatures
 * as the real client, so every `liveApi` call compiles and runs unchanged.
 */
export const previewApiClient = {
  get(path: string, p?: Record<string, unknown>) { return dispatch('GET', path + qs(p)); },
  post(path: string, body?: unknown) { return dispatch('POST', path, body); },
  patch(path: string, body?: unknown) { return dispatch('PATCH', path, body); },
  put(path: string, body?: unknown) { return dispatch('PUT', path, body); },
  delete(path: string, body?: unknown) { return dispatch('DELETE', path, body); },
};
