# Search visibility: what the code does and what only you can do

Two halves. The first half is in the repository and ships with a deploy. The
second half needs a browser, an account and a click, so it is written down here
in the order you do it.

Status of each item is at the bottom. Nothing in this file asks you to trust a
screenshot: every claim in the "code" half names the file that enforces it and
the guard that fails the build if it stops being true.

---

## 1. The brand belongs to the homepage

A person who hears about Holy Grills and searches for it should land on the
homepage: food, friends, campus life. They should not land on an ordering page.

That is not achieved by hiding pages. Every public page stays indexable, because
a student searching "grills near FUTA" or "campus events Akure" should find the
page that answers them. What changed is the *title* of every page:

| Page | Title before | Title now |
| --- | --- | --- |
| `/` | Holy Grills: Food, Friends and Campus Life at FUTA, Akure | unchanged |
| `/menu` | Meals, Grills & Sides at FUTA, Akure \| Holy Grills | Meals, Grills & Sides at FUTA, Akure |
| `/events` | Campus Events \| Holy Grills | Campus Events |
| `/our-story` | Holy Grills, Food, Friendship & Campus Connection | Our Story: Food, Friendship & Campus Connection |
| `/about` | About Holy Grills \| Holy Grills | About: Food, Friendship and Campus Life |
| `/contact` | Contact Holy Grills \| Holy Grills | Contact Us |

Only the homepage title carries the brand name. `src/seo/routeMeta.ts` makes the
"{page} | Holy Grills" suffix opt-in (`brandSuffix`), so a new page cannot
accidentally re-compete for the brand by copying the old pattern.

`scripts/test-home-routing.mjs` walks every URL in the built sitemap and fails
the build if any of them repeats "Holy Grills" in its `<title>`. News articles are
exempt: a story about the brand is allowed to say so.

## 2. `/food` stays a live page

`/food` is not deleted, redirected or hidden. It is a real page: pre-rendered,
linked from Explore, in the sitemap, marked `index, follow`, with its own
canonical. A visitor, a crawler and an assistant can all read it. What changed is
only its title, which no longer says "Holy Grills", so the page stops being a
second answer to a brand search while remaining findable for what it is.

The same is true of `/menu`, `/events`, `/marketplace`, `/holy-points`,
`/businesses`, `/explore/*`, `/news`, `/faq` and `/terms`. Nothing public is
`noindex`; nothing public is redirected; nothing public is removed from the
sitemap. `scripts/test-home-routing.mjs` checks each one is a real pre-rendered
page with a canonical and an `index, follow` directive, and that its title does
not repeat the brand.

## 3. Sitemap, robots and the instant ping

* `https://holygrills.online/sitemap.xml` is generated at build time from the
  routes the build actually pre-renders (`publicSitemap()` in
  `src/seo/routeMeta.ts`). `/contact` and `/food` are in it. `/vendor` and every
  account area are not.
* `public/robots.txt` allows the public site, disallows the private areas, and
  points at the sitemap.
* `scripts/test-search-visibility.mjs` fails the build if the sitemap and
  `robots.txt` disagree about what is public.
* `scripts/indexnow.mjs` posts every sitemap URL to IndexNow, which is how Bing and
  Yandex learn immediately instead of waiting for a crawl. The key is
  `public/hg-indexnow-2026-8f3c1d7a9b2e4f60.txt` and must stay reachable at
  `https://holygrills.online/hg-indexnow-2026-8f3c1d7a9b2e4f60.txt`. Google has
  no public push endpoint, so Google's side is the manual step below.
* `.github/workflows/indexnow.yml` runs the ping after a deploy of `main`.

## 4. TikTok in the footer

The admin screen has offered TikTok from the start (System Settings → Social
links), and the API validates it against `tiktok.com` / `www.tiktok.com` over
HTTPS. The saved `global_social_links` value simply had no `tiktok` key, so the
icon never appeared.

`holy-grills-backend/migrations/20261221130000_tiktok_social_link.sql` adds the
key without touching the other platforms, and creates the row if it does not
exist. It is idempotent. After it runs, the footer shows TikTok pointing at
`https://www.tiktok.com/@grillthevibe`, and the admin screen can change it:

1. Sign in as a super admin, open **System Settings → Social links**.
2. Paste the full URL into the TikTok field: `https://www.tiktok.com/@grillthevibe`
   (the `https://` and `www.` are required; `@grillthevibe` alone is rejected).
3. Leave the row's visibility badge on **Public**, then save.

## 5. The profiling popup after a reload

A new account that fills in its department, level and birthday should never see
the pop-up again, and should never see it flash on a reload. Two causes, both
fixed:

* `missingProfileFields(null)` answered "all three missing", so the prompt
  mounted on the first paint, before the profile had loaded, then unmounted.
  Unknown is now "not known yet", not "incomplete"
  (`src/lib/profileCompletion.ts`).
