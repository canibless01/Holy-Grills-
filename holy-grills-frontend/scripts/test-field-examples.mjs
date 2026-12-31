/**
 * test-field-examples - the examples must not read as the rules.
 * ==============================================================
 * A placeholder is the strongest sentence on a form: people read the example as
 * the requirement. Two of ours said more than the truth:
 *
 *   email  "student@futa.edu.ng"  read as "only school addresses work", which was
 *                                  never true: any address can open an account.
 *   phone  "08012345678 or +2348012345678" read as two formats to choose between,
 *                                  and the API then demanded the second one, which
 *                                  almost nobody types. One example is shown now,
 *                                  and every Nigerian mobile prefix behind it
 *                                  (070, 080, 081, 090, 091) is accepted.
 *
 * This gate keeps the examples neutral and keeps the API accepting what the
 * example shows. Run: `npm run test:field-examples` (part of `npm run build`).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) throw new Error(message);
};

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const sources = walk(join(root, 'src')).filter((path) => /\.(ts|tsx)$/.test(path));
const allSource = sources.map((path) => readFileSync(path, 'utf8')).join('\n');

// 1. No example narrows who can sign up --------------------------------
ok(!/futa\.edu\.ng/.test(allSource), 'no field implies that only a university address works');
for (const page of ['src/pages/Login.tsx', 'src/pages/Register.tsx', 'src/pages/ForgotPassword.tsx']) {
  ok(/placeholder="you@example\.com"/.test(read(page)), `${page} shows a neutral email example`);
}

// 2. One phone example, in the form a person types ---------------------
ok(!/\+2348012345678/.test(allSource), 'no placeholder offers +234 as a format to pick');
ok(/placeholder="08012345678"/.test(read('src/pages/Register.tsx')), 'signup shows the 080 form people type');
ok(/'08012345678'/.test(read('src/components/wallet/WalletTransferModal.tsx')), 'the wallet transfer shows the same form');
ok(/08012345678/.test(read('src/components/events/CateringRequestModal.tsx')), 'catering requests show the same form');

// The example is one prefix; the rule covers all of them. 070, 080, 081, 090 and
// 091 all start with 7, 8 or 9 after +234, and that is what the pattern says.
const config = readFileSync(join(root, '..', 'holy-grills-backend', 'app', 'config.py'), 'utf8');
ok(/PHONE_REGEX_PATTERN = os\.environ\.get\("PHONE_REGEX_PATTERN", r"\^\\\+234\[789\]\\d\{9\}\$"\)/.test(config),
  'the default phone rule is the documented Nigerian mobile pattern, not "any ten digits"');
ok(/typedPhone\.startsWith\('0'\) \? '\+234' \+ typedPhone\.slice\(1\)/.test(read('src/pages/Register.tsx')),
  'signup sends one shape, with the separators people type removed first');

// 3. The API accepts what the form shows -------------------------------
const auth = readFileSync(join(root, '..', 'holy-grills-backend', 'app', 'services', 'auth_service.py'), 'utf8');
const validators = readFileSync(join(root, '..', 'holy-grills-backend', 'app', 'utils', 'validators.py'), 'utf8');
ok(/def normalize_nigerian_phone/.test(validators), 'one normaliser owns the phone shape');
ok(/phone = normalize_nigerian_phone\(phone\)/.test(auth), 'signup normalises before it validates');
ok(/update_data\["phone"\] = normalize_nigerian_phone\(update_data\.get\("phone"\)\)/.test(auth),
  'a profile save normalises too, so 080 works there as well');

// 4. Nothing tells the customer they must have a card -------------------
ok(!/pay by card\./i.test(allSource) && !/rest with card/i.test(allSource),
  'no copy says card is the only way to pay');

console.log(`PASS: every example shows a form that actually works, and no example narrows who can sign up (${checks} checks)`);
