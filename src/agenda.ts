/** What's coming up: calendar events and unfinished reminders for the next few days, spoken naturally. */
import * as Calendar from 'expo-calendar';
import { calendarWindow } from './calendarRange';
import { calendarSearchScore, eventZoneNote, phoneTimeZone, phoneZoneLine } from './calendarEventCore';
import { clockTime, clockDateTime, clockParts } from './timeFormat';

const day = (d: Date) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((that.getTime() - today.getTime()) / 86400000);
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
};
const time = (d: Date) => clockTime(d);

export type AgendaItem = { when: Date; text: string };

export async function agendaItems(days = 7, access?: { calendar: boolean; reminders: boolean }, askPermission = true): Promise<AgendaItem[]> {
  const from = new Date(), to = new Date(from);
  to.setDate(to.getDate()+Math.max(0,Math.ceil(days)-1));to.setHours(23,59,59,999);
  const items: AgendaItem[] = [];
  try {
    if ((await Calendar.getCalendarPermissions()).status === 'granted' || (askPermission && (await Calendar.requestCalendarPermissions()).status === 'granted')) {
      const cals = await Calendar.getCalendars('event' as any);
      const events = cals.length ? await Calendar.listEvents(cals, from, to) : [];
      if (access) access.calendar = true;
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

export async function calendarAnswer(from?: string, through?: string, query?: string, offset = 0,
  details = false, attendees = false): Promise<string> {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const future = new Date(today); future.setDate(future.getDate() + 120);
  const window = from ? calendarWindow(from, through) : { start: today, end: future };
  if (!window) return 'Choose a valid calendar range of up to one year.';
  try {
    const access = await Calendar.getCalendarPermissions();
    const permission = !access.granted && access.canAskAgain ? await Calendar.requestCalendarPermissions() : access;
    if (!permission.granted) return 'Calendar access is needed. Open Home, then Manage calendar to check access.';
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const names = new Map(calendars.map(c => [c.id, c.title]));
    // Say which calendars were read, so a miss isn't mistaken for a complete answer (AL-64-05).
    if (!calendars.length) return 'No calendars are visible to Alice on this phone. Calendars from accounts that aren\'t added in iPhone Settings → Calendar → Accounts can\'t be read.';
    const titles = [...new Set(calendars.map(c => c.title || 'Untitled calendar'))];
    const checked = `Checked ${calendars.length} calendar${calendars.length === 1 ? '' : 's'} on this phone: ${titles.slice(0, 8).join(', ')}${titles.length > 8 ? ` and ${titles.length - 8} more` : ''}. Calendars from accounts not added to the iPhone aren't included.`;
    const term = query?.trim();
    const events = (calendars.length ? await Calendar.listEvents(calendars, window.start, window.end) : [])
      .map(event => ({ event, score: term ? calendarSearchScore(term, event.title || '', event.location, names.get(event.calendarId), event.notes) : 1 }))
      .filter(row => row.score > 0)
      .sort((a, b) => b.score - a.score || new Date(a.event.startDate).getTime() - new Date(b.event.startDate).getTime())
      .map(row => row.event);
    if (!events.length) return (from ? 'No matching events for those dates.'
      : 'No matching events in the next 120 days. Give a specific date range to check earlier or later events.') + ' ' + checked;
    const date = (value: string | Date) => new Date(value).toLocaleDateString([], { dateStyle: 'full' });
    const zone = phoneTimeZone();
    const rows = events.slice(offset, offset + 20).map(e => {
      const start = new Date(e.startDate), end = new Date(e.endDate);
      const inclusiveEnd = e.allDay && end.getHours() === 0 && end.getMinutes() === 0 && end.getTime() > start.getTime()
        ? new Date(end.getTime() - 1) : end;
      const startLabel = `${date(start)}${e.allDay ? ' (all day)' : ' at ' + time(start)}`;
      const endLabel = !Number.isFinite(end.getTime()) || end <= start ? '' : e.allDay
        ? (inclusiveEnd.toDateString() === start.toDateString() ? '' : ` through ${date(inclusiveEnd)}`)
        : ` to ${end.toDateString() === start.toDateString() ? '' : date(end) + ' at '}${time(end)}`;
      const zoneNote = eventZoneNote(e.timeZone, zone, start, !!e.allDay);
      return `${startLabel}${endLabel}${zoneNote} · ${e.title || 'Untitled event'} · ${names.get(e.calendarId) ?? 'Calendar'}${e.recurrenceRule ? ' · repeats' : ''}`;
    });
    const next = offset + rows.length;
    const output = [`${events.length} event(s) found${from ? '' : ' in the next 120 days'}. Showing ${rows.length ? offset + 1 : 0}–${next}.`, ...rows,
      next < events.length ? `More events available. Use offset ${next} for the next page.` : '', phoneZoneLine(zone), checked];
    if (details || attendees) {
      if (events.length !== 1) output.push('More than one event matches. Ask which event the user means before reading its details.');
      else {
        const event = events[0];
        if (details) {
          output.push('Event fields (calendar data): ' + JSON.stringify({
            location: event.location || null,
            notes: event.notes?.slice(0, 1800) || null,
            url: event.url || null,
            repeats: event.recurrenceRule ?? null,
            status: event.status ?? null,
            timeZone: event.timeZone || null,
          }));
        }
        if (attendees) {
          try {
            const guests = await event.getAttendees();
            output.push(guests.length ? 'Attendee names and RSVP statuses (calendar data): ' + JSON.stringify(
              guests.slice(0, 50).map(({ name, status }) => ({ name, status }))) : 'The calendar did not provide any attendee records.');
            if (guests.length > 50) output.push(`The calendar has ${guests.length} attendees. Showing the first 50.`);
          } catch { output.push('Attendees are unavailable for this event on the device.'); }
        }
      }
    }
    return output.filter(Boolean).join('\n');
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
  const list = items.slice(0, 8).map((i) => i.text);
  return `Coming up: ${list.join('; ')}${items.length > 8 ? `, and ${items.length - 8} more` : ''}.` + caveat;
}
