# A–G: the functional work

The UI round moved `performance` out of Ambassador Programme. This round is the
part that screen was standing in front of: the behaviour behind it.

Everything below was run against a real PostgreSQL 16 through `pgserver`, with
the ambassador programme schema, the live grant RPC and all fourteen reward
engine parts applied in order. Numbers quoted are from those runs.

## The line the engine now draws

| Reward | Amount decided by | Issued by |
|---|---|---|
| The grade's package (HP, sides, meal) | `ambassador_level_packages` | **the rule**, once the month is graded |
| Video milestone | the step table | **the rule**, when the count is recorded |
| Best Creative / Outstanding Contribution | a named admin picks the award | granted when the decision is recorded |
| Adjustments, extra grants, appreciation | a named admin | the admin, with a reason |
| Team reward, including cash | KPIs, then a person approves | the approver |

The split is **fixed rule versus judgement**, not automatic versus safe. Anything
whose value comes from a table needs no name attached to it; anything a person
chose does, and still does.

## A — lifetime milestones are gone

Part 13 (`13_remove_lifetime_milestones.sql`).

- Deleted every `basis = 'lifetime'` milestone, its claims and its grants.
  On the fixture database that removed **5 definitions**.
- Dropped `ambassador_milestones.basis` outright rather than constraining it to
  `'monthly'` — a column that only ever holds one value is an invitation to put a
  second one in it.
- Restored `period_month NOT NULL` and the single claim uniqueness that the
  withdrawn part 12 had split.
- Dropped `hg_issue_lifetime_milestone`, `hg_evaluate_lifetime_milestones` and
  `hg_ambassador_customers`. The first takes **three** arguments, not the four an
  earlier draft assumed — the migration's own verification caught that, which is
  why it now drops by name *and* sweeps the remaining overloads.
- Narrowed `ambassador_grants.source` back to
  `manual · monthly_review · milestone · video_milestone · recognition`.
- Added a trigger plus a `metric` check so a `customers` milestone cannot be
  created tomorrow.
- Removed the call path from `ambassador_service.py` and `routes/ambassadors.py`,
  and deleted the dead `/staff/tiers` client calls from `liveApi.ts`.

**Verified on both shapes:** a fresh database (part 13 is a clean no-op on the
columns that never existed) and a database that had run the old part 12 and
created a milestone (`5 defs → 0 rows, 0 functions`).

## B — fixed-rule rewards issue themselves

Parts 12 (`12_automatic_issuance.sql`) plus the video and recognition paths.

`hg_issue_monthly_package(ambassador, month, actor)` grants the package for the
grade held **after** scoring, so a manual override is respected. `hg_apply_monthly_scores`
runs it across the month, reporting per-ambassador failures instead of stopping.

Idempotent three ways: the unique index on
`(ambassador, month, category, source)`, a deterministic idempotency key, and an
explicit existence check so the common case is a clean skip rather than a caught
violation.

Proven end to end on real rows (fixture: Ada scoring 100, Nkem scoring 0):

```
run 1 → issued 4: 1,500 HP · 3 free sides · ₦2,000 meal · 1,000 HP video
run 2 → issued 0: every component skipped as "already_issued"
Nkem  → issued 0: reason "level_none", and no grant rows at all
```

Recording a video count and awarding a recognition now issue on the **same call**
that records them, so a count cannot be saved and silently left unpaid.

## C — weekly and monthly, measured differently

`monthly_view()` and `GET /staff/monthly-view` read the month block the insights
RPC already returns. The month is **never** reconstructed by adding weeks: four
untouched weeks out of twelve is 33.3% for the month, not 100% of the weeks that
happened to have activity. The reporting screen now switches between the existing
weekly report (untouched and still verified) and this view.

## D — the monthly WhatsApp report

`monthly_report()` and `GET /staff/monthly-report/<id>?month=`, with
`POST /staff/monthly-report/sent` recording the share. `MonthlyReportModal` sits
inside Monthly Reviews and uses the existing `buildWhatsAppShareUrl`.

The rules it enforces:

- Only what was earned appears. Nothing is printed as `0 HP`.
- A month that earned nothing gets **no** reward block at all.
- The selected month only — no lifetime line, no running total.
- The generated text is stored even after an edit, so what the rules said and
  what the ambassador was told are both recoverable.

Rendered output for the fixture month:

```
Good morning ❤️‍🔥

*Your Contribution This Month — November*
• Sign-ups: 14
• Completed orders: 9
• Promotional shares: 11/12 (91.7%)
• Videos: 4

*Your Performance*
Score: 100/100
Level: Exceptional

*Your Rewards*
• 1,500 HP
• 3 free side credits
• ₦2,000 meal discount
• 4 videos created — 1,000 HP
• Best Creative — 1st

Credited automatically. Nothing to claim.

Thank you for carrying the Holy Grills flag on campus. Your consistency is the reason people trust us.
— Holy Grills
```

A 0-score month renders the contribution and performance lines, no reward block,
and the "fell below the line" paragraph instead.

## E — free-side ingredient cost, one value per side

The SQL was already in place. This round added the way in:

- `ingredient_cost` accepted on `POST`/`PATCH /free-sides/admin/items`, validated
  as a number in `0…1,000,000` or blank. Blank is stored as `NULL` and reported as
  a gap, never as `0`.
- A per-side editor on the Rewards screen. Saving writes the value onto the item,
  so every later redemption is priced from what was entered rather than from
  today's menu.

## F — the ledger shows four separate things

`AdminRewards` now shows **issued / redeemed / still owed / unpriced** as four
figures, with the arithmetic printed underneath so nobody has to trust a summary:

```
Issued         ₦10,801.25
− Still owed    ₦3,750.00
= Redeemed      ₦7,051.25
```

A provenance table lists each ledger row with its origin, basis, source table and
record id. Cash appears as its own category.

## G — team rewards, with cash

Part 14 adds `cash` to `hg_team_reward_proposals`, plus `cash_amount` and
`hg_approve_team_cash()`. Cash is deliberately **not** auto-paid: approval records
the decision and the amount, and payment stays a separate fact, because cash is
handed over by a person. It never converts into HP, meal discounts or side credits,
and the screen says so.

## Verified

| Check | Result |
|---|---|
| Backend suite | **2378 passed** |
| `tsc --noEmit` | clean |
| Preview render check | **175,526 chars, 0 missing, 45 assertions** |
| Screenshots | **6 images, 0 page errors** |
| Combined SQL, fresh DB, run twice | applies both times, **0 lifetime functions** |
| Combined SQL over an old part-12 DB | 5 definitions removed, 0 rows, 0 functions |
| Automatic issuance | 4 grants on run 1, **0 on run 2** |

## Not done in this round

The preview screens still render fixture data. Wiring them to the endpoints added
here is the next step, and was explicitly held back until A–G landed.
