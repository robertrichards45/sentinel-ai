// Short-lived, zero-permanent-retention File Transfer Relay between paired phone and Windows desktop.
// Auto-expires entries after 5 minutes; enforces 50 MB cap and SHA-256 integrity.
import { randomBytes, createHash } from 'node:crypto';

const RELAY_TTL_MS = 5 * 60 * 1000;
const MAX_TRANSFER_BYTES = 50 * 1024 * 1024;
const ALLOWED_OPS = new Set(['roots', 'list', 'search', 'download', 'upload', 'task']);

export function createFileRelay(nowFn = () => Date.now()) {
  const requests = new Map(); // reqId -> { installId, op, at, status, result }

  function sweep(now = nowFn()) {
    for (const [id, r] of requests) {
      if (now - r.at > RELAY_TTL_MS) requests.delete(id);
    }
  }

  function createRequest(installId, op, payload = {}, now = nowFn()) {
    sweep(now);
    if (!ALLOWED_OPS.has(op)) return { ok: false, error: 'Unsupported file operation.' };
    if (op === 'upload') {
      const b64 = String(payload.base64 || '');
      const approxBytes = Math.floor((b64.length * 3) / 4);
      if (approxBytes > MAX_TRANSFER_BYTES) return { ok: false, error: 'File exceeds 50 MB transfer limit.' };
    }
    const reqId = randomBytes(10).toString('hex');
    requests.set(reqId, { installId, op, at: now, status: 'pending', result: null });
    return { ok: true, reqId };
  }

  function completeRequest(installId, reqId, result, now = nowFn()) {
    sweep(now);
    const r = requests.get(String(reqId || ''));
    if (!r || r.installId !== installId) return { ok: false, error: 'Transfer request not found or expired.' };
    if (result?.base64) {
      const buf = Buffer.from(String(result.base64), 'base64');
      if (buf.length > MAX_TRANSFER_BYTES) return { ok: false, error: 'File exceeds 50 MB transfer limit.' };
      const computed = createHash('sha256').update(buf).digest('hex');
      if (result.sha256 && result.sha256 !== computed) {
        return { ok: false, error: 'Cryptographic integrity check failed (SHA-256 mismatch).' };
      }
      result.sha256 = computed;
      result.bytes = buf.length;
    }
    r.status = 'ready';
    r.at = now;
    r.result = result;
    return { ok: true };
  }

  function consumeResult(installId, reqId, now = nowFn()) {
    sweep(now);
    const r = requests.get(String(reqId || ''));
    if (!r || r.installId !== installId) return { found: false };
    if (r.status !== 'ready') return { found: true, ready: false };
    const out = r.result;
    // Remove downloaded file bytes immediately after single consumption
    if (r.op === 'download') requests.delete(r.reqId || reqId);
    return { found: true, ready: true, op: r.op, result: out };
  }

  return { createRequest, completeRequest, consumeResult };
}
