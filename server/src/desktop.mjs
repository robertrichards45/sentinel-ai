// Desktop Alice: "throw" Alice from the iPhone onto a computer screen.
//
//   GET  /desktop                         the desktop page (one self-contained HTML file)
//   POST /desktop/pair                    -> {pairId, code, expiresAt}   the page shows the 6-digit code
//   GET  /desktop/pair/:pairId            -> {token} once the phone has claimed the code, else 202
//   GET  /desktop/events[?after=<id>]     (desktop token) long-poll: -> {events:[{id, kind:'throw', ...}]}
//                                         without after: returns at once with {events:[], cursor} to start from
//   POST /v1/desktop/claim   {code}       (install token) -> {ok:true}
//   POST /v1/desktop/throw   {system, history, voice, mode}   (install token) -> {delivered, online}
//   GET  /v1/desktop/status               (install token) -> {online, lastSeen}
//   POST /desktop/back       {history}    (desktop token) send Alice back to the phone with what was said here
//   POST /v1/desktop/inbox   {after}      (install token) -> {events:[{id, kind:'back', history}], cursor}
//   POST /desktop/active     {device}     (desktop token) "Alice is here now" from the computer (flick up)
//   POST /v1/desktop/task {goal}         (install token) the phone asks the computer to do a job in the background
//   GET  /v1/desktop/tasks                (install token) -> {tasks:[...], at}  what the computer is working on
//   POST /desktop/tasks {tasks}           (desktop token) the computer's task list, for the phone (memory only)
//   POST /v1/desktop/context {text}      (install token) the phone's fresh summary (calendar, who's working) for the PC
//   GET  /desktop/context                 (desktop token) -> {text, at}   memory only, 12 hours, only once a PC has paired
//   POST /v1/desktop/setup                (install token) -> {path:'/pc/<code>', expiresAt}  two-click computer setup
//   GET  /pc/<code>                       the download page the phone's link opens on the computer
//   GET  /pc/<code>/download              the Windows installer, named Alice-Setup-<code>.exe
//   POST /desktop/setup/claim {code}      the newly installed app pairs itself from that name -> {token}
//   POST /v1/desktop/active  {device}     (install token) the phone took Alice back (you talked to her there)
// Which device has Alice decides which one answers "Hey Alice": throw → computer, send back → phone.
//
// Desktop tokens are "dsk.<installId>.<hmac>": unforgeable without the server secret, tied to one install,
// and accepted for that install's AI calls (respond, speak, transcribe), never for pairing or throwing.
// Pairings, waiting pages and thrown conversations live in memory only (one replica); a redeploy just
// means the page reconnects. Nothing thrown is logged or kept longer than two minutes.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { config } from './config.mjs';

const PAIR_TTL_MS = 10 * 60 * 1000;
const EVENT_TTL_MS = 2 * 60 * 1000;
// Keep the long-poll well below common platform/proxy idle limits. The deployed edge was
// observed dropping the 15 s response at its boundary, causing a reconnect loop.
const POLL_MS = 5 * 1000;
const ONLINE_MS = 60 * 1000;
const MAX_HISTORY = 24;

const sign = (id) => createHmac('sha256', config.secret).update('alice-desktop:' + id).digest('base64url');
export const issueDesktopToken = (installId) => `dsk.${installId}.${sign(installId)}`;

