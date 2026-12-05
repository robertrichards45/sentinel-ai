/**
 * Alice's calendar access on the phone (expo-calendar's current API; the older *Async functions throw).
 * Every write is read back from the calendar before Alice says it worked.
 */
import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar';
import {
  Span, FoundEvent, EventInput, EditInput, resolveSpan, describeSpan, rankMatches, describeFound, editedTimes, allDaySpan, ymdOf,
  clashes, describeOverlaps,
} from './calendarCore';

const plat = (): 'ios' | 'android' => (Platform.OS === 'android' ? 'android' : 'ios');
const tzName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } };

export class CalendarError extends Error {}

/** Full (read) access, or a clear sentence about why not. */
export async function ensureRead(): Promise<void> {
  let p = await Calendar.getCalendarPermissions();
  if (!p.granted && p.canAskAgain !== false) p = await Calendar.requestCalendarPermissions();
  if (!p.granted) {
    throw new CalendarError(Platform.OS === 'ios'
      ? "I can't read your calendar. In iPhone Settings, Apps, Alice, Calendars, choose Full Access, then ask again."
      : "I can't read your calendar. Allow Calendar for Alice in Settings, Apps, Alice, Permissions.");
  }
}
/** Permission to add events (full access, or iPhone's add-only access). */
export async function ensureWrite(): Promise<void> {
  let p = await Calendar.getCalendarPermissions();
  if (!p.granted) p = await Calendar.requestCalendarPermissions();
  if (!p.granted && Platform.OS === 'ios') { let w = await Calendar.getCalendarPermissions(true); if (!w.granted) w = await Calendar.requestCalendarPermissions(true); if (w.granted) return; }
  if (!p.granted) throw new CalendarError("I don't have permission to add to your calendar. Allow Calendar for Alice in Settings.");
}

export async function eventCalendars() {
  const all = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  return all;
}

/** The calendar new events go in: your default if it can be changed, else iCloud / Google, else any writable one. */
export async function writableCalendar(preferId?: string) {
  const cals = await eventCalendars().catch(() => [] as any[]);
  if (preferId) { const c = cals.find((x: any) => x.id === preferId && x.allowsModifications); if (c) return c; }
  try { const d: any = Calendar.getDefaultCalendarSync(); if (d && d.allowsModifications !== false) return d; } catch {}
  const c = cals.find((x: any) => x.allowsModifications && /icloud|google|calendar/i.test(`${x.source?.name ?? ''} ${x.title ?? ''}`)) ?? cals.find((x: any) => x.allowsModifications);
  if (!c) throw new CalendarError('There is no calendar on this phone that I can add to. Open the Calendar app once, then try again.');
  return c;
}

const toDate = (v: string | Date) => (v instanceof Date ? v : new Date(v));
const toFound = (e: any, cal: any): FoundEvent => ({
  id: e.id, calendarId: e.calendarId ?? cal?.id, calendarTitle: cal?.title ?? 'your', writable: !!cal?.allowsModifications,
  title: e.title || '(no title)', start: toDate(e.startDate), end: toDate(e.endDate), allDay: !!e.allDay,
  location: e.location || undefined, recurring: !!e.recurrenceRule || !!e.originalId || !!e.instanceId, timeZone: e.timeZone || undefined,
});

export type Added = { span: Span; title: string; calendar: string; ev: any; said: string; duplicate?: boolean };

