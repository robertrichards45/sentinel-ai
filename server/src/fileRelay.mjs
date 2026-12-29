// Short-lived, zero-permanent-retention File Transfer Relay between paired phone and Windows desktop.
// Auto-expires entries after 5 minutes; enforces 50 MB per-transfer & 150 MB global memory caps + SHA-256 integrity.
import { randomBytes, createHash } from 'node:crypto';

const RELAY_TTL_MS = 5 * 60 * 1000;
const MAX_TRANSFER_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const ALLOWED_OPS = new Set(['roots', 'list', 'search', 'download', 'upload', 'task']);

export function createFileRelay(nowFn = () => Date.now()) {
  const requests = new Map(); // reqId -> { installId, op, at, status, result, bytes }

  function sweep(now = nowFn()) {
    for (const [id, r] of requests) {
      if (now - r.at > RELAY_TTL_MS) requests.delete(id);
    }
  }

  function totalBytes() {
    let sum = 0;
    for (const r of requests.values()) sum += r.bytes || 0;
    return sum;
  }

  function createRequest(installId, op, payload = {}, now = nowFn()) {
    sweep(now);
    if (!ALLOWED_OPS.has(op)) return { ok: false, error: 'Unsupported file operation.' };
    if (payload?.base64 !== undefined && payload?.base64 !== null) {
      if (op !== 'upload') return { ok: false, error: 'File payload is only allowed for upload operations.' };
      const b64 = String(payload.base64 || '');
      const approxBytes = Math.floor((b64.length * 3) / 4);
      if (approxBytes > MAX_TRANSFER_BYTES) return { ok: false, error: 'File exceeds 50 MB transfer limit.' };
      if (totalBytes() + approxBytes > MAX_TOTAL_BYTES) return { ok: false, error: 'File relay is temporarily busy. Try again shortly.' };
    }
    const reqId = randomBytes(10).toString('hex');
    requests.set(reqId, { installId, op, at: now, status: 'pending', result: null, bytes: 0 });
    return { ok: true, reqId };
  }

  function cancelRequest(reqId) {
    requests.delete(String(reqId || ''));
  }

  function completeRequest(installId, reqId, result, now = nowFn()) {
    sweep(now);
    const r = requests.get(String(reqId || ''));
    if (!r || r.installId !== installId) return { ok: false, error: 'Transfer request not found or expired.' };
    let bytes = 0;
    if (result?.base64) {
      const buf = Buffer.from(String(result.base64), 'base64');
      bytes = buf.length;
      if (bytes > MAX_TRANSFER_BYTES) return { ok: false, error: 'File exceeds 50 MB transfer limit.' };
      if (totalBytes() + bytes > MAX_TOTAL_BYTES) return { ok: false, error: 'File relay memory limit reached. Try again shortly.' };
      const computed = createHash('sha256').update(buf).digest('hex');
      if (result.sha256 && result.sha256 !== computed) {
        return { ok: false, error: 'Cryptographic integrity check failed (SHA-256 mismatch).' };
      }
      result.sha256 = computed;
      result.bytes = bytes;
    }
    r.status = 'ready';
    r.at = now;
    r.result = result;
    r.bytes = bytes;
    return { ok: true };
  }

  function consumeResult(installId, reqId, now = nowFn()) {
    sweep(now);
    const id = String(reqId || '');
    const r = requests.get(id);
    if (!r || r.installId !== installId) return { found: false };
    if (r.status !== 'ready') return { found: true, ready: false };
    const out = r.result;
    // Remove relay entry immediately after single consumption (prevents 5-min RAM retention)
    requests.delete(id);
    return { found: true, ready: true, op: r.op, result: out };
  }

  return { createRequest, cancelRequest, completeRequest, consumeResult };
}
