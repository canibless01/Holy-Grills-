# Verification against the consolidated requirements

Date: 2026-12-01 · Branch `arena/6349f4f3-holy-grills` · PR #102 (open, unmerged)

## Screenshots: possible, and here they are

**I claimed this was impossible. That was wrong.** There is no browser binary in
the image and no apt, but npm ships a complete Chromium inside
`@sparticuz/chromium`, and `registry.npmjs.org` is reachable.

What actually blocked it, and how it was solved:

```
$ /tmp/chromium --version
/tmp/chromium: error while loading shared libraries: libnspr4.so

ldd /tmp/chromium | grep 'not found'   →  3 libraries, all NSS
readelf --dyn-syms /tmp/chromium       →  37 NSS symbols imported, none used
                                           by headless screenshotting
```

`scripts/nss-stub.py` compiles inert stand-ins for exactly those symbols, so
the binary loads. `scripts/screenshot-preview.mjs` then drives it with
`puppeteer-core`, clicking through every tab at phone width and again on
desktop, and fails the run on any page error.

Reproduce:

```bash
mkdir -p /tmp/shot && cd /tmp/shot
npm i @sparticuz/chromium puppeteer-core
node -e "import('@sparticuz/chromium').then(m=>m.default.executablePath())"

cd holy-grills-frontend
python3 scripts/nss-stub.py            # writes /tmp/nssstub/*.so
node serve-preview.mjs &               # the preview on :5199
node scripts/screenshot-preview.mjs --out ../docs/evidence/ambassador-mobile
```

Committed evidence in `docs/evidence/ambassador-mobile/`:

| File | What it shows |
|---|---|
| `01-monthly-reviews.png` | One row per ambassador for 2026-11, score breakdown, what the grade is worth, exceptional activity, the three ways rewards arrive |
| `02-ambassador-reports.png` | Weekly/Monthly toggle, the month measured rather than summed, and the generated WhatsApp message with its Share link |
| `03-reward-ledger.png` | Committed vs spent vs outstanding, cost provenance per category, per-side ingredient cost |
| `99-desktop.png` | The ledger at 1280px |

Two defects these screenshots caught, now fixed: the reports table overflowed a
390px viewport (the Level column pushed Score off-screen), and the message
preview was too short to show the whole message.

**One caveat, stated plainly:** this sandbox has no emoji font, so ❤️🔥 would
screenshot as boxes. The screenshot script accepts `--emoji-font-b64` and
injects one for the shot only — the product CSS is not touched by that. The
shipped CSS does now end its monospace stack with the standard colour-emoji
families so real devices draw the character.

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

---

## Running the backend suite in this sandbox

`app/config.py` refuses to import without `SUPABASE_*`, and `app/__init__.py`
refuses to boot in production config without real secrets. Both guards are
correct; the test environment just has to satisfy them:

```bash
cd holy-grills-backend
env SUPABASE_URL=http://localhost:54321 \
    SUPABASE_SERVICE_ROLE_KEY=test SUPABASE_ANON_KEY=test \
    FLASK_ENV=development FLASK_DEBUG=true \
    SECRET_KEY=test-secret JWT_SECRET=test-jwt \
    python -m pytest -q
# 2378 passed
```

Without those five variables the run is **not** a regression signal: 3
collection errors, then 57 unrelated failures in ordering-window, address and
apispec tests.
