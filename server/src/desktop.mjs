// Desktop Alice: "throw" Alice from the iPhone onto a computer screen, run background tasks,
// and coordinate cross-device presence with per-device tokens, durable revocation epochs,
// boot-epoch resync (no post-restart event blackouts), per-kind event queues, and SSE push.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { config } from './config.mjs';
import { openSqlite } from './db.mjs';

const PAIR_TTL_MS = 10 * 60 * 1000;
const EVENT_TTL_MS = 2 * 60 * 1000;
const CMD_RESULT_TTL_MS = 5 * 60 * 1000;
const POLL_MS = 5 * 1000;
const ONLINE_MS = 60 * 1000;
const MAX_HISTORY = 24;
const TOKEN_TTL_DAYS = Number(process.env.DESKTOP_TOKEN_TTL_DAYS ?? 90);
const TOKEN_TTL_MS = TOKEN_TTL_DAYS > 0 ? TOKEN_TTL_DAYS * 86_400_000 : 0;

// Unique per server boot so open desktop clients detect redeploys and resync their cursor immediately.
export const SERVER_BOOT_EPOCH = randomBytes(6).toString('hex');

const signV1 = (id) => createHmac('sha256', config.secret).update('alice-desktop:' + id).digest('base64url');
const signV2 = (id, devId, epoch, issuedSec) =>
  createHmac('sha256', config.secret).update(`alice-desktop-v2:${id}:${devId}:${epoch}:${issuedSec}`).digest('base64url');

let db = null;
let loadedDurable = false;
const minValidEpoch = new Map(); // installId -> integer epoch; tokens below this epoch are permanently revoked
const revokedDevices = new Set(); // `${installId}:${deviceId}`

function ensureDurable() {
  if (loadedDurable) return;
  loadedDurable = true;
  if (!config.dbFile) return;
  try {
    db = openSqlite(config.dbFile);
    for (const [installId, rec] of db?.all('desktop_epochs') ?? []) {
      if (typeof installId === 'string' && Number.isSafeInteger(rec?.epoch)) minValidEpoch.set(installId, rec.epoch);
    }
    for (const [key] of db?.all('desktop_revoked_devices') ?? []) {
      if (typeof key === 'string') revokedDevices.add(key);
    }
  } catch { /* fallback to memory */ }
}

function getMinEpoch(installId) {
  ensureDurable();
  return minValidEpoch.get(installId) ?? 0;
}

function bumpMinEpoch(installId, now = Date.now()) {
  ensureDurable();
  const next = (minValidEpoch.get(installId) ?? 0) + 1;
  minValidEpoch.set(installId, next);
  if (db) { try { db.set('desktop_epochs', installId, { epoch: next, at: now }, now); } catch { /* ignore */ } }
  return next;
}

function markDeviceRevoked(installId, deviceId, now = Date.now()) {
  ensureDurable();
  const key = `${installId}:${deviceId}`;
  revokedDevices.add(key);
  if (db) { try { db.set('desktop_revoked_devices', key, { at: now }, now); } catch { /* ignore */ } }
}

export function issueDesktopToken(installId, deviceId = 'pc_' + randomBytes(6).toString('hex'), now = Date.now()) {
  const epoch = getMinEpoch(installId);
  const issuedSec = Math.floor(now / 1000);
  const mac = signV2(installId, deviceId, epoch, issuedSec);
  return `dsk.${installId}.${deviceId}.${epoch}.${issuedSec}.${mac}`;
}

