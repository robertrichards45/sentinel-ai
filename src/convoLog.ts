/**
 * Everything said with Alice (typed, spoken, live), backed by expo-sqlite WAL + FTS5 when on device
 * (eliminating full 20,000-turn JSON file rewrites on every turn), with automatic migration from convlog.json
 * and seamless JSON fallback in non-SQLite environments.
 */
import * as SQLite from 'expo-sqlite';
import { readJson, writeJson, deleteFile } from './storage';
import { LogTurn, recall, describeTurns, type ConversationSource } from './recallCore';
import { getSettings } from './settings';

const MAX_TURNS = 20000;
let db: SQLite.SQLiteDatabase | null = null;
let dbFailed = false;
let log: LogTurn[] = [];
let loaded: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let version = 0;
let wiping = false;
let pendingWrites: Promise<unknown> = Promise.resolve();

function getDb(): SQLite.SQLiteDatabase | null {
  if (dbFailed) return null;
  if (db) return db;
  try {
    if (typeof SQLite?.openDatabaseSync !== 'function') { dbFailed = true; return null; }
    const opened = SQLite.openDatabaseSync('alice-convo.db');
    opened.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS turns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        t INTEGER NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        source TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_turns_t ON turns(t);
    `);
    try {
      opened.execSync(`
        CREATE VIRTUAL TABLE IF NOT EXISTS turns_fts USING fts5(text, content='turns', content_rowid='id');
        CREATE TRIGGER IF NOT EXISTS turns_ai AFTER INSERT ON turns BEGIN
          INSERT INTO turns_fts(rowid, text) VALUES (new.id, new.text);
        END;
        CREATE TRIGGER IF NOT EXISTS turns_ad AFTER DELETE ON turns BEGIN
          INSERT INTO turns_fts(turns_fts, rowid, text) VALUES ('delete', old.id, old.text);
        END;
      `);
    } catch { /* FTS5 optional if platform SQLite build omits it */ }
    db = opened;
    return db;
  } catch {
    dbFailed = true;
    return null;
  }
}

const load = () => (loaded ??= (async () => {
  const sq = getDb();
  if (sq) {
    try {
      const countRow = sq.getFirstSync<{ c: number }>('SELECT COUNT(*) as c FROM turns');
      if (!countRow?.c) {
        // One-time transparent migration from legacy convlog.json
        const legacy = await readJson<LogTurn[]>('convlog.json', []);
        if (Array.isArray(legacy) && legacy.length) {
          sq.withTransactionSync(() => {
            const stmt = sq.prepareSync('INSERT INTO turns(t, role, text, source) VALUES (?, ?, ?, ?)');
            try {
              for (const x of legacy.slice(-MAX_TURNS)) {
                stmt.executeSync([x.t || Date.now(), x.role === 'assistant' ? 'assistant' : 'user', String(x.text || '').slice(0, 4000), x.source ?? null]);
              }
            } finally { stmt.finalizeSync(); }
          });
          deleteFile('convlog.json');
        }
      }
      const rows = sq.getAllSync<{ t: number; role: string; text: string; source: string | null }>(
        'SELECT t, role, text, source FROM turns ORDER BY id DESC LIMIT 2000',
      );
      log = rows.reverse().map((r) => ({ t: r.t, role: r.role === 'assistant' ? 'assistant' : 'user', text: r.text, ...(r.source ? { source: r.source as ConversationSource } : {}) }));
      return;
    } catch { /* fallback to JSON */ }
  }
  const saved = await readJson<LogTurn[]>('convlog.json', []);
  log = Array.isArray(saved) ? saved : [];
})());

const saveSoon = () => {
  if (getDb()) return; // SQLite persists incrementally per turn
  if (saveTimer) clearTimeout(saveTimer);
  const epoch = version;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const snapshot = log.slice();
    pendingWrites = pendingWrites.catch(() => undefined).then(async () => {
      if (epoch === version && !wiping) await writeJson('convlog.json', snapshot);
    }).catch(() => {});
  }, 1500);
};

export async function logTurn(role: LogTurn['role'], text: string, source?: ConversationSource) {
  if (wiping || !getSettings().memoryEnabled) return;
  const epoch = version;
  await load();
  if (wiping || epoch !== version || !getSettings().memoryEnabled) return;
  const t = text.trim(); if (!t) return;
  const entry: LogTurn = { t: Date.now(), role, text: t.slice(0, 4000), ...(source ? { source } : {}) };
  log.push(entry);
  if (log.length > 2000) log = log.slice(-2000);
  const sq = getDb();
  if (sq) {
    try {
      sq.runSync('INSERT INTO turns(t, role, text, source) VALUES (?, ?, ?, ?)', [entry.t, entry.role, entry.text, entry.source ?? null]);
      // Periodically prune above MAX_TURNS
      if (log.length % 200 === 0) {
        sq.runSync(`DELETE FROM turns WHERE id NOT IN (SELECT id FROM turns ORDER BY id DESC LIMIT ${MAX_TURNS})`);
      }
      return;
    } catch { /* fallback to JSON */ }
  }
  saveSoon();
}

export async function recentTurns(n: number) { await load(); return log.slice(-n); }

export async function recallText(query: string, last?: number, who?: 'user' | 'assistant' | 'any', source?: ConversationSource): Promise<string> {
  await load();
  const sq = getDb();
  if (sq && query.trim()) {
    try {
      const ftsQuery = query.trim().split(/\s+/).map((w) => w.replace(/[^a-zA-Z0-9]/g, '')).filter((w) => w.length > 1).slice(0, 6).join(' OR ');
      if (ftsQuery) {
        const rows = sq.getAllSync<{ t: number; role: string; text: string; source: string | null }>(
          'SELECT t.t, t.role, t.text, t.source FROM turns t JOIN turns_fts f ON t.id = f.rowid WHERE turns_fts MATCH ? ORDER BY t.id DESC LIMIT 200',
          [ftsQuery],
        );
        if (rows.length) {
          const turns: LogTurn[] = rows.reverse().map((r) => ({ t: r.t, role: r.role === 'assistant' ? 'assistant' : 'user', text: r.text, ...(r.source ? { source: r.source as ConversationSource } : {}) }));
          return describeTurns(recall(turns, query, { last, who, source }));
        }
      }
    } catch { /* fall through to in-memory recall */ }
  }
  return describeTurns(recall(log, query, { last, who, source }));
}

export async function recentActions(n = 8): Promise<string> {
  await load();
  const acts = log.filter((x) => x.text.startsWith('[action]')).slice(-n);
  if (!acts.length) return "I haven't taken any actions recently.";
  return 'My recent actions, oldest first (explain the reason for each from the conversation around it):\n' + acts.map((x) => `${new Date(x.t).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}: ${x.text.slice(9)}`).join('\n');
}

export async function wipeLog() {
  wiping = true; version++;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    await load();
    log = [];
    await pendingWrites.catch(() => undefined);
    const sq = getDb();
    if (sq) { try { sq.runSync('DELETE FROM turns'); } catch {} }
    deleteFile('convlog.json');
  } finally { wiping = false; }
}
load();
