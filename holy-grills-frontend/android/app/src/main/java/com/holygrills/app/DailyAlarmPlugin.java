package com.holygrills.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.net.Uri;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;

/**
 * One reminder a day, at the time the member chose — fired by Android itself.
 *
 * This has to be native. A closed app cannot run JavaScript and a web page cannot
 * schedule an operating-system alarm, so a web-only "remind me" would silently
 * never fire. The member's time lives in the database (team_alarms) and is
 * registered here; Android then wakes the device without the app running.
 *
 * Two permissions matter, and both are asked at the moment they are needed:
 *
 *   POST_NOTIFICATIONS (Android 13+) — without it the alarm is scheduled and the
 *   notification is dropped before the member ever sees it.
 *
 *   SCHEDULE_EXACT_ALARM (Android 12+) — without it setExactAndAllowWhileIdle is
 *   not allowed and the alarm drifts by minutes. It cannot be requested with a
 *   dialog; the member has to allow "Alarms & reminders" in system settings, so
 *   this reports that state honestly instead of pretending.
 *
 * The exactness is a preference, not a hard requirement: if it is refused the
 * alarm is still set, inexactly, because a reminder a few minutes late is far
 * better than a reminder that never comes.
 */
@CapacitorPlugin(
    name = "HolyGrillsAlarm",
    permissions = {
        @com.getcapacitor.annotation.Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS })
    })
public class DailyAlarmPlugin extends Plugin {
    static final String CHANNEL_ID = "holy_grills_daily_alarm";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_BODY = "body";

