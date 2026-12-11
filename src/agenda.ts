/** What's coming up: calendar events and unfinished reminders for the next few days, spoken naturally. */
import * as Calendar from 'expo-calendar';
import { calendarWindow } from './calendarRange';

const day = (d: Date) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((that.getTime() - today.getTime()) / 86400000);
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
};
const time = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export type AgendaItem = { when: Date; text: string };

export async function agendaItems(days = 7, access?: { calendar: boolean; reminders: boolean }, askPermission = true): Promise<AgendaItem[]> {
  const from = new Date();from.setHours(0,0,0,0);const to = new Date(from);
  to.setDate(to.getDate()+Math.max(0,Math.ceil(days)-1));to.setHours(23,59,59,999);
  const items: AgendaItem[] = [];
  try {
    if ((await Calendar.getCalendarPermissions()).status === 'granted' || (askPermission && (await Calendar.requestCalendarPermissions()).status === 'granted')) {
      const cals = await Calendar.getCalendars('event' as any);
      const events = cals.length ? await Calendar.listEvents(cals, from, to) : [];
      if (access) access.calendar = cals.length>0;
      for (const e of events as any[]) {
        const start = new Date(e.startDate);
        items.push({ when: start, text: `${e.title || 'An event'} ${day(start)}${e.allDay ? '' : ' at ' + time(start)}` });
      }
    }
  } catch {}
  try {
    if ((await Calendar.getRemindersPermissions()).status === 'granted' || (askPermission && (await Calendar.requestRemindersPermissions()).status === 'granted')) {
      const lists = await Calendar.getCalendars('reminder' as any);
      let complete = true;
      for (const l of lists) {
        const rs = await l.listReminders(null, to, 'incomplete' as any).catch(() => { complete = false; return []; });
        for (const r of rs as any[]) {
          if (!r.dueDate) continue;
          const due = new Date(r.dueDate);
          if (due.getTime() < Date.now() - 86400000) continue; // ignore long-overdue clutter
          items.push({ when: due, text: `reminder: ${r.title} ${day(due)} at ${time(due)}` });
        }
      }
      if (access) access.reminders = complete;
    }
  } catch {}
  return items.sort((a, b) => a.when.getTime() - b.when.getTime());
}

export async function calendarAnswer(from: string, through?: string, query?: string, offset = 0): Promise<string> {
  const window = calendarWindow(from, through);
  if (!window) return 'Choose a valid calendar range of up to one year.';
  try {
    const access = await Calendar.getCalendarPermissions();
    const permission = !access.granted && access.canAskAgain ? await Calendar.requestCalendarPermissions() : access;
    if (!permission.granted) return 'Calendar access is needed. Open Home, then Manage calendar to check access.';
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const names = new Map(calendars.map(c => [c.id, c.title]));
    const term = query?.trim().toLocaleLowerCase();
    const events = [...new Map((calendars.length ? await Calendar.listEvents(calendars, window.start, window.end) : []).map(e=>[JSON.stringify([e.calendarId,e.id,new Date(e.startDate).getTime()]),e])).values()]
      .filter(e => !term || [e.title, e.location, names.get(e.calendarId)].some(v => v?.toLocaleLowerCase().includes(term)))
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
    if (!calendars.length) return 'No event calendars are available to Alice. Check Full Access and enabled calendar accounts on the phone.';
    if (!events.length) return 'No matching events across '+calendars.length+' accessible calendars for those dates.';
    const date = (value: string | Date) => new Date(value).toLocaleDateString([], { dateStyle: 'full' });
    const rows = events.slice(offset, offset + 20).map(e =>
      `${date(e.startDate)} · ${e.allDay ? 'All day' : time(new Date(e.startDate))} · ${e.title || 'Untitled event'} · ${names.get(e.calendarId) ?? 'Calendar'}`);
    const next = offset + rows.length;
    return [`${events.length} event(s) found across ${calendars.length} accessible calendars. Showing ${rows.length ? offset + 1 : 0}–${next}.`, ...rows,
      next < events.length ? `More events available. Use offset ${next} for the next page.` : ''].filter(Boolean).join('\n');
  } catch {
    return 'Couldn’t read the events. In Home → Manage calendar, check that Alice has Full Access.';
  }
}

export async function agendaText(days = 7): Promise<string> {
  const access = { calendar: false, reminders: false };
  const items = await agendaItems(days, access);
  const unavailable = [!access.calendar && 'calendar', !access.reminders && 'reminders'].filter(Boolean).join(' and ');
  const caveat = unavailable ? ` I couldn't check your ${unavailable}; this may be incomplete.` : '';
  if (!items.length) return (unavailable ? 'No upcoming items found in the available sources.' : days <= 1 ? 'Nothing on your calendar or reminders today.' : `Nothing coming up in the next ${days} days.`) + caveat;
  const list = items.map((i) => i.text);
  return `Coming up: ${list.join('; ')}.` + caveat;
}
