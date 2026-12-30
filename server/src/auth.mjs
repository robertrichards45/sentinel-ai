import { createHmac, timingSafeEqual, randomBytes, randomUUID } from 'node:crypto';
import { config } from './config.mjs';
import { dailyStore } from './usageStore.mjs';
import { openSqlite } from './db.mjs';

// Install tokens (single-dot format, backwards-compatible with existing mobile clients):
//   v2 (current): "<installId>.<16-char-nonce><43-char-hmac>" (59 base64url chars after '.') — non-deterministic
//   v1 (legacy):  "<installId>.<43-char-hmac>"                (43 base64url chars after '.') — existing paired devices only
const signV1 = (id) => createHmac('sha256', config.secret).update('alice-install:' + id).digest('base64url');
const signV2 = (id, nonce) => createHmac('sha256', config.secret).update('alice-install-v2:' + id + ':' + nonce).digest('base64url');

const registered = new Map(); // installId -> { nonce: string | null, at: number }
let db = null;
let loadedRegistry = false;

function ensureRegistry() {
  if (loadedRegistry) return;
  loadedRegistry = true;
  if (!config.dbFile) return;
  try {
    db = openSqlite(config.dbFile);
    for (const [id, rec] of db?.all('installs') ?? []) {
      if (typeof id === 'string' && rec && typeof rec === 'object') registered.set(id, rec);
    }
  } catch { /* fallback to in-memory registry */ }
}

function saveInstall(id, rec) {
  registered.set(id, rec);
  if (db) { try { db.set('installs', id, rec, rec.at); } catch { /* ignore */ } }
}

/**
 * Public registration endpoint helper.
 * Rejects unauthenticated attempts to claim an already-registered installId (prevents account takeover)
 * and issues non-deterministic v2 tokens with a 96-bit random nonce.
 */
export function registerInstall(requestedId, existingAuthHeader = '') {
  ensureRegistry();
  const validRequested = typeof requestedId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(requestedId) ? requestedId : null;
  if (validRequested && registered.has(validRequested)) {
    const authed = verifyToken(existingAuthHeader);
    if (authed !== validRequested) return { ok: false, status: 409, error: 'Installation ID is already registered.' };
  }
  const id = validRequested ?? randomUUID().replace(/-/g, '');
  const nonce = randomBytes(12).toString('base64url'); // 16 base64url chars
  saveInstall(id, { nonce, at: Date.now() });
  return { ok: true, installId: id, token: `${id}.${nonce}${signV2(id, nonce)}` };
}

/** Internal / test helper: issues a valid token for a new or specified installId. */
export function issueToken(installId) {
  ensureRegistry();
  const id = /^[A-Za-z0-9_-]{8,64}$/.test(installId ?? '') ? installId : randomUUID().replace(/-/g, '');
  const nonce = randomBytes(12).toString('base64url');
  saveInstall(id, { nonce, at: Date.now() });
  return { installId: id, token: `${id}.${nonce}${signV2(id, nonce)}` };
}

export function verifyToken(header) {
  if (!config.secret || typeof header !== 'string' || header.length > 256) return null;
  ensureRegistry();
  const t = header.replace(/^Bearer\s+/i, '');
  const dot = t.lastIndexOf('.');
  if (dot < 8) return null;
  const id = t.slice(0, dot), rest = t.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;

  // v2 token: 16-char nonce + 43-char HMAC = 59 base64url chars
  if (rest.length === 59 && /^[A-Za-z0-9_-]{59}$/.test(rest)) {
    const nonce = rest.slice(0, 16), macText = rest.slice(16);
    const mac = Buffer.from(macText);
    const want = Buffer.from(signV2(id, nonce));
    if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null;
    const rec = registered.get(id);
    if (rec && rec.nonce && rec.nonce !== nonce) return null;
    if (!rec) saveInstall(id, { nonce, at: Date.now() });
    return id;
  }

  // Legacy v1 token: 43-char HMAC (still valid for pre-upgrade phones unless superseded by v2)
  if (rest.length === 43 && /^[A-Za-z0-9_-]{43}$/.test(rest)) {
    const rec = registered.get(id);
    if (rec && rec.nonce) return null;
    const mac = Buffer.from(rest);
    const want = Buffer.from(signV1(id));
    if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null;
    if (!rec) saveInstall(id, { nonce: null, at: Date.now() });
    return id;
  }

  return null;
}

const store = dailyStore(config.usageFile || config.dbFile);
export function take(bucket, limit) { return takeTogether([[bucket, limit]]); }
export function takeTogether(buckets) {
  if (buckets.some(([key, limit]) => typeof key !== 'string' || key.length > 256 || !Number.isSafeInteger(limit) || limit < 1)) return false;
  return store.update((counts) => {
    for (const [key, limit] of buckets) {
      const n = (counts.get(key) ?? 0) + 1;
      if (n > limit) return false;
      counts.set(key, n);
    }
    return true;
  });
}
export function usageSnapshot() { const { day, counts } = store.snapshot(); return { day, global: counts.get('global') ?? 0, installs: [...counts.keys()].filter((k) => k.startsWith('i:')).length }; }
export function recordAnswerUsage(installId, tier, estimate) {
  store.update((counts) => {
    const inc = (key, n = 1) => { const k = 'usage:' + installId + ':' + key; counts.set(k, (counts.get(k) ?? 0) + n); };
    inc('answers'); inc(tier === 'research' ? 'research' : 'fast');
    if (typeof estimate === 'number' && Number.isFinite(estimate) && estimate >= 0 && Number.isSafeInteger(Math.round(estimate * 1e6))) { inc('estimated'); inc('microUsd', Math.round(estimate * 1e6)); } else inc('unknown');
    return true;
  });
}
export function installUsage(installId) {
  const { day, counts } = store.snapshot(); const val = (k) => counts.get('usage:' + installId + ':' + k) ?? 0;
  return { day, scope: store.durable ? 'this-install-durable-single-server' : 'this-install-this-process', aiRequests: counts.get('i:' + installId) ?? 0, aiLimit: config.limits.perInstallPerDay, voiceRequests: counts.get('s:' + installId) ?? 0, voiceLimit: config.limits.speechPerInstallPerDay, liveTokens: counts.get('l:' + installId) ?? 0, liveLimit: config.live.perInstallPerDay, pageReads: counts.get('r:' + installId) ?? 0, answers: val('answers'), fastAnswers: val('fast'), researchAnswers: val('research'), estimatedAnswers: val('estimated'), unknownAnswers: val('unknown'), estimatedResponseUsd: val('microUsd') / 1e6 };
}
