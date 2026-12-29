// Over-the-air code updates for Alice (Expo Updates protocol, version 1).
// Supports optional GITHUB_TOKEN authentication (for private repos & higher rate limits),
// multi-page release discovery (up to 500 releases so older runtimes never fall off page 1),
// bounded manifest LRU cache, and streaming byte-size enforcement.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUNTIME = /^[A-Za-z0-9._-]{1,64}$/;
const TAG = /^alice-ota-([1-9]\d{0,9})$/;
const MAX_MANIFEST_BYTES = 2_000_000;
const MAX_CACHED_MANIFESTS = 50;
const MAX_RELEASE_PAGES = 5;

async function readBoundedText(res, maxBytes) {
  const lenHeader = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    throw Object.assign(Error('Update file too large'), { status: 502 });
  }
  if (!res.body || typeof res.body[Symbol.asyncIterator] !== 'function') {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw Object.assign(Error('Update file too large'), { status: 502 });
    return text;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(Error('Update file too large'), { status: 502 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createOta({
  repo = process.env.OTA_REPO || 'robertrichards45/sentinel-ai',
  ttlMs = Number(process.env.OTA_CACHE_MS ?? 120_000),
  githubToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '',
  fetchImpl = globalThis.fetch,
  now = Date.now,
} = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('OTA_REPO must look like owner/name');
  const downloadPrefix = `https://github.com/${repo}/releases/download/`;
  let list = { at: -Infinity, releases: null, pending: null };
  const manifests = new Map(); // tag/name -> parsed file (bounded LRU)

  function ghHeaders(extra = {}) {
    return {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'alice-server',
      ...(githubToken ? { Authorization: `Bearer ${githubToken}` } : {}),
      ...extra,
    };
  }

  function cacheManifest(key, parsed) {
    manifests.set(key, parsed);
    if (manifests.size > MAX_CACHED_MANIFESTS) manifests.delete(manifests.keys().next().value);
  }

  async function releases() {
    if (list.releases && now() - list.at < ttlMs) return list.releases;
    if (!list.pending) list.pending = (async () => {
      try {
        const all = [];
        for (let page = 1; page <= MAX_RELEASE_PAGES; page++) {
          const r = await fetchImpl(
            `https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`,
            { headers: ghHeaders(), signal: AbortSignal.timeout(8000) },
          );
          if (!r.ok) throw Object.assign(Error('GitHub releases ' + r.status), { status: 502 });
          const j = await r.json();
          if (!Array.isArray(j)) throw Object.assign(Error('GitHub releases unreadable'), { status: 502 });
          all.push(...j);
          if (j.length < 100) break;
        }
        list = { at: now(), releases: all, pending: null };
      } catch (e) {
        list.pending = null;
        if (!list.releases) throw e;
      }
      return list.releases;
    })();
    return list.pending;
  }

  async function latest(platform, runtime) {
    const name = `ota-${platform}-${runtime}.json`;
    const candidates = (await releases())
      .map((r) => ({ r, run: Number(TAG.exec(String(r?.tag_name))?.[1]) }))
      .filter(({ r, run }) => run && r.draft === false && Array.isArray(r.assets))
      .sort((a, b) => b.run - a.run);
    for (const { r } of candidates) {
      const a = r.assets.find((x) => x?.name === name && x.state === 'uploaded');
      if (!a) continue;
      const key = r.tag_name + '/' + name;
      if (manifests.has(key)) return manifests.get(key);
      const url = String(a.browser_download_url ?? '');
      if (url !== `${downloadPrefix}${r.tag_name}/${name}`) continue;
      // For private repos with a token, fetch via the API asset URL with Accept: application/octet-stream.
      const fetchUrl = githubToken && a.url ? a.url : url;
      const headers = githubToken && a.url
        ? ghHeaders({ Accept: 'application/octet-stream' })
        : { 'User-Agent': 'alice-server' };
      const res = await fetchImpl(fetchUrl, { headers, redirect: 'follow', signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw Object.assign(Error('Update file ' + res.status), { status: 502 });
      const text = await readBoundedText(res, MAX_MANIFEST_BYTES);
      const parsed = parseUpdateFile(text, runtime);
      if (!parsed) continue;
      cacheManifest(key, parsed);
      return parsed;
    }
    return null;
  }

  return async function handleOta(req, res, url) {
    if (url.pathname !== '/ota/manifest') return false;
    const common = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'Cache-Control': 'private, max-age=0' };
    const fail = (status, error) => { res.writeHead(status, { ...common, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error })); return true; };
    if (req.method !== 'GET') return fail(405, 'Expected GET.');
    const platform = req.headers['expo-platform'], runtime = req.headers['expo-runtime-version'];
    if (req.headers['expo-protocol-version'] !== '1') return fail(400, 'Expo Updates protocol version 1 is required.');
    if (platform !== 'ios' && platform !== 'android') return fail(400, 'Unsupported platform.');
    if (typeof runtime !== 'string' || !RUNTIME.test(runtime)) return fail(400, 'Missing or invalid runtime version.');
    const update = await latest(platform, runtime);
    const wantsSig = req.headers['expo-expect-signature'] !== undefined;
    if (!update || (wantsSig && !update.signature) || String(req.headers['expo-current-update-id'] ?? '').toLowerCase() === update.id) {
      res.writeHead(204, common);
      res.end();
      return true;
    }
    const boundary = 'alice-' + update.id.replace(/-/g, '');
    const part = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="manifest"',
      'Content-Type: application/json; charset=utf-8',
      ...(update.signature ? [`expo-signature: sig="${update.signature}", keyid="main"`] : []),
      '',
      update.manifest,
      `--${boundary}--`,
      '',
    ].join('\r\n');
    res.writeHead(200, { ...common, 'Content-Type': `multipart/mixed; boundary=${boundary}` });
    res.end(part);
    return true;
  };
}

/** Checks the CI-written file's shape. A signature, when there is one, is verified on the phone, not here. */
export function parseUpdateFile(text, runtime) {
  let file, m;
  try { file = JSON.parse(text); m = JSON.parse(file?.manifest); } catch { return null; }
  if (typeof file.manifest !== 'string' || !(file.signature === null && file.keyid === null || typeof file.signature === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(file.signature) && file.keyid === 'main')) return null;
  if (!m || typeof m !== 'object' || !UUID.test(String(m.id)) || m.runtimeVersion !== runtime || !Number.isFinite(Date.parse(m.createdAt)) || !m.launchAsset?.url || !Array.isArray(m.assets)) return null;
  return { id: String(m.id).toLowerCase(), manifest: file.manifest, signature: file.signature };
}
