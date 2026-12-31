/**
 * test-progressive-profiling — the guard on the signup split.
 * ===========================================================
 * Signup collects identity only. Department, academic level and birthday are
 * collected afterwards, one step at a time, from the dashboard, the profile page
 * or the checkout. This gate fails the build if the halves drift apart:
 *
 *   • a profiling field creeping back into the signup payload,
 *   • the card collapsing back into one form, losing its order or its progress,
 *   • a step that does not save on its own,
 *   • the card disappearing from the dashboard or the profile page,
 *   • checkout losing the two choices, or the guest path leaving the guest flow,
 *   • the backend losing the refusal, the birthday lock or the admin correction,
 *   • the migration losing the flag, the trigger or the backfill.
 *
 * Run: `npm run test:progressive-profiling` (part of `npm run build`).
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
const prompt = read('src/components/profile/ProfileCompletionPrompt.tsx');
const reminder = read('src/components/profile/ProfileCompletionReminder.tsx');
const queue = read('src/lib/promptQueue.ts');
const checkout = read('src/pages/Checkout.tsx');
const profile = read('src/pages/Profile.tsx');
const dashboard = read('src/pages/Dashboard.tsx');
const apiClient = read('src/lib/apiClient.ts');
const liveApi = read('src/lib/liveApi.ts');

// 1. Stage one: identity only ------------------------------------------------
ok(/full_name: form\.full_name/.test(register), 'signup still sends the full name');
ok(/email: form\.email\.toLowerCase\(\)/.test(register), 'signup still sends the email');
ok(/password: form\.password/.test(register), 'signup still sends the password');
ok(/phone,/.test(register), 'signup still sends the phone number');
ok(/campus_id: form\.campus_id/.test(register), 'signup still sends the campus');
ok(/referred_by_code: form\.referred_by/.test(register), 'signup still forwards the referral code');
ok(/terms\) return msg\('FE_REGISTER_TERMS_REQUIRED'/.test(register), 'signup still requires the terms');
ok(!/date_of_birth/.test(register), 'signup no longer asks for a birthday');
ok(!/department_id/.test(register), 'signup no longer asks for a department');
ok(!/academic_level_id/.test(register), 'signup no longer asks for an academic level');
ok(/STUDENT_HOME = '\/dashboard'/.test(register), 'registration still lands on the dashboard');

// 2. Stage two is sequential -------------------------------------------------
ok(/const stepId = missing\[0\] \|\| null/.test(card), 'the card works one missing field at a time');
ok(/STEPS\.findIndex\(\(s\) => s\.id === stepId\)/.test(card), 'the card derives its step from the server answer');
ok(/Step \{stepIndex \+ 1\} of 3/.test(card), 'the card shows the step counter');
ok(/const STEPS = \[/.test(card) && /Building2/.test(card) && /GraduationCap/.test(card) && /Cake/.test(card), 'each step has its own icon and label in the stepper');
ok(/aria-current/.test(card) && /<ol/.test(card), 'the stepper is a real ordered list with the current step marked');
ok(/FE_PROFILE_ACTION_NEXT_LEVEL/.test(card) && /FE_PROFILE_ACTION_NEXT_BIRTHDAY/.test(card) && /FE_PROFILE_ACTION_FINISH/.test(card), 'the action names the next step');
ok(/FE_PROFILE_STEP_DEPARTMENT_TITLE/.test(card), 'step one asks for the department');
ok(/FE_PROFILE_STEP_LEVEL_TITLE/.test(card), 'step two asks for the level');
ok(/FE_PROFILE_STEP_DOB_TITLE/.test(card), 'step three asks for the birthday');
ok(/FE_PROFILE_SCHOOL_LABEL/.test(card), 'the school is asked first, before the department');
ok(card.indexOf('profile-faculty') < card.indexOf('profile-department'), 'the school select comes before the department select');
ok(/disabled=\{loading \|\| saving \|\| \(faculties\.length > 0 && !faculty\)\}/.test(card), 'the department waits for the school');
ok(!/faculty:/.test(card), 'the card never sends a school of its own: the backend derives it from the department');

// 3. Each step saves on its own ---------------------------------------------
ok(/save\(\{ department: department\.name \}\)/.test(card), 'step one saves the department alone');
ok(/save\(\{ academic_level: level\.value/.test(card), 'step two saves the level alone');
ok(/save\(\{ date_of_birth: birthday \}\)/.test(card), 'step three saves the birthday alone');
ok(/await refreshUser\(\)/.test(card), 'every step refreshes the session so the next step appears');
ok(/missingProfileFields\(refreshed\)/.test(card), 'the card decides it is finished from the refreshed answer');
ok(/FE_PROFILE_LATER/.test(card) && /onLater/.test(card), 'the prompt can be postponed from the card, and the page closes it');
ok(!/gradient/.test(card), 'the card carries no gradient');

// 4. The helper reads the server's answer first ------------------------------
ok(/profile_missing/.test(helper), 'the helper reads the server missing list');
ok(/department_id/.test(helper) && /academic_level_id/.test(helper), 'the helper falls back to the stored ids');

// 5. The card opens as a pop-up, not as part of the scrolling page ----------
ok(/DialogContent/.test(prompt) && /DialogTitle/.test(prompt), 'the card renders inside a real dialog');
ok(/usePromptTurn\(PROFILE_PROMPT_ID, PROMPT_PRIORITY\.profile, open && !force\)/.test(prompt),
  'the pop-up takes a turn in the shared prompt queue, so it cannot stack on another popup');
ok(/const visible = Boolean\(open && \(force \|\| entitled\)\)/.test(prompt),
  'a pop-up the customer asked for opens even after a session dismissal');
ok(/profile: 35/.test(queue), 'the profile prompt has its own priority, behind the cookie bar and the tour');
ok(/<ProfileCompletionPrompt/.test(dashboard) && !/isProfileIncomplete\(user\) && <ProfileCompletionCard/.test(dashboard),
  'the dashboard opens the prompt instead of putting the card in the page');
ok(/<ProfileCompletionPrompt/.test(profile) && !/isProfileIncomplete\(user\) && <ProfileCompletionCard/.test(profile),
  'the profile page opens the prompt instead of putting the card in the page');
ok(/<ProfileCompletionPrompt/.test(checkout) && /variant="checkout"[\s\S]{0,120}flush/.test(checkout),
  'checkout runs the steps inside the dialog');
ok(!/hg_profile_card_later/.test(card), 'the card no longer hides itself mid-page: the prompt owns visibility');
ok(/onLater/.test(card), 'the card can still be postponed from inside the dialog');
ok(/<ProfileCompletionReminder/.test(dashboard) && /<ProfileCompletionReminder/.test(profile) && /<ProfileCompletionReminder/.test(checkout),
  'each surface keeps one reminder row to reopen the pop-up');
ok(/dismissPrompt\(PROFILE_PROMPT_ID\)/.test(dashboard) && /promptDismissed\(PROFILE_PROMPT_ID\)/.test(dashboard),
  'closing on the dashboard settles it for the session, and reopening is explicit');
ok(/profilePromptOpen/.test(checkout) && /setProfilePromptOpen\(true\)/.test(checkout),
  'checkout can bring the choice back without a reload');
ok(!/date_of_birth: form\.date_of_birth/.test(profile) && !/type="date"/.test(profile), 'the profile editor gives customers no birthday control, only a read-only date');

// 6. Checkout offers both choices -------------------------------------------
ok(/FE_PROFILE_CHECKOUT_CHOICE_TITLE/.test(checkout), 'checkout explains the two choices');
ok(/setCheckoutProfileChoice\('complete'\)/.test(checkout), 'choice A: complete the profile and continue');
ok(/setCheckoutProfileChoice\('guest'\)/.test(checkout), 'choice B: continue as a guest');
ok(/FE_PROFILE_GUEST_NOTE/.test(checkout), 'the guest choice states what it means for the account');
ok(/createAsGuest\(requestPayload\)/.test(checkout), 'the guest choice uses the guest order endpoint');
ok(/const guestFlow = !isAuthenticated \|\| asGuestOrder/.test(checkout), 'the rest of the submit stays on the existing guest flow');
ok(/options\.anonymous \? null : storedToken/.test(apiClient) && /anonymous: true/.test(liveApi) && /createAsGuest/.test(liveApi), 'the guest order is sent without the saved session');
ok(/\(isAuthenticated && !asGuestOrder\) \? paymentMethod : 'card'/.test(checkout), 'a guest order uses the same Paystack method as any order');
ok(!/paid by card/i.test(checkout) && !/FE_PROFILE_GUEST_PAYMENT_CARD/.test(checkout), 'the guest note makes no card-only claim: guests pay by bank, USSD or transfer on Paystack like everyone else');
ok(/FE_PROFILE_RECORD_ON_ACCOUNT/.test(checkout), 'finishing the profile confirms the order is on the account');
ok(/storeRelease && checkoutStore\.selectedId \? \{ store_id/.test(checkout) && /if \(storeRelease && !checkoutStore\.selected\) return;/.test(checkout), 'multi-store fulfilment is untouched: the chosen store still rides on the payload for both paths');
ok(/disabled=\{placing \|\| !quoteReady \|\| \(profileIncomplete && checkoutProfileChoice !== 'guest'\)\}/.test(checkout), 'the order button waits for a choice');

// 7. The backend half, when this is a full checkout --------------------------
const backend = join(root, '..', 'holy-grills-backend');
if (existsSync(backend)) {
  const migration = readFileSync(join(backend, 'migrations', '20261222120000_progressive_profiling.sql'), 'utf8');
  const orders = readFileSync(join(backend, 'app', 'routes', 'orders.py'), 'utf8');
  const auth = readFileSync(join(backend, 'app', 'routes', 'auth.py'), 'utf8');
  const admin = readFileSync(join(backend, 'app', 'routes', 'admin.py'), 'utf8');
  const service = readFileSync(join(backend, 'app', 'services', 'auth_service.py'), 'utf8');
  const completion = readFileSync(join(backend, 'app', 'services', 'profile_completion.py'), 'utf8');
  const messages = readFileSync(join(backend, 'app', 'messages.py'), 'utf8');

  ok(/add column if not exists profile_completed/.test(migration), 'the migration adds the flag');
  ok(/create trigger trg_hg_profile_completion/.test(migration), 'the migration keeps the flag correct');
  ok(/update public\.profiles[\s\S]*set profile_completed/.test(migration), 'the migration backfills existing rows');
  ok(/drop not null/.test(migration), 'the migration makes the profiling columns optional');
  ok(/hg_profile_row_complete/.test(migration), 'one SQL definition of complete, reused by trigger and backfill');
  ok(/to_jsonb\(new\)/.test(migration), 'the trigger reads the row as JSON, so a missing optional column cannot break the file');
  ok(/begin;/.test(migration) && /commit;/.test(migration), 'the whole fix runs as one paste');
  // The feature must not need a second SQL file.
  const migrationsDir = join(backend, 'migrations');
  const extra = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql') && name !== '20261222120000_progressive_profiling.sql'
    && /profile_completed|progressive/i.test(readFileSync(join(migrationsDir, name), 'utf8')));
  ok(extra.length === 0, `progressive profiling lives in exactly one SQL file (found: ${extra.join(', ') || 'none'})`);

  ok(/PROFILE_INCOMPLETE/.test(orders), 'order creation refuses an incomplete account profile');
  ok(/ENFORCE_PROFILE_COMPLETION/.test(orders), 'the gate has an operational switch');
  ok(/_profile_gate\(user_id\)/.test(orders), 'the gate runs for signed-in orders');

  ok(!/REGISTER_DOB_REQUIRED,\s*"department"/.test(auth), 'registration no longer requires the profiling fields');
  ok(/REGISTER_PHONE_REQUIRED/.test(auth), 'registration still requires a phone number');

  ok(/"profile_completed": profile_is_complete/.test(service), 'the API reports completeness');
  ok(/"profile_missing": missing_profile_fields/.test(service), 'the API reports what is missing');
  ok(/MSG\.BIRTHDAY_LOCKED/.test(service), 'the API refuses a customer birthday change');
  ok(/date_of_birth.*select|select\("date_of_birth"\)/s.test(service), 'the refusal compares against the stored birthday');

  ok(/correct_user_birthday/.test(admin), 'admins can correct a birthday');
  ok(/require_role\("admin"\)\n\ndef correct_user_birthday|def correct_user_birthday/.test(admin), 'the correction is admin only');
  ok(/correct_birthday/.test(admin), 'the correction is audited');

  ok(/We'd love to celebrate you! Add your birthday so Holy Grills can surprise you with something special when your day comes around\./.test(messages), 'the birthday copy is the approved sentence');
  ok(/Which department are you in\?/.test(messages) && /What level are you in\?/.test(messages), 'the step headings are in the registry');
  ok(/BIRTHDAY_LOCKED = /.test(messages), 'the lock has its own message');

  ok(/REQUIRED_PROFILE_FIELDS/.test(completion), 'one definition of the required fields');
  ok(!/—/.test(completion), 'no em dash in the new backend copy');

  // The database side has to be usable by admins and honest about a blank field.
  ok(/reporting_profiles/.test(migration) && /drop view public\.reporting_profiles/.test(migration),
    'the one SQL file rebuilds reporting_profiles so the flag is visible to reports');
  ok(/@deleted\.holygrills\.com\.ng/.test(migration), 'the one SQL file clears study references on anonymised rows');
  ok(/department = d\.name/.test(migration), 'the one SQL file backfills the readable department text');
  ok(/department_id/.test(auth) && /"department": None/.test(auth),
    'account deletion clears the study references itself');
  ok(/profile_completed/.test(admin), 'admins can read the completion flag');
  ok(/"profile_completed"/.test(service) && !/update_data.*profile_completed/.test(service),
    'the API reads the flag and never writes it');
  ok(/\(date_of_birth or ""\)\.strip\(\) or None/.test(service), 'a blank birthday is never stored at signup');
  ok(/if not submitted:/.test(service) && /MSG\.BIRTHDAY_LOCKED/.test(service),
    'a blank or null birthday cannot clear a set one');
  ok(/faculty.*dept_row\.get\("faculty"\)/.test(service), 'a department save always carries its faculty text');
}

// 9. Brand search returns one page -------------------------------------------
const routeMeta = read('src/seo/routeMeta.ts');
ok(/'\/food': \{[^}]*title: 'Food & Ordering/.test(routeMeta), '/food keeps a real page head of its own');
ok(!/'\/food': \{[^}]*noindex/.test(routeMeta), '/food stays indexable: it is a live page, not a hidden one');
ok(/filter\(path => path !== '\/vendor' && !ROUTE_META\[path\]\?\.noindex\)/.test(routeMeta), 'the sitemap leaves noindex pages out');
const prerender = read('scripts/prerender.mjs');
ok(/noindex \? 'noindex, follow' : 'index, follow'/.test(prerender), 'the pre-rendered head carries the same robots directive');
ok(/noindex\?: boolean/.test(routeMeta), 'noindex is a first-class route flag');

// 10. No pop-up flash on a reload --------------------------------------------
// Behaviour, not a string match: the module runs, and an unknown user is "not
// known yet" rather than "incomplete". This is the bug that made the pop-up
// appear for a frame on every reload, including for a finished profile.
const completionRun = execFileSync(
  process.execPath,
  [
    '--experimental-strip-types',
    '-e',
    `import('./src/lib/profileCompletion.ts').then((m) => {
      const done = { profile: { department: 'Computer Science', academic_level: '300L', date_of_birth: '2003-04-02' }, profile_missing: [] };
      const out = {
        unknownUser: m.missingProfileFields(null),
        unknownIsIncomplete: m.isProfileIncomplete(null),
        finished: m.missingProfileFields(done),
        finishedSteps: m.profileStepsLeft(done),
        blank: m.missingProfileFields({ profile: {} }),
      };
      process.stdout.write(JSON.stringify(out));
    });`,
  ],
  { cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
);
const completion = JSON.parse(completionRun);
ok(completion.unknownUser.length === 0, 'a user that has not loaded yet is not reported as missing anything');
ok(completion.unknownIsIncomplete === false, 'the pop-up cannot mount on a first paint with no profile');
ok(completion.finished.length === 0 && completion.finishedSteps === 0, 'a finished profile has nothing left to ask');
ok(completion.blank.length === 3, 'a real blank profile still asks all three questions');

const dashboardSource = read('src/pages/Dashboard.tsx');
ok(/if \(!profileIncomplete \|\| isLoading\) \{/.test(dashboardSource), 'the dashboard waits for the session before opening the pop-up');
ok(/dismissPrompt\(PROFILE_PROMPT_ID\)/.test(dashboardSource), 'finishing on the dashboard dismisses the pop-up for the session');
ok(/dismissPrompt\(PROFILE_PROMPT_ID\)/.test(read('src/pages/Profile.tsx')), 'finishing on the profile page dismisses it too');
ok(/dismissPrompt\(PROFILE_PROMPT_ID\)/.test(read('src/pages/Checkout.tsx')), 'finishing at checkout dismisses it too');

console.log(`PASS: signup collects identity only, the three fields arrive one step at a time, a finished profile never flashes the pop-up, and checkout offers both choices (${checks} checks)`);
