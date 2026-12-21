import { Flame } from 'lucide-react';
import { formatNaira } from '@/lib/hgUtils';
import { menuImage, menuImageSet } from '@/lib/menuImages';

/**
 * MealCard — the public, read-only menu tile used on the logged-out homepage and
 * the Food & Ordering page.
 *
 * It is deliberately not a second menu implementation: it renders only what the
 * backend returns (name, description, price, photo, availability) and every
 * action leads to the real `/menu/:id` record, where options, campus rules and
 * the cart live. Prices and availability are never computed here.
 */
export default function MealCard({ item, onOpen }: { item: any; onOpen: () => void }) {
  const soldOut = item.is_sold_out === true || item.is_available === false;
  const image = menuImage(item.image_url, 480);
  const imageSet = menuImageSet(item.image_url);

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl bg-card border border-border shadow-card h-full">
      <div className="relative aspect-[4/3] bg-muted">
        {image ? (
          <img
            src={image}
            srcSet={imageSet}
            sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 260px"
            alt={item.name}
            width={480}
            height={360}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">
            <Flame className="w-5 h-5 opacity-40" aria-hidden="true" />
          </div>
        )}
        {soldOut && (
          <span className="absolute inset-0 flex items-center justify-center bg-foreground/60 text-white text-[11px] font-extrabold uppercase tracking-wider">
            Sold out
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3">
        <h3 className="font-heading font-extrabold text-sm text-foreground leading-snug">{item.name}</h3>
        {item.description && (
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed line-clamp-2">
            {String(item.description).split('\n')[0]}
          </p>
        )}
        <div className="mt-auto pt-2.5 flex items-center justify-between gap-2">
          <span className="text-sm font-extrabold text-foreground tabular-nums">{formatNaira(item.price)}</span>
          <button
            type="button"
            onClick={onOpen}
            className="text-[11px] font-bold text-primary hover:underline"
          >
            {soldOut ? 'View item' : 'Choose options'} <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </article>
  );
}
