/**
 * The data the preview renders with. Shaped exactly like the real API payloads
 * (hg_ambassador_reward_summary, hg_ambassador_insights, hg_reward_cost_report,
 * hg_team_reward_proposal) so that what you see is what the components do with
 * real responses.
 *
 * Every number here is internally consistent: Adaeze's 14 sign-ups and 9
 * delivered orders score 100/100, which is Exceptional, which owes
 * 1,500 HP + 3 sides + ₦2,000. If you change one, change the rest.
 */

export const MONTH = '2026-11';
export const MONTH_NAME = 'November';
export const WEEK_START = '2026-11-23';
export const WEEK_END = '2026-11-29';
export const PREVIOUS_MONTH = '2026-10';
export const HP_RATE = 0.185;

export const LABELS: Record<string, string> = {
  exceptional: 'Exceptional',
  strong_impact: 'Strong Impact',
  active: 'Active',
  starter: 'Starter',
  none: 'No standard reward',
};

export function label(level: string) {
  return LABELS[level] || LABELS.none;
}

/* ── The score model, stated once ───────────────────────────────────────── */
export const SCORE_MODEL = [
  { key: 'signups', title: 'Sign-ups', weight: 30, hint: 'Accounts created with the ambassador’s link' },
  { key: 'orders', title: 'Orders', weight: 40, hint: 'Delivered and paid, net of refunds' },
  { key: 'participation', title: 'Participation', weight: 30, hint: 'Confirmed shares of assigned promos' },
] as const;

export const BANDS = [
  { level: 'none', min: 0, max: 19 },
  { level: 'starter', min: 20, max: 39 },
  { level: 'active', min: 40, max: 59 },
  { level: 'strong_impact', min: 60, max: 79 },
  { level: 'exceptional', min: 80, max: 100 },
] as const;

/** The package each band pays. Perfect month = 1500 HP / 3 sides / ₦2,000. */
export const PACKAGE_TABLE: Record<string, { hp: number; sides: number; naira: number }> = {
  exceptional: { hp: 1500, sides: 3, naira: 2000 },
  strong_impact: { hp: 1000, sides: 2, naira: 1500 },
  active: { hp: 500, sides: 2, naira: 1000 },
  starter: { hp: 250, sides: 1, naira: 500 },
  none: { hp: 0, sides: 0, naira: 0 },
};

/** Video milestones: 1→250, 2→500, 3+→750… capped per month. */
export const VIDEO_STEPS = [
  { videos: 0, hp: 0 },
  { videos: 1, hp: 250 },
  { videos: 2, hp: 500 },
  { videos: 3, hp: 750 },
  { videos: 4, hp: 1000 },
  { videos: 7, hp: 1000 },
];

