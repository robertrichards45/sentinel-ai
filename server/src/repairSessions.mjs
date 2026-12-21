// Short-lived sessions for Alice's GitHub repair workflow. The workflow proves itself with GitHub OIDC, gets a
// random session token (2 hours), and uses it as its "API key" against /v1/owner/openai/responses, which forwards
// to OpenAI with the server's own key. The OpenAI key never leaves Railway. Bounded per session and per day.
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';

export function createRepairSessions({ ttlMs = 2 * 3600_000, perDay = 12, perSession = 400, now = () => Date.now() } = {}) {
  const sessions = new Map(); // sha256(token) -> { exp, used }
  let day = '', issued = 0;
  const h = (t) => createHash('sha256').update(t).digest('hex');
  return {
    issue() {
      const d = new Date(now()).toISOString().slice(0, 10);
      if (d !== day) { day = d; issued = 0; }
      if (issued >= perDay) return null;
      for (const [k, s] of sessions) if (s.exp < now()) sessions.delete(k);
      const token = 'ars_' + randomBytes(24).toString('base64url');
      sessions.set(h(token), { exp: now() + ttlMs, used: 0 }); issued++;
      return { token, expiresAt: new Date(now() + ttlMs).toISOString() };
    },
    /** True (and counts one request) for a live session token. */
    use(header) {
      const m = /^Bearer (ars_[A-Za-z0-9_-]{20,})$/.exec(String(header || ''));
      if (!m) return false;
      const key = h(m[1]);
      for (const [k, s] of sessions) {
        if (k.length === key.length && timingSafeEqual(Buffer.from(k), Buffer.from(key))) {
          if (s.exp < now() || s.used >= perSession) return false;
          s.used++; return true;
        }
      }
      return false;
    },
  };
}
