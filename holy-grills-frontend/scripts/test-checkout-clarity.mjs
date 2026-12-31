/**
 * test-checkout-clarity — the guard on the four checkout/profile fixes.
 * ====================================================================
 * 1. A price-change reply is only a price change when the money moved. The
 *    backend checks the pinned total before it looks at preview plans, and the
 *    client retries once when the refreshed total is the same as the one shown.
 * 2. A guest order carries the customer's details. The guest form shows on both
 *    guest paths, is prefilled from the account and is what gets validated and
 *    sent, so nobody presses Place Order into "please enter your name" with no
 *    field in sight.
 * 3. The squad picker opens itself on a qualifying cart and never expands into
 *    a blank gap: loading, failed and no-squads states all say something.
 * 4. The profiling pop-up stays compact: one screen, no trailing sales line.
 *
 * Run: `npm run test:checkout-clarity` (part of `npm run build`).
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) throw new Error(message);
};

const checkout = read('src/pages/Checkout.tsx');
const button = read('src/components/checkout/SquadOrderButton.tsx');
const section = read('src/components/checkout/SquadOrderSection.tsx');
const card = read('src/components/profile/ProfileCompletionCard.tsx');
const orders = readFileSync(join(root, '..', 'holy-grills-backend', 'app', 'services', 'order_service.py'), 'utf8');
const messages = readFileSync(join(root, '..', 'holy-grills-backend', 'app', 'messages.py'), 'utf8');

// 1. Price changes mean the money moved -------------------------------------
const totalCheck = orders.indexOf("if expected.quantize(Decimal('0.01')) != total_dec:");
const planRaise = orders.indexOf('if plan_drift and expected_total is None:');
ok(totalCheck > 0, 'the backend still compares the pinned total');
ok(planRaise > totalCheck, 'the plan checks run after the total, and only raise without a pinned total');
ok(/if plan_drift:\n\s+logger\.info\('create_order: preview plan drifted, total unchanged/.test(orders),
  'a drifted preview plan with an unchanged total is logged, not refused');
ok(!/if 'expected_free_sides' in payload and payload\['expected_free_sides'\] != free_side_quote\['items'\]:\n\s+raise OrderPriceChanged/.test(orders),
  'no preview plan raises before the total is compared');

ok(/priceRetried = useRef\(false\)/.test(checkout), 'the checkout tracks its one quiet retry');
ok(/Math\.abs\(shownTotal - freshTotal\) < 0\.01/.test(checkout), 'the retry only happens when the refreshed total equals the shown total');
ok(/expected_total: freshTotal/.test(checkout) && /expected_food_hp_plan: fresh\.food_hp_plan/.test(checkout),
  'the retry adopts the server quote instead of resending stale expectations');
ok(/if \(sameMoney && fresh && !priceRetried\.current\)/.test(checkout), 'the retry cannot loop');

// 2. Guest details ----------------------------------------------------------
ok(/\{guestFlow && \(\n\s+<div className="hg-card space-y-2" aria-labelledby="checkout-guest-details">/.test(checkout),
  'the guest details card shows on both guest paths, not only signed out');
ok(/setGuestName\(\(value\) => value \|\| user\?\.full_name \|\| ''\)/.test(checkout), 'the name is prefilled from the account');
ok(/setGuestEmail\(\(value\) => value \|\| user\?\.email \|\| ''\)/.test(checkout), 'the email is prefilled from the account');
ok(/setGuestPhone\(\(value\) => value \|\| user\?\.profile\?\.phone \|\| user\?\.phone \|\| ''\)/.test(checkout), 'the phone is prefilled from the account');
ok(/guest_name: guestIdentity\.name/.test(checkout) && /guest_email: guestIdentity\.email/.test(checkout),
  'the order sends the same details the page validated');
ok(/if \(!guestIdentity\.name\) \{ setError\(msg\('FE_CHECKOUT_ENTER_NAME'/.test(checkout),
  'validation reads the prefilled name, so a prefilled field is never "missing"');
ok(/!\/\^\[\^@\\s\]\+@\[\^@\\s\]\+\\\.\[\^@\\s\]\+\$\/\.test\(guestIdentity\.email\)/.test(checkout),
  'the prefilled email is validated with the same rule as a typed one');
ok(/startsWith\('234'\) && rawGuestPhone\.length === 13/.test(checkout), 'a stored 234... number is normalised before validation');

// 3. Squad picker -----------------------------------------------------------
ok(/const open = eligible && \(expanded === null \? true : expanded\)/.test(button), 'a qualifying cart opens the picker by itself');
ok(/FE_SQUAD_ORDER_READY_ITEMS/.test(button), 'the bar states the item count and the allowed range');
ok(!/if \(!squads\.length\) return null/.test(section), 'the section no longer disappears into a blank gap');
ok(/loadingSquads/.test(section) && /squadsError/.test(section), 'the squad list has loading and failed states');
ok(/FE_SQUAD_ORDER_EMPTY/.test(section) && /to="\/squads"/.test(section), 'a shopper with no squads is told why and offered a way to make one');
ok(/setRetry\(\(value\) => value \+ 1\)/.test(section), 'a failed squad list can be retried without reloading checkout');

// 4. Compact pop-up ---------------------------------------------------------
ok(/space-y-2\.5 p-3\.5/.test(card), 'the card body uses the compact padding');
ok(/h-9 w-9 shrink-0 items-center justify-center rounded-xl/.test(card), 'the header icon is the compact size');
ok(!/FE_PROFILE_SAVE_NOTE/.test(card), 'the trailing sales line is gone from the pop-up');
ok(/Step \{stepIndex \+ 1\} of 3/.test(card), 'the compact header still names the step');
ok(/aria-current=\{current \? 'step' : undefined\}/.test(card), 'the compact stepper still marks the current step');

// 5. Copy exists ------------------------------------------------------------
for (const key of [
  'FE_SQUAD_ORDER_READY_ITEMS', 'FE_SQUAD_ORDER_LOADING', 'FE_SQUAD_ORDER_LOAD_FAILED',
  'FE_SQUAD_ORDER_EMPTY', 'FE_SQUAD_ORDER_EMPTY_ACTION',
  'FE_CHECKOUT_GUEST_DETAILS', 'FE_CHECKOUT_GUEST_DETAILS_ON_ACCOUNT',
  'FE_CHECKOUT_GUEST_DETAILS_PREFILLED', 'FE_CHECKOUT_GUEST_NAME', 'FE_CHECKOUT_GUEST_EMAIL',
]) {
  ok(new RegExp(`^\\s+${key}\\s+=`, 'm').test(messages), `${key} is registered in the backend copy`);
}

console.log(`PASS: price changes mean the money moved, guest details are prefilled and sent, the squad picker opens itself, and the pop-up stays compact (${checks} checks)`);
