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

/** Write paths fail closed if the calendar provider returns malformed event coverage. */
export function strictCalendarConflicts(events:CalendarCandidate[],start:Date,end:Date,title:string){
 const time=(v:unknown)=>v instanceof Date?v.getTime():typeof v==='string'||typeof v==='number'?new Date(v).getTime():NaN;
 if(!Array.isArray(events)||events.some(e=>!e||!Number.isFinite(time(e.startDate))||!Number.isFinite(time(e.endDate))||time(e.startDate)>=time(e.endDate)))throw Error('Calendar returned incomplete or invalid event coverage.');
 return calendarConflicts(events,start,end,title);
}

const LEAVE_OR_PERSONNEL_RE = /\b(leave|pto|vacation|sick|military|admin|comp|training|overtime|shift|off|rdo|detail|watch)\b/i;

function extractSubjectName(title: string): string | null {
  const cleaned = title.replace(LEAVE_OR_PERSONNEL_RE, '').replace(/\b(on|for|the|all|day|hours?|hrs?|am|pm)\b/gi, '').replace(/[^a-zA-Z .'-]/g, ' ').trim().replace(/\s+/g, ' ');
  return cleaned.length >= 2 ? cleaned.toLowerCase() : null;
}

export type ConflictEvaluation = {
  blockers: { title: string; start: number; end: number; reason: 'duplicate' | 'same_person_leave_conflict' }[];
  warnings: string[];
  permittedOverlaps: { title: string; start: number; end: number }[];
};

/** Distinguishes true conflicts (exact duplicates, same-employee leave/shift clash) from permitted overlaps
 *  (different employees on leave, multiple all-day events, training, personal overlaps). */
export function evaluateCalendarConflicts(
  events: CalendarCandidate[],
  start: Date,
  end: Date,
  title: string,
  opts: { allowOverlap?: boolean } = {},
): ConflictEvaluation {
  const overlaps = strictCalendarConflicts(events, start, end, title);
  const blockers: ConflictEvaluation['blockers'] = [];
  const warnings: string[] = [];
  const permittedOverlaps: ConflictEvaluation['permittedOverlaps'] = [];

  const newIsLeave = LEAVE_OR_PERSONNEL_RE.test(title);
  const newSubject = extractSubjectName(title);

  for (const ov of overlaps) {
    if (ov.duplicate) {
      blockers.push({ title: ov.title, start: ov.start, end: ov.end, reason: 'duplicate' });
      continue;
    }
    const existingIsLeave = LEAVE_OR_PERSONNEL_RE.test(ov.title);
    const existingSubject = extractSubjectName(ov.title);

    // Different employees on leave/training/shift simultaneously -> ALWAYS permitted
    if (newIsLeave && existingIsLeave && newSubject && existingSubject && newSubject !== existingSubject) {
      permittedOverlaps.push({ title: ov.title, start: ov.start, end: ov.end });
      continue;
    }
    // Same employee with overlapping leave/shift -> warn or flag, never block distinct people
    if (newIsLeave && existingIsLeave && newSubject && existingSubject && newSubject === existingSubject) {
      blockers.push({ title: ov.title, start: ov.start, end: ov.end, reason: 'same_person_leave_conflict' });
      continue;
    }
    // All-day events, training, personal overlaps -> permitted (warn only if not explicitly allowed)
    permittedOverlaps.push({ title: ov.title, start: ov.start, end: ov.end });
    if (!opts.allowOverlap && !newIsLeave) {
      warnings.push(`Overlaps with ${ov.title} (${new Date(ov.start).toLocaleString()}).`);
    }
  }

  return { blockers, warnings, permittedOverlaps };
}
