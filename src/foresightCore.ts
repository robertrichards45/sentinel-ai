/** Parse proactive suggestions as civil dates, not rolling milliseconds. */
export type Foresee = { title: string; date: string; why: string };
export function parseForesight(text: string, now: Date): Foresee[] {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return [];
  let j: any; try { j = JSON.parse(m[0]); } catch { return []; }
  const civil = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const from = civil(now), end = new Date(now); end.setDate(end.getDate() + 90);
  const to = civil(end), seen = new Set<string>();
  const out: Foresee[] = [];
  for (const x of Array.isArray(j?.items) ? j.items : []) {
    if (typeof x?.title !== 'string' || typeof x.date !== 'string' || typeof x.why !== 'string') continue;
    const title = x.title.trim().replace(/\s+/g, ' ').slice(0, 80), date = x.date.trim(), why = x.why.trim().slice(0, 140);
    if (!title || !why || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to) continue;
    const d = new Date(date + 'T12:00:00');
    if (!Number.isFinite(d.getTime()) || civil(d) !== date) continue;
    const key = title.toLowerCase() + '|' + date;
    if (seen.has(key)) continue;
    seen.add(key); out.push({ title, date, why });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);
}