export function verifyDesktopTokenInfo(header, now = Date.now()) {
  if (!config.secret || typeof header !== 'string' || header.length > 320) return null;
  ensureDurable();
  const t = header.replace(/^Bearer\s+/i, '');

  // v2 per-device token: dsk.<installId>.<deviceId>.<epoch>.<issuedSec>.<hmac>
  const m2 = /^dsk\.([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{4,40})\.(\d{1,9})\.(\d{9,12})\.([A-Za-z0-9_-]{43})$/.exec(t);
  if (m2) {
    const [, installId, deviceId, epochStr, issuedStr, macText] = m2;
    const epoch = Number(epochStr);
    const issuedSec = Number(issuedStr);
    if (epoch < getMinEpoch(installId)) return null;
    if (revokedDevices.has(`${installId}:${deviceId}`)) return null;
    if (TOKEN_TTL_MS > 0 && now - issuedSec * 1000 > TOKEN_TTL_MS) return null;
    const mac = Buffer.from(macText);
    const want = Buffer.from(signV2(installId, deviceId, epoch, issuedSec));
    if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null;
    return { installId, deviceId, epoch };
  }

  // Legacy v1 token: dsk.<installId>.<hmac> (automatically invalidated once install is ever revoked)
  const m1 = /^dsk\.([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{43})$/.exec(t);
  if (!m1) return null;
  const [, installId, macText] = m1;
  if (getMinEpoch(installId) > 0) return null;
  const mac = Buffer.from(macText), want = Buffer.from(signV1(installId));
  return mac.length === want.length && timingSafeEqual(mac, want) ? { installId, deviceId: 'desktop-primary', epoch: 0 } : null;
}

export function verifyDesktopToken(header, now = Date.now()) {
  return verifyDesktopTokenInfo(header, now)?.installId ?? null;
}

const pairs = new Map();             // pairId -> {code, expiresAt, token?}
const desktopTaskLists = new Map();  // installId -> {tasks, at}
const devicesByInstall = new Map();  // installId -> Map<deviceId, meta>
const remoteCmdResults = new Map();  // installId -> Map<cmdId, {at, ok, text, imageBase64?}>
const contexts = new Map();          // installId -> {text, at}
const CONTEXT_TTL_MS = 12 * 60 * 60 * 1000;
const setups = new Map();            // setup code -> {installId, expiresAt, claimed}
const SETUP_TTL_MS = 60 * 60 * 1000;
const SETUP_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const codes = new Map();             // code -> pairId
// Per-install event queues separated by kind so high-frequency throws/active events never drop file_ops or commands.
const boxes = new Map();             // installId -> { queues: Record<string, Array>, waiters: Set, sse: Set, lastSeen, nextId }
const where = new Map();             // installId -> {device: 'phone'|'desktop', at}
const phoneBoxes = new Map();        // installId -> {events, nextId, lastAt}

export const aliceIsOn = (installId) => where.get(installId)?.device ?? 'phone';
function setWhere(installId, device, now = Date.now()) { where.set(installId, { device, at: now }); }

const QUEUE_CAPS = { handoff: 8, task: 12, file_op: 16, command: 16, other: 12 };
function bucketFor(kind) {
  if (kind === 'throw' || kind === 'active') return 'handoff';
  if (kind === 'task') return 'task';
  if (kind === 'file_op') return 'file_op';
  if (kind === 'command') return 'command';
  return 'other';
}

function allBoxEvents(b) {
  const out = [];
  for (const list of Object.values(b.queues)) out.push(...list);
  return out.sort((a, c) => a.id - c.id);
}

function pushBoxEvent(b, event) {
  const bucket = bucketFor(event.kind);
  const list = b.queues[bucket] ?? (b.queues[bucket] = []);
  list.push(event);
  const cap = QUEUE_CAPS[bucket] ?? 12;
  if (list.length > cap) list.splice(0, list.length - cap);
}

function sweep(now = Date.now()) {
  for (const [id, p] of pairs) if (p.expiresAt < now) { pairs.delete(id); codes.delete(p.code); }
  for (const [c, s] of setups) if (s.expiresAt < now) setups.delete(c);
  for (const [id, c] of contexts) if (c.at + CONTEXT_TTL_MS < now) contexts.delete(id);
  for (const [id, c] of desktopTaskLists) if (c.at + CONTEXT_TTL_MS < now) desktopTaskLists.delete(id);
  for (const box of boxes.values()) {
    for (const [k, list] of Object.entries(box.queues)) {
      box.queues[k] = list.filter((e) => e.at + EVENT_TTL_MS > now);
    }
  }
  for (const [installId, map] of remoteCmdResults) {
    for (const [cmdId, rec] of map) if (now - rec.at > CMD_RESULT_TTL_MS) map.delete(cmdId);
    if (!map.size) remoteCmdResults.delete(installId);
  }
  for (const [installId, pb] of phoneBoxes) {
    pb.events = pb.events.filter((e) => e.at + EVENT_TTL_MS > now);
    if (!pb.events.length && now - (pb.lastAt || 0) > CONTEXT_TTL_MS) phoneBoxes.delete(installId);
  }
  for (const [installId, devs] of devicesByInstall) {
    for (const [devId, meta] of devs) {
      if (now - (meta.lastHeartbeatAt || 0) > 7 * 86_400_000) devs.delete(devId);
    }
    if (!devs.size) devicesByInstall.delete(installId);
  }
}

export function startPairing(now = Date.now()) {
  sweep(now);
  if (pairs.size > 5000) return null;
  let code;
  do code = String(randomInt(0, 1_000_000)).padStart(6, '0'); while (codes.has(code));
  const pairId = randomBytes(18).toString('base64url');
  pairs.set(pairId, { code, expiresAt: now + PAIR_TTL_MS });
  codes.set(code, pairId);
  return { pairId, code, expiresAt: now + PAIR_TTL_MS };
}

// ---------- two-click setup: phone link -> download -> the installed app pairs itself ----------
export const validSetupCode = (c) => typeof c === 'string' && /^[A-HJ-NP-Z2-9]{8}$/.test(c) && [...c].every((ch) => SETUP_CHARS.includes(ch));
export function startSetup(installId, now = Date.now()) {
  sweep(now);
  if (setups.size > 5000) return null;
  for (const [c, s] of setups) if (s.installId === installId) setups.delete(c);
  let code;
  do code = Array.from({ length: 8 }, () => SETUP_CHARS[randomInt(0, SETUP_CHARS.length)]).join(''); while (setups.has(code));
  setups.set(code, { installId, expiresAt: now + SETUP_TTL_MS, claimed: false });
  return { code, path: '/pc/' + code, expiresAt: now + SETUP_TTL_MS };
}
export function setupLive(code, now = Date.now()) { sweep(now); const s = validSetupCode(code) ? setups.get(code) : undefined; return !!s && !s.claimed; }

/** Single use: issues a new per-device token at the current epoch without un-revoking older tokens. */
export function claimSetup(code, now = Date.now()) {
  sweep(now);
  const s = validSetupCode(code) ? setups.get(code) : undefined;
  if (!s || s.claimed) return null;
  s.claimed = true;
  setWhere(s.installId, 'desktop', now);
  return issueDesktopToken(s.installId, undefined, now);
}

export function pairingResult(pairId) {
  sweep();
  const p = typeof pairId === 'string' ? pairs.get(pairId) : undefined;
  if (!p) return { status: 'expired' };
  if (!p.token) return { status: 'waiting' };
  pairs.delete(pairId); codes.delete(p.code);
  return { status: 'paired', token: p.token };
}

export function claimPairing(code, installId, now = Date.now()) {
  sweep(now);
  const c = typeof code === 'string' ? code.replace(/\D/g, '') : '';
  const pairId = codes.get(c);
  const p = pairId ? pairs.get(pairId) : undefined;
  if (!p || p.token) return false;
  // Never un-revoke old tokens: issue a brand-new per-device token at the current minValidEpoch.
  p.token = issueDesktopToken(installId, undefined, now);
  return true;
}

const box = (installId) => {
  let b = boxes.get(installId);
  if (!b) { b = { queues: {}, waiters: new Set(), sse: new Set(), lastSeen: 0, nextId: 1 }; boxes.set(installId, b); }
  return b;
};

export function setPhoneContext(installId, text, now = Date.now()) {
  sweep(now);
  if (!boxes.has(installId)) return false;
  const t = cleanText(text, 8000).trim();
  if (!t) { contexts.delete(installId); return true; }
  contexts.set(installId, { text: t, at: now });
  return true;
}
export function phoneContext(installId, now = Date.now()) { sweep(now); return contexts.get(installId) ?? null; }

export const desktopStatus = (installId, now = Date.now()) => {
  const b = boxes.get(installId);
  const lastSeen = b?.lastSeen ?? 0;
  return { online: !!b && (b.waiters.size > 0 || b.sse.size > 0 || now - lastSeen < ONLINE_MS), lastSeen: lastSeen || null, active: aliceIsOn(installId) };
};

const cleanText = (s, max) => (typeof s === 'string' ? s.slice(0, max) : '');

function notifyWaiters(b, event) {
  for (const w of [...b.waiters]) finish(b, w);
  if (event && b.sse.size) {
    const line = `id: ${event.id}\nevent: alice\ndata: ${JSON.stringify({ events: [event], cursor: b.nextId - 1, epoch: SERVER_BOOT_EPOCH })}\n\n`;
    for (const s of [...b.sse]) {
      if (s.res.writableEnded) { b.sse.delete(s); continue; }
      try { s.res.write(line); } catch { b.sse.delete(s); }
    }
  }
}

export function throwToDesktop(installId, body, now = Date.now()) {
  sweep(now);
  const b = box(installId);
  const history = Array.isArray(body?.history) ? body.history.slice(-MAX_HISTORY).map((h) => ({
    role: h?.role === 'assistant' ? 'assistant' : 'user', text: cleanText(h?.text, 4000),
  })).filter((h) => h.text) : [];
  const targetDeviceId = cleanText(body?.targetDeviceId, 40) || undefined;
  const event = {
    id: b.nextId++, kind: 'throw', at: now,
    system: cleanText(body?.system, 20000), history,
    voice: config.voices.includes(body?.voice) ? body.voice : config.defaultVoice,
    mode: cleanText(body?.mode, 32) || 'general',
    ...(targetDeviceId ? { targetDeviceId } : {}),
  };
  pushBoxEvent(b, event);
  const delivered = b.waiters.size + b.sse.size;
  if (delivered) setWhere(installId, 'desktop', now);
  notifyWaiters(b, event);
  return { delivered: delivered > 0, online: desktopStatus(installId, now).online };
}

function finish(b, w, resync = false) {
  b.waiters.delete(w);
  clearTimeout(w.timer);
  b.lastSeen = Date.now();
  if (w.res.writableEnded) return;
  const events = resync ? allBoxEvents(b) : allBoxEvents(b).filter((e) => e.id > w.after);
  w.res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  w.res.end(JSON.stringify({ events, cursor: b.nextId - 1, epoch: SERVER_BOOT_EPOCH, ...(resync ? { resync: true } : {}) }));
}

export function waitForEvents(installId, after, res, clientEpoch = '') {
  sweep();
  const now = Date.now();
  const b = box(installId);
  b.lastSeen = now;
  const devs = devicesByInstall.get(installId);
  if (devs) for (const meta of devs.values()) meta.lastHeartbeatAt = now;

  const since = Number.isSafeInteger(after) && after >= 0 ? after : null;
  if (since === null) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ events: [], cursor: b.nextId - 1, epoch: SERVER_BOOT_EPOCH, active: aliceIsOn(installId), known: where.has(installId) }));
    return;
  }

  // Detect post-restart cursor mismatch (either explicit boot epoch mismatch or client cursor ahead of server nextId).
  const epochChanged = !!(clientEpoch && clientEpoch !== SERVER_BOOT_EPOCH);
  const cursorAhead = since > b.nextId - 1;
  if (epochChanged || cursorAhead) {
    return finish(b, { res, after: 0, timer: null }, true);
  }

  if (allBoxEvents(b).some((e) => e.id > since)) return finish(b, { res, after: since, timer: null });
  if (b.waiters.size >= 4) { const oldest = b.waiters.values().next().value; finish(b, oldest); }
  const w = { res, after: since, timer: null };
  w.timer = setTimeout(() => finish(b, w), POLL_MS);
  res.on('close', () => { clearTimeout(w.timer); b.waiters.delete(w); });
  b.waiters.add(w);
}