export const AMBASSADORS = [
  {
    profile_id: 'amb-ada', full_name: 'Adaeze Okonkwo', nickname: 'Ada',
    campus_id: 'c1', campus: 'FUTA', whatsapp_phone: '2348012345678',
    month: { signups: 14, orders: 9, assigned_count: 12, seen_count: 12, shared_count: 11, completion_rate: 91.67 },
    prev: { signups: 9, orders: 6, assigned_count: 10, seen_count: 10, shared_count: 8, completion_rate: 80 },
    score: 100, level: 'exceptional',
    video: { videos: 4, hp: 1000 },
    recognitions: [{ label: 'Best Creative — 1st', hp_awarded: 2000, adjusted: false }],
    package: { hp: 1500, free_sides: 3, meal_discount: 2000 },
  },
  {
    profile_id: 'amb-tunde', full_name: 'Tunde Bakare', nickname: 'Tunde',
    campus_id: 'c1', campus: 'FUTA', whatsapp_phone: '2348023456789',
    month: { signups: 8, orders: 5, assigned_count: 10, seen_count: 9, shared_count: 8, completion_rate: 80 },
    prev: { signups: 10, orders: 6, assigned_count: 12, seen_count: 11, shared_count: 9, completion_rate: 75 },
    score: 74, level: 'strong_impact',
    video: { videos: 2, hp: 500 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 1000, free_sides: 2, meal_discount: 1500 },
  },
  {
    profile_id: 'amb-chidi', full_name: 'Chidi Eze', nickname: 'Chidi',
    campus_id: 'c1', campus: 'FUTA', whatsapp_phone: '2348034567890',
    month: { signups: 4, orders: 2, assigned_count: 8, seen_count: 6, shared_count: 5, completion_rate: 62.5 },
    prev: { signups: 3, orders: 1, assigned_count: 6, seen_count: 5, shared_count: 3, completion_rate: 50 },
    score: 43, level: 'active',
    video: { videos: 0, hp: 0 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 500, free_sides: 2, meal_discount: 1000 },
  },
  {
    profile_id: 'amb-bisi', full_name: 'Bisi Adeyemi', nickname: 'Bisi',
    campus_id: 'c1', campus: 'FUTA', whatsapp_phone: '2348045678901',
    month: { signups: 1, orders: 0, assigned_count: 4, seen_count: 2, shared_count: 1, completion_rate: 25 },
    prev: { signups: 2, orders: 1, assigned_count: 5, seen_count: 4, shared_count: 2, completion_rate: 40 },
    score: 20, level: 'starter',
    video: { videos: 1, hp: 250 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 250, free_sides: 1, meal_discount: 500 },
  },
  {
    profile_id: 'amb-nkem', full_name: 'Nkem Obi', nickname: 'Nkem',
    campus_id: 'c1', campus: 'FUTA', whatsapp_phone: '2348056789012',
    month: { signups: 0, orders: 0, assigned_count: 3, seen_count: 0, shared_count: 0, completion_rate: 0 },
    prev: { signups: 0, orders: 0, assigned_count: 2, seen_count: 1, shared_count: 0, completion_rate: 0 },
    score: 0, level: 'none',
    video: { videos: 0, hp: 0 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 0, free_sides: 0, meal_discount: 0 },
  },
];

/** Weighted contribution per ambassador — the 30/40/30 split, not a mystery. */
export function scoreParts(a: (typeof AMBASSADORS)[number]) {
  const signups = Math.min(30, (a.month.signups / 14) * 30);
  const orders = Math.min(40, (a.month.orders / 9) * 40);
  const participation = (a.month.completion_rate / 100) * 30;
  return SCORE_MODEL.map((m, i) => ({
    ...m,
    points: [signups, orders, participation][i],
  }));
}

/**
 * The month, one row per ambassador, exactly as the reporting screen receives
 * it: monthly records, never weekly rows added up.
 */
export const MONTH_ROWS = AMBASSADORS.map(a => ({
  ambassador_id: a.profile_id,
  name: a.nickname,
  full_name: a.full_name,
  signups: a.month.signups,
  orders: a.month.orders,
  assigned_count: a.month.assigned_count,
  shared_count: a.month.shared_count,
  completion_rate: a.month.completion_rate,
  videos: a.video.videos,
  score: a.score,
  level: a.level,
  level_label: label(a.level),
  package: a.package,
}));

export const WEEK_ROWS = AMBASSADORS.map(a => ({
  ambassador_id: a.profile_id,
  name: a.nickname,
  signups: Math.round(a.month.signups / 4),
  orders: Math.round(a.month.orders / 4),
  assigned_count: 3,
  shared_count: 2,
  retained_order_value: a.month.orders * 800,
}));

export const WEEK_REPORT = {
  week_start: WEEK_START,
  week_end: WEEK_END,
  month: MONTH,
  order_basis: 'Delivered and paid orders, net of completed refunds.',
  share_basis: 'Manual confirmed shares of assignments created during the week.',
  ambassadors: WEEK_ROWS,
  totals: { signups: 7, orders: 4, retained_order_value: 12800, assigned_count: 15, shared_count: 10 },
  month_rows: MONTH_ROWS,
  share_text: [
    'Holy Grills ambassador week: 2026-11-23 to 2026-11-29',
    '',
    'Together: 7 attributed signups, 4 delivered orders, ₦12,800.00 retained order value, 10/15 confirmed assignment shares.',
    '',
    'Ada: 4 signups · 2 delivered orders · 2/3 confirmed shares.',
    'Tunde: 2 signups · 1 delivered orders · 2/3 confirmed shares.',
    '',
    'Month to date (2026-11), measured whole:',
    'Ada: 14 signups · 9 delivered orders · 11/12 confirmed shares (91.67% of assignments) · score 100/100 · Exceptional.',
    'Tunde: 8 signups · 5 delivered orders · 8/10 confirmed shares (80% of assignments) · score 74/100 · Strong Impact.',
    '',
    "The month is measured as a whole, not by adding the weeks together: a week with no assignments is part of the month's participation, and four perfect weeks can still be a quarter of the month's shares.",
  ].join('\n\n'),
};

