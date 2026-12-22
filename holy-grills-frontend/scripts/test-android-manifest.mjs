/**
 * Structural checks on the Android manifest that a JSON/XML parse cannot catch.
 *
 * `android:name` inside <application> is what makes a receiver a real component.
 * Declared at the <manifest> root it is not a component at all — it parses, it
 * looks right in a diff, and the alarm silently never fires. That is exactly the
 * mistake this file exists to prevent.
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const xml = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');

/** Everything between <application …> and </application>. */
const open = xml.indexOf('<application');
const close = xml.indexOf('</application>');
assert.ok(open > -1 && close > open, 'manifest must have a single <application> block');
const application = xml.slice(open, close);
const outsideApplication = xml.slice(0, open) + xml.slice(close);

const receivers = (s) => [...s.matchAll(/<receiver\b[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);

// 1. The alarm receivers must be declared as components.
const declared = receivers(application);
for (const wanted of [
  'com.holygrills.app.DailyAlarmPlugin$DailyAlarmReceiver',
  'com.holygrills.app.DailyAlarmPlugin$BootReceiver',
]) {
  assert.ok(declared.includes(wanted), `${wanted} must be inside <application>, not at the manifest root`);
}

// 2. Nothing may be declared at the root: a receiver there is inert.
for (const stray of receivers(outsideApplication)) {
  assert.fail(`${stray} is declared outside <application> and will never receive anything`);
}

// 3. The permissions the plugin actually needs, or it cannot ask for them.
for (const permission of [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
]) {
  assert.ok(xml.includes(`android:name="${permission}"`), `manifest must declare ${permission}`);
}

// 4. Boot restore is only useful if the boot broadcast is actually handled.
assert.match(
  application,
  /android\.intent\.action\.BOOT_COMPLETED/,
  'the boot receiver must subscribe to BOOT_COMPLETED or reboot restore is dead code',
);

console.log('[android-manifest] PASS — alarm receivers are declared components with their permissions');
