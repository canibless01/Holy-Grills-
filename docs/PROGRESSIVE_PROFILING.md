# Progressive profiling

Signup asks for identity only. Department, academic level and birthday are collected once, at the moment they are first needed, instead of in an eleven-field form nobody finishes.

## Why this split

The old form asked for name, nickname, email, phone, campus, birthday, school, department, level, password, confirm, referral, terms and promotional email in one screen. The last four study fields were the ones people abandoned on, and nothing before the first order actually needed them.

| Field | Signup | Later |
| --- | --- | --- |
| Full name, email, phone, password | asked | editable on Profile |
| Promotion opt-in (`promotional_emails`) | asked, optional | preferences |
| Campus | asked when more than one is active | switchable |
| Referral code | asked (optional) | no |
| School / faculty | no | completion card, derived from the department |
| Department | no | completion card |
| Academic level | no | completion card |
| Birthday | no | completion card |

## Where the rest is asked

**One step at a time, on the dashboard, the profile page, and at checkout. Not a single form.**

The card reads as a sequence, not a paragraph: a tinted header names the step and offers "Later",
a real ordered list shows the three steps with the finished ones ticked, each field carries a label
and an icon, and the action names what happens next ("Continue to level", "Continue to birthday",
"Finish profile"). It asks for the next missing field only, never all three at once:

| Step | Question | Saved alone |
| --- | --- | --- |
| 1 of 3 | Which department are you in? | `department`. The school is asked first, inside the same step, and narrows the department list; it is never sent, because the backend derives `faculty` from the department mapping. |
| 2 of 3 | What level are you in? | `academic_level` |
| 3 of 3 | When is your birthday? | `date_of_birth` |

Each step posts one field, refreshes the session, and then the next step appears. The step
shown is derived from the server's `profile_missing`, so closing the app loses nothing and the
customer resumes at the next gap, on any device.

**Placement: a pop-up, not a section of the page.** The card opens as a dialog over the
dashboard, the profile page and checkout. A form that sat in the scroll was easy to miss and
pushed the real page down; the pop-up takes the screen, which is the point, and the page behind
it stays exactly where it was.

Three things make that safe:

- **One popup at a time.** The prompt registers with `lib/promptQueue.ts` at `profile` priority
  (35), behind the campus gate (60), the cookie bar (50) and the guided tour (40). It cannot
  stack on another prompt, and a new account sees the tour first.
- **Closing is a session decision.** "Later", Escape and the backdrop all close it and record the
  session dismissal, so it does not reopened on the next screen. It is not stored forever.
- **One way back.** A single reminder row ("2 of 3 details left", one action) replaces the old
  inline card. It opens the pop-up again on demand, and it disappears with the profile.

At checkout the pop-up carries both the choice and the steps: the choice first, then the same
dialog swaps to step 1 once the customer picks "Complete profile and continue". "Not now" closes
it without making the choice, and the order button stays disabled until the customer finishes
the profile or picks the guest path, so closing the dialog never silently places a guest order.

**Placement decision: a blocking card at the first checkout, not after the first order.**

Reasons:

1. It is the first moment the data is genuinely needed. The kitchen, the department reports and the birthday rewards all read it, and none of them read it before an order exists.
2. Asking at the second order leaves the first order's analytics permanently incomplete, and a student who orders once and never returns never completes the profile. The birthday and department features would silently miss exactly those people.
3. Checkout already holds the cart and the payment intent, so a card inside it keeps the order alive. A redirect to a separate page would risk losing the cart, and a new page is a new navigation structure.
4. One gate is one code path. Two gates (a nudge, then a block) is twice the surface for the same result.

The same pop-up appears on the Dashboard (the first screen after signup), on the Profile screen
and at checkout. It and its reminder row disappear the moment the profile is complete. There is
no new route and no change to the navigation.

## Checkout: two clear choices

A signed-in customer with an incomplete profile is never trapped and never silently downgraded.
Checkout shows the choice with its consequences in plain words:

| Choice | What happens |
| --- | --- |
| Complete profile and continue | The three steps run inside checkout. The order is placed on the account, so HP and order history follow it. |
| Continue as guest | The order is sent without the saved session, through the existing guest checkout (`liveApi.orders.createAsGuest`, `anonymous: true`). A guest checks out on the same Paystack page as everyone else, with bank payment, card, USSD or transfer, so the screen never asks a guest for card details. Tracking uses the existing claim-token receipt. |

