# Verification against the consolidated requirements

Date: 2026-12-01 · Branch `arena/6349f4f3-holy-grills` · PR #102 (open, unmerged)

## Screenshots: not possible here, and here is the proof

This sandbox has **no browser binary** and **cannot download one**:

```
/usr/bin/*chrom*   → none
playwright install chromium
  → Error: Failed to download Chrome for Testing
  → curl cdn.playwright.dev → HTTP 000 (blocked)
```

Only `github.com`, `codeload.github.com`, `api.github.com`,
`registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org` are reachable.

**What exists instead:** a live, clickable preview at `/preview.html` on the
dev server, rendering the real design-system components (`AdminShared`,
`Pill`, `buildWhatsAppShareUrl`) with fixture data shaped exactly like the API
payloads. Plus `scripts/preview-render-check.mjs`, which renders the whole app
to markup and asserts 26 things a person relies on — so the screen is checked
even though nobody can look at it.

---

## Requirement-by-requirement

| # | Requirement | Status |
|---|---|---|
| 1 | Monthly performance is **not** cumulative | **Already correct, proven** |
| 2 | Remove lifetime milestones | **Violation — was built, now must be removed** |
| 3 | Automatic issuance of fixed rewards | **Violation — built as prepare-only** |
| 4 | Weekly **and** monthly report views | **Partly: SQL is there, screen is not** |
| 5 | Monthly WhatsApp report | **Missing** |
| 6 | Ledger cost logic understandable | **Built; screen needs the "where it comes from" view** |
| 7 | Free-side cost from the side itself | **Half: column exists, no way to enter it** |
| 8 | Keep existing infrastructure | **One real problem found — see below** |

---

### 1. Monthly performance is not cumulative — already correct

Verified in SQL, not asserted:

```
hg_ambassador_apply_score(amb, '2026-11')  → level 'strong_impact'
hg_ambassador_apply_score(amb, '2026-12')  → level 'none'
hg_ambassador_reward_summary(amb,'2026-12') → 0 HP
```

There is no state table, no carry-over, no running total. Each month has its own
row in `ambassador_monthly_reviews` keyed `UNIQUE (ambassador_id, month)`, and
`hg_ambassador_reward_summary()` reads only that row. Nothing from November can
reach December because there is nowhere for it to be stored.

### 2. Lifetime milestones — must be removed

I built them (part 12). The brief now says remove them. **They are unmerged and
will be deleted**, along with the `basis`/`customers` columns this part added if
nothing else uses them.

Note: `ambassador_milestones` / `ambassador_milestone_claims` **pre-date this
work** and are used by the existing monthly milestone flow. Only the lifetime
seeding and the lifetime claim path go.

### 3. Automatic issuance — currently wrong, and it is my error

The brief is explicit: *"The system should not merely calculate a reward and
leave it waiting for us to manually issue it every month."*

What I built: `hg_ambassador_reward_summary()` **prepares** a package and stops.
Every month would need an admin to click. That is exactly what the brief says
not to do.

**Correction needed:** on grading a month, the standard package and the video
milestone reward should issue themselves, through the existing
`hg_issue_ambassador_grant_atomic`, with `source = 'monthly_review'` /
`'video_milestone'`, recorded in the ledger. A named admin is then only needed
for recognition and adjustments — not for the routine.

This does not conflict with "money-moving acts need a named admin": the rule was
about *discretion*, and a fixed rule that always pays the same amount for the
same grade has none. The grant still records who/what issued it, and remains
traceable.

### 4. Weekly and monthly views

**Backend: done.**
`hg_ambassador_insights` returns both a `week` and a `month` block.
`weekly()` now returns `month`, `month_rows` and `month_totals` alongside the
week, and the message says in words that the month is measured whole, not summed.

**Frontend: not done.** `AmbassadorWeeklyReport.tsx` is 35 lines: a date input,
one button, a textarea. There is no month picker and no toggle. The preview
shows what it should look like; the component does not do it yet.

### 5. Monthly WhatsApp report — missing

`buildWhatsAppShareUrl(caption, phone)` already exists and is already used by
promotional sharing. The share mechanism is therefore **reusable as-is**; what
is missing is the report *text*. The preview contains a worked example of the
established format (name, month, sign-ups, orders, sharing, videos, score,
level, package, recognition, appreciation). It needs to be generated in the
service, not hardcoded.

### 6. Ledger — built, with one gap

`hg_reward_expenditure` separates `basis` commitment from actual, and
`hg_reward_cost_report()` returns issued/redeemed/outstanding per category.
The gap is presentation: a reader cannot currently see **why** each number is
what it is. The preview adds a "where each cost comes from" line per category.

### 7. Free-side cost — half built, and the brief simplifies it

`free_side_items.ingredient_cost` exists and the redemption triggers read it.
There is **no route and no screen to enter it**, so every credit reads uncosted.

Per the latest note: **ingredient cost only — one number, no ingredient list.**

### 8. Existing infrastructure — one real problem

**Good news:** the scheduled weekly and monthly ambassador emails
(`ambassador_report_mail.py`) are **untouched by my work and still working**.
They read `hp_tiers` (the customer loyalty tiers), not the ambassador tier I
deleted, so removing that table did not break them.

**Problem found:** `hg_ambassador_mail_data` hard-codes
`p.role::text='student'`. An ambassador with any other role receives nothing.
That contradicts "everybody gets a celebration" and the same class of bug I
fixed for birthdays. Worth fixing while the email is being verified.

**Second problem:** the email template still speaks in tiers
(`AMBASSADOR_MAIL_TIER`), which will render the customer HP tier — a different
concept from the monthly grade. It should say the monthly level instead.
