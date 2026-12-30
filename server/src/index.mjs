// Alice AI gateway. Plain Node (zero npm dependencies, built-in node:sqlite WAL persistence).
import { createReportStore } from './reportStore.mjs';
import { verifyGithubOidc } from './githubOidc.mjs';
import { createRepairSessions } from './repairSessions.mjs';
import { createAutoReports } from './autoReports.mjs';
import { createServer } from 'node:http';
import { ownerAuthorized } from './ownerDevelopment.mjs';
import { developmentQueue } from './developmentQueue.mjs';
import { isolatedInput } from './isolated.mjs';
import { diagnosticSummary } from './diagnostic.mjs';
import { handleGateway, recordDiag, desktopDiagnostics } from './gateway.mjs';
import { config, costUsd, budgetCostUsd } from './config.mjs';
import { registerInstall, verifyToken, take, takeTogether, usageSnapshot, recordAnswerUsage, installUsage } from './auth.mjs';
import * as gemini from './providers/gemini.mjs';
import * as openai from './providers/openai.mjs';
import * as anthropic from './providers/anthropic.mjs';
import * as ollama from './providers/ollama.mjs';
import * as mock from './providers/mock.mjs';
import { createBudgetStore } from './budgetStore.mjs';
import { createSyncStore } from './sync.mjs';
import { createFileRelay } from './fileRelay.mjs';
import { readPage, findPlaces } from './reader.mjs';
import { createOta } from './ota.mjs';
import { createIntegrationRuntime, createTaskContinuityStore, integrationCatalog, classifyProviderFailure, isRetryableProviderFailure, taskSignature } from './integrationCore.mjs';
import { createRepairIntegrationRuntime } from './repairIntegrationCore.mjs';
import { closeAllSqlite } from './db.mjs';
import {
  startPairing, pairingResult, claimPairing, throwToDesktop, waitForEvents, streamEvents,
  desktopStatus, desktopPage, desktopPageVersion, desktopAppJs, desktopAppCss, desktopAudioInputWorklet,
  desktopFormFill, startSetup, setupLive, claimSetup, validSetupCode, setPhoneContext, phoneContext,
  sendTaskToDesktop, setDesktopTasks, desktopTasks, verifyDesktopTokenInfo, backToPhone, phoneInbox,
  claimAlice, listDesktopDevices, desktopSecurityState, revokeDesktopDevice, sendRemoteCommand, postRemoteCommandResult,
  getRemoteCommandResult, recordDesktopHeartbeat, queueDesktopEvent, closeDesktopConnections,
} from './desktop.mjs';

const REPAIR_WORKFLOW_REF = process.env.ALICE_REPAIR_WORKFLOW_REF || 'robertrichards45/sentinel-ai/.github/workflows/alice-self-repair.yml@refs/heads/main';
const DESKTOP_REPO = process.env.ALICE_GITHUB_REPO || 'robertrichards45/sentinel-ai';
const DESKTOP_RELEASE_TAG = process.env.ALICE_DESKTOP_RELEASE_TAG || 'alice-desktop-latest';
const DESKTOP_INSTALLER_URL = process.env.DESKTOP_INSTALLER_URL || `https://github.com/${DESKTOP_REPO}/releases/download/${DESKTOP_RELEASE_TAG}/Alice-Setup.exe`;
export const DESKTOP_UPDATE_ASSETS = new Set(['latest.yml', 'Alice-Setup.exe', 'Alice-Setup.exe.blockmap']);
const SERVER_STARTED_AT = Date.now();

