import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Utensils, LayoutDashboard, Gift, ClipboardList, X } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { usePromptTurn, PROMPT_PRIORITY, dismissPrompt, undismissPrompt } from '@/lib/promptQueue';
import { finishGuidedTour, guidedTourPending } from '@/lib/guidedTour';
import { useHolyGrill } from '@/lib/HolyGrillContext';

/**
 * GuidedTour — four coach marks, once, after signup.
 *
 * The screen dims and the thing being described stays lit, with a bubble
 * pointing at it. Menu, Dashboard, Rewards and Orders are found by their nav
 * entry (the tab bar on a phone, the top nav on a desktop), so the light always
 * lands on the control the person will actually tap. If a step's control is not
 * on screen, the bubble falls back to the middle of the screen rather than
 * pointing at nothing.
 *
 * Skippable at every step and replayable from the account drawer. It joins the
 * prompt queue at tour priority, so it waits for a campus gate but never fights
 * the cookie bar.
 */
const STEPS = [
  {
    id: 'menu',
    icon: Utensils,
    title: 'Menu',
    body: 'Order food here. Pick your campus, build a plate and check out.',
    to: '/menu',
    cta: 'Open the menu',
  },
  {
    id: 'dashboard',
    icon: LayoutDashboard,
    title: 'Dashboard',
    body: 'Your home base: today at the kitchen, your points and what is next.',
    to: '/dashboard',
    cta: 'See the dashboard',
  },
  {
    id: 'rewards',
    icon: Gift,
    title: 'Rewards',
    body: 'Earn and spend Holy Points. Streaks, tiers and the leaderboard live here.',
    to: '/rewards',
    cta: 'Open rewards',
  },
  {
    id: 'orders',
    icon: ClipboardList,
    title: 'Orders',
    body: 'Track what you ordered, from the grill to the gate.',
    to: '/orders',
    cta: 'See your orders',
  },
] as const;

type Box = { top: number; left: number; width: number; height: number };

/**
 * The first copy of the control that is actually on screen.
 *
 * Both navigations are in the DOM at once (the phone tab bar and the desktop
 * row), and the one that does not apply is display:none. Picking the first
 * match by DOM order lit nothing on a phone, which is why the tour fell back to
 * a centred card there. Every match is checked for a real box instead.
 */
const findTarget = (id: string): HTMLElement | null => {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-tour="${id}"], a[href="/${id}"]`),
  );
  for (const element of candidates) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight) return element;
  }
  return candidates[0] || null;
};

export default function GuidedTour() {
  const navigate = useNavigate();
  const { isAuthenticated } = useHolyGrill();
  const [wanted, setWanted] = useState(false);
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (guidedTourPending()) setWanted(true);
  }, [isAuthenticated]);

  // The drawer's replay row fires this, so the cards can be seen again without
  // signing out and back in.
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
  const active = wanted && holdsFloor;

  // Track the lit control. Everything that can move it is watched: scrolling,
  // resizing, and a slow poll for late renders (the tab bar animates in).
  useEffect(() => {
    if (!active) {
      setBox(null);
      return;
    }
    let nudged = false;
    const measure = () => {
      const element = findTarget(STEPS[step].id);
      if (!element) {
        setBox(null);
        return;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setBox(null);
        return;
      }
      // The tab bar hides itself while a page is scrolled down. Once per step,
      // bring it back rather than pointing at a strip that is off-screen.
      const offScreen = rect.bottom <= 0 || rect.top >= window.innerHeight;
      if (offScreen && !nudged) {
        nudged = true;
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      setBox({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
    };
    measure();
    const poll = window.setInterval(measure, 350);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [active, step]);

  if (!active) return null;

  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  const close = () => {
    setWanted(false);
    setStep(0);
    setBox(null);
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

  const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight;
  const viewportWidth = typeof window === 'undefined' ? 390 : window.innerWidth;
  // Bubble goes below the lit control unless that would fall off the screen, in
  // which case it flips above. It never leaves the screen horizontally.
  const bubbleWidth = Math.min(320, viewportWidth - 24);
  const below = box ? box.top + box.height + 12 : 0;
  const placeBelow = box ? below + 210 < viewportHeight : false;
  const bubbleTop = box ? (placeBelow ? below : Math.max(12, box.top - 210)) : viewportHeight / 2 - 110;
  const bubbleLeft = box
    ? Math.min(Math.max(12, box.left + box.width / 2 - bubbleWidth / 2), viewportWidth - bubbleWidth - 12)
    : (viewportWidth - bubbleWidth) / 2;

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
        {/* The scrim is one element per hole: its giant spread shadow dims the
            whole screen while its own box keeps the target bright. */}
        {box ? (
          <div
            className="pointer-events-none absolute rounded-xl border-2 border-primary transition-all duration-200"
            style={{
              top: box.top - 6,
              left: box.left - 6,
              width: box.width + 12,
              height: box.height + 12,
              boxShadow: '0 0 0 9999px rgba(15, 6, 2, 0.82)',
            }}
            aria-hidden="true"
          />
        ) : (
          <div className="absolute inset-0 bg-[rgba(15,6,2,0.82)]" aria-hidden="true" />
        )}
        <button
          type="button"
          onClick={close}
          aria-label="Close the tour"
          className="absolute inset-0 h-full w-full cursor-default"
          tabIndex={-1}
        />

        <div
          className="absolute rounded-3xl border border-border bg-card p-4 shadow-card animate-slide-up"
          style={{ top: bubbleTop, left: bubbleLeft, width: bubbleWidth }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-cta text-white">
                <current.icon className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-primary">
                  Step {step + 1} of {STEPS.length}
                </div>
                <h2 id="tour-title" className="font-heading text-base font-extrabold text-foreground">
                  {current.title}
                </h2>
              </div>
            </div>
            <button type="button" onClick={close} aria-label="Close the tour" className="rounded-full p-1 text-muted-foreground hover:bg-muted">
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{current.body}</p>

          <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((entry, index) => (
              <span
                key={entry.id}
                className={`h-1.5 rounded-full transition-all ${index === step ? 'w-5 bg-primary' : index < step ? 'w-1.5 bg-primary/40' : 'w-1.5 bg-border'}`}
              />
            ))}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <button type="button" onClick={close} className="flex-1 rounded-full border border-border px-3 py-2 text-xs font-bold text-muted-foreground">
              Skip
            </button>
            <button type="button" onClick={next} className="flex-[1.4] rounded-full bg-gradient-cta px-3 py-2 text-xs font-bold text-white shadow-glow">
              {last ? current.cta : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
