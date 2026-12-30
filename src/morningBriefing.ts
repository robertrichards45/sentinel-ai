/** Morning briefing at a time you pick: a daily notification, and tapping it opens Alice with today's briefing
 *  (calendar, weather, reminders, headlines) ready. iOS can't build the briefing while the app is closed, so the
 *  notification itself stays generic and the briefing is made when you open it. Not read aloud on its own, since
 *  you may be somewhere quiet or public; say "read it" or tap the orb. */
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { getSettings, onSettings, updateSettings } from './settings';
import { quietAtMinute } from './quietHoursCore';
import { pickHints, hintsPrompt, type ProactiveLevel } from './proactiveCore';
import { note } from './diary';

export function proactiveBriefingPrompt(
  agenda: { when: Date; text: string }[],
  foresee: { title: string; date: string; why: string }[],
  level: ProactiveLevel = 'light',
  now = new Date(),
): string {
  return hintsPrompt(pickHints({ now, agenda, foresee }, level));
}

let ready = false, tail: Promise<unknown> = Promise.resolve(), lastKey = '', lastTap = '';
let waiting = false;
const listeners = new Set<() => void>();
const key = () => { const s = getSettings(); return JSON.stringify([s.morningBriefing, s.briefingHour, s.briefingMinute, s.quietHours]); };

/** The app switches to Alice's screen on a tap. */
export function onBriefingTap(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** Alice's screen shows the briefing; a tap that arrived before that screen was open waits for it. */
let shower: (() => void) | null = null;
export function showBriefingWith(fn: () => void) { shower = fn; if (waiting) { waiting = false; fn(); } return () => { if (shower === fn) shower = null; }; }

export function schedule() {
  const next = tail.then(async () => {
    const s = getSettings();
    const [p, pending] = await Promise.all([Notifications.getPermissionsAsync(), Notifications.getAllScheduledNotificationsAsync()]);
    const mins = s.briefingHour * 60 + s.briefingMinute;
    const want = s.morningBriefing && p.granted && !quietAtMinute(s.quietHours, mins);
    const mine = pending.filter((n) => (n.content.data as any)?.morningBriefing === true);
    const keep = want ? mine.find((n) => (n.content.data as any)?.at === mins) : undefined;
    for (const n of mine) if (n !== keep) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    if (want && !keep) await Notifications.scheduleNotificationAsync({
      content: { title: 'Good morning', body: 'Your briefing is ready: today’s plans, weather and what’s coming up. Tap to open.', data: { morningBriefing: true, at: mins } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: s.briefingHour, minute: s.briefingMinute },
    });
    return { scheduled: want, permission: p.granted, paused: s.morningBriefing && quietAtMinute(s.quietHours, mins) };
  });
  tail = next.catch(() => note('briefing-schedule-error', {}));
  return next;
}

export async function setMorningBriefing(enabled: boolean) {
  if (enabled && !(await Notifications.getPermissionsAsync()).granted) {
    const p = await Notifications.requestPermissionsAsync();
    if (!p.granted) throw Error('Notifications are off for Alice. Turn them on in iPhone Settings → Notifications → Alice.');
  }
  await updateSettings({ morningBriefing: enabled });
  return schedule();
}

function handle(r: Notifications.NotificationResponse | null) {
  if (!r || (r.notification.request.content.data as any)?.morningBriefing !== true || !ready) return;
  const id = r.notification.request.identifier + ':' + r.notification.date;
  if (id === lastTap) return;
  lastTap = id;
  for (const fn of listeners) fn();
  if (shower) shower(); else waiting = true;
  void Notifications.clearLastNotificationResponseAsync().catch(() => {});
}
Notifications.addNotificationResponseReceivedListener(handle);
onSettings(() => { if (!ready) return; const k = key(); if (k !== lastKey) { lastKey = k; void schedule().catch(() => {}); } });
AppState.addEventListener('change', (st) => { if (ready && st === 'active') void schedule().catch(() => {}); });
export const morningBriefingReady = () => { ready = true; lastKey = key(); void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => {}); return schedule().catch(() => null); };
