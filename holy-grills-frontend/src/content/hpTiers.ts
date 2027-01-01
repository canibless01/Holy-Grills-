/**
 * The four loyalty tiers, as the product actually configures them.
 *
 * Every number here comes from the codebase, not from marketing:
 *   - thresholds: the tier ladder documented in `app/routes/analytics.py`
 *     (Ember 0 / Flame 2,500 / Blaze 7,500 / Holy 20,000 HP earned in the
 *     120-day window). The live values are rows in `hp_tiers` and are loaded
 *     from `GET /hp/tiers` on mount, overriding these defaults.
 *   - multiplier, birthday HP and monthly perks: `DEFAULT_TIER_PERKS` in
 *     `holy-grills-backend/app/services/tier_service.py`.
 *
 * Nothing here is invented. If an operator changes a tier in the programme,
 * the page picks the new threshold and multiplier up from the API.
 */

export type PublicTier = {
  slug: 'ember' | 'flame' | 'blaze' | 'holy';
  name: string;
  minPoints: number;
  multiplier: number;
  birthdayHp: number;
  monthlyBonusHp: number;
  freeSidesMonthly: number;
  monthlyFreeDelivery: boolean;
  summary: string;
  benefits: string[];
};

export const TIER_DEFAULTS: PublicTier[] = [
  {
    slug: 'ember',
    name: 'Ember',
    minPoints: 0,
    multiplier: 1,
    birthdayHp: 100,
    monthlyBonusHp: 0,
    freeSidesMonthly: 0,
    monthlyFreeDelivery: false,
    summary: 'Where everyone starts. The account exists, the points start landing.',
    benefits: ['100 HP birthday gift', 'No monthly perk by default'],
  },
  {
    slug: 'flame',
    name: 'Flame',
    minPoints: 2500,
    multiplier: 1.08,
    birthdayHp: 150,
    monthlyBonusHp: 50,
    freeSidesMonthly: 0,
    monthlyFreeDelivery: false,
    summary: 'Steady orders turn into a monthly bonus and a faster-earning rate.',
    benefits: ['1.08× food HP', '50 HP every month', '150 HP birthday gift'],
  },
  {
    slug: 'blaze',
    name: 'Blaze',
    minPoints: 7500,
    multiplier: 1.15,
    birthdayHp: 200,
    monthlyBonusHp: 0,
    freeSidesMonthly: 1,
    monthlyFreeDelivery: false,
    summary: 'A visible step up: better earning and a side on the house each month.',
    benefits: ['1.15× food HP', '1 free side credit monthly', '200 HP birthday gift'],
  },
  {
    slug: 'holy',
    name: 'Holy',
    minPoints: 20000,
    multiplier: 1.25,
    birthdayHp: 250,
    monthlyBonusHp: 0,
    freeSidesMonthly: 1,
    monthlyFreeDelivery: true,
    summary: 'The top of the ladder: best earning rate, free side and free delivery.',
    benefits: ['1.25× food HP', '1 free side credit monthly', 'Monthly free delivery', '250 HP birthday gift'],
  },
];

export const formatPoints = (points: number) => (points || 0).toLocaleString('en-NG');

export const tierRangeLabel = (tier: PublicTier, all: PublicTier[]) => {
  const index = all.findIndex((entry) => entry.slug === tier.slug);
  const next = all[index + 1];
  if (!next) return `${formatPoints(tier.minPoints)}+ HP`;
  return `${formatPoints(tier.minPoints)} – ${formatPoints(next.minPoints - 1)} HP`;
};

/** Merge the live programme rows (GET /hp/tiers) over the code defaults. */
export const mergeLiveTiers = (rows: any[]): PublicTier[] => {
  if (!Array.isArray(rows) || !rows.length) return TIER_DEFAULTS;
  const bySlug = new Map(rows.map((row) => [String(row.slug || row.name || '').toLowerCase(), row]));
  const merged = TIER_DEFAULTS.map((tier) => {
    const row: any = bySlug.get(tier.slug);
    if (!row) return tier;
    const multiplier = Number(row.earn_multiplier);
    return {
      ...tier,
      name: row.name || tier.name,
      minPoints: Number.isFinite(Number(row.min_points)) ? Number(row.min_points) : tier.minPoints,
      multiplier: Number.isFinite(multiplier) && multiplier > 0 ? multiplier : tier.multiplier,
    };
  });
  return merged.sort((a, b) => a.minPoints - b.minPoints);
};
