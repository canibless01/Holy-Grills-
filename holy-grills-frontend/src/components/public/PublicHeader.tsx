import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, Menu as MenuIcon, ShoppingCart, X, Utensils, LogIn, ArrowRight } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { EXPLORE_DESTINATIONS } from '@/config/publicNav';
import { PublicLogo } from '@/components/public/PublicUI';

/**
 * PublicHeader, the visitor shell.
 *
 * Same height, wordmark, blur surface and gradient CTA as the signed-in app. The
 * header carries only three things a visitor needs: Explore (one disclosure),
 * About, FAQs, plus sign-in, cart and ordering.
 *
 * The phone sheet is grouped by intent rather than repeating the desktop menu:
 * Order · Learn · Company · Account. Four short groups, no status chips, no
 * duplicate links.
 */
const SHEET_GROUPS: { heading: string; links: { to: string; label: string }[] }[] = [
  {
    heading: 'Order',
    links: [
      { to: '/menu', label: 'Menu' },
      { to: '/track-orders', label: 'Track an order' },
      { to: '/faq', label: 'FAQs' },
    ],
  },
  {
    heading: 'Learn',
    links: [
      { to: '/food', label: 'Food & ordering' },
      { to: '/holy-points', label: 'Holy Points' },
      { to: '/explore/events', label: 'Events' },
      { to: '/explore/marketplace', label: 'Marketplace' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { to: '/about', label: 'About' },
      { to: '/our-founder', label: 'Founder' },
      { to: '/news', label: 'News' },
      { to: '/businesses', label: 'Partnerships' },
    ],
  },
];

export default function PublicHeader() {
  const { cartCount } = useHolyGrill();
  const { pathname } = useLocation();
  const [exploreOpen, setExploreOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const exploreRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!sheetOpen || typeof document === 'undefined') return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [sheetOpen]);

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to.split('#')[0]));
  const exploreActive = ['/explore', '/food', '/holy-points', '/explore/events'].some(isActive);

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-card/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex shrink-0 items-center" aria-label="Holy Grills home">
          <PublicLogo />
        </Link>

        <nav aria-label="Public" className="hidden items-center gap-1 md:flex">
          <div className="relative" ref={exploreRef}>
            <button
              type="button"
              onClick={() => setExploreOpen((open) => !open)}
              aria-expanded={exploreOpen}
              aria-controls="public-explore-panel"
              className={`flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                exploreActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Explore
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${exploreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {exploreOpen && (
              <div id="public-explore-panel" className="absolute left-1/2 top-full mt-2 w-[20rem] -translate-x-1/2 overflow-hidden rounded-2xl bg-card border border-border shadow-card">
                <ul className="p-1.5">
                  {EXPLORE_DESTINATIONS.map((item) => (
                    <li key={item.to}>
                      <Link to={item.to} className="block rounded-xl px-3 py-2 transition-colors hover:bg-muted">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-foreground">{item.label}</span>
                          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.status}</span>
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{item.blurb}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link to="/explore" className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-primary">
                  Explore Holy Grills <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          <Link
            to="/about"
            aria-current={isActive('/about') ? 'page' : undefined}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${isActive('/about') ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
          >
            About
          </Link>
          <Link
            to="/faq"
            aria-current={isActive('/faq') ? 'page' : undefined}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${isActive('/faq') ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
          >
            FAQs
          </Link>
        </nav>

        <div className="flex items-center gap-1.5">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-2 text-xs font-bold text-foreground transition-colors hover:border-primary/40 sm:px-3 sm:text-[13px]"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" /> Sign in
          </Link>
          <Link
            to="/register"
            className="hidden items-center rounded-full px-2 py-2 text-xs font-bold text-primary hover:underline md:inline-flex md:text-[13px]"
          >
            Create account
          </Link>
          <Link
            to="/cart"
            className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full transition-all hover:bg-muted active:scale-95"
            aria-label={cartCount > 0 ? `Cart, ${cartCount} item${cartCount === 1 ? '' : 's'}` : 'Cart'}
          >
            <ShoppingCart className="h-[18px] w-[18px] text-foreground" aria-hidden="true" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 right-0 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-extrabold tabular-nums text-primary-foreground">
                {cartCount > 9 ? '9+' : cartCount}
              </span>
            )}
          </Link>
          <Link to="/menu" className="hidden items-center gap-1.5 rounded-full bg-gradient-cta px-4 py-2.5 text-[13px] font-bold text-white shadow-glow sm:inline-flex">
            <Utensils className="h-3.5 w-3.5" aria-hidden="true" /> Explore the Menu
          </Link>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-expanded={sheetOpen}
            aria-controls="public-nav-sheet"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-border text-foreground transition-all active:scale-95 md:hidden"
          >
            <MenuIcon className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="sr-only">Open navigation</span>
          </button>
        </div>
      </div>

      {sheetOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[60] md:hidden">
            <div className="absolute inset-0 hg-scrim" onClick={() => setSheetOpen(false)} aria-hidden="true" />
            <aside id="public-nav-sheet" role="dialog" aria-modal="true" aria-label="Menu" className="absolute right-0 top-0 flex h-full w-[86%] max-w-sm flex-col bg-card shadow-2xl">
              <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
                <PublicLogo />
                <button type="button" onClick={() => setSheetOpen(false)} className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full hover:bg-muted">
                  <X className="h-5 w-5" aria-hidden="true" />
                  <span className="sr-only">Close navigation</span>
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
                <div className="grid grid-cols-2 gap-2">
                  <Link to="/menu" className="col-span-2 flex items-center justify-center gap-1.5 rounded-full bg-gradient-cta py-3 text-sm font-bold text-white shadow-glow">
                    <Utensils className="h-4 w-4" aria-hidden="true" /> Explore the Menu
                  </Link>
                  <Link to="/login" className="rounded-full border border-border py-2.5 text-center text-sm font-bold text-foreground">Sign in</Link>
                  <Link to="/register" className="rounded-full bg-gradient-cta py-2.5 text-center text-sm font-bold text-white shadow-glow">Create account</Link>
                  <Link to="/cart" className="flex items-center justify-center gap-1.5 rounded-full border border-border py-2.5 text-sm font-bold text-foreground">
                    Cart <span className="text-xs text-muted-foreground tabular-nums">{cartCount}</span>
                  </Link>
                </div>

                {SHEET_GROUPS.map((group) => {
                  const open = openGroups.includes(group.heading);
                  return (
                    <div key={group.heading} className="overflow-hidden rounded-xl border border-border">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenGroups((prev) => (open ? prev.filter((h) => h !== group.heading) : [...prev, group.heading]))}
                        className="flex w-full items-center justify-between px-3 py-3 text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground"
                      >
                        {group.heading}
                        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                      {open && (
                        <ul className="space-y-0.5 border-t border-border px-1.5 py-1.5">
                          {group.links.map((link) => (
                            <li key={link.to}>
                              <Link to={link.to} className="flex items-center justify-between rounded-xl px-2.5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted">
                                {link.label}
                                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        </ModalPortal>
      )}
    </header>
  );
}
