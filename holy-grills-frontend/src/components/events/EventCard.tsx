import { Calendar, MapPin, Flame, Star, Clock3 } from 'lucide-react';
import { formatNaira } from '@/lib/hgUtils';
import { msg } from '@/lib/messages';

const day = (value: string) => new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric' }).format(new Date(value));
const month = (value: string) => new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', month: 'short' }).format(new Date(value));
const clock = (value: string) => new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' }).format(new Date(value));

/** "Today", "Tomorrow", "in 3 days" — the answer people actually want. */
function whenIs(value: string) {
  if (!value) return '';
  const start = new Date(value);
  if (!Number.isFinite(start.getTime())) return '';
  const days = Math.floor((new Date(start).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return msg('FE_EVENTS_TODAY', 'Today');
  if (days === 1) return msg('FE_EVENTS_TOMORROW', 'Tomorrow');
  if (days > 1 && days < 7) return msg('FE_EVENTS_IN_DAYS', 'In {n} days', { n: days });
  return '';
}

/**
 * EventCard — one event, sized to compare with its neighbours.
 *
 * The old card was a full-width 16:9 poster followed by a description and a
 * footer: at most one and a half events per screen, so "what is on this week?"
 * meant scrolling. This is a horizontal card — date block, then title, place and
 * price — so a two-column grid shows six at once. The poster still appears, but
 * as a thumbnail beside the title rather than as the whole card.
 *
 * `list_events` returns a lightweight column set (no is_paid/ticket_price on
 * every row), so price and HP only render when the backend provides them.
 */
export default function EventCard({ event, onClick }: { event: any; onClick: () => void }) {
  const price = event.ticket_price ?? null;
  const hasPrice = event.is_paid != null && price != null;
  const isFree = hasPrice ? (!event.is_paid || price === 0) : true;
  const hpReward = event.hp_reward ?? 0;
  const soon = whenIs(event.starts_at);

  return (
    <button
      onClick={onClick}
      className="group flex w-full items-stretch gap-0 overflow-hidden rounded-2xl border border-border bg-card text-left transition hover:border-primary/30 hover:shadow-card active:scale-[0.995]"
    >
      {/* Date block: the first thing anyone looks for. */}
      <span className="flex w-14 shrink-0 flex-col items-center justify-center gap-0.5 border-r border-border bg-secondary/50 py-3">
        <span className="font-heading text-lg font-extrabold leading-none tabular-nums">{day(event.starts_at)}</span>
        <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{month(event.starts_at)}</span>
        {soon && <span className="mt-1 rounded bg-primary/10 px-1 text-[8px] font-extrabold text-primary">{soon}</span>}
      </span>

      <span className="flex min-w-0 flex-1 items-center gap-2.5 p-2.5">
        {event.image_url && (
          <img src={event.image_url} alt="" loading="lazy"
            className="hidden h-14 w-14 shrink-0 rounded-xl object-cover sm:block" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-1.5">
            <span className="line-clamp-2 flex-1 font-heading text-[13px] font-extrabold leading-snug">{event.title}</span>
            {event.is_featured && <Star className="mt-0.5 h-3 w-3 shrink-0 fill-accent text-accent" aria-label={msg('FE_EVENTS_FEATURED', 'Featured')} />}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><Clock3 className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />{clock(event.starts_at)}</span>
            {event.location && <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="h-2.5 w-2.5 shrink-0" aria-hidden="true" /><span className="truncate">{event.location}</span></span>}
          </span>
          <span className="mt-1.5 flex items-center gap-1.5">
            {hasPrice && (
              <span className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${isFree ? 'bg-success/15 text-success' : 'bg-secondary text-foreground'}`}>
                {isFree ? msg('FE_EVENTS_FREE', 'Free') : formatNaira(price)}
              </span>
            )}
            {hpReward > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded bg-primary/5 px-1.5 py-0.5 text-[9px] font-extrabold text-primary">
                <Flame className="h-2.5 w-2.5" aria-hidden="true" />+{hpReward} HP
              </span>
            )}
          </span>
        </span>
      </span>
    </button>
  );
}

export { Calendar };
