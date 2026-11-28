import { Link } from 'react-router-dom';
import { LogOut, Users, ExternalLink } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import AdminCampusSelector from '@/components/admin/AdminCampusSelector';
import InlineNotificationBell from '@/components/InlineNotificationBell';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { msg } from '@/lib/messages';

const STAFF_HOME: Record<string, { to: string; label: string }> = {
  admin: { to: '/admin', label: msg('FE_TEAM_STAFF_PANEL', 'Staff panel') },
  super_admin: { to: '/admin', label: msg('FE_TEAM_STAFF_PANEL', 'Staff panel') },
  community_manager: { to: '/community-manager', label: msg('FE_CM_WORKSPACE', 'Community manager workspace') },
  kitchen: { to: '/kitchen', label: msg('FE_TEAM_KITCHEN', 'Kitchen panel') },
  rider: { to: '/rider', label: msg('FE_TEAM_RIDER', 'Rider panel') },
  event_organizer: { to: '/event-manager', label: msg('FE_ORG_TITLE', 'Event workspace') },
};

/**
 * TeamHeader — the same strip the admin, kitchen, rider and event panels use, so
 * the team workspace reads as one more panel in the same product instead of a
 * separate site: wordmark, the panel's own name, campus scope where it applies,
 * the notification bell, the way back to their other panel, the student site and
 * sign out. The previous team page carried its own bespoke header with a giant
 * "Staff panel" pill, which is what made it feel detached.
 */
export default function TeamHeader({ subtitle }: { subtitle?: string }) {
  const { user, logout } = useHolyGrill();
  const staff = user ? STAFF_HOME[user.role] : undefined;
  const financial = ['admin', 'super_admin'].includes(user?.role);
  const iconLink = 'flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold text-muted-foreground transition hover:bg-primary/10 hover:text-primary';

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandLogo size="admin" className="hidden shrink-0 sm:block" />
          <div className="min-w-0 leading-tight">
            <h1 className="truncate font-heading text-sm font-extrabold sm:text-base">
              {msg('FE_TEAM_WORKSPACE', 'Team workspace')}
            </h1>
            <p className="truncate text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-[11px]">
              {subtitle || msg('FE_TEAM_HEADER_SUB', 'Your week, your proof, your team')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {financial && <AdminCampusSelector />}
          <InlineNotificationBell />
          <Link to="/" className={iconLink} aria-label={msg('FE_PANEL_STUDENT', 'View student page')} title={msg('FE_PANEL_STUDENT', 'View student page')}>
            <ExternalLink className="h-4 w-4" />
            <span className="hidden lg:inline">{msg('FE_PANEL_STUDENT', 'View student page')}</span>
          </Link>
          {staff && (
            <Link to={staff.to} className={iconLink} aria-label={staff.label} title={staff.label}>
              <Users className="h-4 w-4" />
              <span className="hidden lg:inline">{staff.label}</span>
            </Link>
          )}
          <button onClick={() => void logout()} className={`${iconLink} hover:bg-destructive/10 hover:text-destructive`} aria-label={msg('FE_TEAM_SIGN_OUT', 'Sign out')} title={msg('FE_TEAM_SIGN_OUT', 'Sign out')}>
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