/** Real-time Server-Sent Events stream for instant low-overhead desktop push (eliminates 5s idle polling). */
export function streamEvents(installId, res, after = null) {
  sweep();
  const now = Date.now();
  const b = box(installId);
  b.lastSeen = now;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const since = Number.isSafeInteger(after) && after >= 0 && after <= b.nextId - 1 ? after : b.nextId - 1;
  const pending = allBoxEvents(b).filter((e) => e.id > since);
  res.write(`event: hello\ndata: ${JSON.stringify({ cursor: b.nextId - 1, epoch: SERVER_BOOT_EPOCH, active: aliceIsOn(installId), events: pending })}\n\n`);
  const entry = { res, ping: null };
  entry.ping = setInterval(() => {
    if (res.writableEnded) { clearInterval(entry.ping); b.sse.delete(entry); return; }
    b.lastSeen = Date.now();
    try { res.write(': ping\n\n'); } catch { clearInterval(entry.ping); b.sse.delete(entry); }
  }, 20_000);
  if (b.sse.size >= 4) {
    const oldest = b.sse.values().next().value;
    clearInterval(oldest.ping);
    b.sse.delete(oldest);
    try { oldest.res.end(); } catch { /* ignore */ }
  }
  res.on('close', () => { clearInterval(entry.ping); b.sse.delete(entry); });
  b.sse.add(entry);
}

