#!/usr/bin/env node
/**
 * field-examples evidence: what the signup and sign-in fields now say.
 *
 *   node scripts/field-examples-evidence.mjs
 *
 * Two screenshots land in docs/evidence/field-examples/:
 *   01-register-neutral-email-and-phone.png
 *   02-login-neutral-email.png
 *
 * The API is stubbed through request interception (same approach as the other
 * evidence scripts), so nothing is created and no real account is touched.
 * Build and serve first: npm run build && PORT=4180 node scripts/serve-static.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/tmp/shot/');
const chromium = require('@sparticuz/chromium').default;
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '..', 'docs', 'evidence', 'field-examples');
const ORIGIN = process.env.EVIDENCE_ORIGIN || 'http://127.0.0.1:4180';
const API_HOST = 'holygrills-production.up.railway.app';

mkdirSync(OUT, { recursive: true });

const campus = { id: '11111111-1111-4111-8111-111111111111', name: 'FUTA, Akure' };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

const browser = await puppeteer.launch({
  executablePath: '/tmp/chromium',
  headless: 'shell',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--single-process', '--no-zygote'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/nssstub' },
});

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
};

async function open(path) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(({ campusId }) => {
    localStorage.setItem('hg_cookie_consent', JSON.stringify({ necessary: true, analytics: false, at: Date.now() }));
    localStorage.setItem('hg_campus_id', campusId);
  }, { campusId: campus.id });

  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (!request.url().includes(API_HOST)) return request.continue();
    if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: CORS, body: '' });
    const requestPath = new URL(request.url()).pathname.replace('/api', '');
    const reply = (body, status = 200) => request.respond({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
    if (requestPath === '/auth/registration-options') {
      return reply({ campuses: [campus], campus_id: campus.id, departments: [], levels: [] });
    }
    if (requestPath === '/campuses') return reply([campus]);
    return reply({});
  });

  await page.goto(`${ORIGIN}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await new Promise((resolve) => setTimeout(resolve, 1800));
  return page;
}

const fields = (page) => page.evaluate(() => [...document.querySelectorAll('input')].map((input) => ({
  type: input.type,
  placeholder: input.placeholder,
  autocomplete: input.autocomplete,
})));

// 1. Register ---------------------------------------------------------------
{
  const page = await open('/register');
  const inputs = await fields(page);
  const email = inputs.find((input) => input.type === 'email');
  const phone = inputs.find((input) => input.autocomplete === 'tel' || input.type === 'tel');
  check(email?.placeholder === 'you@example.com', `the email example does not narrow who can sign up (${email?.placeholder})`);
  check(phone?.placeholder === '08012345678', `the phone example is the form people type (${phone?.placeholder})`);
  await page.screenshot({ path: `${OUT}/01-register-neutral-email-and-phone.png` });
  console.log('  01-register-neutral-email-and-phone.png');
  await page.close();
}

// 2. Login ------------------------------------------------------------------
{
  const page = await open('/login');
  const inputs = await fields(page);
  const email = inputs.find((input) => input.type === 'email');
  check(email?.placeholder === 'you@example.com', `sign in shows the same neutral example (${email?.placeholder})`);
  await page.screenshot({ path: `${OUT}/02-login-neutral-email.png` });
  console.log('  02-login-neutral-email.png');
  await page.close();
}

await browser.close();
console.log(`evidence -> ${OUT}`);
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log('\nCHECKS OK');
}
