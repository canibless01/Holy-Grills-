import { Link } from 'react-router-dom';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import { usePhoto } from '@/components/public/PublicUI';
import BrandFlame from '@/components/BrandFlame';

/**
 * PublicHero, the visitor hero.
 *
 * One full-bleed frame on every width, with a photograph chosen for the shape of
 * the screen: the tall crop on a phone, the wide one on anything larger. The
 * layout is identical in both cases. Only the file changes. The scrim at the
 * bottom is what keeps the white headline readable, not a second layout.
 *
 * If the photograph is not in the repo yet, the frame renders the brand gradient
 * with the flame mark instead of an empty box.
 */
export function PublicHero({ lead }: { lead?: string }) {
  const image = PUBLIC_IMAGES.hero;
  const [failed, setFailed] = usePhoto(image.src);

  return (
    <div className="relative -mx-4 -mt-6 h-[64vh] min-h-[380px] overflow-hidden bg-foreground sm:-mx-6 sm:h-[72vh] lg:-mx-8">
      {!failed ? (
        <picture>
          {image.mobile ? <source media="(max-width: 639px)" srcSet={image.mobile} /> : null}
          <img
            src={image.src}
            alt={image.alt}
            fetchPriority="high"
            decoding="async"
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </picture>
      ) : (
        <div className="absolute inset-0 overflow-hidden bg-gradient-brand" aria-hidden="true">
          <div
            className="absolute inset-0 opacity-[0.16]"
            style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #ffffff 0 1px, transparent 1px)', backgroundSize: '26px 26px' }}
          />
          <BrandFlame className="absolute -right-6 top-8 h-52 w-52 text-white/20 sm:h-72 sm:w-72" />
        </div>
      )}
      <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.88)_0%,rgba(0,0,0,0.6)_36%,rgba(0,0,0,0.16)_72%,transparent_100%)]" aria-hidden="true" />

      <div className="absolute inset-0 flex flex-col justify-end px-4 pb-6 pt-10 sm:px-6 sm:pb-8 lg:px-8">
        <h1 className="max-w-xl font-heading text-3xl font-extrabold leading-[1.05] text-white text-balance sm:text-4xl lg:text-5xl">
          Campus life is better{' '}
          <span className="hero-title-gradient">when you&rsquo;re part of it.</span>
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-white/85 sm:text-base">
          {lead || 'Good food, rewards and campus experiences in one place.'}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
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
    </div>
  );
}

export default PublicHero;
