// Owner problem reports and feature requests for Alice. Persisted on the Railway volume (ALICE_DATA_DIR)
// via SQLite WAL (when ALICE_DB_FILE is set) or atomic JSON so they survive redeploys.
// Claude's fix loop is the default fixer; .github/workflows/alice-self-repair.yml opens a PR for open items.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { openSqlite } from './db.mjs';

const MAX_REPORTS = 500;

export function createReportStore(dir = process.env.ALICE_DATA_DIR, now = () => Date.now()) {
  const file = dir ? join(dir, 'reports.json') : null;
  const db = dir ? openSqlite(join(dir, 'alice.db')) : null;
  let list = [];
  if (db) {
    const saved = db.get('reports', 'list');
    if (Array.isArray(saved)) list = saved.slice(-MAX_REPORTS);
  }
  if (!list.length && file) {
    try {
      mkdirSync(dir, { recursive: true });
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(d)) list = d.slice(-MAX_REPORTS);
    } catch { /* ignore */ }
  }
  const save = () => {
    if (list.length > MAX_REPORTS) list = list.slice(-MAX_REPORTS);
    if (db) { try { db.set('reports', 'list', list); } catch { /* ignore */ } }
    if (!file) return;
    mkdirSync(dir, { recursive: true });
    const tmp = file + '.' + randomUUID() + '.tmp';
    writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 });
    renameSync(tmp, file);
  };
  return {
    durable: !!(db || file),
    add(r) {
      const signature = r.signature || createHash('sha256').update([r.kind, r.area, r.app, String(r.text || '').trim().toLowerCase()].join('\0')).digest('hex').slice(0, 24);
      const existing = list.find((x) => x.signature === signature && ['open', 'in_progress'].includes(x.status));
      if (existing) return { ...existing, deduped: true };
      const rec = { id: 'R' + now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(), at: new Date(now()).toISOString(), status: 'open', signature, ...r };
      list.push(rec);
      save();
      return rec;
    },
    /** Open reports at least minAgeMs old (the delay gives Claude, the default fixer, first turn). */
    open(minAgeMs = 0) { const cut = now() - minAgeMs; return list.filter((r) => r.status === 'open' && Date.parse(r.at) <= cut); },
    get(id) { return list.find((r) => r.id === id) ?? null; },
    mark(id, status, by, note = '') {
      const r = list.find((x) => x.id === id);
      if (!r || !['open', 'fixed', 'needs_robert', 'in_progress'].includes(status)) return null;
      Object.assign(r, { status, by: String(by || '').slice(0, 40), note: String(note || '').slice(0, 500), updated: new Date(now()).toISOString(), ...(status === 'fixed' ? { resolvedAt: new Date(now()).toISOString() } : {}) });
      save();
      return r;
    },
  };
}
