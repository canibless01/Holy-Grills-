import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, Menu as MenuIcon, ShoppingCart, X, Flame, LogIn, ArrowRight } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import ModalPortal from '@/components/ModalPortal';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { AVAILABILITY_TONE, EXPLORE_DESTINATIONS, PUBLIC_HEADER_LINKS } from '@/config/publicNav';

/**
 * PublicHeader — the shell a visitor sees BEFORE signing in.
 *
 * Structure follows the reconciliation brief: logo · Explore · About · FAQs ·
 * Sign In · Cart · Order Food. It deliberately does not render the customer tab
 * bar, dashboard, orders or rewards — those belong to the authenticated
 * experience (Layout picks the shell from `isAuthenticated`).
 *
 * Visual language: the same header height (h-16), wordmark, blur surface and
 * gradient CTA as the app, finished with a brand hairline under the bar, pill
 * links with an active state, and an Explore panel that leads with the platform
 * idea instead of a bare link list.
 *
 * Behaviour:
 *   · Explore is a disclosure (button + panel), not a hover menu, so it works
 *     with touch and keyboard.
 *   · Everything closes on route change, Escape and outside click.
 *   · On phones the whole nav moves into one sheet; the sheet is portalled to
 *     <body> because the sticky header carries a transform.
 */