/** Private-repo-safe GitHub release asset fetch: uses GitHub API + Accept: application/octet-stream when GITHUB_TOKEN is set. */
export async function fetchDesktopReleaseAsset(assetName, fetchImpl = fetch) {
  if (!DESKTOP_UPDATE_ASSETS.has(assetName)) return null;
  const token = config.githubToken;
  if (token) {
    const relRes = await fetchImpl(`https://api.github.com/repos/${DESKTOP_REPO}/releases/tags/${encodeURIComponent(DESKTOP_RELEASE_TAG)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'alice-server' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!relRes?.ok) return null;
    const rel = await relRes.json();
    const asset = (rel?.assets || []).find((a) => a?.name === assetName && a?.url);
    if (!asset) return null;
    const up = await fetchImpl(asset.url, {
      redirect: 'follow',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/octet-stream', 'User-Agent': 'alice-server' },
      signal: AbortSignal.timeout(30_000),
    });
    return up?.ok && up.body ? up : null;
  }
  const directUrl = assetName === 'Alice-Setup.exe'
    ? DESKTOP_INSTALLER_URL
    : `https://github.com/${DESKTOP_REPO}/releases/download/${DESKTOP_RELEASE_TAG}/${encodeURIComponent(assetName)}`;
  const up = await fetchImpl(directUrl, {
    redirect: 'follow',
    headers: { 'User-Agent': 'alice-server' },
    signal: AbortSignal.timeout(30_000),
  });
  return up?.ok && up.body ? up : null;
}

function buildOwnerDashboard(installId, selfDeviceId = null) {
  const bSnap = budget.summarize(installId);
  const syncSnap = syncStore.pull(installId, 0);
  const bucketCounts = Object.fromEntries(
    Object.entries(syncSnap.buckets || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : (v && typeof v === 'object' ? Object.keys(v).length : 0)]),
  );
  const sec = desktopSecurityState(installId);
  return {
    ok: true,
    uptimeSec: Math.round((Date.now() - SERVER_STARTED_AT) / 1000),
    bootEpoch: sec.bootEpoch,
    selfDeviceId,
    paidEnabled: config.paidEnabled,
    budget: bSnap,
    providers: integrations.health(),
    selectedProvider: integrations.selected(installId),
    activeProvider: route('general', undefined, installId).name,
    failoverHistory: integrations.history().slice(-15),
    sync: { revision: syncSnap.revision, buckets: bucketCounts },
    security: { minEpoch: sec.minEpoch, revokedCount: sec.revokedCount },
    devices: sec.devices,
    usage: installUsage(installId),
  };
}
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function setupPage(code, live) {
  const body = live
    ? `<h1>Set up Alice on this computer</h1>
<p>Two steps, and she pairs with your iPhone by herself.</p>
<a class="btn" href="/pc/${esc(code)}/download">Download Alice for Windows</a>
<ol><li>Open the file when it finishes downloading.</li>
<li>If Windows asks to confirm the publisher, verify the installer came from your Alice server before running it.</li></ol>
<p class="dim">Alice installs, pairs with your iPhone and appears in the corner of your screen. This link works once and expires in one hour.</p>`
    : `<h1>This setup link has expired</h1><p>Open Alice on your iPhone, go to Settings → Desktop Alice and tap <b>Set up on a computer</b> for a new link.</p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Alice for Windows</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05060F;color:#ECE8FF;font:16px/1.5 system-ui,"Segoe UI",sans-serif}
main{max-width:520px;padding:32px}h1{font-size:28px;margin:0 0 8px}.btn{display:inline-block;margin:18px 0;padding:14px 22px;border-radius:14px;background:linear-gradient(135deg,#8C5BEA,#B07AFF);color:#fff;text-decoration:none;font-weight:600}
.dim{color:#A9A3C9;font-size:14px}li{margin:6px 0}</style></head><body><main>${body}</main></body></html>`;
}

/** Strict desktop CSP: no 'unsafe-inline' scripts or styles — all code/styles served as same-origin static files. */
export const DESKTOP_PAGE_CSP = "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self'; media-src data:; img-src data:; connect-src 'self' wss://api.openai.com; frame-ancestors 'none'";

const PROVIDERS = { gemini, openai, anthropic, ollama };
const budget = createBudgetStore(config.budgetFile || config.dbFile);
const syncStore = createSyncStore(config.syncFile || config.dbFile);
const fileRelay = createFileRelay();
const handleOta = createOta({ githubToken: config.githubToken });
const providerFor = (name) => (config.mock ? mock : PROVIDERS[name]);
const hasKey = (name) => config.mock || (name === 'ollama' ? config.ollamaEnabled : !!config.keys[name]);
const supportsCapability = (name, capability) => {
  if (!capability) return true;
  const p = providerFor(name);
  return typeof p?.[capability] === 'function';
};
const integrations = createIntegrationRuntime({ providerNames: Object.keys(PROVIDERS), hasProvider: hasKey });
const taskContinuity = createTaskContinuityStore();
const repairIntegrations = createRepairIntegrationRuntime();

export const isAccountProblem = (e) => [402, 429].includes(e?.status) || /credit|quota|billing|RESOURCE_EXHAUSTED|insufficient/i.test(String(e?.message ?? ''));
export { classifyProviderFailure, isRetryableProviderFailure };

async function withFailover(name, fn, operation = 'request', requiredCapability = null) {
  const choices = integrations.candidates(name).filter((c) => supportsCapability(c, requiredCapability));
  let firstError;
  for (let i = 0; i < choices.length; i++) {
    const candidate = choices[i];
    try {
      const result = await fn(providerFor(candidate), candidate);
      integrations.recordSuccess(candidate);
      if (candidate !== name) integrations.recordFailover(name, candidate, classifyProviderFailure(firstError), operation);
      return { r: result, name: candidate };
    } catch (e) {
      const category = integrations.recordFailure(candidate, e, operation);
      firstError ??= e;
      const next = choices[i + 1];
      if (!next || !isRetryableProviderFailure(e)) throw e;
      console.error(new Date().toISOString(), 'AI_FAILOVER', JSON.stringify({ from: candidate, to: next, category, operation: String(operation).slice(0, 40) }));
    }
  }
  throw firstError ?? new Error('No AI provider supporting this operation is configured.');
}

const reports = createReportStore();
const repairSessions = createRepairSessions();
const autoReport = createAutoReports(reports);

export function route(mode, override, installId) {
  const supported = (n) => typeof n === 'string' && Object.hasOwn(PROVIDERS, n);
  const configured = Object.hasOwn(config.routes, mode) ? config.routes[mode] : config.routes.default;
  const selected = integrations.selected(installId);
  let name = config.allowProviderOverride && supported(override) ? override : selected && supported(selected) ? selected : supported(configured) ? configured : 'gemini';
  if (!hasKey(name)) name = Object.keys(PROVIDERS).find(hasKey) ?? name;
  const tier = mode !== 'isolated' && config.researchModes.includes(mode) ? 'research' : 'fast';
  return { name, model: config.models[name][tier], search: mode !== 'isolated' && config.searchModes.includes(mode), tier };
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const send = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(JSON.stringify(obj));
};

/** Extract the proxy-appended client IP rather than the client-spoofable leftmost X-Forwarded-For entry. */
function clientIp(req) {
  const remote = String(req.socket.remoteAddress ?? '').trim();
  const xff = String(req.headers['x-forwarded-for'] ?? '').trim();
  if (!xff || config.trustedProxyHops <= 0) return remote;
  const hops = xff.split(',').map((s) => s.trim()).filter(Boolean);
  if (!hops.length) return remote;
  const idx = Math.max(0, hops.length - config.trustedProxyHops);
  return hops[idx] || remote;
}

async function body(req, maxBytes = config.limits.defaultBodyBytes, timeoutMs = 15_000) {
  let size = 0;
  const chunks = [];
  let timer;
  const readPromise = (async () => {
    for await (const c of req) {
      size += c.length;
      if (size > maxBytes) throw Object.assign(new Error('Request too large'), { status: 413 });
      chunks.push(c);
    }
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected a JSON object');
      return parsed;
    } catch {
      throw Object.assign(new Error('Invalid JSON'), { status: 400 });
    }
  })();
  try {
    return await Promise.race([
      readPromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          req.destroy();
          reject(Object.assign(new Error('Request body timed out'), { status: 408 }));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function withToday(system, search, tz, providerName = 'gemini') {
  let today;
  try { today = new Date().toLocaleString('en-US', { timeZone: tz || 'America/New_York', dateStyle: 'full', timeStyle: 'short' }); } catch { today = new Date().toUTCString(); }
  const lines = [`Today is ${today}.`];
  if (search) {
    const toolName = providerName === 'gemini' ? 'Google Search' : 'web search';
    lines.push(`For news, sports, scores, prices, weather, people in the news, releases or anything that may have happened or changed recently, ALWAYS use ${toolName} before answering, and answer from what you find. If search fails or sources are unavailable, disclose that rather than inventing current facts.`);
  }
  return lines.join(' ') + '\n\n' + (system || '');
}

const AUDIO_TYPES = ['audio/wav', 'audio/m4a', 'audio/aac', 'audio/mp3', 'audio/mpeg', 'audio/ogg'];
const FILE_TYPES = ['application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/html', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'];
const clean = (s, max) => (typeof s === 'string' ? s.slice(0, max) : '');

export const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const ip = clientIp(req);
  let continuityKey = null;
  let continuitySettled = false;
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, {
        ok: true,
        providers: Object.keys(PROVIDERS).filter(hasKey),
        integrations: integrations.health(),
        mock: config.mock,
        photoReview: true,
        version: { sha: /^[a-f0-9]{40}$/.test(process.env.RAILWAY_GIT_COMMIT_SHA ?? '') ? process.env.RAILWAY_GIT_COMMIT_SHA : null },
      });
    }

    if (url.pathname.startsWith('/ota/') && await handleOta(req, res, url)) return;
    if (handleGateway(req, url, (code, data) => send(res, code, data))) return;

    // Desktop Alice page and static assets (strict CSP, zero inline scripts/styles).
    if (req.method === 'GET' && (url.pathname === '/desktop' || url.pathname === '/desktop/')) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': DESKTOP_PAGE_CSP,
        ...SECURITY_HEADERS,
      });
      return res.end(desktopPage());
    }
    if (req.method === 'GET' && url.pathname === '/desktop/version') return send(res, 200, { version: desktopPageVersion() });
    if (req.method === 'GET' && url.pathname === '/desktop/app.js') {
      const js = desktopAppJs();
      if (!js) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      return res.end(js);
    }
    if (req.method === 'GET' && url.pathname === '/desktop/app.css') {
      const css = desktopAppCss();
      if (!css) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      return res.end(css);
    }
    if (req.method === 'GET' && url.pathname === '/desktop/formfill.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      return res.end(desktopFormFill());
    }
    if (req.method === 'GET' && url.pathname === '/desktop/audio-input-worklet.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      return res.end(desktopAudioInputWorklet());
    }
    if (req.method === 'GET' && url.pathname === '/desktop/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      return res.end(JSON.stringify({ name: 'Alice', short_name: 'Alice', start_url: '/desktop', display: 'standalone', background_color: '#05060F', theme_color: '#05060F' }));
    }

    // Two-click computer setup (rate-limited against code probing).
    if (req.method === 'GET' && /^\/pc\/[A-Za-z0-9]{8}\/?$/.test(url.pathname)) {
      if (!take('pccode:' + ip, 120)) return send(res, 429, { error: 'Too many setup page checks.' });
      const code = url.pathname.split('/')[2].toUpperCase();
      res.writeHead(setupLive(code) ? 200 : 410, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        ...SECURITY_HEADERS,
      });
      return res.end(setupPage(code, setupLive(code)));
    }
    // Authenticated private-repo-safe Windows updater proxy (allowlisted to the 3 electron-updater artifacts only).
    if (req.method === 'GET' && url.pathname.startsWith('/pc/update/')) {
      const asset = url.pathname.slice('/pc/update/'.length);
      if (!DESKTOP_UPDATE_ASSETS.has(asset)) return send(res, 404, { error: 'Unknown update asset.' });
      const caller = verifyToken(req.headers.authorization) || verifyDesktopTokenInfo(req.headers.authorization)?.installId || null;
      if (!caller) return send(res, 401, { error: 'Authentication required for desktop updates.' });
      if (!take('pcupd:' + caller, 120)) return send(res, 429, { error: 'Too many update checks today.' });
      let up = null;
      try { up = await fetchDesktopReleaseAsset(asset); } catch { up = null; }
      if (!up) return send(res, 502, { error: 'Update asset unavailable right now.' });
      res.writeHead(200, {
        'Content-Type': asset.endsWith('.yml') ? 'text/yaml; charset=utf-8' : 'application/octet-stream',
        ...(up.headers.get('content-length') ? { 'Content-Length': up.headers.get('content-length') } : {}),
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      });
      const { Readable } = await import('node:stream');
      Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
      return;
    }

    if (req.method === 'GET' && /^\/pc\/[A-Za-z0-9]{8}\/download$/.test(url.pathname)) {
      const code = url.pathname.split('/')[2].toUpperCase();
      if (!setupLive(code)) return send(res, 410, { error: 'This setup link has expired. Make a new one in Alice on your iPhone.' });
      if (!take('pcdl:' + ip, 10)) return send(res, 429, { error: 'Too many downloads from this network today.' });
      let up = null;
      try { up = await fetchDesktopReleaseAsset('Alice-Setup.exe'); } catch { up = null; }
      if (!up?.ok || !up.body) return send(res, 502, { error: 'The installer is not available right now. Try again in a minute.' });
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="Alice-Setup-${code}.exe"`,
        ...(up.headers.get('content-length') ? { 'Content-Length': up.headers.get('content-length') } : {}),
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      });
      const { Readable } = await import('node:stream');
      Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
      return;
    }
    if (url.pathname === '/desktop/setup/claim' && req.method === 'POST') {
      if (!take('dsetup:' + ip, 30)) return send(res, 429, { error: 'Too many attempts.' });
      const b = await body(req);
      const code = String(b.code ?? '').toUpperCase();
      const token = validSetupCode(code) ? claimSetup(code) : null;
      return token ? send(res, 200, { token }) : send(res, 404, { error: 'That setup link has expired or was already used.' });
    }
    if (url.pathname === '/desktop/pair' && req.method === 'POST') {
      if (!config.secret) return send(res, 503, { error: 'Server is not configured.' });
      if (!take('dpair:' + ip, 60)) return send(res, 429, { error: 'Too many pairing codes from this network today.' });
      const p = startPairing();
      return p ? send(res, 200, p) : send(res, 503, { error: 'Pairing is busy. Try again shortly.' });
    }
    if (url.pathname.startsWith('/desktop/pair/') && req.method === 'GET') {
      if (!take('dpair-poll:' + ip, 600)) return send(res, 429, { error: 'Too many pairing checks.' });
      let pairId;
      try { pairId = decodeURIComponent(url.pathname.slice('/desktop/pair/'.length)); }
      catch { return send(res, 400, { error: 'Invalid pairing identifier.' }); }
      const r = pairingResult(pairId);
      return r.status === 'paired' ? send(res, 200, { token: r.token }) : send(res, 202, { state: r.status });
    }

    // Desktop-authenticated endpoints (per-device token with epoch revocation).
    const desktopAuth = verifyDesktopTokenInfo(req.headers.authorization);
    if (url.pathname === '/desktop/tasks' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('dtasks:' + desktopAuth.installId, 3000)) return send(res, 429, { error: 'Too many updates.' });
      const b = await body(req);
      return send(res, 200, setDesktopTasks(desktopAuth.installId, b.tasks));
    }
    if (url.pathname === '/desktop/context' && req.method === 'GET') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      const c = phoneContext(desktopAuth.installId);
      return send(res, 200, c ? { text: c.text, at: c.at } : { text: '', at: null });
    }
    if (url.pathname === '/desktop/diagnostics' && req.method === 'GET') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('ddiag:' + desktopAuth.installId, 120)) return send(res, 429, { error: 'Diagnostic read limit reached.' });
      return send(res, 200, desktopDiagnostics(desktopAuth.installId.slice(0, 8), url.searchParams.get('hours'), url.searchParams.get('limit')));
    }
    if (url.pathname === '/desktop/back' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('dback:' + desktopAuth.installId, 300)) return send(res, 429, { error: 'Too many throws today.' });
      return send(res, 200, backToPhone(desktopAuth.installId, await body(req)));
    }
    if (url.pathname === '/desktop/active' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('dactive:' + desktopAuth.installId, 2000)) return send(res, 429, { error: 'Too many changes today.' });
      return send(res, 200, claimAlice(desktopAuth.installId, (await body(req)).device === 'phone' ? 'phone' : 'desktop'));
    }
    if (url.pathname === '/desktop/events' && req.method === 'GET') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      const after = url.searchParams.get('after');
      const clientEpoch = clean(url.searchParams.get('epoch'), 32);
      return waitForEvents(desktopAuth.installId, after === null || after === '' ? null : Number(after), res, clientEpoch);
    }
    if (url.pathname === '/desktop/stream' && req.method === 'GET') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      const after = url.searchParams.get('after');
      return streamEvents(desktopAuth.installId, res, after === null || after === '' ? null : Number(after));
    }
    if (url.pathname === '/desktop/command-result' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      return send(res, 200, postRemoteCommandResult(desktopAuth.installId, await body(req, config.limits.mediaBodyBytes)));
    }
    if (url.pathname === '/desktop/dashboard' && req.method === 'GET') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      return send(res, 200, buildOwnerDashboard(desktopAuth.installId, desktopAuth.deviceId));
    }
    if (url.pathname === '/desktop/devices/revoke' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      const b = await body(req).catch(() => ({}));
      const targetId = b?.all ? '' : clean(b?.deviceId, 40);
      return send(res, 200, revokeDesktopDevice(desktopAuth.installId, Date.now(), targetId));
    }
    if (url.pathname === '/desktop/heartbeat' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      return send(res, 200, recordDesktopHeartbeat(desktopAuth.installId, await body(req), Date.now(), desktopAuth.deviceId));
    }
    if (url.pathname === '/desktop/files/respond' && req.method === 'POST') {
      if (!desktopAuth) return send(res, 401, { error: 'This computer is not paired.' });
      const b = await body(req, config.limits.maxBodyBytes, 60_000);
      const r = fileRelay.completeRequest(desktopAuth.installId, b.reqId, b.result);
      return r.ok ? send(res, 200, r) : send(res, 400, { error: r.error });
    }

    if (req.method === 'POST' && url.pathname === '/v1/register') {
      if (!config.secret) return send(res, 503, { error: 'Server is not configured (SERVER_SECRET missing).' });
      if (!take('reg:' + ip, config.limits.registrationsPerIpPerDay)) return send(res, 429, { error: 'Too many new installs from this network today.' });
      const b = await body(req);
      const reg = registerInstall(clean(b.installId, 64), req.headers.authorization);
      if (!reg.ok) return send(res, reg.status, { error: reg.error });
      return send(res, 200, { installId: reg.installId, token: reg.token });
    }

    // The repair workflow's model calls: forwarded to OpenAI with the server's key (guarded by paidEnabled, budget, and timeout).
    if (req.method === 'POST' && url.pathname === '/v1/owner/openai/responses') {
      if (!config.paidEnabled) return send(res, 503, { error: 'Paid AI is paused by the server operator.' });
      if (!repairSessions.use(req.headers.authorization)) return send(res, 403, { error: 'Repair session required.' });
      if (!process.env.OPENAI_API_KEY) return send(res, 503, { error: 'OpenAI is not configured on the server.' });
      const raw = await new Promise((ok, fail) => {
        const parts = []; let n = 0;
        const t = setTimeout(() => { req.destroy(); fail(Object.assign(new Error('Request body timed out'), { status: 408 })); }, 30_000);
        req.on('data', (c) => { n += c.length; if (n > 20_000_000) { clearTimeout(t); fail(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); } else parts.push(c); });
        req.on('end', () => { clearTimeout(t); ok(Buffer.concat(parts)); });
        req.on('error', (e) => { clearTimeout(t); fail(e); });
      });
      const up = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        signal: AbortSignal.timeout(120_000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, ...(req.headers.accept ? { Accept: String(req.headers.accept) } : {}) },
        body: raw,
      });
      budget.record('owner-repair', { provider: 'openai', model: 'codex-repair', device: 'github-actions', agent: 'self-repair', project: 'self-repair', inTokens: 0, outTokens: 0, costUsd: config.fallbackCosts.ownerRepairCallUsd });
      res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-cache' });
      if (!up.body) return res.end();
      for await (const chunk of up.body) res.write(chunk);
      return res.end();
    }

    // Alice's own repair workflow proves itself with GitHub OIDC bound to the exact workflow file on main.
    if (url.pathname.startsWith('/v1/owner/reports')) {
      if (process.env.CODEX_REPAIR_ENABLED !== 'true' && !config.mock) {
        return send(res, 403, { error: 'Automated Codex repair bridge is disabled (set CODEX_REPAIR_ENABLED=true).' });
      }
      const isSession = req.method === 'POST' && url.pathname === '/v1/owner/reports/session';
      const who = await verifyGithubOidc(req.headers.authorization, {
        repository: 'robertrichards45/sentinel-ai',
        audience: 'alice-server',
        jobWorkflowRef: REPAIR_WORKFLOW_REF,
        replayGuard: isSession,
      }).catch(() => null);
      if (!who) return send(res, 403, { error: 'Repository workflow identity required.' });
      if (!take('owner-reports', 500)) return send(res, 429, { error: 'Report request limit reached.' });
      repairIntegrations.recordSuccess('codex');
      if (isSession) {
        const sess = repairSessions.issue();
        return sess ? send(res, 200, sess) : send(res, 429, { error: 'Repair session limit reached for today.' });
      }
      if (req.method === 'GET' && url.pathname === '/v1/owner/reports') {
        const hours = Math.min(168, Math.max(0, Number(url.searchParams.get('minAgeHours') ?? 0) || 0));
        return send(res, 200, { durable: reports.durable, reports: reports.open(hours * 3600_000) });
      }
      if (req.method === 'POST' && url.pathname === '/v1/owner/reports/mark') {
        const b = await body(req);
        const r = reports.mark(clean(b.id, 40), clean(b.status, 20), clean(b.by, 40) || 'alice-self-repair', clean(b.note, 500));
        return r ? send(res, 200, r) : send(res, 400, { error: 'Unknown report or status.' });
      }
      return send(res, 404, { error: 'Unknown report operation.' });
    }

    // Owner development is isolated from ordinary install authentication.
    if (url.pathname.startsWith('/v1/owner/development/')) {
      if (!ownerAuthorized(req.headers.authorization)) return send(res, 403, { error: 'Owner authorization required.' });
      if (!take('owner-development', 120)) return send(res, 429, { error: 'Owner development request limit reached.' });
      const queue = developmentQueue(process.env.ALICE_DEVELOPMENT_QUEUE_FILE);
      if (!queue) return send(res, 503, { error: 'Durable development queue is not configured.' });
      if (req.method === 'GET' && url.pathname === '/v1/owner/development/status') return send(res, 200, { ...queue.snapshot(), dispatchEnabled: false });
      if (req.method === 'POST' && url.pathname === '/v1/owner/development/propose') {
        const b = await body(req); const result = queue.propose(b.proposals);
        return result ? send(res, 200, result) : send(res, 400, { error: 'Invalid proposal or missing acceptance criteria.' });
      }
      if (req.method === 'POST' && url.pathname === '/v1/owner/development/approve') {
        const b = await body(req); const result = queue.approve(b.revision, b.selection);
        return result ? send(res, 202, result) : send(res, 409, { error: 'Invalid selection or stale proposal list. Review current proposals.' });
      }
      return send(res, 404, { error: 'Unknown development operation.' });
    }

    // Everything below needs a valid install token (phone) or paired desktop token.
    const phoneId = verifyToken(req.headers.authorization);
    const desktopId = phoneId ? null : desktopAuth?.installId ?? null;
    const installId = phoneId ?? desktopId;
    if (!installId) return send(res, 401, { error: 'Not signed in. Reopen the app.' });
    if (desktopId && !((req.method === 'POST' && ['/v1/respond', '/v1/speak', '/v1/transcribe', '/v1/live', '/v1/sync'].includes(url.pathname)) || (req.method === 'GET' && ['/v1/sync', '/v1/budget'].includes(url.pathname)))) {
      return send(res, 403, { error: 'Not available on a paired computer.' });
    }

    if (req.method === 'GET' && url.pathname === '/v1/owner/dashboard') {
      return send(res, 200, buildOwnerDashboard(installId, desktopAuth?.deviceId ?? null));
    }
    if (req.method === 'GET' && url.pathname === '/v1/integrations') {
      return send(res, 200, { services: integrationCatalog, providers: integrations.health(), selectedProvider: integrations.selected(installId), activeProvider: route('general', undefined, installId).name, failoverHistory: integrations.history(), usage: usageSnapshot() });
    }
    if (req.method === 'POST' && url.pathname === '/v1/integrations/select') {
      const b = await body(req);
      if (!integrations.select(installId, clean(b.provider, 32))) return send(res, 400, { error: 'That provider is not configured on this Alice server.' });
      return send(res, 200, { ok: true, selectedProvider: integrations.selected(installId) });
    }
    if (url.pathname === '/v1/repair/integration') {
      if (req.method === 'GET') return send(res, 200, repairIntegrations.snapshot(installId));
      if (req.method === 'POST') {
        const b = await body(req); const provider = clean(b.provider, 20); const action = clean(b.action, 20);
        if (action === 'select') return repairIntegrations.select(installId, provider) ? send(res, 200, repairIntegrations.snapshot(installId)) : send(res, 400, { error: 'Choose auto, codex or claude.' });
        if (action === 'connect') { const result = repairIntegrations.connect(provider); return send(res, result.ok ? 200 : 409, result); }
        if (action === 'reconnect') { const result = repairIntegrations.reconnect(provider); return send(res, result.ok ? 200 : 409, result); }
        if (action === 'disconnect') return send(res, 200, repairIntegrations.disconnect(installId, provider));
        if (action === 'test') { const result = repairIntegrations.test(provider); return send(res, result.ok ? 200 : 409, result); }
      }
      return send(res, 404, { error: 'Unknown repair integration operation.' });
    }

    if (req.method === 'POST' && url.pathname === '/v1/desktop/task') {
      if (!take('dtask:' + installId, 60)) return send(res, 429, { error: 'Too many computer jobs today.' });
      const b = await body(req);
      const r = sendTaskToDesktop(installId, b.goal, Date.now(), clean(b.targetDeviceId, 40));
      return r.ok ? send(res, 200, r) : send(res, 409, { error: r.error });
    }
    if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/v1/desktop/tasks') return send(res, 200, desktopTasks(installId));
    if (req.method === 'POST' && url.pathname === '/v1/desktop/context') {
      if (!take('dctx:' + installId, 400)) return send(res, 429, { error: 'Too many updates today.' });
      const b = await body(req);
      return send(res, 200, { stored: setPhoneContext(installId, b.text) });
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/setup') {
      if (!config.secret) return send(res, 503, { error: 'Server is not configured.' });
      if (!take('dsetuplink:' + installId, 20)) return send(res, 429, { error: 'Too many setup links today.' });
      const s = startSetup(installId);
      return s ? send(res, 200, { path: s.path, expiresAt: s.expiresAt }) : send(res, 503, { error: 'Busy. Try again shortly.' });
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/claim') {
      if (!take('dclaim:' + installId, 20)) return send(res, 429, { error: 'Too many pairing attempts today.' });
      const b = await body(req);
      return claimPairing(b.code, installId) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'That code didn’t match. Check the code on your computer; codes last 10 minutes.' });
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/throw') {
      if (!take('dthrow:' + installId, 300)) return send(res, 429, { error: 'Too many throws today.' });
      return send(res, 200, throwToDesktop(installId, await body(req)));
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/status') return send(res, 200, desktopStatus(installId));
    if (req.method === 'POST' && url.pathname === '/v1/desktop/active') {
      if (!take('dactive:' + installId, 2000)) return send(res, 429, { error: 'Too many changes today.' });
      return send(res, 200, claimAlice(installId, (await body(req)).device === 'desktop' ? 'desktop' : 'phone'));
    }
    if (req.method === 'GET' && url.pathname === '/v1/desktop/devices') {
      return send(res, 200, { devices: listDesktopDevices(installId) });
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/revoke') {
      const b = await body(req).catch(() => ({}));
      return send(res, 200, revokeDesktopDevice(installId, Date.now(), clean(b?.deviceId, 40)));
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/command') {
      if (!take('dcmd:' + installId, 120)) return send(res, 429, { error: 'Too many remote commands today.' });
      const b = await body(req);
      const r = sendRemoteCommand(installId, b.command, Date.now(), b.path, clean(b.targetDeviceId, 40));
      return r.ok ? send(res, 200, r) : send(res, 400, { error: r.error });
    }
    if (req.method === 'GET' && url.pathname === '/v1/desktop/command-result') {
      const cmdId = url.searchParams.get('cmdId');
      const r = getRemoteCommandResult(installId, cmdId);
      return r ? send(res, 200, { ready: true, ...r }) : send(res, 200, { ready: false });
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/files/request') {
      if (!take('dfiles:' + installId, 300)) return send(res, 429, { error: 'Too many file requests today.' });
      const b = await body(req, config.limits.maxBodyBytes, 60_000);
      const cr = fileRelay.createRequest(installId, b.op, b);
      if (!cr.ok) return send(res, 400, { error: cr.error });
      const q = queueDesktopEvent(installId, {
        kind: 'file_op',
        reqId: cr.reqId,
        op: b.op,
        path: clean(b.path, 500),
        query: clean(b.query, 120),
        goal: clean(b.goal, 600),
        ...(b.op === 'upload' ? { base64: b.base64 } : {}),
        conflictPolicy: clean(b.conflictPolicy, 20),
      });
      if (!q.ok) {
        fileRelay.cancelRequest(cr.reqId);
        return send(res, 409, { error: q.error });
      }
      return send(res, 200, { reqId: cr.reqId, delivered: q.delivered, online: q.online });
    }
    if (req.method === 'GET' && url.pathname === '/v1/desktop/files/result') {
      const reqId = url.searchParams.get('reqId');
      const r = fileRelay.consumeResult(installId, reqId);
      if (!r.found) return send(res, 404, { error: 'Transfer request not found or expired.' });
      return send(res, 200, r);
    }
    if (req.method === 'GET' && url.pathname === '/v1/sync') {
      const since = Number(url.searchParams.get('since') ?? 0);
      const bucketsParam = url.searchParams.get('buckets');
      const filter = bucketsParam ? bucketsParam.split(',').map((x) => x.trim()).filter(Boolean) : null;
      return send(res, 200, syncStore.pull(installId, Number.isFinite(since) ? since : 0, filter));
    }
    if (req.method === 'POST' && url.pathname === '/v1/sync') {
      if (!take('sync:' + installId, 600)) return send(res, 429, { error: 'Sync limit reached for today.' });
      const resSync = syncStore.push(installId, await body(req, config.limits.mediaBodyBytes), desktopId ? 'desktop' : 'phone');
      return send(res, resSync.conflict ? 409 : 200, resSync);
    }
    if (req.method === 'GET' && url.pathname === '/v1/budget') {
      return send(res, 200, budget.summarize(installId));
    }
    if (req.method === 'POST' && url.pathname === '/v1/budget') {
      return send(res, 200, budget.setLimits(installId, await body(req)));
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/inbox') {
      if (!take('dinbox:' + installId, 30000)) return send(res, 429, { error: 'Too many checks today.' });
      const b = await body(req);
      return send(res, 200, phoneInbox(installId, b.after === undefined || b.after === null ? null : Number(b.after)));
    }

    if (req.method === 'GET' && url.pathname === '/v1/status') {
      return send(res, 200, { usage: usageSnapshot(), routes: config.routes, models: config.models, search: config.searchModes, voices: config.voices, defaultVoice: config.defaultVoice, providers: Object.keys(PROVIDERS).filter(hasKey), integrations: integrations.health(), failoverHistory: integrations.history() });
    }

    if (req.method === 'POST' && url.pathname === '/v1/usage') {
      if (!take('usage-query:' + installId, 120)) return send(res, 429, { error: 'Usage refresh limit reached for today.' });
      return send(res, 200, installUsage(installId));
    }

    // Problem reports: restricted to owner installs when ALICE_OWNER_INSTALL_IDS is configured.
    if (req.method === 'POST' && url.pathname === '/v1/report') {
      if (config.ownerInstallIds.size > 0 && !config.ownerInstallIds.has(installId)) {
        return send(res, 403, { error: 'Only authorized owner installations may submit repair reports.' });
      }
      if (!take('report:' + installId, 50)) return send(res, 429, { error: 'Report limit reached for today.' });
      const b = await body(req);
      const text = clean(b.text, 1000).trim();
      if (!text) return send(res, 400, { error: 'Describe the problem.' });
      const requestedProvider = ['auto', 'codex', 'claude'].includes(b.provider) ? b.provider : 'auto';
      const rec = reports.add({ kind: b.kind === 'feature' ? 'feature' : 'problem', text, area: clean(b.area, 40) || 'general', app: clean(b.app, 40), device: desktopId ? 'desktop' : 'phone', provider: requestedProvider });
      console.log('ALICE_REPORT ' + JSON.stringify(rec));
      return send(res, 200, { ok: true, id: rec.id, deduped: rec.deduped === true });
    }
    if (req.method === 'GET' && url.pathname === '/v1/report') {
      const r = reports.get(clean(url.searchParams.get('id'), 40));
      return r ? send(res, 200, { id: r.id, status: r.status, by: r.by ?? '', note: r.note ?? '', kind: r.kind, provider: r.provider ?? 'auto' }) : send(res, 404, { error: 'No such report.' });
    }

    // Diagnostic diary from the app: sanitized event names + numbers only.
    if (req.method === 'POST' && url.pathname === '/v1/diag') {
      if (!take('d:' + installId, 400)) return send(res, 429, { error: 'Diagnostics limit reached for today.' });
      const b = await body(req);
      const events = Array.isArray(b.events) ? b.events.slice(0, 200) : [];
      const allowAutoReport = config.ownerInstallIds.size === 0 || config.ownerInstallIds.has(installId);
      let accepted = 0;
      for (const e of events) {
        const safe = diagnosticSummary(e);
        if (!safe) continue;
        recordDiag(installId.slice(0, 8), safe);
        console.log('DIAG ' + JSON.stringify(safe));
        accepted++;
        if (allowAutoReport) {
          const filed = autoReport(installId, safe);
          if (filed) console.log('ALICE_REPORT ' + JSON.stringify(filed));
        }
      }
      return send(res, 200, { ok: true, n: accepted });
    }

    if (req.method === 'POST' && url.pathname === '/v1/read') {
      if (!take('r:' + installId, 100)) return send(res, 429, { error: 'Reading limit reached for today.' });
      const b = await body(req);
      try { return send(res, 200, await readPage(clean(b.url, 2000))); }
      catch (e) { return send(res, e.status ?? 502, { error: e.message }); }
    }

    if (req.method === 'POST' && url.pathname === '/v1/places') {
      if (!take('p:' + installId, 200)) return send(res, 429, { error: 'Place search limit reached for today.' });
      const b = await body(req);
      const q = clean(b.q, 120).trim();
      if (!q) return send(res, 400, { error: 'No place' });
      try { return send(res, 200, { places: await findPlaces(q, Number(b.lat), Number(b.lon)) }); }
      catch (e) { return send(res, e.status ?? 502, { error: e.message }); }
    }

    if (req.method === 'POST' && ['/v1/live', '/v1/speak', '/v1/respond', '/v1/transcribe'].includes(url.pathname) && !config.paidEnabled) {
      return send(res, 503, { error: 'Paid AI is paused by the server operator.' });
    }

    // Real-time voice: now enforced by budget caps + emergencyStop + retryable failover!
    if (req.method === 'POST' && url.pathname === '/v1/live') {
      if (!config.mock && !config.keys.gemini && !config.keys.openai) return send(res, 503, { error: 'Real-time voice needs an AI key on the server.' });
      const lb = await body(req);
      const liveGate = budget.checkAllowed(installId, clean(lb.project, 60) || 'live', Date.now(), config.fallbackCosts.liveSessionUsd);
      if (!liveGate.ok) return send(res, 429, { error: liveGate.reason });
      if (!takeTogether([['global-live', config.limits.globalPerDay], ['l:' + installId, config.live.perInstallPerDay]])) {
        return send(res, 429, { error: 'Conversation limit reached for today.' });
      }
      const geminiLive = async () => {
        const t = await (config.mock ? mock : gemini).liveToken({ unlocked: lb?.locked !== true });
        const base = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage';
        const endpoints = [t.version, t.version === 'v1beta' ? 'v1alpha' : 'v1beta'].map((v) => `${base}.${v}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(t.token)}`);
        return { provider: 'gemini', ...t, endpoints };
      };
      const want = lb?.provider === 'gemini' || lb?.provider === 'openai' ? lb.provider : config.liveProvider;
      let out;
      if (config.mock || want === 'gemini' || !config.keys.openai) {
        out = await geminiLive();
      } else {
        try { out = await openai.liveToken(); }
        catch (e) {
          if (config.keys.gemini && isRetryableProviderFailure(e)) out = await geminiLive();
          else throw e;
        }
      }
      budget.record(installId, {
        provider: out.provider || want,
        model: out.model || 'live',
        device: desktopId ? 'desktop' : 'phone',
        agent: 'live',
        project: clean(lb.project, 60) || 'live',
        inTokens: 0,
        outTokens: 0,
        costUsd: config.fallbackCosts.liveSessionUsd,
      });
      return send(res, 200, out);
    }

    // TTS: now enforced by budget caps + emergencyStop + capability-filtered failover!
    if (req.method === 'POST' && url.pathname === '/v1/speak') {
      if (!config.mock && !config.keys.gemini && !config.keys.openai) return send(res, 503, { error: 'Natural voice needs a Gemini or OpenAI key on the server.' });
      const b = await body(req);
      const text = clean(b.text, 3000).trim();
      if (!text) return send(res, 400, { error: 'No text' });
      const estSpeakUsd = +((Math.max(1, text.length) / 1000) * config.fallbackCosts.speakPer1kCharsUsd).toFixed(6);
      const speakGate = budget.checkAllowed(installId, clean(b.project, 60) || 'speech', Date.now(), estSpeakUsd);
      if (!speakGate.ok) return send(res, 429, { error: speakGate.reason });
      if (!takeTogether([['global-speech', config.limits.globalPerDay * 2], ['s:' + installId, config.limits.speechPerInstallPerDay]])) {
        return send(res, 429, { error: 'Voice limit reached for today.' });
      }
      const voice = config.voices.includes(b.voice) ? b.voice : config.defaultVoice;
      const t0 = Date.now();
      const first = config.mock ? 'gemini' : (config.speakProvider === 'openai' && config.keys.openai) || !config.keys.gemini ? 'openai' : 'gemini';
      const { r, name } = await withFailover(first, (p) => p.speak({ text, voice, style: clean(b.style, 200) || undefined }), 'speak', 'speak');
      budget.record(installId, {
        provider: name,
        model: r.model || 'tts',
        device: desktopId ? 'desktop' : 'phone',
        agent: 'speak',
        project: clean(b.project, 60) || 'speech',
        inTokens: text.length,
        outTokens: 0,
        costUsd: estSpeakUsd,
      });
      return send(res, 200, { audioBase64: r.audioBase64, mime: r.mime, voice, model: r.model, provider: name, ms: Date.now() - t0 });
    }

    const isAI = req.method === 'POST' && (url.pathname === '/v1/respond' || url.pathname === '/v1/transcribe');
    if (!isAI) return send(res, 404, { error: 'Not found' });
    const b = await body(req, config.limits.mediaBodyBytes, 30_000);
    const t0 = Date.now();

    if (url.pathname === '/v1/transcribe') {
      const mime = AUDIO_TYPES.includes(b.mime) ? b.mime : 'audio/m4a';
      if (!b.audioBase64) return send(res, 400, { error: 'No audio' });
      const tGate = budget.checkAllowed(installId, clean(b.project, 60) || 'transcribe', Date.now(), config.fallbackCosts.transcribeCallUsd);
      if (!tGate.ok) return send(res, 429, { error: tGate.reason });
      if (!takeTogether([['global', config.limits.globalPerDay], ['i:' + installId, config.limits.perInstallPerDay]])) {
        return send(res, 429, { error: "You have reached today's limit (AI or research requests). It resets at midnight UTC." });
      }
      let name = config.transcribeProvider;
      if (!hasKey(name) || !supportsCapability(name, 'transcribe')) {
        name = Object.keys(PROVIDERS).find((k) => hasKey(k) && supportsCapability(k, 'transcribe')) ?? name;
      }
      const { r, name: used } = await withFailover(name, (p) => p.transcribe({ audioBase64: b.audioBase64, mime, hint: clean(b.hint, 1500) || undefined }), 'transcribe', 'transcribe');
      budget.record(installId, {
        provider: used,
        model: r.model || 'transcribe',
        device: desktopId ? 'desktop' : 'phone',
        agent: 'transcribe',
        project: clean(b.project, 60) || 'transcribe',
        inTokens: 0,
        outTokens: 0,
        costUsd: config.fallbackCosts.transcribeCallUsd,
      });
      return send(res, 200, { text: r.text, provider: used, model: r.model, ms: Date.now() - t0 });
    }

    // /v1/respond: validate input & check budget BEFORE consuming quota or holding idempotency locks.
    const mode = clean(b.mode, 32) || 'general';
    const photos = b.photos;
    if (mode === 'photo_review' || photos !== undefined) {
      const valid = mode === 'photo_review' && Array.isArray(photos) && photos.length >= 1 && photos.length <= 4
        && photos.every((photo) => typeof photo === 'string' && photo.length <= 8_000_000 && photo.startsWith('/9j/') && photo.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(photo))
        && photos.reduce((total, photo) => total + photo.length, 0) <= 8_000_000;
      if (!valid || b.file || b.audio || b.imageBase64) return send(res, 400, { error: 'Send one to four JPEG photos, up to 8 MB total encoded, without other attachments.' });
    }

    const project = clean(b.project, 60) || 'general';
    const gate = budget.checkAllowed(installId, project);
    if (!gate.ok) return send(res, 429, { error: gate.reason });

    const requestKey = clean(req.headers['idempotency-key'], 120);
    if (/^[A-Za-z0-9._:-]{8,120}$/.test(requestKey)) {
      continuityKey = taskSignature({ installId, operation: 'respond', idempotencyKey: requestKey, text: clean(b.text, 200) });
      const claim = taskContinuity.begin(continuityKey);
      if (claim.state === 'completed') { continuityKey = null; return send(res, 200, claim.response); }
      if (claim.state === 'running') { continuityKey = null; return send(res, 409, { error: 'This response is already in progress. Reuse the same request result when it completes.' }); }
    }

    const limits = [['global', config.limits.globalPerDay], ['i:' + installId, config.limits.perInstallPerDay]];
    if (route(mode, b.provider, installId).tier === 'research') limits.push(['research:' + installId, config.researchDailyLimit]);
    if (!takeTogether(limits)) {
      return send(res, 429, { error: "You have reached today's limit (AI or research requests). It resets at midnight UTC." });
    }

    if (mode === 'isolated') {
      const safe = isolatedInput(b);
      for (const k of Object.keys(b)) delete b[k];
      Object.assign(b, safe);
    }
    const rt = route(mode, b.provider, installId);
    let audio = b.audio && typeof b.audio.base64 === 'string' && AUDIO_TYPES.includes(b.audio.mime) ? { mime: b.audio.mime, base64: b.audio.base64 } : undefined;
    let heard;
    if (audio && rt.name !== 'gemini') {
      let tname = config.transcribeProvider;
      if (!hasKey(tname) || !supportsCapability(tname, 'transcribe')) {
        tname = Object.keys(PROVIDERS).find((k) => hasKey(k) && supportsCapability(k, 'transcribe')) ?? rt.name;
      }
      const { r: tr, name: tUsed } = await withFailover(tname, (p) => p.transcribe({ audioBase64: audio.base64, mime: audio.mime }), 'transcribe', 'transcribe');
      heard = tr.text;
      budget.record(installId, { provider: tUsed, model: tr.model || 'transcribe', device: desktopId ? 'desktop' : 'phone', agent: 'pre-transcribe', project, inTokens: 0, outTokens: 0, costUsd: config.fallbackCosts.transcribeCallUsd });
      b.text = heard; audio = undefined;
    }
    const history = Array.isArray(b.history) ? b.history.slice(-24).map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', text: clean(h.text, 4000) })) : [];
    const baseArgs = {
      history,
      text: clean(b.text, 8000),
      imageBase64: typeof b.imageBase64 === 'string' ? b.imageBase64 : undefined,
      photos,
      search: mode !== 'photo_review' && rt.search,
      audio,
      file: b.file && typeof b.file.base64 === 'string' && FILE_TYPES.includes(b.file.mime) ? { mime: b.file.mime, base64: b.file.base64, name: clean(b.file.name, 120) || 'document' } : undefined,
    };
    const { r, name: used } = await withFailover(rt.name, async (p, n) => {
      const args = { ...baseArgs, system: withToday(clean(b.system, 20000), baseArgs.search, clean(b.tz, 60), n) };
      if (n !== rt.name && args.audio) {
        if (typeof p.transcribe === 'function') {
          heard = (await p.transcribe({ audioBase64: args.audio.base64, mime: args.audio.mime })).text;
        } else {
          const fallbackT = Object.keys(PROVIDERS).find((k) => hasKey(k) && supportsCapability(k, 'transcribe'));
          if (!fallbackT) throw Object.assign(new Error('No transcription provider available for failover.'), { status: 503 });
          heard = (await providerFor(fallbackT).transcribe({ audioBase64: args.audio.base64, mime: args.audio.mime })).text;
        }
        return p.respond({ ...args, model: config.models[n][rt.tier], text: heard, audio: undefined });
      }
      return p.respond({ ...args, model: config.models[n][rt.tier] });
    }, 'respond', 'respond');
    const model = config.models[used][rt.tier];
    const estimate = costUsd(model, r.usage);
    const budgetCost = budgetCostUsd(model, r.usage);
    recordAnswerUsage(installId, rt.tier, estimate);
    budget.record(installId, {
      provider: used,
      model,
      device: desktopId ? 'desktop' : clean(b.device, 40) || 'phone',
      agent: clean(b.agent, 40) || mode,
      project,
      inTokens: r.usage?.in ?? 0,
      outTokens: r.usage?.out ?? 0,
      costUsd: budgetCost,
    });
    const response = { text: r.text, heard, provider: used, model, tier: rt.tier, ms: Date.now() - t0, usage: r.usage, costUsd: estimate, sources: r.sources, ...(photos ? { photosReviewed: photos.length } : {}) };
    if (continuityKey) { taskContinuity.complete(continuityKey, response); continuitySettled = true; }
    return send(res, 200, response);
  } catch (e) {
    if (continuityKey && !continuitySettled) { taskContinuity.fail(continuityKey); continuitySettled = true; }
    const status = e.status && e.status >= 400 && e.status < 600 ? (e.status === 401 || e.status === 403 ? 502 : e.status) : 500;
    console.error(new Date().toISOString(), req.method, url.pathname, status, 'request-failed');
    if (status === 413) res.setHeader('Connection', 'close');
    return send(res, status, { error: String(e.message ?? 'Server error').slice(0, 300) });
  } finally {
    if (continuityKey && !continuitySettled) taskContinuity.fail(continuityKey);
  }
});

server.requestTimeout = 130_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 65_000;

export function start() {
  server.listen(config.port, () => console.log(`Alice server on :${config.port} providers=${Object.keys(PROVIDERS).filter(hasKey).join(',') || 'none'} mock=${config.mock}`));
  const shutdown = () => {
    closeDesktopConnections();
    server.close(() => { closeAllSqlite(); process.exit(0); });
    setTimeout(() => { closeAllSqlite(); process.exit(0); }, 5000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
