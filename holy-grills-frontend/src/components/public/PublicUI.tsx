import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronRight } from 'lucide-react';
import { MASCOTS } from '@/lib/mascots';
import type { PublicImage } from '@/config/publicImages';

/**
 * Public UI kit, deliberately small, and deliberately the app's own kit.
 * ============================================================================
 * The signed-in app already has a grammar: an eyebrow, a compact heading, a line
 * of supporting text, a card, a gradient CTA, a horizontal rail. The public pages
 * use exactly that grammar (same tokens, same radii, same type scale), so a
 * visitor who signs in does not feel they crossed into a different product.
 *
 * Rules this file encodes:
 *   · Headings stay small (`text-lg`–`text-3xl`). Marketing posters are not the
 *     house style; the app is compact and so is the site.
 *   · A section is heading + content. No decorative band unless it carries
 *     content.
 *   · Photography is optional. A missing file renders a brand gradient panel, so
 *     no page can look broken while the approved photos are being supplied.
 *   · No mascot standees on public pages: the art is not part of the approved set.
 */

const tone = {
  solid: 'bg-card border border-border',
  soft: 'bg-muted/40 border border-border',
  dark: 'bg-gradient-dark text-beige-soft border border-white/10',
  fire: 'bg-gradient-cta text-white border border-white/15',
  gold: 'bg-gradient-gold text-foreground border border-border',
  glass: 'bg-white/10 border border-white/20 text-white backdrop-blur-md',
};

export function Card({ children, className = '', as: Tag = 'div' }: { children: ReactNode; className?: string; as?: any }) {
  return <Tag className={`rounded-2xl ${tone.solid} ${className}`}>{children}</Tag>;
}

