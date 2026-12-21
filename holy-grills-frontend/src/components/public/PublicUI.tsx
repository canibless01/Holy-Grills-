import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, Flame } from 'lucide-react';

/**
 * Public UI kit
 * ============================================================================
 * The public pages are new; their visual language is not. Everything here is
 * assembled from the surfaces the signed-in app already uses:
 *
 *   `bg-gradient-cta` / `bg-gradient-brand` / `bg-gradient-dark` /
 *   `bg-gradient-soft` / `bg-gradient-gold`, `hg-eyebrow`, the 2xl/3xl radii,
 *   `shadow-card` / `shadow-glow`, the mascot assets, and the same type scale.
 *
 * The point of the kit is composition, not decoration: a page is a sequence of
 * *beds* (paper → cream → fire → dark) with real imagery, oversized numerals and
 * edge-to-edge panels, so nothing reads as "text in a white box". Every
 * component is static markup — the build-time pre-render writes all of it, so a
 * crawler (or a phone on 2G) sees the finished composition without JavaScript.
 */

/* ───────────────────────────── small atoms ───────────────────────────── */

type Tone = 'fire' | 'dark' | 'light' | 'muted' | 'gold' | 'glass';

const CHIP_TONE: Record<Tone, string> = {
  fire: 'border-white/30 bg-white/15 text-white',
  dark: 'border-white/15 bg-white/10 text-white',
  light: 'border-border bg-card text-foreground',
  muted: 'border-border bg-muted text-muted-foreground',
  gold: 'border-[#F2B84B]/50 bg-[#F2B84B]/20 text-[#8a5a10]',
  glass: 'border-white/25 bg-white/10 text-white backdrop-blur-sm',
};

