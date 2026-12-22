import NativeNavigation from '@/native/NativeNavigation';
import EngagementTracker from '@/components/engagement/EngagementTracker';
import PushSoftPrompt from '@/components/notifications/PushSoftPrompt';
import EventReleaseGate from '@/components/EventReleaseGate';
import { lazy, Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import ScrollToTop from './components/ScrollToTop';
import { HolyGrillProvider } from '@/lib/HolyGrillContext';
import { CampusProvider } from '@/lib/campusContext';
import Layout from '@/components/Layout';
import CampusScope from '@/components/CampusScope';
import AmbassadorClickTracker from '@/components/AmbassadorClickTracker';
import Contact from '@/pages/Contact';
import InstallPrompt from '@/components/InstallPrompt';
import GuidedTour from '@/components/tour/GuidedTour';
import CookieConsent from '@/components/CookieConsent';
import RequireAuth from '@/components/RequireAuth';
import { SoundProvider } from '@/lib/SoundProvider';
import ErrorBoundary from '@/components/ErrorBoundary';
import ClientOnly from '@/components/ClientOnly';

// Eager imports — the entry-critical screens render with no per-route
// Suspense spinner. Everything else is split at the route (see below).
import ReferralEntry from '@/components/ReferralEntry';
import RootRoute from '@/components/RootRoute';
const Kitchen = lazy(() => import('@/pages/Kitchen'));
const Rider = lazy(() => import('@/pages/Rider'));
const AndroidDownload = lazy(() => import('@/pages/AndroidDownload'));
const Admin = lazy(() => import('@/pages/Admin'));
const TeamWorkspace = lazy(() => import('@/team/TeamWorkspace'));
const VendorDashboard = lazy(() => import('@/pages/VendorDashboard'));
const EventManager = lazy(() => import('@/pages/EventManager'));
import Login from '@/pages/Login';
import Register from '@/pages/Register';

// Route-level code splitting — each non-entry page loads on first visit,
// which keeps the initial JS to the landing/auth screens instead of the
// whole app. <Suspense> below renders the app skeleton during the fetch.
const Menu = lazy(() => import('@/pages/Menu'));
const ItemDetail = lazy(() => import('@/pages/ItemDetail'));
const Cart = lazy(() => import('@/pages/Cart'));
const Checkout = lazy(() => import('@/pages/Checkout'));
const OrderConfirmation = lazy(() => import('@/pages/OrderConfirmation'));
const Orders = lazy(() => import('@/pages/Orders'));
const OrderDetail = lazy(() => import('@/pages/OrderDetail'));
const TrackOrders = lazy(() => import('@/pages/TrackOrders'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Home = lazy(() => import('@/pages/Home'));
const HpEducation = lazy(() => import('@/pages/HpEducation'));
const Rewards = lazy(() => import('@/pages/Rewards'));
const Leaderboard = lazy(() => import('@/pages/Leaderboard'));
const Wallet = lazy(() => import('@/pages/Wallet'));
const Marketplace = lazy(() => import('@/pages/Marketplace'));
const MarketplaceDetail = lazy(() => import('@/pages/MarketplaceDetail'));
const Events = lazy(() => import('@/pages/Events'));
const EventGroupBooking = lazy(() => import('@/pages/EventGroupBooking'));
const EventDetail = lazy(() => import('@/pages/EventDetail'));
const TierDetail = lazy(() => import('@/pages/TierDetail'));
const Profile = lazy(() => import('@/pages/Profile'));
const Addresses = lazy(() => import('@/pages/Addresses'));
const NotificationPreferences = lazy(() => import('@/pages/NotificationPreferences'));
const Notifications = lazy(() => import('@/pages/Notifications'));
const Referrals = lazy(() => import('@/pages/Referrals'));
const OrderLocks = lazy(() => import('@/pages/OrderLocks'));
const Squads = lazy(() => import('@/pages/Squads'));
const Streak = lazy(() => import('@/pages/Streak'));
const HallOfFame = lazy(() => import('@/pages/HallOfFame'));
const FAQ = lazy(() => import('@/pages/FAQ'));
const TermsPrivacy = lazy(() => import('@/pages/TermsPrivacy'));
const OurStory = lazy(() => import('@/pages/OurStory'));
const NewsletterUnsubscribe = lazy(() => import('@/pages/NewsletterUnsubscribe'));
const CateringStatus = lazy(() => import('@/pages/CateringStatus'));
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'));
// Public information pages (readable signed in or out — they never require a
// campus, an account or any account data).
const Explore = lazy(() => import('@/pages/Explore'));
const About = lazy(() => import('@/pages/About'));
const OurFounder = lazy(() => import('@/pages/OurFounder'));
const OurEcosystem = lazy(() => import('@/pages/OurEcosystem'));
const FoodOrdering = lazy(() => import('@/pages/FoodOrdering'));
const HolyPoints = lazy(() => import('@/pages/HolyPoints'));
const Businesses = lazy(() => import('@/pages/Businesses'));
const ExploreMarketplace = lazy(() => import('@/pages/ExploreMarketplace'));
const PublicEvents = lazy(() => import('@/pages/PublicEvents'));
const News = lazy(() => import('@/pages/News'));
const NewsArticle = lazy(() => import('@/pages/NewsArticle'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));

const AppRoutes = () => {
  const location = useLocation();
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-background"><div className="w-10 h-10 rounded-xl bg-muted animate-pulse" /></div>}>
    <Routes key={location.state?.nativePaymentReturn || 'normal'}>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/signup" element={<Register />} />
      <Route path="/r/:code" element={<ReferralEntry />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route element={<Layout />}>
        {/* The root URL is the public homepage, and only that. A signed-in
            customer is redirected to their dashboard by RootRoute. */}
        <Route path="/" element={<RootRoute />} />
        {/* Domain 0 — campus-scoped routes. Guests get the non-cancelable
            CampusGate before these; authenticated users are scoped by their
            own campus_id. Static pages (FAQ, Terms, Our Story) stay open. */}
        <Route element={<CampusScope />}>
          <Route path="/menu" element={<Menu />} />
          <Route path="/menu/:id" element={<ItemDetail />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route element={<EventReleaseGate />}>
          <Route path="/events" element={<Events />} />
          <Route path="/events/tiers/:tierId" element={<TierDetail />} />
          <Route path="/events/:id/group/:groupId" element={<EventGroupBooking />} />
          <Route path="/events/:id" element={<EventDetail />} />
          </Route>
          <Route path="/catering/:requestId" element={<CateringStatus />} />
          <Route path="/marketplace" element={<Marketplace />} />
          <Route path="/vendor" element={<VendorDashboard />} />
          <Route path="/marketplace/:id" element={<MarketplaceDetail />} />
        </Route>
        <Route path="/order-confirmation/:id" element={<OrderConfirmation />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/track-orders" element={<TrackOrders />} />
        {/* Public company + ecosystem pages. Deliberately outside
            <CampusScope>: they are campus-independent, so a visitor reads them
            without being asked to pick a campus, and a signed-in customer
            reaches them without leaving the app. */}
        <Route path="/explore" element={<Explore />} />
        <Route path="/explore/marketplace" element={<ExploreMarketplace />} />
        <Route path="/explore/events" element={<PublicEvents />} />
        <Route path="/about" element={<About />} />
        <Route path="/our-founder" element={<OurFounder />} />
        <Route path="/our-ecosystem" element={<OurEcosystem />} />
        <Route path="/food" element={<FoodOrdering />} />
        <Route path="/holy-points" element={<HolyPoints />} />
        <Route path="/businesses" element={<Businesses />} />
        <Route path="/news" element={<News />} />
        <Route path="/news/:slug" element={<NewsArticle />} />
        <Route path="/faq" element={<FAQ />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/android" element={<AndroidDownload />} />
        <Route path="/terms" element={<TermsPrivacy />} />
        <Route path="/our-story" element={<OurStory />} />
        <Route path="/newsletter/unsubscribe" element={<NewsletterUnsubscribe />} />
        {/* Authenticated student routes */}
        <Route element={<RequireAuth />}>
          <Route path="/dashboard" element={<Dashboard />} />
          {/* The original customer homepage, kept whole and moved behind the
              session. It is not in any navigation; the dashboard is the landing
              screen. Deep links and older bookmarks to /home still resolve. */}
          <Route path="/home" element={<Home />} />
          <Route path="/hp-education" element={<HpEducation />} />
          <Route path="/rewards" element={<Rewards />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/addresses" element={<Addresses />} />
          <Route path="/notification-preferences" element={<NotificationPreferences />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/referrals" element={<Referrals />} />
          <Route path="/order-locks" element={<OrderLocks />} />
          <Route path="/squads" element={<Squads />} />
          <Route path="/streak" element={<Streak />} />
          <Route path="/hall-of-fame" element={<HallOfFame />} />
        </Route>
      </Route>
      <Route element={<RequireAuth />}><Route path="/team" element={<TeamWorkspace />} /></Route>
      <Route path="/admin" element={<Admin />} />
      <Route path="/community-manager" element={<Admin communityWorkspace />} />
      <Route path="/event-manager" element={<EventManager />} />
      <Route path="/kitchen" element={<Kitchen />} />
      <Route path="/rider" element={<Rider />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </Suspense>
  );
};

/**
 * AppProviders — everything above the router. Shared by the browser entry
 * (App, below) and the pre-render entry (src/entry-server.tsx) so a
 * server-rendered page hydrates into the exact same tree.
 *
 * DOM-only chrome (toasts, install prompt, cookie banner) sits behind
 * <ClientOnly> so the server markup and React's first client pass agree.
 */
export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClientInstance}>
        {children}
        <ClientOnly>
          <Toaster />
        </ClientOnly>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

/**
 * AppShell — the routed part of the app, router-agnostic: the browser entry
 * wraps it in <BrowserRouter>, the pre-render entry in <StaticRouter>.
 */
export function AppShell() {
  return (
    <SoundProvider>
      <HolyGrillProvider>
        <CampusProvider>
          <NativeNavigation />
          <ScrollToTop />
          <AmbassadorClickTracker />
          <EngagementTracker />
          <AppRoutes />
          <PushSoftPrompt />
          <GuidedTour />
        </CampusProvider>
        <ClientOnly>
          <InstallPrompt />
          <CookieConsent />
        </ClientOnly>
      </HolyGrillProvider>
    </SoundProvider>
  );
}

function App() {
  return (
    <AppProviders>
      <Router>
        <AppShell />
      </Router>
    </AppProviders>
  )
}

export default App
