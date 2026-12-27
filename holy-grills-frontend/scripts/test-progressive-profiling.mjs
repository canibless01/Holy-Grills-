/**
 * test-progressive-profiling — the guard on the signup split.
 * ===========================================================
 * Signup collects identity only. Department, level and birthday are collected at
 * the first checkout, or on the Profile page. This gate fails the build if the
 * two halves drift apart again:
 *
 *   • a profiling field creeping back into the signup payload,
 *   • the completion card losing a field or a save,
 *   • checkout losing its gate, or the backend losing its refusal,
 *   • the migration losing the flag, the trigger or the backfill,
 *   • the API losing the computed `profile_completed` / `profile_missing`.
 *
 * Run: `npm run test:progressive-profiling` (part of `npm run build`).
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

let checks = 0;
function ok(condition, message) {
  checks += 1;
  if (!condition) throw new Error(message);
}

const register = read('src/pages/Register.tsx');
const card = read('src/components/profile/ProfileCompletionCard.tsx');
const helper = read('src/lib/profileCompletion.ts');
const checkout = read('src/pages/Checkout.tsx');
const profile = read('src/pages/Profile.tsx');

// 1. Signup asks for identity only -------------------------------------------
ok(/full_name: form\.full_name/.test(register), 'signup still sends the full name');
ok(/email: form\.email\.toLowerCase\(\)/.test(register), 'signup still sends the email');
ok(/password: form\.password/.test(register), 'signup still sends the password');
ok(/phone,/.test(register), 'signup still sends the phone number');
ok(/campus_id: form\.campus_id/.test(register), 'signup still sends the campus');
ok(/referred_by_code: form\.referred_by/.test(register), 'signup still forwards the referral code');
ok(!/date_of_birth/.test(register), 'signup no longer asks for a birthday');
ok(!/department_id/.test(register), 'signup no longer asks for a department');
ok(!/academic_level_id/.test(register), 'signup no longer asks for an academic level');
ok(!/When's your birthday/.test(register), 'the birthday field is gone from the form');
ok(!/departmentSearch|schoolSearch/.test(register), 'the school and department pickers are gone from the form');
ok(/terms\) return msg\('FE_REGISTER_TERMS_REQUIRED'/.test(register), 'the terms acceptance is still enforced');

// 2. The card collects exactly the three fields ------------------------------
ok(/department: department\.name/.test(card), 'the card saves the department by name');
ok(/academic_level: level\.value/.test(card), 'the card saves the academic level');
ok(/date_of_birth: birthday/.test(card), 'the card saves the birthday');
ok(/await refreshUser\(\)/.test(card), 'the card refreshes the session so the gate lifts');
ok(/registrationOptions/.test(card), 'the card reads the real department and level lists');
ok(!/gradient/.test(card), 'the card carries no gradient');

// 3. The helper reads the server's answer first ------------------------------
ok(/profile_missing/.test(helper), 'the helper reads the server missing list');
ok(/department_id/.test(helper) && /academic_level_id/.test(helper), 'the helper falls back to the stored ids');

// 4. Checkout gates on it ----------------------------------------------------
ok(/ProfileCompletionCard/.test(checkout), 'checkout renders the completion card');
ok(/isProfileIncomplete/.test(checkout), 'checkout asks whether the profile is incomplete');
ok(/PROFILE_INCOMPLETE/.test(checkout), 'a stale session refusal refreshes instead of failing');
ok(/disabled=\{placing \|\| !quoteReady \|\| \(profileIncomplete/.test(checkout), 'the order button waits for the profile');
ok(/FE_PROFILE_COMPLETE_GATE/.test(checkout), 'the button explains why it is waiting');

// 5. Profile offers the quieter version -------------------------------------
ok(/isProfileIncomplete\(user\) && <ProfileCompletionCard/.test(profile), 'the profile screen offers completion when it is missing');

// 6. The backend half, when this is a full checkout --------------------------
const backend = join(root, '..', 'holy-grills-backend');
if (existsSync(backend)) {
  const migration = readFileSync(join(backend, 'migrations', '20261222120000_progressive_profiling.sql'), 'utf8');
  const orders = readFileSync(join(backend, 'app', 'routes', 'orders.py'), 'utf8');
  const auth = readFileSync(join(backend, 'app', 'routes', 'auth.py'), 'utf8');
  const service = readFileSync(join(backend, 'app', 'services', 'auth_service.py'), 'utf8');
  const completion = readFileSync(join(backend, 'app', 'services', 'profile_completion.py'), 'utf8');

  ok(/add column if not exists profile_completed/.test(migration), 'the migration adds the flag');
  ok(/create trigger trg_hg_profile_completion/.test(migration), 'the migration keeps the flag correct');
  ok(/update public\.profiles[\s\S]*set profile_completed/.test(migration), 'the migration backfills existing rows');
  ok(/drop not null/.test(migration), 'the migration makes the profiling columns optional');

  ok(/PROFILE_INCOMPLETE/.test(orders), 'order creation refuses an incomplete profile');
  ok(/ENFORCE_PROFILE_COMPLETION/.test(orders), 'the gate has an operational switch');
  ok(/_profile_gate\(user_id\)/.test(orders), 'the gate runs for signed-in orders');

  ok(!/REGISTER_DOB_REQUIRED,\s*"department"/.test(auth), 'registration no longer requires the profiling fields');
  ok(/REGISTER_PHONE_REQUIRED/.test(auth), 'registration still requires a phone number');

  ok(/"profile_completed": profile_is_complete/.test(service), 'the API reports completeness');
  ok(/"profile_missing": missing_profile_fields/.test(service), 'the API reports what is missing');

  ok(/REQUIRED_PROFILE_FIELDS/.test(completion), 'one definition of the required fields');
  ok(!/—/.test(completion), 'no em dash in the new backend copy');
}

console.log(`PASS: signup collects identity only, the three fields are collected once, and checkout waits for them (${checks} checks)`);
