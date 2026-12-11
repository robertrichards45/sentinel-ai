import { calendarDate } from './calendarRange';

export type RosterKind = 'work' | 'event';
export type RosterInput = { kind: RosterKind; roster: string; date: string; person: string; role: string; assignment: string };
export type RosterEntry = RosterInput & { id: number; revision: number };

const clean = (value: unknown, max: number, required = true) =>
  typeof value === 'string' && value.trim().length <= max && (!required || !!value.trim()) ? value.trim() : null;

export function rosterInput(value: Record<string, unknown>): RosterInput | null {
  const { kind, date } = value;
  const roster = clean(value.roster, 100), person = clean(value.person, 100), role = clean(value.role, 100);
  const assignment = clean(value.assignment ?? '', 300, false);
  if ((kind !== 'work' && kind !== 'event') || typeof date !== 'string' || !calendarDate(date) ||
      roster === null || person === null || role === null || assignment === null) return null;
  return { kind, roster, date, person, role, assignment };
}

export function rosterEntryText(entry: RosterInput) {
  return [`${entry.roster} · ${entry.date} · ${entry.kind === 'work' ? 'Work' : 'Event'}`,
    `${entry.person} · ${entry.role}`, entry.assignment].filter(Boolean).join('\n');
}
