# Holy Grills UI revamp: phased implementation

This is a working plan, not permission to remove unmentioned features. Preserve existing functionality, admin-controlled content and campus, staff and accessibility requirements throughout. Validate each phase on small screens and desktop, including logged-out, logged-in and native app states.

## Decisions and guardrails

- Signup: Option A, a multi-step form collecting the current required data before account creation. No schema changes are assumed; check actual validation and integrations before implementation.
- No fixed display caps on admin-configured collections. Use scrollable collections and a route to see all, retaining access to every item.
- Keep existing links working when moving content; redirect the old Dashboard URL to Home only when the replacement is ready.
- Do not infer behavior for the unreviewed marketplace, squads, spin, Hall of Fame, notification preferences, order locks, desktop, admin or staff screens. Audit their dependencies before changing them.

## Phases

1. **Interruptions and install:** make cookie consent compact, make installation user-initiated and compact, then coordinate campus, cookie, kitchen and notification prompts. Trigger notification education after a successful cart addition or order, not on a timer. Preserve explicit consent, guest-to-account push adoption, native support and campus-scoped data safety. Test overlapping prompts, dismissals, iOS, Android and returning sessions.
2. **Shared visual language:** introduce semantic brand colour roles and compact, accessible status components using actual HP, wallet and streak data. Verify active vs pending HP across the relevant API responses.
3. **Home and navigation:** map current routes and admin content first; unify logged-in Home and Dashboard without losing capabilities. Add matching five-item mobile/desktop navigation and Discover sub-tabs; preserve old links. Validate any number of configured items and active-order states.
4. **Rewards and account:** consolidate Rewards into three compact tabs (Rewards, Earn HP, Activity), keep redemption and HP history discoverable, and expose less-used destinations through the account drawer while preserving direct links and functionality.
5. **Ordering:** compact Menu and Cart, add inline required-choice guidance, a sticky item action, checkout sections and an active-orders filter. Keep pricing, availability, perks and all existing validations authoritative on the backend.
6. **Guided tour:** implement a skippable, replayable four-step tour after successful signup; coordinate it with other prompts.
7. **Signup:** implement Option A using the existing submission contract, retaining validation and all required fields, agreements and referral handling; test navigating back and failed submissions. (Implemented as three pre-account steps; browser tests remain.)
8. **Polish:** refine the remaining reviewed screens and add lightweight, reduced-motion-aware animation. Confirm copy and empty states against live data.

## Progress

- Added a five-destination Home, Menu, Discover, Orders and Rewards primary navigation on mobile and desktop. Discover nests Events and Marketplace; the legacy standalone paths remain intact and route sync was run.
- Added Dashboard and Leaderboard to the account drawer, restoring access after removing them from primary navigation.
- Consolidated Rewards navigation to Rewards, Earn HP and Activity tabs. The Rewards tab retains the prior overview and redemption sections; Activity retains redeemed items and HP unlock/spin history. Legacy `tab=challenges`, `tab=redeemed`, and `tab=history` query links map into the new tabs.
- Signup Option A is implemented as three pre-account steps using the existing submission contract and existing fields.
- Frontend typecheck and production client build pass after these changes. The repository's complete `npm run build` suite passed, including client/SSR builds, prerender, routing, PWA, push, storefront SSR and team tests. Focused ESLint for the touched UI modules passes. Static dev-server smoke requests returned HTTP 200 for `/`, `/menu`, `/discover/events`, `/discover/marketplace`, `/dashboard`, `/rewards` and `/register`. Full browser/mobile/native validation has not been run.
- Added an authenticated four-step welcome tour on first Home visit after signup when the registration response exposes a user id; it is skippable and replayable from the account drawer. If registration requires a later manual login (no session), this first-visit launch is not automatically queued.
- Logged-in Home now includes the existing Dashboard account overview (streak calendar, tier progress, wallet/HP metrics, order locks and other account actions); `/dashboard` redirects to Home, and the account-menu Dashboard entry remains a working shortcut. The overview is lazy-loaded so public Home does not eagerly pull the account dashboard code.
- **Still outstanding:** detailed menu/cart/checkout and unreviewed admin/staff screen design review; browser/mobile/native E2E validation (Playwright and Chromium are not installed here); and validating this change against authenticated production-like API data. No database/API changes were made.

## Initial progress

- Compact cookie consent retains both consent choices and the privacy link.
- Removed the automatic install banner; the existing Profile action and Home install entry remain available on demand. The Home entry is now compact, retaining the Android release check and iOS instructions.
- Removed the Home fallback's eight-item client-side cap; the backend response remains authoritative.
- The landing page no longer automatically opens the campus picker; scoped routes still require it. A compact Home link explains how to see the campus menu.
- Web and native notification suggestions become eligible after a successful cart addition, retain explicit opt-in, and respect a session dismissal. Existing guest-consent adoption remains in place. The consent bar is hidden while the campus gate is open; the kitchen-closed dialog waits for consent and other marked dialogs.
- Home's closed-kitchen details are now opened from the status card rather than automatically. The dialog retains scheduling and Sunday-specific messaging, and shows the backend's next opening time and date when available. The separate Sunday notice on other pages remains automatic.
- Admin-configured promotional flyers wait for consent and campus selection; dismissing a flyer suppresses that flyer for the session even if its revision changes. Automatic flyer, kitchen and push prompts share an exclusive claim so they wait for one another; marked dialogs are also checked before opening.
- A verified paid, non-cancelled order on the confirmation page or card-payment return also makes notification education eligible.
- **Still to verify and complete:** end-to-end mobile/native testing and coordination with every other modal or banner, including manual install and other user-initiated flows. Not every existing modal participates in the shared claim, so this is not yet a site-wide interruption queue.
