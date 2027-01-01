# Ambassador wallet credit — implementation and acceptance

Implemented on 3 December 2026 from main `c1b4cd1`. Meal discounts remain available. No historical prices, orders, balances or grants are rewritten.

## Perks and budgets

Wallet credit is an optional component of the existing monthly grade package, alongside HP, free sides and meal discount. The score remains 30/40/30; this work does not introduce extra scoring metrics. Campus-specific packages override global defaults. The editor shows inherited packages, supports campus overrides and protects against stale saves. All figures are stored in the database, editable in admin; no new environment variables are needed.

The schema migration adds wallet amounts with a **zero default**, preserving the operator's existing package amounts. The owner approved the following split, activated on 3 December 2026. Only future eligible packages use it; no issued grants or balances were changed:

| Grade | HP | Free sides | Meal discount | Wallet credit |
|---|---:|---:|---:|---:|
| Starter | 250 | 1 | ₦500 | ₦0 |
| Active | 500 | 2 | ₦1,000 | ₦0 |
| Strong Impact | 1,000 | 2 | ₦1,000 | ₦500 |
| Exceptional | 1,500 | 3 | ₦1,250 | ₦750 |

Combined meal/wallet face value stays at ₦500/₦1,000/₦1,500/₦2,000. Expected realized cost may increase: transferable, non-expiring wallet credit is a stronger liability than an unused meal voucher. HP and side quantities are unchanged. Do not call this split cost-neutral.

A monthly package already started under the old policy cannot acquire an extra wallet component on a regrade. Newly started packages use the configured values, and each component keeps its original grant receipt. Changing a rule does not rewrite an issued reward.

## Money flow

Manual grants use the existing ambassador reward endpoint with `reward_type: wallet_credit`. Only financial admins may issue them; actor, active ambassador and campus are checked again inside the atomic database function. The chosen amount must be positive, at most ₦1,000,000 and precise to a kobo. A wallet grant has one use and no expiry. It credits the existing wallet, including its ordinary spending and same-campus transfer capabilities; it creates no separate cash-out feature.

The grant, wallet transaction, source record, liability entry and notification intent commit together. Stable intent IDs and per-month/category/source duplicate guards prevent accidental repeat grants. Wallet credit is recorded with provider `internal` and reference type `ambassador_wallet_grant`; it never passes through paid-top-up reward processing and cannot mint top-up HP. Existing Paystack funding and commerce functions are preserved.

## Source accounting

Three backend-only tables hold reward origins, current holder positions and movements. Rewards are consumed first, FIFO, under the existing wallet locks. Internal transfers move the original reward source instead of issuing new credit. Refunds restore at most the reward-funded part of the original purchase; additional card/cash refunds stay ordinary wallet value.

The reward ledger records unspent value as commitment and redeemed value as actual expenditure. Refunds reverse that expenditure and restore the commitment. Transfers are not a redemption or new funding. A deferred invariant checks that attributed reward value cannot exceed the holder's wallet balance.

Admin Rewards & Performance and Wallet & Funding show issued credit, current circulation, net redemption and transfer volume. Wallet exports and existing daily/weekly operational emails include the new figures. Super-admin test grants are excluded from ecosystem reward metrics. Private source tables and financial reports are unavailable to anon/authenticated clients; the ambassador's own payload contains perks and their own wallet figures, never internal HP cost rates.

Wallet grants cannot be voided merely by changing their grant status: that would hide the record without recovering transferred/spent money. A separate recovery policy would be needed for that operation. Direct SQL balance edits, bulk deletion and historical-data reconstruction are outside this acceptance; use the normal financial APIs.

## Automated acceptance

- Full backend suite: **2,504 passed**, plus six additional recognition-boundary checks, with fake credentials and an external-network guard.
- Real isolated PostgreSQL: atomic grant/replay, fractional-kobo rejection, role/campus checks, actual same-campus transfer RPC/replay and foreign-recipient rejection, anonymous gift source preservation, food and event spending, partial/full refunds, cash-refund separation, monthly issuance/regrade behavior, package inheritance/stale-write checks, ledger reconciliation, private grants and super-admin exclusion.
- Concurrent PostgreSQL sessions: identical intents, distinct competing intents, 16 simultaneous spends, and a forced failure after crediting but before notification capture. Each recovery conserves the balance and returns one committed grant. Disposable databases are dropped after these tests.
- Eight browser cases: mobile/desktop package editor, lost-response retry, stale-edit protection, manual wallet grant without expiry, source-aware financial display, general user grants with lost-response retry, team settlement and recognition approval. Browser transport is mocked; it cannot issue production grants.
- Frontend type/lint, production build and native contract checks are recorded separately in the work logs. Source fingerprints refuse to overwrite concurrent edits to shared database functions.

Tests: `holy-grills-backend/tests/sql/ambassador_wallet_rewards_rollback.sql`, `holy-grills-backend/tests/run_wallet_reward_concurrency.py`, `holy-grills-backend/tests/test_ambassador_wallet_rewards.py`, and `holy-grills-frontend/scripts/test-wallet-rewards-browser.py`.

## Provider/device acceptance

No real customer credit, Paystack charge, campaign, email or device push was sent for this acceptance. SQL notification intent, deduplication and `/wallet` destination were verified locally; actual OneSignal receipt remains a provider/device check. An existing APK can spend the resulting normal wallet balance, but new bundled screens require a subsequent Android release. This work does not publish an APK.

## General grants, team settlement and recognition

- **Admin → Users → open a user → Grant wallet credit**: any active user in the financial admin’s campus; super admins can act across campuses. An amount, reason and durable request identity are required.
- **Admin → Rewards & Performance → Team rewards → Pay to wallet**: the proposal’s cash amount is prefilled and cannot be changed in the payout form. Proposed or approved-but-unpaid cash can be settled into the wallet. An already paid cash reward cannot be converted; a wallet-settled proposal cannot also be marked cash paid. Existing HP/side/meal rewards remain available.
- **Admin → Ambassador reviews → Recognition reward**: Best Creative and Outstanding Contribution can issue HP and wallet together, with atomic retry protection. Super admins can edit wallet defaults for future awards. Defaults initially remain zero; an adjusted individual award needs a reason. Previously issued awards cannot acquire extra wallet credit on replay. The existing one-winner-per-award/month rule is preserved.

General, team and recognition grants use the same private source ledger as monthly ambassador perks. Reports break current circulation down by source. Origin, liability, wallet transaction and durable balance-change notification are committed together. Source `internal` does not inflate paid funding or earn top-up HP. Concurrent same-intent grants, team approvals, recognition awards, interrupted writes, and a cash-versus-wallet settlement race passed in disposable PostgreSQL databases. No retained production fixtures or real grant test were used.

## Applied database and release checks

The ambassador schema, approved budget activation, general/team/recognition extension, and proposal-identity follow-up migrations are applied to Test Two. Read-only post-migration checks confirm all four new financial RPCs are SECURITY INVOKER, executable by service_role, and unavailable to anon/authenticated. No wallet balances moved during migration. Security advisor findings are unchanged from the pre-migration baseline; this is not a claim that unrelated legacy advisories are resolved.

A team wallet payout preserves the original cash proposal identity and attaches the wallet receipt. Re-preparing that member/month cannot recreate the claim. The queue displays the wallet receipt, hides cash handover actions, and cannot settle it again. Tests cover the real unique key/upsert pattern and the post-approval browser state.