* The dashboard waited on nothing. It now waits for `isLoading` to clear
  (`src/pages/Dashboard.tsx`), and finishing a step dismisses the session prompt
  on the dashboard, profile and checkout (`dismissPrompt(PROFILE_PROMPT_ID)`).

`npm run test:progressive-profiling` covers the rules; the screenshots in
`docs/evidence/progressive-profiling/` show the pop-up and its steps.

---

## What only you can do (10 minutes, once)

You need to be signed in to the accounts that own the properties. Do these in
this order: the sitemap first, so the request-indexing in step 2 has something to
point at.

### Step 1 — Google Search Console

1. Open <https://search.google.com/search-console>.
2. Add the property if it is not there yet: choose **Domain**, enter
   `holygrills.online`, and verify with the DNS TXT record Google shows (Vercel
   DNS: add a TXT record at `@`). **URL prefix** also works: enter
   `https://holygrills.online` and verify by HTML tag or by the existing DNS
   record.
3. In the left sidebar: **Indexing → Sitemaps**.
4. Under "Add a new sitemap", type `sitemap.xml` (the box already shows
   `https://holygrills.online/`), click **Submit**. The full URL you are
   submitting is `https://holygrills.online/sitemap.xml`.
5. The row should appear with status **Success**. If it says "Couldn't fetch", wait
   a day: the first fetch often lands before the domain finishes moving.

### Step 2 — ask Google to look at the homepage now

1. Still in Search Console, paste `https://holygrills.online/` into the search bar
   at the top ("Inspect any URL").
2. Click **Request Indexing**. It queues a crawl within minutes to hours.
3. Repeat for `https://holygrills.online/menu`,
   `https://holygrills.online/food` and `https://holygrills.online/contact` if you
   want the ordering pages and the contact page refreshed sooner.

### Step 3 — Bing Webmaster Tools

Two ways. The first is shorter if Google is already verified.

1. Open <https://www.bing.com/webmasters>.
2. **Import from Google Search Console**: sign in with the same Google account and
   import `holygrills.online`. This copies the verification and the sitemap.
3. If you prefer to add it by hand: **Add site** → `https://holygrills.online` →
   verify (the easiest is the Google Search Console import, or an XML file / meta
   tag placed by Vercel).
4. Then **Sitemaps → Submit sitemap** → `https://holygrills.online/sitemap.xml`.
5. URL Submission (optional): paste `https://holygrills.online/` and submit it once
   for an immediate crawl. The IndexNow job in this repository already pings Bing
   after every deploy, so you do not have to do this every time.

### Step 4 — Google Business Profile website

1. Open <https://business.google.com> and choose the Holy Grills profile.
2. **Edit profile → Contact → Website** and enter exactly `https://holygrills.online`
   (no trailing slash, no `/food`, no `/menu`).
3. Save. Google publishes the change, sometimes within minutes, sometimes a day.
4. While you are there, check that the profile's phone number matches
   `+2347053263931` and that the category is a food business; both feed the same
   knowledge panel the brand search hits.

### Step 5 — confirm it worked (a few days later)

* Search Console → **Performance** → Queries: `holy grills` should show the
  homepage as the top page, and impressions should rise over two to four weeks.
* Search `holy grills` in Google: the first result should be the homepage, not an
  ordering page. Then search `site:holygrills.online`: every public page should
  still be listed, `/food` included.
* Bing: **Site Explorer → Top pages** should show the same shape.

---

## Status

| Item | State |
| --- | --- |
| Brand titles only on `/` | shipped in code, verified by `test:home-routing` |
| `/food` live, indexable, off the brand title | shipped, verified by `test:home-routing` |
| `/contact` in sitemap | shipped, verified by `test:search-visibility` |
| robots.txt ↔ sitemap agreement | shipped, verified by `test:search-visibility` |
| IndexNow ping after deploy | shipped (`scripts/indexnow.mjs`, workflow) |
| TikTok value in `global_social_links` | migration written; run it, or paste the URL in the admin screen |
| Google Search Console sitemap | **you**, step 1 |
| Google request indexing | **you**, step 2 |
| Bing sitemap | **you**, step 3 |
| GBP website field | **you**, step 4 |

## Things that are deliberately not done

* No `noindex` anywhere public, no redirects, no page removed. `/menu`, `/food`,
  `/marketplace`, `/holy-points`, `/businesses`, `/explore/*`, `/news`, `/faq`,
  `/terms` and `/events` all stay in the index: they are how a student finds the
  food, the events and the rewards. They simply do not carry the brand in their
  titles.
* No second homepage. `/` is the only route that answers the brand.
* No keyword stuffing, no hidden text, no purchased links. The brand result is won
  by owning the title, the structured data and the Business Profile, not by
  tricks that a search engine can penalise.
