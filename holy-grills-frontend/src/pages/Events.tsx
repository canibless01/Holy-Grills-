import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, RefreshCw, CalendarDays } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import EventsSkeleton from '@/components/skeletons/EventsSkeleton';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import EventCard from '@/components/events/EventCard';
import MyEvents from '@/components/events/MyEvents';
import CateringRequestModal from '@/components/events/CateringRequestModal';
import MascotStandee from '@/components/mascot/MascotStandee';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { msg } from '@/lib/messages';

/** Head data for /events — the same object the pre-render writes. */
const META = metaForPath('/events');

const unwrap = (res) => {
  if (Array.isArray(res)) return res;
  if (res?.data && Array.isArray(res.data)) return res.data;
  if (res?.events && Array.isArray(res.events)) return res.events;
  return [];
};

/** Monday-based start of the week a date falls in, as a plain yyyy-mm-dd. */
const weekOf = (value) => {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const FILTERS = [
  { id: 'all', label: msg('FE_EVENTS_FILTER_ALL', 'All') },
  { id: 'week', label: msg('FE_EVENTS_FILTER_WEEK', 'This week') },
  { id: 'month', label: msg('FE_EVENTS_FILTER_MONTH', 'This month') },
  { id: 'free', label: msg('FE_EVENTS_FILTER_FREE', 'Free') },
];

/**
 * Events — what is on, in one screen.
 *
 * Previously: a hero headline, a full-width stack of poster cards (one and a
 * half per screen) and a Discover/My Events toggle. There was no way to ask
 * "what is on this week" or "what is free", which are the only two questions a
 * student has. Now: one filter row that answers them, a two-column grid of
 * compact cards, and My Events kept as a switch because a ticket list is a
 * different job from browsing.
 */
export default function Events() {
  const navigate = useNavigate();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [showCatering, setShowCatering] = useState(false);
  const [tab, setTab] = useState('discover');
  const [filter, setFilter] = useState('all');
  const { isAuthenticated } = useHolyGrill();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setEvents(unwrap(await liveApi.events.list()));
    } catch (e) {
      console.error(e);
      setLoadError(e?.message || msg('FE_EVENTS_LOAD_FAILED', 'Could not load events'));
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const now = new Date();
    const thisWeek = weekOf(now);
    const nextWeek = weekOf(new Date(now.getTime() + 7 * 86400000));
    return events.filter((event) => {
      const start = new Date(event.starts_at);
      if (!Number.isFinite(start.getTime())) return filter === 'all';
      if (filter === 'week') return weekOf(event.starts_at) === thisWeek;
      if (filter === 'month') return start.getMonth() === now.getMonth() && start.getFullYear() === now.getFullYear();
      if (filter === 'free') return event.is_paid === false || event.ticket_price === 0;
      if (filter === 'upcoming') return weekOf(event.starts_at) >= thisWeek && weekOf(event.starts_at) < nextWeek;
      return true;
    });
  }, [events, filter]);

  if (loading) return <EventsSkeleton />;

  return (
    <div className="mx-auto max-w-3xl animate-fade-in space-y-3">
      <SEO title={META.title} description={META.description} path={META.path} />

      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="hg-eyebrow">{msg('FE_EVENTS_EYEBROW', 'Events')}</span>
          <h1 className="mt-0.5 font-heading text-xl font-extrabold text-foreground">{msg('FE_EVENTS_TITLE', 'Somewhere to be.')}</h1>
          <p className="text-xs text-muted-foreground">{msg('FE_EVENTS_SUB', 'Go with your people.')}</p>
        </div>
        <button
          onClick={() => setShowCatering(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-[11px] font-bold text-primary-foreground transition active:scale-95"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />{msg('FE_CATERING_REQUEST_ACTION', 'Request catering')}
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-1.5">
        {isAuthenticated && (
          <div className="flex rounded-full bg-secondary/60 p-0.5">
            {[['discover', msg('FE_EVENTS_DISCOVER', 'Discover')], ['mine', msg('FE_EVENTS_MINE', 'My events')]].map(([id, label]) => (
              <button key={id} onClick={() => setTab(id)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${tab === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        {tab === 'discover' && events.length > 0 && (
          <>
            <span className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={`rounded-full border px-2.5 py-1.5 text-[11px] font-bold transition ${filter === f.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                {f.label}
              </button>
            ))}
          </>
        )}
      </div>

      {tab === 'mine' && isAuthenticated ? (
        <MyEvents />
      ) : loadError ? (
        <div className="py-10 text-center">
          <MascotStandee mascot="thinking" className="mx-auto mb-3 h-24 w-24" alt="" />
          <p className="text-sm font-semibold text-foreground">{msg('FE_EVENTS_SLIPPED', 'Something slipped. Try again.')}</p>
          <button onClick={load} className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-4 py-2 text-[11px] font-bold text-white transition active:scale-95">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />{msg('FE_PLATFORM_RETRY', 'Try again')}
          </button>
        </div>
      ) : shown.length === 0 ? (
        <div className="py-10 text-center">
          {events.length > 0
            ? <CalendarDays className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" aria-hidden="true" />
            : <MascotStandee mascot="thinking" className="mx-auto mb-3 h-24 w-24" alt="" />}
          <p className="text-sm font-semibold text-foreground">
            {events.length > 0 ? msg('FE_EVENTS_NONE_MATCH', 'Nothing matches that filter.') : msg('FE_EVENTS_NONE', 'Nothing on yet. Check back.')}
          </p>
          {events.length > 0 && (
            <button onClick={() => setFilter('all')} className="mt-2 text-[11px] font-bold text-primary">
              {msg('FE_EVENTS_SHOW_ALL', 'Show all events')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {shown.map((event) => (
            <EventCard key={event.id} event={event} onClick={() => navigate(`/events/${event.slug || event.id}`)} />
          ))}
        </div>
      )}

      <CateringRequestModal open={showCatering} onClose={() => setShowCatering(false)} />
    </div>
  );
}
