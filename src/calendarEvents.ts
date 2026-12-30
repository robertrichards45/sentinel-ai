import * as Calendar from 'expo-calendar';
import { calendarEventKey, calendarMatches, calendarTimes, seriesWeekdayShift, type CalendarChange, type CalendarTarget } from './calendarEventCore';
import { buildRule, describeRule, type Rule } from './recurrenceCore';
import { shiftDate } from './eventPlanCore';
import { calendarWindow } from './calendarRange';
import { evaluateCalendarConflicts } from './calendarConflictCore';
import { isIcloudCaldavHost, serializeVEvent, resolveCalendarSyncConflict, type CalendarEventRecord } from './caldavCore';
import { defaultCalendarConfig, planCalendarQuery, type CalendarAssignmentConfig, type CalendarRole } from './calendarDefaultsCore';

export function planRoleCalendarQuery(
  role: CalendarRole,
  opts: { now?: number; rosterLoaded?: boolean; rosterEntryCount?: number } = {},
  config: CalendarAssignmentConfig = defaultCalendarConfig(),
) {
  return planCalendarQuery(config, role, opts);
}

export function exportEventToIcs(ev: CalendarEventRecord): string {
  return serializeVEvent(ev);
}

export { isIcloudCaldavHost, resolveCalendarSyncConflict };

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
  const repeating = !!event.recurrenceRule || !!event.isDetached;
  if (repeating && !change) return 'Open the event in Home → Manage calendar to remove a repeating event.';
  if (event.isDetached && change?.series) return 'That date was already changed on its own. Name another date of the series to change the rest.';
  // A repeating event changes from this date on when asked (series) or when the repeat pattern changes; otherwise only this date.
  const wholeSeries = !!change?.series && (repeating || !!change.repeatSpec);
  const original = stamp(event), before = `${event.title}\n${eventWhen(event)}\n${calendar.title}`;
  const weekdayShift = change?.repeatSpec && !change.start ? seriesWeekdayShift(new Date(event.startDate), change.repeatSpec) : 0;
  const timeChange = !!(change?.start || change?.end || weekdayShift);
  if (event.allDay && (change?.start || change?.end)) return 'Open the event in Manage calendar to change its all-day dates.';
  let times = timeChange && change ? calendarTimes(event, change) : null;
  if (timeChange && !times) return 'The new end time must be after the start.';
  if (times && weekdayShift) times = { start: shiftDate(times.start, weekdayShift), end: shiftDate(times.end, weekdayShift) };
  let rule: Rule | null = null;
  if (change?.repeatSpec) {
    try { rule = buildRule(change.repeatSpec, times?.start ?? new Date(event.startDate)); }
    catch (e: any) { return String(e?.message ?? 'I didn’t catch the new repeat pattern.'); }
  }
  const fromDay = new Date(event.startDate).toLocaleDateString([], { dateStyle: 'medium' });
  const after = change ? [
    change.newTitle && `New title: ${change.newTitle}`,
    change.location !== undefined && `Location: ${change.location || 'Remove the location'}`,
    times && `New time: ${times.start.toLocaleString()} to ${times.end.toLocaleString()}`,
    rule && `Repeats: ${describeRule(rule)}`,
    repeating && (wholeSeries ? `Applies to ${fromDay} and every repeat after it` : `Only ${fromDay}; the rest of the series stays`),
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
  // Saving through the occurrence picks the span: this date only, or this date and every later repeat.
  const occurrence = repeating || wholeSeries
    ? current.getOccurrenceSync({ futureEvents: wholeSeries, instanceStartDate: new Date(current.startDate) }) : current;
  await occurrence.update({
    ...(change.newTitle ? { title: change.newTitle } : {}),
    ...(change.location !== undefined ? { location: change.location } : {}),
    ...(times ? { startDate: times.start, endDate: times.end } : {}),
    ...(rule ? { recurrenceRule: rule as unknown as Calendar.RecurrenceRule } : {}),
  });
  const name = change.newTitle ?? event.title;
  if (rule) return `Updated ${name} on ${calendar.title}: from ${fromDay} it repeats ${describeRule(rule)}.`;
  if (wholeSeries) return `Updated ${name} on ${calendar.title} for ${fromDay} and every repeat after it.`;
  return repeating ? `Updated ${name} on ${calendar.title} for ${fromDay} only.` : `Updated ${name} on ${calendar.title}.`;
}
