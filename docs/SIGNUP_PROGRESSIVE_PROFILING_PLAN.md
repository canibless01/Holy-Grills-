# Signup and profile data: the plan for Option B

Status: **plan only, nothing implemented.** This is the change set Option B needs
before any of it is written, so it can be reviewed and sequenced rather than
discovered halfway through.

## In plain terms

Signup asks eleven things before the account exists. Four of them (school or
faculty, department, level, birthday) are not needed to create an account and
not needed to cook a plate; they are needed later, for cohorts, the leaderboard
and the birthday gift.

The proposal is to ask for the six that matter at signup (name, email, phone,
campus, password, referral code) and collect the other four on a "finish your
profile" screen once the person is inside. Nothing is thrown away and nothing is
guessed: a flag on the profile records whether the four have been answered, so
the app knows the difference between "not asked yet" and "left blank".

What changes: the register form, a new four-field screen, a dashboard card that
nudges until it is done, a column in the admin user list, and the export and
birthday job learning to handle a blank. If the owner wants the data before the
first order, checkout can refuse with a typed error that opens the same screen.

How complex: this is a medium change, not a small one. The form and the new
screen are a day's work. The migration is small (make three or four columns
nullable, add the flag, backfill existing rows). The real work, and the risk, is
in everything that quietly assumes the columns are filled: admin lists,
analytics denominators, CSV export, the birthday job, leaderboard cohort views.
Budget a week including a pass through each of those, and keep it behind a flag
until a week of real signups shows no null-related errors.

## What is there today

`/register` asks for eleven things before an account exists:

| # | Field | Needed to create the account? |
| --- | --- | --- |
| 1 | Full name | Yes, it is the account |
| 2 | Nickname | No, and it is already optional |
| 3 | Email | Yes, login identity |
| 4 | Phone | Yes, delivery contact |
| 5 | Campus | Yes, everything is campus-scoped |
| 6 | School / faculty | No, a grouping for department |
| 7 | Department | No |
| 8 | Level | No |
| 9 | Password | Yes |
| 10 | Confirm password | Yes, client-side only |
| 11 | Referral code | No, and it is already optional |
| + | Promotional emails checkbox | No, and it is a checkbox |

Four fields are genuinely drop-off risk: faculty, department, level, birthday
(birthday is collected through the profile today, not signup). The rest either
create the account or scope the campus.

## Option B, progressive profiling

### 1. What signup keeps

Full name, email, phone, campus, password, referral code. That is it. Nickname
and the promotional checkbox stay as optional extras, unchanged.

### 2. What moves to a "Finish your profile" step

- School or faculty
- Department
- Level
- Date of birth

Collected on a single screen after signup, reachable from the dashboard card and
from Profile. Two different pressures, and the owner picks one:

- **Gate it at checkout.** The first checkout cannot proceed until these four are
  answered, with a one-line reason ("we need your department for the campus
  leaderboard").
- **Reward it.** No gate. Finish the profile and take a one-off HP bonus, set
  once in milestone config rather than hardcoded.

Recommendation: reward it, and gate only the birthday (needed for the birthday
gift). A hard gate at checkout is where carts die, and the data is not needed to
cook a plate.

### 3. Backend work (Supabase)

Tables involved: `auth.users`, `profiles`, `departments`, `academic_levels`,
`campuses`.

1. **Nullability.** `profiles.department_id`, `profiles.academic_level_id`,
   `profiles.date_of_birth` (and the denormalised `department`,
   `academic_level` text columns the register form writes) become nullable. This
   is likely already true for some of them; the plan is to confirm per column
   against the live schema before writing the migration.
2. **Flag.** Add `profiles.profile_completed boolean not null default false`,
   plus `profiles.profile_completed_at timestamptz`. Set true when department,
   level and birthday are all present, via the profile update path, not by a
   trigger that guesses.
3. **Backfill.** One pass setting `profile_completed = true` where the columns
   are already filled, so existing accounts are not asked again.
4. **Checkout gate (if chosen).** The order-creation function reads
   `profile_completed` and returns a typed `PROFILE_INCOMPLETE` error. The
   checkout screen turns that into the "Finish your profile" sheet rather than a
   red toast. No client-side-only gate: the function is the authority.
5. **HP bonus (if chosen).** Emit an `hp_transactions` row with source
   `profile_completed`, once per account, guarded by the existing
   idempotency key pattern so a retried save cannot pay twice.
6. **Registration API.** `POST /auth/register` accepts the reduced body; the
   extra fields become optional so old clients keep working. Validation relaxes
   to match.

### 4. What else has to change

| Surface | Change |
| --- | --- |
| Register page | Remove four fields, keep the same order for the rest, keep the referral box |
| New screen | "Finish your profile": four fields, save, skip |
| Dashboard | One card while `profile_completed` is false, gone once true |
| Profile page | The same four fields, editable at any time, in the section they already sit in |
| Checkout | Optional gate sheet, only when the backend returns `PROFILE_INCOMPLETE` |
| Admin user list | A "Profile complete" column, filterable, so support can see who is missing what |
| Admin analytics | Signup funnel split into "account created" and "profile completed"; cohort numbers keep their denominator explicit |
| Leaderboard / Hall of Fame | Already renders a missing department as blank; confirm nothing assumes it exists |
| Exports | CSV export of users must not throw on null department or level |
| Notifications | Birthday job must skip accounts with no birthday instead of assuming one |

### 5. Order of work

1. Confirm the live schema and write the migration (columns nullable, flag, backfill).
2. Relax the register endpoint and its validation.
3. Ship the reduced form plus the finish-your-profile screen behind a flag.
4. Turn on the dashboard card, then the HP bonus or the checkpoint gate.
5. Update admin list, analytics, exports, birthday job.
6. Turn the flag on for everyone once a week of data shows no null-related errors.

### 6. Risks this has to answer

- **Leaderboard integrity.** Department and level are used for cohort views; a
  null cohort is not a cohort. Any admin view has to show an explicit "not set"
  bucket rather than silently dropping rows.
- **Support load.** More accounts will be incomplete at first contact. The admin
  filter above is the answer, not a support script.
- **Analytics drift.** Any dashboard percentage that divides by "all users"
  changes meaning once profiles can be incomplete. Label the denominator.
- **Re-asking.** The flag must be set on save, not on render, or the card nags
  people who already answered.

## What this plan deliberately does not do

It does not change the auth provider, the session shape, or the campus scoping.
Those already work, and the point of Option B is to shorten one form, not to
rebuild identity.
