// Cross-device authenticated sync store per installId (SQLite WAL or atomic JSON).
// Keeps phone, Windows desktop, and web clients synchronized with tombstones, secret redaction,
// prototype-pollution protection, and optional optimistic concurrency (expectedRevision).
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { dirname } from 'node:path';
import { openSqlite } from './db.mjs';

const BUCKETS = [
  'memory', 'knowledgeGraph', 'assignments', 'preferences', 'projects', 'audit',
  'notes', 'workspaces', 'personnel', 'pronunciations', 'forms', 'commsDirectory',
  'conversations', 'reminders', 'tasks', 'filesMeta', 'proactiveHistory', 'calendarDefaults', 'recallContacts',
  'phoneInbox', // reminders, notes and events that Alice on the PC hands to the phone
];
const OBJECT_BUCKETS = new Set(['preferences', 'commsDirectory', 'calendarDefaults']);
const MAX_ITEMS_PER_BUCKET = 2000;
const TOMBSTONE_GC_MS = 30 * 86_400_000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SECRET_KEY_RE = /(password|passwd|secret|token|apikey|api_key|privatekey|private_key|credential|auth|clientsecret|client_secret)/i;
const SECRET_VAL_RE = /\b(Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|dsk\.[A-Za-z0-9._-]{16,}|v2\.[A-Za-z0-9_-]{8,64}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|ars_[A-Za-z0-9_-]{20,}|GOCSPX-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/gi;

function sanitizeSyncValue(val, depth = 0) {
  if (depth > 8) return null;
  if (typeof val === 'string') return val.replace(SECRET_VAL_RE, '[REDACTED]');
  if (Array.isArray(val)) return val.map((v) => sanitizeSyncValue(v, depth + 1));
  if (val && typeof val === 'object') {
    const out = Object.create(null);
    for (const [k, v] of Object.entries(val)) {
      if (UNSAFE_KEYS.has(k) || SECRET_KEY_RE.test(k)) continue;
      out[k] = sanitizeSyncValue(v, depth + 1);
    }
    return Object.assign({}, out);
  }
  return val;
}

function emptyState() {
  const buckets = {};
  for (const b of BUCKETS) buckets[b] = OBJECT_BUCKETS.has(b) ? {} : [];
  return { revision: 0, updatedAt: 0, buckets };
}

function itemTimestamp(item) {
  return Number(item?.deletedAt ?? item?.updatedAt ?? item?.created ?? 0) || 0;
}

function mergeArrayBucket(existing, incoming, now) {
  const map = new Map();
  const tombstoneCutoff = now - TOMBSTONE_GC_MS;
  for (const item of existing) {
    if (!item || typeof item.id !== 'string') continue;
    if (item.deletedAt && Number(item.deletedAt) < tombstoneCutoff) continue;
    map.set(item.id, item);
  }
  for (const item of incoming) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue;
    const cleanItem = sanitizeSyncValue(item);
    const prev = map.get(cleanItem.id);
    const prevTs = itemTimestamp(prev);
    const nextTs = itemTimestamp(cleanItem);
    if (!prev || nextTs >= prevTs) {
      map.set(cleanItem.id, cleanItem);
    }
  }
  const merged = [...map.values()];
  if (merged.length <= MAX_ITEMS_PER_BUCKET) return merged;
  // Keep newest items (by timestamp) rather than arbitrary insertion order.
  return merged.sort((a, b) => itemTimestamp(a) - itemTimestamp(b)).slice(-MAX_ITEMS_PER_BUCKET);
}

export function createSyncStore(file = '', nowFn = () => Date.now()) {
  const useSqlite = !!file && /\.(db|sqlite|sqlite3)$/i.test(file);
  let db = null;
  const installs = new Map();
  let loaded = false;

  function load() {
    if (loaded || !file) { loaded = true; return; }
    loaded = true;
    if (useSqlite) {
      try {
        db = openSqlite(file);
        for (const [id, st] of db?.all('sync') ?? []) {
          if (typeof id === 'string' && st && typeof st === 'object') installs.set(id, st);
        }
      } catch { /* fallback */ }
      return;
    }
    if (!existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object' && Array.isArray(raw.installs)) {
        for (const [id, st] of raw.installs) {
          if (typeof id === 'string' && st && typeof st === 'object') installs.set(id, st);
        }
      }
    } catch {
      try { renameSync(file, `${file}.corrupt.${Date.now()}`); } catch { /* ignore */ }
    }
  }

  function save(installId) {
    if (!file) return;
    if (useSqlite) {
      try {
        db ??= openSqlite(file);
        if (installId && installs.has(installId)) db.set('sync', installId, installs.get(installId));
      } catch { /* ignore */ }
      return;
    }
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    const fd = openSync(tmp, 'w', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ version: 1, installs: [...installs] }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  }

  function get(installId) {
    load();
    let st = installs.get(installId);
    if (!st) { st = emptyState(); installs.set(installId, st); }
    for (const b of BUCKETS) {
      if (!(b in st.buckets)) st.buckets[b] = OBJECT_BUCKETS.has(b) ? {} : [];
    }
    return st;
  }

  function pull(installId, sinceRevision = 0, bucketFilter = null) {
    const st = get(installId);
    if (sinceRevision && sinceRevision >= st.revision) {
      return { revision: st.revision, updatedAt: st.updatedAt, unchanged: true };
    }
    if (Array.isArray(bucketFilter) && bucketFilter.length) {
      const selected = {};
      for (const b of bucketFilter) if (BUCKETS.includes(b)) selected[b] = st.buckets[b];
      return { revision: st.revision, updatedAt: st.updatedAt, unchanged: false, buckets: selected };
    }
    return { revision: st.revision, updatedAt: st.updatedAt, unchanged: false, buckets: st.buckets };
  }

  function push(installId, payload = {}, device = 'unknown') {
    const st = get(installId);
    const ts = nowFn();
    if (Number.isSafeInteger(payload.expectedRevision) && payload.expectedRevision !== st.revision) {
      return { conflict: true, revision: st.revision, updatedAt: st.updatedAt, buckets: st.buckets };
    }
    let changed = false;
    for (const bucket of BUCKETS) {
      if (!(bucket in payload)) continue;
      const val = payload[bucket];
      if (OBJECT_BUCKETS.has(bucket)) {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          st.buckets[bucket] = { ...st.buckets[bucket], ...sanitizeSyncValue(val), _lastDevice: String(device).slice(0, 40), _updatedAt: ts };
          changed = true;
        }
      } else if (Array.isArray(val)) {
        st.buckets[bucket] = mergeArrayBucket(st.buckets[bucket] || [], val.slice(0, MAX_ITEMS_PER_BUCKET), ts);
        changed = true;
      }
    }
    if (changed) {
      st.revision += 1;
      st.updatedAt = ts;
      save(installId);
    }
    return { revision: st.revision, updatedAt: st.updatedAt, buckets: st.buckets };
  }

  return { pull, push };
}
