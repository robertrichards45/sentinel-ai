/** Flexible repeats for calendar events and reminders (pure, unit-tested).
 *  Any interval: every N days / weeks / months / years (e.g. every 3 or 6 months), on chosen weekdays
 *  ("Mon, Wed, Fri"), a day of the month (the 15th, the last day), or the nth weekday ("second Tuesday",
 *  "last Friday"); ending on a date, after a number of times, or never. Output matches expo-calendar's RecurrenceRule. */

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';
export type RepeatSpec = { every?: number; unit: RepeatUnit; weekdays?: string[]; monthDay?: number; nth?: number; until?: string; count?: number };
export type Rule = { frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'; interval: number; endDate?: Date; occurrence?: number;
  daysOfTheWeek?: { dayOfTheWeek: number; weekNumber?: number }[]; daysOfTheMonth?: number[]; monthsOfTheYear?: number[] };

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayIndex = (d: string) => { const i = DAYS.indexOf(d.trim().toLowerCase().slice(0, 3)); return i < 0 ? null : i; };
const ord = (n: number) => n === -1 ? 'last' : n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

/** Shorthand words → spec. */
export function shorthandSpec(word: string): RepeatSpec | null {
  const w = word.trim().toLowerCase().replace(/[-_]/g, ' ');
  const map: Record<string, RepeatSpec> = {
    daily: { unit: 'day' }, weekdays: { unit: 'week', weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'] }, weekly: { unit: 'week' },
    biweekly: { unit: 'week', every: 2 }, 'every other week': { unit: 'week', every: 2 }, monthly: { unit: 'month' },
    quarterly: { unit: 'month', every: 3 }, 'semiannually': { unit: 'month', every: 6 }, 'every six months': { unit: 'month', every: 6 },
    yearly: { unit: 'year' }, annually: { unit: 'year' },
  };
  return map[w] ?? null;
}

/** Builds the rule. start is the first occurrence (gives the weekday/day of month when none is named). Throws a user-readable Error. */
export function buildRule(spec: RepeatSpec, start: Date): Rule {
  const every = spec.every === undefined ? 1 : Math.round(Number(spec.every));
  if (!['day', 'week', 'month', 'year'].includes(spec.unit)) throw Error('Repeat every day, week, month or year?');
  if (!Number.isFinite(every) || every < 1 || every > 999) throw Error('How often should it repeat?');
  const frequency = ({ day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' } as const)[spec.unit];
  const rule: Rule = { frequency, interval: every };
  if (spec.weekdays?.length) {
    const idx = [...new Set(spec.weekdays.map(dayIndex))];
    if (idx.some((i) => i === null)) throw Error('I didn’t catch which days of the week.');
    if (spec.unit === 'week') rule.daysOfTheWeek = (idx as number[]).sort().map((i) => ({ dayOfTheWeek: i + 1 }));
    else if (spec.unit === 'month' || spec.unit === 'year') {
      const n = spec.nth ?? 1;
      if (![1, 2, 3, 4, 5, -1].includes(n)) throw Error('Which week of the month: first, second, third, fourth or last?');
      rule.daysOfTheWeek = (idx as number[]).map((i) => ({ dayOfTheWeek: i + 1, weekNumber: n }));
      if (spec.unit === 'year') rule.monthsOfTheYear = [start.getMonth() + 1];
    } else throw Error('Days of the week work with weekly, monthly or yearly repeats.');
  } else if (spec.monthDay !== undefined) {
    const d = Math.round(Number(spec.monthDay));
    if (spec.unit !== 'month' && spec.unit !== 'year') throw Error('A day of the month needs a monthly or yearly repeat.');
    if (!(d === -1 || (d >= 1 && d <= 31))) throw Error('Which day of the month (1–31, or last)?');
    rule.daysOfTheMonth = [d];
    if (spec.unit === 'year') rule.monthsOfTheYear = [start.getMonth() + 1];
  }
  if (spec.until) {
    const end = new Date(/^\d{4}-\d{2}-\d{2}$/.test(spec.until) ? spec.until + 'T23:59:59' : spec.until);
    if (!Number.isFinite(end.getTime())) throw Error('I didn’t catch when it should stop repeating.');
    if (end.getTime() < start.getTime()) throw Error('The repeat would end before it starts.');
    rule.endDate = end;
  } else if (spec.count !== undefined) {
    const c = Math.round(Number(spec.count));
    if (!Number.isFinite(c) || c < 1 || c > 999) throw Error('How many times should it repeat?');
    rule.occurrence = c;
  }
  return rule;
}

/** "every 3 months on the 15th until Jun 1, 2027" */
export function describeRule(rule: Rule): string {
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rule.frequency];
  let s = rule.interval === 1 ? `every ${unit}` : rule.interval === 2 && unit === 'week' ? 'every other week' : `every ${rule.interval} ${unit}s`;
  if (rule.daysOfTheWeek?.length) {
    const names = rule.daysOfTheWeek.map((d) => DAY_NAMES[d.dayOfTheWeek - 1]);
    const n = rule.daysOfTheWeek[0].weekNumber;
    s += n ? ` on the ${ord(n)} ${names.join(' and ')}` : names.length === 5 && !names.includes('Saturday') && !names.includes('Sunday') ? ' on weekdays' : ` on ${names.join(', ')}`;
  } else if (rule.daysOfTheMonth?.length) s += ` on the ${rule.daysOfTheMonth[0] === -1 ? 'last day' : ord(rule.daysOfTheMonth[0])}`;
  if (rule.endDate) s += ` until ${rule.endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  else if (rule.occurrence) s += `, ${rule.occurrence} time${rule.occurrence > 1 ? 's' : ''}`;
  return s;
}

/** Reads the model's repeat fields (shorthand word or detailed fields). null = not repeating. */
export function specFrom(a: { repeat?: unknown; repeatEvery?: unknown; repeatUnit?: unknown; repeatWeekdays?: unknown; repeatMonthDay?: unknown; repeatNth?: unknown; repeatUntil?: unknown; repeatCount?: unknown }): RepeatSpec | null {
  const base = typeof a.repeat === 'string' ? shorthandSpec(a.repeat) : null;
  const unit = typeof a.repeatUnit === 'string' && ['day', 'week', 'month', 'year'].includes(a.repeatUnit.replace(/s$/, '')) ? a.repeatUnit.replace(/s$/, '') as RepeatUnit : base?.unit;
  if (!unit) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const weekdays = Array.isArray(a.repeatWeekdays) ? a.repeatWeekdays.filter((x): x is string => typeof x === 'string').slice(0, 7) : base?.weekdays;
  const spec: RepeatSpec = { unit, every: num(a.repeatEvery) ?? base?.every };
  if (weekdays?.length) spec.weekdays = weekdays;
  const md = num(a.repeatMonthDay), nth = num(a.repeatNth), count = num(a.repeatCount);
  if (md !== undefined) spec.monthDay = md;
  if (nth !== undefined) spec.nth = nth;
  if (typeof a.repeatUntil === 'string' && a.repeatUntil.trim()) spec.until = a.repeatUntil.trim().slice(0, 40);
  else if (count !== undefined) spec.count = count;
  return spec;
}
