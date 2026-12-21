/** Leave and overtime by voice: "I worked 4 hours of overtime", "took 8 hours annual", "my stub says 96 hours annual",
 *  "what's my leave balance?". On this phone (hours.json). */
import { readJson, writeJson } from './storage';
import { localDate } from './assignmentCore';
import { balances, kindOf, summary, overtimeBetween, KINDS, type HourEntry } from './hoursCore';

export async function hoursEntries() { return readJson<HourEntry[]>('hours.json', []); }
export async function hours(a: { action: 'earn' | 'use' | 'set' | 'balance' | 'history' | 'undo'; kind?: string; hours?: number; date?: string; note?: string }): Promise<string> {
  const list = await hoursEntries();
  const month = localDate(new Date()).slice(0, 7);
  if (a.action === 'balance') return list.length ? summary(list, month) : 'No leave or overtime recorded yet. Tell me your balances from your last pay stub to start.';
  if (a.action === 'history') {
    const recent = [...list].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 10);
    return recent.length ? recent.map((e) => `${e.date}: ${e.op === 'set' ? 'set' : e.op === 'earn' ? '+' : '−'}${e.hours} h ${KINDS[e.kind].toLowerCase()}${e.note ? ` (${e.note})` : ''}`).join('\n') : 'Nothing recorded yet.';
  }
  if (a.action === 'undo') { const last = list.pop(); if (!last) return 'Nothing to undo.'; await writeJson('hours.json', list); return `Removed: ${last.hours} h ${KINDS[last.kind].toLowerCase()} on ${last.date}.`; }
  const kind = kindOf(a.kind ?? '') ?? (a.action === 'earn' ? 'overtime' : null);
  if (!kind) return 'Which kind: annual, sick, comp, military leave or overtime?';
  const h = Number(a.hours);
  if (!Number.isFinite(h) || h <= 0 || h > 2000) return 'How many hours?';
  const date = a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : localDate(new Date());
  list.push({ id: Date.now().toString(36), date, kind, hours: Math.round(h * 100) / 100, op: a.action, ...(a.note ? { note: a.note.slice(0, 120) } : {}) });
  await writeJson('hours.json', list);
  const b = balances(list);
  return kind === 'overtime' ? `Logged ${h} h overtime for ${date}. This month: ${overtimeBetween(list, month + '-01', month + '-31')} h.` : `${a.action === 'set' ? 'Set' : a.action === 'earn' ? 'Added' : 'Used'} ${h} h ${KINDS[kind].toLowerCase()}. Balance: ${b[kind]} h.`;
}
