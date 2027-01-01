import type { ReactNode } from 'react';

/**
 * ScreenHeader — the top of every signed-in page.
 *
 * One compact shape for the whole app: the eyebrow, the title, at most one line
 * of context, an optional back control that sits inline with the text rather
 * than on its own row, and an optional action on the right. It is deliberately
 * short: a header that stacks a back arrow above a title above a subtitle eats
 * roughly a fifth of a phone screen before the page has said anything.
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
    <header className="hg-header">
      <div className="pointer-events-none absolute -right-8 -top-10 h-24 w-24 rounded-full bg-accent/20 blur-2xl" aria-hidden="true" />
      <div className="relative flex items-start gap-2">
        {back && <span className="mt-px shrink-0">{back}</span>}
        <div className="min-w-0 flex-1">
          {eyebrow && <span className="hg-eyebrow block">{eyebrow}</span>}
          <h1 className="font-heading text-[19px] font-extrabold leading-tight text-foreground">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </header>
  );
}
