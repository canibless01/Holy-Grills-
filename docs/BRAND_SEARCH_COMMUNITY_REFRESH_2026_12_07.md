# Community messaging and search refresh — 7 December 2026

The existing Our Story, FAQ, route metadata, business/site structured data and
XML sitemap are reused. No extra homepage text block or duplicate SEO landing
page is added. Public copy now gives more weight to friendship, campus events,
shared experiences, student opportunities and an evolving menu. The FAQ no
longer defines the brand through chicken/chips or says there is no physical
restaurant service. Location/service details remain with the existing FUTA
contact channel; no street address or unconfirmed menu availability is invented.

## Public search pages

- [Home](https://holygrills.online/)
- [Our Story](https://holygrills.online/our-story)
- [FAQ](https://holygrills.online/faq)
- [Menu](https://holygrills.online/menu)
- [Campus events](https://holygrills.online/events)
- [XML sitemap](https://holygrills.online/sitemap.xml)

The production build now generates the existing `/sitemap.xml` from the same
canonical public-route metadata as the pre-rendered HTML. It retains the seven
previously advertised routes, avoids private/customer/order URLs, and supplies
actual content-edit dates for the changed pages. Rebuilding an APK does not
invent a newer last-modified date. The stale manually maintained public XML was
removed so it cannot drift from the generated production file. robots.txt still
advertises the same sitemap URL. The linked Google Business identity, map and
review URL stay consistent with the existing business entity.

These are crawlable page/metadata updates, not proof Google has recrawled them.
No Google Search Console connection is available here. In the owner's verified
property, submit `https://holygrills.online/sitemap.xml` under Sitemaps, then use
URL Inspection → Request indexing for Home, Our Story, FAQ and Menu if a quicker
recrawl is needed. Google chooses crawl timing, snippets and rankings. No promise
of a search-suggestion position or local-search rank is made.

Suggested matching Google Business Profile description (for its separate owner
editor, not automatically applied by a website deployment):

> Holy Grills is a student-built food and campus community brand at FUTA, Akure. Discover our signature Loaded Spag—spaghetti with beef, plantain and seven different veggies, including cabbage, carrots and bell pepper—alongside flame-grilled favourites. Food brings our people together; campus events, shared experiences and student opportunities keep the connection growing. Bring your people. We bring the fire. Faith. Love. Energy. Flavor.

## Recurring campaign

The active FUTA cycle was edited through its existing revision-checked RPC,
preserving campaign identity, start date, activation, images and the configured
09:00/15:00 WAT times. Sixteen of the 28 messages changed; five feature Loaded Spag as available now, six link to Events,
three to Dashboard and the rest keep Menu destinations. Existing operating-day,
cutoff, opt-in, daily/slot receipt and immutable retry rules remain intact.
The live configuration is revision 3. No enqueue/send function or test campaign
was run. New-campus defaults carry the same copy but remain paused by default.

Loaded Spag is promoted as available now, as explicitly confirmed by the owner.
Its signature description names spaghetti, beef, plantain and seven different
veggies, including cabbage, carrots and bell pepper. Five selected cycle slots
feature the dish; the other messages retain the wider food/community balance.
There is no coming-soon/draft qualification in published copy, no unsupported
market-wide exclusivity claim, and no invented price or catalogue change.
Other proposed Spag variations are not advertised. Our Story, FAQ and business
structured data include Loaded Spag consistently.

## Launch-date ordering inspection

Current Menu administration already has per-campus **Available from/until (Lagos
time)** controls. They are daily clock-time limits, not calendar launch dates.
The existing order scheduler schedules orders/windows; it does not enforce an
individual menu item's first preparation date. A true launch preorder needs an
explicit item launch date, customer-visible date confirmation and quote/admission
checks that resolve the whole cart to a valid preparation/delivery window. Mixed
carts must not send a future-launch meal to today's kitchen. That shared commerce
change is left for its dedicated fulfilment workstream; no partial launch-date
field or checkout change was introduced here.

## Verification

The campaign tests validate all 28 steps, personalisation, allowed destinations,
operating rules, delivery idempotency and the revised community/signature-dish mix; 34 pass. The complete backend suite before the final copy-only adjustment passed 2,572 tests.
Frontend typecheck, lint, the complete client/SSR/prerender build and brand
publication checks pass. The generated XML is checked against public canonical
routes, excludes sensitive destinations and keeps business identity identical in
browser/static markup. Actual Google recrawl and future device receipt are
distinct from this automated and configuration evidence.

## One brand result: `/food` stops competing with the homepage

The root `/` carries the brand search result. `/food` repeated enough of the same
title, description and dish copy that it could rank beside the homepage, so a brand
search had two entries to choose from. `/food` now renders with `robots: noindex,
follow`, still serves the menu and how-it-works screen to anyone who lands on it,
keeps every internal link that points at it, and is left out of `sitemap.xml`.

The homepage keeps `index, follow` and stays the single canonical entry. Route
metadata owns the rule (`noindex` on the `/food` entry, `publicSitemap()` skipping
noindex routes), the SEO hook and the pre-renderer both write the tag, and
`test:brand-publication` and `test:home-routing` fail the build if `/food` returns
to the sitemap or loses the tag. Search Console and Bing need a resubmitted sitemap
after this deploy; that is a console step, not a code one.
