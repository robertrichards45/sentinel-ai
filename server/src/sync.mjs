// Cross-device encrypted-ready authenticated sync store per installId.
// Keeps phone, Windows desktop, and web clients synchronized on memory, knowledge graph,
// assignments, preferences, projects, and audit history.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

const BUCKETS = ['memory', 'knowledgeGraph', 'assignments', 'preferences', 'projects', 'audit', 'notes', 'workspaces', 'personnel', 'pronunciations', 'forms', 'commsDirectory'];
const MAX_ITEMS_PER_BUCKET = 2000;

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
    const prev = map.get(item.id);
    const prevTs = Number(prev?.updatedAt ?? prev?.created ?? 0);
    const nextTs = Number(item.updatedAt ?? item.created ?? 0);
    if (!prev || nextTs >= prevTs) {
      map.set(item.id, item);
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
      if (bucket === 'preferences' || bucket === 'commsDirectory') {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          st.buckets[bucket] = { ...st.buckets[bucket], ...val, _lastDevice: String(device).slice(0, 40), _updatedAt: ts };
          changed = true;
        }
      } else if (Array.isArray(val)) {
        st.buckets[bucket] = mergeArrayBucket(st.buckets[bucket], val.slice(0, MAX_ITEMS_PER_BUCKET));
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