export function backToPhone(installId, body, now = Date.now()) {
  let b = phoneBoxes.get(installId);
  if (!b) { b = { events: [], nextId: 1, lastAt: now }; phoneBoxes.set(installId, b); }
  b.lastAt = now;
  const history = Array.isArray(body?.history) ? body.history.slice(-MAX_HISTORY).map((h) => ({
    role: h?.role === 'assistant' ? 'assistant' : 'user', text: cleanText(h?.text, 4000),
  })).filter((h) => h.text) : [];
  b.events = [...b.events.filter((e) => e.at + EVENT_TTL_MS > now), { id: b.nextId++, kind: 'back', at: now, history }].slice(-5);
  setWhere(installId, 'phone', now);
  return { ok: true };
}
export function phoneInbox(installId, after, now = Date.now()) {
  const b = phoneBoxes.get(installId);
  if (!b) return { events: [], cursor: 0 };
  b.events = b.events.filter((e) => e.at + EVENT_TTL_MS > now);
  const since = Number.isSafeInteger(after) && after >= 0 ? after : null;
  if (since === null) return { events: [], cursor: b.nextId - 1 };
  return { events: b.events.filter((e) => e.id > since).map(({ id, kind, history }) => ({ id, kind, history })), cursor: b.nextId - 1 };
}