export function verifyDesktopToken(header) {
  if (!config.secret || typeof header !== 'string' || header.length > 256) return null;
  const t = header.replace(/^Bearer\s+/i, '');
  const m = /^dsk\.([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{43})$/.exec(t);
  if (!m) return null;
  if (revokedInstalls.has(m[1])) return null;
  const mac = Buffer.from(m[2]), want = Buffer.from(sign(m[1]));
  return mac.length === want.length && timingSafeEqual(mac, want) ? m[1] : null;
}

const pairs = new Map();   // pairId -> {code, expiresAt, token?}
const desktopTaskLists = new Map(); // installId -> {tasks, at}  memory only
const revokedInstalls = new Map(); // installId -> revokedAt (blocks old desktop tokens until re-paired)
const deviceMeta = new Map(); // installId -> { name, platform, version, locked, sleeping, lastHeartbeatAt, lastOpAt }
const remoteCmdResults = new Map(); // installId -> Map<cmdId, {at, ok, text, imageBase64?}>
const contexts = new Map(); // installId -> {text, at}  phone summary for the computer (memory only)
const CONTEXT_TTL_MS = 12 * 60 * 60 * 1000;
const setups = new Map();  // setup code -> {installId, expiresAt, claimed}
const SETUP_TTL_MS = 60 * 60 * 1000;
const SETUP_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const codes = new Map();   // code -> pairId
const boxes = new Map();   // installId -> {events: [], waiters: Set<{res, after, timer}>, lastSeen, nextId}
const where = new Map();   // installId -> {device: 'phone'|'desktop', at}
export const aliceIsOn = (installId) => where.get(installId)?.device ?? 'phone';
function setWhere(installId, device, now = Date.now()) { where.set(installId, { device, at: now }); }

function sweep(now = Date.now()) {
  for (const [id, p] of pairs) if (p.expiresAt < now) { pairs.delete(id); codes.delete(p.code); }
  for (const [c, s] of setups) if (s.expiresAt < now) setups.delete(c);
  for (const [id, c] of contexts) if (c.at + CONTEXT_TTL_MS < now) contexts.delete(id);
  for (const [id, c] of desktopTaskLists) if (c.at + CONTEXT_TTL_MS < now) desktopTaskLists.delete(id);
  for (const box of boxes.values()) box.events = box.events.filter((e) => e.at + EVENT_TTL_MS > now);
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
  for (const [c, s] of setups) if (s.installId === installId) setups.delete(c); // one live link per phone
  let code;
  do code = Array.from({ length: 8 }, () => SETUP_CHARS[randomInt(0, SETUP_CHARS.length)]).join(''); while (setups.has(code));
  setups.set(code, { installId, expiresAt: now + SETUP_TTL_MS, claimed: false });
  return { code, path: '/pc/' + code, expiresAt: now + SETUP_TTL_MS };
}
export function setupLive(code, now = Date.now()) { sweep(now); const s = validSetupCode(code) ? setups.get(code) : undefined; return !!s && !s.claimed; }
/** Single use: the first computer to present the code gets a desktop token for that phone. */
export function claimSetup(code, now = Date.now()) {
  sweep(now);
  const s = validSetupCode(code) ? setups.get(code) : undefined;
  if (!s || s.claimed) return null;
  s.claimed = true;
  revokedInstalls.delete(s.installId);
  setWhere(s.installId, 'desktop', now);
  return issueDesktopToken(s.installId);
}

export function pairingResult(pairId) {
  sweep();
  const p = typeof pairId === 'string' ? pairs.get(pairId) : undefined;
  if (!p) return { status: 'expired' };
  if (!p.token) return { status: 'waiting' };
  pairs.delete(pairId); codes.delete(p.code);
  return { status: 'paired', token: p.token };
}

export function claimPairing(code, installId) {
  sweep();
  const c = typeof code === 'string' ? code.replace(/\D/g, '') : '';
  const pairId = codes.get(c);
  const p = pairId ? pairs.get(pairId) : undefined;
  if (!p || p.token) return false;
  revokedInstalls.delete(installId);
  p.token = issueDesktopToken(installId);
  return true;
}

const box = (installId) => {
  let b = boxes.get(installId);
  if (!b) { b = { events: [], waiters: new Set(), lastSeen: 0, nextId: 1 }; boxes.set(installId, b); }
  return b;
};

/** Kept only for phones that have a paired computer that has connected; text only, capped, replaced each time. */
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
  return { online: !!b && (b.waiters.size > 0 || now - lastSeen < ONLINE_MS), lastSeen: lastSeen || null, active: aliceIsOn(installId) };
};

const cleanText = (s, max) => (typeof s === 'string' ? s.slice(0, max) : '');

