/** Leave and overtime balances (pure, unit-tested): annual, sick, comp, military, overtime worked, overtime paid.
 *  A ledger of entries; balances are always recomputed from it, so nothing drifts. */
export type HourKind = 'annual' | 'sick' | 'comp' | 'military' | 'overtime';
export type HourEntry = { id: string; date: string; kind: HourKind; hours: number; note?: string; op: 'set' | 'earn' | 'use' };
export const KINDS: Record<HourKind, string> = { annual: 'Annual leave', sick: 'Sick leave', comp: 'Comp time', military: 'Military leave', overtime: 'Overtime' };
export function kindOf(raw: string): HourKind | null {
  const t = raw.toLowerCase();
  return /annual|vacation|pto|holiday/.test(t) ? 'annual' : /sick/.test(t) ? 'sick' : /comp/.test(t) ? 'comp' : /military|mil leave/.test(t) ? 'military' : /overtime|\bot\b|extra (?:hours|shift)/.test(t) ? 'overtime' : null;
}
/** Balance per kind: the latest "set" (from a pay stub), plus earned, minus used after it. Overtime counts hours worked. */
export function balances(entries: HourEntry[]) {
  const out: Record<HourKind, number> = { annual: 0, sick: 0, comp: 0, military: 0, overtime: 0 };
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || (a.op === 'set' ? -1 : 1));
  for (const e of sorted) out[e.kind] = Math.round((e.op === 'set' ? e.hours : e.op === 'earn' ? out[e.kind] + e.hours : out[e.kind] - e.hours) * 100) / 100;
  return out;
}
/** Overtime hours worked in a period (default this calendar month). */
export function overtimeBetween(entries: HourEntry[], from: string, to: string) {
  return Math.round(entries.filter((e) => e.kind === 'overtime' && e.op === 'earn' && e.date >= from && e.date <= to).reduce((n, e) => n + e.hours, 0) * 100) / 100;
}
export function summary(entries: HourEntry[], month: string) {
  const b = balances(entries), ot = overtimeBetween(entries, month + '-01', month + '-31');
  return `Annual ${b.annual} h, sick ${b.sick} h, comp ${b.comp} h${b.military ? `, military ${b.military} h` : ''}. Overtime this month: ${ot} h.`;
}
