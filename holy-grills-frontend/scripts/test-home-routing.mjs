// The root URL is the public homepage, and only that.
//
// This guards the split that is easy to undo by accident: `/` must render the
// guest homepage, a signed-in customer must be sent to their dashboard, and the
// original customer homepage must live behind the session instead of competing
// for the root. It also checks that the menu and events pages were not turned
// into redirects, since both still serve live, backend-driven functionality.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const root = readFileSync('src/components/RootRoute.tsx', 'utf8');
const referral = readFileSync('src/components/ReferralEntry.tsx', 'utf8');
const robots = readFileSync('public/robots.txt', 'utf8');
const sitemap = readFileSync('dist/sitemap.xml', 'utf8');
const index = readFileSync('dist/index.html', 'utf8');

// 1. The root route is the guest entry, not the old forked homepage.
assert.match(app, /<Route path="\/" element=\{<RootRoute \/>\} \/>/, 'root renders RootRoute');
assert.doesNotMatch(app, /<Route path="\/" element=\{<ReferralEntry/, 'root no longer renders the referral entry');
assert.doesNotMatch(app, /<Route path="\/" element=\{<Home/, 'root no longer renders the customer homepage');
assert.match(root, /<PublicHome \/>/, 'root renders the public homepage');
assert.match(root, /navigate\('\/dashboard'/, 'signed-in visitors are sent to the dashboard');
assert.doesNotMatch(root, /navigate\('\/'/, 'a redirect back to the root would loop');
assert.match(root, /isHydratingPrerender\(\)/, 'the redirect waits for hydration instead of breaking the pre-render');

// 2. There is no second homepage anywhere: the old customer home is gone for
// good, and the dashboard is the signed-in landing screen.
assert.doesNotMatch(app, /path="\/home"/, '/home is not a route');
assert.doesNotMatch(app, /from '@\/pages\/Home'/, 'the old customer homepage is not imported');
assert.equal(existsSync('src/pages/Home.tsx'), false, 'the old customer homepage file is deleted');
assert.match(app, /<Route path="\/dashboard" element=\{<Dashboard \/>\} \/>/, 'the dashboard carries the signed-in landing');
const logo = readFileSync('src/components/TopNav.tsx', 'utf8');
assert.match(logo, /to=\{savedSession \? '\/dashboard' : '\/'\}/, 'the signed-in logo goes straight to the dashboard');

// 3. Nothing points an old share link at the customer home.
assert.match(referral, /<PublicHome \/>/, 'an unknown referral code falls back to the public homepage');

// 4. Crawler view: root markup is the guest page, and the private home is hidden.
assert.match(index, /data-prerendered-route="\/"/, 'root is pre-rendered');
assert.match(index, /Food is the entry point/, 'root HTML carries the public introduction');
assert.match(index, /<link rel="canonical" href="https:\/\/holygrills\.online\/"/, 'root canonical is the root URL');
assert.doesNotMatch(index, /Your Streak/, 'customer homepage content is not in the public markup');
assert.doesNotMatch(sitemap, /<loc>https:\/\/holygrills\.online\/home<\/loc>/, '/home is not in the sitemap');
assert.doesNotMatch(robots, /\/home/, 'robots has no stale /home rule');
const vercel = readFileSync('vercel.json', 'utf8');
assert.doesNotMatch(vercel, /\/home/, 'the host has no /home route');

// 5. The live catalogue and events pages stay reachable, so no redirect was faked,
//    while /food stops competing with the homepage it duplicates.
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/menu<\/loc>/, '/menu stays in the sitemap');
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/events<\/loc>/, '/events stays in the sitemap');
// /food keeps rendering and keeps its internal links, but it no longer competes
// with the homepage in a brand search: it is crawlable and out of the sitemap.
const food = readFileSync('dist/food/index.html', 'utf8');
assert.doesNotMatch(sitemap, /<loc>https:\/\/holygrills\.online\/food<\/loc>/, '/food leaves the sitemap');
assert.match(food, /<meta name="robots" content="noindex, follow"/, '/food asks crawlers to index the homepage instead');
assert.match(food, /Food is the entry point/, '/food still renders for people who land on it');
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/explore\/events<\/loc>/, '/explore/events is indexable');
assert.match(app, /<Route path="\/menu" element=\{<Menu \/>\} \/>/, '/menu still renders the catalogue');
assert.match(app, /<Route path="\/events" element=\{<Events \/>\} \/>/, '/events still renders the events screen');

console.log('PASS: one homepage at the root, customers land on the dashboard, no second home exists, and the live menu and events routes were left alone');
