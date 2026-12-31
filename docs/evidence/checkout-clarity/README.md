# Checkout clarity: the screenshots

Captured from the real build at phone width (390 × 844 @2x) by
`scripts/checkout-clarity-evidence.mjs`. The API is stubbed through request
interception: no account is created, no order is placed, no payment is touched.

| Shot | What it shows |
| --- | --- |
| `01-profile-popup-compact.png` | The profiling pop-up on the dashboard, compact: one icon, the step, the three-step rail, the two selects, one action. 357px tall, so it reads in one screen without scrolling. |
| `02-checkout-choice-compact.png` | The complete-or-guest choice at checkout, same compact frame: 261px, half a phone screen, with "Not now" still the quiet exit. |
| `03-squad-open-empty-state.png` | A cart with 4 items (range 3-6) opens the squad picker by itself. This shopper has no squads yet, so the section says so and offers "Create a squad" instead of the blank gap it used to leave. |
| `04-squad-picker-open.png` | The same cart with squads: the tag dropdown is on screen without a second tap. |
| `05-guest-details-prefilled.png` | A signed-in shopper who chose the guest path gets the details card, prefilled from the account (name, phone, email) and editable. |
| `06-guest-panel-use-account.png` | The guest panel after the choice: titled "Ordering as a guest", one line of explanation, and a full width "Use my account instead" button (328 × 42) instead of the red line of text it used to be. |
| `07-guest-switch-popup.png` | "Use my account instead" opened the pop-up, with both choices on it, so the account is reachable after the guest path dismissed the prompt. |
| `08-guest-after-switch-back.png` | Choosing "Continue as guest" inside the pop-up closed it and landed back on the guest order, with the way to the account still in sight. Not stuck. |
| `09-split-wallet-bank.png` | The split method as it reads now: "Split (Wallet + Bank)", "the rest by bank transfer", "Bank portion: ₦9,300". |

The checks in the same run assert what the pictures show: the pop-up height, the
squad bar's item range, the empty state's copy, the dropdown options, the three
prefilled values, the guest panel's button size, the pop-up closing when the guest
path is chosen again, and the split wording. `npm run test:checkout-clarity`
guards the source of all of it in `npm run build`.
