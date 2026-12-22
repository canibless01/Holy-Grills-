# Admin reporting coverage — 3 December 2026

Reviewed current main `5e31978` before making these additions. This is a reporting/navigation change, not a change to customer tracking, order creation or rewards issuance.

## What was missing

The existing `/analytics/users` response already includes consented visitors, page views, page rankings, daily activity, sign-ups, streak outcomes and an ordered visitor/payment funnel. A small `EngagementInsights` panel appeared deep inside Analytics → Customers & Engagement, but it omitted page rankings and stage-to-stage loss. Dashboard fetched that response already, but did not show its traffic fields.

## Current entry points

| Area | Where to find it | Figures and limits |
|---|---|---|
| Overview | Dashboard | Existing orders, delivery, sales and HP figures; new last-30-day activity summary; links to ecosystem reports. The summary reuses the existing user-analytics read. |
| Traffic and activity | Site activity | Date/campus-scoped active students, consented visitors, page views, new accounts, page rankings, daily counts, recorded streak outcomes and observed funnel losses. Reads independently of sales/cohort reports. |
| Wallet and automatic funding | Wallet & Funding | Balances, funding, active plans, projections and internal reward-credit circulation. Paid funding remains separate from internal grants. |
| Ambassador and team rewards | Rewards & Performance | Packages, score outcomes, pending team proposals, wallet settlement, reward commitments and actual costs. |
| Ambassador contribution | Ambassadors; Ambassador reviews | Referral sign-ups, paid orders, review decisions and recognition rewards. |
| Delivery subsidy | Delivery Costs | Delivery fees collected, entered rider costs, trips and cushion balance. |
| HP source balances | Analytics → Customers & Engagement → HP balances by source | Current active/pending balances and reconciliation; awards and spending use the date range. |
| Other sales/operations | Analytics | Sales, retention, referrals, gifts, order flow, delivery locations and other existing specialized views. |
| Operational email | Existing daily/weekly reports | Uses the same engagement-summary data family. Website reports allow a custom date range; emails use their own report periods, so counts only match for equal periods and campus scopes. |

## Interpretation and access

- Page events are recorded only after analytics consent; this is not a count of all people who opened the site. Devices can have separate visitor identifiers.
- The funnel is ordered menu → checkout → payment linked to an account within the selected period. Unlinked guest payments cannot complete that measured funnel. A stage difference is an observed gap, not proof of abandoned payment or a reason for leaving.
- Exact exit pages, dwell time and reasons for departure are not collected by this implementation; do not label those as measured data. Historical traffic before tracking is unavailable.
- Activity reports remain financial-admin-only. Existing backend actor and campus checks are retained. Community-manager access is not expanded.
- Dates use Lagos calendar days. Unknown or failed data is not rendered as a confirmed zero. Campus changes remount the section so older requests cannot replace a new campus's view.
- No schema migration, new tracking event, customer campaign or retained production test data is introduced.

## Verification

Frontend type/lint and production build; browser checks at mobile/desktop widths, real navigation from Overview, date filters, error/retry, confirmed zero activity, super-admin campus changes and community-manager exclusion. Existing engagement/reporting backend tests remain in scope. Browser API transport is mocked; this does not claim real visitor-device acceptance or delivery of provider notifications.

## Community visibility follow-up — 4 December 2026

Inspected existing components before extending them: HP reconciliation already exists in HP & Multipliers and Analytics; team membership and the team workspace already exist; birthdays already have a monthly ops-email job and a same-day award miss check. Those are reused.

Site activity now has a Community pulse tab backed by a read-only, backend-only RPC over existing profiles, login streaks and operational-email receipts. It lists current-week student check-ins and recurring monthly birthdays with campus scope and pagination. It reveals day/month, not birth year. The current-week count is participation, not a projected payout. Aggregate community copy is copied locally and contains no names or contact details. The existing HP panel is linked directly, with readable source labels and optional explanations.

Community-manager headers show Team for accounts already tagged for the existing team workspace; ordinary student team navigation and staff permissions remain additive. The panel-switcher label now says Team when Team is the destination. Funnel captions are Menu / Checkout / Paid, with consistent alignment and measurement details collapsed.

