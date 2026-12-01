# Ambassador Performance, Rewards & Expenditure — Audit Against the Specification

Date: 2026-12-01
Branch: `arena/6349f4f3-holy-grills` (PR #102, unmerged)
Scope: implementation status of every numbered section of the brief.

> **STATUS: steps 0-7 have been implemented and verified.** See
> "What was built" at the end of this document. Sections 1-5 below are the
> audit as written before the build, kept because the reasoning still applies.

**Verdict in one line:** the *data capture* and *issuance* machinery already
exists and is strong. What is missing is the **rule layer** (levels, packages,
video/creative tables, lifetime basis) — and my own branch contains three things
that must be **deleted** before anything else is built.

---

## 0. What must be deleted from my branch first

| Object | Why it violates the brief |
|---|---|
| `public.ambassador_tier_state` | A persistent "current rank" with `since`, `streak`, `manual_tier`. §1 says the grade belongs to that month only. |
| `public.ambassador_tier_history` | Append-only rank-movement log — architecture for a permanent ladder. |
| `hg_evaluate_ambassador_tier` + `hg_evaluate_all_ambassador_tiers` | Implements the **two-consecutive-months anti-flap rule**. Directly contradicts *"an ambassador can be Exceptional one month and Starter the next."* |
| `hg_set_ambassador_tier` / `hg_release_ambassador_tier` | The Hold/Release controls — a permanent-rank override that has no meaning for a monthly grade. |
| Celery task `ambassador-tier-evaluation` (06:00) | Moves a permanent tier. Nothing to move once the grade is per-month. |
| `AdminRewards.tsx` "ladder" tab | Renders the above. |

**Nothing in that list is on `main`.** It exists only on this branch, is not
deployed, and can be removed at zero cost.

Measured drift: I invented `needs_support / growing_impact / solid_impact /
strong_impact`. None of those strings appears anywhere in the repository before
my branch.

---

## 1. Already exists — extend, do not rebuild

### 1.1 Monthly figures are already retrieved automatically

`hg_ambassador_insights(p_actor, p_scope, p_month, p_week, p_only)`
(`migrations/20261125091139_ambassador_verified_reports.sql`)

Returns, per ambassador, a `month` block containing exactly what the score needs:

```
month.signups, month.orders, month.assigned_count, month.seen_count,
month.shared_count, month.completion_rate, month.monthly_share_target
```

Source of truth for each: `ambassador_link_clicks` → first-signup attribution for
signups; `ambassador_order_attributions` joined to delivered+paid orders net of
refunds for orders; `ambassador_promo_assignments` for campaign participation.

**This satisfies §1 "should automatically retrieve the monthly figures from
existing tracking infrastructure" — one database call, nothing to build.**
The weekly report already calls it and then discards the `month` block.

### 1.2 The per-month row already exists

`public.ambassador_monthly_reviews` (`20261028084136_ambassador_programme_schema.sql:242`)

```
ambassador_id, month, assigned_count, seen_count, shared_count,
completion_rate, signups_count, orders_count,
recommendation (none|recommend|do_not_recommend), recommendation_note,
decision (pending|approved|rejected), decided_by, decided_at, decision_note
UNIQUE (ambassador_id, month)
```

**This is the correct and only home for a monthly grade.** One row per ambassador
per month already exists; the grade is a column on it, not a new table.

My branch already adds `score`, `score_tier`, `score_detail` here (§1) — those
stay, with one correction below.

### 1.3 Campaign participation is already tracked — do not add a sharing tracker

`ambassador_promo_assignments` records `assigned → seen → shared`, and
`completion_rate = shared / assigned` is already computed in the insights query.
§3 explicitly says this must remain the primary tracking and no second tracker be
created. **No work needed.**

### 1.4 Grant issuance already exists and is well built

`public.ambassador_grants`

```
reward_category (hp|free_side|meal_discount), amount, uses_count,
validity_days, expires_at, reason NOT NULL,
source (manual|monthly_review|milestone),
milestone_claim_id, status (issued|voided), duplicate_override,
idempotency_key UNIQUE, issued_by NOT NULL, issued_at
```

Plus `hg_ambassador_issue_grant` and the idempotency/notice RPCs. This is the
single issuance path; new reward types must go through it, not around it.

### 1.5 Milestone machinery already exists

`ambassador_milestones` (metric, threshold, reward_type, reward_amount,
reward_uses, validity_days, auto_issue, is_active, campus_id null = all)
`ambassador_milestone_claims` (status: reached → pending_approval → approved →
rejected → issued, with `grant_id` linking the grant)

### 1.6 Ledger already exists (my part 5)

`hg_reward_expenditure` — `category (hp|free_side|meal_discount)`,
`recipient_kind (customer|ambassador|team_member|other)`,
`basis (commitment|actual)`, `origin (automatic|manual|seed)`.
`hg_hp_naira_rate()` = ₦0.185 as a *setting*, not a literal.
`free_side_items.ingredient_cost` (NULL = reported as a gap, never as zero).

### 1.7 Free-side redemption already records which side

`free_side_credits` → `cart_free_side_selections` → `free_side_items`, so
"side redeemed" and "actual side selected" are already recorded. My part 5 adds
`source_kind` and `unit_cost` to `free_side_credits`.

### 1.8 Team KPI proposals already exist (my part 7)

`hg_team_reward_proposals` — prepare → approve → issue, with the transition
guard inside the UPDATE so a reward cannot be issued twice.

### 1.9 Ambassador's own view already exists

`AmbassadorProgrammeCard.tsx` + `GET /ambassadors/me`: tracking link, lifetime
signups/orders, referral HP, meal vouchers, month counters. **No new panel.**

---

## 2. Needs modification

### 2.1 BLOCKER — the level bands are wrong

Spec §1 versus what is currently encoded:

| Spec | Band | Current setting key | Current threshold |
|---|---|---|---|
| No standard reward | 0–19 | *does not exist* | — |
| Starter | 20–39 | *does not exist* | — |
| Active | 40–59 | `ambassador_tier_growing_impact` | 40 |
| Strong Impact | 60–79 | `ambassador_tier_solid_impact` | 60 |
| Exceptional | 80–100 | `ambassador_tier_strong_impact` | 80 |

Two defects: **a whole 20-point band is missing at the bottom**, and the four
levels are named wrongly. Fix: rename the setting keys to
`ambassador_level_starter|active|strong_impact|exceptional` with values
**20 / 40 / 60 / 80**, and migrate any existing rows.

### 2.2 The grade must live on the month, not in state

Add to `ambassador_monthly_reviews`:

```
level         text   CHECK IN ('none','starter','active','strong_impact','exceptional')
level_source  text   CHECK IN ('automatic','manual')  -- who decided
level_by      uuid REFERENCES profiles(id)
level_note    text
```

`score_tier` (already added by me) becomes redundant — either drop it or keep as
a mirror. Recommend **dropping it** and using `level` alone.

### 2.3 Grants cannot stack as they are — real constraint

```
CREATE UNIQUE INDEX uq_amb_grant_month_category
  ON ambassador_grants (ambassador_id, month, reward_category)
  WHERE duplicate_override = false;
```

§5 requires an ambassador to receive **performance + video + recognition** HP in
the same month. All three are `reward_category = 'hp'`, so the second and third
are rejected unless `duplicate_override = true` — which would then read in the
ledger as an anomaly rather than normal.

Fix: extend `source` to
`('manual','monthly_review','milestone','video_milestone','recognition')`
and widen the unique index to
`(ambassador_id, month, reward_category, source)`.
This is a change to a live table's constraint; it preserves every existing row
because each current row already has a distinct `source`.

### 2.4 Team rewards have no cash

`hg_team_reward_proposals` carries `hp_amount`, `free_side_credits`,
`meal_value` — **no cash**. §9 requires "cash compensation should remain distinct
from benefits". Add `cash_amount numeric(12,2)` and a ledger category `cash`.

Note: `hg_reward_expenditure.category` currently allows only
`hp|free_side|meal_discount` and must gain `cash`.

### 2.5 Weekly report discards the month block

`app/services/ambassador_reports.py::weekly` reads only `item['week']`.

### 2.6 Free-side ingredient cost has no way to be entered

`free_side_items` has only `id, name, image_url, is_active, campus_id`. My part 5
adds `ingredient_cost` but there is **no route and no screen** to populate it, so
the cost report permanently reads "uncosted". This was correctly identified as
only half-built.

### 2.7 My admin screen duplicates instead of consolidating

`AdminRewards.tsx` currently mixes an ambassador ladder (being deleted), team
rewards (belongs with the team workspace), and the cost report. Per §10 it should
become: **performance review + reward calculation + exceptional activities +
approvals + expenditure, attached to Monthly Reviews** — one place, extending the
existing review flow.

---

## 3. Genuinely missing

### 3.1 Level → reward package (§2) — nothing exists

| Level | HP | Free Sides | Meal Discount |
|---|---|---|---|
| Starter | 250 | 1 | ₦500 |
| Active | 500 | 2 | ₦1,000 |
| Strong Impact | 1,000 | 2 | ₦1,500 |
| Exceptional | 1,500 | 3 | ₦2,000 |
| 0–19 | — | — | — |

Needs: `ambassador_level_packages` (level, hp, free_sides, meal_discount,
campus_id NULL = all, is_active) seeded with the above, admin-editable, and a
populate step that writes the three amounts onto the monthly review row at score
time. Nothing of this exists today.

### 3.2 Video milestone rewards (§4A) — nothing exists

`ambassador_video_milestones` (videos 1/2/3/4 → HP 250/500/750/1,000, configurable)
`ambassador_video_activity` (ambassador_id, month, videos_verified, verified_by)

Monthly, never accumulating. Admin enters the count; the reward is looked up.
No portal, no submission, no approval chain.

### 3.3 Best Creative / Outstanding Contribution (§4B) — nothing exists

`ambassador_recognitions` (code, label, default_hp):
`best_creative_1` 2,000 · `best_creative_2` 1,000 · `best_creative_3` 500 ·
`outstanding_contribution` 500

`ambassador_recognition_awards` (recognition_id, ambassador_id, month,
hp_awarded, default_hp, adjustment_note, awarded_by) — the adjustment is recorded
against the admin, as §4B requires.

One ambassador per recognition per month; enforced by a unique index.

### 3.4 Cumulative customer acquisition milestones (§6) — cannot be expressed today

Required: 3 customers → 500 HP · 5 → 1 credit · 10 → ₦1,000 · 15 → 2 credits +
₦1,500, **lifetime, once each**.

Three blockers in the existing schema:

1. `ambassador_milestones.metric` allows only `('orders','signups','shares')`.
   "Completed *first-order* customers" is neither a signup nor an order count —
   need a `customers` metric computed from delivered first orders.
2. `ambassador_milestone_claims` is `UNIQUE (milestone_id, ambassador_id,
   period_month)` — one claim per month, which is correct for monthly metrics and
   **wrong for lifetime ones**. Lifetime claims must be keyed by
   `(milestone_id, ambassador_id)` with no month.
3. `ambassador_milestones` has a single `reward_type`/`reward_amount`, but the
   15-customer tier grants **two** rewards. Workaround without schema change: two
   rows at threshold 15, one `free_side` and one `meal_discount` — allowed, since
   there is no unique constraint on threshold. This works and avoids a redesign.

Fix is therefore: add `basis ('monthly'|'lifetime')` and `customers` to the
metric vocabulary, and make `period_month` nullable for lifetime claims with the
unique index split accordingly.

### 3.5 Automatic reward summary + cost per ambassador-month (§7) — nothing exists

One function that, given (ambassador, month), returns score, level, package,
video reward, recognition rewards, milestone rewards, cost of each at ₦0.185/HP
and ingredient cost per side, and the total commitment. This is what the admin
screen and the weekly report both read.

---

## 4. Proposed build order

| # | Work | Type | Risk |
|---|---|---|---|
| 0 | Delete tier state/history, evaluator, hold/release, celery task, ladder tab | removal | none (unmerged) |
| 1 | Level vocabulary + bands + `level` columns on monthly review | modify | low |
| 2 | `ambassador_level_packages` + seed + auto-populate | new | low |
| 3 | Widen `ambassador_grants.source` + unique index | modify | medium — live constraint |
| 4 | Video milestones + activity | new | low |
| 5 | Recognitions + awards with adjustment note | new | low |
| 6 | Lifetime acquisition milestones (`basis`, `customers`, nullable month) | modify | medium — claim uniqueness |
| 7 | Reward summary + cost function | new | low |
| 8 | Free-side ingredient cost route + editor | new | low |
| 9 | Monthly report: month block in the weekly message | modify | low |
| 10 | Admin screen rebuilt as an extension of Monthly Reviews | modify | medium |
| 11 | Team rewards: `cash_amount` + `cash` ledger category | modify | low |

Items 1–7 are SQL and belong in the single combined file.

---

## 5. Open questions before building

1. **Renaming setting keys.** Existing keys are
   `ambassador_tier_growing_impact|solid_impact|strong_impact`. Rename in place
   (a `UPDATE system_settings SET key = ...` migration) or leave the old keys and
   add new ones? Renaming keeps one source of truth; it also touches live config.
2. **`score_tier`.** Drop it in favour of `level`, or keep both?
3. **Widening the grant unique index (§2.3).** Confirm the source column is
   authoritative for "why this reward exists" before I change a live constraint.
4. **0–19 band.** §1 says "No standard reward". Confirm that means: level rows
   still recorded, package empty, admin may still add a manual grant.
5. **Where the consolidated admin screen lives.** Extending the existing Monthly
   Reviews screen is the safe reading of §10; a peer page is the literal reading.


---

# What was built — steps 0 to 7

All five decisions taken as given: settings renamed in place, `score_tier`
removed, `source` as the grant discriminator, 0-19 records a grade with no
package, and the admin surface extends Monthly Reviews rather than adding a page.

| Part | File | What it does |
|---|---|---|
| 8 | `08_monthly_levels.sql` | Starter/Active/Strong Impact/Exceptional at **20/40/60/80**. Renames `ambassador_tier_*` → `ambassador_level_*` in place, adds `level`/`level_source`/`level_by`/`level_note`, drops `score_tier`, **deletes `ambassador_tier_state`, `ambassador_tier_history`, the anti-flap evaluator and Hold/Release.** |
| 9 | `09_level_packages.sql` | `ambassador_level_packages` seeded 0/250/500/1,000/1,500 HP + sides + meal value, campus-overridable, admin-editable. `hg_ambassador_reward_summary()` returns grade, package, every cost and the note that explains an empty package. |
| 10 | `10_grant_stacking.sql` | Unique key is now `(ambassador, month, category, source)`. The live issuance function is **patched in place**, not rewritten from a repository copy that is already out of date. |
| 11 | `11_exceptional_activities.sql` | `ambassador_video_milestones` (1→250 … 4→1,000), `ambassador_video_activity`, `ambassador_recognition_types` (2,000/1,000/500/500), `ambassador_recognition_awards` with a **reason required to change a default**. |
| 12 | `12_lifetime_milestones.sql` | `basis` (monthly/lifetime) and a `customers` metric on the existing milestone table; claims keyed per month for monthly and once-ever for lifetime; issues through the existing grant path. |
| + | `..._part13b_weekly_month_block.sql` | Adds score and grade to the `month` block the weekly report already received and discarded. |

## Verification

- The 12-part combined file runs **three times** clean on PostgreSQL 16.
- Both behavioural suites pass: 21 checks on grading/stacking/packages,
  21 on video/recognition/lifetime.
- **2,378 Python tests pass.**
- Proven specifically: four HP rewards in one month from four reasons, with
  **zero** duplicate overrides and 4,750 HP actually in the wallet; the same
  reason twice still refused; an overridden grade survives an automatic re-run;
  a Strong Impact November is followed by a fresh grade in December with no
  carry-over; a lifetime claim cannot pay twice.

## Still not built, and not claimed to be

1. **The Monthly Reviews screen itself** — the SQL and routes are in place
   (`/staff/rewards/<id>`, `/videos`, `/recognition`, `/levels`), but the React
   screen has not been extended yet. This was step 10 and is the next piece.
2. **Free-side ingredient cost entry** — the column, the cost basis and the gap
   reporting exist; an editor to fill the costs in does not (step 8).
3. **Team `cash_amount`** (step 11) — unchanged, still no cash column.
4. **The November roster** — still a placeholder CSV; the real ids are the
   operator's.
