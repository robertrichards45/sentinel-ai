// Cross-device encrypted-ready authenticated sync store per installId.
// Keeps phone, Windows desktop, and web clients synchronized on memory, knowledge graph,
// assignments, preferences, projects, and audit history.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

const BUCKETS = [
  'memory', 'knowledgeGraph', 'assignments', 'preferences', 'projects', 'audit',
  'notes', 'workspaces', 'personnel', 'pronunciations', 'forms', 'commsDirectory',
  'conversations', 'reminders', 'tasks', 'filesMeta', 'proactiveHistory', 'calendarDefaults', 'recallContacts',
  'phoneInbox', // reminders, notes and events that Alice on the PC hands to the phone
];
const MAX_ITEMS_PER_BUCKET = 2000;
const SECRET_KEY_RE = /^(password|passwd|secret|token|apiKey|privateKey|credential|auth)$/i;
const SECRET_VAL_RE = /\b(Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|dsk\.[A-Za-z0-9._-]{16,}|ghp_[A-Za-z0-9]{20,})\b/gi;

function sanitizeSyncValue(val) {
  if (typeof val === 'string') return val.replace(SECRET_VAL_RE, '[REDACTED]');
  if (Array.isArray(val)) return val.map(sanitizeSyncValue);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = sanitizeSyncValue(v);
    }
    return out;
  }
  return val;
}

function emptyState() {
  return {
    revision: 0,
    updatedAt: 0,
    buckets: {
      memory: [],
      knowledgeGraph: [],
      assignments: [],
      preferences: {},
      projects: [],
      audit: [],
      notes: [],
      workspaces: [],
      personnel: [],
      pronunciations: [],
      forms: [],
      commsDirectory: {},
      conversations: [],
      reminders: [],
      tasks: [],
      filesMeta: [],
      proactiveHistory: [],
      calendarDefaults: {},
      recallContacts: [],
      phoneInbox: [],
    },
  };
}

function mergeArrayBucket(existing, incoming) {
  const map = new Map();
  for (const item of existing) {
    if (item && typeof item.id === 'string') map.set(item.id, item);
  }
  for (const item of incoming) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue;
    const cleanItem = sanitizeSyncValue(item);
    const prev = map.get(cleanItem.id);
    const prevTs = Number(prev?.deletedAt ?? prev?.updatedAt ?? prev?.created ?? 0);
    const nextTs = Number(cleanItem.deletedAt ?? cleanItem.updatedAt ?? cleanItem.created ?? 0);
    if (!prev || nextTs >= prevTs) {
      map.set(cleanItem.id, cleanItem);
    }
  }
  return [...map.values()].slice(-MAX_ITEMS_PER_BUCKET);
}

export function createSyncStore(file = '', nowFn = () => Date.now()) {
  const installs = new Map();
  let loaded = false;

  function load() {
    if (loaded || !file) { loaded = true; return; }
    loaded = true;
    if (!existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object' && Array.isArray(raw.installs)) {
        for (const [id, st] of raw.installs) {
          if (typeof id === 'string' && st && typeof st === 'object') installs.set(id, st);
        }
      }
    } catch { /* preserve existing file */ }
  }

  function save() {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = file + '.tmp';
    writeFileSync(tmp, JSON.stringify({ version: 1, installs: [...installs] }), { mode: 0o600 });
    renameSync(tmp, file);
  }

  function get(installId) {
    load();
    let st = installs.get(installId);
    if (!st) { st = emptyState(); installs.set(installId, st); }
    return st;
  }

  function pull(installId, sinceRevision = 0) {
    const st = get(installId);
    if (sinceRevision && sinceRevision >= st.revision) {
      return { revision: st.revision, updatedAt: st.updatedAt, unchanged: true };
    }
    return { revision: st.revision, updatedAt: st.updatedAt, unchanged: false, buckets: st.buckets };
  }

  function push(installId, payload = {}, device = 'unknown') {
    const st = get(installId);
    const ts = nowFn();
    let changed = false;
    for (const bucket of BUCKETS) {
      if (!(bucket in payload)) continue;
      const val = payload[bucket];
      if (bucket === 'preferences' || bucket === 'commsDirectory' || bucket === 'calendarDefaults') {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          st.buckets[bucket] = { ...st.buckets[bucket], ...sanitizeSyncValue(val), _lastDevice: String(device).slice(0, 40), _updatedAt: ts };
          changed = true;
        }
      } else if (Array.isArray(val)) {
        st.buckets[bucket] = mergeArrayBucket(st.buckets[bucket] || [], val.slice(0, MAX_ITEMS_PER_BUCKET));
        changed = true;
      }
    }
    if (changed) {
      st.revision += 1;
      st.updatedAt = ts;
      save();
    }
    return { revision: st.revision, updatedAt: st.updatedAt, buckets: st.buckets };
  }

  return { pull, push };
}
