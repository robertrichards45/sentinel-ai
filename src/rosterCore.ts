import { calendarDate } from './calendarRange';

export type RosterKind = 'work' | 'event';
export type RosterInput = { kind: RosterKind; roster: string; date: string; person: string; role: string; assignment: string };
export type RosterEntry = RosterInput & { id: number; revision: number };

const clean = (value: unknown, max: number, required = true) =>
  typeof value === 'string' && value.trim().length <= max && (!required || !!value.trim()) ? value.trim() : null;

export const rosterKey = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

export function shiftNames(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 50) return null;
  const names = new Map<string, string>();
  for (const valueName of value) {
    const name = clean(valueName, 100);
    if (!name || /[\r\n,;]/.test(name) || !/\p{L}/u.test(name)) return null;
    const key = rosterKey(name);
    if (!names.has(key)) names.set(key, name);
  }
  return Array.from(names.values());
}

export const REGULAR_SHIFT = 'My shift';
const crew = /^(?:who(?:'|’)s on (?:my|the) shift|my (?:regular )?shift(?: crew| roster)?|the names on my shift)\b/i;
export const namesMemoryPhrase = (value: string) => crew.test(value) || /\b(?:rsvp(?:s|'?d|ed)?|guest list|attendee list|list of names)\b/i.test(value);

export function explicitNamesList(input: string): { label: string; names: string[] } | null {
  const prefix = /^(?:(?:hey )?alice[, ]+)?(?:please )?(?:remember|save)\s+/i;
  if (!prefix.test(input.trim())) return null;
  const rest = input.trim().replace(prefix, '');
  const parts = /^([^:\r\n]+)\s*:\s*([^\r\n]+)$/.exec(rest);
  const shift = crew.exec(rest);
  const label = shift ? REGULAR_SHIFT : parts?.[1].trim();
  if (!label || (!shift && !namesMemoryPhrase(label))) return null;
  const content = parts?.[2] ?? rest.slice(shift?.[0].length).replace(/^\s*(?:,|\bis\b|\bare\b)\s*/i,'');
  if (!parts && !/^\s*(?:,|\bis\b|\bare\b)/i.test(rest.slice(shift?.[0].length))) return null;
  const names = shiftNames(content.replace(/[.!]+$/, '').split(/\s*(?:[,;]|\band\b)\s*/i).filter(Boolean));
  return names ? { label, names } : null;
}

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
