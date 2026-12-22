# Ambassador reports: six-day sharing and bounded reads

The standard share target is six per week, Monday–Saturday. The private global setting `ambassador_expected_weekly_shares` is now 6; explicit campus overrides remain authoritative. A month's target uses its actual non-Sunday dates (27 in December 2026), prorated upwards for other configured weekly targets. Existing grades and issued rewards are unchanged.

“1 shared of 5 assigned” measures confirmed sharing of the five assigned promotional posts. It does not mean one of five weeks, nor one of the weekly target. Assignment completion still uses assigned posts as its denominator; planned target progress is separate. Opening WhatsApp alone never confirms sharing.

Monthly WhatsApp report preparation now reads a single scoped RPC instead of traversing profile, activity, referral, milestone and grading settings separately. It never evaluates/claims milestones or grants a reward. The generated snapshot is a separate write and returns its ID so staff can save their sent confirmation. Ambassadors' separate WhatsApp contact override is honoured. Missing grades are not invented. Monthly roster reporting now includes the stored grade for the selected month. Grading settings on the review list use at most two reads instead of seven to fourteen.

Deployment migration: `20261207102258_ambassador_report_reads_and_six_day_targets.sql`. Service-role execution only, active staff and campus checks inside SQL. Local SQL tests run entirely inside BEGIN/ROLLBACK. No production test reports, rewards, orders or messages were created.

Verification: backend regression suite, focused report/read/permission tests, actual local Postgres target and assignment-denominator checks; production read timing is recorded separately from browser/device acceptance. Frontend production build, typecheck and lint passed. Real WhatsApp sending remains a staff action.
