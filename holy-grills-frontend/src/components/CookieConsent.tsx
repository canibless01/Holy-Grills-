import { useEffect, useState } from 'react';
import { Cookie, X, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getConsent, setConsent } from '@/lib/cookieConsent';
import { dismissPrompt, promptDismissed, usePromptTurn, PROMPT_PRIORITY } from '@/lib/promptQueue';

/**
 * The cookie bar: one slim strip along the bottom, once, on first load.
 *
 * It used to be a two-paragraph card with a heading, which took a third of a
 * phone screen to say one sentence. The sentence and the two choices are the
 * whole point; the explanation lives in the Terms page it links to. It asks for
 * the screen through the prompt queue, so it can never appear on top of the
 * campus gate or the tour.
 */
export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Stays away once any dated consent record exists (accept or decline), and
    // for the rest of the session once it has been answered or closed.
    if (getConsent() || promptDismissed('cookie')) return;
    const timer = setTimeout(() => setVisible(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  const holdsFloor = usePromptTurn('cookie', PROMPT_PRIORITY.cookie, visible);

  const answer = (analytics: boolean) => {
    setConsent({ analytics });
    dismissPrompt('cookie');
    setVisible(false);
  };

  if (!visible || !holdsFloor) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-3 animate-slide-up">
      <div className="pointer-events-auto mx-auto flex max-w-3xl items-center gap-2.5 rounded-2xl border border-white/10 bg-gradient-dark px-3 py-2 text-white shadow-card">
        <Cookie className="hidden h-4 w-4 shrink-0 text-accent sm:block" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-white/80">
          Cookies keep you signed in and show us what to improve.{' '}
          <Link to="/terms" className="font-semibold text-accent underline">
            Terms
          </Link>
        </p>
        <button
          type="button"
          onClick={() => answer(true)}
          className="flex shrink-0 items-center gap-1 rounded-full bg-gradient-cta px-3 py-1.5 text-[11px] font-bold text-white"
        >
          <Check className="h-3 w-3" aria-hidden="true" /> Accept
        </button>
        <button
          type="button"
          onClick={() => answer(false)}
          className="shrink-0 rounded-full border border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-white/80"
        >
          Essential only
        </button>
        <button type="button" onClick={() => answer(false)} aria-label="Dismiss" className="shrink-0 rounded-lg p-1 text-white/60 hover:bg-white/10">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