    @Override public void load() {
        super.load();
        // The channel must exist before the first notification, and creating it
        // twice is harmless.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getContext().getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Daily reminder", NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("Your one reminder a day, at the time you chose.");
                manager.createNotificationChannel(channel);
            }
        }
    }

    /** What the screen must ask the member for, and whether it can already fire. */
    @PluginMethod public void status(PluginCall call) {
        JSObject result = new JSObject();
        boolean notificationsGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationsGranted = ContextCompat.checkSelfPermission(getContext(),
                Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }
        boolean exactAllowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            exactAllowed = manager != null && manager.canScheduleExactAlarms();
        }
        result.put("notificationsGranted", notificationsGranted);
        result.put("exactAlarmAllowed", exactAllowed);
        // True only when both are in place: the screen uses this to decide
        // whether to say "working" or to explain what is still needed.
        result.put("ready", notificationsGranted && exactAllowed);
        result.put("scheduled", getContext().getSharedPreferences("holy_grills_alarm", Context.MODE_PRIVATE)
            .getBoolean("scheduled", false));
        call.resolve(result);
    }

    /** Ask for the notification permission. The exact-alarm one cannot be a dialog. */
    @PluginMethod public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermission");
            return;
        }
        status(call);
    }

    @com.getcapacitor.annotation.PermissionCallback private void notificationPermission(PluginCall call) {
        status(call);
    }

    /** Open the system screen where "Alarms & reminders" is allowed. */
    @PluginMethod public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } catch (Exception ignored) {
                // Some builds hide this screen. The alarm still works in-exactly,
                // so a failure here is not worth blocking the member over.
            }
        }
        status(call);
    }

    /**
     * Register the alarm. Called with the member's own time and days.
     *
     * days is ISO-1..7 (Monday = 1). When it is empty the alarm is cancelled.
     */
    @PluginMethod public void schedule(PluginCall call) {
        Integer minuteOfDay = call.getInt("minuteOfDay");
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", Boolean.TRUE));
        JSArray days = call.getArray("days", new JSArray());
        String title = call.getString("title", "Time for today's work");
        String body = call.getString("body", "One tap in the app and today is done.");

        if (minuteOfDay == null || minuteOfDay < 0 || minuteOfDay > 1439) {
            call.reject("minuteOfDay must be between 0 and 1439");
            return;
        }

        Set<Integer> wanted = new HashSet<>();
        if (days != null) {
            for (int i = 0; i < days.length(); i++) {
                try {
                    int day = Integer.parseInt(String.valueOf(days.get(i)));
                    if (day >= 1 && day <= 7) wanted.add(day);
                } catch (NumberFormatException | org.json.JSONException ignored) {
                    // Refuse rather than guess: a malformed day must not become 1.
                }
            }
        }

        AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        if (manager == null) { call.reject("Alarm service unavailable"); return; }

        // Always clear the seven first: a day the member switched off must stop
        // ringing, and replacing one pending intent at a time leaves the others.
        for (int day = 1; day <= 7; day++) manager.cancel(pendingIntent(day));

        boolean scheduledAny = false;
        if (enabled && !wanted.isEmpty()) {
            for (Integer day : wanted) {
                long at = nextOccurrence(day, minuteOfDay);
                PendingIntent intent = pendingIntent(day);
                boolean exact = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) exact = manager.canScheduleExactAlarms();
                try {
                    if (exact) {
                        manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
                    } else {
                        // Inexact on purpose rather than refusing to schedule: a
                        // reminder a few minutes late still does its job.
                        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
                    }
                    scheduledAny = true;
                } catch (SecurityException denied) {
                    // Exact alarms refused at the last moment: fall back once.
                    manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
                    scheduledAny = true;
                }
            }
        }

        StringBuilder csv = new StringBuilder();
        for (Integer day : wanted) {
            if (csv.length() > 0) csv.append(',');
            csv.append(day);
        }
        getContext().getSharedPreferences("holy_grills_alarm", Context.MODE_PRIVATE)
            .edit()
            .putBoolean("scheduled", scheduledAny)
            .putInt("minuteOfDay", minuteOfDay)
            .putBoolean("enabled", enabled)
            .putString("days", csv.toString())
            .putString("title", title)
            .putString("body", body)
            .apply();

        // The soonest of the chosen days, not whichever one the set happened to
        // iterate first — the UI shows this back as "next reminder at ...".
        long soonest = 0;
        for (Integer day : wanted) {
            long at = nextOccurrence(day, minuteOfDay);
            if (soonest == 0 || at < soonest) soonest = at;
        }

        JSObject result = new JSObject();
        result.put("scheduled", scheduledAny);
        result.put("days", wanted.size());
        result.put("nextAt", scheduledAny ? soonest : 0);
        call.resolve(result);
    }

    @PluginMethod public void cancel(PluginCall call) {
        AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        if (manager != null) for (int day = 1; day <= 7; day++) manager.cancel(pendingIntent(day));
        getContext().getSharedPreferences("holy_grills_alarm", Context.MODE_PRIVATE)
            .edit().putBoolean("scheduled", false).apply();
        JSObject result = new JSObject();
        result.put("scheduled", false);
        call.resolve(result);
    }

    private PendingIntent pendingIntent(int isoDay) {
        Intent intent = new Intent(getContext(), DailyAlarmReceiver.class);
        intent.setAction("com.holygrills.app.DAILY_ALARM");
        intent.putExtra("isoDay", isoDay);
        // A distinct request code per day, so cancelling day 7 cannot cancel day 1.
        return PendingIntent.getBroadcast(getContext(), 1000 + isoDay, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The next time this weekday+minute actually occurs, in device local time. */
    static long nextOccurrence(int isoDay, int minuteOfDay) {
        Calendar now = Calendar.getInstance();
        Calendar target = Calendar.getInstance();
        target.set(Calendar.HOUR_OF_DAY, minuteOfDay / 60);
        target.set(Calendar.MINUTE, minuteOfDay % 60);
        target.set(Calendar.SECOND, 0);
        target.set(Calendar.MILLISECOND, 0);
        // Calendar.SUNDAY is 1 and ISO Sunday is 7; this maps one to the other.
        int calendarDay = isoDay % 7 + 1;
        int delta = (calendarDay - now.get(Calendar.DAY_OF_WEEK) + 7) % 7;
        target.add(Calendar.DAY_OF_YEAR, delta);
        if (delta == 0 && !target.after(now)) target.add(Calendar.DAY_OF_YEAR, 7);
        return target.getTimeInMillis();
    }

    /**
     * Android drops every scheduled alarm when the phone restarts. Without this
     * the member's alarm would quietly stop for good the first time they reboot,
     * which is the worst kind of failure: nothing looks broken.
     */
    public static class BootReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent == null ? null : intent.getAction();
            if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)) return;
            try {
                android.content.SharedPreferences prefs =
                    context.getSharedPreferences("holy_grills_alarm", Context.MODE_PRIVATE);
                if (!prefs.getBoolean("enabled", false)) return;
                int minuteOfDay = prefs.getInt("minuteOfDay", -1);
                String csv = prefs.getString("days", "");
                if (minuteOfDay < 0 || csv == null || csv.isEmpty()) return;

                AlarmManager manager =
                    (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
                if (manager == null) return;
                boolean exact = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    exact = manager.canScheduleExactAlarms();
                }
                for (String part : csv.split(",")) {
                    int day;
                    try {
                        day = Integer.parseInt(part.trim());
                    } catch (NumberFormatException ignored) {
                        continue; // a corrupt entry must not stop the rest
                    }
                    if (day < 1 || day > 7) continue;
                    Intent fire = new Intent(context, DailyAlarmReceiver.class);
                    fire.setAction("com.holygrills.app.DAILY_ALARM");
                    PendingIntent pi = PendingIntent.getBroadcast(context, 1000 + day, fire,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    long at = nextOccurrence(day, minuteOfDay);
                    try {
                        if (exact) {
                            manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                        } else {
                            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                        }
                    } catch (SecurityException denied) {
                        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                    }
                }
            } catch (Exception ignored) {
                // Never crash the phone's boot for a reminder.
            }
        }
    }

    /**
     * Fires at the member's time, then re-arms itself for the same weekday a week
     * later. An alarm that only fires once would be a reminder for a single day.
     */
    public static class DailyAlarmReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            try {
                NotificationManager manager =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID, "Daily reminder", NotificationManager.IMPORTANCE_DEFAULT);
                    manager.createNotificationChannel(channel);
                }
                Intent open = new Intent(context, MainActivity.class);
                open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent tap = PendingIntent.getActivity(context, 0, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(context, CHANNEL_ID)
                    : new Notification.Builder(context);
                builder.setSmallIcon(android.R.drawable.ic_popup_reminder)
                    .setContentTitle("Time for today's work")
                    .setContentText("Open Holy Grills and tap the day done — it takes a second.")
                    .setAutoCancel(true)
                    .setContentIntent(tap);
                if (manager != null) manager.notify(4201, builder.build());

                // Re-arm this same weekday for next week before returning. The
                // alarm fired, so its PendingIntent is spent; without this the
                // member gets exactly one reminder and then silence.
                int day = intent == null ? 0 : intent.getIntExtra("isoDay", 0);
                if (day < 1 || day > 7) return;
                Intent again = new Intent(context, DailyAlarmReceiver.class);
                again.setAction("com.holygrills.app.DAILY_ALARM");
                again.putExtra("isoDay", day);
                PendingIntent self = PendingIntent.getBroadcast(context, 1000 + day, again,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                AlarmManager alarms =
                    (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
                if (alarms == null) return;
                android.content.SharedPreferences prefs =
                    context.getSharedPreferences("holy_grills_alarm", Context.MODE_PRIVATE);
                if (!prefs.getBoolean("enabled", false)) return;
                int minuteOfDay = prefs.getInt("minuteOfDay", -1);
                if (minuteOfDay < 0) return;
                boolean exact = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    exact = alarms.canScheduleExactAlarms();
                }
                long at = nextOccurrence(day, minuteOfDay);
                try {
                    if (exact) {
                        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, self);
                    } else {
                        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, self);
                    }
                } catch (SecurityException denied) {
                    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, self);
                }
            } catch (Exception ignored) {
                // A notification that cannot be shown must never crash the app.
            }
        }
    }
}