/** Add an event (any length, or an all-day range) and read it back from the calendar. */
export async function addEvent(a: EventInput & { title: string; location?: string; notes?: string; alarms?: { relativeOffset: number }[]; calendarId?: string }): Promise<Added> {
  const span = resolveSpan(a, plat());
  if ('error' in span) throw new CalendarError(span.error);
  await ensureWrite();
  const cal: any = await writableCalendar(a.calendarId);
  // Same event already there? Don't add it twice. Overlaps are mentioned in the read-back.
  let overlapNote = '';
  try {
    const near = await listRange(new Date(span.start.getTime() - 86400000), new Date(span.end.getTime() + 86400000));
    const c = clashes(span, a.title, near);
    if (c.duplicate) return { span, title: a.title, calendar: c.duplicate.calendarTitle, ev: null, duplicate: true, said: `${c.duplicate.title} is already on your ${c.duplicate.calendarTitle} calendar, ${describeSpan(span)}, so I didn't add it again` };
    overlapNote = describeOverlaps(c.overlaps);
  } catch {} // reading the calendar isn't allowed (write-only access): just add it
  const ev: any = await cal.createEvent({
    title: a.title, startDate: span.start, endDate: span.end, allDay: span.allDay,
    timeZone: span.timeZone ?? tzName(),
    ...(a.location ? { location: a.location } : {}), ...(a.notes ? { notes: a.notes } : {}),
    ...(a.alarms?.length && !span.allDay ? { alarms: a.alarms } : span.allDay ? { alarms: [{ relativeOffset: -(12 * 60) }] } : {}),
  } as any);
  // Read it back: what the calendar actually stored (it may adjust all-day times).
  let stored = span;
  try {
    const back = (await Calendar.listEvents([cal.id], new Date(span.start.getTime() - 86400000), new Date(span.end.getTime() + 86400000))).find((x: any) => x.id === ev.id);
    if (back) stored = { start: toDate(back.startDate), end: toDate(back.endDate), allDay: !!back.allDay, timeZone: span.timeZone };
    else if (Platform.OS === 'ios') throw new CalendarError('The calendar accepted the event but I could not find it afterwards. Check the Calendar app.');
  } catch (e) { if (e instanceof CalendarError) throw e; }
  return { span: stored, title: a.title, calendar: cal.title ?? 'your', ev, said: `${a.title}, ${describeSpan(stored)}, on your ${cal.title ?? ''} calendar`.replace('  ', ' ') + (overlapNote ? `.${overlapNote.replace(/\.$/, '')}` : '') };
}

