import type { ReactNode } from 'react';

/**
 * ScreenHeader — the top of every signed-in page.
 *
 * One shape for the whole app: a soft brand wash, the eyebrow, a large title,
 * one line of context and an optional action on the right. It replaced a plain
 * heading sitting on the page background, which made every screen open the same
 * flat way, and it keeps the pages that follow free to be panels and rails
 * rather than another stack of white cards.
 */
export default function ScreenHeader({
  eyebrow,
  title,
  subtitle,
  action,
  back,
}: {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="relative overflow-hidden rounded-3xl border border-border/60 bg-gradient-to-br from-primary/[0.12] via-card to-card px-4 py-4">
      <div className="pointer-events-none absolute -right-10 -top-14 h-32 w-32 rounded-full bg-accent/25 blur-2xl" aria-hidden="true" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          {back}
          {eyebrow && <span className="hg-eyebrow">{eyebrow}</span>}
          <h1 className="mt-0.5 font-heading text-2xl font-extrabold leading-tight text-foreground">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </header>
  );
}
