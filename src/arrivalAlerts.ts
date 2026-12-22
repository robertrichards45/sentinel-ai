/** Heads-ups before you ask (see arrivalAlertsCore): reads the next day and a half of the calendar when Alice opens,
 *  works out drive times and the forecast, and schedules local notifications. Only with notification permission
 *  already granted; never prompts. Re-plans at most every 20 minutes. */
import * as Calendar from 'expo-calendar';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { getSettings } from './settings';
import { driveMinutes, here } from './places';
import { planHeadsUps, type Forecast, type HeadsUpEvent } from './arrivalAlertsCore';
import { note } from './diary';

let last = 0, running = false;

async function forecastAt(lat: number, lon: number, when: number): Promise<Forecast> {
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation_probability,temperature_2m,weather_code&temperature_unit=fahrenheit&forecast_days=3&timeformat=unixtime`);
    const j: any = await r.json();
    const t: number[] = j?.hourly?.time ?? []; if (!t.length) return null;
    let i = 0; for (let k = 0; k < t.length; k++) if (Math.abs(t[k] * 1000 - when) < Math.abs(t[i] * 1000 - when)) i = k;
    const code = Number(j.hourly.weather_code?.[i]);
    return { rainChance: Number(j.hourly.precipitation_probability?.[i]), tempF: Number(j.hourly.temperature_2m?.[i]), snow: [71, 73, 75, 77, 85, 86].includes(code) };
  } catch { return null; }
}

export async function refreshHeadsUps(force = false): Promise<number> {
  if (running || (!force && Date.now() - last < 20 * 60000)) return 0;
  if (getSettings().privacyMode) return 0;
  running = true; last = Date.now();
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return 0;
    if ((await Calendar.getCalendarPermissions()).status !== 'granted') return 0;
    const now = Date.now(), to = new Date(now + 48 * 3600000);
    const cals = await Calendar.getCalendars('event' as any);
    const raw: any[] = cals.length ? await Calendar.listEvents(cals, new Date(now), to) : [];
    const events: HeadsUpEvent[] = raw.map((e) => ({ id: String(e.id), title: String(e.title || ''), start: new Date(e.startDate).getTime(), allDay: !!e.allDay, location: String(e.location || '').trim() || undefined }));
    const drive: Record<string, number | null> = {}, weather: Record<string, Forecast> = {};
    const me = await here();
    for (const e of events.filter((x) => x.location && !x.allDay).slice(0, 8)) {
      try {
        const spot = (await Location.geocodeAsync(e.location!))[0];
        if (!spot) continue;
        drive[e.id] = await driveMinutes({ title: e.location!, lat: spot.latitude, lon: spot.longitude });
        weather[e.id] = await forecastAt(spot.latitude, spot.longitude, e.start);
      } catch { /* that place couldn't be found */ }
    }
    if (me) for (const e of events) if (!(e.id in weather) && e.start - now < 24 * 3600000) weather[e.id] = null;
    const plan = planHeadsUps(events, drive, weather, now);
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    const mine = pending.filter((n) => (n.content.data as any)?.headsUp === true);
    const want = new Set(plan.map((h) => h.key));
    for (const n of mine) if (!want.has((n.content.data as any)?.key)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    const have = new Set(mine.map((n) => (n.content.data as any)?.key));
    let added = 0;
    for (const h of plan) {
      if (have.has(h.key)) continue;
      await Notifications.scheduleNotificationAsync({ content: { title: h.title, body: h.body, data: { headsUp: true, key: h.key } }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(h.at) } });
      added++;
    }
    note('heads-ups', { n: plan.length, added });
    return plan.length;
  } catch { return 0; } finally { running = false; }
}

export function startHeadsUps() {
  setTimeout(() => void refreshHeadsUps(true), 15000);
  AppState.addEventListener('change', (s) => { if (s === 'active') void refreshHeadsUps(); });
}