/** Events in a date range across every calendar Alice can read. */
export async function listRange(from: Date, to: Date): Promise<FoundEvent[]> {
  await ensureRead();
  const cals: any[] = await eventCalendars();
  const byId = new Map(cals.map((c) => [c.id, c]));
  const out: FoundEvent[] = [];
  // Calendars don't search more than about 4 years at once; walk in 1-year windows.
  for (let a = new Date(from); a < to; a = new Date(a.getFullYear() + 1, a.getMonth(), a.getDate())) {
    const b = new Date(Math.min(to.getTime(), new Date(a.getFullYear() + 1, a.getMonth(), a.getDate()).getTime()));
    const evs: any[] = await Calendar.listEvents(cals.map((c) => c.id), a, b);
    for (const e of evs) out.push(toFound(e, byId.get(e.calendarId)));
  }
  const seen = new Set<string>();
  return out.filter((e) => { const k = `${e.id}|${e.start.getTime()}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export type FindArgs = { query?: string; from?: string; to?: string; when?: 'next' | 'last' | 'any' };
const dayStart = (s?: string) => { const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };

/** Search by (partial) title and/or dates. Without dates: the past 2 years and next 2 years. */
export async function findEvents(f: FindArgs, now = new Date()): Promise<FoundEvent[]> {
  const from = dayStart(f.from) ?? new Date(now.getFullYear() - 2, now.getMonth(), now.getDate());
  const toDay = dayStart(f.to);
  const to = toDay ? new Date(toDay.getFullYear(), toDay.getMonth(), toDay.getDate() + 1) : new Date(now.getFullYear() + 2, now.getMonth(), now.getDate());
  const evs = await listRange(from, to);
  const mode = f.when ?? (f.from || f.to ? 'any' : 'any');
  const ranked = f.query ? rankMatches(evs, f.query, now, mode) : evs.sort((a, b) => a.start.getTime() - b.start.getTime());
  return ranked.slice(0, 25);
}

// The last list read out, so "the second one" works on the next turn.
let lastList: FoundEvent[] = [];
export const rememberList = (l: FoundEvent[]) => { lastList = l; };
export const fromLastList = (n?: number) => (n && n >= 1 ? lastList[n - 1] : undefined);

export function readList(l: FoundEvent[], max = 6): string {
  if (!l.length) return '';
  return l.slice(0, max).map((e, i) => `${i + 1}. ${describeFound(e)}`).join('\n') + (l.length > max ? `\n…and ${l.length - max} more.` : '');
}

export type EditResult = { ok: true; said: string } | { ok: false; said: string };

/**
 * Change an event in place (title, date, time, end, place). Keeps the length and everything else.
 * scope for repeating events: 'one' = just this occurrence, 'series' = this and future ones.
 */
export async function editEvent(e: FoundEvent, x: EditInput, scope?: 'one' | 'series'): Promise<EditResult> {
  if (!e.writable) return { ok: false, said: `"${e.title}" is on your ${e.calendarTitle} calendar, which is read-only (like a subscribed or shared calendar), so I can't change it. Change it where that calendar comes from.` };
  if (e.recurring && !scope) return { ok: false, said: `"${e.title}" repeats. Should I change just the one on ${e.start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, or this one and all the ones after it?` };
  const patch: any = {};
  if (x.newTitle) patch.title = x.newTitle;
  if (x.newLocation !== undefined) patch.location = x.newLocation;
  let span: Span | null = null;
  if (e.allDay && (x.newDate || x.newStart) && !x.newTime) {
    // Move an all-day event by whole days, keeping how many days it covers.
    const last = e.timeZone === 'UTC' ? new Date(e.end.getTime() - 1) : e.end;
    const days = Math.round((Date.UTC(last.getFullYear(), last.getMonth(), last.getDate()) - Date.UTC(e.start.getFullYear(), e.start.getMonth(), e.start.getDate())) / 86400000);
    const first = x.newDate ?? x.newStart!.slice(0, 10);
    const f = dayStart(first); if (!f) return { ok: false, said: "I didn't catch the new date." };
    span = allDaySpan(first, ymdOf(new Date(f.getFullYear(), f.getMonth(), f.getDate() + days)), plat());
  } else {
    const t = editedTimes(e, x);
    if (t && 'error' in t) return { ok: false, said: t.error };
    if (t) span = { start: t.start, end: t.end, allDay: false };
  }
  if (span) { patch.startDate = span.start; patch.endDate = span.end; patch.allDay = span.allDay; if (span.timeZone) patch.timeZone = span.timeZone; }
  if (!Object.keys(patch).length) return { ok: false, said: 'What should I change about it: the day, the time, the title or the place?' };

  await ensureRead();
  const evs: any[] = await Calendar.listEvents([e.calendarId], new Date(e.start.getTime() - 60000), new Date(e.end.getTime() + 60000));
  let ev: any = evs.find((v) => v.id === e.id && Math.abs(toDate(v.startDate).getTime() - e.start.getTime()) < 60000) ?? evs.find((v) => v.id === e.id);
  if (!ev) return { ok: false, said: `I couldn't find "${e.title}" anymore. It may have been moved or deleted.` };
  if (e.recurring) ev = ev.getOccurrenceSync({ instanceStartDate: e.start, futureEvents: scope === 'series' });
  try { await ev.update(patch); }
  catch (err: any) { return { ok: false, said: `The calendar didn't accept the change: ${String(err?.message ?? err).slice(0, 120)}` }; }

  // Confirm from the calendar itself.
  const s = span ?? { start: e.start, end: e.end, allDay: e.allDay };
  const check: any[] = await Calendar.listEvents([e.calendarId], new Date(s.start.getTime() - 86400000), new Date(s.end.getTime() + 86400000)).catch(() => []);
  const title = patch.title ?? e.title;
  const got = check.find((v) => (v.id === e.id || v.title === title) && Math.abs(toDate(v.startDate).getTime() - s.start.getTime()) < 60000 && v.title === title);
  if (!got) return { ok: false, said: `I sent the change, but when I checked, "${title}" isn't showing at the new time yet. Please look in the Calendar app.` };
  const where = patch.location !== undefined ? (patch.location ? `, at ${patch.location}` : ', with no place') : '';
  return { ok: true, said: `Done. "${title}" is now ${describeSpan({ start: toDate(got.startDate), end: toDate(got.endDate), allDay: !!got.allDay, timeZone: s.timeZone })}${where}${e.recurring ? (scope === 'series' ? ' (this and the later ones)' : ' (just this one)') : ''}.` };
}

export { describeFound };
