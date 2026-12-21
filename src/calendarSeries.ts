/** Move or remove every entry of a multi-day assignment at once ("move my range week to next week"). */
import * as Calendar from 'expo-calendar';
import { evaluateCalendarConflicts } from './calendarConflictCore';
import { seriesShiftDays, shiftDate } from './eventPlanCore';

type Review = (title: string, description: string) => Promise<(() => boolean) | null>;
const day = (d: Date | string) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const ymd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

export async function changeCalendarSeries(a: { title: string; from: string; through?: string; op: 'move' | 'remove'; shiftDays?: number; newStart?: string }, review: Review): Promise<string> {
  const access = await Calendar.getCalendarPermissions();
  if (!access.granted) return 'Give Alice Full Access in Home → Manage calendar first.';
  const start = ymd(a.from), end = shiftDate(ymd(a.through ?? a.from), 1);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return 'Give me the first and last day of the assignment.';
  if ((end.getTime() - start.getTime()) / 86400000 > 62) return 'That range is longer than two months. Use a shorter range.';
  const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const writable = new Set(cals.filter((c) => c.allowsModifications).map((c) => c.id));
  const norm = (s?: string) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const all = cals.length ? await Calendar.listEvents(cals, start, end) : [];
  const series = all.filter((e) => norm(e.title) === norm(a.title)).sort((x, y) => +new Date(x.startDate) - +new Date(y.startDate));
  if (!series.length) return `I couldn't find "${a.title}" between ${day(start)} and ${day(shiftDate(end, -1))}. Ask what's on the calendar to get the exact title.`;
  if (series.some((e) => !writable.has(e.calendarId))) return 'Some of those entries are on a read-only calendar, so I left them all as they are.';
  if (series.some((e) => e.recurrenceRule)) return `"${a.title}" is a repeating event. Open it in Home → Manage calendar to change the whole series.`;
  const span = `${series.length} entr${series.length > 1 ? 'ies' : 'y'}, ${day(series[0].startDate)} – ${day(series[series.length - 1].startDate)}`;

  if (a.op === 'remove') {
    const guard = await review(`Remove ${series.length} calendar entr${series.length > 1 ? 'ies' : 'y'}?`, `${a.title}\n${span}`);
    if (!guard?.()) return 'Nothing removed.';
    for (const e of series) await e.delete();
    return `Removed ${a.title}: ${span}.`;
  }

  const shift = seriesShiftDays(new Date(series[0].startDate), { shiftDays: a.shiftDays, newStart: a.newStart });
  if (shift === null) return 'Tell me where to move it, for example "next week" or a new start date.';
  const moved = series.map((e) => ({ e, s0: new Date(e.startDate), t0: new Date(e.endDate), s: shiftDate(new Date(e.startDate), shift), t: shiftDate(new Date(e.endDate), shift) }));
  const newRange = await Calendar.listEvents(cals, moved[0].s, moved[moved.length - 1].t);
  const ids = new Set(series.map((e) => e.id));
  const others = newRange.filter((e) => !ids.has(e.id));
  const blocked = moved.filter((m) => evaluateCalendarConflicts(others, m.s, m.t, a.title).blockers.length);
  if (blocked.length) return `I didn't move ${a.title}: ${blocked.map((m) => day(m.s)).join(', ')} already ${blocked.length > 1 ? 'have' : 'has'} the same entry or a same-person leave conflict. Pick another date, or remove those first.`;
  const guard = await review(`Move ${series.length} calendar entr${series.length > 1 ? 'ies' : 'y'}?`, `${a.title}\n${span}\n→ ${day(moved[0].s)} – ${day(moved[moved.length - 1].s)}`);
  if (!guard?.()) return 'Nothing moved.';
  const done: typeof moved = [];
  try {
    for (const m of moved) { await m.e.update({ startDate: m.s, endDate: m.t }); done.push(m); }
  } catch {
    for (const m of done) await m.e.update({ startDate: m.s0, endDate: m.t0 }).catch(() => {});
    return `I couldn't move all of ${a.title}, so I put everything back where it was.`;
  }
  return `Moved ${a.title} (${series.length} entr${series.length > 1 ? 'ies' : 'y'}) to ${day(moved[0].s)} – ${day(moved[moved.length - 1].s)}.`;
}
