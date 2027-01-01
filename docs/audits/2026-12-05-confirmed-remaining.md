# Confirmed remaining work — 5 December 2026

Source baseline: GitHub main `e69a25f` (application revision `7f2efd2`). This
reconciles the latest closeouts and current code. Historical October/early-November
pending tables are not the current backlog. This is bounded verification, not
certification of every possible workflow or future external delivery.

## Correction to the earlier generic remaining list

The admin action audit, CMS/settings/feature-consumer review, recorded
reward/promo/refund combinations and event recovery had already been closed for
their documented cases. The 21/25 November closeouts and 26 November final scope
supersede older inventory-only wording. Current signup, notification, birthday and
wallet follow-ups also have their own later evidence. They must not be reopened
as wholly unfinished areas merely because an old checklist says pending.

## Fresh verification

| Area | Result and limit |
|---|---|
| Application regression | 2,539 backend tests passed on the baseline. Frontend typecheck, lint, complete client/SSR/prerender build and native contracts passed. |
| Student loading | Dashboard, wallet, funding, catalogue and ranking passed delayed-transport browser cases. Menu/dashboard/CMS/settings/reward loading cases passed. These verify useful rendering/read isolation, not real-phone network speed. |
| Admin/CMS/settings | Mobile/desktop commerce pagination/search/race/loading; settings/System invalid/stale/retry/diagnostic controls; global flag mutation, failed read/write, override visibility and campus-admin restrictions passed browser checks. The CMS harness still expected eager newsletter reads; it was corrected to require deferral until the tab opens. |
| Combined rewards | The existing combined campaign side/delivery/HP + promo + order-lock SQL passed against the live schema: partial refund, repeated request, changed configuration, final cancellation and subsequent-intent conservation. All fixtures rolled back. |
| Events (enabled) | The existing paid-refund SQL passed against the live schema: member wallet/HP refund, guest provider-refund intent/lease/review, promo/seat/cost restoration, interruption/replay, check-in and role/campus guards. Native mobile/desktop refund/review forms also passed. No actual provider refund was issued. |
| Interrupted notification recovery | Live rollback-only lease/capture, uncertain-email suppression, stable push retry, stale-token rejection, bounded retries, provider review and authenticated privacy tests passed. The current uncertain-dispatch count was zero. This does not predict every future crash. |
| Birthday rewards | Live rollback-only annual replay, department/campus boundaries, private gift destination and duplicate-notice checks passed. The current live due and missed-birthday counts were both zero. |
| Signup | Two Auth users were created after the 4 December permission fix, both with profiles. No Auth error entries were returned in the checked 4 December 20:00–5 December 10:00 UTC window. This supports recovery; it does not prove zero future failures. |
| Deployment/jobs | API healthy; API/worker/beat/frontend deployment statuses successful. Recent genuine job receipts include wallet funding, scheduled orders, preparation, newsletters, blasts and cart scans on the current application revision. Disabled pass renewal is correctly skipped. |
| Community-manager mail | Thirty accepted cart-alert records and two accepted birthday-report records exist for active managers. Read-only Resend checks of each manager's latest cart alert and birthday report all returned delivered. Delivery is distinct from inbox reading. |
| Scheduled-order reminder | Two existing email dispatches are marked sent and Resend reports both delivered; two other channel deliveries are skipped and are not counted as delivery. This supersedes the old claim that no scheduled reminder exists. The recipient's actual private tracking tap remains unobserved here. |

The old local schema copy lacks several newer RPCs, so it was not treated as the
current database. The financial/recovery checks above used reviewed explicit
BEGIN/ROLLBACK fixtures against the live schema instead. There were zero retained
audit Auth accounts after the run. No customer-wide test campaign, production
cleanup, payment or external refund was performed.

## Actual defect found and repaired

On 5 December the daily birthday-award job (08:00 WAT) and ambassador promo
reminder (09:00 WAT) failed on Supabase read timeouts. `max_retries` alone did not
enable Celery retries. Both now have automatic bounded exponential backoff/jitter;
the monthly birthday-report capture receives the same protection. No new schedule
or worker is introduced. Existing annual/monthly/notification receipts remain the
duplicate boundary, and ambiguous external email sends are not blindly replayed.

Fourteen focused tests pass after the change, including six that execute Celery's
real eager retry path: transient failure then recovery, and persistent failure
stopping at the configured limit, for all three jobs. The baseline full-suite
count above predates these six additional tests. Production workers must deploy
the fix; no worker crash or broad message run is manufactured to prove recovery.

## Confirmed remaining technical work

1. **Router dependency upgrade/security review.** Current production npm audit
   still reports two affected package entries (react-router high and
   react-router-dom moderate). It identifies redirect normalization, SSR hydration
   and route-matching advisories. The registry's complete fix is a Router 7 major
   upgrade (currently suggested 7.18.7), which was not mixed into this scoped
   recovery repair. Existing guards/tests do not justify calling the dependency
   scan clean. See [redirect advisory](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6),
   [hydration advisory](https://github.com/advisories/GHSA-337j-9hxr-rhxg),
   [redirect bypass](https://github.com/advisories/GHSA-7m2v-44vx-v55w) and
   [route-matching advisory](https://github.com/advisories/GHSA-x8j4-g9rr-8j87).
2. **Known Supabase configuration/advisor exceptions.** The previously reviewed
   baseline remains: four function-search-path warnings, pg_net in public,
   six anonymous/fifteen authenticated definer-helper warnings, and disabled leaked
   password protection. Private RLS tables with no browser policies are deliberate
   denials, not public access. Policy helper execution must not be revoked blindly.
   The earlier plan/managed-extension restrictions remain recorded exceptions;
   no paid upgrade, broad grants or extension rebuild was performed.
   [Search paths](https://supabase.com/docs/guides/database/database-linter?lint=0011_function_search_path_mutable),
   [definer helpers](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable),
   [pg_net placement](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public),
   [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## Observations still requiring real activity, not unfinished feature code

- Staff device receipt/tap for genuinely due birthday/content reminders and a
  customer's scheduled-reminder private tracking tap. Provider delivery is already
  recorded separately above; it is not a device screenshot or tap observation.
- Future natural retry/crash recovery, provider failover/bank settlement and
  special guest refund outcomes. Controlled money/recovery tests pass. Existing
  owner-confirmed ordinary order, native push, installation and GPS acceptance is
  retained; those are not made unfinished by every unrelated deployment.
- Actual phone/network latency and steady-load Railway RAM after the recent
  changes. The browser tests verify loading behavior and bounded reads; they are
  not a new field performance benchmark or a promise about every network.

## Optional/deferred work, not current launch blockers

Multi-store ordering, store pickup, delivery pass and marketplace remain disabled
in live flags. Actual stores/staff pins, pass policy/pricing and optional
pass-specific provider exercise belong to their deliberate activation. Events are
enabled and were included above. Existing deferred product expansions remain as
listed in the 26 November final scope; this review did not add them to the backlog.
