import { ChevronRight, UserRound } from 'lucide-react';
import { useMessages, msg } from '@/lib/messages';

/**
 * ProfileCompletionReminder: the one-line way back to the profiling pop-up.
 *
 * After "Later", the questions stay out of the page. This row is the single
 * affordance that brings them back, so the card is never buried mid-scroll and
 * never disappears for good either. One action, no second CTA.
 */
export default function ProfileCompletionReminder({ stepsLeft = 0, onOpen, title = null, body = null, action = null }) {
  useMessages();
  const left = Number(stepsLeft) || 0;

  return (
    <section className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3" aria-labelledby="profile-reminder-title">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <UserRound className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p id="profile-reminder-title" className="font-heading text-sm font-extrabold leading-snug text-foreground">
          {title || msg('FE_PROFILE_REMINDER_TITLE', 'Finish your profile')}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
          {body || msg('FE_PROFILE_REMINDER_BODY', '{left} of 3 details left. It takes a minute.', { left })}
        </p>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="flex shrink-0 items-center gap-1 rounded-full bg-primary px-3.5 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90"
      >
        {action || msg('FE_PROFILE_REMINDER_ACTION', 'Open')}
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </section>
  );
}
