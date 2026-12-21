import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Flame } from 'lucide-react';

/**
 * Public page primitives
 * ============================================================================
 * The public information pages are new, but they must not introduce a second
 * visual language. These three primitives express the existing system — the
 * eyebrow/heading scale, `bg-card` + `border-border` cards, the 2xl/3xl radii,
 * the `shadow-card` surface and the warm body copy colour — so a page built
 * from them looks like the rest of Holy Grills without anyone re-deciding
 * type sizes per page.
 *
 * Everything here is static markup: the build-time pre-render writes real
 * headings and paragraphs into the HTML, so crawlers get the content without
 * executing JavaScript.
 */

/** Breadcrumb trail (also the visual anchor for the BreadcrumbList JSON-LD). */
export function PublicBreadcrumb({ trail }: { trail: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4">
      <ol className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-muted-foreground">
        {trail.map((crumb, index) => (
          <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
            {crumb.to ? (
              <Link to={crumb.to} className="hover:text-primary transition-colors">{crumb.label}</Link>
            ) : (
              <span className="text-foreground" aria-current="page">{crumb.label}</span>
            )}
            {index < trail.length - 1 && <ChevronRight className="w-3 h-3" aria-hidden="true" />}
          </li>
        ))}
      </ol>
    </nav>
  );
}

interface PublicPageProps {
  eyebrow: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  trail?: { label: string; to?: string }[];
  /** Optional status chip beside the title (e.g. "Marketplace · awaiting activation"). */
  status?: string;
}

/** Page header + body wrapper. One <h1> per page, always. */
export function PublicPage({ eyebrow, title, intro, children, trail, status }: PublicPageProps) {
  return (
    <div className="animate-fade-in pb-4">
      {trail && <PublicBreadcrumb trail={trail} />}
      <header className="max-w-3xl">
        <span className="hg-eyebrow inline-flex items-center gap-1.5">
          <Flame className="w-3 h-3" aria-hidden="true" />
          {eyebrow}
        </span>
        <h1 className="font-heading font-extrabold text-2xl sm:text-3xl lg:text-4xl text-foreground mt-1.5 leading-tight">
          {title}
        </h1>
        {status && (
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-bold text-muted-foreground">
            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" aria-hidden="true" />
            {status}
          </span>
        )}
        {intro && (
          <p className="mt-3 text-sm sm:text-base text-muted-foreground leading-relaxed">{intro}</p>
        )}
      </header>
      <div className="mt-7 space-y-8">{children}</div>
    </div>
  );
}

interface PublicSectionProps {
  title: string;
  eyebrow?: string;
  id?: string;
  children: ReactNode;
  /** Two columns on wide screens for long-form copy. */
  wide?: boolean;
}

/** A titled block of content with the shared vertical rhythm. */
export function PublicSection({ title, eyebrow, id, children, wide = false }: PublicSectionProps) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-heading` : undefined} className={wide ? '' : 'max-w-3xl'}>
      {eyebrow && <span className="hg-eyebrow block">{eyebrow}</span>}
      <h2 id={id ? `${id}-heading` : undefined} className="font-heading font-extrabold text-lg sm:text-xl text-foreground mt-0.5">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-sm text-muted-foreground leading-relaxed">{children}</div>
    </section>
  );
}

/** Card used for the "Where to start" grid, ecosystem parts and highlighted notes. */
export function PublicCard({
  title,
  children,
  to,
  action,
  status,
  icon,
}: {
  title: string;
  children: ReactNode;
  to?: string;
  action?: string;
  status?: string;
  icon?: ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="flex items-center gap-2 font-heading font-extrabold text-base text-foreground">
          {icon}
          {title}
        </span>
        {status && (
          <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
            {status}
          </span>
        )}
      </div>
      <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{children}</p>
      {to && action && (
        <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
          {action} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
    </>
  );
  const className = 'block rounded-2xl bg-card border border-border p-4 sm:p-5 shadow-card h-full';
  return to ? (
    <Link to={to} className={`${className} hover:border-primary/40 transition-colors`}>{body}</Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Call-to-action pair used at the end of public pages. */
export function PublicActions({ primary, secondary }: { primary?: { to: string; label: string }; secondary?: { to: string; label: string } }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {primary && (
        <Link to={primary.to} className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
          {primary.label}
        </Link>
      )}
      {secondary && (
        <Link to={secondary.to} className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full border border-border bg-card text-sm font-bold text-foreground hover:border-primary/40 transition-colors">
          {secondary.label}
        </Link>
      )}
    </div>
  );
}
