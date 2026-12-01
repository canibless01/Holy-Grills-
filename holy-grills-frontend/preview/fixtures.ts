/**
 * The data the preview renders with. Shaped exactly like the real API payloads
 * (hg_ambassador_reward_summary, hg_ambassador_insights, hg_reward_cost_report)
 * so that what you see is what the components do with real responses.
 */

export const MONTH = '2026-11';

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

export const AMBASSADORS = [
  {
    profile_id: 'amb-ada', full_name: 'Adaeze Okonkwo', nickname: 'Ada',
    campus_id: 'c1', whatsapp_phone: '2348012345678',
    month: { signups: 14, orders: 9, assigned_count: 12, seen_count: 12, shared_count: 11, completion_rate: 91.67 },
    score: 100, level: 'exceptional',
    video: { videos: 4, hp: 1000 },
    recognitions: [{ label: 'Best Creative — 1st', hp_awarded: 2000, adjusted: false }],
    package: { hp: 1500, free_sides: 3, meal_discount: 2000 },
  },
  {
    profile_id: 'amb-tunde', full_name: 'Tunde Bakare', nickname: 'Tunde',
    campus_id: 'c1', whatsapp_phone: '2348023456789',
    month: { signups: 8, orders: 5, assigned_count: 10, seen_count: 9, shared_count: 8, completion_rate: 80 },
    score: 74, level: 'strong_impact',
    video: { videos: 2, hp: 500 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 1000, free_sides: 2, meal_discount: 1500 },
  },
  {
    profile_id: 'amb-chidi', full_name: 'Chidi Eze', nickname: 'Chidi',
    campus_id: 'c1', whatsapp_phone: '2348034567890',
    month: { signups: 4, orders: 2, assigned_count: 8, seen_count: 6, shared_count: 5, completion_rate: 62.5 },
    score: 43, level: 'active',
    video: { videos: 0, hp: 0 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 500, free_sides: 2, meal_discount: 1000 },
  },
  {
    profile_id: 'amb-bisi', full_name: 'Bisi Adeyemi', nickname: 'Bisi',
    campus_id: 'c1', whatsapp_phone: '2348045678901',
    month: { signups: 1, orders: 0, assigned_count: 4, seen_count: 2, shared_count: 1, completion_rate: 25 },
    score: 20, level: 'starter',
    video: { videos: 1, hp: 250 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 250, free_sides: 1, meal_discount: 500 },
  },
  {
    profile_id: 'amb-nkem', full_name: 'Nkem Obi', nickname: 'Nkem',
    campus_id: 'c1', whatsapp_phone: '2348056789012',
    month: { signups: 0, orders: 0, assigned_count: 3, seen_count: 0, shared_count: 0, completion_rate: 0 },
    score: 0, level: 'none',
    video: { videos: 0, hp: 0 },
    recognitions: [] as { label: string; hp_awarded: number; adjusted: boolean }[],
    package: { hp: 0, free_sides: 0, meal_discount: 0 },
  },
];

export const COST_REPORT = {
  month: MONTH,
  categories: [
    { category: 'hp', issued: 3250, issued_cost: 601.25, redeemed: 3250, redeemed_cost: 601.25,
      outstanding: 0, outstanding_cost: 0,
      how: 'HP is a point balance. It costs the kitchen nothing until it buys a meal, so it is carried at the internal rate of ₦0.185 per point.' },
    { category: 'free_side', issued: 8, issued_cost: 5200, redeemed: 5, redeemed_cost: 3250,
      outstanding: 3, outstanding_cost: 1950,
      how: 'Priced from the ingredient cost stored on the side itself. A side with no cost entered is reported as a gap, never as free.' },
    { category: 'meal_discount', issued: 5000, issued_cost: 5000, redeemed: 3200, redeemed_cost: 3200,
      outstanding: 1800, outstanding_cost: 1800,
      how: 'A voucher is money off a real bill, so its value is spent the moment it is used.' },
  ],
  totals: { committed: 10801.25, spent: 7051.25, outstanding: 3750 },
};

export const WEEK_REPORT = {
  week_start: '2026-11-23', week_end: '2026-11-29', month: MONTH,
  order_basis: 'Delivered and paid orders, net of completed refunds.',
  share_basis: 'Manual confirmed shares of assignments created during the week.',
  ambassadors: AMBASSADORS.map(a => ({
    ambassador_id: a.profile_id, name: a.nickname,
    signups: Math.round(a.month.signups / 4), orders: Math.round(a.month.orders / 4),
    retained_order_value: a.month.orders * 800, assigned_count: 3, shared_count: 2,
  })),
  totals: { signups: 7, orders: 4, retained_order_value: 12800, assigned_count: 15, shared_count: 10 },
  month_rows: AMBASSADORS.map(a => ({
    ambassador_id: a.profile_id, name: a.nickname,
    signups: a.month.signups, orders: a.month.orders,
    assigned_count: a.month.assigned_count, shared_count: a.month.shared_count,
    completion_rate: a.month.completion_rate, score: a.score,
    level: a.level, level_label: label(a.level),
  })),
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

/** The monthly WhatsApp report the brief asks for, in the established format. */
export function monthlyShareText(a: typeof AMBASSADORS[number]) {
  const extras: string[] = [];
  if (a.video.hp) {
    extras.push(`🎬 ${a.video.videos} video${a.video.videos > 1 ? 's' : ''} created — ${a.video.hp.toLocaleString()} HP`);
  }
  a.recognitions.forEach(r => extras.push(`🏆 ${r.label} — ${r.hp_awarded.toLocaleString()} HP`));

  const lines: string[] = [
    `*HOLY GRILLS — ${MONTH} AMBASSADOR REPORT*`,
    '',
    `Hello ${a.nickname}, thank you for everything you did in November.`,
    '',
    '*Your month*',
    `• Sign-ups generated: ${a.month.signups}`,
    `• Completed orders: ${a.month.orders}`,
    `• Campaign sharing: ${a.month.shared_count}/${a.month.assigned_count} assignments (${a.month.completion_rate}%)`,
  ];
  if (a.video.videos) lines.push(`• Videos created: ${a.video.videos}`);

  lines.push('', '*Performance*', `• Score: ${a.score}/100`, `• Level: ${label(a.level)}`, '');

  lines.push('*Your reward package*');
  if (a.package.hp) lines.push(`• ${a.package.hp.toLocaleString()} HP`);
  if (a.package.free_sides) lines.push(`• ${a.package.free_sides} free side credit${a.package.free_sides > 1 ? 's' : ''}`);
  if (a.package.meal_discount) lines.push(`• ₦${a.package.meal_discount.toLocaleString()} meal discount`);
  if (!a.package.hp && !a.package.free_sides && !a.package.meal_discount) {
    lines.push('• No standard package this month');
  }

  if (extras.length) lines.push('', '*Extra recognition*', ...extras.map(x => `• ${x}`));

  lines.push('', a.level === 'none'
    ? 'This month fell below the line for a standard reward, so there is no package — but your work still counted, and we would love to see you back in December.'
    : 'Your package has been credited to your account automatically. Nothing to claim.');
  lines.push('', 'Thank you for flying the Holy Grills flag on campus. 🧡');

  return lines.join('\n');
}
