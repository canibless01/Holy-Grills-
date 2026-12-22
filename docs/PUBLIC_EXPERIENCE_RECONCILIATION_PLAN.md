# Public Experience & Brand Reconciliation — Implementation Plan

Status: **in progress** · Branch: `arena/c8fa6e44-holy-grills`
Source brief: Holy Grills Master Website, Brand & Digital Presence Reconciliation Brief
Scope rule: incremental improvement of the existing production application. No redesign, no
second application, no hardcoded catalogue, no invented facts.

---

## 1. What exists today (inspection findings, Phase 1)

### Applications in the repository

| Path | What it is | Role in this work |
| --- | --- | --- |
| `holy-grills-frontend/` | Vite + React + TypeScript SPA, deployed to Vercel, with a **build-time SSR + pre-render pipeline** (`src/entry-server.tsx`, `scripts/prerender.mjs`), route-family guard (`scripts/sync-routes.mjs` → `vercel.json`), sitemap generator (`publicSitemap()`), 30+ build-gating test scripts | **The platform we improve.** One codebase, one deployment. |
| `holy-grills-backend/` | Flask API (menu, orders, payments, HP, events, marketplace, CMS/storefront, admin) | **Untouched.** Remains authoritative for all dynamic content. |
| `holy-grills-next/` | Isolated Next.js public-page pilot (`/` and `/menu` only, every route `noindex`, robots disallow) | **Not extended, not promoted.** The pilot explicitly is not the replacement frontend. |

Decision: all work lands in `holy-grills-frontend`, which already owns routing, authentication,
guest ordering, the design system and the crawler pipeline. Extending the Vite pre-render keeps
**one** deployment root; extending the Next pilot would create the "two websites" the brief forbids
and would force a production cutover that has never been approved.

### Authentication, navigation and guest state

- `src/lib/HolyGrillContext.tsx` exposes `user`, `isAuthenticated` (initialised from stored JWT,
  and `false` during the build-time pre-render), `cartCount`, `hpBalance`.
- `src/components/Layout.tsx` currently renders **`TopNav` + `BottomNav` + `Footer` for everyone**.
  So a logged-out visitor today sees the customer bottom bar (Home, Menu, Dashboard, Orders,
  Rewards) — Dashboard/Orders/Rewards bounce them to `/login`. That is the defect the brief calls out.
- `RequireAuth` gates `/dashboard`, `/rewards`, `/wallet`, `/profile`, `/orders`… behind a JWT and
  redirects to `/login` with a return path. Keep exactly as is.
- `CampusScope` + `CampusGate` implement **Domain 0**: campus-scoped routes (`/menu`, `/cart`,
  `/checkout`, `/events`, `/marketplace`, `/leaderboard`) cannot render meaningful data without a
  campus, so a guest chooses one from a blocking modal and the page shows a compact, indexable
  heading placeholder until then. Signed-in users are scoped server-side by their own `campus_id`.
  **This is the "campus request" mechanism the brief insists must not break.** Public pages must
  therefore never assume a campus, and every route into `/menu` keeps the gate.

### Guest ordering (verified in code, not assumed)

- Order creation (`POST /api/orders`) explicitly supports guests: `guest_name`, `guest_phone`,
  `guest_email`, `is_guest = user_id is None`.
- Guest cart lives in `localStorage` (`hg_guest_cart`); receipts + claim tokens live in
  `sessionStorage` (`hg_guest_order_receipts`, `src/lib/guestOrders.ts`).
- Guest tracking: `GET /api/orders/track?order_number=…&claim_token=…` with a UUID claim token
  (constant-time compare server-side). Entry point `/track-orders`.
- Account association **does exist**: `POST /api/orders/<id>/claim` (`claim_guest_order` RPC,
  student role only, campus-match and payment-status checks). The frontend binding is
  `liveApi.orders.claim(id, { claim_token })`.
- Conclusion: guest checkout stays exactly as it is; the post-order account invitation can safely
  point at that existing claim path. Nothing new is invented.

### Backend-managed content (authoritative, never replaced)

