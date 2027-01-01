# Customer welcome and paid-order WhatsApp hand-off — 7 December 2026

The existing community-manager/admin workspace now includes **Customer welcome**.
It lists current active student accounts in the selected campus; ambassadors who
are students remain included. Existing accounts start pending, with no signup
trigger or backfill. New accounts enter the queue automatically. The live read
at implementation found 173 pending accounts and zero shared receipts, paged at
50 accounts per request. Counts are live, not a hardcoded subscriber target.

The supplied welcome text lives in messages.py and is the default in every
campus. Staff can edit their campus's template with `{{first_name}}`, `{{name}}`
and `{{nickname}}`, preview a personalised message, search names/phones and open
the recipient's WhatsApp DM. A committed hand-off removes the contact from the
pending list. Shared history offers Open WhatsApp and Restore to welcome list.
It records a hand-off, not proof of sending, contact saving or WhatsApp consent;
no email/push/marketing preferences or subscription flags are changed.

The backend validates the actor and campus, snapshots the message/contact and
uses a durable request identity. Competing managers cannot claim the same pending
contact. Retrying a lost response returns the original snapshot; stale restoration
cannot undo a later hand-off. Template saves have compare-and-set protection.
Private receipts and action history have no browser grants. Account deletion
removes private customer snapshots, while deleting staff does not block account
deletion. No generic user-management or financial permission is added to managers.

Paid-order confirmation and tracking pages now offer **Confirm on WhatsApp** for
members and guests. The optional link uses the order's campus's existing public
support number, even if a different campus is selected now. The concise message
contains the public order reference, saved meal/variation/add-on names and
quantities. It excludes prices, addresses and private guest/tracking tokens.
Unpaid/cancelled/refunded orders do not offer it; contact read failures have Retry.
The current FUTA public support number is usable numeric JSON, already supported
by the existing contact helper; no replacement number or configuration was needed.

## Verification

- 2,571 backend tests passed, including 26 new actual-middleware/service cases.
- Isolated PostgreSQL tests verify scope/roles, paging, stable snapshots, request
  replay, missing phones, stale saves/restores, account moves/deactivation and
  account-deletion compatibility. A disposable concurrent database verifies one
  winning staff claim and rollback/recovery after an interrupted history insert.
- The existing Auth-role deferred-constraint signup regression passes with this
  migration. No profile/Auth/order triggers or existing prices/balances change.
- Frontend typecheck, lint and full production build pass. Eight mocked browser
  welcome workflows cover mobile/desktop, scope, student denial, response loss,
  conflicting staff, pagination and stale template recovery. Nine customer-route
  cases cover member/guest confirmation/tracking, unpaid/cancelled suppression,
  missing contact, failed contact retry and numeric production contact values.
- A read-only live check confirms both current managers can read the same scoped
  pending queue and that the public FUTA contact endpoint returns a usable number.
  No real customer was marked shared or messaged for testing. Actual WhatsApp and
  native-device hand-off receipt remain separate device acceptance.
