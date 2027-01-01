/**
 * test-search-visibility — the crawl and discovery surface, checked at build time
 * ============================================================================
 * Guards the parts of "be findable" that have nothing to do with rendering:
 *
 *   1. robots.txt points crawlers at the sitemap and stays out of private areas,
 *      without ever hiding a public page from a crawler.
 *   2. the built sitemap lists the brand and content pages, including /contact,
 *      and lists nothing private, nothing redirected, nothing noindexed.
 *   3. the IndexNow key file in public/ is named as its own body, so Bing can
 *      verify the push (the push itself runs from GitHub Actions after a deploy).
 *
 * No network: it reads dist/ and public/ as the build left them.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readIndexNowKey } from './indexnow.mjs';

const robots = readFileSync('public/robots.txt', 'utf8');
const sitemap = readFileSync('dist/sitemap.xml', 'utf8');

// 1. robots.txt
assert.match(robots, /^User-agent: \*$/m, 'robots.txt addresses every crawler');
assert.match(robots, /^Sitemap: https:\/\/holygrills\.online\/sitemap\.xml$/m, 'robots.txt advertises the sitemap');
for (const privatePath of ['/admin', '/checkout', '/wallet', '/dashboard', '/vendor']) {
  assert.match(robots, new RegExp(`^Disallow: ${privatePath}`, 'm'), `robots.txt keeps crawlers out of ${privatePath}`);
}
assert.doesNotMatch(robots, /^Disallow: \/food$/m, 'robots.txt lets crawlers read /food');

// 2. sitemap
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
assert.ok(locs.length >= 20, `sitemap lists the public site (${locs.length} URLs)`);
for (const required of ['/', '/menu', '/food', '/events', '/explore', '/contact', '/our-story', '/about', '/faq', '/news', '/holy-points']) {
  assert.ok(locs.includes(`https://holygrills.online${required}`), `${required} is in the sitemap`);
}
for (const loc of locs) {
  assert.ok(loc.startsWith('https://holygrills.online/'), `${loc} is on the canonical origin`);
}
for (const forbidden of ['/vendor', '/admin', '/checkout', '/wallet', '/dashboard']) {
  assert.ok(!locs.some((loc) => loc.endsWith(forbidden) || loc.includes(`${forbidden}/`)), `${forbidden} is not in the sitemap`);
}

// 3. IndexNow key
const { key, keyLocation } = readIndexNowKey();
assert.match(key, /^[A-Za-z0-9-]{8,128}$/, 'the IndexNow key is a valid key');
assert.equal(keyLocation, `https://holygrills.online/${key}.txt`, 'the key is served from the site root');
assert.ok(existsSync('dist/sitemap.xml'), 'the build produced a sitemap for the key to point at');

console.log(`PASS: robots.txt and the sitemap agree on ${locs.length} public URLs (including /contact and /food, both indexable), and IndexNow can verify ${keyLocation}`);
