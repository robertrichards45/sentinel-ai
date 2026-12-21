// Verifies a GitHub Actions OIDC token (RS256) so a workflow in Robert's repository can prove who it is
// without any shared secret: the claims must name the exact repository, branch and audience.
import { createPublicKey, createVerify } from 'node:crypto';

const ISSUER = 'https://token.actions.githubusercontent.com';
let jwksCache = { at: 0, keys: [] };

async function jwks(fetchFn) {
  if (Date.now() - jwksCache.at < 3600_000 && jwksCache.keys.length) return jwksCache.keys;
  const r = await fetchFn(ISSUER + '/.well-known/jwks');
  if (!r.ok) throw Error('jwks ' + r.status);
  const j = await r.json();
  jwksCache = { at: Date.now(), keys: Array.isArray(j.keys) ? j.keys : [] };
  return jwksCache.keys;
}
const b64 = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export async function verifyGithubOidc(header, { repository, ref = 'refs/heads/main', audience }, fetchFn = fetch, nowSec = () => Math.floor(Date.now() / 1000)) {
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(header || ''));
  if (!m) return null;
  let head, claims;
  try { head = JSON.parse(b64(m[1]).toString()); claims = JSON.parse(b64(m[2]).toString()); } catch { return null; }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') return null;
  const jwk = (await jwks(fetchFn)).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const ok = createVerify('RSA-SHA256').update(m[1] + '.' + m[2]).verify(createPublicKey({ key: jwk, format: 'jwk' }), b64(m[3]));
  if (!ok) return null;
  const t = nowSec();
  if (claims.iss !== ISSUER || claims.aud !== audience || claims.repository !== repository || claims.ref !== ref) return null;
  if (!(claims.exp > t) || !(claims.nbf === undefined || claims.nbf <= t + 60)) return null;
  return claims;
}