export function Chip({
  children, variant = 'soft', className = '',
}: { children: ReactNode; variant?: keyof typeof tone; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] ${tone[variant]} ${className}`}>
      {children}
    </span>
  );
}

/**
 * PublicLogo, the wordmark from this repo, not the asset CDN.
 *
 * BrandLogo (the signed-in shell) resolves the wordmark from the media CDN. The
 * public shell must keep working even if that host is unreachable, and a broken
 * wordmark on the front door is the worst possible failure, so the public pages
 * use the copy that ships in `public/brand/`. On dark surfaces the wordmark sits
 * on a small cream plate so the red keeps its contrast.
 */
export function PublicLogo({ onDark = false }: { onDark?: boolean }) {
  // On the dark footer the brand uses its badge lockup, the artwork that already
  // carries its outline. It is served from the media CDN, and a slow or blocked
  // host must not leave a broken image in the footer, so the lockup is probed
  // first and the local wordmark badge renders until it answers.
  const [lockupReady, setLockupReady] = useState(false);

  useEffect(() => {
    if (!onDark) return;
    let live = true;
    const probe = new Image();
    probe.onload = () => { if (live) setLockupReady(true); };
    probe.onerror = () => { if (live) setLockupReady(false); };
    probe.src = MASCOTS.logoLockup;
    return () => { live = false; };
  }, [onDark]);

  if (onDark && lockupReady) {
    return <img src={MASCOTS.logoLockup} alt="Holy Grills" className="h-10 w-auto object-contain" draggable={false} />;
  }
  if (onDark) {
    return (
      <span className="inline-flex items-center rounded-2xl border border-white/30 bg-[#FDF6EA] px-3 py-2">
        <img src="/brand/wordmark.png" alt="Holy Grills" className="h-6 w-auto object-contain" draggable={false} />
      </span>
    );
  }
  return (
    <span className="inline-flex">
      <img
        src="/brand/wordmark.png"
        alt="Holy Grills"
        className="h-8 w-auto max-w-[120px] object-contain sm:max-w-[150px]"
        draggable={false}
      />
    </span>
  );
}

export function Breadcrumb({ trail }: { trail: { label: string; to?: string }[] }) {
  if (!trail?.length) return null;
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
      {trail.map((crumb, index) => (
        <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1">
          {crumb.to ? <Link to={crumb.to} className="hover:text-foreground">{crumb.label}</Link> : <span className="text-foreground">{crumb.label}</span>}
          {index < trail.length - 1 && <ChevronRight className="h-3 w-3 opacity-50" aria-hidden="true" />}
        </span>
      ))}
    </nav>
  );
}

/** Compact page heading: the app's eyebrow + heading + one supporting line. */
export function PageHead({
  eyebrow, title, lead, trail, actions, status, className = '',
}: {
  eyebrow: string; title: ReactNode; lead?: ReactNode; trail?: { label: string; to?: string }[];
  actions?: ReactNode; status?: string; className?: string;
}) {
  return (
    <header className={`space-y-2 ${className}`}>
      {trail && <Breadcrumb trail={trail} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <span className="hg-eyebrow">{eyebrow}</span>
          <h1 className="mt-0.5 font-heading text-2xl font-extrabold leading-tight text-foreground sm:text-3xl">{title}</h1>
        </div>
        {status && <Chip>{status}</Chip>}
      </div>
      {lead && <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{lead}</p>}
      {actions && <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div>}
    </header>
  );
}

/** Section heading, identical in rhythm to the signed-in home sections. */
export function Section({
  eyebrow, title, sub, action, id, children, className = '',
}: {
  eyebrow?: string; title: ReactNode; sub?: ReactNode; action?: ReactNode;
  id?: string; children?: ReactNode; className?: string;
}) {
  return (
    <section id={id} className={`scroll-mt-24 ${className}`} aria-label={typeof title === 'string' ? title : undefined}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && <span className="hg-eyebrow">{eyebrow}</span>}
          <h2 className="font-heading text-lg font-extrabold leading-tight text-foreground">{title}</h2>
          {sub && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * usePhoto, is this file actually there?
 *
 * A pre-rendered `<img>` whose file 404s can finish loading *before* React
 * hydrates, which means `onError` never fires on the component and the page keeps
 * an invisible/broken image. The probe below re-renders from a fresh request in
 * an effect, so a missing file always ends up on the branded fallback while a
 * present file keeps painting from the server HTML.
 */
export function usePhoto(src?: string) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!src) { setFailed(true); return; }
    let live = true;
    const probe = new Image();
    probe.onload = () => { if (live) setFailed(false); };
    probe.onerror = () => { if (live) setFailed(true); };
    probe.src = src;
    return () => { live = false; };
  }, [src]);
  return [failed, setFailed] as const;
}

/** Branded fallback used wherever an approved photo is not in the repo yet. */
/**
 * BrandMark, the local logo asset, used as a decorative watermark.
 *
 * The app's FlameMark points at a remote mascot PNG; on the public site that is a
 * network dependency and, when the CDN is unreachable, a broken-image box inside
 * a gradient. This is the same idea with a file the build already ships.
 */
export function BrandMark({ className = '' }: { className?: string }) {
  return <img src="/brand/logoo.png" alt="" aria-hidden="true" loading="lazy" decoding="async" className={`select-none object-contain ${className}`} />;
}

export function BrandPanel({ className = '', compact = false, children }: { className?: string; compact?: boolean; children?: ReactNode }) {
  return (
    <div
      className={`relative flex h-full w-full items-center justify-center overflow-hidden ${className}`}
      style={{ background: 'radial-gradient(120% 120% at 78% 12%, #E2401A 0%, #B21F05 45%, #6A1F00 100%)' }}
      aria-hidden="true"
    >
      <div className="absolute inset-0 opacity-[0.16]" style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #ffffff 0 1px, transparent 1px)', backgroundSize: '20px 20px' }} />
      {!children && <BrandMark className={compact ? 'h-10 w-10 opacity-80' : 'h-24 w-24 opacity-70'} />}
      {children}
    </div>
  );
}

/**
 * Thumb, a card image with the same fallback rule: a missing file becomes a
 * brand panel, never a broken-image icon or alt text spilling into the layout.
 */
export function Thumb({ src, alt, className = '' }: { src?: string; alt: string; className?: string }) {
  const [failed, setFailed] = usePhoto(src);
  return (
    <div className={`relative overflow-hidden bg-muted ${className}`}>
      {src && !failed ? (
        <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
      ) : (
        <BrandPanel compact />
      )}
    </div>
  );
}

/**
 * ImageBand, one photo, one scrim, optional copy over it.
 *
 * The `onError` fallback is the whole point: the owner is supplying photography
 * separately, so a file that is not in the repo yet must not leave a hole in the
 * layout. The fallback is the brand gradient with the flame mark.
 */
export function ImageBand({
  image, ratio = 'aspect-[16/10] sm:aspect-[21/9]', position = 'center', children, className = '', rounded = 'rounded-3xl',
}: {
  image?: PublicImage; ratio?: string; position?: string; children?: ReactNode; className?: string; rounded?: string;
}) {
  const [failed, setFailed] = usePhoto(image?.src);
  const usable = image && !failed;

  return (
    <div className={`relative overflow-hidden ${rounded} border border-border bg-foreground ${ratio} ${className}`}>
      {usable ? (
        <picture>
          {image.mobile && <source media="(max-width: 640px)" srcSet={image.mobile} />}
          <img
            src={image.src}
            alt={image.alt}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
            style={{ objectPosition: position }}
          />
        </picture>
      ) : (
        <BrandPanel />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-[#160d09]/90 via-[#160d09]/25 to-transparent" aria-hidden="true" />
      {children && <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5">{children}</div>}
    </div>
  );
}

/** Horizontal rail, the app's scroll row, used for menu items and stories. */
export function Rail({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 scrollbar-hide sm:mx-0 sm:px-0">
      {children}
    </ul>
  );
}

export function ActionLink({
  to, children, variant = 'primary', className = '',
}: { to: string; children: ReactNode; variant?: 'primary' | 'outline' | 'dark' | 'ghost'; className?: string }) {
  const styles = {
    primary: 'bg-gradient-cta text-white shadow-glow',
    outline: 'border border-border bg-card text-foreground',
    dark: 'bg-foreground text-background',
    ghost: 'text-primary',
  }[variant];
  return (
    <Link to={to} className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold transition-transform active:scale-95 ${styles} ${className}`}>
      {children}
    </Link>
  );
}