`GET /api/campuses`, `/api/menu/items` + `/menu/categories` (campus-scoped via `campus_id`/`X-Campus-ID`),
`/api/storefront/banners` + `/storefront/sections` (hero, promos, reviews/testimonials, how-it's-made),
`/api/events`, `/api/marketplace`, `/api/messages`, `/api/storefront/newsletter`. The new public
pages read these through the existing `liveApi` / `useStorefrontContent` hooks; nothing is copied
into source.

### SEO today

- `src/seo/routeMeta.ts` is the single source of head data: `ROUTE_META`, `PRERENDER_ROUTES`,
  `publicSitemap()`. `scripts/prerender.mjs` writes `dist/<route>/index.html` with route-specific
  title/description/canonical/OG, and `useSEO` reproduces the same head at runtime.
- Build gates that must keep passing: `routes:check`, `messages:check`, `test:canonical-origin`,
  `test:storefront-ssr`, `test:brand-publication` (one business JSON-LD block per page, sitemap must
  equal `publicSitemap()`, no `Founder &amp; Leadership` string), `test:hero-title`, `test:paid-cart`,
  `test:guest-orders`, and `npm run smoke` (pre-rendered pages must carry >5 kB of markup, a
  route-specific title, canonical, absolute OG image and no NUL bytes).
- Known gaps this plan closes: logged-out visitors get the customer bottom nav; the pre-rendered
  homepage has **no hero image and no `<h1>`** (the hero renders a loading state until the API
  answers); FAQ answers are only in the DOM when a row is expanded; there is no About/Founder/
  Ecosystem/Food/Holy Points/Businesses/News surface; the footer is desktop-only and carries no
  company navigation.

---

## 2. Architecture decision — one platform, two states

```
BrowserRouter
└── Layout (auth-aware shell)
    ├── logged out → PublicHeader  (logo · Explore · About · FAQs · Sign In · Cart · Order Food)
    │                PublicFooter  (Company · Explore · Support · Connect · legal)
    │                NO BottomNav, NO dashboard/orders/rewards nav
    └── logged in  → TopNav        (unchanged: wordmark, nav, HP pill, cart, bell, profile)
                     BottomNav     (unchanged: Home · Menu · Dashboard · Orders · Rewards)
                     Footer        (existing marketing footer, links extended)
```

- Authentication state is the **only** switch. `isAuthenticated` is `false` during the build-time
  render and during hydration, so the pre-rendered HTML is the public shell — deterministic, no
  hydration drift.
- Public pages render inside the same `Layout`, same container widths, same design tokens, so a
  signed-in customer can read About/FAQ/News without leaving the app experience.
- No route is duplicated between the two states; no backend endpoint is re-implemented in the
  frontend.

### URL map (canonical, one page per concept)

| URL | Page | State | Notes |
| --- | --- | --- | --- |
| `/` | Homepage | both (content adapts) | public marketing flow for visitors, existing app flow for customers |
| `/explore` | Explore hub | both | introduces Food, Holy Points, Events, Marketplace, Community + availability |
| `/about` | About Holy Grills | both | company narrative, mission, vision, where we're going |
| `/our-story` | Our Story | both | **existing page, unchanged** |
| `/our-founder` | Our Founder | both | new |
| `/our-ecosystem` | Our Ecosystem | both | new |
| `/food` | Food & Ordering | both | live categories + featured products + how to order |
| `/holy-points` | Holy Points | both | public explanation; no invented rates |
| `/menu`, `/menu/:id` | Menu / product | both | **existing**, campus-gated, public discovery |
| `/events` | Events | both | **existing** functional page (campus-scoped) |
| `/marketplace` | Marketplace (app) | both | **existing**, feature-flagged, awaiting activation |
| `/explore/marketplace` | Marketplace information | both | public explanation + availability notice (no fake listings) |
| `/businesses` | For Businesses & Partners | both | new |
| `/faq` | FAQs | both | **existing**, answers now always in HTML |
| `/contact` | Contact | both | **existing** |
| `/news`, `/news/:slug` | News & Stories | both | new, 7 articles |
| `/track-orders`, `/cart`, `/checkout`, `/orders/*`, `/dashboard`, `/wallet`… | transactional | guest/customer | **untouched** |

Why `/explore/marketplace` and not `/marketplace` for the information page: `/marketplace` is an
existing functional route (campus-scoped, feature-flagged). Re-pointing it would either break the
marketplace UI when it activates or create a second competing canonical URL. The Explore dropdown
and footer therefore link the *information* page, and the information page links the functional
route only when the feature is actually enabled.

---

## 3. Phase 2 — public experience (implementation)

1. `src/config/publicNav.ts` — one model for header items, Explore items (with availability:
   `available`, `active`, `awaiting-activation`) and footer columns. Nav and footer read from it, so
   they can never disagree.
2. `src/components/public/PublicHeader.tsx`
   - Sticky, same header height/breakpoints as `TopNav`, wordmark from `BrandLogo`.
   - Desktop: Explore (button + disclosure panel), About, FAQs, Sign In, cart icon with the real
     `cartCount` (guest cart included), primary `Order Food` CTA → `/menu`.
   - Mobile: logo + cart + labelled `Menu` control that opens a full-width sheet (focus trap not
     required to be new — reuse `MobileProfileDrawer` conventions: portal, escape, scroll lock).
   - Explore panel and mobile sheet close on route change, Escape and outside click. Keyboard
     accessible (`aria-expanded`, `aria-controls`, `aria-current`).
3. `src/components/public/PublicFooter.tsx` — four columns (Company / Explore / Support / Connect),
   `Holy Grills LTD` only in the legal line, policies (`/terms`), contact details from
   `useContactDetails()` (backend-driven; nothing hardcoded, no placeholders), social links from the
   backend via `SocialLinks`. Visible on mobile (the existing `Footer` is `hidden md:block` because
   the bottom nav occupies that space — the public state has no bottom nav, so it needs a footer).
4. `src/components/Layout.tsx` — pick the shell from `isAuthenticated`; `BottomNav` only when
   signed in; public pages get extra bottom padding removed (no floating bar to clear).
5. Sign-in transition: `Sign In` → `/login` (existing). After login the customer lands in the same
   app with `TopNav` + `BottomNav`; no redirect loop, no second router.

## 4. Phase 3 — homepage and public content

### Homepage (logged-out)

`src/pages/PublicHome.tsx`, rendered by `Home.tsx` when `!isAuthenticated`; the existing customer
homepage is extracted unchanged into `AuthenticatedHome` so nothing a customer relies on moves.

Sections (brief order, existing design system, backend-first with immediate fallback):

1. **Hero** — `PublicHero`: static brand cover (`/og-cover.jpg`, cropped by `object-position` so the
   baked wordmark is not duplicated) + `<h1>Campus life is better when you're part of it.</h1>`,
   supporting copy, `Explore Holy Grills` and `Order Food`. `useStorefrontContent('banners')` then
   upgrades the image to the admin hero image when one loads. If the request fails the static image
   stays. Dimensions are reserved (`aspect-[16/10]` / `min-h`) so nothing shifts.
2. **Why it matters** — "More than what's on your plate."
3. **Where to start** — 4 cards: Food, Holy Points, Events, Marketplace (badge: *Awaiting
   activation*).
4. **Food experience** — "Good food is where it begins." Live featured items via
   `liveApi.menu.getItems({ campus_id, available_only: 'true' })`; on failure/absence the section
   renders its copy and a `Browse the menu` action instead of a blank rail.
5. **Holy Points** — copy drawn from approved in-app wording (earn on orders, streaks, events,
   reviews/referrals; tiers Ember → Flame → Blaze → Holy; no invented rates).
6. **Events** — live `liveApi.events.list()` when available; otherwise the section states events
   functionality and links `/events`.
7. **Reviews** — existing `TestimonialSlider` fed by the same backend `testimonial` sections.
8. **Fire Feast Squad newsletter** — existing backend subscription (`storefront.newsletter`),
   same validation/feedback.
9. **Mascot** — existing `MascotStandee`.
10. **Company introduction** — ecosystem positioning + `About Holy Grills` CTA.
11. Footer — `PublicFooter`.

### Public content pages

`About`, `OurFounder`, `OurEcosystem`, `FoodOrdering`, `HolyPoints`, `Businesses`,
`ExploreMarketplace`, `Explore`, `News`, `NewsArticle` — all built from
`PublicHeader`/`Layout` + existing card/typography tokens, each with `<SEO>` + `metaForPath()`.

Content rules applied:

- Facts: founded **7 January 2025**, online operations from **25 January 2026**, FUTA Akure, website
  launched second week of November 2026, first-~30-days figures (~1,000 visits / 176 active users,
  no paid advertising) and the **27 November 2026** catering event (~67 participants) appear only
  with their timeframes and are never presented as current live metrics.
- Physical outlet opening/closure dates: **not published** (not established).
- Marketplace: *developed, awaiting activation* everywhere; no listings, sellers or checkout.
- Holy Points: no earning rates, redemption values or tier thresholds invented; the account is the
  authoritative source.
- Founder: name rendered from **one** constant `FOUNDER.name`, published in the order supplied by
  the owner (`Oluwasegun Blessing Nifemi`, surname first) with role *Founder & CEO*. No education,
  awards, achievements or personal history. Changing the display order is a one-line edit once
  confirmed.
- `Adara Onjẹ`: documented as pending fluent-speaker validation; **no Yoruba translation or
  linguistic claim is published**.
- Brand: public name "Holy Grills"; "Holy Grills LTD" appears only in legal/company lines.
- No page is created purely for keywords; the seven News articles carry distinct, substantive
  content and cross-links.

## 5. Phase 4 — rendering and discoverability

- `src/seo/routeMeta.ts`: one `ROUTE_META` entry per new public page (unique title ≤ ~60 chars,
  unique description, `lastModified`), and the new routes appended to `PRERENDER_ROUTES`, which
  automatically extends `publicSitemap()` (the `test:brand-publication` assertion compares the two).
- `scripts/sync-routes.mjs --write` regenerates `vercel.json` route families for the new top-level
  segments so no new URL can 404 in production.
- `public/robots.txt`: keep the existing private-area disallows; the sitemap already derives from
  `PRERENDER_ROUTES`. Private routes stay out of the sitemap and keep `RequireAuth`.
- Structured data: the existing single `Restaurant` + `WebSite` identity stays global and unchanged
  (build gate). Page-level blocks are added via `<SEO jsonLd>`: `Person` (founder, `worksFor` →
  business `@id`), `Article` (news posts, with `author`/`publisher`), `BreadcrumbList` (public
  sub-pages), `ItemList`/`Menu` reference on `/food`. No ratings, awards or reviews are fabricated.
- FAQ: every answer is rendered in the initial HTML (crawlable, `aria-expanded`/`aria-controls`
  accordion, answers present in the DOM and hidden with the `hidden` attribute while collapsed).
  The existing question set is preserved and extended with the brief's questions, written to match
  the live product (guest ordering, HP, events, marketplace status).
- Post-order account invitation: on `/order-confirmation/:id` for a guest order, a card invites
  account creation — "Create an account to keep this order in your history…" — linking to
  `/register` **without** blocking anything and **without** discarding the claim token; the existing
  `POST /orders/<id>/claim` path remains the association mechanism.

## 6. Phase 5 — verification

Build gates (must pass, run locally before completion):
`npm run routes:check`, `npm run messages:check`, `npm run test:canonical-origin`,
`npm run test:paid-cart`, `npm run test:guest-orders`, `npm run test:catalog-cache`,
`npm run test:public-hall`, `npm run test:storefront-ssr`, `npm run test:hero-title`,
`npm run test:brand-publication`, `npm run build`, `npm run smoke`.

Manual/verifiable acceptance mapping (brief §20.5):

| # | Test | How it is satisfied |
| --- | --- | --- |
| 1 | Homepage explains Holy Grills | hero + why-it-matters + company intro in SSR HTML |
| 2 | Public nav understandable | `PublicHeader`/`PublicFooter` from one nav model |
| 3 | Guest can browse/order | unchanged `/menu` → `/cart` → `/checkout` with campus gate |
| 4 | Customer keeps features | `TopNav`/`BottomNav`/`RequireAuth` untouched for signed-in users |
| 5 | Guest tracking works | unchanged `/track-orders` + `claim_token` |
| 6 | FAQ answers in HTML | answers rendered unconditionally, visually collapsed |
| 7 | Homepage renders without backend | static hero + structural copy in pre-rendered HTML |
| 8 | Menu crawler-accessible | pre-rendered `/menu` placeholder heading + live in-app menu |
| 9 | Prices/availability from backend | `liveApi` reads, no catalogue in source |
| 10 | Private pages protected | `RequireAuth` + `robots.txt` + no sitemap entries |
| 11 | Unique metadata | one `ROUTE_META` entry per public page |
| 12 | Sitemap correct | `publicSitemap()` from `PRERENDER_ROUTES` |
| 13 | Structured data verified | `Restaurant`/`WebSite` unchanged, page blocks from real data |
| 14 | Mobile works | header sheet, footer, single-column layouts, existing tokens |
| 15 | Nothing broken | full build gate suite |
| 16 | GBP matches website | copy on `/about` + `/food` matches the supplied business description facts |

## 7. Out of scope / blocked on owner input

- Google Search Console verification, sitemap submission, Google Business Profile edits (owner
  actions; the plan lists the copy so both stay consistent).
- Founder portrait, professional profiles, exact display order of the founder's names.
- `Adara Onjẹ` Yoruba wording (fluent-speaker validation).
- HP earning/redemption values and tier thresholds (approved HP rules / backend).
- Marketplace activation, physical outlet dates, delivery radius copy beyond what checkout shows.
- Pre-rendering individual product pages: product data only exists at request time; `/menu/:id` is
  already public and already emits `MenuItem` JSON-LD at runtime.

---

## 8. Implementation log (this branch)

### Files added

| File | Purpose |
| --- | --- |
| `holy-grills-frontend/src/config/publicNav.ts` | One nav model: header links, five Explore destinations with availability, footer columns, status tones |
| `holy-grills-frontend/src/config/founder.ts` | Founder name (verbatim supplied order), role — the single place to correct it |
| `holy-grills-frontend/src/components/public/PublicHeader.tsx` | Logged-out header: logo · Explore disclosure · About · FAQs · Sign In · Cart · Order Food, plus the mobile sheet |
| `holy-grills-frontend/src/components/public/PublicFooter.tsx` | Company · Explore · Support · Connect, legal line (`Holy Grills LTD`), backend contact details |
| `holy-grills-frontend/src/components/public/PublicUI.tsx` | The public design kit — `PageHero` (photo/brand/fire/dark/cream), `Bed` section bands, `SectionHead`, `FeatureTile`, `ImageTile`, `StatRow`, `StepRail`, `PullQuote`, `LoopPath`, `CTAPanel`, `Chip`, `Breadcrumb`, `Prose` (replaces the earlier `PublicPage.tsx` primitives, now deleted) |
| `holy-grills-frontend/src/components/public/BrandHero.tsx` | Static brand cover + `<h1>` + CTAs, upgraded by the admin hero image when it loads |
| `holy-grills-frontend/public/photos/` | Real photography from the brand's own campus set (`campus-grill`, `one-grill-story`, `hostel-table`, `hostel-feast`, `catering-fire` + portrait crops), used by heroes and tiles |
| `holy-grills-frontend/src/pages/PublicHome.tsx` | Logged-out homepage, eleven sections per brief |
| `holy-grills-frontend/src/pages/{Explore,About,OurFounder,OurEcosystem,FoodOrdering,HolyPoints,Businesses,ExploreMarketplace,News,NewsArticle}.tsx` | Public pages |
| `holy-grills-frontend/src/content/newsPosts.ts` | Seven authored articles (one source for pages, metadata and sitemap) |
| `holy-grills-frontend/src/lib/publicJsonLd.ts` | BreadcrumbList / Person / Article / ItemList builders referencing the one business `@id` |
| `holy-grills-frontend/src/seo/pageJsonLd.ts` | Per-URL page blocks shared by the pre-render and `<SEO>` (and the visible breadcrumb trails) |
| `docs/PUBLIC_EXPERIENCE_RECONCILIATION_PLAN.md` | This plan |

### Files changed

- `Layout.tsx` — auth-aware shell; `BottomNav` only for signed-in customers; public padding.
- `Home.tsx` — `CustomerHome` (unchanged body) + `Home` that picks public or customer flow; nothing else forked.
- `App.tsx` — ten public routes, all outside `CampusScope`.
- `seo/routeMeta.ts` — nine page entries + article metadata derived from `newsPosts`, `PRERENDER_ROUTES` extended (24 pre-rendered routes), sitemap follows automatically.
- `pages/FAQ.tsx` — every answer now in the initial HTML (`aria-expanded`/`aria-controls`, `hidden` while collapsed), question headings are `h2`.
- `pages/OrderConfirmation.tsx` — guest-only account invitation card (no obstruction, no new claim mechanism).
- `components/Footer.tsx` — signed-in footer links to About / Explore / News.
- `public/robots.txt` — private staff + account routes disallowed; public pages documented as indexable.
- `vercel.json` — regenerated by `npm run routes:sync` (51 SPA route families).
- `scripts/prerender.mjs`, `src/entry-server.tsx` — page-level JSON-LD injected into the static head from the same resolver the app uses.

### Verification (run locally on this branch)

| Gate | Result |
| --- | --- |
| `npm run routes:check` | pass (51 families / 60 routes) |
| `npm run messages:check` | pass (no new `msg()` keys added) |
| `npm run build` (all 30+ scripts + client + SSR + pre-render) | pass, exit 0 |
| `npm run test:brand-publication` | pass — one business identity per page, sitemap equals `publicSitemap()` |
| `npm run smoke` (against `dist/` via `serve-static`) | pass — **24 pre-rendered routes**, 59 declared routes answer 200, 404s are real + noindex, CSP hashes cover every inline script |
| Pre-rendered `/` | 27.8 kB of markup, `<h1>Campus life is better when you’re part of it.</h1>`, `/og-cover.jpg` hero image, all section copy present |
| Pre-rendered `/faq` | 65.4 kB, **57 answers in HTML** |
| Pre-rendered `/our-founder` | `BreadcrumbList` + `Person` in the static head |
| Pre-rendered `/news/<slug>` | `Article` + `BreadcrumbList`, article-specific `<title>`, canonical, OG image |
| Sitemap | 23 URLs, all `https://holygrills.online`, no private paths |

### Deliberately not done (see §7)

Google Search Console + Google Business Profile actions, founder portrait/professional links, `Adara Onjẹ` wording, HP rates and tier thresholds, marketplace activation dates, physical outlet dates, pre-rendering individual product pages (product data is request-time; `/menu/:id` already emits `MenuItem` JSON-LD).

---

## 9. UI redesign round (2026-12-21)

The first pass was content-correct but visually flat: every page was a stack of the
same white card, so the public site read as a document rather than as the product
behind it. This round rebuilds the presentation only — routes, copy, metadata,
JSON-LD, pre-rendering and behaviour are unchanged — on the signed-in app's own
visual language.

### What changed

- **A public design kit** (`src/components/public/PublicUI.tsx`). `PageHero`
  (tones `image | brand | fire | dark | cream`, breadcrumb trail, headline split
  into a white run and a brand-gradient tail, optional aside panel, `picture`
  source for a portrait phone crop), `Bed` bands (`paper | cream | dark | brand |
  fire | gold`) so consecutive sections change surface, `SectionHead`,
  `FeatureTile`, `ImageTile` (photo + scrim + kicker + title + meta), `StatRow`,
  `StepRail`, `PullQuote`, `LoopPath`, `CTAPanel`, `Chip`, `Breadcrumb`, `Prose`.
- **All ten public pages rebuilt** on that kit (home, Explore, Food, Holy Points,
  About, Founder, Ecosystem, Businesses, Marketplace, News + article). Long copy
  is now carried by alternating cream/dark/fire beds with photography, oversized
  numerals, the mascot art and pull quotes, not by card after card.
- **The shell**: the header gains a grouped pill nav and an Explore panel that
  leads with a dark platform band; the footer becomes a deep brand bed with the
  brand statement as the largest type in it; a brand hairline ties the bar to the
  page.
- **A real marquee** on the homepage (the five parts of the platform), CSS-only,
  paused under `prefers-reduced-motion`.
- **Skip link**: `Layout` now renders "Skip to content" as the first focusable
  element in both shells and `main` carries `id="main-content"` — this closes one
  of the accessibility gaps recorded earlier.
- **Photography**: five real images from the brand's campus set were copied into
  `public/photos/` (with the two portrait crops the set already shipped). The
  `/og-cover.jpg` social card is no longer used as a page hero anywhere — it is a
  1200×630 social image with baked-in type.
- **Founder portrait slot**: `FOUNDER.photo` points at
  `/photos/founder-portrait.jpg`. `/our-founder` probes for that file and renders
  the photograph when it exists; until then it renders a brand monogram frame
  (never a stock face). Dropping the approved portrait at that path is the only
  step needed.
- **Deleted**: `PublicPage.tsx` and `MealCard.tsx`, the superseded primitives, so
  there is exactly one public design kit in the tree.

### Verification (this round)

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass, exit 0, 24 pre-rendered routes |
| `npm run test:brand-publication` | pass |
| `npm run smoke` | pass |
| Public paths checked on `dist/` | 11/11 return 200 with real photography and full copy |

### Still open (unchanged by this round)

Events information page, the brief's additional FAQ entries, the Contact split
(customer support vs business/partnership), and pre-rendering individual product
pages. The signed-in simplification remains a proposal awaiting approval.

---

## 10. Second UI round — app parity, real copy, fewer surfaces (2026-12-21)

The first redesign replaced flat cards with decorative bands. It was too much: every
page carried gradient blocks, mascots and photography that the brand has not
approved, and the writing still explained itself instead of telling the reader what
they needed. This round removes the decoration and aligns the public site with the
signed-in product.

### Design

- **Hero parity.** The visitor hero is now built to the same spec as the signed-in
  hero (`HeroCarousel`): full-bleed, 64–74vh, same scrim, same eyebrow pill, same
  white headline with a brand-gradient tail, same gradient CTA. It is static — one
  repo image (`/photos/hero.jpg`, portrait crop on phones) — so there is no
  storefront query, no loading state and no "waiting for the grill" message before
  the headline.
- **Same grammar as the app.** Compact `PageHead`, `Section` (eyebrow → small
  heading → one line), app-style cards, rails and gradient panels. Marketing beds,
  oversized numerals, FAQ-in-page theatre and decorative marquees are gone.
- **Home mirrors the signed-in home**: hero → menu rail → Holy Points panel →
  reviews → newsletter, then only the public-only blocks (What's inside, Who we
  are). Menu rail, reviews and the newsletter all render a static first item, so
  the page is complete before the API answers and a crawler sees real content.
- **Home hero image = one file.** `src/config/publicImages.ts` is the single
  manifest for every public image; `public/photos/README.md` lists the exact files
  and crops the owner needs to supply. Missing files render a brand gradient panel
  (`BrandPanel`) rather than a broken image or borrowed stock photography.
- **Mascots removed** from every public page.
- **Wordmark without the CDN.** The public header/footer now use
  `public/brand/wordmark.png`, so the front door cannot render a broken logo when
  the media CDN is unreachable.

### Navigation and structure

- Footer cut from 5 groups / 14 links to three groups of three (Order · Learn ·
  Company) plus a compact Support column, with the campus-vs-general contact
  distinction stated once in the legal line.
- Phone sheet regrouped by intent: Order · Learn · Company · Account. No status
  chips, no duplicated Explore list.
- New public page: **`/explore/events`** — how events actually work (free vs paid,
  ticket tiers, paying with HP, guest full price, QR admission, group tickets with
  split payment, refund review, HP credited on check-in). Every claim maps to
  `holy-grills-backend/app/routes/events.py`. Added to route metadata,
  pre-rendering, sitemap, breadcrumbs and the Explore model.
- FAQ gained the events/HP questions (`Can I pay for an event ticket with Holy
  Points?`, `How do event tickets work?`, `Do I need an account to attend an
  event?`).

### Copy

Every public page was rewritten in the house voice: second person, short
sentences, the useful fact first. The "what we will not claim" meta-commentary was
deleted and replaced with what the reader needs to know. Repetition (the signature
dish described twice, catering listed twice) was removed.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass, 25 pre-rendered routes |
| `test:brand-publication` | pass |
| `smoke` | pass |
| Screenshots | `docs/evidence/public-ui/` — 12 pages at 1440px + home at 390px, captured with headless Chromium |

### Waiting on the owner

Approved photography for the ten image slots in `public/photos/README.md`, and the
approved founder portrait. Until they arrive those slots show the brand panel.

---

## 11. Third UI round — structure and experience (guest + signed-in shells)

Presentation only. No backend, database, API, auth, permission, payment, order,
reward-calculation, campus, event-registration or integration logic was touched.
Popup and banner targeting rules are unchanged; the public home simply renders the
home-placement banner feed only once it has content.

### Signed-in navigation

`TopNav` and `BottomNav` now carry exactly four destinations — **Dashboard, Menu,
Rewards, Orders** — in that order. `Home` is no longer a signed-in tab: `/` still
serves the signed-in home to authenticated customers and the public homepage to
guests. Secondary surfaces (leaderboard, events, marketplace, referrals) stay
reachable from the dashboard, rewards, the profile menu and the footer, so nothing
was removed, only deprioritised. Staff/admin role routing is untouched.

### Guest homepage = the signed-in home

`PublicHome` was rebuilt on the app's own sections rather than a bespoke landing
page: static hero → live featured-menu rail (`MenuItemCard` + quick add, guests can
add to cart) → home banner feed (when published) → Holy Points panel → Squad
Orders → the Holy Flame Method → reviews (`TestimonialSlider` when published) →
First Believers → catering → a compact company strip (About / Ecosystem / Founder /
Partnerships) → newsletter → closing CTA.

Two sections are new static content, because the alternative was a permanent
skeleton when the CMS is empty:

- **Made the long way** — the Holy Flame Method as four steps (marinade, open
  flame, repeated basting, plate), sourced from the FAQ copy already in the repo.
- **First Believers** — the first-30-days numbers already on record (176 active
  accounts, ~1,000 visits), not invented testimonials.

Backend-driven rows (banners, how-it's-made, supporters, testimonials) render only
when the API returns published content, so a quiet feed never leaves a loading
strip or empty card shells in the page.

### Holy Points: the real ladder

New `src/content/hpTiers.ts` holds the tier defaults taken from the backend:
thresholds documented in `app/routes/analytics.py` (Ember 0 / Flame 2,500 / Blaze
7,500 / Holy 20,000 HP in the 120-day window) and perks from
`DEFAULT_TIER_PERKS` in `app/services/tier_service.py` (multiplier, birthday HP,
monthly bonus HP, monthly side credit, monthly free delivery). `GET /hp/tiers` is
public, so the page loads live thresholds and multipliers and merges them over the
defaults — admin changes appear without a deploy, and the pre-rendered HTML still
carries the full ladder for crawlers. Nothing was invented; there is no naira
conversion or spend rate on the page.

The page now shows: earn → pending → active as one connected path, the four-tier
ladder with per-tier range, multiplier and benefits, earning sources, spending,
streaks/rewards/benefits in accordions, and the HP FAQ. The tiers are also emitted
as an `ItemList` in the page's JSON-LD, so each tier is individually legible to a
search engine. Title/description updated to "Holy Points & Tiers".

### Ecosystem, News, About

- **Ecosystem** — five parts on one loop around a single account (SVG orbit, with a
  connected vertical path on mobile), then editorial rows per part, then the
  discover → participate → benefit → return loop. LIVE / NOT YET statuses and every
  link are unchanged.
- **News** — editorial index: masthead, one featured story, archive grouped by real
  category (compact rows, thumbnails, dates), side rail of sections and follow-on
  links. All seven URLs, categories, dates, summaries and JSON-LD are unchanged.
- **About** — journey layout: intro, origin image band, key facts as an inline
  row, five-milestone vertical timeline, three editorial reads, an honest "still
  ahead" note, closing statement and CTA. All dates and places were already on
  record.

### Mobile patterns

- Footer: four `<details>` accordions (Order / Learn / Company / Support), collapsed
  by default, with the same four groups as ordinary columns on desktop. No link was
  dropped.
- Tier ladder: horizontal snap rail on a phone, grid on desktop.
- Ecosystem: vertical connected path on a phone instead of five stacked cards.
- Footer/header link sets remain identical to the previous round.

### Iconography and copy

The generic flame was removed from ordering buttons (header, hero, CTA strips),
Explore destinations, the FAQ chip, the "cooked over open fire" chip and review
marks. `ActionLink` now defaults to an arrow, not fire. The remote mascot
`FlameMark` (CDN image, broken without network) was replaced on public surfaces by a
local `BrandMark` built from `/brand/logoo.png`. Copy: "We can carry the admin"
became "You plan the event. We bring the people."; repeated "Order Food" CTAs
became "Explore the Menu" / "Find Your Plate"; the featured-menu fallback cards use
one arrow instead of four repeated link labels.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass, 25 pre-rendered routes (`/tmp/build-ui12.log`) |
| `test:brand-publication` | pass |
| `smoke` | pass |
| Pre-rendered `<h1>` count | exactly 1 on `/`, `/holy-points`, `/news`, `/about`, `/our-ecosystem` |
| Tier content in pre-rendered HTML | Ember / Flame / Blaze / Holy present in `/holy-points/index.html` |
| Console errors | none on 13 public routes; only the documented missing photo files 404 |
| Screenshots | `docs/evidence/public-ui/round3/` (home 1440 + 390, tiers 1440 + 390, ecosystem, news, about) |

### Not in this round

Approved photography is still missing, so hero/feature bands render the brand
gradient or logo watermark; `public/photos/README.md` is still the request list.
The signed-in dashboard layout itself was not redesigned — this round reduced its
navigation and rebuilt the guest-facing structure around the same components.

---

## 12. Third UI round, correction pass

Owner notes applied after reviewing the first build of round three.

### Facts corrected

- The hostel is **Adeboye**, not Adebuji (About timeline, news article). Matches
  `OurStory.tsx`, which already said Adeboye.
- **25 January 2026**: ordering moved online through **Selar**, a third party
  marketplace. The site did not exist yet, and the copy now says so.
- **Our own site** launched in the **second week of November 2026**, a separate
  milestone on the timeline.
- "What we learned" is no longer a vague observation. It now cites the record that
  already existed in `OurStory.tsx`: months of testing grilled chicken, potatoes
  and suya cuts; consistency beating variety; students not walking to the grill,
  which is what pushed ordering online; and chicken and chips being chosen because
  it is shareable.
- Holy Points gained **peer to peer transfer**, from `hp.py`: active HP only,
  minimum 10 HP, at least three delivered orders before sending, same campus,
  never to yourself, optional note, both sides see it in HP history. Availability is
  described as switched on per campus, because `hp_transfer` is a feature flag that
  fails closed.

### Copy and surface changes

- **No em dashes** anywhere in the public copy: pages, news content, nav config and
  route metadata were swept (102 occurrences) and every new sentence avoids them.
- **No advisory rectangles.** `Notice` is now a quiet left rule instead of a filled
  box, and the red "programme defaults" band and the "configured default" tier chip
  were removed. The tier data simply shows.
- Footer statement is the exact wording the owner asked for: **"Food is the entry
  point. Campus participation is the point."** The "Made with more than flame" chip
  was removed from the footer.
- Footer logo now uses the brand **badge lockup** (the artwork with its own
  outline). It is probed before render, and the local wordmark badge shows if the
  CDN cannot answer, so the footer never shows a broken image or a bare white plate.
- Ecosystem link added to the footer Company column, so the "more than food" links
  live in the footer instead of a homepage block.

### Homepage rebuilt around the app's real sections

Hero → campus prompt (real `useCampus`: current campus, change, or pick from the
live campus list) → kitchen status once a campus is chosen → **image led, centre
aligned, auto scrolling menu rail** (one round card per real menu category, using
that category's first photographed dish, tapping opens the dish) → home banners →
Holy Points (no buttons) → Squad Orders → how it is made (storefront slider, backend
driven, with the method line only when the feed is empty) → reviews (storefront
testimonials, or the belief line) → Early Supporters (backend section only) →
catering → newsletter → closing CTA.

Removed: the invented 176 / ~1,000 stat band, the static four step method cards,
the "More than food" block and the extra events section.

### Holy Points page rebuilt as one screen

Compact scrollable "how a point travels" rail, the four tier ladder (live
`GET /hp/tiers` merged over the backend defaults, no chip), earning and spending as
compact two column lists instead of card grids, the transfer block, the streak and
monthly benefit accordions, and one line of links. The Q&A section was removed; HP
questions point to the FAQ, which now carries the transfer rules and the tier
thresholds.

### Explore

Converted from five cards to an editorial index list with status words, and the
community block became one gradient statement instead of a card.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass, 25 pre-rendered routes (`/tmp/build-ui15.log`) |
| Em dashes in public copy | 0 |
| `test:brand-publication` | pass |
| `smoke` | pass |
| Console errors | none on the public routes; only the documented missing photo files |
| Screenshots | `docs/evidence/public-ui/round3/` replaced with 16 current captures (13 pages at 1440, home/holy/FAQ at 390) |

---

## 13. Wording and mobile pass

Owner review of round three. Mostly language, restraint and mobile rhythm.

### Placeholders

The logo is no longer used as a translucent watermark. `BrandPanel`, the image
bands and the CTA watermark use the branded flame illustration, and `FlameMark`
now hides itself if the asset host cannot answer, so a failed load leaves a clean
gradient instead of a broken image. The outline flame icon stays banned from
buttons and labels.

### The homepage

- The static method block is gone. "How it is made" is the storefront slider only;
  when there is no published content the section is absent, not duplicated.
- The menu rail is categories only: up to three real categories, no repeated
  cards, and every card opens the menu page, because a dish card implies that is
  all the kitchen sells. Until the catalogue answers, the same three cards show
  Loaded Spag, Protein and Sides with real photography.
- The campus prompt is a pop-up again: `openGate('continue', 'prompt')` on landing
  for guests with no campus, exactly the gate the app uses. The static bar and its
  campus buttons were removed.
- Hero: the second line of the headline is gradient end to end, the eyebrow pill
  and "Order as a guest, no account needed" are gone.
- The closing "Made with more than flame" line above the footer was removed. The
  belief line now reads "Food is the entry point. Participation is the point."
- The catering card renders only when a catering section is published, instead of
  showing a storefront error block.

### Wording

- Clinical and temporary text was cut: "switched on per campus", "configured
  default", feature-flag explanations, "the only catering number we will put our
  name to", the "straight answers" block about launch figures, "trades on one
  campus", "cooked hard", "we will tell you plainly whether it fits".
- About now says "Holy Grills is on one campus today" and "we will share plans as
  they happen".
- Businesses: "Tell us what you have and we will tell you where it fits", and the
  meta section about what the company will not claim is removed.
- Food: "Marinated deep. Grilled on open flame. Basted to the end.", four order
  steps, and the delivery section removed because checkout already states it.
- Holy Points: one call to action (the header button), no second "See your
  balance"; the transfer block is two plain sentences plus the three practical
  limits; the tier footnote is one sentence; questions point at the FAQ.
- Founder page rewritten: Blessing Oluwasegun, mechanical engineering student at
  FUTA, brand strategist, goes by Canibless, lead designer at Canibless, founder
  and part of a team. No end-to-end hero framing, no "team the founder leads".
  `founder.ts` carries these owner-supplied facts, and the Person JSON-LD now has
  `alternateName: Canibless`.
- Duplicate CTAs pointing at the same page were removed from Holy Points and the
  Founder page.

### Mobile

Holy Points mobile was restructured: the travel rail stacks as three numbered
rows, the tier ladder stacks as full-width cards instead of a sideways crop, and
the top of the page has more space. Menu categories now fit three across a phone
screen with photography. Every page was re-captured at 390px.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass, 25 routes (`/tmp/build-ui19.log`) |
| `test:brand-publication` | pass |
| `smoke` | pass |
| FAQ answers in pre-rendered HTML | yes, both the Pending answer and the transfer limits appear in `dist/faq/index.html` |
| Screenshots | `docs/evidence/public-ui/round3/` replaced: 12 pages at 390px plus home, Holy Points, founder, About and News at 1440px |

---

## 14. Entry points, the founder story, and an empty photo folder

### The method section

The static block is gone for good. What remains, when the kitchen has not published
its slider yet, is one sentence and a link:

> Marinated, grilled on open flame, basted to the end. How it is made

It is a single line with no heading and no card, so a crawler still finds the
method, and a visitor is not shown a section that repeats the real one. When the
slider is published, the line disappears and the slider takes its place.

### Buttons now open the thing they name

- `Host an event with us` (Events) goes to `/contact?topic=event`, not to the
  generic businesses page.
- `Talk to us` and the three way-in cards (Businesses) go to the matching topic.
- `Plan a catering job` goes to `/contact?topic=catering`.
- The Contact page reads the topic from the URL, retitles itself, and the WhatsApp
  button opens with that sentence already typed: date, headcount and venue for
  catering, the idea for an event, the business name for the marketplace. Nobody
  lands in an empty chat box.
- The WhatsApp control is now a full-width gradient button, and the email fallback
  is a matching outline button, so neither reads as plain text any more.
- Topic chips on the page switch the message without a reload.

`src/lib/publicWhatsApp.ts` holds the topics and the prefill helper, so the copy
exists once.

### Corrections

- About: the address is `holygrills.online`, not `.com`.
- FAQ transfer answer: "Yes. You can send Holy Points to another student, minimum
  10 HP, once you have three delivered orders." No feature flag language.
- Marketplace: "until it opens", not "until it is switched on".
- Businesses: the hedging section is removed, the 67 guest line stays as a plain
  service fact, and the page now lists the three ways in the order it promises.

### The founder story

The page now opens with who he is, then the beginning:

- The idea came on his bed: roadside suya and grills everywhere, none of them
  promising a plate you could trust. The plan was to bridge the gap between
  roadside suya and the premium grilled meal brands, and to be the affordable
  grilled meal brand for students.
- It did not stay a grill: students came back for more than food, and the brand
  grew into points, streaks, squads and events.
- He did not start alone. Two friends, Blessing and Michael, began it with him and
  the three of them ran the first location in front of Adeboye together. Over time
  they got busy with their own lives and he carries it today. They were there at
  the beginning, and that stays part of the story. Nothing frames them as having
  let anyone down.
- Today he is one part of a team.

### Photos

No placeholder photography ships. The files that had been copied in as stand-ins
were deleted, `usePhoto` now starts on the branded panel and swaps a real file in
when it loads, and every public image slot therefore renders the brand gradient
with the flame mark until the owner supplies the real shot. Crawlers see no image
tags for files that do not exist.

`src/components/BrandFlame.tsx` is a local, filled brand flame drawn in SVG, used
on public placeholders so the pages never depend on the media host answering.
`docs/PUBLIC_IMAGE_BRIEF.md` lists every file, crop and subject, and
`public/photos/README.md` points at it.

### The category row

Three circles, centred at every width, larger on desktop (176px), each one opening
the menu page. They no longer auto-scroll, so nothing is pushed to one side.

### The sidebar

The phone sheet now starts collapsed: Order, Learn, Company, Support are buttons
with a caret, and the links appear only when the group is opened.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui24.log`) |
| `test:brand-publication` | pass |
| `smoke` | pass |
| Pre-rendered HTML | no `<img>` for a missing photo; method line present; `holygrills.online` on About; Adeboye on the founder page |
| Screenshots | `docs/evidence/public-ui/round3/`: 15 pages at 390px plus six at 1440px |

---

## 15. Owner wording pass

Two sentences changed exactly as the owner asked.

- The method line on the homepage now reads: **"Marinated, grilled on open flame,
  basted to the end."** It stays a single line with the link to the Food page, so it
  is crawlable and does not repeat the kitchen slider.
- The founder page keeps the Canibless context (nickname, brand strategist, lead
  designer at Canibless) and now names the beginning properly: the plan was to
  bridge the gap between roadside suya and the premium grilled meal brands, to be
  the affordable grilled meal brand for students.
- The two friends are named: Blessing and Michael. The page says the three of them
  ran the first location in front of Adeboye together, that they later got busy
  with their own lives, and that being there at the beginning remains part of the
  story. No blame, no hint that anyone left the brand in a bad way.

Photography is still the open item. `docs/PUBLIC_IMAGE_BRIEF.md` lists the files;
uploading them into `holy-grills-frontend/public/photos/` is the whole handover.

---

## 16. Community from the onset, and the Google entity

### Founder wording

The paragraph about the brand's direction now says what the owner meant:

> Before the first plate, the idea was turned over again and again. From those early
> conversations they carved a different path for the brand: not just a grill, but a
> communal place for students. The way they relate to customers, the way they speak
> to people and welcome them, all of that shaped the community feel from the onset.

This replaces the line about students coming back for more than food, which had
described the outcome rather than the intention.

### Google Business Profile linkage

What the site already does, on every public page:

| Signal | Where |
| --- | --- |
| One `Restaurant` entity, `@id` `https://holygrills.online/#business` | injected by `useSEO`, pre-rendered into every page |
| `sameAs` with the Google profile **and** the Maps listing | `src/lib/seoJsonLd.ts`, from `APP_CONFIG.seo.business` |
| `hasMap` pointing at the Maps listing | same block |
| `name`, `url`, `logo`, `image`, `slogan`, `description`, `servesCuisine`, `priceRange`, `areaServed`, `address` | same block |
| `WebSite` block whose publisher is that same `@id` | `websiteJsonLd()` |
| Canonical host, `www` normalised to `holygrills.online` | `canonicalOrigin.ts`, pre-render |
| `sitemap.xml` with the 24 pre-rendered routes, `robots.txt` allowing them | build output |
| Visible "Find us on Google" link | public footer, every page |
| "Holy Grills on Google" link | Our Story page |

A business profile page belongs to Google and cannot be indexed or edited by the
site. What can be done from this side is exactly what is above: declare the same
entity, publish the same facts, and link to the profile while the profile links
back. That is the pair of links that lets Google reconcile the two.

Two fields are still empty in `APP_CONFIG.seo.business` and they are the ones that
matter most for local matching: `telephone` and `address.streetAddress`. They are
left blank because publishing a number or a street the owner has not confirmed
would be inventing a fact. The moment the owner confirms the number and the
address shown on the Google profile, they go in and the match gets stronger.

---

## 17. The first photographs, and the metadata that goes with them

### Photographs

Eight files arrived and were mapped by what they show, not by their file names:

| Supplied | Becomes | Why |
| --- | --- | --- |
| wings in newspaper | `hero.jpg`, `hero-mobile.jpg` | the only wide frame with real food and a dark edge for the white headline |
| chicken on the coals | `food.jpg` | the kitchen at work, on flame |
| pot of Loaded Spag | `loaded-spag.jpg` | the signature plate, real and unstyled |
| campus stand with the banner | `event.jpg` | the brand on campus, serving students |
| portrait in shirt and tie | `founder-portrait.jpg` | the founder, faces the page |
| crinkle fries | `news-1.jpg` | general news frame |
| the night setup | `news-2.jpg` | general news frame, and the earliest days |
| the branded bag | `news-3.jpg` | general news frame |

All eight were resized to the exact crop each slot uses, converted to quality 82
JPG and stripped of camera metadata, so the page weight is a fraction of the
originals. The supplied files themselves were removed after conversion.

Two slots have no photograph and therefore still show the brand panel:
`catering.jpg` and `marketplace.jpg`. A wide hero scene is also on the wish list,
because the wings macro carries the headline but reads as texture rather than a
place.

### Metadata now matches the copy

- `telephone` is `+2347053263931` and `address.streetAddress` is `FUTA` in the
  business identity, so the site and the Google profile can now agree on name,
  address and phone.
- The business description in structured data was rewritten to the reconciled
  story: student ecosystem, Loaded Spag, flame-grilled favourites, Holy Points,
  squads, events, one grill and two friends at FUTA, and the belief line. The old
  "Made With More Than Flame" tail is gone from the schema because it is no longer
  on the site.
- The default title no longer uses an em dash: "Holy Grills: Food, Friends and
  Campus Life at FUTA, Akure".
- Every public route now names its own social image instead of sharing one cover:
  home, menu and food use `og/food` or `og/home`, the founder page uses
  `og/founder` (the portrait), About uses `og/about`, Events uses `og/events`.
  Each is a purpose-made 1200 × 630 crop, so a pasted link renders correctly in
  WhatsApp, X and LinkedIn regardless of the page's own aspect.
- The founder description now says he founded it at FUTA with two friends.
- Marketplace copy says "not open yet" rather than "not yet activated".
- `/contact` has its own title and description for client-side SEO.
- Events page: the duplicate bottom call to action and the "See your balance"
  button are removed, so the page ends on its FAQ, not on a second copy of the
  links it already gave.
- Food page: the band copy now matches the homepage line, and the section heading
  no longer repeats the guest-checkout sentence that appears underneath it.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui29.log`) |
| `test:brand-publication` | pass |
| `smoke` | pass |
| `og:image` | absolute per route, e.g. `https://holygrills.online/og/founder.jpg` |
| Structured data | `"telephone":"+2347053263931"`, `"streetAddress":"FUTA"` |
| Screenshots | 14 mobile pages and six desktop pages in `docs/evidence/public-ui/round3/` |

---

## 18. Checkpoint: the first screen is complete

This is a deliberate checkpoint. Tag `checkpoint-public-round4` marks it, so
anything after this can be undone without touching what is working.

### The category rail

- Three categories, always: Loaded Spag, Protein, Sides. They are static, so the
  first screen is finished before a campus is picked and before any request
  answers. No "pick your campus to see today's menu" and no item counts.
- Each one has its own photograph, cropped square: the pot of Loaded Spag, the
  chicken on the grill, the crinkle fries.
- On a phone the rail is a slider: one card takes 88% of the width, the next
  card's edge hints at the swipe, and it eases to the next category every four
  seconds. Touch, pointer or keyboard focus pauses the rotation. Three dots below
  show position and jump directly.
- On desktop the same three sit still and centred, 160 to 176 pixels.
- Every card, on every width, opens `/menu`. None of them opens a dish.

### The hero

The new upload is a portrait phone frame (415 × 739). Stretched across a 1440px
band it would read as texture, which is exactly what the owner saw. So the hero
now has two honest layouts:

- phone: full bleed, portrait behind the scrim, which is the shape the photo was
  shot in;
- tablet and desktop: words on the brand gradient at the left, the photograph in
  its own 4:5 card at the right, capped at 420px, so it renders at roughly twice
  its display size and stays sharp.

`hero.jpg` was rebuilt from the upload at 830 × 1037, which is what the card
needs, and the old `hero-mobile.jpg` was retired because one frame now serves
both.

### Our Story

The night photograph of the first setup, table on the walkway, is now a band on
Our Story captioned "Where it started." with "A table, a grill and a walkway in
front of Adeboye." The outline flame icon in that page's eyebrow is replaced with
the brand glyph.

### The two missing photographs

There is no honest photograph of a catered crowd or of a campus vendor, so those
two were generated as simple documentary-style frames: trays of grilled chicken
and spaghetti with students queueing for the Businesses band, and a student-run
stall with snacks and drinks for the Marketplace band. They are stand-ins, not
documentary evidence, they carry no brand marks, and they are listed as generated
in the photo brief. Real photographs replace them by name, no code change.

### Smaller cleanups

- Businesses: the closing strip repeated the catering link directly above it, so
  it is gone and the page ends on the three ways plus catering.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui31.log`) |
| `smoke` | pass |
| Screenshots | 15 mobile pages and six desktop pages under `docs/evidence/public-ui/round3/` |
| Checkpoint | tag `checkpoint-public-round4` |

---

## 19. One hero, full bleed, both widths

The split hero from the checkpoint is reverted at the owner's request. The
homepage now opens with a single full-bleed photograph on phone, tablet and
desktop, the same crop in every case, so the site is uniform wherever it is
looked at.

- One file, `hero.jpg`, used by both breakpoints. The desktop-only 4:5 photo card
  and its "Grilled on open flame" chip are gone.
- The supplied close-up was 554 × 554. It is resampled once with Lanczos to
  1800 × 1013 with a light unsharp pass, which is what a full-width band at
  1440px actually needs, and the bottom scrim does the rest of the work of
  keeping the headline readable.
- The fallback is unchanged: if the file is missing, the brand gradient and the
  flame glyph render instead of a broken frame.

`checkpoint-public-round4` still points at the split-hero build, so the previous
look is recoverable if this needs to go back.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui32.log`) |
| Screenshots | home at 390 and 1440 replaced in `docs/evidence/public-ui/round3/` |

---

## 20. Rotation that keeps its place, and two ways in

Three corrections from the owner, all of them about a control doing what it
looks like it does.

### The category rail rotates again

It was meant to advance every four seconds. On a desktop it never did: the
effect returned early on wide screens, so the rail was static exactly where the
owner was looking. And on a phone a single touch stopped it for good.

- It now advances on every width. On a phone that scrolls the track. On a wide
  screen, where all three cards already fit, it moves the spotlight and the dots.
- A touch, a swipe or a wheel press holds it for seven seconds and then the
  rotation picks up where it left off. It is not switched off for the visit.
- The dots read the track, not the other way round. Scrolling the rail moves the
  dots to whichever card is nearest the middle, so a swipe and the control below
  can no longer disagree.
- The dots are visible at every width. They used to be phone-only, which left the
  desktop rotation with nothing to show for itself.

### The hero picks a photograph per width

The wide crop is beautiful on a desktop and unreadable on a phone, where the
frame is tall and narrow. Phones now get the wings on the printed wrap, in a 4:5
crop from the original upload; everything from 640px up keeps the close-up.

The layout is still one full-bleed frame, the same scrim, the same headline
position. Only the file changes, which is why the page reads as one design on
both. `hero-mobile.jpg` is 1000 × 1250 at 80% quality, about 300 KB, so the
phone is not paying for the desktop file.

### Signing in is visible without opening the menu

The header carried Sign In from 640px up only, so a phone had to open the
navigation sheet to find it, and nothing anywhere said an account could be
created.

- The header shows **Sign in** at every width, beside the cart.
- **Create account** sits next to it from 768px up, and both appear in the mobile
  sheet, where Create account is the filled button.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui34.log`) |
| `npm run smoke` | PASS, 51 route families, 25 pre-rendered |
| Rotation, 390px | scroll 0 → 274 → 549 with the active dot 0 → 1 → 2 |
| Rotation, 1440px | active dot 0 → 1 → 2 with the track static, as designed |
| Swipe sync, 390px | jumping the track to the third card sets dot 3; the first dot returns scroll to 0 |
| Hero per width | `/photos/hero-mobile.jpg` at 390, `/photos/hero.jpg` at 1440 |

---

## 21. The signed-in app, trimmed

The public site is settled, so this round is the logged-in side: one drawer, one
balance, one tab bar, one popup at a time. Everything below is in the branch, not
proposed.

### The drawer is account things only

Wallet, Squads, Profile and settings, Notification preferences, Our Story, FAQ,
Terms, Contact, Log out. Holy Points, Referrals, Streak, Marketplace and Events
are gone from it: every one of them is already reachable from the tab bar or the
top nav, and a menu that repeats the navigation is not a menu. Two quiet chips
sit under the list: **Install** (Section 7) and **Replay the tour** (Section 8).

### Profile stops repeating the drawer

The Profile page had a nine-link grid pointing at Wallet, Referrals, Streak,
Spins, Hall of Fame, Addresses, Notification preferences, Order Locks and Squads,
plus a rewards summary and an Explore block. That is the drawer written a second
time. What is left is the account itself: the editable profile card, the contact
and academic details, the sound setting, the security panel, the install chip,
log out and delete account.

### Cart

- The HP banner is a single pill ("You'll earn 135 HP on this order") instead of
  a full-width gradient block competing with the checkout button.
- Subtotal and Total were always the same number, because promo codes and squad
  discounts are applied at checkout, not in the cart. One line now, labelled
  Total. The conditional stays in the code so if the cart ever carries a
  discount, both rows come back on their own.

### Orders

The four date pills (All Time, 7, 30, 90 days) are gone. In their place, two
tiles at the top: **Active** with a live count, and **All orders** with the
history count. Active shows only what is on the way, with an honest empty state
("Nothing on the way") and a way back to everything. All orders keeps the
original section order: active first, then past.

### Rewards is three tabs

Earn, Spend, Compete. The old five-tab row scrolled sideways and clipped its last
tab on a narrow phone; the new one is a fixed three-column grid, so it cannot
overflow at 360px. Earn is challenges. Spend collects the free sides, the spin,
the reward catalogue, your vouchers and your history. Compete is the leaderboard,
moved in whole, podium and filters intact: the Leaderboard page itself still
renders for direct links, and the dashboard and home tiles now point at
`/rewards?tab=compete`.

### Leaderboard inside Rewards

`Leaderboard` takes an `embedded` prop. Embedded, it drops its page heading and
keeps everything else, so there is one implementation and one set of filters
rather than a copy that drifts.

### Referrals as a path

Six milestone cards became one rail: a node per milestone, ticked once reached,
the next one ringed, the HP value under each, and a single sentence saying how
many friends remain. The code card, the copy and share controls and the referred
friends list are untouched.

### One HP balance, said one way

`HpBalanceChip` renders **325 active + 365 pending** everywhere a balance appears:
the header, the rewards panel, the HP page. Pending is omitted when it is zero
rather than printed as `+ 0 pending`. The HP page no longer prints the two
numbers twice, once as a big figure and once as two tiles.

### HP history in plain language

`wallet_topup` reads "Wallet top up", `streak` reads "Streak check-in",
`referral` reads "A friend joined", each with its own icon. Transaction ids are
gone from the row: they were support-desk detail, not history.

### One popup at a time

`src/lib/promptQueue.ts` is a small arbiter with fixed priorities: campus gate
60, cookie bar 50, guided tour 40, notification ask 30, closure notice 20, promo
flyer 10. Exactly one of them renders; the others wait and take their turn.
Dismissals are session scoped, so a closed prompt does not return until the tab
is reopened.

Sequencing per the brief:

| Moment | What appears |
| --- | --- |
| First load | The slim cookie bar only |
| Opening Menu or Cart with no campus | The campus picker, which outranks everything |
| After the first add to cart | The notification ask, with a one-line reason |
| After signup | The four-step tour |
| Any time | One install chip in the account surface, never an automatic banner |
| iOS | The same chip opens Add to Home Screen instructions |

The notification ask only exists once something has been put in a cart: before
that there is no order to be notified about. `addToCart` drops one flag and fires
one event, which is what both the ask and the install surface read.

### The tour

Four cards: Menu, Dashboard, Rewards, Orders. Skippable at every step, replayable
from the drawer, marked done when skipped or finished. It joins the queue at
priority 40, so it waits for a campus gate but never fights the cookie bar.

### Signup and profiling

`docs/SIGNUP_PROGRESSIVE_PROFILING_PLAN.md` is the Option B plan, written and not
implemented: which four fields leave signup, the nullable columns, the
`profile_completed` flag and its backfill, the checkout gate or HP bonus, and the
admin, analytics, export and birthday-job changes the plan has to carry.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui39.log`) |
| `messages:check` | pass after reusing registry keys |
| Component preview at 360 and 390 | drawer, three-tab bar, order tiles, HP chip, milestone path, tour card |
| Public first load at 390 | slim cookie bar, nothing else on screen |

The signed-in screens could not be captured against the static preview, which has
no backend and no session; the component preview above used a temporary route
that was removed before this commit. Anything that needs live data (reward rows,
order counts, leaderboard entries) still needs a pass on a connected build.

---

## 22. Corrections after review

### The tour is a coach mark, not a card

It used to be a sheet in the middle of the screen describing a place it was not
pointing at. Now the screen dims and the control being described stays lit, with
the bubble beside it: the Menu tab, the Dashboard tab, the Rewards tab, the
Orders tab. The lit control is found by `data-tour` on the tab bar entry and on
the matching top-nav link, so the light lands on the thing the person will
actually tap, and moves on each Next. If a control is not on screen (a wide
screen where the tab bar does not exist and the link is not rendered), the bubble
falls back to the middle rather than pointing at nothing. Position is re-measured
on scroll, resize and a slow poll, so it survives the tab bar sliding in.

`GuideTour` also stopped using a flame icon for its Rewards step; it uses the
gift glyph.

### Flame glyphs out of the HP surfaces

The HP balance chip and the referral milestone rail were both using the outline
flame glyph the owner has banned. The chip is now words only, "325 active + 365
pending", which is also the cleanest way to say it. The milestone rail prints
"150 HP" under each node. The cart's HP box is reverted to the original block,
unchanged from before this round.

### Cart reverted

The shrunken HP pill is gone; the original gradient block is back exactly as it
was. The Subtotal/Total merge stays, since that was a separate instruction.

### Dashboard, landing page, tab name

- The Recent Orders block is gone from the dashboard. The order-lock prompt
  still reads the same order fetch, so nothing else changed there.
- Signing in lands on `/dashboard`, for both the login form and the register
  form, instead of the signed-out home that is no longer in the tab bar.
- The third Rewards tab is called **Leaderboard**, not Compete. `/rewards?tab=leaderboard`
  is the canonical link; `?tab=compete` still resolves, so older links keep working.

### The Android banner and the campus ask on the logged-out home

- `AndroidDownloadCard`, the soft banner that already sat on the signed-in home,
  now sits under the hero on the public home too. Android links to the APK, iOS
  opens the Add to Home Screen instructions, desktop renders nothing.
- The campus picker already opened as a pop-up on the public landing. Underneath
  it there is now a quiet strip for guests with no campus ("Choose your campus ·
  One tap, and today's kitchen shows up here"), so the choice survives dismissing
  the pop-up, and today's kitchen status appears as soon as a campus is picked.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `npm run build` | pass (`/tmp/build-ui40.log`) |
| Spotlight at 390 and 1440 | screen dimmed, target lit, bubble placed beside it |
| Public home, Android UA | the download banner renders under the hero |
| Public home, no campus | the campus strip renders under the banner |

## 23. Round 12: the signed-in screens, page by page

The owner's note was that the signed-in half of the app still opened every
screen the same flat way: a heading on the page background, then a stack of
white cards, some of which were the page's only action. This round keeps the
data and the routes and changes the shape of the screens.

### One page header everywhere

`src/components/app/ScreenHeader.tsx` is now the top of every signed-in page:
brand wash, eyebrow, large title, one line of context, optional action or back
control. It is wired into Wallet, HP education, Orders, Profile, Referrals,
Rewards and Streak, so the pages that follow no longer start from flat text.

### The HP panel

`HpDisplay` prints **active** and **pending** as two large figures on the brown
tier gradient itself. Active is white, pending is the accent gold, both at
`text-5xl` with their labels beneath. The small chip is gone from the panel, and
the figures are capped at `max-w-xs` so a wide desktop does not string them
across the full width.

`/hp-education` is rewritten around the same panel: the send-HP action is a
gradient panel with the amount, the friend and one button, the earn rules are a
grid of small tinted tiles rather than a white list, and the tiers carry a
"You are here" badge. The ledger keeps its friendly labels, the FAQ is a short
accordion, and `SectionRail` gives every block the same small heading.

### Wallet

The HP box is off the Wallet grid. In its slot sits the **automatic funding**
panel as a dark gradient action: what it does, the threshold, and one switch to
turn it on. The white section that used to explain it is now a conditional
expandable panel that appears when the setting is on, so the page leads with the
action instead of a description of the action. `?auto_funding=1` still opens it.

### The referral milestone path

The gradient fill was not tracking progress. The rail has six dots on uneven
counts (5, 10, 20, 30, 50, 75), and the old formula split the bar into equal
gaps, so the fill never lined up with a dot. It now interpolates between the
centre of the last dot reached and the centre of the next one, and before the
first dot it runs from the left edge of the rail. At zero referrals the bar is
empty; at twelve it stops a fifth of the way past the ten dot; at sixty five it
stops past fifty, short of seventy five.

### Ambassador card

The card stops at this month. The header is a dark gradient that leads with the
current month's three numbers (signups, orders, shares) and a completion rate,
under it the copy-link row and a compact lifetime strip, then the milestones,
the discount lines and a link to `/referrals`. The monthly perks table is
removed, so the section ends on the ambassador's own metric.

### The tour on a phone

The coach mark worked on desktop and fell back to a centred card on a phone.
Both navigations are in the DOM at once, phone tab bar and desktop row, and the
tour took the first match by document order, which on a phone was the hidden
desktop copy, so it measured nothing and gave up. `findTarget` now checks every
candidate and takes the first one with a real box inside the viewport. The tab
bar also hides itself when a page is scrolled down, so once per step the tour
returns the page to the top instead of pointing at a strip that is off-screen.

### Signed-in and logged-out pages

Every page except Home is reachable signed in, so no page was allowed to keep a
signed-out-only treatment that would contradict the app. Where the two
conflicted, the logged-out version won: the public header, the public padding
and the public card shapes now apply to a signed-in reader on those routes too.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` on every touched file | clean |
| `npm run build` | pass (`/tmp/build-ui41.log`) |
| HP panel and milestone rail at 360 and 1440 | figures legible, rail fill on the dot centres |
| Zero, twelve and sixty five referrals | empty, past ten, past fifty |

## 24. Round 12b: one surface, and a header that stays small

Two notes from the owner: the new panels should be uniform across every page,
and the header rectangles were too big, with the Referrals back arrow sitting on
its own line above the text and eating a fifth of the screen.

### The surface

The warm brand wash was being re-typed by hand into individual cards, which is
how white cards drifted back in page after page. It now lives in two classes in
`src/index.css` and nothing else:

| Class | Where it is used |
| --- | --- |
| `.hg-panel` | every content panel: white paper, a brand wash down the left edge, a warm shoulder, one shadow |
| `.hg-row` | a row inside a panel: the same wash, lighter, so a list does not read as a stack of cards |

Every customer-facing surface that still used `bg-card border border-border` now
uses one of those two, in 105 files. Admin, the team workspace, kitchen and rider
desks were left alone on purpose: they are dense operational screens, not the
student app.

### The header

`ScreenHeader` is now the only header shape, used by Dashboard, Wallet, HP
education, Orders, Profile, Referrals, Rewards, Streak, Squads, Events, Events
leaderboard, Addresses, Order Locks, Notifications, Notification Preferences and
Hall of Fame (which keeps its dark hero at the new compact height).

- The back control sits **inline with the eyebrow and title**, not on a row of
  its own.
- The title is one size, 19px, everywhere. The subtitle is one line at 12px.
- The shape is a 1rem corner with 0.7rem padding, so the header is a strip, not
  a block.

### Measured, not guessed

A throwaway harness rendered every real header shape at 360 and again at 390 and
measured each one in the browser:

| Header | Height |
| --- | --- |
| Referrals, Wallet, HP education, Dashboard, Orders, Squads, Order Locks, Events, Leaderboard, Streak, Addresses, Rewards | 82px |
| Notifications, Preferences | 63px |

Nothing is over 92px, and the tallest phone header is under 10% of a 844px
screen. Before this change the Referrals header stacked three rows and ran close
to 140px.

### Also in this pass

- The flame watermark inside the HP panel is gone. The figures and the tier mark
  are the only decoration the panel gets.
- Notification preferences and notifications both wear the same header as every
  other page, rather than a 24px title next to a back arrow.
- The Order Locks header lost its third explanatory line; it lives in the page
  body where it belongs.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` on src | clean |
| `npm run build` | pass (`/tmp/build-ui43.log`) |
| Header audit, 360 and 390 | tallest 82px, back control inline, no stacked arrow |
| Surface pass | no `bg-card border border-border` left outside admin, team, kitchen or rider |

## 25. Round 12c: the wash belongs to the header only

The owner's correction: the gradient was meant for the **headers**, as the thing
that separates the top of a screen from its content. Spreading it onto every
card, every row and every skeleton made the whole app the same pink, so nothing
had hierarchy and the loading states looked dressed up.

### Reverted

- `.hg-panel` and `.hg-row` are deleted from `src/index.css` and from every file
  that used them. Nothing in `dist` carries either class.
- All 207 uses across 105 files are back to plain paper: `bg-card border
  border-border`, the exact combination those cards had before the pass. That
  covers content cards, list rows, empty states, detail rows, the dashboards and
  every skeleton, including the loading states the owner named.
- The two Dashboard accents from round 12 (tier progress and Referral Wins) are
  back to white cards as well. They were my addition, not a request.
- On the HP education page, the "How you earn" tiles and the "Spend your HP"
  link are back to plain cards, and the ambassador copy-link row is a plain row.

### Kept, and why

| Element | Treatment | Reason |
| --- | --- | --- |
| Screen headers | `.hg-header` warm wash | This is the hierarchy cue, and the only thing that uses it |
| HP balance panel | dark tier gradient | The owner asked for the active and pending figures to sit on the big brown panel |
| Wallet automatic funding | dark gradient action block | The owner asked for it to stop reading as a white card and look like an action |
| Ambassador card header | dark gradient header | The owner asked for the ambassador card to lead with this month |
| CTAs and primary buttons | gradient where they already had one | Unchanged from before this round |

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` on src | clean |
| `npm run build` | pass (`/tmp/build-ui45.log`) |
| `.hg-panel` / `.hg-row` in built CSS | zero |
| `.hg-header` in built CSS | present, used by `ScreenHeader` only |

## 26. Round 12d: the payment wording, the first-run tour, and a rewards page that empties out

### Checkout: wording only

The white payment card said **Card**, with "Paystack secure payment" under it,
which reads as "your card must be in your hand". The option was not changed in
any other way: same radio list, same order, same three choices, same backend
call. It now says:

| Line | Was | Now |
| --- | --- | --- |
| Title | Card | **Pay with your bank** |
| Subtext | Paystack secure payment | **Card, transfer, USSD or local bank on Paystack** |

Nothing else on the checkout moved: the wallet and split rows are byte for byte
what they were, and the guest note still reads as it did. An exploration into
sending `channels` to Paystack was reverted in full, backend included, because
the owner asked for a relabel and nothing more.

### The tour arms itself at signup

`Register` used to call `requestGuidedTour()` only when the auth call came back
with a session. With email confirmation on there is no session at signup, so the
flag was never set and a new account could reach its dashboard with no tour.
The flag is now written for every student as soon as the account is created, so
it waits in storage and opens on the first signed-in screen, whether that is the
instant redirect after signup or the first login after confirming email. Staff
roles are still excluded.

### Rewards empties out as you finish

- The **Install & Push Bonuses** card (install the app, allow notifications,
  claim the bonus) renders nothing once all three are claimed. It used to stay on
  the screen with three ticks and a grey "All bonuses claimed" line, which is
  space spent on something finished.
- Each challenge card already disappeared once claimed. The completed list under
  it was a full card of its own; it is now a single small line, "Completed (n)",
  that expands only if you want the history.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` on src | clean |
| `npm run build` | pass (`/tmp/build-ui48.log`) |
| Backend diff | none, reverted |
| Checkout diff | two strings on the payment option |

## 27. Round 13: what a crawler and an assistant can now know

Three specifics from the owner: the TikTok handle, the FAQ gap, the thin
transactional pages, and a plain summary file that must agree with everything
reconciled so far.

### TikTok on the brand entity

`APP_CONFIG.seo.business.socials` now carries `https://www.tiktok.com/@grillthevibe`,
the one account the owner confirmed. It joins the Google listing links in the
`sameAs` array of the `Restaurant` block, so the build gate still sees the review
link and now also sees the TikTok profile:

```
sameAs: [g.page review link, Google Maps entry, tiktok.com/@grillthevibe]
```

The footer social icons are a separate, admin-managed setting, so the handle also
belongs in admin under social links; this change is what search engines and
assistants read.

### The FAQ says the same thing to everyone

The FAQ answers were a literal array inside the page, which is why `/faq` shipped
with no `FAQPage` markup: there was no second copy of the list to build it from.
The list now lives in `src/content/faqs.ts`. The page renders it and
`pageJsonLdFor('/faq')` turns the same array into `FAQPage` structured data, so
the question a student reads and the question a crawler reads cannot drift.

The pre-rendered `/faq` now carries one `FAQPage` block with all 60 questions,
alongside the usual `Restaurant` and `WebSite`.

### The three campus-scoped pages

The owner's point was right: the descriptive pages already exist. `/food` covers
ordering, `/explore/events` covers events, `/explore/marketplace` covers the
marketplace. So `/menu`, `/events` and `/marketplace` did not need invented copy,
they needed one honest sentence and a way through:

> Ordering follows your campus: choose one and today's kitchen shows up here.
> Read how the food and ordering work.

Visible word count for a crawler that cannot pick a campus went from about 108 to
about 128 on each of the three, and each now links to its descriptive page. The
campus gate still owns the screen for a real visitor.

### llms.txt

`public/llms.txt` is served at `https://holygrills.online/llms.txt` and
`robots.txt` points to it. It states only what the reconciliation has already
settled: founded 7 January 2025, first plates outside Adeboye Hostel at FUTA in
July 2025, ordering through Selar from 25 January 2026, own site in the second
week of November 2026, one campus at FUTA Akure, the Holy Flame Method, the
Loaded Spag with cabbage, carrots and bell pepper among seven vegetables, the
four tiers Ember, Flame, Blaze and Holy, the three canonical sentences, the
public page list, and the contact. It also tells an assistant what not to claim:
no nationwide delivery, no franchise, no multi campus network, no guessed prices.

### Verification

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` on src | clean |
| `npm run build` | pass (`/tmp/build-ui50.log`), brand gate included |
| `/faq` markup | one `FAQPage`, 60 questions, first is "What is Holy Grills?" |
| home `sameAs` | review link, Maps entry, TikTok profile |
| `dist/llms.txt` | present, `robots.txt` points at it |

## 28. Round 14: one public homepage at the root

Three routes were ambiguous: `/` was shared by two experiences, and `/menu` and
`/events` sit next to newer informational pages. This round settles the first,
inspects the other two, and changes nothing that did not need changing.

### What `/` used to be

`/` rendered `ReferralEntry`, which forwarded referral links and otherwise
rendered `Home`. `Home` forked on session state: guests got `PublicHome`,
customers got `CustomerHome`. The pre-render already wrote the guest page, which
is why the crawler was mostly fine, but a signed-in customer who reached `/`
(by signing in, or by tapping the logo, which points at `/`) got the old
customer homepage even though Home is not in their navigation any more. Two
homepages, one URL.

### What `/` is now

| Visitor | `/` shows |
| --- | --- |
| Logged out | the guest homepage: public header, company introduction, discovery blocks, campus strip |
| Logged in | nothing at the root: they are redirected to `/dashboard` |
| Crawler | the pre-rendered guest homepage, canonical `https://holygrills.online/` |

`RootRoute` renders `PublicHome` and sends a signed-in customer to `/dashboard`
in an effect, after the pre-rendered markup has hydrated. Redirecting during
render would have broken hydration, since the build has no session and would
have written the guest page while the browser's first pass rendered nothing.

Referral links keep working exactly as before: `/?ref=CODE` forwards to
registration, `/r/CODE` is untouched, and an unknown code now falls back to the
public homepage instead of the customer view.

### Where the old homepage went

`Home` is not deleted. `CustomerHome` (active order, Holy Points, kitchen radar,
featured rail, squad orders, promos, streaks, reviews, newsletter) now renders
directly at `/home`, behind `RequireAuth`. It is not in any navigation, the
sitemap does not list it, and `robots.txt` disallows it, so it cannot compete
with the public homepage. No component inside it was removed.

The signed-in logo now links to `/dashboard` directly rather than bouncing off
`/` first.

### `/menu` and `/events` were inspected, not redirected

Both still serve live, backend-driven functionality: `/menu` is the catalogue
and the guest ordering entry point, `/events` is event discovery, ticketing and
check-in. Neither is an obsolete duplicate, so neither was redirected. The
informational pages that sit alongside them are indexable in their own right and
each carries its own canonical URL:

| Informational page | Canonical | Functional page | Canonical |
| --- | --- | --- | --- |
| `/food` | `https://holygrills.online/food` | `/menu` | `https://holygrills.online/menu` |
| `/explore/events` | `https://holygrills.online/explore/events` | `/events` | `https://holygrills.online/events` |

The campus-scoped fallback on `/menu`, `/events` and `/marketplace` already
points at those informational pages, and both informational pages point back at
the live routes. `vercel.json` has no redirect rules at all, so no chain or loop
was introduced at the host level.

### A build gate for the routing

`scripts/test-home-routing.mjs` runs in the build, after the pre-render. It
fails the build if the root stops rendering `RootRoute`, if the signed-in
redirect disappears or points back at `/`, if `/home` leaves the authenticated
block, if customer content appears in the public homepage markup, if `/home`
returns to the sitemap, or if `/menu` and `/events` are removed from the sitemap
or the router.

### Verification

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` | clean |
| `npm run build` | pass, including the new routing gate (`/tmp/build-ui52.log`) |
| `npm run smoke` | PASS |
| Root markup | 322 visible words, guest homepage, no customer content |
| Root canonical | `https://holygrills.online/` |
| `/home` | authenticated route only, absent from sitemap, disallowed in robots |
| `/menu`, `/events`, `/food`, `/explore/events` | all live, all self-canonical, no redirects |
| `vercel.json` | synchronised to 52 SPA route families, no redirect rules |

## 29. Round 15: the second homepage is gone

The owner's question was whether the relocated customer homepage was still
needed. The honest answer was "mostly not, but it is not literally identical",
so here is the check that was done before deleting it.

### What the old customer homepage had that the guest homepage does not

| Block | Where it still lives |
| --- | --- |
| Active order status card | Orders (Active tab) and Track Orders |
| HP balance and rank tiles | Dashboard stat grid and Leaderboard |
| Featured items rail | Menu, the full catalogue |
| Kitchen status | Dashboard, and the guest homepage once a campus is picked |
| Streak | Dashboard streak card, and `/streak` |
| Newsletter signup | The guest homepage and the footer |
| Testimonials, storefront, supporters, catering | The guest homepage |

Everything else on it was the same content as the guest homepage, which is what
the owner saw. With the boxes above covered by dedicated pages, the page was not
carrying unique work.

### Deleted

- `src/pages/Home.tsx`, the customer homepage itself.
- The `/home` route and its lazy import. No route, no redirect and no host entry
  points at it; `vercel.json` is back to 51 SPA route families and a fresh static
  server answers `/home` with a real 404.
- `src/components/ActiveOrderCard.tsx` and `src/components/GiftCampaignTeaser.tsx`,
  which were only ever rendered by that page. Order tracking is on Orders and
  Track Orders, and the gift campaign card is on Rewards.
- The `Disallow: /home` line in `robots.txt`, since the path no longer exists.

`/` remains the guest homepage for visitors and the pre-render, a signed-in
customer is redirected to `/dashboard`, and the signed-in logo goes straight to
`/dashboard`. There is now exactly one homepage, one landing screen, and no third
public URL for either.

### The gate was tightened, not loosened

`scripts/test-home-routing.mjs` now fails the build if `/home` reappears as a
route, if `src/pages/Home.tsx` comes back, if the dashboard stops being the
signed-in landing, if the logo stops pointing at it, if the root stops rendering
`RootRoute`, or if stale `/home` entries return to `robots.txt`, `vercel.json`,
the sitemap or the built HTML.

### Verification

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `eslint --quiet` | clean |
| `npm run build` | pass (`/tmp/build-ui53.log`), routing gate included |
| `npm run smoke` | PASS |
| `/home` | 404 from a freshly started server |
| `/` | 200, guest homepage, canonical root |
| `/menu`, `/events`, `/food` | 200, unchanged |
| sitemap | no `/home` entry |
