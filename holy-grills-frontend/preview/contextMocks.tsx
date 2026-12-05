/**
 * Preview-only stand-ins for the two app contexts.
 *
 * The real providers make network calls on mount (session restore, campuses,
 * notifications). The preview exists to show the *chrome* and the screens, so
 * it supplies the same context shapes with the values an admin would have.
 *
 * If the real providers ever grow a key these screens read, the screen will
 * show it as missing here rather than silently inventing a default — that is
 * the failure this file is designed to make loud.
 */
import { createContext, useContext, type ReactNode } from 'react';

const noop = () => {};
const asyncNoop = async () => {};

/* ── The signed-in admin ─────────────────────────────────────────────────── */

export const PreviewHolyGrillContext = createContext<any>(null);

const ADMIN_USER = {
  id: 'preview-admin-0001',
  full_name: 'Funmi Adeyemi',
  nickname: 'Funmi',
  role: 'super_admin',
  campus_id: 'preview-campus-futa',
  campus_name: 'FUTA',
  avatar_url: null,
  email: 'admin@holygrills.test',
};

const ctxValue = {
  featureVersion: 1,
  tiersVersion: 1,
  user: ADMIN_USER,
  isLoading: false,
  cart: { items: [], subtotal: 0 },
  cartCount: 0,
  hpBalance: 0,
  wallet: null,
  notifications: [],
  unreadCount: 0,
  streak: null,
  systemSettings: {},
  getSetting: (_k: string, fallback?: unknown) => fallback,
  getStringSetting: (_k: string, fallback?: string) => fallback,
  getBoolSetting: (_k: string, fallback?: boolean) => fallback,
  savedItems: [],
  isAuthenticated: true,
  login: asyncNoop,
  register: asyncNoop,
  logout: noop,
  refreshUser: asyncNoop,
  refreshStreak: asyncNoop,
  refreshCart: asyncNoop,
  refreshHp: asyncNoop,
  refreshWallet: asyncNoop,
  refreshNotifications: asyncNoop,
  refreshSavedItems: asyncNoop,
  addToCart: asyncNoop,
  updateCartItem: asyncNoop,
  removeFromCart: asyncNoop,
  clearCart: asyncNoop,
  toggleSavedItem: asyncNoop,
  removeSavedItem: asyncNoop,
  moveSavedToCart: asyncNoop,
  isSavedItem: () => false,
  markNotificationRead: asyncNoop,
  markAllNotificationsRead: asyncNoop,
};

export function PreviewHolyGrillProvider({ children }: { children?: ReactNode }) {
  return (
    <PreviewHolyGrillContext.Provider value={ctxValue}>
      {children}
    </PreviewHolyGrillContext.Provider>
  );
}

export function usePreviewHolyGrill() {
  const ctx = useContext(PreviewHolyGrillContext);
  if (!ctx) throw new Error('usePreviewHolyGrill must be used within PreviewHolyGrillProvider');
  return ctx;
}

/* ── The campus the admin is scoped to ───────────────────────────────────── */

export const PREVIEW_CAMPUS = {
  id: 'preview-campus-futa',
  name: 'FUTA',
  short_name: 'FUTA',
  city: 'Akure',
  state: 'Ondo',
};

export const PreviewCampusContext = createContext<any>(null);

const campusValue = {
  campuses: [PREVIEW_CAMPUS],
  campusId: PREVIEW_CAMPUS.id,
  campus: PREVIEW_CAMPUS,
  adminCampusId: PREVIEW_CAMPUS.id,
  adminCampus: PREVIEW_CAMPUS,
  selectCampus: noop,
  selectAdminCampus: noop,
  clearAdminCampus: noop,
  loading: false,
};

export function PreviewCampusProvider({ children }: { children?: ReactNode }) {
  return (
    <PreviewCampusContext.Provider value={campusValue}>
      {children}
    </PreviewCampusContext.Provider>
  );
}

export function usePreviewCampus() {
  const ctx = useContext(PreviewCampusContext);
  if (!ctx) throw new Error('usePreviewCampus must be used within PreviewCampusProvider');
  return ctx;
}