/* ── The ledger ─────────────────────────────────────────────────────────── */

export const COST_REPORT = {
  month: MONTH,
  categories: [
    {
      category: 'hp', issued: 3250, issued_cost: 601.25, redeemed: 3250, redeemed_cost: 601.25,
      outstanding: 0, outstanding_cost: 0,
      how: 'HP is a point balance. It costs the kitchen nothing until it buys a meal, so it is carried at the internal rate of ₦0.185 per point.',
      origin: 'Internal liability rate · system setting',
    },
    {
      category: 'free_side', issued: 8, issued_cost: 5200, redeemed: 5, redeemed_cost: 3250,
      outstanding: 3, outstanding_cost: 1950,
      how: 'Priced from the ingredient cost stored on the side itself. A side with no cost entered is reported as a gap, never as free.',
      origin: 'Ingredient cost · set on the menu side',
    },
    {
      category: 'meal_discount', issued: 5000, issued_cost: 5000, redeemed: 3200, redeemed_cost: 3200,
      outstanding: 1800, outstanding_cost: 1800,
      how: 'A voucher is money off a real bill, so its value is spent the moment it is used.',
      origin: 'Redemption amount · taken off the bill',
    },
  ],
  totals: { committed: 10801.25, spent: 7051.25, outstanding: 3750 },
};

export const SIDES = [
  { name: 'Coleslaw', ingredient_cost: 550, redeemed: 2, actual: 1100, category: 'Side' },
  { name: 'Plantain', ingredient_cost: 700, redeemed: 2, actual: 1400, category: 'Side' },
  { name: 'Gizzard', ingredient_cost: 900, redeemed: 1, actual: 900, category: 'Protein' },
  { name: 'Fries', ingredient_cost: 0, redeemed: 0, actual: 0, category: 'Side' },
];

export const REDEMPTIONS = [
  { id: 'r1', who: 'Ada', source: 'Monthly package · Nov', kind: 'HP', amount: '1,500 HP', cost: 277.5, when: '24 Nov' },
  { id: 'r2', who: 'Ada', source: 'Video reward · 4 videos', kind: 'HP', amount: '1,000 HP', cost: 185, when: '24 Nov' },
  { id: 'r3', who: 'Ada', source: 'Best Creative — 1st', kind: 'HP', amount: '2,000 HP', cost: 370, when: '25 Nov' },
  { id: 'r4', who: 'Tunde', source: 'Free side · Coleslaw', kind: 'Free side', amount: '1 side', cost: 550, when: '26 Nov' },
  { id: 'r5', who: 'Chidi', source: 'Free side · Plantain', kind: 'Free side', amount: '1 side', cost: 700, when: '27 Nov' },
  { id: 'r6', who: 'Bisi', source: 'Meal discount · Nov', kind: 'Meal discount', amount: '₦500', cost: 500, when: '28 Nov' },
];

/** Stacking proof: same month, several grant sources, no duplicate errors. */
export const GRANT_FEED = [
  { source: 'monthly_package', who: 'Ada', value: '1,500 HP + 3 sides + ₦2,000', at: '01 Nov 09:00', rule: 'Automatic · band exceptional' },
  { source: 'video_milestone', who: 'Ada', value: '1,000 HP', at: '01 Nov 09:00', rule: 'Automatic · 4 videos' },
  { source: 'exceptional_recognition', who: 'Ada', value: '2,000 HP', at: '25 Nov 14:10', rule: 'Admin · Funmi Adeyemi' },
  { source: 'monthly_package', who: 'Tunde', value: '1,000 HP + 2 sides + ₦1,500', at: '01 Nov 09:00', rule: 'Automatic · band strong_impact' },
  { source: 'video_milestone', who: 'Tunde', value: '500 HP', at: '01 Nov 09:00', rule: 'Automatic · 2 videos' },
];