export default function PublicHeader() {
  const { cartCount } = useHolyGrill();
  const { pathname } = useLocation();
  const [exploreOpen, setExploreOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const exploreRef = useRef<HTMLDivElement | null>(null);

  // Any navigation closes both overlays, including same-page and back/forward.
  useEffect(() => {
    setExploreOpen(false);
    setSheetOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (exploreRef.current && !exploreRef.current.contains(event.target as Node)) setExploreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setExploreOpen(false);
      setSheetOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // The sheet covers the page, so the page behind it must not scroll.
  useEffect(() => {
    if (!sheetOpen || typeof document === 'undefined') return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [sheetOpen]);

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to.split('#')[0]));
  const exploreActive = isActive('/explore') || isActive('/food') || isActive('/holy-points');

  return (
    <header className="sticky top-0 z-40 bg-card/90 backdrop-blur-xl">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <Link to="/" className="flex items-center shrink-0" aria-label="Holy Grills home">
          <BrandLogo size="h-8 w-auto max-w-[100px] sm:max-w-[150px]" />
        </Link>

        {/* Centre nav — desktop */}
        <nav aria-label="Public" className="hidden md:flex items-center gap-1 rounded-full border border-border/70 bg-background/60 p-1">
          <div className="relative" ref={exploreRef}>
            <button
              type="button"
              onClick={() => setExploreOpen((open) => !open)}
              aria-expanded={exploreOpen}
              aria-controls="public-explore-panel"
              className={`flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                exploreActive ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Explore
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${exploreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {exploreOpen && (
              <div
                id="public-explore-panel"
                className="absolute left-1/2 -translate-x-1/2 top-full mt-3 w-[23rem] overflow-hidden rounded-3xl border border-border bg-card shadow-card"
              >
                <div className="bg-gradient-dark px-4 py-3">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">The platform</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-beige-soft/85">
                    One student ecosystem — food, rewards, events and a developing marketplace.
                  </p>
                </div>
                <div className="p-2">
                  <Link
                    to="/explore"
                    className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider text-primary hover:bg-primary/5"
                  >
                    Explore Holy Grills
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                  <ul className="mt-1 space-y-0.5">
                    {EXPLORE_DESTINATIONS.map((item) => (
                      <li key={item.to}>
                        <Link to={item.to} className="block rounded-2xl px-3 py-2 transition-colors hover:bg-muted">
                          <span className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-sm font-bold text-foreground">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${AVAILABILITY_TONE[item.availability].dot}`} aria-hidden="true" />
                              {item.label}
                            </span>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${AVAILABILITY_TONE[item.availability].chip}`}>
                              {item.status}
                            </span>
                          </span>
                          <span className="mt-0.5 block pl-3.5 text-xs leading-relaxed text-muted-foreground">{item.blurb}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>

          {PUBLIC_HEADER_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              aria-current={isActive(link.to) ? 'page' : undefined}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                isActive(link.to) ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Right actions */}
        <div className="flex items-center gap-1.5">
          <Link
            to="/login"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] font-bold text-foreground border border-border hover:border-primary/40 transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            Sign In
          </Link>

          <Link
            to="/cart"
            className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-muted active:scale-95 transition-all"
            aria-label={cartCount > 0 ? `Cart, ${cartCount} item${cartCount === 1 ? '' : 's'}` : 'Cart'}
          >
            <ShoppingCart className="w-[18px] h-[18px] text-foreground" aria-hidden="true" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 right-0 min-w-[17px] h-[17px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                {cartCount > 9 ? '9+' : cartCount}
              </span>
            )}
          </Link>

          <Link
            to="/menu"
            className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-gradient-cta text-white text-[13px] font-bold shadow-glow"
          >
            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
            Order Food
          </Link>

          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-expanded={sheetOpen}
            aria-controls="public-nav-sheet"
            className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full border border-border text-foreground active:scale-95 transition-all"
          >
            <MenuIcon className="w-[18px] h-[18px]" aria-hidden="true" />
            <span className="sr-only">Open navigation</span>
          </button>
        </div>
      </div>

      {/* Brand hairline — ties the bar to the hero below it. */}
      <div className="h-px w-full bg-gradient-to-r from-primary/60 via-accent/60 to-transparent" aria-hidden="true" />

      {/* Mobile sheet */}
      {sheetOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] md:hidden">
            <div className="absolute inset-0 hg-scrim" onClick={() => setSheetOpen(false)} aria-hidden="true" />
            <aside
              id="public-nav-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              className="absolute right-0 top-0 h-full w-[88%] max-w-sm bg-card shadow-2xl flex flex-col"
            >
              <div className="relative shrink-0 overflow-hidden bg-gradient-dark px-4 pb-5 pt-4">
                <div className="flex items-start justify-between">
                  <BrandLogo size="h-7 w-auto max-w-[110px]" />
                  <button
                    type="button"
                    onClick={() => setSheetOpen(false)}
                    className="min-w-[40px] min-h-[40px] -mt-1 -mr-1 flex items-center justify-center rounded-full text-white/80 hover:bg-white/10"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                    <span className="sr-only">Close navigation</span>
                  </button>
                </div>
                <p className="mt-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">Made With More Than Flame</p>
                <p className="mt-1 text-xs leading-relaxed text-beige-soft/80">Food is where it begins. Participation is the point.</p>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
                <Link to="/menu" className="flex items-center justify-center gap-1.5 w-full py-3 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
                  <Flame className="w-4 h-4" aria-hidden="true" />
                  Order Food
                </Link>

                <div className="grid grid-cols-2 gap-2">
                  {PUBLIC_HEADER_LINKS.map((link) => (
                    <Link key={link.to} to={link.to} className="px-3 py-2.5 rounded-2xl border border-border bg-background/60 text-sm font-bold text-center text-foreground">
                      {link.label}
                    </Link>
                  ))}
                  <Link to="/explore" className="px-3 py-2.5 rounded-2xl border border-border bg-background/60 text-sm font-bold text-center text-foreground">
                    Explore
                  </Link>
                  <Link to="/login" className="px-3 py-2.5 rounded-2xl border border-primary/30 bg-primary/10 text-sm font-bold text-center text-primary">
                    Sign In
                  </Link>
                </div>

                <div>
                  <p className="px-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground">Inside Holy Grills</p>
                  <ul className="mt-2 space-y-1">
                    {EXPLORE_DESTINATIONS.map((item) => (
                      <li key={item.to}>
                        <Link to={item.to} className="flex items-start gap-3 rounded-2xl px-3 py-2.5 hover:bg-muted transition-colors">
                          <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${AVAILABILITY_TONE[item.availability].dot}`} aria-hidden="true" />
                          <span className="min-w-0">
                            <span className="block text-sm font-bold text-foreground">{item.label}</span>
                            <span className="block text-xs leading-relaxed text-muted-foreground">{item.blurb}</span>
                            <span className="block mt-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.status}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link to="/cart" className="flex items-center justify-between px-3 py-2.5 rounded-2xl border border-border text-sm font-bold text-foreground">
                  <span className="flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4" aria-hidden="true" /> Cart
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{cartCount}</span>
                </Link>
              </div>
            </aside>
          </div>
        </ModalPortal>
      )}
    </header>
  );
}
