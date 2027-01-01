import { useEffect, useState } from 'react';
import { AlarmClock, Bell, Check } from 'lucide-react';
import { teamApi } from './api';
import { alarmCapability, askForAlarmPermission, openExactAlarmSettings, scheduleDailyAlarm, type AlarmCapability } from '@/native/dailyAlarm';
import { msg } from '@/lib/messages';

/**
 * The member's own daily alarm — one a day, at a time they choose.
 *
 * Deliberately not the same thing as the three team notifications. Notifications
 * ask "did you actually do it?" at fixed hours the workspace sets. This is the
 * member's own nudge: set it before you start or before you sleep, and when it
 * sounds you go and do the day's work. They pick the time; the system does the
 * rest, and nothing about it is reviewed by anybody.
 *
 * Plain words, no jargon: "one a day" and "at the time you choose" are the whole
 * idea, and the screen should say both without being read twice.
 */
const DAYS = [
  { n: 1, label: 'Mon' }, { n: 2, label: 'Tue' }, { n: 3, label: 'Wed' },
  { n: 4, label: 'Thu' }, { n: 5, label: 'Fri' }, { n: 6, label: 'Sat' }, { n: 7, label: 'Sun' },
];
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const minutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export default function AlarmCard() {
  const [state, setState] = useState<{ minute_of_day: number; days: number[]; enabled: boolean; version: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  // What this device can actually do. Read once, then again after the member
  // grants something, so the card never claims to ring when it cannot.
  const [capability, setCapability] = useState<AlarmCapability | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const raw: any = await teamApi.alarm();
        if (!live) return;
        setState({
          minute_of_day: Number(raw?.minute_of_day ?? 1200),
          days: Array.isArray(raw?.days) ? raw.days.map(Number) : [1, 2, 3, 4, 5, 6],
          enabled: raw?.enabled !== false,
          version: Number(raw?.version ?? 0),
        });
      } catch {
        // A member with no alarm row yet still gets a working card, not an error:
        // the default is the same one the database would hand back.
        if (live) setState({ minute_of_day: 1200, days: [1, 2, 3, 4, 5, 6], enabled: true, version: 0 });
      }
    })();
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const cap = await alarmCapability();
      if (live) setCapability(cap);
      // Re-register on load: Android drops pending alarms on reboot, and a
      // member who set theirs last month should still be reminded today.
      if (cap.available && cap.ready && state?.enabled) {
        await scheduleDailyAlarm({ minuteOfDay: state.minute_of_day, days: state.days, enabled: true });
      }
    })();
    return () => { live = false; };
  }, [state?.enabled, state?.minute_of_day, state?.days?.join(',')]);

  /** Give the new time to the phone as well as the database. */
  const register = async (next: { minute_of_day: number; days: number[]; enabled: boolean }) => {
    if (!capability?.available || !capability.ready) return;
    await scheduleDailyAlarm({ minuteOfDay: next.minute_of_day, days: next.days, enabled: next.enabled });
  };

  const save = async (next: { minute_of_day: number; days: number[]; enabled: boolean }) => {
    setState((s) => (s ? { ...s, ...next } : s));
    setSaving(true); setError(''); setSaved(false);
    try {
      const raw: any = await teamApi.saveAlarm({ ...next, version: state?.version });
      if (raw?.version !== undefined) setState((s) => (s ? { ...s, ...next, version: raw.version } : s));
      await register(next);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch {
      setError(msg('FE_TEAM_ALARM_SAVE_FAILED', 'That did not save. Check your connection and try again.'));
    } finally { setSaving(false); }
  };

  if (!state) return null;
  const toggleDay = (n: number) => {
    const days = state.days.includes(n) ? state.days.filter((d) => d !== n) : [...state.days, n].sort((a, b) => a - b);
    void save({ ...state, days });
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-3.5">
      <div className="flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
          <AlarmClock className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-sm font-extrabold">{msg('FE_TEAM_ALARM_TITLE', 'Your daily alarm')}</h2>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {msg('FE_TEAM_ALARM_HELP', 'One a day, at the time you choose — before you start or before you sleep, so you remember to do the day’s work. Only the time is yours to change; the rest runs itself.')}
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-1.5 text-[11px] font-bold">
          <input type="checkbox" checked={state.enabled} disabled={saving}
            onChange={(e) => void save({ ...state, enabled: e.target.checked })} />
          {msg('FE_TEAM_ALARM_ON', 'On')}
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-[11px] font-bold">
          {msg('FE_TEAM_ALARM_TIME', 'Sound at')}
          <input type="time" className="team-input ml-2 !w-auto" value={clock(state.minute_of_day)} disabled={saving || !state.enabled}
            onChange={(e) => void save({ ...state, minute_of_day: minutes(e.target.value) })} />
        </label>
        <span className="text-[10px] font-bold text-muted-foreground">{msg('FE_TEAM_ALARM_ONCE', 'once a day, in your own time')}</span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={msg('FE_TEAM_ALARM_DAYS', 'Days the alarm sounds')}>
        {DAYS.map((d) => (
          <button key={d.n} type="button" disabled={saving || !state.enabled} onClick={() => toggleDay(d.n)}
            aria-pressed={state.days.includes(d.n)}
            className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition disabled:opacity-40 ${
              state.days.includes(d.n) ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}>
            {d.label}
          </button>
        ))}
      </div>

      {/* What the phone still needs before this can ring. Said plainly, with the
          one action that fixes it, because a switch that silently cannot fire is
          worse than no switch. On the website it says so and points at the app. */}
      {capability && !capability.available && (
        <p className="mt-2 rounded-lg bg-secondary px-2.5 py-1.5 text-[10px] leading-snug">
          {msg('FE_TEAM_ALARM_WEB_ONLY', 'Your time is saved. The alarm itself rings in the Holy Grills app — a browser cannot wake your phone. Install the app to have it sound.')}
        </p>
      )}
      {capability?.available && !capability.notificationsGranted && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5">
          <p className="text-[10px] leading-snug">{msg('FE_TEAM_ALARM_NEED_NOTIFICATIONS', 'Android needs permission to show the reminder. Without it the alarm is set and then dropped before you see it.')}</p>
          <button type="button" className="mt-1 rounded-md bg-primary px-2 py-1 text-[10px] font-extrabold text-white"
            onClick={async () => { if (await askForAlarmPermission()) setCapability(await alarmCapability()); }}>
            {msg('FE_TEAM_ALARM_ALLOW', 'Allow notifications')}
          </button>
        </div>
      )}
      {capability?.available && capability.notificationsGranted && !capability.exactAlarmAllowed && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5">
          <p className="text-[10px] leading-snug">{msg('FE_TEAM_ALARM_NEED_EXACT', 'To sound at the exact minute, Android wants “Alarms & reminders” allowed. Without it the alarm still comes, just not to the minute.')}</p>
          <button type="button" className="mt-1 rounded-md border border-border px-2 py-1 text-[10px] font-extrabold"
            onClick={async () => { await openExactAlarmSettings(); setCapability(await alarmCapability()); }}>
            {msg('FE_TEAM_ALARM_OPEN_SETTINGS', 'Allow exact time')}
          </button>
        </div>
      )}

      <p className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
        {saved ? <><Check className="h-3 w-3 text-success" aria-hidden="true" />{msg('FE_TEAM_ALARM_SAVED', 'Saved')}</> : null}
        {!saved && <><Bell className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_ALARM_APART', 'This is separate from the team’s three check-up notifications.')}</>}
      </p>
      {error && <p role="alert" className="mt-1 text-[10px] font-bold text-destructive">{error}</p>}
    </section>
  );
}
