/**
 * Guided tour bookkeeping.
 *
 * Signup drops a single pending flag before it redirects, so the tour knows to
 * appear on the first signed-in screen and nowhere else. Skipping and finishing
 * clear that flag the same way: the tour is offered once after signup, then only
 * when the customer asks for it again from the account drawer.
 */
const PENDING_KEY = 'hg_tour_pending';

export const requestGuidedTour = () => {
  try {
    window.localStorage.setItem(PENDING_KEY, '1');
  } catch {
    /* storage blocked: the tour simply waits for the next tap */
  }
};

export const guidedTourPending = () => {
  try {
    return window.localStorage.getItem(PENDING_KEY) === '1';
  } catch {
    return false;
  }
};

export const finishGuidedTour = () => {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing to clear */
  }
};
