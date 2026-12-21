import { Link } from 'react-router-dom';
import { ArrowRight, Check, Flame, ShoppingBag, Ticket } from 'lucide-react';
import MascotStandee from '@/components/mascot/MascotStandee';
import { PageHero } from '@/components/public/PublicUI';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { bannerSlides } from '@/lib/bannerSlides';

/**
 * BrandHero — the logged-out homepage hero.
 *
 * Photo hero: a real Holy Grills grill photograph behind a scrim, the company
 * headline split into a white run and a brand-gradient tail, two calls to action,
 * and a glass "start here" panel that spells out guest ordering in three steps.
 * The mascot stands over the bottom edge so the hero does not read as a flat
 * banner.
 *
 * Two rules from the brief still hold:
 *
 *  1. Complete on first paint. The build-time pre-render runs no API calls, so
 *     the hero uses the static campus photograph (`/photos/campus-grill.jpg`,
 *     plus its portrait crop on phones) and static copy —
 *     no skeleton, no shift, no empty `<h1>`.
 *  2. The admin-managed hero image stays authoritative. When the storefront
 *     banner query answers, the backend slide image replaces the static cover;
 *     if the request fails the static cover simply stays (fallback, never a
 *     replacement, never an authenticated read).
 */
/** Real photography from the brand's own campus set, not a generic stock hero. */
const STATIC_COVER = '/photos/campus-grill.jpg';
const STATIC_COVER_MOBILE = '/photos/campus-grill-mobile.jpg';

function backendHeroImage(banners: unknown): { src: string; mobile: string } | null {
  if (!Array.isArray(banners)) return null;
  const active = banners.filter((b: any) => b && b.is_active !== false && (b.placement || 'hero') === 'hero');
  for (const banner of active) {
    for (const slide of bannerSlides(banner)) {
      if (slide.image_url) return { src: slide.image_url, mobile: slide.mobile_image_url || '' };
    }
  }
  return null;
}

const STEPS = [
  { icon: Flame, label: 'Browse the menu for your campus' },
  { icon: ShoppingBag, label: 'Check out as a guest — no account needed' },
  { icon: Ticket, label: 'Track it with the code we send you' },
];

export function BrandHero() {
  const banners = useStorefrontContent('banners');
  const managed = backendHeroImage(banners.data);
  const image = managed?.src || STATIC_COVER;
  const imageMobile = managed?.mobile || (managed ? undefined : STATIC_COVER_MOBILE);

  return (
    <div className="relative">
      <PageHero
        tone="image"
        image={image}
        imageMobile={imageMobile}
        imagePosition={managed ? 'center' : '58% center'}
        eyebrow="FUTA · Akure · Nigeria"
        title="Campus life is better when you’re"
        accent="part of it."
        lead="Holy Grills is a student ecosystem built around campus participation. Discover food, people, events, businesses and experiences around you."
        actions={
          <>
            <Link to="/explore" className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-3 text-sm font-bold text-foreground">
              Explore Holy Grills
              <ArrowRight className="h-4 w-4 text-primary" aria-hidden="true" />
            </Link>
            <Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
              <Flame className="h-4 w-4" aria-hidden="true" />
              Order Food
            </Link>
          </>
        }
        footnotes="No account required to order. An account is only needed for order history, Holy Points and rewards."
        aside={
          <div className="rounded-3xl border border-white/20 bg-white/10 p-4 backdrop-blur-md">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F2B84B]">Start here</p>
            <ul className="mt-2.5 space-y-2.5">
              {STEPS.map((step) => (
                <li key={step.label} className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white">
                    <step.icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="text-xs leading-relaxed text-white/90">{step.label}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-center gap-1.5 border-t border-white/15 pt-2.5 text-[11px] text-white/70">
              <Check className="h-3.5 w-3.5 text-[#F2B84B]" aria-hidden="true" />
              Guest checkout stays available
            </p>
          </div>
        }
      />
      <MascotStandee mascot="waving" className="pointer-events-none absolute -bottom-8 right-5 hidden w-24 sm:block sm:w-28" alt="Holy Grills mascot waving" />
    </div>
  );
}

export default BrandHero;
