# Ambassador and team reward structure review

Decision recorded on 2 December 2026: keep meal discounts and internal wallet credits as optional reward types. Honour existing issued discounts. No new payout amounts or automatic-wallet policy has been activated by this review.

## Current implementation

Ambassador monthly performance is 30 points for sign-ups, 40 for completed orders, and 30 for promotional consistency, proportional to configured targets. Default targets are 10 sign-ups, five orders and 100% consistency. Grades begin at 20/40/60/80 points: Starter, Active, Strong Impact and Exceptional; below Starter there is no standard package.

Standard monthly packages and video milestone rewards already have an automatic issue path after grading/verification. Manual recognition and exceptions still require an admin and reason. Cash team approval currently records expenditure and payment status; it does not credit a wallet. These are different workflows and should not be presented as equivalent.

Campus-specific active ambassador packages override global packages; otherwise the global package applies. A new campus can therefore inherit global programme rules. This does not enrol all students as ambassadors or create campus-specific settings automatically.

## Recommended simple structure

Use the existing 100-point grade for standard monthly rewards. Adding metrics is useful only when they represent a different verified outcome; do not reward raw shares, sign-ups and the same sale repeatedly across unrelated packages without an explicit budget.

Keep each reward component configurable and optional: HP, free sides, meal discount and wallet credit. A package should show one concise breakdown and its estimated cost before approval or automatic activation. A zero component should be absent from the issued grants.

Meal discounts suit a food-specific benefit with an expiry and redemption cap. Wallet credits suit a reusable naira balance, including delivery and other wallet-supported purchases, with the existing same-campus transfer rules. Internal wallet credit is a liability, not a new cash deposit. Issuance and transfers must not trigger paid-funding HP. Track the reward source and original grant so finance reports and cancellations remain reconcilable.

Keep automation for objective, verified and closed-period results; keep discretionary awards manual. Require a stable ambassador/month/component/source key, an atomic grant + balance + ledger + notification operation, and recovery that returns the existing receipt after interrupted requests. Changes to package configuration must not rewrite already issued rewards.

For team members, use their role-specific weekly targets and evidence, editable until the configured deadline. Daily logs should be enabled only where useful, such as status views. A shared review should show target, achieved, evidence, review state and next-week readiness; confidential compensation stays in the admin view.

## Implementation boundary

This review does not add a wallet category to the grant schema or activate new payouts. That extension must include atomic issuance, duplicate/concurrency tests, source-aware financial reporting, notifications, campus/role checks and the existing reward editor. It must not be implemented as an untracked manual wallet adjustment.

## 3 December implementation

The wallet grant, monthly package editor and source-aware ledger are implemented in the follow-up described in [ambassador-wallet-grants.md](engagement/ambassador-wallet-grants.md). The budget recommendation remains separate from activation; existing package amounts are preserved until the owner chooses a split.
