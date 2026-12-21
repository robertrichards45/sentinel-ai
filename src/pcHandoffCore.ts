/** Things Alice on the PC hands to Alice on the iPhone (reminders, notes, calendar events).
 *  The PC puts them in the synced "phoneInbox"; the phone turns each into its normal action once. Pure and testable. */
import type { Action } from './intents';

export type PcItem = {
  id: string; kind: string; title?: string; text?: string; due?: string; start?: string;
  durationMin?: number; place?: string; updatedAt?: number; deletedAt?: number | null;
};
export type PcHandoff = { id: string; action: Action; label: string };

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** "2026-12-22 14:00", "2026-12-22T14:00", "2026-12-22" → local "2026-12-22T14:00:00" (or null). */
export function localStamp(v: unknown): string | null {
  const s = String(v ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (!m) return null;
  const [y, mo, d, h = '9', mi = '00', se = '00'] = m.slice(1);
  const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se));
  if (dt.getFullYear() !== Number(y) || dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d) || Number(h) > 23 || Number(mi) > 59) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${y}-${mo}-${d}T${p(Number(h))}:${mi}:${se}`;
}

const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function pcHandoffs(items: unknown, applied: ReadonlySet<string>, now = Date.now()): PcHandoff[] {
  if (!Array.isArray(items)) return [];
  const out: PcHandoff[] = [];
  for (const raw of items as PcItem[]) {
    if (!raw || typeof raw.id !== 'string' || !raw.id.startsWith('pc-') || applied.has(raw.id) || raw.deletedAt) continue;
    if (typeof raw.updatedAt === 'number' && now - raw.updatedAt > WEEK) continue;
    const kind = String(raw.kind || '').toLowerCase();
    if (kind === 'note') {
      const text = clean(raw.text ?? raw.title, 2000);
      if (text) out.push({ id: raw.id, action: { type: 'note', text }, label: `note "${text.slice(0, 60)}"` });
    } else if (kind === 'reminder') {
      const title = clean(raw.title ?? raw.text, 200); if (!title) continue;
      const due = raw.due ? localStamp(raw.due) : null;
      out.push({ id: raw.id, action: due ? { type: 'reminder', title, due } : { type: 'reminder', title }, label: `reminder "${title}"` });
    } else if (kind === 'event') {
      const title = clean(raw.title ?? raw.text, 200), start = localStamp(raw.start);
      if (!title || !start) continue;
      const d = Number(raw.durationMin), place = clean(raw.place, 200);
      out.push({ id: raw.id, action: { type: 'event', title, start, durationMin: Number.isFinite(d) && d > 0 && d <= 43200 ? Math.round(d) : 60, ...(place ? { place } : {}) }, label: `event "${title}"` });
    }
  }
  return out.slice(0, 20);
}