export function Chip({ children, tone = 'light', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] ${CHIP_TONE[tone]} ${className}`}>
      {children}
    </span>
  );
}

/** Breadcrumb trail — the same trail the BreadcrumbList JSON-LD publishes. */
export function Breadcrumb({ trail, invert = false }: { trail: { label: string; to?: string }[]; invert?: boolean }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={`flex flex-wrap items-center gap-1 text-[11px] font-semibold ${invert ? 'text-white/70' : 'text-muted-foreground'}`}>
        {trail.map((crumb, index) => (
          <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
            {crumb.to ? (
              <Link to={crumb.to} className={`transition-colors ${invert ? 'hover:text-white' : 'hover:text-primary'}`}>{crumb.label}</Link>
            ) : (
              <span className={invert ? 'text-white' : 'text-foreground'} aria-current="page">{crumb.label}</span>
            )}
            {index < trail.length - 1 && <ChevronRight className="w-3 h-3 opacity-60" aria-hidden="true" />}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/* ─────────────────────────────── hero ─────────────────────────────── */

type HeroTone = 'image' | 'brand' | 'fire' | 'dark' | 'cream';

interface PageHeroProps {
  eyebrow: string;
  title: string;
  /** Tail of the headline that carries the brand gradient. */
  accent?: string;
  lead?: ReactNode;
  tone?: HeroTone;
  image?: string;
  imageMobile?: string;
  imageAlt?: string;
  /** object-position for the photo crop, e.g. 'right center'. */
  imagePosition?: string;
  trail?: { label: string; to?: string }[];
  actions?: ReactNode;
  /** Small facts under the actions (one line each). */
  footnotes?: ReactNode;
  /** Optional card floating over the hero, e.g. a mascot or a proof panel. */
  aside?: ReactNode;
  /** Compact heroes are used on secondary pages. */
  size?: 'tall' | 'compact';
}

const HERO_TONE: Record<HeroTone, string> = {
  image: 'bg-foreground',
  brand: 'bg-gradient-brand',
  fire: 'bg-gradient-cta',
  dark: 'bg-gradient-dark',
  cream: 'bg-gradient-soft',
};

export function PageHero({
  eyebrow, title, accent, lead, tone = 'image', image, imageMobile, imageAlt = '', imagePosition = '70% center',
  trail, actions, footnotes, aside, size = 'tall',
}: PageHeroProps) {
  const light = tone === 'cream';
  const photo = tone === 'image';
  return (
    <section className={`relative isolate overflow-hidden rounded-3xl border ${photo ? 'border-foreground/10' : light ? 'border-border' : 'border-white/10'} ${HERO_TONE[tone]} shadow-card`}>
      {photo && image && (
        <div className="absolute inset-0 -z-10">
          <picture>
            {imageMobile && <source media="(max-width: 640px)" srcSet={imageMobile} />}
            <img src={image} alt={imageAlt} width={1600} height={900} loading="eager" decoding="async" className="h-full w-full object-cover" style={{ objectPosition: imagePosition }} />
          </picture>
          <div className="absolute inset-0 bg-gradient-to-tr from-[#160d09]/95 via-[#160d09]/70 to-[#160d09]/25" aria-hidden="true" />
        </div>
      )}
      {(tone === 'brand' || tone === 'fire') && (
        <div className="absolute inset-0 -z-10 opacity-[0.16]" aria-hidden="true" style={{ backgroundImage: 'radial-gradient(circle at 82% 18%, #F2B84B 0%, transparent 42%), radial-gradient(circle at 12% 88%, #ffffff 0%, transparent 38%)' }} />
      )}

      <div className={`relative px-5 ${size === 'compact' ? 'py-9 sm:py-11' : 'py-10 sm:py-14 lg:py-16'} sm:px-8 lg:px-12`}>
        <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-8">
            {trail && <div className="mb-4"><Breadcrumb trail={trail} invert={!light} /></div>}
            <Chip tone={light ? 'light' : 'glass'}>
              <Flame className="w-3 h-3" aria-hidden="true" />
              {eyebrow}
            </Chip>
            <h1 className={`font-heading font-extrabold tracking-tight mt-4 ${light ? 'text-foreground' : 'text-white'} ${size === 'compact' ? 'text-2xl sm:text-3xl lg:text-[2.6rem]' : 'text-3xl sm:text-4xl lg:text-[3.4rem]'} leading-[1.04] max-w-[22ch]`}>
              {title}
              {accent ? <> <span className={light ? 'text-primary' : 'hero-title-gradient'}>{accent}</span></> : null}
            </h1>
            {lead && (
              <p className={`mt-4 max-w-xl leading-relaxed ${light ? 'text-muted-foreground' : 'text-white/85'} ${size === 'compact' ? 'text-sm sm:text-base' : 'text-base sm:text-lg'}`}>
                {lead}
              </p>
            )}
            {actions && <div className="mt-6 flex flex-wrap items-center gap-2.5">{actions}</div>}
            {footnotes && <div className={`mt-4 text-xs leading-relaxed ${light ? 'text-muted-foreground' : 'text-white/70'}`}>{footnotes}</div>}
          </div>
          {aside && <div className="lg:col-span-4">{aside}</div>}
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────────── beds ─────────────────────────────── */

type BedTone = 'paper' | 'cream' | 'dark' | 'brand' | 'fire' | 'gold';

const BED_TONE: Record<BedTone, string> = {
  paper: 'bg-background',
  cream: 'bg-gradient-soft',
  dark: 'bg-gradient-dark text-beige-soft',
  brand: 'bg-gradient-brand text-beige-soft',
  fire: 'bg-gradient-cta text-white',
  gold: 'bg-gradient-gold text-foreground',
};

/** A section band. Beds are what stop a page looking like a stack of cards:
 *  consecutive sections change surface, so the eye has a rhythm to follow. */
export function Bed({
  tone = 'paper', children, className = '', id, ariaLabel, rounded = true, padded = true,
}: {
  tone?: BedTone; children: ReactNode; className?: string; id?: string; ariaLabel?: string; rounded?: boolean; padded?: boolean;
}) {
  return (
    <section
      id={id}
      aria-label={ariaLabel}
      className={`${BED_TONE[tone]} ${rounded ? 'rounded-3xl border ' + (tone === 'paper' || tone === 'cream' || tone === 'gold' ? 'border-border' : 'border-white/10') : ''} ${padded ? 'px-5 py-9 sm:px-8 sm:py-12' : ''} ${tone === 'dark' || tone === 'brand' || tone === 'fire' ? 'shadow-card' : ''} ${className}`}
    >
      {children}
    </section>
  );
}

/* ────────────────────────── section heading ────────────────────────── */

export function SectionHead({
  eyebrow, title, lead, invert = false, action, center = false,
}: {
  eyebrow?: string; title: string; lead?: ReactNode; invert?: boolean; action?: ReactNode; center?: boolean;
}) {
  return (
    <div className={`${center ? 'text-center mx-auto max-w-2xl' : 'flex flex-wrap items-end justify-between gap-3'}`}>
      <div className={center ? '' : 'max-w-2xl'}>
        {eyebrow && (
          <span className={`inline-flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] ${invert ? 'text-[#F2B84B]' : 'text-primary'}`}>
            <span className={`h-[2px] w-6 rounded-full ${invert ? 'bg-[#F2B84B]' : 'bg-primary'}`} aria-hidden="true" />
            {eyebrow}
          </span>
        )}
        <h2 className={`font-heading font-extrabold mt-2 leading-tight ${invert ? 'text-white' : 'text-foreground'} text-xl sm:text-2xl lg:text-[1.9rem]`}>{title}</h2>
        {lead && <p className={`mt-2 text-sm leading-relaxed ${invert ? 'text-beige-soft/85' : 'text-muted-foreground'}`}>{lead}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ─────────────────────────────── tiles ─────────────────────────────── */

export function FeatureTile({
  icon, title, body, to, action, status, invert = false, number,
}: {
  icon?: ReactNode; title: string; body: ReactNode; to?: string; action?: string; status?: string; invert?: boolean; number?: string;
}) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${invert ? 'bg-white/10 border border-white/15 text-[#F2B84B]' : 'bg-gradient-cta text-white shadow-glow'}`}>
          {number ? <span className="font-heading text-sm font-extrabold tabular-nums">{number}</span> : icon}
        </div>
        {status && (
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${invert ? 'border-white/20 bg-white/10 text-white/80' : 'border-border bg-muted text-muted-foreground'}`}>{status}</span>
        )}
      </div>
      <h3 className={`font-heading font-extrabold text-base mt-3 ${invert ? 'text-white' : 'text-foreground'}`}>{title}</h3>
      <div className={`mt-1.5 text-sm leading-relaxed ${invert ? 'text-beige-soft/80' : 'text-muted-foreground'}`}>{body}</div>
      {to && action && (
        <span className={`mt-3 inline-flex items-center gap-1 text-xs font-bold ${invert ? 'text-[#F2B84B]' : 'text-primary'}`}>
          {action} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
    </>
  );
  const base = `group flex h-full flex-col rounded-3xl p-5 transition-transform duration-200 ${invert ? 'border border-white/12 bg-white/[0.06] hover:bg-white/[0.1]' : 'border border-border bg-card hover:border-primary/40 shadow-card'}`;
  return to ? <Link to={to} className={`${base} hover:-translate-y-0.5`}>{inner}</Link> : <div className={base}>{inner}</div>;
}

/** Photo tile — the workhorse for menu previews and articles. */
export function ImageTile({
  to, image, alt = '', kicker, title, body, meta, ratio = 'aspect-[4/3]', tone = 'dark',
}: {
  to?: string; image?: string; alt?: string; kicker?: string; title: string; body?: ReactNode; meta?: ReactNode; ratio?: string; tone?: 'dark' | 'brand';
}) {
  const inner = (
    <>
      <div className={`relative ${ratio} overflow-hidden`}>
        {image ? (
          <img src={image} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        ) : (
          <div className="h-full w-full bg-gradient-brand" aria-hidden="true" />
        )}
        <div className={`absolute inset-0 ${tone === 'brand' ? 'bg-gradient-to-t from-[#6A1F00]/95 via-[#6A1F00]/45 to-transparent' : 'bg-gradient-to-t from-[#160d09]/95 via-[#160d09]/35 to-transparent'}`} aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 p-4">
          {kicker && <span className="inline-flex rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-white backdrop-blur-sm">{kicker}</span>}
          <h3 className="mt-2 font-heading font-extrabold text-base sm:text-lg leading-snug text-white">{title}</h3>
          {meta && <div className="mt-1 text-[11px] text-white/70">{meta}</div>}
        </div>
      </div>
      {body && <div className="p-4 text-sm leading-relaxed text-muted-foreground">{body}</div>}
    </>
  );
  const base = 'group flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-card transition-transform duration-200';
  return to ? <Link to={to} className={`${base} hover:-translate-y-0.5 hover:border-primary/40`}>{inner}</Link> : <article className={base}>{inner}</article>;
}

/* ───────────────────────────── numbers ───────────────────────────── */

export function StatRow({ items, invert = false }: { items: { value: string; label: string; note?: string }[]; invert?: boolean }) {
  return (
    <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-3xl sm:grid-cols-4 ${invert ? 'bg-white/15' : 'bg-border'}`}>
      {items.map((item) => (
        <div key={item.label} className={`px-4 py-4 ${invert ? 'bg-[#2a1206]' : 'bg-card'}`}>
          <dt className={`text-[10px] font-extrabold uppercase tracking-[0.12em] ${invert ? 'text-[#F2B84B]' : 'text-primary'}`}>{item.label}</dt>
          <dd className={`mt-1 font-heading text-2xl font-extrabold tabular-nums ${invert ? 'text-white' : 'text-foreground'}`}>{item.value}</dd>
          {item.note && <dd className={`mt-0.5 text-[11px] leading-snug ${invert ? 'text-white/60' : 'text-muted-foreground'}`}>{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/* ───────────────────────────── steps ───────────────────────────── */

export function StepRail({ steps, invert = false }: { steps: string[]; invert?: boolean }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2">
      {steps.map((step, index) => (
        <li key={step} className={`relative flex items-start gap-3 rounded-2xl p-4 ${invert ? 'border border-white/12 bg-white/[0.06]' : 'border border-border bg-card shadow-card'}`}>
          <span className="font-heading text-2xl font-extrabold leading-none tabular-nums text-gradient-fire">
            {String(index + 1).padStart(2, '0')}
          </span>
          <span className={`text-sm leading-relaxed ${invert ? 'text-beige-soft/85' : 'text-foreground'}`}>{step}</span>
        </li>
      ))}
    </ol>
  );
}

/* ───────────────────────────── quotes ───────────────────────────── */

export function PullQuote({ children, cite, invert = false }: { children: ReactNode; cite?: string; invert?: boolean }) {
  return (
    <figure className={`rounded-3xl p-6 ${invert ? 'border border-white/12 bg-white/[0.06]' : 'bg-gradient-soft border border-border'}`}>
      <Flame className={`w-6 h-6 ${invert ? 'text-[#F2B84B]' : 'text-primary'}`} aria-hidden="true" />
      <blockquote className={`mt-3 font-heading text-lg sm:text-xl font-extrabold leading-snug ${invert ? 'text-white' : 'text-foreground'}`}>{children}</blockquote>
      {cite && <figcaption className={`mt-3 text-[11px] font-bold uppercase tracking-[0.12em] ${invert ? 'text-white/60' : 'text-muted-foreground'}`}>{cite}</figcaption>}
    </figure>
  );
}

/* ───────────────────────── participation loop ───────────────────────── */

export function LoopPath({ steps, invert = false }: { steps: string[]; invert?: boolean }) {
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {steps.map((step, index) => (
        <li key={step} className="flex items-center gap-2">
          <span className={`rounded-full px-3.5 py-2 text-xs font-extrabold ${invert ? 'border border-white/20 bg-white/10 text-white' : 'border border-border bg-card text-foreground shadow-card'}`}>
            {step}
          </span>
          {index < steps.length - 1 && <ArrowRight className={`w-4 h-4 ${invert ? 'text-[#F2B84B]' : 'text-primary'}`} aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

/* ─────────────────────────── calls to action ─────────────────────────── */

export function CTAPanel({
  title, body, primary, secondary, tone = 'dark', mascot,
}: {
  title: string; body?: ReactNode; primary?: { to: string; label: string }; secondary?: { to: string; label: string }; tone?: 'dark' | 'fire' | 'brand'; mascot?: ReactNode;
}) {
  const bg = tone === 'fire' ? 'bg-gradient-cta text-white' : tone === 'brand' ? 'bg-gradient-brand text-white' : 'bg-gradient-dark text-beige-soft';
  return (
    <section className={`relative isolate overflow-hidden rounded-3xl ${bg} px-6 py-8 sm:px-9 sm:py-10 shadow-card`}>
      <div className="absolute inset-0 -z-10 opacity-20" aria-hidden="true" style={{ backgroundImage: 'radial-gradient(circle at 88% 12%, #F2B84B 0%, transparent 45%)' }} />
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-xl">
          <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-white leading-tight">{title}</h2>
          {body && <p className={`mt-2 text-sm leading-relaxed ${tone === 'dark' ? 'text-beige-soft/85' : 'text-white/85'}`}>{body}</p>}
          {(primary || secondary) && (
            <div className="mt-5 flex flex-wrap gap-2.5">
              {primary && <Link to={primary.to} className={`inline-flex items-center gap-1.5 rounded-full px-5 py-3 text-sm font-bold ${tone === 'dark' ? 'bg-gradient-cta text-white shadow-glow' : 'bg-white text-foreground'}`}>{primary.label}</Link>}
              {secondary && <Link to={secondary.to} className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">{secondary.label}</Link>}
            </div>
          )}
        </div>
        {mascot && <div className="shrink-0 self-center">{mascot}</div>}
      </div>
    </section>
  );
}

/* ───────────────────────────── prose ───────────────────────────── */

/** Long-form article body — one measure, generous leading, real hierarchy. */
export function Prose({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-3xl space-y-4 text-[15px] leading-[1.75] text-muted-foreground [&_h2]:font-heading [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:text-foreground [&_h2]:pt-2 [&_strong]:text-foreground [&_li]:ml-1 [&_ul]:space-y-2 [&_ul]:pl-5 [&_ul]:list-disc">
      {children}
    </div>
  );
}