/* ── Team rewards: KPIs already exist, monthly proposal aggregates them ──── */

export const TEAM_KPIS = [
  { key: 'design_turnaround', label: 'Design turnaround', target: '≤ 48h', actual: '31h', score: 92, weight: 30 },
  { key: 'campaign_delivery', label: 'Campaigns delivered on time', target: '≥ 90%', actual: '96%', score: 96, weight: 30 },
  { key: 'response_time', label: 'Response time', target: '≤ 2h', actual: '1.4h', score: 88, weight: 20 },
  { key: 'quality_gate', label: 'Quality gate pass rate', target: '≥ 95%', actual: '97%', score: 97, weight: 20 },
];

export const TEAM_PROPOSAL = {
  month: MONTH,
  team: 'Brand & Creative',
  members: 4,
  kpi_score: 93,
  proposed: { hp: 2000, sides: 4, cash: 25000 },
  state: 'awaiting_admin' as 'awaiting_admin' | 'approved' | 'rejected',
  rule: 'KPI-weighted average across the four tracked KPIs. Cash sits beside HP and sides — never inside them.',
};

export const TEAM_MEMBERS = [
  { name: 'Tobi Alabi', role: 'Designer', kpis: 95, hp: 500, sides: 1, cash: 6250 },
  { name: 'Ife Balogun', role: 'Brand manager', kpis: 91, hp: 500, sides: 1, cash: 6250 },
  { name: 'Sade Nwosu', role: 'Copywriter', kpis: 94, hp: 500, sides: 1, cash: 6250 },
  { name: 'Uche Obi', role: 'Videographer', kpis: 92, hp: 500, sides: 1, cash: 6250 },
];

/* ── The monthly WhatsApp message ───────────────────────────────────────── */

/**
 * The brief's template, populated from one month of records. Categories that
 * do not apply are omitted; a reward that was not earned is never printed as
 * granted (so a 0–19 month shows no reward block, not a row of zeros).
 */
export function monthlyShareText(a: (typeof AMBASSADORS)[number]) {
  const extras: string[] = [];
  if (a.video.hp) {
    extras.push(`🎬 ${a.video.videos} video${a.video.videos > 1 ? 's' : ''} created — ${a.video.hp.toLocaleString()} HP`);
  }
  a.recognitions.forEach(r => extras.push(`🏆 ${r.label} — ${r.hp_awarded.toLocaleString()} HP`));

  const earned = a.package.hp || a.package.free_sides || a.package.meal_discount;

  const lines: string[] = [
    'Good morning ❤️‍🔥',
    '',
    `*Your Contribution This Month — ${MONTH_NAME}*`,
  ];
  if (a.month.signups) lines.push(`• Sign-ups: ${a.month.signups}`);
  if (a.month.orders) lines.push(`• Completed orders: ${a.month.orders}`);
  if (a.month.assigned_count) {
    lines.push(`• Promotional shares: ${a.month.shared_count}/${a.month.assigned_count} (${a.month.completion_rate}%)`);
  }
  if (a.video.videos) lines.push(`• Videos: ${a.video.videos}`);

  lines.push('', '*Your Performance*', `• Score: ${a.score}/100`, `• Level: ${label(a.level)}`);

  if (earned) {
    lines.push('', '*Your Rewards*');
    if (a.package.hp) lines.push(`• ${a.package.hp.toLocaleString()} HP`);
    if (a.package.free_sides) lines.push(`• ${a.package.free_sides} free side credit${a.package.free_sides > 1 ? 's' : ''}`);
    if (a.package.meal_discount) lines.push(`• ₦${a.package.meal_discount.toLocaleString()} meal discount`);
    if (extras.length) lines.push(...extras.map(x => `• ${x}`));
    lines.push('', 'Credited automatically. Nothing to claim.');
  }

  lines.push(
    '',
    a.level === 'none'
      ? 'This month fell below the line for a standard reward, so there is no package — but your work still counted, and we would love to see you back next month.'
      : 'Thank you for carrying the Holy Grills flag on campus. Your consistency is the reason people trust us.',
    '',
    '— Holy Grills',
  );

  return lines.join('\n');
}
