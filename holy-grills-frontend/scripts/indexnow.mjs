#!/usr/bin/env node
/**
 * indexnow — tell Bing (and the rest of the IndexNow network) that the public
 * pages changed.
 *
 * Google has no public push endpoint; it reads the sitemap on its own schedule.
 * Bing and Yandex do accept an instant push, and this is it: read the live
 * sitemap, post every URL once, with the key hosted at the root of the site.
 *
 * The key lives in `public/<key>.txt` and must contain exactly the key, because
 * IndexNow fetches that file to prove the caller owns the host.
 *
 *   node scripts/indexnow.mjs             # submit every URL in the live sitemap
 *   node scripts/indexnow.mjs --dry-run   # print what would be sent
 *
 * Runs from `.github/workflows/indexnow.yml` after a deploy. It never runs inside
 * the app build: a build has no network, and a failed ping is not a build failure.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = process.env.SITE_ORIGIN || 'https://holygrills.online';
const HOST = new URL(ORIGIN).host;
const ENDPOINTS = ['https://api.indexnow.org/indexnow'];
const dryRun = process.argv.includes('--dry-run');

const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;

/**
 * The one IndexNow key file, name and body agreeing.
 * Exported so `scripts/test-search-visibility.mjs` can assert it at build time
 * without any network access.
 */
export function readIndexNowKey(publicDir = join(root, 'public')) {
  const keys = readdirSync(publicDir)
    .filter((name) => name.endsWith('.txt') && name.includes('indexnow'))
    .map((name) => ({ name, key: name.replace(/\.txt$/, '') }));
  if (keys.length !== 1) {
    throw new Error(`Expected exactly one IndexNow key file in public/, found ${keys.length}`);
  }
  const [{ name, key }] = keys;
  if (!KEY_PATTERN.test(key)) throw new Error(`${name} is not a valid IndexNow key name`);
  const body = readFileSync(join(publicDir, name), 'utf8').trim();
  if (body !== key) throw new Error(`${name} must contain exactly its own name (the key)`);
  return { key, keyLocation: `${ORIGIN}/${name}` };
}

async function main() {
  const { key, keyLocation } = readIndexNowKey();
  // A dry run never touches the network: it describes the build in front of it.
  const localSitemap = join(root, 'dist/sitemap.xml');
  const sitemap =
    dryRun && existsSync(localSitemap)
      ? readFileSync(localSitemap, 'utf8')
      : await fetch(`${ORIGIN}/sitemap.xml`).then((response) => {
          if (!response.ok) throw new Error(`sitemap.xml answered ${response.status}`);
          return response.text();
        });
  const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  if (!urlList.length) throw new Error('the sitemap listed no URLs');

  if (dryRun) {
    console.log(`[indexnow] would submit ${urlList.length} URLs to ${ENDPOINTS.join(', ')}`);
    for (const url of urlList) console.log(`[indexnow]   ${url}`);
    return;
  }

  for (const endpoint of ENDPOINTS) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: HOST, key, keyLocation, urlList }),
    });
    console.log(`[indexnow] ${endpoint} -> ${response.status} (${urlList.length} URLs)`);
    // 200 = accepted, 202 = accepted, key validation pending.
    if (![200, 202].includes(response.status)) {
      throw new Error(`IndexNow refused the submission: ${response.status}`);
    }
  }
}

if (process.argv[1] && process.argv[1].endsWith('indexnow.mjs')) await main();
