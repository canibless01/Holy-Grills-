import { useMessages } from '@/lib/messages';
import { Outlet, useLocation } from 'react-router-dom';
import PromoFlyerPopup from './storefront/PromoFlyerPopup';
import TopNav from './TopNav';
import BottomNav from './BottomNav';
import Footer from './Footer';
import PublicHeader from './public/PublicHeader';
import PublicFooter from './public/PublicFooter';
import { useCampus } from '@/lib/campusContext';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import MascotCelebrationOverlay from './mascot/MascotCelebrationOverlay';
import SundayClosureNotice from './SundayClosureNotice';

/**
 * Layout — the ONE shell. Authentication state decides which navigation the
 * visitor gets; it is not a second application.
 *
 *   signed out → PublicHeader + PublicFooter   (no bottom tab bar, no account nav)
 *   signed in  → TopNav + BottomNav + Footer   (the existing customer app)
 *
 * `isAuthenticated` is false during the build-time pre-render and during
 * hydration, so the pre-rendered HTML is always the public shell and the first
 * client render agrees with it.
 *
 * Public pages are reachable in both states: a signed-in customer keeps the
 * tab bar and account controls while reading About, FAQs or News.
 */
export default function Layout() {
  useMessages();
  const { campusId } = useCampus();
  const { isAuthenticated } = useHolyGrill();
  const { pathname } = useLocation();
  // Preserve contact controls while the saved campus resolves after a reload.
  const staticPage = ['/faq', '/contact', '/terms', '/newsletter/unsubscribe'].includes(pathname);
  return (
    <div className="min-h-[100dvh] bg-background flex flex-col">
      {/* Keyboard users get past the header in one Tab, in both shells. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-background"
      >
        Skip to content
      </a>
      {isAuthenticated ? <TopNav /> : <PublicHeader />}
      <main id="main-content" tabIndex={-1} className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 flex-1 focus:outline-none" style={{
        paddingTop: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
        // The floating tab bar owns the bottom of the screen only when a
        // customer is signed in, so public pages reserve less space.
        paddingBottom: isAuthenticated
          ? 'calc(7rem + env(safe-area-inset-bottom, 0px))'
          : 'calc(2rem + env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'calc(1rem + env(safe-area-inset-left, 0px))',
        paddingRight: 'calc(1rem + env(safe-area-inset-right, 0px))',
      }}>
        <Outlet key={staticPage ? 'static' : campusId || 'global'} />
      </main>
      {isAuthenticated ? <Footer /> : <PublicFooter />}
      {isAuthenticated && <BottomNav />}
      <MascotCelebrationOverlay />
      <PromoFlyerPopup />
      <SundayClosureNotice />
    </div>
  );
}
