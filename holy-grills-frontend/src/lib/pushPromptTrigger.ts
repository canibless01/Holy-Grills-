import { sessionStore } from '@/lib/storage';

const KEY = 'hg_push_after_cart_v1';
const EVENT = 'hg:push-after-cart';
const DISMISSED = 'hg_push_prompt_dismissed_session_v1';

// A successful cart addition is the first moment at which order updates have
// an obvious purpose. Persist for this tab so navigation cannot lose it.
export function markPushPromptEligible() {
  sessionStore.setItem(KEY, '1');
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

export function isPushPromptEligible() {
  return sessionStore.getItem(KEY) === '1';
}

export function onPushPromptEligible(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

export function dismissPushPromptForSession() { sessionStore.setItem(DISMISSED, '1'); }
export function wasPushPromptDismissed() { return sessionStore.getItem(DISMISSED) === '1'; }