export function sendTaskToDesktop(installId, goal, now = Date.now(), targetDeviceId = '') {
  sweep(now);
  const g = cleanText(goal, 500).trim();
  if (!g) return { ok: false, error: 'Which job?' };
  if (!boxes.has(installId)) return { ok: false, error: 'No computer is paired yet.' };
  const b = box(installId);
  const target = cleanText(targetDeviceId, 40) || undefined;
  const event = { id: b.nextId++, kind: 'task', goal: g, at: now, ...(target ? { targetDeviceId: target } : {}) };
  pushBoxEvent(b, event);
  const delivered = b.waiters.size + b.sse.size;
  notifyWaiters(b, event);
  return { ok: true, delivered: delivered > 0, online: desktopStatus(installId, now).online };
}
const STATUSES = new Set(['queued', 'running', 'paused', 'waiting', 'interrupted', 'done', 'failed', 'stopped']);
export function setDesktopTasks(installId, list, now = Date.now()) {
  const tasks = (Array.isArray(list) ? list : []).slice(-15).map((t) => ({
    id: Number.isSafeInteger(t?.id) ? t.id : 0, goal: cleanText(t?.goal, 200), status: STATUSES.has(t?.status) ? t.status : 'queued',
    summary: cleanText(t?.summary, 600), kind: t?.kind === 'screen' ? 'screen' : 'background', ended: Number.isSafeInteger(t?.ended) ? t.ended : null, fromPhone: !!t?.fromPhone,
  })).filter((t) => t.goal);
  desktopTaskLists.set(installId, { tasks, at: now });
  return { ok: true };
}
export function desktopTasks(installId, now = Date.now()) { sweep(now); return desktopTaskLists.get(installId) ?? { tasks: [], at: null }; }

export function claimAlice(installId, device, now = Date.now()) {
  if (device !== 'phone' && device !== 'desktop') return { ok: false };
  setWhere(installId, device, now);
  if (device === 'phone') {
    const b = box(installId);
    const event = { id: b.nextId++, kind: 'active', device: 'phone', at: now };
    pushBoxEvent(b, event);
    notifyWaiters(b, event);
  }
  return { ok: true, active: device };
}

let page = null;
let pageVersion = null;
let appJs = null;
let appCss = null;
let formFillJs = null;
let audioWorkletJs = null;

