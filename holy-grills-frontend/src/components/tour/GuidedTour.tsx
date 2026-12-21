import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Utensils, LayoutDashboard, Flame, ClipboardList, X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { usePromptTurn, PROMPT_PRIORITY, dismissPrompt, undismissPrompt } from '@/lib/promptQueue';
import { finishGuidedTour, guidedTourPending } from '@/lib/guidedTour';
import { useHolyGrill } from '@/lib/HolyGrillContext';

/**
 * GuidedTour — four cards, once, after signup.
 *
 * Skippable at every step, and replayable from the account drawer. It explains
 * the four places a new student actually uses rather than pointing at pixels,
 * so it keeps working when the layout moves. It joins the prompt queue at tour
 * priority, which means it waits for a campus gate but never fights a cookie bar
 * for the screen.
 */
const STEPS = [
  {
    icon: Utensils,
    title: 'Menu',
    body: 'Order food here. Pick your campus, build a plate and check out.',
    to: '/menu',
    cta: 'Open the menu',
  },
  {
    icon: LayoutDashboard,
    title: 'Dashboard',
    body: 'Your home base: today at the kitchen, your points and what is next.',
    to: '/dashboard',
    cta: 'See the dashboard',
  },
  {
    icon: Flame,
    title: 'Rewards',
    body: 'Earn and spend Holy Points. Streaks, tiers and the leaderboard live here.',
    to: '/rewards',
    cta: 'Open rewards',
  },
  {
    icon: ClipboardList,
    title: 'Orders',
    body: 'Track what you ordered, from the grill to the gate.',
    to: '/orders',
    cta: 'See your orders',
  },
] as const;

export default function GuidedTour() {
  const navigate = useNavigate();
  const { isAuthenticated } = useHolyGrill();
  const [wanted, setWanted] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (guidedTourPending()) setWanted(true);
  }, [isAuthenticated]);

  // The drawer's replay row fires this, so a customer can see the four cards
  // again without being signed out and back in.
  useEffect(() => {
    const replay = () => {
      undismissPrompt('tour');
      setStep(0);
      setWanted(true);
    };
    window.addEventListener('hg:tour-requested', replay);
    return () => window.removeEventListener('hg:tour-requested', replay);
  }, []);

  const holdsFloor = usePromptTurn('tour', PROMPT_PRIORITY.tour, wanted);

  if (!wanted || !holdsFloor) return null;

  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  const close = () => {
    setWanted(false);
    setStep(0);
    finishGuidedTour();
    dismissPrompt('tour');
  };

  const next = () => {
    if (last) {
      const destination = current.to;
      close();
      navigate(destination);
      return;
    }
    setStep((value) => value + 1);
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={close}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-title"
          className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-card animate-slide-up"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-cta text-white">
                <current.icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-primary">
                  Step {step + 1} of {STEPS.length}
                </div>
                <h2 id="tour-title" className="font-heading text-lg font-extrabold text-foreground">
                  {current.title}
                </h2>
              </div>
            </div>
            <button type="button" onClick={close} aria-label="Close the tour" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted">
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{current.body}</p>

          <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((entry, index) => (
              <span
                key={entry.title}
                className={`h-1.5 rounded-full transition-all ${index === step ? 'w-5 bg-primary' : index < step ? 'w-1.5 bg-primary/40' : 'w-1.5 bg-border'}`}
              />
            ))}
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button type="button" onClick={close} className="flex-1 rounded-full border border-border px-4 py-2.5 text-xs font-bold text-muted-foreground">
              Skip
            </button>
            <button type="button" onClick={next} className="flex-[1.4] rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">
              {last ? current.cta : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
