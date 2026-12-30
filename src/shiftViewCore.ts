/** Pure model for the shift roster view: one row per person for a day, merged from the work roster, the saved
 *  lineup and the regular crew, with leave from the calendar; plus Alice's proposed changes for approval. */
import type { RosterEntry } from './rosterCore';
import { PERMANENT_ROSTER_HEADING, resolvePersonnelByName, rosterForDate, type ShiftRosterState } from './rosterIdentityCore';

export { PERMANENT_ROSTER_HEADING, resolvePersonnelByName, rosterForDate, type ShiftRosterState };

export type ShiftRow = { person: string; role: string; assignment: string; source: 'roster' | 'lineup' | 'regular'; entry?: RosterEntry; onLeave?: string };
export type Proposal = { op: 'add' | 'update' | 'remove'; person: string; role?: string; assignment?: string };

const k = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const LEAVE = /\b(leave|pto|vacation|sick|military|admin|comp|rdo|off)\b/i;

export function shiftRows(entries: RosterEntry[], lineup: string[] | null, regular: string[] | null, calendarTitles: string[] = []): ShiftRow[] {
  const rows = new Map<string, ShiftRow>();
  for (const e of entries) if (!rows.has(k(e.person))) rows.set(k(e.person), { person: e.person, role: e.role, assignment: e.assignment, source: 'roster', entry: e });
  for (const n of lineup ?? []) if (!rows.has(k(n))) rows.set(k(n), { person: n, role: '', assignment: '', source: 'lineup' });
  if (!entries.length && !(lineup ?? []).length) for (const n of regular ?? []) if (!rows.has(k(n))) rows.set(k(n), { person: n, role: '', assignment: '', source: 'regular' });
  for (const r of rows.values()) {
    const last = k(r.person).split(' ').pop() ?? '';
    const hit = calendarTitles.find((t) => LEAVE.test(t) && (k(t).includes(k(r.person)) || (last.length > 2 && new RegExp('\\b' + last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(k(t)))));
    if (hit) r.onLeave = hit;
  }
  return [...rows.values()].sort((a, b) => Number(!!a.onLeave) - Number(!!b.onLeave) || (a.role ? 0 : 1) - (b.role ? 0 : 1) || a.role.localeCompare(b.role) || a.person.localeCompare(b.person));
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** Valid proposals only: a person is required; update/remove must name someone on the roster; add must be new. */
export function validProposals(raw: unknown, rows: ShiftRow[]): Proposal[] {
  if (!Array.isArray(raw)) return [];
  const have = new Set(rows.map((r) => k(r.person)));
  return raw.slice(0, 30).flatMap((p: any) => {
    const person = typeof p?.person === 'string' ? p.person.trim().slice(0, 100) : '';
    const op = p?.op === 'remove' ? 'remove' : p?.op === 'update' ? 'update' : p?.op === 'add' ? 'add' : null;
    if (!person || !op) return [];
    if ((op === 'update' || op === 'remove') && !have.has(k(person))) return [];
    if (op === 'add' && have.has(k(person))) return [];
    const role = typeof p.role === 'string' ? p.role.trim().slice(0, 80) : undefined, assignment = typeof p.assignment === 'string' ? p.assignment.trim().slice(0, 120) : undefined;
    return [{ op, person, ...(role ? { role } : {}), ...(assignment ? { assignment } : {}) }];
  });
}