function computeDesktopAssets() {
  if (page && pageVersion) return;
  const rawHtml = readFileSync(new URL('./desktop/page.html', import.meta.url), 'utf8');
  let rawJs = '';
  let rawCss = '';
  try { rawJs = readFileSync(new URL('./desktop/app.js', import.meta.url), 'utf8'); } catch { /* legacy single-file fallback */ }
  try { rawCss = readFileSync(new URL('./desktop/app.css', import.meta.url), 'utf8'); } catch { /* optional */ }
  pageVersion = createHash('sha256').update(rawHtml).update('\0').update(rawJs).update('\0').update(rawCss).digest('hex').slice(0, 12);
  page = rawHtml.replaceAll('__PAGE_VERSION__', pageVersion);
  appJs = rawJs ? rawJs.replaceAll('__PAGE_VERSION__', pageVersion) : null;
  appCss = rawCss || null;
}

export function desktopPage() { computeDesktopAssets(); return page; }
export function desktopPageVersion() { computeDesktopAssets(); return pageVersion; }
export function desktopAppJs() { computeDesktopAssets(); return appJs; }
export function desktopAppCss() { computeDesktopAssets(); return appCss; }
export function desktopFormFill() { return (formFillJs ??= readFileSync(new URL('./desktop/formfill.js', import.meta.url), 'utf8')); }
export function desktopAudioInputWorklet() { return (audioWorkletJs ??= readFileSync(new URL('./desktop/audio-input-worklet.js', import.meta.url), 'utf8')); }

export function recordDesktopHeartbeat(installId, body = {}, now = Date.now(), deviceId = 'desktop-primary') {
  let devs = devicesByInstall.get(installId);
  if (!devs) { devs = new Map(); devicesByInstall.set(installId, devs); }
  const id = cleanText(deviceId, 40) || 'desktop-primary';
  const prev = devs.get(id) || {};
  devs.set(id, {
    id,
    name: cleanText(body.name, 60) || prev.name || 'Windows Desktop',
    platform: cleanText(body.platform, 20) || prev.platform || 'windows',
    version: cleanText(body.version, 24) || prev.version || '1.18.0',
    locked: !!body.locked,
    sleeping: !!body.sleeping,
    lastHeartbeatAt: now,
    lastOpAt: body.opAt ? Number(body.opAt) : (prev.lastOpAt || null),
  });
  const b = box(installId);
  b.lastSeen = now;
  return { ok: true, at: now };
}

export function listDesktopDevices(installId, now = Date.now()) {
  const b = boxes.get(installId);
  if (!b) return [];
  const devs = devicesByInstall.get(installId);
  const entries = devs && devs.size ? [...devs.values()] : [{ id: 'desktop-primary', name: 'Windows Desktop', platform: 'windows', version: '1.18.0', locked: false, sleeping: false, lastHeartbeatAt: b.lastSeen || null, lastOpAt: null }];
  return entries.filter((m) => !revokedDevices.has(`${installId}:${m.id}`)).map((meta) => {
    const lastHb = meta.lastHeartbeatAt || b.lastSeen || null;
    const online = b.waiters.size > 0 || b.sse.size > 0 || (lastHb ? now - lastHb < ONLINE_MS : false);
    const locked = !!meta.locked;
    return {
      id: meta.id,
      name: meta.name || 'Windows Desktop',
      platform: meta.platform || 'windows',
      version: meta.version || '1.18.0',
      online,
      locked,
      sleeping: !!meta.sleeping,
      lastSeen: b.lastSeen || null,
      lastHeartbeatAt: lastHb,
      heartbeatAgeMs: lastHb ? Math.max(0, now - lastHb) : null,
      lastOpAt: meta.lastOpAt || null,
      active: aliceIsOn(installId) === 'desktop',
      capabilities: { files: online, backgroundTasks: online, interactiveControl: online && !locked },
    };
  });
}

export function desktopSecurityState(installId, now = Date.now()) {
  const prefix = `${installId}:`;
  let revokedCount = 0;
  for (const k of revokedDevices.keys()) if (k.startsWith(prefix)) revokedCount++;
  return {
    minEpoch: getMinEpoch(installId),
    revokedCount,
    bootEpoch: SERVER_BOOT_EPOCH,
    devices: listDesktopDevices(installId, now),
  };
}