Production mail verification: the original 1 December birthday report went to the configured owner address and Resend reports delivered. At the owner's request, one clearly labelled copy of that original report was sent through the normal mail router, counted and audited; Resend reports the copy delivered too. This did not run birthday awards or send messages to celebrants. The live December roster can change as profiles are added or updated after the original report snapshot.

Verification: 2,523 backend tests; isolated PostgreSQL scope, inactive/current-week distinction, pagination and private-function ACL tests (rolled back); six browser workflows for mobile/desktop, campus changes, team-member/nonmember navigation and failed-read recovery. The roster migration changes no tables or customer data; the security-advisor baseline is unchanged.

## Birthday outreach and community-manager reminders — 4 December 2026

Birthday outreach is available in the existing community-manager and admin menus.
It reuses the current birthday roster and its presentation, with a month selector,
optional day link, a photo-request template and a birthday-wish template. Templates
are private campus settings, editable with personalised previews. WhatsApp opens a
message to the recorded phone number; staff review and send it themselves. Opening
WhatsApp is not counted as a completed send. No valid phone means no send link.
Neither birth years nor financial reports are exposed to community managers.

The existing monthly birthday email now resolves active campus community managers
as well as configured operational recipients. It keeps the original per-recipient,
per-month unique receipt and revalidates current role/campus before sending. The
December catch-up queues only the two newly eligible managers, not a repeat owner
report. Other operational-email recipient rules are unchanged.

Private settings also control day-before birthday reminders (09:00 WAT by default)
and ambassador-content reminders (Monday, Wednesday and Friday at 09:00 WAT).
The existing ten-minute operational scan captures these notices; no new worker or
scheduler is added. Atomic deterministic per-day/channel IDs prevent duplicate
capture, and delivery checks role, campus, current day, settings and push opt-outs
again. Reassigned managers do not receive queued campus notices. The legacy admin
promo reminder remains available and now has a stable daily identity.

Verification: 2,539 backend tests; frontend typecheck, lint, production build and
native adapter checks; seven mocked-browser workflows including mobile/desktop,
campus changes, saved-response recovery, January day links and student denial.
Isolated PostgreSQL tests cover scope, ACLs, month settings, stale writes,
concurrent capture, rollback after interrupted insertion and recovery once.
The signup permission hotfix is included before deploying this feature. Automated
and provider checks do not establish real-device staff push receipt or a completed
WhatsApp send.

Provider verification: the December catch-up created exactly two pending birthday
emails, both accepted by the normal mail router and reported delivered by Resend.
The existing owner receipt remained one accepted record. No celebrant message or
customer-wide test campaign was sent. The active manager records are Esther
Emmanuel and Inioluwa Oluwateru; recipient resolution uses their current role and
campus rather than a hardcoded name or email list.

## Read-on-open and birthday report names — 5 December 2026

The student notification page and inline staff bell acknowledge all in-app
notifications after a successful list read. Background badge polling does not
acknowledge them. Leaving before the list arrives does not acknowledge it. A
failed read or acknowledgement keeps unread state and offers Retry; there is no
routine Mark all button. Callback identity is stable and an older list response
cannot restore unread state after a successful acknowledgement. Destinations are
unchanged, and the existing authenticated, user-scoped read-all API is reused.

Future monthly birthday reports use profile full names instead of nicknames.
Existing report receipts and snapshots are left intact. The owner requested one
corrected December copy: it was sent through the counted, audited mail router and
Resend reports delivered. The live outreach list and day-before scan read current
profiles, so a late signup appears there without another monthly report.

Verification: isolated SQL tests cover full-name selection, retained historical
snapshots, duplicate monthly capture and late-join roster/reminder inclusion;
124 relevant backend tests pass. Browser checks cover student and staff opening,
read/write failures with retry, stable acknowledgement, deep links and closing a
staff panel before a delayed read resolves. Frontend typecheck, lint and the full
production build pass. Provider email delivery is confirmed; this is not a claim
of real-device notification dismissal or a completed staff WhatsApp send.
