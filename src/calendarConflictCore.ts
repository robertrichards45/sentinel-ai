/** Pure calendar interval logic. Half-open ranges permit adjacent appointments. */
export type CalendarCandidate = { id?: string; title?: string; startDate: string | number | Date; endDate: string | number | Date; allDay?: boolean };
export function calendarConflicts(events: CalendarCandidate[], start: Date, end: Date, title: string) {
  const a = start.getTime(), b = end.getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) throw new Error('Invalid event interval.');
  const normal = (s?: string) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const seen = new Set<string>();
  const overlaps: { title: string; start: number; end: number; duplicate: boolean }[] = [];
  for (const e of events) {
    const x = new Date(e.startDate instanceof Date ? e.startDate.getTime() : e.startDate).getTime();
    const y = new Date(e.endDate instanceof Date ? e.endDate.getTime() : e.endDate).getTime();
    if (!Number.isFinite(x) || !Number.isFinite(y) || x >= y || a >= y || b <= x) continue;
    const label = e.title?.trim() || 'Untitled event';
    const key = (e.id ?? normal(label)) + '|' + x + '|' + y;
    if (seen.has(key)) continue;
    seen.add(key);
    overlaps.push({ title: label, start: x, end: y, duplicate: x === a && y === b && normal(label) === normal(title) });
  }
  return overlaps.sort((x, y) => x.start - y.start || x.title.localeCompare(y.title));
}
