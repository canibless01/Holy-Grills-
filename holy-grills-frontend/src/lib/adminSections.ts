/**
 * Admin section registry — single source of truth for the sidebar groups,
 * the global search's section matcher, and any other surface that needs the
 * full list of admin pages.
 *
 * Each section carries a `keywords` array so the search bar can match by
 * intent ("create menu" → menu, "multiplier" → hp, "assign batch" → delivery)
 * rather than only by the visible label.
 */
import {
  BarChart3, TrendingUp, Coins, UtensilsCrossed, Layers, Flame, Gift, Zap, Target,
  Package, Calendar, CalendarDays, ShoppingBag, Tag, ShoppingCart, Star, Users, Truck, Lock,
  Bell, Trophy, School, Store, GraduationCap, ToggleRight, SlidersHorizontal, Server,
  Boxes, Webhook, Wallet, Megaphone, UserCheck, ClipboardCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { msg } from '@/lib/messages';

// Roles allowed inside the admin panel. Sections without an explicit `roles`
// list stay admin/super-admin only — which is how the community_manager role
// gets exactly three sections and nothing else.
export const FINANCIAL_ADMIN_ROLES = ['admin', 'super_admin'];
export const AMBASSADOR_STAFF_ROLES = ['admin', 'super_admin', 'community_manager'];

export type AdminSection = {
  id: string;
  label: string;
  icon: LucideIcon;
  desc: string;
  keywords: string[];
  /** Renders the "SA" badge — editing the section requires a super admin. */
  superAdminOnly?: boolean;
  /** Roles that may see the section. Defaults to admin + super_admin. */
  roles?: string[];
};

export const ADMIN_GROUPS: Array<{ label: string | null; items: AdminSection[] }> = [
  { label: null, items: [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3, desc: 'Live overview', keywords: ['overview', 'home', 'stats', 'summary'] },
    { id: 'activity', label: msg('FE_SITE_ACTIVITY', 'Site activity'), icon: TrendingUp, desc: msg('FE_SITE_ACTIVITY_DESC', 'Visits, pages & drop-off'), keywords: ['site visits', 'visitors', 'page views', 'traffic', 'drop off', 'drop-off', 'funnel', 'daily active users', 'streaks', 'engagement'] },
    { id: 'analytics', label: 'Analytics', icon: TrendingUp, desc: 'Trends & exports', keywords: ['analytics', 'trends', 'reports', 'charts', 'data', 'export', 'dashboard', 'revenue', 'retention', 'engagement', 'demographics', 'cohort'] },
    { id: 'walletanalytics', label: 'Wallet & Funding', icon: Wallet, desc: 'Balances & projections', keywords: ['wallet analytics', 'funding', 'automatic funding', 'auto debit', 'auto deduction', 'balance', 'projection', 'ecosystem', 'liability'] },
    { id: 'deliverycosts', label: 'Delivery Costs', icon: Truck, desc: 'Costs & cushion pool', keywords: ['delivery costs', 'cushion', 'pool', 'subsidy', 'rider cost', 'trip', 'delivery budget'] },
    { id: 'economics', label: 'HP Economics', icon: Coins, desc: 'Programme cost', keywords: ['economics', 'cost', 'budget', 'programme', 'tier breakdown'] },
  ]},
  { label: 'Menu', items: [
    { id: 'menu', label: 'Menu Items', icon: UtensilsCrossed, desc: 'Food items', keywords: ['create menu', 'menu item', 'food', 'dish', 'price', 'availability', 'sold out', 'kitchen capacity'] },
    { id: 'addons', label: 'Addons & Variations', icon: Layers, desc: 'Modifiers', keywords: ['addon', 'variation', 'modifier', 'extra', 'group', 'option'] },
  ]},
  { label: 'HP & Rewards', items: [
    { id: 'hp', label: 'HP & Multipliers', icon: Flame, desc: 'Earning rates', keywords: ['multiplier', 'hp', 'points', 'earning', 'rate', 'holy points'] },
    { id: 'rewards', label: 'Rewards', icon: Gift, desc: 'Redemptions', keywords: ['reward', 'redeem', 'redemption', 'fulfill'] },
    { id: 'freecredits', label: 'Free Credits', icon: Gift, desc: 'Side credits', keywords: ['free credit', 'free side', 'side credit'] },
    { id: 'exclusivespin', label: 'Exclusive Spin', icon: Zap, desc: 'Leaderboard spin', keywords: ['spin', 'exclusive', 'wheel', 'prize pool', 'odds'] },
    { id: 'challenges', label: 'Challenges', icon: Target, desc: 'Milestones', keywords: ['challenge', 'milestone', 'badge', 'quest', 'grant'] },
    { id: 'performance', label: msg('FE_ADMIN_REWARDS_TITLE', 'Rewards & Performance'), icon: Trophy,
      // Sidebar copy is a caption, not a description: every live entry is one
      // short line, and this one ran 88 characters — a third longer than the
      // next longest — so it truncated mid-word in the rail. The full sentence
      // lives in the section header; the keywords below carry the search terms.
      desc: msg('FE_ADMIN_REWARDS_DESC', 'Issued, redeemed and still owed'),
      keywords: ['reward', 'rewards', 'score', 'level', 'ledger', 'cost', 'spend', 'commitment', 'outstanding',
                 'team reward', 'voucher', 'free side', 'side credits', 'appreciation', 'expenditure',
                 'ambassador', 'student', 'expenditure ledger'],
      roles: FINANCIAL_ADMIN_ROLES },
  ]},
  { label: 'Commerce', items: [
    { id: 'orders', label: 'Orders', icon: Package, desc: 'All orders', keywords: ['order', 'fulfillment', 'status', 'refund', 'history'] },
    { id: 'deliverypass', label: msg('FE_PASS_TITLE', 'Delivery pass'), icon: Truck, desc: msg('FE_PASS_CONFIG_TITLE', 'Delivery subscriptions'), keywords: ['subscription', 'delivery pass', 'renewal', 'membership'] },
    { id: 'wallet', label: 'Wallet', icon: Wallet, desc: 'Transactions', keywords: ['wallet', 'transaction', 'funding', 'top up', 'topup', 'credit', 'debit', 'balance', 'payment', 'ledger'] },
    { id: 'events', label: 'Events', icon: Calendar, desc: 'Campus events', keywords: ['event', 'ticket', 'tier', 'registrant', 'qr'] },
    { id: 'catering', label: 'Catering', icon: UtensilsCrossed, desc: 'Bulk requests', keywords: ['catering', 'bulk', 'request'] },
    { id: 'marketplace', label: 'Marketplace', icon: ShoppingBag, desc: 'Listings', keywords: ['marketplace', 'listing', 'sell', 'buy', 'code'] },
    { id: 'promos', label: 'Promo Codes', icon: Tag, desc: 'Discounts', keywords: ['promo', 'discount', 'code', 'coupon'] },
    { id: 'abandoned', label: 'Abandoned Carts', icon: ShoppingCart, desc: 'Recoveries', keywords: ['abandoned', 'cart', 'recovery', 'nudge'] },
    { id: 'reviews', label: 'Reviews', icon: Star, desc: 'Ratings & testimonials', keywords: ['review', 'rating', 'testimonial', 'feedback', 'promote'] },
  ]},
  { label: 'People & Ops', items: [
    { id: 'teamworkspace', label: msg('FE_TEAM_WORKSPACE', 'Team workspace'), icon: ClipboardCheck, desc: msg('FE_TEAM_ADMIN_SECTION', 'Targets, reviews & team reminders'), keywords: ['team', 'kpi', 'designer', 'brand manager', 'deadline', 'team member'] },
    { id: 'users', label: 'Users', icon: Users, desc: 'Students & staff', keywords: ['user', 'student', 'staff', 'account', 'role', 'deactivate'] },
    { id: 'delivery', label: 'Delivery', icon: Truck, desc: 'Zones & gates', keywords: ['delivery', 'zone', 'gate', 'hostel', 'batch', 'assign batch', 'delivery batch', 'fee'] },
    { id: 'orderlocks', label: 'Order Locks', icon: Lock, desc: 'Price locks', keywords: ['lock', 'price lock', 'order lock', 'reschedule'] },
    { id: 'store', label: 'Store / Stock', icon: Boxes, desc: 'Ingredients & inventory', keywords: ['store', 'stock', 'ingredient', 'inventory', 'purchase', 'usage', 'low stock', 'ledger'] },
    { id: 'notifications', label: 'Campaigns', icon: Bell, desc: 'Blasts & scheduling', keywords: ['notification', 'blast', 'campaign', 'push', 'message', 'schedule', 'segment'] },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy, desc: 'Rankings & HoF', keywords: ['leaderboard', 'rank', 'hall of fame', 'hof', 'prize'] },
  ]},
  { label: 'Ambassador Programme', items: [
    { id: 'ambassadors', label: msg('FE_ADMIN_AMBASSADORS_TITLE', 'Campus Ambassadors'), icon: UserCheck,
      desc: msg('FE_ADMIN_AMBASSADORS_DESC', 'Tag students, track referrals and review programme performance'),
      keywords: ['ambassador', 'campus ambassador', 'referral', 'tag', 'tracking link', 'milestone'],
      roles: AMBASSADOR_STAFF_ROLES },
    { id: 'ambassadorpromo', label: msg('FE_ADMIN_AMBASSADOR_PROMO_TITLE', 'Promo Distribution'), icon: Megaphone,
      desc: msg('FE_ADMIN_AMBASSADOR_PROMO_DESC', 'Create personalized promotional messages for ambassadors'),
      keywords: ['ambassador', 'promo', 'promotion', 'whatsapp', 'graphic', 'caption', 'share', 'distribution'],
      roles: AMBASSADOR_STAFF_ROLES },
    { id: 'birthdayoutreach', label: msg('FE_OUTREACH_TITLE', 'Birthday outreach'), icon: CalendarDays, desc: msg('FE_OUTREACH_DESC', 'Birthday messages & reminders'), keywords: ['birthday', 'photo', 'celebration', 'outreach', 'reminder', 'WhatsApp'], roles: AMBASSADOR_STAFF_ROLES },
    { id: 'customerwelcome', label: msg('FE_CUSTOMER_OUTREACH', 'Customer welcome'), icon: UserCheck, desc: msg('FE_CUSTOMER_OUTREACH_DESC', 'Welcome customers on WhatsApp'), keywords: ['customer', 'new users', 'welcome', 'WhatsApp', 'contact'], roles: AMBASSADOR_STAFF_ROLES },
    { id: 'ambassadorreviews', label: msg('FE_ADMIN_AMBASSADOR_REVIEWS_TITLE', 'Monthly Reviews'), icon: ClipboardCheck,
      desc: msg('FE_ADMIN_AMBASSADOR_REVIEWS_DESC', 'Activity, recommendations and reward decisions'),
      keywords: ['ambassador', 'review', 'monthly', 'recommendation', 'approve', 'reward', 'grant', 'completion'],
      roles: AMBASSADOR_STAFF_ROLES },
  ]},
  { label: 'Config', items: [
    { id: 'stores', label: msg('FE_STORE_SETUP', 'Stores & teams'), icon: Store, desc: msg('FE_STORE_OPERATIONS', 'Store operations'), keywords: ['branch', 'store', 'university', 'pickup', 'team', 'store analytics', 'store sales', 'store revenue'] },
    { id: 'campuses', label: msg('FE_CAMPUSES', 'Campuses'), icon: School, desc: msg('FE_CAMPUS_SETUP', 'Campus setup'), keywords: ['campus', 'setup', 'availability'] },
    { id: 'departments', label: 'Departments', icon: School, desc: 'Academic', keywords: ['department', 'faculty', 'academic', 'level'] },
    { id: 'storefront', label: 'Storefront', icon: Store, desc: 'Banners', keywords: ['storefront', 'banner', 'hero', 'promo section', 'early supporter', 'newsletter'] },
    { id: 'onboarding', label: 'Onboarding', icon: GraduationCap, desc: 'Gifts', keywords: ['onboarding', 'gift', 'first order', 'graduation'] },
    { id: 'flags', label: 'Feature Flags', icon: ToggleRight, desc: 'Toggles', keywords: ['flag', 'feature', 'toggle', 'feature flag'] },
    { id: 'settings', label: 'Settings', icon: SlidersHorizontal, desc: 'System', keywords: ['setting', 'config', 'system setting', 'operating hours'] },
    { id: 'academiccalendar', label: 'Academic Calendar', icon: CalendarDays, desc: 'Terms & holidays', keywords: ['academic', 'calendar', 'semester', 'exam', 'break', 'holiday', 'orientation', 'term'] },
    { id: 'webhooks', label: 'Webhook Events', icon: Webhook, desc: 'Delivery log', keywords: ['webhook', 'event', 'delivery', 'integration', 'log', 'retry'] },
    { id: 'system', label: 'System', icon: Server, desc: 'Cron & audit', keywords: ['system', 'cron', 'audit', 'log', 'server', 'job'] },
  ]},
];

// Flat list for search and other lookups.
export const ADMIN_SECTIONS = ADMIN_GROUPS.flatMap((g) => g.items);

// The sections a role may open. A section without explicit roles keeps the
// historic admin/super-admin default, so community_manager only ever sees the
// three ambassador sections. The backend independently rejects every other
// endpoint for that role — this is navigation, not the security boundary.
export const sectionsForRole = (role?: string | null) => {
  const allowed = role && FINANCIAL_ADMIN_ROLES.includes(role)
    ? ADMIN_SECTIONS
    : ADMIN_SECTIONS.filter((s) => (s.roles || FINANCIAL_ADMIN_ROLES).includes(role || ''));
  return allowed;
};

// Fuzzy section match — returns sections whose label, desc, or keywords
// include every word in the query (case-insensitive). "create menu" matches
// "Menu Items" because both "create" and "menu" appear in its keywords/label.
export const matchSections = (query) => {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean);
  return ADMIN_SECTIONS.filter((s) => {
    const haystack = [s.label, s.desc, ...(s.keywords || [])].join(' ').toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
};
