# Current main review — 2 December 2026

Baseline: `8ddba5a`. This is a bounded automated regression and security review, not proof that every production workflow is safe.

## Verified fixes

- Team reward approval now uses the actual database client's `single()` method and dictionary response. Earlier mocks implemented a nonexistent `maybe_single()` method and hid a production failure.
- Approval, mark-paid and decline verify the proposal campus before invoking backend-only reward functions. Super admins retain cross-campus authority; missing and foreign proposals cannot reach mutation RPCs.
- Manual reward attribution and ingredient-cost edits check recipient/catalogue campus. Writes retain a campus predicate.
- Reward report entries, outstanding vouchers/credits and uncosted items respect the selected campus. Legacy credits without an explicit campus follow their owner. Expiry filters use an actual UTC timestamp and include perpetual rewards.
- Unavailable report sections return an error instead of misleading empty totals. Malformed bodies, nonfinite amounts and invalid payment flags are rejected; the string `false` no longer marks cash paid.

## Automated verification

- Baseline backend: 2,424 passed. After fixes: 2,458 passed, including 34 new regressions using the actual query class with mocked HTTP.
- Baseline frontend typecheck, lint, full production client/SSR/prerender build and native adapter/manifest contracts passed.
- Backend tests use fake credentials and a network guard that blocks external connections. No real payment, reward grant or customer-wide campaign was executed.

## Live database evidence (read only)

Test Two (`zaxdkrmzyibkvlsrgmvq`) has backend-only grants for wallet auto funding/transfer, reward approval, cash settlement, monthly reward preparation and team workspace functions checked in this review. No schema or customer data was changed.

The security advisor still reports warnings. Reviewed HP report functions enforce active admin identity and campus scope; `hg_hp_grant_segment` checks campus-admin/service-role authority. Several other publicly callable definer helpers require individual review rather than blanket revocation because policies depend on them. Four search-path warnings concern immutable calculation/label helpers; `pg_net` is in public. Leaked-password protection is disabled. RLS-without-policy notices include intentionally backend-only tables, and do not imply permissive access.

Advisor references: [function search path](https://supabase.com/docs/guides/database/database-linter?lint=0011_function_search_path_mutable), [definer grants](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable), [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## Dependency patch verification

Baseline npm production scan reports six affected package entries (four high, two moderate). Compatible patches reduce this to two related Router entries (one high, one moderate). Router 6.30.6 fixes its directly reported XSS advisory, but the scanner still flags router advisories whose complete fix requires Router 7.18.3 or later. A major router migration is not part of this small patch. Do not describe the scan as clean.

Updated PyJWT to 2.15.0 and python-dotenv to 1.2.2; scanning those two installed versions reports no advisories. The original Python scan included duplicate identifiers and local development/installer tooling. This two-package result does not claim all Python tooling was upgraded.

Only selected compatible npm packages were changed. Their release dates were checked against the repository's seven-day cooldown; broad audit-fix updates were discarded. An isolated npm clean install, typecheck, lint, complete production build and native contracts pass after the selected updates. All 2,458 backend tests also pass with the patched Python packages.

## Provider/device verification

No fresh real-device notification, SMTP delivery, Android installation or production payment challenge was performed in this review. Existing user confirmations remain historical evidence, not a new end-to-end acceptance result.

## Ambassador wallet-credit decision

No new wallet-credit reward feature was implemented. Current cash approvals record expenditure, not wallet credit. If promotional rewards should be transferable between same-campus users and spendable normally, reuse the existing wallet and retain a distinct reward source and idempotent grant reference. Do not classify them as paid wallet funding or grant top-up HP when issuing/transferring them. Credit is outstanding spendable liability and can subsidize delivery; discounts offer tighter food-margin control. Cancellation/refund recovery must preserve the original source.

## Community-manager abandoned-cart alerts

The additive migration introduces a backend-only recipient lookup. Existing configured recipients remain; active community managers receive abandoned-cart alerts only for their own campus, at the email on their profile. The existing alert-enabled setting and 30-minute inactivity checks still apply. Email normalization and the existing per-campus/kind/episode/recipient unique key prevent duplicate fanout. Eligibility is rechecked at send time, so deactivated/transferred managers lose access unless their email is independently configured as an operational recipient.

Financial daily/weekly reports and paid-order alerts are not automatically extended to community managers. Abandoned-cart mail retains customer contact details and no longer directs non-admin recipients to an admin-only page.

Verified against an empty disposable PostgreSQL database: scoped recipients, inactive/foreign/student exclusion, shared-address deduplication, duplicate queue/claim/begin protection, role revocation, disabled alerts and backend-only lookup permissions. SQL test: `holy-grills-backend/tests/sql/operations_recipients_acceptance.sql`. Migration applied to Test Two. Read-only live verification found two active manager profiles and both eligible for their campus cart alerts, neither automatically added to financial reports. No test emails were sent and actual inbox receipt remains unverified.

A further real-client contract regression fixes the ambassador score writer discarding its successful RPC receipt by calling `.execute()` on an already returned dictionary. The database call had already occurred; this corrects the return/recovery reporting rather than inventing a second score write. An AST scan found no other direct RPC-to-execute chains in application Python.
