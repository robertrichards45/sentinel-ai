// Fetch a public web page and pull out its readable text, for "read me this article".
// Refuses private / local addresses (SSRF protection), caps size and time.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

export function privateAddress(ip) {
  const family = isIP(ip);
  if (family === 4) {
    const [a, b, c] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113);
  }
  if (family !== 6) return true;
  // Allow ordinary global-unicast IPv6 (2000::/3), blocking special-use sub-blocks (2001:db8::/32, 2001:0::/32 Teredo, 2001:2::/48, 2001:10::/28, 2002::/16 6to4, 3fff::/20).
  const lower = ip.toLowerCase();
  const parts = lower.split(':');
  const first = parseInt(parts[0] || '0', 16);
  const second = parseInt(parts[1] || '0', 16);
  if (!(first >= 0x2000 && first <= 0x3fff)) return true;
  if (first === 0x2002 || first === 0x3fff) return true;
  if (first === 0x2001 && (second === 0x0db8 || second === 0x0000 || second === 0x0002 || second === 0x0003 || (second >= 0x0010 && second <= 0x002f))) return true;
  return false;
}
const failure = (message, status = 400) => Object.assign(new Error(message), { status });
function pageUrl(raw) {
  let u; try { u = new URL(raw); } catch { throw failure('That is not a web address.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw failure('Only web pages can be read.');
  if (u.username || u.password || u.port) throw failure('Embedded credentials and nonstandard ports are not allowed.');
  u.hash = ''; return u;
}
/** Validate all answers, then pin the exact checked IP in the actual socket lookup. */
export async function checkedAddress(u, resolve = lookup) {
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolve(host, { all: true }).catch(() => []);
  if (!Array.isArray(addrs) || !addrs.length) throw failure('That site could not be found.');
  if (addrs.some((a) => privateAddress(a.address))) throw failure('That address is not allowed.');
  const chosen = addrs.find((a) => isIP(a.address) === 4) ?? addrs[0];
  return { address: chosen.address, family: isIP(chosen.address) };
}
export function pinnedLookup(address) {
  return (_hostname, opts, cb) => { if (opts?.all) cb(null, [address]); else cb(null, address.address, address.family); };
}
function fetchPinned(u, address, deadline, maxBytes) {
  return new Promise((resolve, reject) => {
    let done = false;
    const remaining = deadline - Date.now(); if (remaining <= 0) { reject(failure('The page did not load in time.', 502)); return; }
    const request = u.protocol === 'https:' ? httpsRequest : httpRequest;
    let timer;
    const finish = (err, value) => { if (done) return; done = true; clearTimeout(timer); err ? reject(err) : resolve(value); };
    const req = request(u, { method: 'GET', lookup: pinnedLookup(address), family: address.family, agent: false, headers: { 'User-Agent': 'Mozilla/5.0 (Alice reader)', Accept: 'text/html,text/plain', 'Accept-Encoding': 'identity' } }, (res) => {
      const status = res.statusCode ?? 0, location = res.headers.location;
      if (status >= 300 && status < 400 && location) { finish(null, { status, location }); res.destroy(); return; }
      if (status < 200 || status >= 300) { finish(failure('The page returned ' + status + '.', 502)); res.destroy(); return; }
      const type = String(res.headers['content-type'] ?? '');
      if (!/^(text\/html|text\/plain|application\/xhtml\+xml|text\/xml|application\/xml)(?:\s*;|$)/i.test(type)) { finish(failure('That link is not a web page.', 415)); res.destroy(); return; }
      if (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') { finish(failure('Unsupported page encoding.', 415)); res.destroy(); return; }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > maxBytes) { finish(failure('The page is too large to read safely.', 413)); res.destroy(); } else chunks.push(c); });
      res.on('end', () => finish(null, { status, type, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => finish(failure('The page did not load.', 502)));
      res.on('aborted', () => finish(failure('The page download was interrupted.', 502)));
    });
    timer = setTimeout(() => { finish(failure('The page did not load in time.', 502)); req.destroy(); }, remaining);
    req.on('error', () => finish(failure('The page did not load.', 502)));
    req.end();
  });
}
const safeEntity = (e, m) => { const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isInteger(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m; };
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };
export function htmlToText(html) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim();
  let h = html.replace(/<(script|style|noscript|svg|nav|footer|header|aside|form|iframe)[\s\S]*?<\/\1>/gi, ' ');
  const main = h.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? h.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? h;
  const text = main
    .replace(/<\/(p|div|h[1-6]|li|br|tr|section|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? safeEntity(e, m) : ENT[e.toLowerCase()] ?? m))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 30 || /[.!?]$/.test(l)).join('\n');
  const dec = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? safeEntity(e, m) : ENT[e.toLowerCase()] ?? m));
  return { title: dec(title).replace(/\s+/g, ' ').slice(0, 200), text: text.slice(0, 60000) };
}

export async function readPage(raw, { maxBytes = 3_000_000, timeoutMs = 12000, resolve = lookup, transport = fetchPinned } = {}) {
  let u = pageUrl(raw);
  const deadline = Date.now() + timeoutMs;
  for (let hop = 0; hop < 4; hop++) {
    const remaining = deadline - Date.now(); if (remaining <= 0) throw failure('The page did not load in time.', 502);
    let timer;
    const address = await Promise.race([checkedAddress(u, resolve), new Promise((_, reject) => { timer = setTimeout(() => reject(failure('The site lookup timed out.', 502)), remaining); })]).finally(() => clearTimeout(timer));
    const r = await transport(u, address, deadline, maxBytes);
    if (r.location) {
      const next = pageUrl(new URL(r.location, u).href);
      if (u.protocol === 'https:' && next.protocol !== 'https:') throw failure('An insecure redirect was refused.');
      u = next; continue;
    }
    const result = /^text\/plain/i.test(r.type) ? { title: u.hostname, text: r.body.slice(0, 60000) } : htmlToText(r.body);
    return { ...result, sourceUrl: u.href };
  }
  throw failure('Too many redirects.', 502);
}

// ---- Places near the user ("directions to Walmart"): OpenStreetMap search, nearest first.
const placeCache = new Map();
let nextSlot = 0;
export function shortAddress(a = {}) {
  const street = [a.house_number, a.road].filter(Boolean).join(' ');
  const town = a.city || a.town || a.village || a.hamlet || a.suburb || '';
  return [street, town, a.state ? a.state : ''].filter(Boolean).join(', ');
}
export function cleanPlaces(list, lat, lon) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (x.category === 'highway' || x.class === 'highway' || x.type === 'road') continue;
    const p = { name: x.name || String(x.display_name || '').split(',')[0], address: shortAddress(x.address) || String(x.display_name || '').split(',').slice(1, 4).join(',').trim(), lat: Number(x.lat), lon: Number(x.lon) };
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    if (out.some((o) => Math.abs(o.lat - p.lat) < 0.003 && Math.abs(o.lon - p.lon) < 0.004)) continue;
    out.push(p);
  }
  const d = (p) => (Number.isFinite(lat) ? Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos(lat * Math.PI / 180)) : 0);
  return out.sort((a, b) => d(a) - d(b)).slice(0, 6);
}
export async function findPlaces(q, lat, lon, { fetchImpl = fetch } = {}) {
  const key = `${q.toLowerCase()}|${Number(lat).toFixed(2)}|${Number(lon).toFixed(2)}`;
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.t < 3600_000) return hit.v;
  const run = async (bounded) => {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    if (wait > 8000) throw Object.assign(new Error('Place search queue is busy, try again.'), { status: 429 });
    nextSlot = Math.max(now, nextSlot) + 1100;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const box = Number.isFinite(lat) ? `&viewbox=${lon - 0.4},${lat + 0.4},${lon + 0.4},${lat - 0.4}${bounded ? '&bounded=1' : ''}` : '';
    const r = await fetchImpl(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=12&addressdetails=1&countrycodes=us${box}`,
      { headers: { 'User-Agent': 'AliceAssistant/1.0 (smart-glasses assistant; contact via app)' }, signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) throw Object.assign(new Error('Place search is busy, try again.'), { status: 502 });
    return cleanPlaces(await r.json(), lat, lon);
  };
  let v = await run(true);
  if (!v.length) v = await run(false);
  placeCache.set(key, { t: Date.now(), v });
  if (placeCache.size > 500) placeCache.delete(placeCache.keys().next().value);
  return v;
}
