/**
 * test-install-targeting — the install ask recommends the right thing per device.
 * ============================================================================
 * "Install" used to mean one thing everywhere: try the browser prompt, and if
 * there is none, open a sheet that talks about the browser menu. On Android that
 * left the APK we actually publish unreachable from the button, and on iOS the
 * sheet had to guess whether it was iOS at all.
 *
 * The rule now lives in one import-free module, `src/native/installTarget.ts`,
 * so it can be tested in node the same way the prompt store is:
 *
 *   Android -> /android (the app download)
 *   iOS     -> the Add to Home Screen steps
 *   desktop -> the browser prompt, then the browser-menu help
 *
 * Run: `npm run test:install-targeting` (part of `npm run build`).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const out = join(root, 'node_modules', '.cache-install-target.mjs');

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  if (!condition) throw new Error(message);
};

execFileSync(join(root, 'node_modules', '.bin', 'esbuild'), [
  join(root, 'src/native/installTarget.ts'),
  '--format=esm',
  `--outfile=${out}`,
]);

try {
  const { installTarget, ANDROID_APP_PATH } = await import(out);
  const UA = {
    androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidSamsung: 'Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
    iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ipadDesktopUA: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };

  // 1. Android gets the app download -------------------------------------
  ok(installTarget({ userAgent: UA.androidChrome }) === 'android-app', 'Android Chrome is offered the Android app');
  ok(installTarget({ userAgent: UA.androidSamsung }) === 'android-app', 'Samsung Internet on Android too');
  ok(ANDROID_APP_PATH === '/android', 'the Android route is /android, the page that has the APK');

  // 2. iOS gets Add to Home Screen ---------------------------------------
  ok(installTarget({ userAgent: UA.iphoneSafari }) === 'ios-home', 'iPhone Safari is offered Add to Home Screen');
  ok(installTarget({ userAgent: UA.ipadDesktopUA, maxTouchPoints: 5 }) === 'ios-home',
    'iPadOS 13+ reports a Mac user agent, and the touch points still give it away');
  ok(installTarget({ userAgent: UA.macSafari, maxTouchPoints: 0 }) === 'browser',
    'a real Mac is not an iPad');

  // 3. Everything else is the browser ------------------------------------
  ok(installTarget({ userAgent: UA.windowsChrome }) === 'browser', 'desktop gets the browser route');
  ok(installTarget({ userAgent: '' }) === 'browser', 'an unknown browser gets the browser route');

  // 4. The UI obeys the rule ---------------------------------------------
  const chip = read('src/components/InstallChip.tsx');
  const prompt = read('src/components/InstallPrompt.tsx');
  ok(/installTarget\(\)/.test(chip), 'the chip asks the platform rule before it renders');
  ok(/if \(target === 'android-app'\)[\s\S]{0,400}<Link to=\{ANDROID_APP_PATH\}/.test(chip),
    'on Android the chip is a link to the app download, not a help sheet');
  ok(!/target === 'android-app'[\s\S]{0,200}hg:install-help/.test(chip),
    'Android does not fall through to the browser instructions');
  ok(/installTarget\(\)/.test(prompt), 'the sheet asks the same rule');
  ok(/setSheet\('android'\)/.test(prompt) && /setSheet\('ios'\)/.test(prompt) && /setSheet\('browser'\)/.test(prompt),
    'the sheet has an Android, an iOS and a browser branch');
  ok(/FE_ANDROID_SHEET_CTA/.test(prompt) && /ANDROID_APP_PATH/.test(prompt),
    'the Android sheet offers the download page');
  ok(!/if \(apk && !isIOS\)/.test(prompt), 'no single "download unless iOS" shortcut is left behind');

  // 5. The copy exists in the registry, not only in the bundle ------------
  const messages = read('../holy-grills-backend/app/messages.py');
  for (const key of ['FE_INSTALL_GET_APP', 'FE_ANDROID_SHEET_SUBTITLE', 'FE_ANDROID_SHEET_BODY', 'FE_ANDROID_SHEET_CTA', 'FE_ANDROID_SHEET_ALT']) {
    ok(new RegExp(`^    ${key} = `, 'm').test(messages), `${key} is in the message registry`);
  }

  console.log(`PASS: Android is offered the app download, iOS the home screen steps, desktop the browser route (${checks} checks)`);
} finally {
  rmSync(out, { force: true });
}
