import { useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useMessages, msg } from '@/lib/messages';
import { PROMPT_PRIORITY, usePromptTurn } from '@/lib/promptQueue';
import ProfileCompletionCard from './ProfileCompletionCard';

/**
 * ProfileCompletionPrompt: the profiling card as a pop-up, not a page section.
 *
 * The three steps belong to the moment they are needed, so the prompt takes the
 * screen: a dialog over the dashboard, the profile page or checkout. It goes
 * through the shared prompt queue at `profile` priority, which means it waits for
 * the cookie bar and the guided tour and never stacks on top of another popup.
 *
 * Visibility is owned by the page (`open`), so a page can reopen it from a small
 * reminder row after the customer chooses "Later". The card itself keeps the
 * questions, the stepper and the saving.
 *
 * `force` is for a prompt the person asked for by name ("Use my account instead"
 * at checkout). The queue exists to stop uninvited pop-ups stacking; it should
 * never swallow a control the customer just pressed, and a session dismissal
 * should not make that control look broken. A forced prompt does not hold the
 * queue's turn, because it is not competing for it.
 */
export const PROFILE_PROMPT_ID = 'profile-completion';

export default function ProfileCompletionPrompt({
  open,
  onOpenChange,
  variant = 'dashboard',
  onComplete = null,
  onLater = null,
  title = null,
  children = null,
  force = false,
}) {
  useMessages();
  const contentRef = useRef(null);
  const entitled = usePromptTurn(PROFILE_PROMPT_ID, PROMPT_PRIORITY.profile, open && !force);
  const visible = Boolean(open && (force || entitled));

  return (
    <Dialog open={visible} onOpenChange={(next) => { if (!next) onOpenChange(false); }}>
      <DialogContent
        ref={contentRef}
        aria-describedby={undefined}
        className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto border-0 bg-transparent p-0 shadow-none outline-none focus:outline-none [&>button]:hidden"
        // Land on the field (or the primary action) instead of the content box,
        // which would draw a focus ring around the whole dialog.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const target = contentRef.current?.querySelector(
            'select, input[type="date"], input[type="text"], button.bg-primary'
          );
          target?.focus();
        }}
      >
        <DialogTitle className="sr-only">
          {title || msg('FE_PROFILE_DIALOG_TITLE', 'Finish your profile')}
        </DialogTitle>
        {children || (
          <ProfileCompletionCard
            variant={variant}
            onComplete={onComplete}
            onLater={onLater}
            flush
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
