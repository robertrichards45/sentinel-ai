/**
 * Calendar math and matching, the pure parts (unit-tested on the PC, no phone needed).
 *  - Timed events: exact start and end, any length (a conference Friday 2 PM through Sunday noon).
 *  - All-day ranges: Friday through Sunday shows on all three days. iPhone (EventKit) and Android
 *    (CalendarContract) store all-day events differently, so the span is built per platform.
 *  - Local wall-clock times are built with the Date(y, m, d, h, min) constructor, so daylight-saving
 *    changes inside a range don't shift the times you asked for.
 */

export type Platform = 'ios' | 'android';
export type Span = { start: Date; end: Date; allDay: boolean; timeZone?: string };

const pad = (n: number) => String(n).padStart(2, '0');
export const ymdOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYMD = (s: string) => { const m = String(s ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? { y: +m[1], mo: +m[2] - 1, d: +m[3] } : null; };
const validYMD = (s?: string) => { const p = s ? parseYMD(s) : null; if (!p) return null; const t = new Date(p.y, p.mo, p.d); return t.getFullYear() === p.y && t.getMonth() === p.mo && t.getDate() === p.d ? p : null; };

/**
 * A wall-clock time as a Date. "2026-12-11T14:00" (no offset) is local time on this phone; with an offset
 * or Z it's that exact instant.
 */
export function parseWhen(s?: string): Date | null {
  if (!s) return null;
  const str = String(s).trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) { const d = new Date(str); return isNaN(d.getTime()) ? null : d; }
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
  return isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1 ? null : d;
}

/**
 * All-day span from first day to last day (both included).
 *  iPhone: start at local midnight of the first day, end late on the last day (EventKit includes the end
 *          date's day; ending at the next midnight would add a day).
 *  Android: UTC midnight of the first day to UTC midnight after the last day, in the UTC time zone
 *          (what Android's calendar provider requires for all-day events).
 */
export function allDaySpan(firstYMD: string, lastYMD: string | undefined, platform: Platform): Span | null {
  const a = validYMD(firstYMD), b = validYMD(lastYMD ?? firstYMD);
  if (!a || !b) return null;
  const first = new Date(a.y, a.mo, a.d), last = new Date(b.y, b.mo, b.d);
  if (last < first) return null;
  if (platform === 'android') {
    return { start: new Date(Date.UTC(a.y, a.mo, a.d)), end: new Date(Date.UTC(b.y, b.mo, b.d + 1)), allDay: true, timeZone: 'UTC' };
  }
  return { start: first, end: new Date(b.y, b.mo, b.d, 23, 59, 0), allDay: true };
}

export type EventInput = {
  start?: string; end?: string; durationMin?: number;
  allDay?: boolean; startDate?: string; endDate?: string;
};

/** Work out exactly what will be saved. Returns an error sentence when the request can't be saved as said. */
export function resolveSpan(a: EventInput, platform: Platform): Span | { error: string } {
  if (a.allDay || (a.startDate && !a.start)) {
    const first = a.startDate ?? (a.start ? ymdOf(parseWhen(a.start) ?? new Date(NaN)) : '');
    const last = a.endDate ?? (a.end ? ymdOf(parseWhen(a.end) ?? new Date(NaN)) : first);
    const s = allDaySpan(first, last, platform);
    return s ?? { error: "I didn't get the dates for that all-day event. Say the first and last day." };
  }
  const start = parseWhen(a.start);
  if (!start) return { error: "I didn't catch the date and time for that." };
  let end: Date | null = null;
  if (a.end) {
    end = parseWhen(a.end);
    if (!end) return { error: "I didn't catch when it ends." };
    if (end <= start) return { error: 'The end time is before the start time. When does it end?' };
  } else {
    const d = Number(a.durationMin);
    const mins = Number.isFinite(d) && d > 0 ? Math.round(d) : 60;
    if (mins > 60 * 24 * 60) return { error: "That's longer than 60 days. Tell me the end date instead." };
    // Add the minutes on the wall clock when they're whole days, so DST doesn't shift the end by an hour.
    end = mins % 1440 === 0
      ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + mins / 1440, start.getHours(), start.getMinutes())
      : new Date(start.getTime() + mins * 60000);
  }
  return { start, end, allDay: false };
}

const fmtDay = (d: Date, tz?: string) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(tz ? { timeZone: tz } : {}) });
const fmtTime = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "Friday, December 11 through Sunday, December 13 (all day)" / "Friday, December 11 at 2:00 PM until Sunday, December 13 at 12:00 PM". */
export function describeSpan(s: { start: Date; end: Date; allDay: boolean; timeZone?: string }): string {
  if (s.allDay) {
    // The last day shown: Android stores the day after (exclusive); iPhone stores late on the last day.
    const lastInclusive = s.timeZone === 'UTC' ? new Date(s.end.getTime() - 1) : s.end;
    const a = fmtDay(s.start, s.timeZone), b = fmtDay(lastInclusive, s.timeZone);
    return a === b ? `${a} (all day)` : `${a} through ${b} (all day)`;
  }
  const sameDay = s.start.toDateString() === s.end.toDateString();
  return sameDay
    ? `${fmtDay(s.start)} from ${fmtTime(s.start)} to ${fmtTime(s.end)}`
    : `${fmtDay(s.start)} at ${fmtTime(s.start)} until ${fmtDay(s.end)} at ${fmtTime(s.end)}`;
}

// ---------- finding events ----------

export type FoundEvent = {
  id: string; calendarId: string; calendarTitle: string; writable: boolean;
  title: string; start: Date; end: Date; allDay: boolean; location?: string; recurring: boolean; timeZone?: string;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['my', 'the', 'a', 'an', 'appointment', 'appt', 'event', 'meeting', 'with', 'at', 'for', 'on', 'to', 'of']);