export function ArrowMore({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex shrink-0 items-center gap-0.5 text-xs font-bold text-primary">
      {label} <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  );
}

/** Closing call to action, same gradient panel the app uses for Holy Points. */
export function CTAStrip({ title, body, primary, secondary }: {
  title: string; body?: string; primary: { to: string; label: string }; secondary?: { to: string; label: string };
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-cta p-5 text-white shadow-card sm:p-6">
      <BrandMark className="absolute -right-3 -top-3 h-24 w-24 opacity-10" />
      <div className="relative">
        <h2 className="font-heading text-lg font-extrabold leading-snug">{title}</h2>
        {body && <p className="mt-1 max-w-xl text-xs leading-relaxed text-white/85">{body}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={primary.to} className="rounded-full bg-white px-4 py-2.5 text-xs font-bold text-foreground">{primary.label}</Link>
          {secondary && <Link to={secondary.to} className="rounded-full border border-white/40 px-4 py-2.5 text-xs font-bold text-white">{secondary.label}</Link>}
        </div>
      </div>
    </div>
  );
}

/** Numbered list of steps, compact enough for a phone screen. */
export function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-2">
      {steps.map((step, index) => (
        <li key={step} className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-extrabold tabular-nums text-primary">
            {index + 1}
          </span>
          <span className="text-sm leading-relaxed text-foreground">{step}</span>
        </li>
      ))}
    </ol>
  );
}

/** Plain question/answer list, reused by Holy Points and the Events page. */
export function QandA({ items }: { items: [string, string][] }) {
  return (
    <dl className="grid gap-2 sm:grid-cols-2">
      {items.map(([question, answer]) => (
        <div key={question} className="rounded-xl border border-border bg-card p-3.5">
          <dt className="text-sm font-bold text-foreground">{question}</dt>
          <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">{answer}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <p className="flex items-start gap-2 border-l-2 border-primary/30 pl-3 text-xs leading-relaxed text-muted-foreground">
      {icon && <span className="mt-0.5 shrink-0 text-primary" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </p>
  );
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
      {children} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  );
}
