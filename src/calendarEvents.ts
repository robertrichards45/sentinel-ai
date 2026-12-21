import * as Calendar from 'expo-calendar';
import { calendarEventKey, calendarMatches, calendarTimes, type CalendarChange, type CalendarTarget } from './calendarEventCore';
import { calendarWindow } from './calendarRange';
import { evaluateCalendarConflicts } from './calendarConflictCore';

type Event = Awaited<ReturnType<typeof Calendar.listEvents>>[number];
const stamp = (event: Event) => JSON.stringify([
  calendarEventKey(event), event.title, event.location, event.notes, new Date(event.endDate).getTime(),
  event.allDay, event.recurrenceRule, event.isDetached, event.lastModifiedDate,
]);
export const eventWhen = (event: Pick<Event, 'allDay' | 'startDate'>) => new Date(event.startDate).toLocaleString([], event.allDay
  ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }) + (event.allDay ? ' · All day' : '');

export async function changeCalendarEvent(target: CalendarTarget, change: CalendarChange | null,
  review: (title: string, description: string) => Promise<(() => boolean) | null>) {
  const window = calendarWindow(target.date);
  if (!window) return 'Choose a valid date for the existing event.';
  const access = await Calendar.getCalendarPermissions();
  if (!access.granted) return 'Give Alice Full Access in Home → Manage calendar first.';
  const lookup = async () => {
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const names = new Map(calendars.map(c => [c.id, c.title]));
    const events = calendars.length ? await Calendar.listEvents(calendars, window.start, window.end) : [];
    return { matches: calendarMatches(events, target, names), calendars, names };
  };
  const { matches, calendars, names } = await lookup();
  if (!matches.length) return 'I couldn’t find an event with that exact title on that date. Ask what’s on the calendar for that day.';
  if (matches.length > 1) return 'More than one event matches. Give the calendar name or start time. ' +
    matches.slice(0, 5).map(e => `${eventWhen(e)} on ${names.get(e.calendarId) ?? 'Calendar'}`).join('. ');
  const event = matches[0], calendar = calendars.find(c => c.id === event.calendarId);
  if (!calendar?.allowsModifications) return 'This event is on a read-only calendar.';
  if (event.recurrenceRule || event.isDetached) return 'Open the event in Home → Manage calendar to change a repeating event or an exception.';
  const original = stamp(event), before = `${event.title}\n${eventWhen(event)}\n${calendar.title}`;
  const timeChange = !!(change?.start || change?.end);
  if (event.allDay && timeChange) return 'Open the event in Manage calendar to change its all-day dates.';
  const times = timeChange && change ? calendarTimes(event, change) : null;
  if (timeChange && !times) return 'The new end time must be after the start.';
  const after = change ? [
    change.newTitle && `New title: ${change.newTitle}`,
    change.location !== undefined && `Location: ${change.location || 'Remove the location'}`,
    times && `New time: ${times.start.toLocaleString()} to ${times.end.toLocaleString()}`,
  ].filter(Boolean).join('\n') : '';
  const guard = await review(change ? 'Update this calendar event?' : 'Remove this calendar event?', after ? before + '\n\n' + after : before);
  if (!guard?.()) return 'Calendar change cancelled.';
  if (times) {
    const refreshedCalendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    if (!refreshedCalendars.length) return 'I couldn’t check the new time for conflicts.';
    const conflicts = await Calendar.listEvents(refreshedCalendars, times.start, times.end);
    const evalRes = evaluateCalendarConflicts(conflicts.filter(e => calendarEventKey(e) !== calendarEventKey(event)), times.start, times.end, change?.newTitle ?? event.title);
    if (evalRes.blockers.length) {
      return 'The new time conflicts with an identical or same-employee entry. Choose a different time or review existing entries.';
    }
  }
  const fresh = await lookup(), current = fresh.matches.length === 1 ? fresh.matches[0] : undefined;
  if (!current || stamp(current) !== original || !fresh.calendars.find(c => c.id === current.calendarId)?.allowsModifications) {
    return 'The event changed while you were reviewing it. Check your calendar and try again.';
  }
  if (!guard()) return 'Calendar change cancelled.';
  if (!change) {
    await current.delete();
    return `Removed ${event.title} from ${calendar.title}.`;
  }
  await current.update({
    ...(change.newTitle ? { title: change.newTitle } : {}),
    ...(change.location !== undefined ? { location: change.location } : {}),
    ...(times ? { startDate: times.start, endDate: times.end } : {}),
  });
  return `Updated ${change.newTitle ?? event.title} on ${calendar.title}.`;
}