No parallel guest system was created: the guest choice reuses the guest submit path, the guest
receipt and the email-based reconciliation that already links guest activity to an account. A
guest who later registers with the same email is linked exactly as before.

## One SQL file

`migrations/20261222120000_progressive_profiling.sql` is the whole database fix and the only one:
optional columns, the `profile_completed` flag, the trigger, the partial index and the backfill,
in one paste inside `begin; ... commit;`. It is idempotent, and it is written against the row as
JSON (`public.hg_profile_row_complete(to_jsonb(new))`), so it does not fail if an optional column
such as `academic_level_id` does not exist in a given database. The build gate fails if a second
SQL file starts mentioning the flag.

It also closes the gaps around the flag, because a column nobody can see is not a fix:

| Step | Why |
| --- | --- |
| Rebuild `reporting_profiles` | A view written as `select t.*` freezes its column list at creation, so admins could not filter on `profile_completed` until the view was rebuilt. The rebuild is guarded and never aborts the file. |
| Fill `department` / `faculty` text from `department_id` | The monthly birthday report and the department birthday wish read the text, not the id, so an id-only row showed a blank department. |
| Clear study references on anonymised rows | `hg_anonymize_user` scrubbed the readable fields but left `department_id` behind, which still says which department a deleted person studied in. |

`profile_completed` is written only by the trigger. The API reads it and never sends it: the PATCH
field allow-list excludes it, so no request can set its own flag, and the admin user list and user
record now return it for filtering.

## The birthday is permanent

A customer sets the birthday once. `update_profile` refuses any later change with
`BIRTHDAY_LOCKED`, comparing against the stored value, so a profile form that re-posts every
field still saves. Re-saving the same date is allowed.

Clearing is refused too. A `null` or blank `date_of_birth` used to slip past the comparison and
null the column, which would let the same account set a fresh date (today) and claim the birthday
reward again; both are now a locked-birthday refusal once a date exists, and a blank on a profile
with no date is simply a no-op. Admins correct it from the admin user record:
`PATCH /admin/users/<id>/birthday`, admin role only, campus-scoped, age-validated and audited
(`correct_birthday`).

## Backend

| Piece | File |
| --- | --- |
| Single definition of "complete" | `app/services/profile_completion.py` |
| Flag, trigger, backfill, nullable columns | `migrations/20261222120000_progressive_profiling.sql` |
| `GET /auth/me` returns `profile_completed` and `profile_missing` | `app/services/auth_service.py` |
| Registration no longer requires the study fields or birthday, and a blank is never stored | `app/routes/auth.py`, `app/services/auth_service.py` |
| Saving a department (name or id) always writes the name and faculty text | `app/services/auth_service.py` |
| Account deletion clears the study references | `app/routes/auth.py` |
| Admin user list and record expose the flag | `app/routes/admin.py` |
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
| `python -m unittest tests.test_profile_completion` | 34 tests OK |
| `node scripts/progressive-profiling-evidence.mjs --flow` | FLOW OK (registration payload, one field per step, card gone) |
| `tsc --noEmit` | clean |
| `eslint --quiet` | clean |
| `npm run build` | pass, including the new `test:progressive-profiling` gate |
| `npm run smoke` | PASS |

`scripts/test-progressive-profiling.mjs` (95 checks) fails the build if a profiling field creeps
back into the signup payload, if the card collapses back into one form, loses a step or stops
saving each step alone, if the card leaves the dashboard or the profile page, if checkout loses
either choice or the guest path stops using the guest endpoint, if the backend loses its refusal,
the birthday lock or the admin correction, or if the migration loses the flag, the trigger or the
backfill.

## Screenshots

Real captures of the running app are in `docs/evidence/progressive-profiling/` (12 states:
signup, the pop-up at step 1 with school then department, steps 2 and 3, the dashboard with no
pop-up, the same pop-up on the profile page, the three checkout states, and the reminder row
after "Later"). `scripts/progressive-profiling-evidence.mjs` takes them and also runs the
request-level walkthrough: registration payload, one field per step, pop-up gone at the end.
Dialog states are captured at viewport size; a fixed dialog composites badly in a full-page
screenshot.

`docs/design/progressive-profiling-states.html` remains the annotated state sheet, rendered with
the production stylesheet (`node scripts/design-preview.mjs`, served at `/design-preview.html`).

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
- The screenshots use a stubbed API, so they show layout and copy rather than live data.
- Step 1 asks the school before the department but the heading stays "Which department are you in?", because the department is the answer that gets saved; the school is the filter above it.
