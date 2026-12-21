import { Link } from 'react-router-dom';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import { usePhoto } from '@/components/public/PublicUI';
import BrandFlame from '@/components/BrandFlame';

/**
 * PublicHero, the visitor hero.
 *
 * The owner's photography arrives as portrait phone frames, not wide press
 * shots. Stretching a portrait across a 1440px frame is what makes a photo read
 * as texture, so the desktop hero is a split: the words sit on the brand
 * gradient and the photograph keeps its own 4:5 frame at a size it can fill
 * sharply. On a phone the same frame goes full bleed behind the headline, where
 * the portrait shape is exactly right.
 */
function HeroCopy({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  return (
    <div className={tone === 'light' ? 'text-white' : 'text-foreground'}>
      <h1 className="max-w-xl font-heading text-3xl font-extrabold leading-[1.05] text-balance sm:text-4xl lg:text-5xl">
        Campus life is better{' '}
        <span className="hero-title-gradient">when you&rsquo;re part of it.</span>
      </h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-white/85 sm:mt-3 sm:text-base">
        Good food, rewards and campus experiences in one place.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2 sm:mt-5">
        <Link
          to="/menu"
          className="rounded-full bg-gradient-cta px-5 py-2.5 text-sm font-bold text-white shadow-lg transition-transform hover:scale-[1.03] active:scale-95"
        >
          Explore the Menu
        </Link>
        <Link
          to="/explore"
          className="rounded-full border border-white/30 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:border-white/60"
        >
          Explore Holy Grills
        </Link>
      </div>
    </div>
  );
}

export function PublicHero({ lead }: { lead?: string }) {
  const image = PUBLIC_IMAGES.hero;
  const [failed, setFailed] = usePhoto(image.src);

  return (
    <div className="-mx-4 -mt-6 sm:-mx-6 lg:-mx-8">
      {/* Phone: the portrait frame full bleed, headline over the scrim. */}
      <div className="relative h-[62vh] min-h-[400px] overflow-hidden bg-foreground sm:hidden">
        {!failed ? (
          <img
            src={image.src}
            alt={image.alt}
            fetchPriority="high"
            decoding="async"
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-brand" aria-hidden="true">
            <div
              className="absolute inset-0 opacity-[0.16]"
              style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #ffffff 0 1px, transparent 1px)', backgroundSize: '26px 26px' }}
            />
            <BrandFlame className="absolute -right-6 top-8 h-52 w-52 text-white/20" />
          </div>
        )}
        <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.88)_0%,rgba(0,0,0,0.6)_36%,rgba(0,0,0,0.16)_72%,transparent_100%)]" aria-hidden="true" />
        <div className="absolute inset-0 flex flex-col justify-end px-4 pb-6">
          <HeroCopy />
          {lead && <p className="mt-2 text-sm text-white/85">{lead}</p>}
        </div>
      </div>

      {/* Tablet and desktop: words left, photograph in its own frame right. */}
      <div className="relative hidden overflow-hidden bg-gradient-brand sm:block">
        <div
          className="absolute inset-0 opacity-[0.14]"
          style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #ffffff 0 1px, transparent 1px)', backgroundSize: '26px 26px' }}
          aria-hidden="true"
        />
        <BrandFlame className="absolute -left-10 -top-10 h-64 w-64 text-white/10" />
        <div className="relative mx-auto grid max-w-6xl grid-cols-2 items-center gap-10 px-8 py-12 lg:gap-14 lg:px-10 lg:py-14">
          <div className="pl-2 lg:pl-4">
            <HeroCopy />
            {lead && <p className="mt-2 text-sm text-white/85">{lead}</p>}
          </div>
          <div className="relative mx-auto w-full max-w-[420px]">
            <div className="relative aspect-[4/5] overflow-hidden rounded-3xl border border-white/15 shadow-2xl">
              {!failed ? (
                <img
                  src={image.src}
                  alt={image.alt}
                  fetchPriority="high"
                  decoding="async"
                  onError={() => setFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(120%_120%_at_78%_12%,#E2401A_0%,#B21F05_45%,#6A1F00_100%)]">
                  <BrandFlame className="h-24 w-24 text-white/70" />
                </div>
              )}
            </div>
            <div className="absolute -bottom-3 -left-3 rounded-2xl bg-white/95 px-3.5 py-2 text-[11px] font-extrabold uppercase tracking-wider text-foreground shadow-lg">
              Grilled on open flame
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PublicHero;
