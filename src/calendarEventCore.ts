import { calendarDate } from './calendarRange';

export type CalendarTarget = { title: string; date: string; calendar?: string; time?: string };
export type CalendarChange = { newTitle?: string; location?: string; start?: string; end?: string };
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
  const { newTitle, location, start, end } = value;
  if (newTitle !== undefined && (typeof newTitle !== 'string' || !newTitle.trim() || newTitle.length > 200)) return null;
  if (location !== undefined && (typeof location !== 'string' || location.length > 250)) return null;
  const zoned = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(v) &&
    !!calendarDate(v.slice(0, 10)) && Number.isFinite(Date.parse(v));
  if ((start !== undefined && !zoned(start)) || (end !== undefined && !zoned(end))) return null;
  if (newTitle === undefined && location === undefined && start === undefined && end === undefined) return null;
  return { newTitle: newTitle?.trim(), location: location?.trim(), start: start as string | undefined, end: end as string | undefined };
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
  const local = new Intl.DateTimeFormat('en-US', { timeZone: eventZone, hour: 'numeric', minute: '2-digit' }).format(start);
  return ` (set for ${local} ${theirs})`;
}

/** Line telling the reader which clock the listed times use. */
export const phoneZoneLine = (zone: string | null) =>
  zone ? `Times are shown in this phone's time zone (${zone}).` : 'Times are shown in this phone\'s time zone.';
