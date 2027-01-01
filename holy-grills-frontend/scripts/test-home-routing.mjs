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

// 5. The ordering pages stay live pages: reachable by a visitor, crawlable by a
//    search engine, and readable by an assistant. Not being the brand result is a
//    matter of the title, never of removing the page or hiding it from crawlers.
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/menu<\/loc>/, '/menu stays in the sitemap');
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/food<\/loc>/, '/food stays in the sitemap');
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/events<\/loc>/, '/events stays in the sitemap');
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/contact<\/loc>/, '/contact is in the sitemap');
assert.match(sitemap, /<loc>https:\/\/holygrills\.online\/explore\/events<\/loc>/, '/explore/events is indexable');
for (const page of ['food', 'menu']) {
  const html = readFileSync(`dist/${page}/index.html`, 'utf8');
  assert.ok(html.length > 5000, `/${page} is a real pre-rendered page, not a stub`);
  assert.match(html, /content="index, follow"/, `/${page} tells crawlers to index it`);
  assert.match(html, /<link rel="canonical" href="https:\/\/holygrills\.online\//, `/${page} has its own canonical`);
}
assert.match(app, /<Route path="\/food" element=\{<FoodOrdering \/>\} \/>/, '/food still renders its page');
assert.match(app, /<Route path="\/menu" element=\{<Menu \/>\} \/>/, '/menu still renders the catalogue');
assert.match(app, /<Route path="\/events" element=\{<Events \/>\} \/>/, '/events still renders the events screen');
assert.doesNotMatch(vercel, /"src": "\/food",\s*"status": 301/, '/food is not redirected: the page exists');
assert.match(vercel, /"src": "\/food",\s*"dest": "\/app-shell.html"/, '/food is served by the app shell like every other page');
assert.doesNotMatch(readFileSync('public/robots.txt', 'utf8'), /Disallow: \/food/, 'robots.txt lets crawlers read /food');

// 6. The brand belongs to the homepage. Every other page keeps its own topical
//    title, so it is indexable for what it is without answering a brand search.
const homeTitle = (index.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
assert.match(homeTitle, /^Holy Grills/, 'the homepage title leads with the brand');
// Every indexable page, not a hand-picked few: if its title repeats the brand it
// is a second answer to a brand search.
for (const match of sitemap.matchAll(/<loc>https:\/\/holygrills\.online(\/[^<]*)<\/loc>/g)) {
  const path = match[1];
  // News articles are editorial: a story about the brand is allowed to say so.
  if (path === '/' || path.startsWith('/news/')) continue;
  const file = `dist${path}/index.html`;
  if (!existsSync(file)) continue;
  const title = (readFileSync(file, 'utf8').match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  assert.doesNotMatch(title, /Holy Grills/i, `${path} does not repeat the brand in its title`);
}

console.log('PASS: the homepage is the only page that answers a brand search, and every ordering page is still live and crawlable');
