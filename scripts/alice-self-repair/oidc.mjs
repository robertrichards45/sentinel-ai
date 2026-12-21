// GitHub Actions OIDC token for the Alice server (audience alice-server). No stored secret is involved.
export async function oidcToken() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL, tok = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !tok) throw Error('OIDC is not available (workflow needs permissions: id-token: write).');
  const r = await fetch(url + '&audience=alice-server', { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) throw Error('OIDC token request failed: ' + r.status);
  return (await r.json()).value;
}
export const SERVER = process.env.ALICE_SERVER_URL || 'https://alice-server-production-4be3ccd5.up.railway.app';
export async function server(path, init = {}) {
  const r = await fetch(SERVER + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await oidcToken(), ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(`${path}: ${r.status} ${j.error || ''}`);
  return j;
}
