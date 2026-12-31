# Checkout clarity: four frictions, and what changed

Four things were getting in the way of placing an order. None of them needed a new
page or a new endpoint.

## 1. "Your checkout total changed" when the total had not changed

The checkout pins the number the shopper saw (`expected_total`) and, alongside it,
the preview plans it was shown from: reward claims, free sides, the food HP plan,
the HP bonus plan. The backend compared the plans first and refused the order with
`ORDER_PRICE_CHANGED` if any of them differed — even when the money was identical.
Any harmless drift in those preview structures therefore told the customer the
price had changed, with a banner they could not act on and a total that never moved.

Now the total is the contract:

- `create_order` compares `expected_total` first. If the money moved, that is still
  `ORDER_PRICE_CHANGED`, with a fresh quote in the response.
- A preview plan that drifted under the same total is logged
  (`create_order: preview plan drifted, total unchanged: ...`), not refused.
  Clients that do not pin a total keep the strict behaviour.
- If a reply still arrives as `PRICE_CHANGED`, the checkout compares the refreshed
  total with the one on screen. Same money gets one quiet retry with the server's
  own quote — reward and free-side snapshots included — instead of a banner. Only
  a genuinely different number is shown to the customer, and the retry cannot loop.

Covered by `tests/test_checkout_quote.py::test_matching_pinned_total_tolerates_preview_plan_drift`
(and the existing no-pinned-total test still raises), plus `test-checkout-clarity`.

## 2. Squad order: the dropdown that never appeared

Two bugs, one symptom:

- The squad picker hid behind a tap. A shopper whose cart qualified saw a bar and
  had to guess that tapping it revealed the picker.
- Worse, `SquadOrderSection` returned `null` when the shopper had no squads yet, so
  that tap expanded into nothing at all. A failed `/squads` read looked the same.

Now a qualifying cart opens the picker by itself (the bar can still collapse it),
the bar states the count and the allowed range (`Ready — 4 items, 3-6 allowed`), and
the section always has something to say: loading, a failed read with a retry, or the
empty case with a link to create a squad. The select is on screen with the shopper's
squads without a second tap.

## 3. Guest details are the shopper's own details

A signed-in customer who chose "Continue as guest" used to get no details form at
all — the "Your Details" card rendered only when signed out, while the guest order
still required a name, phone and email. Pressing Place Order could answer "please
enter your name" with no field in sight.

Now the guest card shows on both guest paths, is prefilled from the account (name,
phone, email), says so ("Filled in from your account. Change anything that is
different for this order."), and stays editable. The same values are what get
validated and sent, so a prefilled field can never read as missing. A stored
`234...` number is normalised to `+234...` before validation.

## 4. The pop-up fits

The profiling pop-up was readable but loose. The header, stepper, body copy, fields
and action were all tightened, and the trailing "each answer saves on its own" line
is gone (the reminder row already covers pausing). The step-1 pop-up is 357px tall;
the checkout choice is 261px. Same questions, same saves, same order.

## Evidence

`docs/evidence/checkout-clarity/` has the five captures and a table explaining each.
`scripts/checkout-clarity-evidence.mjs` takes them and runs the assertions;
`scripts/test-checkout-clarity.mjs` (37 checks, in `npm run build`) guards the source.
