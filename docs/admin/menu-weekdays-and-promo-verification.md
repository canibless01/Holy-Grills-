# Menu delivery days and promotion verification

In **Admin → Menu → an item's Campus settings → Delivery days**, choose individual weekdays, Every day, or Weekends. Rules belong to that campus; selecting Sunday does not override a campus's closed-Sunday rule. The restriction follows the actual preparation/delivery date in Lagos, including scheduled orders. Items remain visible and can be added any day, with a small Weekend only (or named-day) tag. Checkout offers all meals together on a matching date or separate checkouts for each delivery group. Each checkout has its own payment and delivery fee; unpurchased rows remain in the cart. A single payment for multiple delivery dates is not introduced. This is a recurring weekday control, not a new launch-date preorder system.

Defaults are unchanged: `available_weekdays = NULL` means every day. No item is assigned a weekend rule automatically; no prices or existing orders are modified. The staff availability endpoint validates arrays and respects existing admin/kitchen campus permissions. Students, riders and community managers cannot configure it.

The date picker filters out incompatible days; changing the scheduled date refreshes the quote. Cart responses reuse their existing bulk availability read to include weekday metadata, without an extra checkout API call. Checkout validates the selected fulfilment date; menu-linked earned rewards use it too. A database trigger guards every new menu-linked order line, including zero-price rewards, against stale carts. A failure rolls back its containing admission transaction. Error messages ask the customer to choose an available date or remove the item. Existing idempotent order replays still resolve before mutable availability checks.

## Verification

- 2,603 backend tests pass, including weekday validation, guest/member quote paths, scheduled Saturday versus Monday, real role middleware and forged campus headers, existing reward/promo combinations and offset-aware promo expiry.
- Local PostgreSQL transaction tests prove allowed/rejected days, free-reward bypass rejection, no orphan order after an interrupted admission, restoration to everyday and invalid-array rejection. All fixtures roll back.
- Mobile/desktop browser checks use mocked transport only and cover weekday choices, disabled empty selection and save-error retry; no production menu changes.
- Full production frontend build, typecheck and lint pass.
- Production existing financial rollback proof passed: squad discount, earned physical reward, campaign HP/sides/delivery benefit, promo, order lock, partial refund, replay, changed campaign configuration, final cancellation and restoration. No external sends, charges or retained fixtures.

## Promotion capabilities

Checkout codes currently support flat/percentage **cart or selected menu-item discounts**. Item codes only discount eligible food lines, capped at their value; unrelated food, delivery and standalone add-ons are excluded. Campus, dates, minimum spend and serialized global/per-member limits remain enforced. Guest checkout codes require signing in; this restriction was not changed.

**HP gifts are supported by the existing gift-campaign reward system, not by a checkout promo code.** No HP-code redemption feature was invented or enabled as part of this verification. Existing HP campaigns have validation, scope and duplicate-claim protection, with combined financial rollback coverage as above.

A real bug was fixed: ISO timestamp strings with different UTC offsets were previously compared alphabetically during promo preview/checkout. They now compare actual instants, agreeing with the database's authoritative timestamp checks.
