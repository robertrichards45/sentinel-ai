/** Searching everything you've said to Alice (pure, unit-tested on the PC). */
import { calendarDate } from './calendarRange';
import { clockTime, clockDateTime, clockParts } from './timeFormat';
export type ConversationSource = 'typed' | 'voice';
export type LogTurn = { t: number; role: 'user' | 'assistant'; text: string; source?: ConversationSource };

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'about', 'what', 'did', 'i', 'you', 'me', 'my', 'we', 'say', 'said', 'tell', 'told', 'talk', 'talked', 'was', 'is', 'it', 'that', 'this', 'with', 'when', 'do', 'remember']);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
const isoRange = /\b(\d{4}-\d{2}-\d{2})(?:\s+(?:through|to)\s+(\d{4}-\d{2}-\d{2}))?\b/;

/** Date range from words like "yesterday", "today", "last week", "on Monday". */
export function dateRange(q: string, now = new Date()): [number, number] | null {
  const day = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const shift=(d:Date,n:number)=>{const x=new Date(d);x.setDate(x.getDate()+n);return day(x);};
  const l = q.toLowerCase();
  const explicit = isoRange.exec(l);
  if (explicit) {
    const from = calendarDate(explicit[1]);
    const through = calendarDate(explicit[2] ?? explicit[1]);
    return from && through && through >= from ? [day(from), shift(through, 1)] : [0, 0];
  }
  if (/\btoday\b|\bthis morning\b|\btonight\b/.test(l)) return [day(now), now.getTime()];
  if (/\byesterday\b/.test(l)) return [shift(now,-1), day(now)];
  if (/\blast week\b|\bthis week\b/.test(l)) return [shift(now,-7), now.getTime()];
  if (/\blast month\b/.test(l)) return [shift(now,-31), now.getTime()];
  const wd = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].findIndex((d) => l.includes(d));
  if (wd >= 0) { let back = (now.getDay() - wd + 7) % 7; if (back === 0) back = 7; return [shift(now,-back),shift(now,1-back)]; }
  return null;
}

export function recall(log: LogTurn[], query: string, opts: { last?: number; who?: 'user' | 'assistant' | 'any'; source?: ConversationSource } = {}, now = new Date()): LogTurn[] {
  const who = opts.who ?? 'any';
  const range = dateRange(query, now);
  const pool = log.filter((x) => (!opts.source || x.source === opts.source) &&
    (who === 'any' || x.role === who) && (!range || (x.t >= range[0] && x.t < range[1])));
  if (opts.last) return pool.slice(-opts.last);
  const q = [...new Set(words(query.toLowerCase().replace(isoRange, '').replace(/\b(today|yesterday|last week|this week|last month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g, '')))];
  if (!q.length) return pool.slice(-10);
  const scored = pool.map((x, i) => { const w = new Set(words(x.text)); const hit = q.filter((k) => w.has(k) || [...w].some((v) => v.startsWith(k) && k.length > 3)).length; return { x, s: hit / q.length + i / pool.length / 100 }; })
    .filter((r) => r.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, 12).map((r) => r.x);
  return scored.sort((a, b) => a.t - b.t);
}

export function describeTurns(turns: LogTurn[], now = new Date()): string {
  if (!turns.length) return "I couldn't find that in our past conversations.";
  const when = (t: number) => {
    const d = new Date(t), yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const date = d.toDateString();
    const label = date === now.toDateString() ? 'today' : date === yesterday.toDateString() ? 'yesterday' :
      d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
    return `${label} ${clockTime(d)}`;
  };
  return turns.map((x) => `[${when(x.t)}] ${x.role === 'user' ? 'User' : 'Alice'}: ${x.text.slice(0, 400)}`).join('\n');
}
