/**
 * Scan to Calendar, the pure parts (unit-tested): what the AI is asked, how its answer is read, how drafts
 * become calendar times, duplicate checks, and the .ics backup.
 */

export type EventDraft = {
  id: string;
  title: string;
  date?: string;          // YYYY-MM-DD (missing = needs your review)
  dateText?: string;      // exactly as printed, e.g. "Sat 3/14"
  start?: string;         // HH:MM 24h (missing = time not shown)
  end?: string;           // HH:MM
  allDay?: boolean;
  timeZone?: string;      // only if printed on the source
  location?: string;
  notes?: string;
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  reminderMin?: number;
  row?: string;           // roster / schedule: whose row or team this belongs to
  source?: string;        // the text it came from
  issues: string[];       // why it needs a look: ambiguous date, no time, hard to read…
  selected: boolean;
  durationMin: number;    // used when there's no end time (editable)
};
export type ScanResult = { kind: 'single' | 'multi' | 'roster'; rows: string[]; events: EventDraft[]; text?: string };

export const SCAN_PROMPT = (now: Date, tz: string) => `You read a picture or document (flyer, appointment card, school or sports schedule, shift roster, screenshot of meetings) and list EVERY event in it.
Today is ${now.toDateString()}; the user's time zone is ${tz}.
Reply ONLY with JSON:
{"kind":"single|multi|roster","rows":["for a roster: every person / team / row name, else []"],
 "text":"all the text you can read, line by line",
 "events":[{"title":"...","date":"YYYY-MM-DD or null","dateText":"date exactly as printed","start":"HH:MM 24h or null","end":"HH:MM or null","allDay":false,
   "timeZone":"IANA zone ONLY if one is printed, else null","location":"or null","notes":"short, or null","recurrence":"daily|weekly|monthly|yearly or null","reminderMin":"minutes before if printed, else null",
   "row":"roster row / person / team this belongs to, else null","source":"the exact text this event came from",
   "issues":["ambiguous date","no time shown","year guessed","hard to read", ...only real problems]}]}
Rules: never invent details. If the year is missing use the next date not in the past and add "year guessed". If a date could be read two ways (like 3/4) add "ambiguous date". If no time is printed set start null and add "no time shown". For a roster, make one event per shift per row. Use [] when there's nothing.`;

const hhmm = (v: unknown) => { const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/); if (!m) return undefined; const h = +m[1], mi = +m[2]; return h < 24 && mi < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : undefined; };
const ymd = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) && !isNaN(new Date(`${v}T12:00`).getTime()) ? String(v) : undefined);
const opt = (v: unknown, max = 300) => { const s = String(v ?? '').trim(); return s && !/^(null|none|n\/a)$/i.test(s) ? s.slice(0, max) : undefined; };
const minsBetween = (a: string, b: string) => { const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); let d = h2 * 60 + m2 - (h1 * 60 + m1); if (d <= 0) d += 1440; return d; };

