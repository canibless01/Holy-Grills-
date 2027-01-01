import { useEffect, useReducer, useRef } from 'react';

/**
 * One popup at a time.
 *
 * The app has several things that want to interrupt: the cookie bar, the campus
 * gate, the notification ask, the guided tour, a promo flyer, a closure notice.
 * Left to themselves they all mount on the same tick, stack on top of each
 * other and read as noise. This module arbitrates: every candidate registers
 * what it wants and how important it is, and exactly one of them is allowed to
 * render. The rest wait, unseen, and take their turn when the holder leaves.
 *
 * Priorities are fixed and few, so the order is predictable:
 *
 *   60  campus gate   a blocking choice, everything else waits behind it
 *   50  cookie bar    the first thing a first-time visitor sees, and only that
 *   40  guided tour   after signup
 *   35  profile       the signup follow-up, once the tour has had its say
 *   30  notifications after the first add to cart
 *   20  closure notice
 *   10  promo flyer
 *
 * Dismissals are session scoped: close something and it stays closed until the
 * tab is opened fresh, which is what "does not reappear in the same session"
 * means. They are not stored forever, so a returning visitor is not locked out
 * of a prompt they never actually answered.
 */

const DISMISS_PREFIX = 'hg_prompt_dismissed:';

type Waiter = { id: string; priority: number; order: number };

const waiters = new Map<string, Waiter>();
const listeners = new Set<() => void>();
let counter = 0;

const notify = () => {
  for (const listener of listeners) listener();
};

/** The id currently allowed to render, or null when the floor is empty. */
export function promptHolder(): string | null {
  let best: Waiter | null = null;
  for (const candidate of waiters.values()) {
    if (!best || candidate.priority > best.priority || (candidate.priority === best.priority && candidate.order < best.order)) {
      best = candidate;
    }
  }
  return best ? best.id : null;
}

export function promptDismissed(id: string): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_PREFIX + id) === '1';
  } catch {
    return false;
  }
}

export function dismissPrompt(id: string): void {
  try {
    window.sessionStorage.setItem(DISMISS_PREFIX + id, '1');
  } catch {
    /* private mode: the prompt simply may return on the next visit */
  }
  waiters.delete(id);
  notify();
}

export function undismissPrompt(id: string): void {
  try {
    window.sessionStorage.removeItem(DISMISS_PREFIX + id);
  } catch {
    /* nothing to clear */
  }
  notify();
}

/**
 * Register interest in the screen and learn whether this prompt holds it.
 * Pass the same `active` condition the component would otherwise use to render.
 */
export function usePromptTurn(id: string, priority: number, active: boolean): boolean {
  const [, bump] = useReducer((tick: number) => tick + 1, 0);
  const order = useRef(0);

  useEffect(() => {
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);

  useEffect(() => {
    if (!active) {
      waiters.delete(id);
      notify();
      return () => { /* the cleanup below owns the rest */ };
    }
    const existing = waiters.get(id);
    if (existing) waiters.set(id, { ...existing, priority });
    else waiters.set(id, { id, priority, order: ++counter });
    notify();
    return () => {
      waiters.delete(id);
      notify();
    };
  }, [id, priority, active]);

  return active && promptHolder() === id;
}

/** Guests who have not picked a campus are held by a blocking gate: never queue behind it. */
export const PROMPT_PRIORITY = {
  campus: 60,
  cookie: 50,
  tour: 40,
  profile: 35,
  notifications: 30,
  closure: 20,
  promo: 10,
} as const;