/** Score how well an event title matches what was said ("dentist" ~ "Dr. Patel Dentistry"). 0 = no match. */
export function titleScore(title: string, query: string): number {
  const t = norm(title), q = norm(query);
  if (!q) return 1;
  if (t === q) return 100;
  if (t.includes(q)) return 80;
  const words = q.split(' ').filter((w) => w && !STOP.has(w));
  if (!words.length) return t.includes(q) ? 50 : 0;
  let hit = 0;
  for (const w of words) {
    const stem = w.length > 5 ? w.slice(0, w.length - 2) : w; // dentist ~ dentistry, exams ~ exam
    if (t.split(' ').some((tw) => tw.startsWith(stem) || (tw.length > 4 && w.startsWith(tw)))) hit++;
  }
  return hit === words.length ? 40 + hit * 5 : hit ? 10 * hit : 0;
}

/** Best matches first; ties go to the nearest in time to "now" (or the latest past one when asked "last"). */
export function rankMatches(evs: FoundEvent[], query: string, now: Date, mode: 'next' | 'last' | 'any' = 'any'): FoundEvent[] {
  const scored = evs.map((e) => ({ e, s: titleScore(e.title, query) })).filter((x) => x.s > 0);
  const best = Math.max(0, ...scored.map((x) => x.s));
  const top = scored.filter((x) => x.s >= Math.min(best, 40)).map((x) => x.e);
  const t = now.getTime();
  if (mode === 'last') return top.filter((e) => e.start.getTime() <= t).sort((a, b) => b.start.getTime() - a.start.getTime());
  if (mode === 'next') return top.filter((e) => e.end.getTime() >= t).sort((a, b) => a.start.getTime() - b.start.getTime());
  return top.sort((a, b) => Math.abs(a.start.getTime() - t) - Math.abs(b.start.getTime() - t));
}

export const describeFound = (e: FoundEvent) =>
  `${e.title}, ${e.allDay ? describeSpan({ start: e.start, end: e.end, allDay: true, timeZone: e.timeZone === 'UTC' ? 'UTC' : undefined }) : `${fmtDay(e.start)} at ${fmtTime(e.start)}`}${e.location ? `, at ${e.location}` : ''} (${e.calendarTitle} calendar${e.recurring ? ', repeats' : ''})`;

// ---------- editing ----------

export type EditInput = { newTitle?: string; newDate?: string; newTime?: string; newStart?: string; newEnd?: string; newLocation?: string };

/**
 * New start/end for an edit. Keeps the event's length unless a new end is given. "Thursday at 3" =
 * newDate + newTime; only a date keeps the time; only a time keeps the date.
 */
export function editedTimes(e: FoundEvent, x: EditInput): { start: Date; end: Date } | { error: string } | null {
  if (!x.newDate && !x.newTime && !x.newStart && !x.newEnd) return null;
  const durMs = e.end.getTime() - e.start.getTime();
  let start = new Date(e.start);
  if (x.newStart) { const d = parseWhen(x.newStart); if (!d) return { error: "I didn't catch the new date and time." }; start = d; }
  else {
    if (x.newDate) { const p = validYMD(x.newDate); if (!p) return { error: "I didn't catch the new date." }; start = new Date(p.y, p.mo, p.d, start.getHours(), start.getMinutes()); }
    if (x.newTime) { const m = String(x.newTime).match(/^(\d{1,2}):(\d{2})/); if (!m || +m[1] > 23 || +m[2] > 59) return { error: "I didn't catch the new time." }; start = new Date(start.getFullYear(), start.getMonth(), start.getDate(), +m[1], +m[2]); }
  }
  let end: Date;
  if (x.newEnd) { const d = parseWhen(x.newEnd); if (!d || d <= start) return { error: 'The new end time has to be after the start.' }; end = d; }
  else end = new Date(start.getTime() + durMs);
  return { start, end };
}

/**
 * Before saving: is the same event already there (same title, same start), and what does it overlap?
 * All-day events don't count as clashes with timed ones.
 */
export function clashes(span: Span, title: string, existing: FoundEvent[]): { duplicate?: FoundEvent; overlaps: FoundEvent[] } {
  const duplicate = existing.find((e) => sameTitle(e.title, title) && Math.abs(e.start.getTime() - span.start.getTime()) < 60000 && e.allDay === span.allDay);
  const overlaps = span.allDay ? [] : existing.filter((e) => e !== duplicate && !e.allDay && e.start < span.end && e.end > span.start);
  return { duplicate, overlaps };
}
const hm = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const describeOverlaps = (o: FoundEvent[]) => !o.length ? '' : ` Heads up: it overlaps ${o.slice(0, 2).map((e) => `${e.title} (${hm(e.start)} to ${hm(e.end)})`).join(' and ')}${o.length > 2 ? ` and ${o.length - 2} more` : ''}. Want me to move one of them?`;

/** Same event name, ignoring case, punctuation and filler ("appointment", "the"): "Dentist" = "dentist appointment",
 *  but "Green leave" is not "Mitchell leave" (diary 2026-12-05: three people's leave flagged as duplicates). */
export function sameTitle(a: string, b: string): boolean {
  const FILL = new Set(['the', 'a', 'an', 'my', 'appointment', 'appt', 'meeting', 'event', 'with', 'at', 'for', 'to']);
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !FILL.has(w)).map((w) => w.replace(/s$/, ''));
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w) => long.includes(w)) && long.length - short.length <= 1;
}
