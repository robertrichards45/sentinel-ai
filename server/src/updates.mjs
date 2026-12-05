// Over-the-air app updates for Alice (Expo Updates protocol v1).
//
//   GET /v1/updates/manifest   (headers: expo-platform, expo-runtime-version)  -> multipart manifest, or 204
//
// The update files and the signed manifest are published by CI to the GitHub release "ota-<platform>"
// (scripts/publish-ota.mjs). The manifest is signed in CI with a private key that only exists on Robert's
// PC and as a GitHub Actions secret; the app only installs an update whose signature matches the
// certificate built into it (certs/certificate.pem). This server never has the key: it can serve an
// update, but it can't make one the app would accept.
const REPO = process.env.OTA_REPO || 'robertrichards45/sentinel-ai';
const cache = new Map(); // key -> { at, value }

async function published(platform, runtime) {
  const key = `${platform}|${runtime}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const url = `https://github.com/${REPO}/releases/download/ota-${platform}/manifest-${runtime}.json`;
  let value = null;
  try {
    const r = await fetch(url, { redirect: 'follow' });
    if (r.ok) { const j = await r.json(); if (typeof j.manifest === 'string') value = j; }
  } catch {}
  cache.set(key, { at: Date.now(), value });
  return value;
}

const SAFE = /^[A-Za-z0-9._-]{1,128}$/;
export async function handleUpdates(req, url, res) {
  if (url.pathname !== '/v1/updates/manifest') return false;
  const platform = String(req.headers['expo-platform'] ?? url.searchParams.get('platform') ?? '');
  const runtime = String(req.headers['expo-runtime-version'] ?? url.searchParams.get('runtime-version') ?? '');
  const common = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' };
  if (!['ios', 'android'].includes(platform) || !SAFE.test(runtime)) { res.writeHead(400, { ...common, 'content-type': 'application/json' }); res.end('{"error":"missing platform or runtime version"}'); return true; }
  const p = await published(platform, runtime);
  if (!p) { res.writeHead(204, common); res.end(); return true; } // nothing published for this native build
  const current = String(req.headers['expo-current-update-id'] ?? '');
  console.log(new Date().toISOString(), 'updates', platform, runtime.slice(0, 10), current === p.id ? 'current' : 'offer', String(p.id).slice(0, 8));
  const boundary = `alice-${Math.random().toString(36).slice(2)}`;
  const partHeaders = ['content-disposition: form-data; name="manifest"', 'content-type: application/json; charset=utf-8'];
  if (p.signature) partHeaders.push(`expo-signature: sig="${p.signature}", keyid="main"`);
  const body = `--${boundary}\r\n${partHeaders.join('\r\n')}\r\n\r\n${p.manifest}\r\n--${boundary}--\r\n`;
  res.writeHead(200, { ...common, 'content-type': `multipart/mixed; boundary=${boundary}` });
  res.end(body);
  return true;
}
