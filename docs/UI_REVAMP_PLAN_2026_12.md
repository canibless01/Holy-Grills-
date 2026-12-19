# Holy Grills UI revamp: phased implementation

This is a working plan, not permission to remove unmentioned features. Preserve existing functionality, admin-controlled content and campus, staff and accessibility requirements throughout. Validate each phase on small screens and desktop, including logged-out, logged-in and native app states.

## Decisions and guardrails

- Signup: Option A, a multi-step form collecting the current required data before account creation. No schema changes are assumed; check actual validation and integrations before implementation.
- No fixed display caps on admin-configured collections. Use scrollable collections and a route to see all, retaining access to every item.
- Keep existing links working when moving content; redirect the old Dashboard URL to Home only when the replacement is ready.
- Do not infer behavior for the unreviewed marketplace, squads, spin, Hall of Fame, notification preferences, order locks, desktop, admin or staff screens. Audit their dependencies before changing them.

## Phases

1. **Interruptions and install — implementation complete, manual platform QA pending:** compact cookie/install entry points, campus gate adjustment, and exclusive coordination for automatic kitchen/promo/push prompts. Notifications are event-triggered (successful cart addition or verified paid order), with explicit opt-in. This is not a universal modal queue; native/browser overlap QA remains.
2. **Shared visual language — implementation/audit complete:** reused the existing semantic brand/status tokens and compact HP, wallet, streak and kitchen summaries; avoided changing balance semantics or API data.
3. **Home and navigation — complete:** integrated the logged-in Dashboard into Home, redirected legacy `/dashboard`, added five-item mobile/desktop navigation and Discover nesting, preserving old paths and unlimited backend-fed collections.
4. **Rewards and account — complete:** three Rewards tabs, preserved features and legacy query entry points, restored Dashboard/Leaderboard and added tour replay in account menu.
5. **Ordering — implementation/audit complete:** preserved live catalogue/availability and backend pricing, existing inline required-choice validation and checkout flows; item action is now sticky above the floating mobile navigation, with desktop layout unchanged. Orders already separates active and past orders; no hard collection caps introduced.
6. **Guided tour — complete:** four steps, skippable/replayable; student signup queues it whether session is immediate or login is deferred.
7. **Signup — complete:** Option A as three pre-account steps using existing payload and validations, with referral and consent fields retained.
8. **Polish — implementation complete for touched surfaces:** compact copy/status patterns and existing lightweight motion preserved. The manual accessibility/reduced-motion and live-copy review still requires browser/device validation.

## Progress

- Added a five-destination Home, Menu, Discover, Orders and Rewards primary navigation on mobile and desktop. Discover nests Events and Marketplace; the legacy standalone paths remain intact and route sync was run.
- Added Dashboard and Leaderboard to the account drawer, restoring access after removing them from primary navigation.
- Consolidated Rewards navigation to Rewards, Earn HP and Activity tabs. The Rewards tab retains the prior overview and redemption sections; Activity retains redeemed items and HP unlock/spin history. Legacy `tab=challenges`, `tab=redeemed`, and `tab=history` query links map into the new tabs.
- Signup Option A is implemented as three pre-account steps using the existing submission contract and existing fields.
- Frontend typecheck, focused ESLint for touched UI modules, and the repository's complete `npm run build` suite passed, including client/SSR builds, prerender, routing, PWA, push, storefront SSR and team tests. Dev-server smoke requests returned HTTP 200 for `/`, `/menu`, `/discover/events`, `/discover/marketplace`, `/dashboard`, `/rewards` and `/register`. `git diff --check` is clean.
- Added an authenticated four-step welcome tour on the first Home visit after successful student signup; it is skippable and replayable from the account drawer. The pending flag is queued for signups requiring a separate login and consumed only after authentication.
- Logged-in Home now includes the existing Dashboard account overview (streak calendar, tier progress, wallet/HP metrics, order locks and other account actions); `/dashboard` redirects to Home, and the account-menu Dashboard entry remains a working shortcut. The overview is lazy-loaded so public Home does not eagerly pull the account dashboard code.
- No database/API changes were made. **Remaining completion gate:** manual browser/mobile/native and authenticated production-like API validation are not available in this sandbox. Automatic interruption claims do not cover every user-initiated modal; documented in Phase 1 rather than represented as fully coordinated. These are QA/environment caveats, not hidden or silently marked as passed.

## Initial progress

- Compact cookie consent retains both consent choices and the privacy link.
- Removed the automatic install banner; the existing Profile action and Home install entry remain available on demand. The Home entry is now compact, retaining the Android release check and iOS instructions.
- Removed the Home fallback's eight-item client-side cap; the backend response remains authoritative.
- The landing page no longer automatically opens the campus picker; scoped routes still require it. A compact Home link explains how to see the campus menu.
- Web and native notification suggestions become eligible after a successful cart addition, retain explicit opt-in, and respect a session dismissal. Existing guest-consent adoption remains in place. The consent bar is hidden while the campus gate is open; the kitchen-closed dialog waits for consent and other marked dialogs.
- Home's closed-kitchen details are now opened from the status card rather than automatically. The dialog retains scheduling and Sunday-specific messaging, and shows the backend's next opening time and date when available. The separate Sunday notice on other pages remains automatic.
- Admin-configured promotional flyers wait for consent and campus selection; dismissing a flyer suppresses that flyer for the session even if its revision changes. Automatic flyer, kitchen and push prompts share an exclusive claim so they wait for one another; marked dialogs are also checked before opening.
- A verified paid, non-cancelled order on the confirmation page or card-payment return also makes notification education eligible.
- **QA caveat:** browser/mobile/native overlap testing and manual install flows were not executable here. Automatic interruption claims cover selected automatic kitchen, promo and push prompts, not every site modal or user-initiated overlay.