export function queueDesktopEvent(installId, event, now = Date.now()) {
  sweep(now);
  if (!boxes.has(installId)) return { ok: false, error: 'Your computer companion is not currently connected. It reconnects automatically when powered on and online.' };
  const b = box(installId);
  const full = { ...event, id: b.nextId++, at: now };
  pushBoxEvent(b, full);
  const delivered = b.waiters.size + b.sse.size;
  notifyWaiters(b, full);
  return { ok: true, delivered: delivered > 0, online: desktopStatus(installId, now).online };
}

export function revokeDesktopDevice(installId, now = Date.now(), deviceId = '') {
  if (deviceId) {
    markDeviceRevoked(installId, deviceId, now);
    devicesByInstall.get(installId)?.delete(deviceId);
  } else {
    bumpMinEpoch(installId, now);
    devicesByInstall.delete(installId);
  }
  setWhere(installId, 'phone', now);
  const b = boxes.get(installId);
  if (b && !deviceId) {
    for (const w of [...b.waiters]) finish(b, w);
    for (const s of [...b.sse]) { clearInterval(s.ping); try { s.res.end(); } catch {} }
    b.sse.clear();
    boxes.delete(installId);
  }
  return { ok: true, revokedAt: now, minEpoch: getMinEpoch(installId) };
}

const ALLOWED_REMOTE_CMDS = new Set(['screenshot', 'emergency_stop', 'status', 'open_file']);
export function sendRemoteCommand(installId, command, now = Date.now(), path = '', targetDeviceId = '') {
  sweep(now);
  const cmd = cleanText(command, 40).trim();
  if (!ALLOWED_REMOTE_CMDS.has(cmd)) return { ok: false, error: 'Unsupported remote command.' };
  if (!boxes.has(installId)) return { ok: false, error: 'Your computer companion is not currently connected. It reconnects automatically when powered on and online.' };
  const b = box(installId);
  const cmdId = randomBytes(8).toString('hex');
  if (cmd === 'open_file' && !cleanText(path, 500).trim()) return { ok: false, error: 'Open which file?' };
  const target = cleanText(targetDeviceId, 40) || undefined;
  const event = {
    id: b.nextId++, kind: 'command', cmdId, command: cmd, at: now,
    ...(cmd === 'open_file' ? { path: cleanText(path, 500) } : {}),
    ...(target ? { targetDeviceId: target } : {}),
  };
  pushBoxEvent(b, event);
  const delivered = b.waiters.size + b.sse.size;
  notifyWaiters(b, event);
  return { ok: true, cmdId, delivered: delivered > 0, online: desktopStatus(installId, now).online };
}

export function postRemoteCommandResult(installId, body, now = Date.now()) {
  const cmdId = cleanText(body?.cmdId, 40).trim();
  if (!cmdId) return { ok: false };
  let map = remoteCmdResults.get(installId);
  if (!map) { map = new Map(); remoteCmdResults.set(installId, map); }
  map.set(cmdId, {
    cmdId,
    at: now,
    ok: !!body?.ok,
    text: cleanText(body?.text, 2000),
    imageBase64: typeof body?.imageBase64 === 'string' && body.imageBase64.length <= 2_000_000 ? body.imageBase64 : undefined,
  });
  if (map.size > 20) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
  return { ok: true };
}

export function getRemoteCommandResult(installId, cmdId) {
  const map = remoteCmdResults.get(installId);
  return map?.get(String(cmdId || '')) ?? null;
}

/** Graceful drain on server shutdown. */
export function closeDesktopConnections() {
  for (const b of boxes.values()) {
    for (const w of [...b.waiters]) finish(b, w);
    for (const s of [...b.sse]) { clearInterval(s.ping); try { s.res.end(); } catch {} }
    b.sse.clear();
  }
}

/** Test hook. */
export function resetDesktop() {
  desktopTaskLists.clear();
  minValidEpoch.clear();
  revokedDevices.clear();
  devicesByInstall.clear();
  remoteCmdResults.clear();
  contexts.clear();
  setups.clear();
  where.clear();
  phoneBoxes.clear();
  pairs.clear();
  codes.clear();
  closeDesktopConnections();
  boxes.clear();
  if (db) {
    try { db.clearNamespace('desktop_epochs'); db.clearNamespace('desktop_revoked_devices'); } catch { /* ignore */ }
  }
}
