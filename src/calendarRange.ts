export function calendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** Calendar dates are local and the last requested day is inclusive. */
export function calendarWindow(from: string, through = from) {
  const start = calendarDate(from), last = calendarDate(through);
  if (!start || !last || start > last) return null;
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  const limit = new Date(start.getFullYear() + 1, start.getMonth(), start.getDate());
  return end <= limit ? { start, end } : null;
}

export function monthWindow(date: Date, offset = 0) {
  return {
    start: new Date(date.getFullYear(), date.getMonth() + offset, 1),
    end: new Date(date.getFullYear(), date.getMonth() + offset + 1, 1),
  };
}
