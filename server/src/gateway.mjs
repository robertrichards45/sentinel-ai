// Read-only diagnostics gateway for Robert's assistants (Claude, ChatGPT).
//
//   GET /v1/diagnostics?since=<ms|ISO>&device=<8 chars>&kinds=a,b&limit=500   -> { entries, summary }
//   GET /v1/diagnostics/summary?hours=24                                       -> counts per kind, errors
//   GET /v1/diagnostics/openapi.json                                           -> schema for a ChatGPT Action
//
// Security:
//  - Its own keys, separate from the app's install tokens. Only SHA-256 hashes are stored on the server
//    (env DIAG_READ_KEYS = {"claude":"<sha256 hex>","chatgpt":"<sha256 hex>"}), compared in constant time.
//    Remove a name from the variable to revoke that assistant.
//  - Read-only: it can't change the app, the server, settings or keys.
//  - Only what the app already sends as diagnostics: event names and small details. Alice's diary never
//    includes conversation transcripts or recordings.
//  - Rate-limited per key; every read is logged (who, how many) without the key.
//  - Entries are kept in memory (last 20,000); a server restart empties it (the Railway log keeps the rest).
import { createHash, timingSafeEqual } from 'node:crypto';

const MAX = 20000;
const ring = [];
export function recordDiag(device, e) {
  ring.push({ at: Date.now(), device, t: e.t, k: e.k, d: e.d });
  if (ring.length > MAX) ring.splice(0, ring.length - MAX);
}

/** Read the already-uploaded, sanitized diagnostics for one paired install. */
export function desktopDiagnostics(device, hours = 24, limit = 200) {
  const safeHours = Math.min(168, Math.max(1, Number(hours) || 24));
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
  const since = Date.now() - safeHours * 3600_000;
  const entries = ring.filter((e) => e.device === device && e.at >= since).slice(-safeLimit)
    .map(({ at, t, k, d }) => ({ at, t, k, ...(d ? { d } : {}) }));
  return { hours: safeHours, total: entries.length, oldest: entries[0] ? new Date(entries[0].at).toISOString() : null, entries };
}

let keyHashes = null;
function hashes() {
  if (keyHashes) return keyHashes;
  try { keyHashes = Object.entries(JSON.parse(process.env.DIAG_READ_KEYS || '{}')).filter(([, h]) => /^[0-9a-f]{64}$/i.test(String(h))).map(([name, h]) => ({ name, h: Buffer.from(String(h).toLowerCase(), 'hex') })); }
  catch { keyHashes = []; }
  return keyHashes;
}
/** Which assistant this key belongs to, or null. */
export function gatewayCaller(authHeader) {
  const m = /^Bearer\s+(\S{24,200})$/i.exec(String(authHeader ?? ''));
  if (!m) return null;
  const h = createHash('sha256').update(m[1]).digest();
  let who = null;
  for (const k of hashes()) if (k.h.length === h.length && timingSafeEqual(k.h, h)) who = k.name;
  return who;
}
export const gatewayConfigured = () => hashes().length > 0;

const hits = new Map();
function allow(who) {
  const now = Date.now(), w = hits.get(who) ?? [];
  const recent = w.filter((t) => now - t < 60_000);
  recent.push(now); hits.set(who, recent);
  return recent.length <= 30;
}

const BAD = /error|fail|blocked|paused|exhausted|loop|crash|refused|denied|out-of-credit/i;
const parseSince = (v) => { if (!v) return 0; const n = Number(v); if (Number.isFinite(n)) return n; const d = Date.parse(v); return Number.isFinite(d) ? d : 0; };

export function handleGateway(req, url, send) {
  if (!url.pathname.startsWith('/v1/diagnostics')) return false;
  if (req.method !== 'GET') { send(405, { error: 'Read-only' }); return true; }
  if (url.pathname === '/v1/diagnostics/openapi.json') { send(200, openapi(`https://${req.headers.host}`)); return true; }
  if (!gatewayConfigured()) { send(503, { error: 'Gateway not configured.' }); return true; }
  const who = gatewayCaller(req.headers.authorization);
  if (!who) { send(401, { error: 'Not allowed.' }); return true; }
  if (!allow(who)) { send(429, { error: 'Slow down: at most 30 reads a minute.' }); return true; }

  if (url.pathname === '/v1/diagnostics/summary') {
    const hours = Math.min(168, Math.max(1, Number(url.searchParams.get('hours')) || 24));
    const since = Date.now() - hours * 3600_000;
    const rows = ring.filter((e) => e.at >= since);
    const kinds = {}; const problems = {};
    for (const e of rows) { kinds[e.k] = (kinds[e.k] ?? 0) + 1; if (BAD.test(e.k)) problems[e.k] = (problems[e.k] ?? 0) + 1; }
    const devices = [...new Set(rows.map((e) => e.device))];
    const reports = rows.filter((e) => e.k === 'user-report').slice(-20).map((e) => ({ at: new Date(e.at).toISOString(), text: e.d?.text }));
    console.log(new Date().toISOString(), 'gateway', who, 'summary', rows.length);
    send(200, { hours, total: rows.length, oldest: ring[0] ? new Date(ring[0].at).toISOString() : null, devices, problems, kinds, userReports: reports });
    return true;
  }

  const since = parseSince(url.searchParams.get('since'));
  const device = (url.searchParams.get('device') ?? '').slice(0, 8);
  const kinds = (url.searchParams.get('kinds') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const onlyProblems = url.searchParams.get('problems') === '1';
  const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit')) || 500));
  const rows = ring.filter((e) => e.at >= since && (!device || e.device === device) && (!kinds.length || kinds.includes(e.k)) && (!onlyProblems || BAD.test(e.k) || e.k === 'user-report')).slice(-limit);
  console.log(new Date().toISOString(), 'gateway', who, 'entries', rows.length);
  send(200, { count: rows.length, entries: rows.map((e) => ({ at: new Date(e.at).toISOString(), appTime: e.t ? new Date(e.t).toISOString() : undefined, device: e.device, kind: e.k, detail: e.d })) });
  return true;
}

function openapi(server) {
  return {
    openapi: '3.1.0',
    info: { title: 'Alice diagnostics (read-only)', version: '1.0.0', description: "Read Alice's diagnostic events (no conversation transcripts) to find and explain problems." },
    servers: [{ url: server }],
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, schemas: {} },
    security: [{ bearer: [] }],
    paths: {
      '/v1/diagnostics/summary': { get: { operationId: 'getSummary', summary: 'Counts of events, problems and recent user reports', parameters: [{ name: 'hours', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 168 } }], responses: { 200: { description: 'Summary' } } } },
      '/v1/diagnostics': { get: { operationId: 'getEntries', summary: 'Diagnostic events, oldest first', parameters: [
        { name: 'since', in: 'query', required: false, schema: { type: 'string' }, description: 'ISO time or epoch ms' },
        { name: 'kinds', in: 'query', required: false, schema: { type: 'string' }, description: 'Comma-separated event kinds, e.g. wake-error,live-error' },
        { name: 'problems', in: 'query', required: false, schema: { type: 'string', enum: ['1'] }, description: '1 = only errors, failures and user reports' },
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 2000 } },
      ], responses: { 200: { description: 'Entries' } } } },
    },
  };
}
