// Zero-dependency SQLite WAL persistence backed by Node's built-in node:sqlite (Node 22.5+ / 24).
// Used by usageStore, budgetStore, syncStore, reportStore, auth registry, and desktop device registry
// whenever ALICE_DB_FILE or ALICE_DATA_DIR is configured.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

let sqliteMod = null;
try {
  sqliteMod = await import('node:sqlite');
} catch {
  sqliteMod = null;
}

const openDbs = new Map();

export function sqliteAvailable() {
  return !!sqliteMod?.DatabaseSync;
}

export function openSqlite(file) {
  if (!file || !sqliteMod?.DatabaseSync) return null;
  if (openDbs.has(file)) return openDbs.get(file);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new sqliteMod.DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS kv_store (
      namespace TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (namespace, key)
    );
    CREATE INDEX IF NOT EXISTS idx_kv_ns_updated ON kv_store(namespace, updated_at);
  `);

  const stmtGet = db.prepare('SELECT value, updated_at FROM kv_store WHERE namespace = ? AND key = ?');
  const stmtSet = db.prepare('INSERT INTO kv_store(namespace, key, value, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(namespace, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at');
  const stmtDel = db.prepare('DELETE FROM kv_store WHERE namespace = ? AND key = ?');
  const stmtAll = db.prepare('SELECT key, value, updated_at FROM kv_store WHERE namespace = ?');
  const stmtDelNs = db.prepare('DELETE FROM kv_store WHERE namespace = ?');
  const stmtPrune = db.prepare('DELETE FROM kv_store WHERE namespace = ? AND updated_at < ?');

  const wrapper = {
    file,
    get(namespace, key) {
      const row = stmtGet.get(namespace, key);
      if (!row) return null;
      try { return JSON.parse(row.value); } catch { return null; }
    },
    set(namespace, key, value, updatedAt = Date.now()) {
      stmtSet.run(namespace, key, JSON.stringify(value), updatedAt);
    },
    del(namespace, key) {
      stmtDel.run(namespace, key);
    },
    all(namespace) {
      const rows = stmtAll.all(namespace);
      const out = [];
      for (const row of rows) {
        try { out.push([row.key, JSON.parse(row.value), row.updated_at]); } catch { /* skip corrupt row */ }
      }
      return out;
    },
    clearNamespace(namespace) {
      stmtDelNs.run(namespace);
    },
    pruneBefore(namespace, cutoffTs) {
      stmtPrune.run(namespace, cutoffTs);
    },
    close() {
      try { db.close(); } catch { /* ignore */ }
      openDbs.delete(file);
    },
  };
  openDbs.set(file, wrapper);
  return wrapper;
}

export function closeAllSqlite() {
  for (const w of [...openDbs.values()]) w.close();
}
