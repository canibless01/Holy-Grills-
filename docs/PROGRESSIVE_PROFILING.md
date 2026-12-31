# Progressive profiling

Signup asks for identity only. Department, academic level and birthday are collected once, at the moment they are first needed, instead of in an eleven-field form nobody finishes.

## Why this split

The old form asked for name, nickname, email, phone, campus, birthday, school, department, level, password, confirm, referral, terms and promotional email in one screen. The last four study fields were the ones people abandoned on, and nothing before the first order actually needed them.

| Field | Signup | Later |
| --- | --- | --- |
| Full name, email, phone, password | asked | editable on Profile |
| Campus | asked when more than one is active | switchable |
| Referral code | asked (optional) | no |
| School / faculty | no | completion card, derived from the department |
| Department | no | completion card |
| Academic level | no | completion card |
| Birthday | no | completion card |

## Where the rest is asked

**One step at a time, on the dashboard, the profile page, and at checkout. Not a single form.**

The card asks for the next missing field only, never all three at once:

| Step | Question | Saved alone |
| --- | --- | --- |
| 1 of 3 | Which department are you in? | `department` (the school and faculty come from the department mapping) |
| 2 of 3 | What level are you in? | `academic_level` |
| 3 of 3 | When is your birthday? | `date_of_birth` |

Each step posts one field, refreshes the session, and then the next step appears. The step
shown is derived from the server's `profile_missing`, so closing the app loses nothing and the
customer resumes at the next gap, on any device. The prompt can be postponed for the session
on the dashboard and the profile page; checkout asks for a decision instead, because an order
is waiting.

**Placement decision: a blocking card at the first checkout, not after the first order.**

Reasons:

1. It is the first moment the data is genuinely needed. The kitchen, the department reports and the birthday rewards all read it, and none of them read it before an order exists.
2. Asking at the second order leaves the first order's analytics permanently incomplete, and a student who orders once and never returns never completes the profile. The birthday and department features would silently miss exactly those people.
3. Checkout already holds the cart and the payment intent, so a card inside it keeps the order alive. A redirect to a separate page would risk losing the cart, and a new page is a new navigation structure.
4. One gate is one code path. Two gates (a nudge, then a block) is twice the surface for the same result.

The same card appears on the Dashboard (the first screen after signup) and on the Profile
screen in a calmer form. It disappears the moment the profile is complete. There is no popup,
no banner, no new route and no change to the navigation.

## Checkout: two clear choices

A signed-in customer with an incomplete profile is never trapped and never silently downgraded.
Checkout shows the choice with its consequences in plain words:

| Choice | What happens |
| --- | --- |
| Complete profile and continue | The three steps run inside checkout. The order is placed on the account, so HP and order history follow it. |
| Continue as guest | The order is sent without the saved session, through the existing guest checkout (`liveApi.orders.createAsGuest`, `anonymous: true`). Guest orders are paid by card. Tracking uses the existing claim-token receipt. |

No parallel guest system was created: the guest choice reuses the guest submit path, the guest
receipt and the email-based reconciliation that already links guest activity to an account. A
guest who later registers with the same email is linked exactly as before.

## The birthday is permanent

A customer sets the birthday once. `update_profile` refuses any later change with
`BIRTHDAY_LOCKED`, comparing against the stored value, so a profile form that re-posts every
field still saves. Re-saving the same date is allowed. Admins correct it from the admin user
record: `PATCH /admin/users/<id>/birthday`, admin role only, campus-scoped, age-validated and
audited (`correct_birthday`).

## Backend

| Piece | File |
| --- | --- |
| Single definition of "complete" | `app/services/profile_completion.py` |
| Flag, trigger, backfill, nullable columns | `migrations/20261222120000_progressive_profiling.sql` |
| `GET /auth/me` returns `profile_completed` and `profile_missing` | `app/services/auth_service.py` |
| Registration no longer requires the study fields or birthday | `app/routes/auth.py` |
| `POST /orders` refuses an incomplete student profile | `app/routes/orders.py` |
| Refusal copy | `app/messages.py` |
| Birthday lock and admin correction | `app/services/auth_service.py`, `app/routes/admin.py` |
| Contract tests | `tests/test_profile_completion.py` |

The API computes completeness from the row on every read. The stored boolean is a mirror for SQL reports and admin filters, kept correct by a trigger, so an un-migrated database still answers correctly and a migrated one can be queried cheaply.

A refusal is `400` with `code: "PROFILE_INCOMPLETE"` and `missing: ["department", ...]`. Checkout treats that as a stale session: it refreshes the user, and the card appears instead of a raw error.

### Operational switch

`ENFORCE_PROFILE_COMPLETION` (default on) turns the order gate off from the environment without a code deploy. A profile read that fails is logged and lets the order through: a Supabase blip must not close the kitchen.

## Verification

| Check | Result |
| --- | --- |
| `python -m unittest tests.test_profile_completion` | 15 tests OK |
| `tsc --noEmit` | clean |
| `eslint --quiet` | clean |
| `npm run build` | pass, including the new `test:progressive-profiling` gate |
| `npm run smoke` | PASS |

`scripts/test-progressive-profiling.mjs` (62 checks) fails the build if a profiling field creeps
back into the signup payload, if the card collapses back into one form, loses a step or stops
saving each step alone, if the card leaves the dashboard or the profile page, if checkout loses
either choice or the guest path stops using the guest endpoint, if the backend loses its refusal,
the birthday lock or the admin correction, or if the migration loses the flag, the trigger or the
backfill.

## State sheet

`docs/design/progressive-profiling-states.html` shows all five states at phone width, rendered
with the production stylesheet. `node scripts/design-preview.mjs` copies it into `dist/` with the
current hashed CSS, served at `/design-preview.html`.

## Verification against the ten acceptance points

| # | Requirement | Where it lives |
| --- | --- | --- |
| 1 | Register with preliminary information only | `Register.tsx`, gate checks 1 |
| 2 | Campus saved, never asked again | registration sends `campus_id`; `campus_id` alias on `/auth/me`; no campus prompt for a signed-in user |
| 3 | Department, level, birthday sequential | `ProfileCompletionCard.tsx` steps |
| 4 | Each step saved independently | one field per `updateProfile` call |
| 5 | Resume at next incomplete step | step derived from `profile_missing` |
| 6 | Card disappears when complete | `isProfileIncomplete(user)` guards on Dashboard, Profile, Checkout |
| 7 | Complete at checkout, account-linked order | choice A, authenticated submit |
| 8 | Guest checkout without the profile | choice B, `createAsGuest` |
| 9 | Guest reconciliation unchanged | same guest submit path, claim token, email reconciliation |
| 10 | Birthday not editable by the customer | `BIRTHDAY_LOCKED`, no birthday control in the profile editor, admin correction only |

## Known gaps

- The unused `FE_REGISTER_*` registry keys for the removed fields are still in `app/messages.py`. They are warnings in `messages:check`, not failures.
- Screenshots are a live state sheet rather than exported images: this sandbox has no browser binary, so the states are rendered in the user's own browser with the production stylesheet.
