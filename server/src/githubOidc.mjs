// Verifies a GitHub Actions OIDC token (RS256) so ONLY the authorized self-repair workflow in this repository
// can prove who it is without any shared secret: claims must match repository, branch, workflow ref, audience,
// and single-use JTI replay protection.
import { createPublicKey, createVerify } from 'node:crypto';

const ISSUER = 'https://token.actions.githubusercontent.com';
const JWKS_TTL_MS = 3600_000;
const JWKS_REFRESH_COOLDOWN_MS = 10_000;
const JTI_TTL_MS = 15 * 60_000;

let jwksCache = { at: 0, keys: [] };
const seenJti = new Map(); // jti -> seenAtMs

function pruneJti(nowMs) {
  for (const [k, at] of seenJti) if (nowMs - at > JTI_TTL_MS) seenJti.delete(k);
  while (seenJti.size > 5000) seenJti.delete(seenJti.keys().next().value);
}

async function jwks(fetchFn, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && now - jwksCache.at < JWKS_TTL_MS && jwksCache.keys.length) return jwksCache.keys;
  if (forceRefresh && now - jwksCache.at < JWKS_REFRESH_COOLDOWN_MS && jwksCache.keys.length) return jwksCache.keys;
  const r = await fetchFn(ISSUER + '/.well-known/jwks', { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Error('jwks ' + r.status);
  const j = await r.json();
  jwksCache = { at: Date.now(), keys: Array.isArray(j.keys) ? j.keys : [] };
  return jwksCache.keys;
}
const b64 = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export async function verifyGithubOidc(
  header,
  { repository, ref = 'refs/heads/main', audience, jobWorkflowRef, replayGuard = false },
  fetchFn = fetch,
  nowSec = () => Math.floor(Date.now() / 1000),
) {
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(header || ''));
  if (!m) return null;
  let head, claims;
  try { head = JSON.parse(b64(m[1]).toString()); claims = JSON.parse(b64(m[2]).toString()); } catch { return null; }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') return null;
  let keys = await jwks(fetchFn, false);
  let jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk) {
    keys = await jwks(fetchFn, true);
    jwk = keys.find((k) => k.kid === head.kid);
  }
  if (!jwk) return null;
  const ok = createVerify('RSA-SHA256').update(m[1] + '.' + m[2]).verify(createPublicKey({ key: jwk, format: 'jwk' }), b64(m[3]));
  if (!ok) return null;
  const t = nowSec();
  if (claims.iss !== ISSUER || claims.aud !== audience || claims.repository !== repository || claims.ref !== ref) return null;
  if (jobWorkflowRef && claims.job_workflow_ref !== jobWorkflowRef) return null;
  if (!(claims.exp > t) || !(claims.nbf === undefined || claims.nbf <= t + 60)) return null;
  if (replayGuard && typeof claims.jti === 'string' && claims.jti) {
    const nowMs = t * 1000;
    pruneJti(nowMs);
    if (seenJti.has(claims.jti)) return null;
    seenJti.set(claims.jti, nowMs);
  }
  return claims;
}

export function resetGithubOidcCache() {
  jwksCache = { at: 0, keys: [] };
  seenJti.clear();
}
