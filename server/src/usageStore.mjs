import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { openSqlite } from './db.mjs';

const MAX_KEYS = 200_000;

function trimExcessIpKeys(counts) {
  if (counts.size <= MAX_KEYS) return;
  // Evict ephemeral per-IP rate-limit buckets first before hitting the hard reload ceiling.
  for (const k of counts.keys()) {
    if (/^(reg|dpair|dsetup|pcdl|pccode):/.test(k)) {
      counts.delete(k);
      if (counts.size <= MAX_KEYS - 5000) break;
    }
  }
}

/** Optional single-process durable daily counter store (SQLite WAL or atomic JSON). Fails closed on corruption. */
export function dailyStore(file = '', clock = () => new Date().toISOString().slice(0, 10)) {
  const useSqlite = !!file && /\.(db|sqlite|sqlite3)$/i.test(file);
  let db = null;
  let day = '', counts = new Map(), loaded = false, failed = false;

  function persist(next, d) {
    if (!file) return;
    if (useSqlite) {
      try {
        db ??= openSqlite(file);
        db.set('usage', 'daily', { version: 1, day: d, counts: [...next] });
      } catch {
        failed = true;
        throw Object.assign(Error('Usage storage unavailable; requests paused.'), { status: 503 });
      }
      return;
    }
    const tmp = file + '.' + process.pid + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const fd = openSync(tmp, 'w', 0o600);
      try { writeFileSync(fd, JSON.stringify({ version: 1, day: d, counts: [...next] })); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(tmp, file);
    } catch {
      failed = true;
      try { unlinkSync(tmp); } catch {}
      throw Object.assign(Error('Usage storage unavailable; requests paused.'), { status: 503 });
    }
  }

  function validatePayload(v) {
    if (!v || v.version !== 1 || typeof v.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.day)
      || !Array.isArray(v.counts) || v.counts.length > 250000
      || v.counts.some((x) => !Array.isArray(x) || x.length !== 2 || typeof x[0] !== 'string' || x[0].length > 256 || !Number.isSafeInteger(x[1]) || x[1] < 0)
      || new Set(v.counts.map((x) => x[0])).size !== v.counts.length) {
      throw Error('invalid usage payload');
    }
    return v;
  }

  function ensure() {
    if (failed) throw Object.assign(Error('Usage storage unavailable; requests paused.'), { status: 503 });
    if (!loaded) {
      try {
        if (useSqlite) {
          db = openSqlite(file);
          const v = db?.get('usage', 'daily');
          if (v) { validatePayload(v); day = v.day; counts = new Map(v.counts); }
        } else if (file && existsSync(file)) {
          const v = validatePayload(JSON.parse(readFileSync(file, 'utf8')));
          day = v.day; counts = new Map(v.counts);
        }
        loaded = true;
      } catch {
        failed = true;
        throw Object.assign(Error('Usage storage unavailable; requests paused.'), { status: 503 });
      }
    }
    const now = clock();
    if (now !== day) {
      const next = new Map();
      persist(next, now);
      day = now; counts = next;
    }
  }

  return {
    snapshot() { ensure(); return { day, counts: new Map(counts) }; },
    update(fn) {
      ensure();
      const next = new Map(counts);
      const result = fn(next);
      if (result === false) return false;
      trimExcessIpKeys(next);
      persist(next, day);
      counts = next;
      return result;
    },
    durable: !!file,
  };
}
