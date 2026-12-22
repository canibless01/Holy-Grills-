import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';

/**
 * The daily alarm, as the phone understands it.
 *
 * A browser cannot schedule an operating-system alarm, and a closed app cannot
 * run JavaScript, so on the website this reports "not available" instead of
 * pretending. In the app it hands the member's time to Android, which then wakes
 * the device without the app running.
 */
type AlarmStatus = {
  notificationsGranted: boolean;
  exactAlarmAllowed: boolean;
  ready: boolean;
  scheduled: boolean;
};

type PlannedAlarm = {
  minuteOfDay: number;
  days: number[];
  enabled: boolean;
  title?: string;
  body?: string;
};

const nearMiss = (message: string) => /not implemented|not available|plugin/i.test(String(message));

const alarm = registerPlugin<{
  status(): Promise<AlarmStatus>;
  requestPermission(): Promise<AlarmStatus>;
  openExactAlarmSettings(): Promise<AlarmStatus>;
  schedule(options: PlannedAlarm): Promise<{ scheduled: boolean; days: number; nextAt: number }>;
  cancel(): Promise<{ scheduled: boolean }>;
}>('HolyGrillsAlarm');

export type AlarmCapability =
  | { available: false; reason: 'web' }
  | ({ available: true } & AlarmStatus);

/** Whether this build can actually ring, and what it still needs. */
export async function alarmCapability(): Promise<AlarmCapability> {
  if (!isNativeApp()) return { available: false, reason: 'web' };
  try {
    return { available: true, ...(await alarm.status()) };
  } catch (error) {
    // An older installed APK without this plugin. Honest, not a crash.
    if (nearMiss(error)) return { available: true, notificationsGranted: false, exactAlarmAllowed: false, ready: false, scheduled: false };
    throw error;
  }
}

export async function askForAlarmPermission() {
  if (!isNativeApp()) return null;
  return alarm.requestPermission();
}

export async function openExactAlarmSettings() {
  if (!isNativeApp()) return null;
  return alarm.openExactAlarmSettings();
}

/**
 * Register the member's time with Android. Returns false when the platform
 * cannot do it at all, so the caller can say so rather than claim success.
 */
export async function scheduleDailyAlarm(plan: PlannedAlarm): Promise<boolean> {
  if (!isNativeApp()) return false;
  const result = await alarm.schedule(plan);
  return !!result?.scheduled;
}

export async function cancelDailyAlarm() {
  if (!isNativeApp()) return false;
  const result = await alarm.cancel();
  return !result?.scheduled;
}
