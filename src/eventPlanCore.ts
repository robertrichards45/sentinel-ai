/** Pure planning for calendar events that may span several days.
 *  - A single event can run up to 30 days (multi-day assignments such as range weeks or TAD).
 *  - `daily` splits a date range into one entry per day using the same clock window (e.g. 05:30–18:00 each day).
 *  - Conflict reports list exactly what blocked which day and offer concrete alternatives. */
import { evaluateCalendarConflicts, type CalendarCandidate, type ConflictEvaluation } from './calendarConflictCore';

export const MAX_EVENT_MIN = 30 * 24 * 60;
export const MAX_DAILY_ENTRIES = 31;

export type EventSlot = { start: Date; end: Date };
export type EventPlanInput = { start: string; end?: string; durationMin?: number; daily?: boolean };

/** Duration in minutes from the model's fields: explicit end wins, else durationMin, else 60. Invalid → null. */
export function eventDurationMin(input: EventPlanInput): number | null {
  const s = new Date(input.start).getTime();
  if (!Number.isFinite(s)) return null;
  if (input.end !== undefined) {
    const e = new Date(input.end).getTime();
    if (!Number.isFinite(e) || e <= s) return null;
    if (input.daily) return null; // daily duration comes from the clock window, see planEventSlots
    const m = Math.round((e - s) / 60000);
    return m > 0 && m <= MAX_EVENT_MIN ? m : null;
  }
  const d = Number(input.durationMin);
  if (input.durationMin === undefined || !Number.isFinite(d)) return 60;
  return d > 0 && d <= MAX_EVENT_MIN ? Math.round(d) : null;
}

/** Builds the concrete calendar entries. Throws a user-readable Error when the request can't be scheduled. */
export function planEventSlots(input: EventPlanInput): EventSlot[] {
  const start = new Date(input.start);
  if (!Number.isFinite(start.getTime())) throw Error("I didn't catch a valid start date and time.");
  if (input.daily) {
    if (!input.end) throw Error('Tell me the last day and the daily end time for a daily assignment.');
    const last = new Date(input.end);
    if (!Number.isFinite(last.getTime()) || last <= start) throw Error('The last day must come after the first day.');
    // Daily window: start clock time → end clock time, measured on the first day (local time).
    const windowEnd = new Date(start);
    windowEnd.setHours(last.getHours(), last.getMinutes(), 0, 0);
    let len = windowEnd.getTime() - start.getTime();
    if (len <= 0) len += 24 * 3600000; // overnight window, e.g. 18:00–06:00
    const slots: EventSlot[] = [];
    const lastDay = new Date(last); lastDay.setHours(23, 59, 59, 999);
    for (let d = new Date(start); d.getTime() <= lastDay.getTime(); d.setDate(d.getDate() + 1)) {
      const s = new Date(d), e = new Date(s.getTime() + len);
      if (s.getTime() >= last.getTime() && slots.length) break; // window would start at/after the stated end
      slots.push({ start: s, end: e });
      if (slots.length > MAX_DAILY_ENTRIES) throw Error(`That is more than ${MAX_DAILY_ENTRIES} daily entries. Use a shorter range.`);
    }
    if (!slots.length) throw Error('That range has no days in it.');
    return slots;
  }
  const mins = eventDurationMin(input);
  if (mins === null) throw Error(input.end ? 'The end must be after the start and within 30 days.' : 'Events can be up to 30 days long.');
  return [{ start, end: new Date(start.getTime() + mins * 60000) }];
}

export type SlotEvaluation = { slot: EventSlot; result: ConflictEvaluation };

/** Evaluates every slot against the events the provider returned for the whole range. */
export function evaluateSlots(events: CalendarCandidate[], slots: EventSlot[], title: string): SlotEvaluation[] {
  return slots.map((slot) => ({ slot, result: evaluateCalendarConflicts(events, slot.start, slot.end, title) }));
}

const day = (d: Date | number) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const clock = (d: Date | number) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export type ConflictReport = {
  blocked: { day: string; conflicts: { title: string; when: string; reason: string }[] }[];
  clearSlots: EventSlot[];
  alternatives: string[];
  message: string;
};

/** Structured conflict report: what blocked which day, plus options the user can pick with one word. */
export function conflictReport(evals: SlotEvaluation[], title: string): ConflictReport | null {
  const blockedEvals = evals.filter((e) => e.result.blockers.length);
  if (!blockedEvals.length) return null;
  const blocked = blockedEvals.map((e) => ({
    day: day(e.slot.start),
    conflicts: e.result.blockers.map((b) => ({
      title: b.title,
      when: `${day(b.start)} ${clock(b.start)}–${clock(b.end)}`,
      reason: b.reason === 'duplicate' ? 'already on the calendar with the same title and time' : 'same person already has leave recorded then',
    })),
  }));
  const clearSlots = evals.filter((e) => !e.result.blockers.length).map((e) => e.slot);
  const alternatives: string[] = [];
  const allDuplicates = blockedEvals.every((e) => e.result.blockers.every((b) => b.reason === 'duplicate'));
  if (clearSlots.length) alternatives.push(`Add only the ${clearSlots.length} day${clearSlots.length > 1 ? 's' : ''} without a conflict`);
  if (evals.length === 1 && evals[0].slot.end.getTime() - evals[0].slot.start.getTime() > 24 * 3600000) alternatives.push('Split it into one entry per day');
  if (!allDuplicates) alternatives.push('Shift the time or use a different title for the conflicting day');
  if (allDuplicates) alternatives.push('Leave it as is — it is already on the calendar');
  const lines = blocked.map((b) => `${b.day}: ${b.conflicts.map((c) => `"${c.title}" (${c.when}) — ${c.reason}`).join('; ')}`);
  const message = `I didn't add ${title}. Conflict${lines.length > 1 ? 's' : ''}:\n${lines.join('\n')}\nOptions: ${alternatives.join(' · ')}.`;
  return { blocked, clearSlots, alternatives, message };
}

/** Days to shift a whole series: explicit shiftDays wins, else the gap from the first entry's day to newStart (YYYY-MM-DD). */
export function seriesShiftDays(firstStart: Date, opts: { shiftDays?: number; newStart?: string }): number | null {
  if (Number.isInteger(opts.shiftDays) && opts.shiftDays !== 0 && Math.abs(opts.shiftDays!) <= 366) return opts.shiftDays!;
  if (!opts.newStart || !/^\d{4}-\d{2}-\d{2}$/.test(opts.newStart)) return null;
  const [y, m, d] = opts.newStart.split('-').map(Number);
  const target = new Date(y, m - 1, d), first = new Date(firstStart.getFullYear(), firstStart.getMonth(), firstStart.getDate());
  const days = Math.round((target.getTime() - first.getTime()) / 86400000);
  return days !== 0 && Math.abs(days) <= 366 ? days : null;
}
export const shiftDate = (d: Date, days: number) => { const x = new Date(d); x.setDate(x.getDate() + days); return x; };

export type Repeat = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';
/** Recurrence for expo-calendar; until is a YYYY-MM-DD or ISO date (inclusive), otherwise it repeats with no end. */
export function repeatRule(repeat: Repeat, until?: string): { frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'; interval: number; endDate?: Date } {
  const end = until ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(until) ? until + 'T23:59:59' : until) : undefined;
  if (end && !Number.isFinite(end.getTime())) throw Error('I didn’t catch when the repeating event should stop.');
  const base = repeat === 'biweekly' ? { frequency: 'weekly' as const, interval: 2 } : { frequency: repeat, interval: 1 };
  return end ? { ...base, endDate: end } : base;
}
