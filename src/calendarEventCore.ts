import { calendarDate } from './calendarRange';
import { clockTime, clockDateTime, clockParts } from './timeFormat';
import { specFrom, type RepeatSpec } from './recurrenceCore';

export type CalendarTarget = { title: string; date: string; calendar?: string; time?: string };
/** series: apply to this and every later repeat of a repeating event. repeatSpec: the new repeat pattern (weekday, cadence). */
export type CalendarChange = { newTitle?: string; location?: string; start?: string; end?: string; series?: boolean; repeatSpec?: RepeatSpec };
type CalendarRow = { id: string; calendarId: string; title: string; startDate: Date | string; endDate: Date | string; allDay: boolean };
const normalize = (v: string) => v.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const words = (value: string) => normalize(value.normalize('NFKD').replace(/\p{M}/gu, '')).match(/[\p{L}\p{N}]+/gu) ?? [];
const filler = new Set('when what where is was are does do did the a an will on in at of for to me my about has have start starts starting end ends ending take takes taking goes go going get back return returns schedule scheduled calendar event events find show tell please'.split(' '));
const context = new Set(['leave', 'pto', 'vacation', 'appointment', 'meeting', 'shift', 'training']);

/** Rank by shared whole words. A named search must match a meaningful word from the request. */
export function calendarSearchScore(query: string, title: string, location?: string | null, calendar?: string, notes?: string | null) {
  const terms = [...new Set(words(query).filter(term => !filler.has(term)))];
  const nameTerms = terms.filter(term => !context.has(term));
  const termsToMatch = nameTerms.length ? nameTerms : terms;
  const titleWords = new Set(words(title)), otherWords = new Set(words([location, calendar, notes].filter(Boolean).join(' ')));
  if (!termsToMatch.some(term => titleWords.has(term) || otherWords.has(term))) return 0;
  return terms.reduce((score, term) => score + (titleWords.has(term) ? 4 : otherWords.has(term) ? 1 : 0), 0);
}

export const calendarEventKey = (event: CalendarRow) =>
  JSON.stringify([event.calendarId, event.id, new Date(event.startDate).getTime()]);

export function calendarMatches<T extends CalendarRow>(events: T[], target: CalendarTarget, names: Map<string, string>) {
  const found = events.filter(event => {
    const start = new Date(event.startDate);
    const time = [start.getHours(), start.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
    return start.toDateString() === calendarDate(target.date)?.toDateString() &&
      normalize(event.title ?? '') === normalize(target.title) &&
      (!target.calendar || normalize(names.get(event.calendarId) ?? '') === normalize(target.calendar)) &&
      (!target.time || (!event.allDay && target.time === time));
  });
  return [...new Map(found.map(event => [calendarEventKey(event), event])).values()];
}

export function checkedCalendarTarget(value: Record<string, unknown>): CalendarTarget | null {
  const { title, date, calendar, time } = value;
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || typeof date !== 'string' || !calendarDate(date)) return null;
  if (calendar !== undefined && (typeof calendar !== 'string' || !calendar.trim() || calendar.length > 200)) return null;
  if (time !== undefined && (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) return null;
  return { title: title.trim(), date, calendar: calendar?.trim(), time };
}

export function checkedCalendarChange(value: Record<string, unknown>): CalendarChange | null {
  const { newTitle, location, start, end, series } = value;
  if (series !== undefined && typeof series !== 'boolean') return null;
  const repeatSpec = specFrom(value as Parameters<typeof specFrom>[0]) ?? undefined;
  if (newTitle !== undefined && (typeof newTitle !== 'string' || !newTitle.trim() || newTitle.length > 200)) return null;
  if (location !== undefined && (typeof location !== 'string' || location.length > 250)) return null;
  const zoned = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(v) &&
    !!calendarDate(v.slice(0, 10)) && Number.isFinite(Date.parse(v));
  if ((start !== undefined && !zoned(start)) || (end !== undefined && !zoned(end))) return null;
  if (newTitle === undefined && location === undefined && start === undefined && end === undefined && !repeatSpec) return null;
  return { newTitle: newTitle?.trim(), location: location?.trim(), start: start as string | undefined, end: end as string | undefined,
    ...(series || repeatSpec ? { series: true } : {}), ...(repeatSpec ? { repeatSpec } : {}) };
}

export function calendarTimes(event: CalendarRow, change: CalendarChange) {
  const oldStart = new Date(event.startDate).getTime(), oldEnd = new Date(event.endDate).getTime();
  const start = change.start ? Date.parse(change.start) : oldStart;
  const end = change.end ? Date.parse(change.end) : start + oldEnd - oldStart;
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start: new Date(start), end: new Date(end) } : null;
}

/** The phone's IANA time zone, or null when the platform can't say. */
export function phoneTimeZone(): string | null {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}

const zoneName = (zone: string, at: Date) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(at)
      .find(p => p.type === 'timeZoneName')?.value ?? null;
  } catch { return null; }
};

/** Notes when a timed event was set in another time zone, so a converted time isn't mistaken for the original. */
export function eventZoneNote(eventZone: string | null | undefined, phoneZone: string | null, start: Date, allDay: boolean): string {
  if (allDay || !eventZone || !phoneZone || eventZone === phoneZone || !Number.isFinite(start.getTime())) return '';
  const theirs = zoneName(eventZone, start), ours = zoneName(phoneZone, start);
  if (!theirs || !ours || theirs === ours) return '';
  const local = clockTime(start, eventZone);
  return ` (set for ${local} ${theirs})`;
}

/** Line telling the reader which clock the listed times use. */
export const phoneZoneLine = (zone: string | null) =>
  zone ? `Times are shown in this phone's time zone (${zone}).` : 'Times are shown in this phone\'s time zone.';

const WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** Days to move a weekly series so it lands on one of its new weekdays ("move it to Thursdays"): 0 when the
 *  current day is already one of them or the pattern names no weekdays; otherwise the next named weekday. */
export function seriesWeekdayShift(start: Date, spec?: RepeatSpec): number {
  if (spec?.unit !== 'week' || !spec.weekdays?.length) return 0;
  const days = spec.weekdays.map(d => WEEKDAY.indexOf(d.trim().toLowerCase().slice(0, 3))).filter(i => i >= 0);
  if (!days.length || days.includes(start.getDay())) return 0;
  return Math.min(...days.map(d => (d - start.getDay() + 7) % 7));
}
