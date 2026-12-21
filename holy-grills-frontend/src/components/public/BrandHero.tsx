import { Link } from 'react-router-dom';
import { ArrowRight, Flame, MapPin } from 'lucide-react';
import { useStorefrontContent } from '@/hooks/useStorefrontContent';
import { bannerSlides } from '@/lib/bannerSlides';

/**
 * BrandHero — the logged-out homepage hero.
 *
 * Two rules from the brief meet here:
 *
 *  1. The hero must be complete the moment the page renders. The build-time
 *     pre-render runs no API calls, so the hero uses a static brand cover
 *     (`/og-cover.jpg`, a real Holy Grills asset) and its own headline, body
 *     copy and calls to action. No skeleton, no shift, no empty `<h1>`.
 *
 *  2. The admin-managed hero image stays authoritative. When the storefront
 *     banner query answers, the backend slide image replaces the static cover.
 *     If the request fails, the static cover simply stays — a fallback, never a
 *     replacement, and never an access-controlled read.
 *
 * The static cover carries the wordmark on its left third, so the fallback is
 * cropped from the right (grill + flame) instead of stacking a second logo
 * beside the page heading.
 */
const STATIC_COVER = '/og-cover.jpg';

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

export default function BrandHero() {
  const banners = useStorefrontContent('banners');
  const managed = backendHeroImage(banners.data);
  const image = managed?.src || STATIC_COVER;
  const mobileImage = managed?.mobile || '';

  return (
    <section aria-labelledby="brand-hero-heading" className="relative isolate overflow-hidden rounded-3xl border border-border bg-foreground shadow-card">
      <div className="absolute inset-0 -z-10">
        <picture>
          {mobileImage ? <source media="(max-width: 640px)" srcSet={mobileImage} /> : null}
          <img
            src={image}
            alt=""
            width={1600}
            height={900}
            loading="eager"
            decoding="async"
            className={`w-full h-full object-cover ${managed ? 'object-center' : 'object-right'}`}
          />
        </picture>
        <div className="absolute inset-0 bg-gradient-to-tr from-foreground/95 via-foreground/70 to-foreground/25" aria-hidden="true" />
      </div>

      <div className="px-5 py-12 sm:px-10 sm:py-16 lg:px-14 lg:py-20 max-w-2xl">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white">
          <MapPin className="w-3 h-3" aria-hidden="true" />
          FUTA · Akure · Nigeria
        </p>

        <h1 id="brand-hero-heading" className="font-heading font-extrabold text-white text-3xl sm:text-4xl lg:text-5xl leading-[1.05] tracking-tight mt-4">
          Campus life is better when you&rsquo;re part of it.
        </h1>

        <p className="mt-4 text-sm sm:text-base text-white/85 leading-relaxed max-w-xl">
          Holy Grills is a student ecosystem built around campus participation. Discover food, people,
          events, businesses and experiences around you.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <Link to="/explore" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
            Explore Holy Grills
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <Link to="/menu" className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-white text-foreground text-sm font-bold">
            <Flame className="w-4 h-4 text-primary" aria-hidden="true" />
            Order Food
          </Link>
        </div>

        <p className="mt-5 text-xs text-white/70">
          Order as a guest or create an account — whichever suits you.
        </p>
      </div>
    </section>
  );
}
