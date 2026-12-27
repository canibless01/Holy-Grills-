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

**Placement decision: a blocking card at the first checkout, not after the first order.**

Reasons:

1. It is the first moment the data is genuinely needed. The kitchen, the department reports and the birthday rewards all read it, and none of them read it before an order exists.
2. Asking at the second order leaves the first order's analytics permanently incomplete, and a student who orders once and never returns never completes the profile. The birthday and department features would silently miss exactly those people.
3. Checkout already holds the cart and the payment intent, so a card inside it keeps the order alive. A redirect to a separate page would risk losing the cart, and a new page is a new navigation structure.
4. One gate is one code path. Two gates (a nudge, then a block) is twice the surface for the same result.

The same card appears on the Profile screen in a calmer form when nothing is forcing it. It disappears the moment the profile is complete. There is no popup, no banner, no new route and no change to the navigation.

Guests are unaffected: they have no profile. Admin, kitchen and rider roles are never blocked.

## Backend

| Piece | File |
| --- | --- |
| Single definition of "complete" | `app/services/profile_completion.py` |
| Flag, trigger, backfill, nullable columns | `migrations/20261222120000_progressive_profiling.sql` |
| `GET /auth/me` returns `profile_completed` and `profile_missing` | `app/services/auth_service.py` |
| Registration no longer requires the study fields or birthday | `app/routes/auth.py` |
| `POST /orders` refuses an incomplete student profile | `app/routes/orders.py` |
| Refusal copy | `app/messages.py` |
| Contract tests | `tests/test_profile_completion.py` |

The API computes completeness from the row on every read. The stored boolean is a mirror for SQL reports and admin filters, kept correct by a trigger, so an un-migrated database still answers correctly and a migrated one can be queried cheaply.

A refusal is `400` with `code: "PROFILE_INCOMPLETE"` and `missing: ["department", ...]`. Checkout treats that as a stale session: it refreshes the user, and the card appears instead of a raw error.

### Operational switch

`ENFORCE_PROFILE_COMPLETION` (default on) turns the order gate off from the environment without a code deploy. A profile read that fails is logged and lets the order through: a Supabase blip must not close the kitchen.

## Verification

| Check | Result |
| --- | --- |
| `python -m unittest tests.test_profile_completion` | 11 tests OK |
| `tsc --noEmit` | clean |
| `eslint --quiet` | clean |
| `npm run build` | pass, including the new `test:progressive-profiling` gate |
| `npm run smoke` | PASS |

`scripts/test-progressive-profiling.mjs` fails the build if a profiling field creeps back into the signup payload, if the card loses a field or its save, if checkout loses its gate or the backend loses its refusal, or if the migration loses the flag, the trigger or the backfill.

## Known gaps

- Birthday is not editable on Profile after completion. Admins can correct it from the admin user record.
- The unused `FE_REGISTER_*` registry keys for the removed fields are still in `app/messages.py`. They are warnings in `messages:check`, not failures.
