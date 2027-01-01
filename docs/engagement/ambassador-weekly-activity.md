# Weekly ambassador activity

Community manager/admin → Promo Distribution now opens **Weekly activity**. The **Messages** tab keeps the existing graphic/caption, distribution and individual-post controls.

Pick a week, find an ambassador by full name, nickname or phone, choose Seen/Shared/Pending, click the relevant days and save once. A day applies to all actual posts assigned to that person on that day; it never creates an imaginary post for an empty cell. Existing per-post controls remain available in Messages if a day has multiple posts with different outcomes. Weeks use Lagos dates. Sunday is hidden unless that week has an existing Sunday assignment; future posts cannot be marked early.

Full names, nicknames, phone numbers and a direct WhatsApp link help match contacts whose WhatsApp names differ. Direct links use the existing separate ambassador WhatsApp override where set. Site/profile names are not overwritten. The app cannot read WhatsApp statuses, contacts or delivery receipts.

**Seen = received/acknowledged. Shared = a manually verified post and counts toward sharing progress.** Selecting Seen does not downgrade an already Shared post. Pending is available for deliberate corrections. Planned targets remain six shares per week, Monday–Saturday; this grid updates the same assignments used by existing monthly/weekly reports and scores, not a second tracking system.

One scoped database RPC serves the week. Opening the grid does not fetch every message, recalculate rewards or issue notifications. A save locks and validates every entry before changing any, using the prior status and timestamp. Stale edits reject the entire batch. Request IDs have durable private receipts so a lost response can be retried without duplicate writes or audits. Errors retain the draft; Reload explicitly discards it and fetches current records. Staff campus scope is enforced again inside SQL. Super admins may use their existing campus selector.

Migration: `20261207233823_ambassador_weekly_activity_grid.sql`. No existing activity, roles, balances, grades or orders are changed by the migration. No new background jobs or customer campaigns.

Verification: real role/campus middleware tests; local PostgreSQL rollback tests; two competing managers; forced connection interruption and same-request recovery in a disposable local clone; mobile/desktop browser flows, lost-response retry, conflict/reload and preservation of already Shared posts over mocked transport. Production role-bound read timing is separate from actual phone/WhatsApp acceptance. No production test edits, sends or retained fixtures.

A final live-schema check found that `hg_ambassador_mail_data` still joined student HP tiers, despite the corrected function already existing in the repository. `20261207234342_align_ambassador_mail_monthly_grade.sql` deploys that existing definition so future scheduled reports use the selected month's ambassador grade. A missing grade stays missing, rather than inheriting a student tier. Local rollback tests prove both cases. No email was queued or sent by this migration.
