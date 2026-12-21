// Robert's problem reports and feature requests for Alice. Kept on the Railway volume (ALICE_DATA_DIR) so they
// survive redeploys; in memory when no volume is configured. Claude's fix loop is the default fixer; Alice's own
// GitHub workflow (.github/workflows/alice-self-fix.yml) picks up whatever is still open after a delay.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

export function createReportStore(dir = process.env.ALICE_DATA_DIR, now = () => Date.now()) {
  const file = dir ? join(dir, 'reports.json') : null;
  let list = [];
  if (file) { try { mkdirSync(dir, { recursive: true }); const d = JSON.parse(readFileSync(file, 'utf8')); if (Array.isArray(d)) list = d; } catch {} }
  const save = () => { if (!file) return; const tmp = file + '.' + randomUUID() + '.tmp'; writeFileSync(tmp, JSON.stringify(list.slice(-500)), { mode: 0o600 }); renameSync(tmp, file); };
  return {
    durable: !!file,
    add(r) {
      const signature = r.signature || createHash('sha256').update([r.kind, r.area, r.app, String(r.text || '').trim().toLowerCase()].join('\0')).digest('hex').slice(0, 24);
      const existing = list.find((x) => x.signature === signature && ['open', 'in_progress'].includes(x.status));
      if (existing) return { ...existing, deduped: true };
      const rec = { id: 'R' + now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(), at: new Date(now()).toISOString(), status: 'open', signature, ...r };
      list.push(rec); save(); return rec;
    },
    /** Open reports at least minAgeMs old (the delay gives Claude, the default fixer, first turn). */
    open(minAgeMs = 0) { const cut = now() - minAgeMs; return list.filter((r) => r.status === 'open' && Date.parse(r.at) <= cut); },
    get(id) { return list.find((r) => r.id === id) ?? null; },
    mark(id, status, by, note = '') {
      const r = list.find((x) => x.id === id);
      if (!r || !['open', 'fixed', 'needs_robert', 'in_progress'].includes(status)) return null;
      Object.assign(r, { status, by: String(by || '').slice(0, 40), note: String(note || '').slice(0, 500), updated: new Date(now()).toISOString(), ...(status === 'fixed' ? { resolvedAt: new Date(now()).toISOString() } : {}) });
      save(); return r;
    },
  };
}