export function parseScan(text: string): ScanResult | null {
  const m = String(text ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: any; try { j = JSON.parse(m[0]); } catch { return null; }
  const evs = (Array.isArray(j.events) ? j.events : []).slice(0, 100).map((e: any, i: number): EventDraft | null => {
    const title = String(e?.title ?? '').trim().slice(0, 200);
    if (!title) return null;
    const date = ymd(e?.date), start = hhmm(e?.start), end = hhmm(e?.end);
    const issues = (Array.isArray(e?.issues) ? e.issues : []).map((x: any) => String(x).trim()).filter(Boolean).slice(0, 6);
    if (!date && !issues.some((x: string) => /date/i.test(x))) issues.push('no date found');
    if (!start && !e?.allDay && !issues.some((x: string) => /time/i.test(x))) issues.push('no time shown');
    const rec = ['daily', 'weekly', 'monthly', 'yearly'].includes(String(e?.recurrence)) ? e.recurrence : undefined;
    const rem = Number(e?.reminderMin);
    return {
      id: `e${i}`, title, date, dateText: opt(e?.dateText, 80), start, end, allDay: !!e?.allDay && !start,
      timeZone: opt(e?.timeZone, 60), location: opt(e?.location), notes: opt(e?.notes, 1000), recurrence: rec,
      reminderMin: Number.isFinite(rem) && rem >= 0 && rem <= 10080 ? Math.round(rem) : undefined,
      row: opt(e?.row, 80), source: opt(e?.source, 400), issues,
      selected: true, durationMin: start && end ? minsBetween(start, end) : 60,
    };
  }).filter(Boolean) as EventDraft[];
  const rows = (Array.isArray(j.rows) ? j.rows : []).map((r: any) => String(r).trim()).filter(Boolean).slice(0, 60);
  const kind = j.kind === 'roster' || rows.length > 1 ? 'roster' : evs.length > 1 ? 'multi' : 'single';
  return { kind, rows, events: evs, text: opt(j.text, 6000) };
}

/** A draft is ready to save only with a date (and a time unless all-day). */
export const needsReview = (e: EventDraft) => !e.date || (!e.start && !e.allDay) || e.issues.length > 0;
export const canSave = (e: EventDraft) => !!e.date && (!!e.start || !!e.allDay);

/**
 * Start and end as real instants. A time zone printed on the source wins over the phone's: the wall time is
 * read in that zone (offset found by asking Intl what that zone's clock shows).
 */
export function timesFor(e: EventDraft): { start: Date; end: Date; allDay: boolean } | null {
  if (!canSave(e)) return null;
  if (e.allDay || !e.start) {
    const start = new Date(`${e.date}T00:00`);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    return { start, end, allDay: true };
  }
  let start = new Date(`${e.date}T${e.start}`);
  if (e.timeZone) {
    try {
      const asUtc = new Date(`${e.date}T${e.start}:00Z`);
      const shown = new Date(asUtc.toLocaleString('en-US', { timeZone: e.timeZone }));
      const off = shown.getTime() - new Date(asUtc.toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
      start = new Date(asUtc.getTime() - off);
    } catch { /* unknown zone: phone time */ }
  }
  const dur = e.end ? minsBetween(e.start, e.end) : e.durationMin || 60;
  return { start, end: new Date(start.getTime() + dur * 60000), allDay: false };
}

/** Same title (ignoring case/punctuation) starting within 2 minutes = probably already on the calendar. */
export const sameEvent = (a: { title: string; start: Date }, b: { title: string; start: Date }) =>
  a.title.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.title.toLowerCase().replace(/[^a-z0-9]+/g, '') && Math.abs(a.start.getTime() - b.start.getTime()) < 2 * 60000;

const icsEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsDate = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/** A standard calendar file any calendar app can import (the backup if saving directly fails). */
export function toICS(events: EventDraft[], stamp = new Date()): string {
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Alice//Scan to Calendar//EN', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const t = timesFor(e); if (!t) continue;
    out.push('BEGIN:VEVENT', `UID:${e.id}-${stamp.getTime()}@alice`, `DTSTAMP:${icsTime(stamp)}`,
      t.allDay ? `DTSTART;VALUE=DATE:${icsDate(t.start)}` : `DTSTART:${icsTime(t.start)}`,
      t.allDay ? `DTEND;VALUE=DATE:${icsDate(t.end)}` : `DTEND:${icsTime(t.end)}`,
      `SUMMARY:${icsEsc(e.title)}`);
    if (e.location) out.push(`LOCATION:${icsEsc(e.location)}`);
    if (e.notes) out.push(`DESCRIPTION:${icsEsc(e.notes)}`);
    if (e.recurrence) out.push(`RRULE:FREQ=${e.recurrence.toUpperCase()}`);
    if (e.reminderMin !== undefined) out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(e.title)}`, `TRIGGER:-PT${e.reminderMin}M`, 'END:VALARM');
    out.push('END:VEVENT');
  }
  out.push('END:VCALENDAR');
  return out.join('\r\n') + '\r\n';
}

/** Pink-ish calendars first when you want pink events. */
export const isPink = (hex?: string) => {
  const m = String(hex ?? '').replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16));
  return r > 200 && b > 90 && g < 160 && r - g > 70;
};