export function throwToDesktop(installId, body, now = Date.now()) {
  sweep(now);
  const b = box(installId);
  const history = Array.isArray(body?.history) ? body.history.slice(-MAX_HISTORY).map((h) => ({
    role: h?.role === 'assistant' ? 'assistant' : 'user', text: cleanText(h?.text, 4000),
  })).filter((h) => h.text) : [];
  const event = {
    id: b.nextId++, kind: 'throw', at: now,
    system: cleanText(body?.system, 20000), history,
    voice: config.voices.includes(body?.voice) ? body.voice : config.defaultVoice,
    mode: cleanText(body?.mode, 32) || 'general',
  };
  b.events.push(event);
  b.events = b.events.slice(-5);
  const delivered = b.waiters.size;
  if (delivered) setWhere(installId, 'desktop', now);
  for (const w of [...b.waiters]) finish(b, w);
  return { delivered: delivered > 0, online: desktopStatus(installId, now).online };
}

function finish(b, w) {
  b.waiters.delete(w);
  clearTimeout(w.timer);
  b.lastSeen = Date.now();
  if (w.res.writableEnded) return;
  const events = b.events.filter((e) => e.id > w.after);
  w.res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  w.res.end(JSON.stringify({ events }));
}

export function waitForEvents(installId, after, res) {
  sweep();
  const now = Date.now();
  const b = box(installId);
  b.lastSeen = now;
  const meta = deviceMeta.get(installId);
  if (meta) meta.lastHeartbeatAt = now;
  // A page that just (re)connected (no cursor yet) only wants events from now on, not a stale throw.
  const since = Number.isSafeInteger(after) && after >= 0 ? after : null;
  if (since === null) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ events: [], cursor: b.nextId - 1, active: aliceIsOn(installId), known: where.has(installId) }));
    return;
  }
  if (b.events.some((e) => e.id > since)) return finish(b, { res, after: since, timer: null });
  if (b.waiters.size >= 4) { const oldest = b.waiters.values().next().value; finish(b, oldest); }
  const w = { res, after: since, timer: null };
  w.timer = setTimeout(() => finish(b, w), POLL_MS);
  res.on('close', () => { clearTimeout(w.timer); b.waiters.delete(w); });
  b.waiters.add(w);
}

