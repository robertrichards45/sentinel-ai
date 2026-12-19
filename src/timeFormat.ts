// One place for how Alice writes clock times, so "use military time" changes every screen and every spoken time.
// Pure (no storage): settings.ts tells it the current choice.
export type ClockFormat = '' | '12' | '24'; // '' = 12-hour (Alice's default)
let fmt: ClockFormat = '';
export const setClockFormat = (f: ClockFormat | undefined) => { fmt = f === '24' ? '24' : f === '12' ? '12' : ''; };
export const clock24 = () => fmt === '24';

const hourOpts = (): Intl.DateTimeFormatOptions => (clock24() ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { hour: 'numeric', minute: '2-digit', hour12: true });

/** "2:05 PM", or "14:05" with the 24-hour clock. */
export function clockTime(d: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { ...hourOpts(), ...(timeZone ? { timeZone } : {}) }).format(d);
}
/** A date-and-time with extra date parts, e.g. { weekday: 'long', month: 'short', day: 'numeric' }. */
export function clockDateTime(d: Date, date: Intl.DateTimeFormatOptions, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { ...date, ...hourOpts(), ...(timeZone ? { timeZone } : {}) }).format(d);
}
/** Big clock: digits and the AM/PM mark separately ("" with the 24-hour clock). */
export function clockParts(d: Date): { time: string; ampm: string } {
  const s = clockTime(d);
  if (clock24()) return { time: s, ampm: '' };
  return { time: s.replace(/\s?[AP]M$/i, ''), ampm: (s.match(/[AP]M/i)?.[0] ?? '').toUpperCase() };
}
