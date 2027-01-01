/**
 * Which install route this device should be offered.
 * ============================================================================
 * "Install" is not one thing:
 *
 *   Android  the app ships as an APK, so the honest recommendation is the
 *            download page (`/android`). A native browser prompt can still be
 *            used from there; the point is that an Android visitor is told about
 *            the app we actually publish for Android.
 *   iOS      there is no APK and no programmatic install at all: the only way in
 *            is Safari's Share -> Add to Home Screen, so the instructions sheet
 *            is the recommendation.
 *   other    a desktop or an unknown browser: the browser's own install menu, or
 *            the download page if they want the Android app on a phone later.
 *
 * Presentation only: no permissions, no network lookup, no stored fingerprint.
 * Kept import-free so it can be unit tested in node without a DOM.
 */
export type InstallTarget = 'android-app' | 'ios-home' | 'browser';

type Device = { userAgent?: string; platform?: string; maxTouchPoints?: number };

export function installTarget(device?: Device): InstallTarget {
  const value = device || (typeof navigator === 'undefined' ? {} : navigator);
  const userAgent = value.userAgent || '';
  if (/android/i.test(userAgent)) return 'android-app';
  // iPadOS 13 and later report a desktop Safari user agent; the touch points are
  // what still gives the device away.
  if (/iphone|ipad|ipod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && (value.maxTouchPoints || 0) > 1)) {
    return 'ios-home';
  }
  return 'browser';
}

/** Where the Android route lives. One constant so a rename cannot drift. */
export const ANDROID_APP_PATH = '/android';