// Back to the phone: the computer drops the new part of the conversation here; the phone picks it up while open.
const phoneBoxes = new Map(); // installId -> {events, nextId}
export function backToPhone(installId, body, now = Date.now()) {
  let b = phoneBoxes.get(installId);
  if (!b) { b = { events: [], nextId: 1 }; phoneBoxes.set(installId, b); }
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

/** The phone asks the computer to do a job. It runs in the computer's background browser (never on its screen). */
export function sendTaskToDesktop(installId, goal, now = Date.now()) {
  sweep(now);
  const g = cleanText(goal, 500).trim();
  if (!g) return { ok: false, error: 'Which job?' };
  if (!boxes.has(installId)) return { ok: false, error: 'No computer is paired yet.' };
  const b = box(installId);
  b.events.push({ id: b.nextId++, kind: 'task', goal: g, at: now });
  b.events = b.events.slice(-8);
  const delivered = b.waiters.size;
  for (const w of [...b.waiters]) finish(b, w);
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

/** The computer says Alice is there now (flick up), or the phone took her back. */
export function claimAlice(installId, device, now = Date.now()) {
  if (device !== 'phone' && device !== 'desktop') return { ok: false };
  setWhere(installId, device, now);
  if (device === 'phone') {
    // Tell a waiting computer right away, so it stops answering "Hey Alice".
    const b = box(installId);
    b.events.push({ id: b.nextId++, kind: 'active', device: 'phone', at: now });
    b.events = b.events.slice(-5);
    for (const w of [...b.waiters]) finish(b, w);
  }
  return { ok: true, active: device };
}

let page = null;
let pageVersion = null;
export function desktopPage() {
  if (!page) {
    const raw = readFileSync(new URL('./desktop/page.html', import.meta.url), 'utf8');
    pageVersion = createHash('sha256').update(raw).digest('hex').slice(0, 12);
    page = raw.replace('__PAGE_VERSION__', pageVersion);
  }
  return page;
}
/** Lets an open desktop page notice a newer version and reload itself while idle. */
export function desktopPageVersion() { desktopPage(); return pageVersion; }
let formFillJs = null;
/** The phone's form engine, bundled for the desktop page (scripts/build-desktop-formfill.mjs). */
export function desktopFormFill() { return (formFillJs ??= readFileSync(new URL('./desktop/formfill.js', import.meta.url), 'utf8')); }
export function desktopAudioInputWorklet() { return readFileSync(new URL('./desktop/audio-input-worklet.js', import.meta.url), 'utf8'); }

export function recordDesktopHeartbeat(installId, body = {}, now = Date.now()) {
  const prev = deviceMeta.get(installId) || {};
  deviceMeta.set(installId, {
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
  if (!b || revokedInstalls.has(installId)) return [];
  const meta = deviceMeta.get(installId) || {};
  const online = b.waiters.size > 0 || now - (b.lastSeen || 0) < ONLINE_MS;
  const locked = !!meta.locked;
  return [{
    id: 'desktop-primary',
    name: meta.name || 'Windows Desktop',
    platform: meta.platform || 'windows',
    version: meta.version || '1.18.0',
    online,
    locked,
    sleeping: !!meta.sleeping,
    lastSeen: b.lastSeen || null,
    lastHeartbeatAt: meta.lastHeartbeatAt || b.lastSeen || null,
    heartbeatAgeMs: (meta.lastHeartbeatAt || b.lastSeen) ? Math.max(0, now - (meta.lastHeartbeatAt || b.lastSeen)) : null,
    lastOpAt: meta.lastOpAt || null,
    active: aliceIsOn(installId) === 'desktop',
    capabilities: { files: online, backgroundTasks: online, interactiveControl: online && !locked },
  }];
}

export function queueDesktopEvent(installId, event, now = Date.now()) {
  sweep(now);
  if (revokedInstalls.has(installId)) return { ok: false, error: 'This computer was revoked. Re-pair it in Settings → Desktop Alice.' };
  if (!boxes.has(installId)) return { ok: false, error: 'Your computer companion is not currently connected. It reconnects automatically when powered on and online.' };
  const b = box(installId);
  b.events.push({ ...event, id: b.nextId++, at: now });
  b.events = b.events.slice(-12);
  const delivered = b.waiters.size;
  for (const w of [...b.waiters]) finish(b, w);
  return { ok: true, delivered: delivered > 0, online: desktopStatus(installId, now).online };
}

export function revokeDesktopDevice(installId, now = Date.now()) {
  revokedInstalls.set(installId, now);
  setWhere(installId, 'phone', now);
  const b = boxes.get(installId);
  if (b) {
    for (const w of [...b.waiters]) finish(b, w);
    boxes.delete(installId);
  }
  return { ok: true, revokedAt: now };
}

const ALLOWED_REMOTE_CMDS = new Set(['screenshot', 'emergency_stop', 'status', 'open_file']);
export function sendRemoteCommand(installId, command, now = Date.now(), path = '') {
  sweep(now);
  const cmd = cleanText(command, 40).trim();
  if (!ALLOWED_REMOTE_CMDS.has(cmd)) return { ok: false, error: 'Unsupported remote command.' };
  if (revokedInstalls.has(installId)) return { ok: false, error: 'This computer was revoked. Re-pair it in Settings → Desktop Alice.' };
  if (!boxes.has(installId)) return { ok: false, error: 'Your computer companion is not currently connected. It reconnects automatically when powered on and online.' };
  const b = box(installId);
  const cmdId = randomBytes(8).toString('hex');
  if (cmd === 'open_file' && !cleanText(path, 500).trim()) return { ok: false, error: 'Open which file?' };
  b.events.push({ id: b.nextId++, kind: 'command', cmdId, command: cmd, at: now, ...(cmd === 'open_file' ? { path: cleanText(path, 500) } : {}) });
  b.events = b.events.slice(-10);
  const delivered = b.waiters.size;
  for (const w of [...b.waiters]) finish(b, w);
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

/** Test hook. */
export function resetDesktop() { desktopTaskLists.clear(); revokedInstalls.clear(); deviceMeta.clear(); remoteCmdResults.clear(); contexts.clear(); setups.clear(); where.clear(); phoneBoxes.clear(); pairs.clear(); codes.clear(); for (const b of boxes.values()) for (const w of [...b.waiters]) finish(b, w); boxes.clear(); }
