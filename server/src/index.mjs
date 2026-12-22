// Alice AI gateway. Plain Node (no dependencies).
//   GET  /health
//   POST /v1/register     {installId?}                          -> {installId, token}
//   POST /v1/transcribe   {audioBase64, mime}                   -> {text, provider, model, ms}
//   POST /v1/respond      {mode, system, history, text, imageBase64?, file?: {mime, base64, name}, audio?: {mime, base64}, provider?}
//                         audio = the user's spoken question (one round trip instead of transcribe + respond)
//                         -> {text, provider, model, ms, usage, costUsd, sources}
//   POST /v1/speak        {text, voice?, style?}                -> {audioBase64, mime, voice, model, ms}
//   POST /v1/live         -> {token, model, expiresAt, endpoints[]}  short-lived token for real-time voice
//   POST /v1/places       {q, lat, lon}                         -> {places: [{name, address, lat, lon}]}  nearest first
//   POST /v1/read         {url}                                 -> {title, text}  readable text of a public web page
//   GET  /v1/status       (token) -> today's usage + routing (no secrets)
//   GET  /ota/manifest    Expo Updates protocol: newest code update for the phone's runtime (see ota.mjs)
//   /desktop, /desktop/*, /v1/desktop/*   Desktop Alice: throw Alice from the iPhone onto a computer (see desktop.mjs)
import { createReportStore } from './reportStore.mjs';
import { verifyGithubOidc } from './githubOidc.mjs';
import { createRepairSessions } from './repairSessions.mjs';
import { createAutoReports } from './autoReports.mjs';
import { createServer } from 'node:http';
import {ownerAuthorized} from './ownerDevelopment.mjs';
import {developmentQueue} from './developmentQueue.mjs';
import {isolatedInput} from './isolated.mjs';
import {diagnosticSummary} from './diagnostic.mjs';
import { handleGateway, recordDiag, desktopDiagnostics } from './gateway.mjs';
import { config, costUsd } from './config.mjs';
import { issueToken, verifyToken, take,takeTogether, usageSnapshot,recordAnswerUsage,installUsage } from './auth.mjs';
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

const DESKTOP_INSTALLER_URL = 'https://github.com/robertrichards45/sentinel-ai/releases/download/alice-desktop-latest/Alice-Setup.exe';
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function setupPage(code, live) {
  const body = live
    ? `<h1>Set up Alice on this computer</h1>
<p>Two steps, and she pairs with your iPhone by herself.</p>
<a class="btn" href="/pc/${esc(code)}/download">Download Alice for Windows</a>
<ol><li>Open the file when it finishes downloading.</li>
<li>If Windows shows a blue “Windows protected your PC” box, choose <b>More info</b>, then <b>Run anyway</b>. (Alice isn’t signed with a paid certificate yet.)</li></ol>
<p class="dim">Alice installs, pairs with your iPhone and appears in the corner of your screen. After this she updates herself. This link works once and for one hour.</p>`
    : `<h1>This setup link has expired</h1><p>Open Alice on your iPhone, go to Settings → Desktop Alice and tap <b>Set up on a computer</b> for a new link.</p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Alice for Windows</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05060F;color:#ECE8FF;font:16px/1.5 system-ui,"Segoe UI",sans-serif}
main{max-width:520px;padding:32px}h1{font-size:28px;margin:0 0 8px}.btn{display:inline-block;margin:18px 0;padding:14px 22px;border-radius:14px;background:linear-gradient(135deg,#8C5BEA,#B07AFF);color:#fff;text-decoration:none;font-weight:600}
.dim{color:#A9A3C9;font-size:14px}li{margin:6px 0}</style></head><body><main>${body}</main></body></html>`;
}
import { startPairing, pairingResult, claimPairing, throwToDesktop, waitForEvents, desktopStatus, desktopPage, desktopPageVersion, desktopAudioInputWorklet, desktopFormFill, startSetup, setupLive, claimSetup, validSetupCode, setPhoneContext, phoneContext, sendTaskToDesktop, setDesktopTasks, desktopTasks, verifyDesktopToken, backToPhone, phoneInbox, claimAlice, listDesktopDevices, revokeDesktopDevice, sendRemoteCommand, postRemoteCommandResult, getRemoteCommandResult, recordDesktopHeartbeat, queueDesktopEvent } from './desktop.mjs';
/** The desktop page runs its own inline code plus same-origin files such as the microphone worklet. */
export const DESKTOP_PAGE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; worker-src 'self'; style-src 'unsafe-inline'; media-src data:; img-src data:; connect-src 'self' wss://api.openai.com; frame-ancestors 'none'";

const PROVIDERS = { gemini, openai, anthropic, ollama };
const budget = createBudgetStore(config.budgetFile);
const syncStore = createSyncStore(config.syncFile);
const fileRelay = createFileRelay();
const handleOta = createOta();
const providerFor = (name) => (config.mock ? mock : PROVIDERS[name]);
const hasKey = (name) => config.mock || (name === 'ollama' ? config.ollamaEnabled : !!config.keys[name]);
const integrations = createIntegrationRuntime({ providerNames: Object.keys(PROVIDERS), hasProvider: hasKey });
const taskContinuity = createTaskContinuityStore();
const repairIntegrations = createRepairIntegrationRuntime();

/**
 * An out-of-credit or over-quota provider shouldn't silence Alice: if the other provider has a key, the same
 * request is retried there. Only account problems switch providers; a bad request still fails normally.
 */
export const isAccountProblem = (e) => [402, 429].includes(e?.status) || /credit|quota|billing|RESOURCE_EXHAUSTED|insufficient/i.test(String(e?.message ?? ''));
export { classifyProviderFailure, isRetryableProviderFailure };
async function withFailover(name, fn, operation = 'request') {
  const choices = integrations.candidates(name);
  let firstError;
  for (const candidate of choices) {
    try {
      const result = await fn(providerFor(candidate), candidate);
      integrations.recordSuccess(candidate);
      if (candidate !== name) integrations.recordFailover(name, candidate, classifyProviderFailure(firstError), operation);
      return { r: result, name: candidate };
    } catch (e) {
      const category = integrations.recordFailure(candidate, e, operation);
      firstError ??= e;
      const next = choices[choices.indexOf(candidate) + 1];
      if (!next || !isRetryableProviderFailure(e)) throw e;
      console.error(new Date().toISOString(), 'AI_FAILOVER', JSON.stringify({ from: candidate, to: next, category, operation: String(operation).slice(0, 40) }));
    }
  }
  throw firstError ?? new Error('No AI provider is configured.');
}

const reports = createReportStore();
const repairSessions = createRepairSessions();
const autoReport = createAutoReports(reports);
export function route(mode, override, installId) {
  const supported=n=>typeof n==='string'&&Object.hasOwn(PROVIDERS,n);
  const configured=Object.hasOwn(config.routes,mode)?config.routes[mode]:config.routes.default;
  const selected = integrations.selected(installId);
  let name=config.allowProviderOverride&&supported(override)?override:selected&&supported(selected)?selected:supported(configured)?configured:'gemini';
  if (!hasKey(name)) name = Object.keys(PROVIDERS).find(hasKey) ?? name; // fall back to any provider with a key
  const tier = mode!=='isolated'&&config.researchModes.includes(mode) ? 'research' : 'fast';
  return { name, model: config.models[name][tier], search: mode!=='isolated'&&config.searchModes.includes(mode), tier };
}

const send = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

async function body(req) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > config.limits.maxBodyBytes) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(c);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected a JSON object');
    return parsed;
  }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

// Documents Alice can read (sent inline to the model).
/** Today's date + a firm instruction to search for anything recent (models otherwise answer from old training data). */
function withToday(system, search, tz) {
  let today;
  try { today = new Date().toLocaleString('en-US', { timeZone: tz || 'America/New_York', dateStyle: 'full', timeStyle: 'short' }); } catch { today = new Date().toUTCString(); }
  const lines = [`Today is ${today}.`];
  if (search) lines.push('For news, sports, scores, prices, weather, people in the news, releases or anything that may have happened or changed recently, ALWAYS use Google Search before answering, and answer from what you find. If search fails or sources are unavailable, disclose that rather than inventing current facts.');
  return lines.join(' ') + '\n\n' + (system || '');
}

const AUDIO_TYPES = ['audio/wav', 'audio/m4a', 'audio/aac', 'audio/mp3', 'audio/mpeg', 'audio/ogg'];
const FILE_TYPES = ['application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/html', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'];
const clean = (s, max) => (typeof s === 'string' ? s.slice(0, max) : '');

export const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
  let continuityKey = null;
  try {
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, providers: Object.keys(PROVIDERS).filter(hasKey), integrations: integrations.health(), mock: config.mock, photoReview: true, version: { sha: /^[a-f0-9]{40}$/.test(process.env.RAILWAY_GIT_COMMIT_SHA ?? '') ? process.env.RAILWAY_GIT_COMMIT_SHA : null } });

    if (url.pathname.startsWith('/ota/') && await handleOta(req, res, url)) return;
    if (handleGateway(req, url, (code, data) => send(res, code, data))) return;

    // Desktop Alice page and pairing (no install token; the page holds its own desktop token).
    if (req.method === 'GET' && (url.pathname === '/desktop' || url.pathname === '/desktop/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': DESKTOP_PAGE_CSP });
      return res.end(desktopPage());
    }
    if (req.method === 'GET' && url.pathname === '/desktop/version') return send(res, 200, { version: desktopPageVersion() });
    if (req.method === 'GET' && url.pathname === '/desktop/formfill.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return res.end(desktopFormFill());
    }
    if (req.method === 'GET' && url.pathname === '/desktop/audio-input-worklet.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return res.end(desktopAudioInputWorklet());
    }
    if (req.method === 'GET' && url.pathname === '/desktop/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
      return res.end(JSON.stringify({ name: 'Alice', short_name: 'Alice', start_url: '/desktop', display: 'standalone', background_color: '#05060F', theme_color: '#05060F' }));
    }
    // Two-click computer setup (see desktop.mjs).
    if (req.method === 'GET' && /^\/pc\/[A-Za-z0-9]{8}\/?$/.test(url.pathname)) {
      const code = url.pathname.split('/')[2].toUpperCase();
      res.writeHead(setupLive(code) ? 200 : 410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
      return res.end(setupPage(code, setupLive(code)));
    }
    if (req.method === 'GET' && /^\/pc\/[A-Za-z0-9]{8}\/download$/.test(url.pathname)) {
      const code = url.pathname.split('/')[2].toUpperCase();
      if (!setupLive(code)) return send(res, 410, { error: 'This setup link has expired. Make a new one in Alice on your iPhone.' });
      if (!take('pcdl:' + ip, 10)) return send(res, 429, { error: 'Too many downloads from this network today.' });
      let up;
      try { up = await fetch(DESKTOP_INSTALLER_URL, { redirect: 'follow' }); } catch { up = null; }
      if (!up?.ok || !up.body) return send(res, 502, { error: 'The installer is not available right now. Try again in a minute.' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="Alice-Setup-${code}.exe"`,
        ...(up.headers.get('content-length') ? { 'Content-Length': up.headers.get('content-length') } : {}), 'Cache-Control': 'no-store' });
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
      const r = pairingResult(decodeURIComponent(url.pathname.slice('/desktop/pair/'.length)));
      return r.status === 'paired' ? send(res, 200, { token: r.token }) : send(res, 202, { state: r.status });
    }
    if (url.pathname === '/desktop/tasks' && req.method === 'POST') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('dtasks:' + id, 3000)) return send(res, 429, { error: 'Too many updates.' });
      const b = await body(req);
      return send(res, 200, setDesktopTasks(id, b.tasks));
    }
    if (url.pathname === '/desktop/context' && req.method === 'GET') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      const c = phoneContext(id);
      return send(res, 200, c ? { text: c.text, at: c.at } : { text: '', at: null });
    }
    if (url.pathname === '/desktop/diagnostics' && req.method === 'GET') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('ddiag:' + id, 120)) return send(res, 429, { error: 'Diagnostic read limit reached.' });
      return send(res, 200, desktopDiagnostics(id.slice(0, 8), url.searchParams.get('hours'), url.searchParams.get('limit')));
    }
    if (url.pathname === '/desktop/back' && req.method === 'POST') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('dback:' + id, 300)) return send(res, 429, { error: 'Too many throws today.' });
      return send(res, 200, backToPhone(id, await body(req)));
    }
    if (url.pathname === '/desktop/active' && req.method === 'POST') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      if (!take('dactive:' + id, 2000)) return send(res, 429, { error: 'Too many changes today.' });
      return send(res, 200, claimAlice(id, (await body(req)).device === 'phone' ? 'phone' : 'desktop'));
    }
    if (url.pathname === '/desktop/events' && req.method === 'GET') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      const after = url.searchParams.get('after');
      return waitForEvents(id, after === null || after === '' ? null : Number(after), res);
    }
    if (url.pathname === '/desktop/command-result' && req.method === 'POST') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      return send(res, 200, postRemoteCommandResult(id, await body(req)));
    }
    if (url.pathname === '/desktop/heartbeat' && req.method === 'POST') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      return send(res, 200, recordDesktopHeartbeat(id, await body(req)));
    }
    if (url.pathname === '/desktop/files/respond' && req.method === 'POST') {
      const id = verifyDesktopToken(req.headers.authorization);
      if (!id) return send(res, 401, { error: 'This computer is not paired.' });
      const b = await body(req);
      const r = fileRelay.completeRequest(id, b.reqId, b.result);
      return r.ok ? send(res, 200, r) : send(res, 400, { error: r.error });
    }

    if (req.method === 'POST' && url.pathname === '/v1/register') {
      if (!config.secret) return send(res, 503, { error: 'Server is not configured (SERVER_SECRET missing).' });
      if (!take('reg:' + ip, config.limits.registrationsPerIpPerDay)) return send(res, 429, { error: 'Too many new installs from this network today.' });
      const b = await body(req);
      return send(res, 200, issueToken(clean(b.installId, 64)));
    }

    // The repair workflow's model calls: forwarded to OpenAI with the server's key (the key never leaves Railway).
    if (req.method === 'POST' && url.pathname === '/v1/owner/openai/responses') {
      if (!repairSessions.use(req.headers.authorization)) return send(res, 403, { error: 'Repair session required.' });
      if (!process.env.OPENAI_API_KEY) return send(res, 503, { error: 'OpenAI is not configured on the server.' });
      const raw = await new Promise((ok, fail) => { const parts = []; let n = 0; req.on('data', (c) => { n += c.length; if (n > 20_000_000) { fail(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); } else parts.push(c); }); req.on('end', () => ok(Buffer.concat(parts))); req.on('error', fail); });
      const up = await fetch('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, ...(req.headers.accept ? { Accept: String(req.headers.accept) } : {}) }, body: raw });
      res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-cache' });
      if (!up.body) return res.end();
      for await (const chunk of up.body) res.write(chunk);
      return res.end();
    }

    // Alice's own repair workflow (GitHub Actions in robertrichards45/sentinel-ai, main) proves itself with GitHub OIDC.
    if (url.pathname.startsWith('/v1/owner/reports')) {
      const who = await verifyGithubOidc(req.headers.authorization, { repository: 'robertrichards45/sentinel-ai', audience: 'alice-server' }).catch(() => null);
      if (!who) return send(res, 403, { error: 'Repository identity required.' });
      if (!take('owner-reports', 500)) return send(res, 429, { error: 'Report request limit reached.' });
      if (req.method === 'POST' && url.pathname === '/v1/owner/reports/session') {
        const sess = repairSessions.issue();
        return sess ? send(res, 200, sess) : send(res, 429, { error: 'Repair session limit reached for today.' });
      }
      if (req.method === 'GET' && url.pathname === '/v1/owner/reports') {
        const hours = Math.min(168, Math.max(0, Number(url.searchParams.get('minAgeHours') ?? 0) || 0));
        return send(res, 200, { durable: reports.durable, reports: reports.open(hours * 3600_000) });
      }
      if (req.method === 'POST' && url.pathname === '/v1/owner/reports/mark') {
        const b = await body(req); const r = reports.mark(clean(b.id, 40), clean(b.status, 20), clean(b.by, 40) || 'alice-self-fix', clean(b.note, 500));
        return r ? send(res, 200, r) : send(res, 400, { error: 'Unknown report or status.' });
      }
      return send(res, 404, { error: 'Unknown report operation.' });
    }

    // Owner development is isolated from ordinary install authentication.
    if(url.pathname.startsWith('/v1/owner/development/')){
      if(!ownerAuthorized(req.headers.authorization))return send(res,403,{error:'Owner authorization required.'});
      if(!take('owner-development',120))return send(res,429,{error:'Owner development request limit reached.'});
      const queue=developmentQueue(process.env.ALICE_DEVELOPMENT_QUEUE_FILE);
      if(!queue)return send(res,503,{error:'Durable development queue is not configured.'});
      if(req.method==='GET'&&url.pathname==='/v1/owner/development/status')return send(res,200,{...queue.snapshot(),dispatchEnabled:false});
      if(req.method==='POST'&&url.pathname==='/v1/owner/development/propose'){
        const b=await body(req);const result=queue.propose(b.proposals);
        return result?send(res,200,result):send(res,400,{error:'Invalid proposal or missing acceptance criteria.'});
      }
      if(req.method==='POST'&&url.pathname==='/v1/owner/development/approve'){
        const b=await body(req);const result=queue.approve(b.revision,b.selection);
        return result?send(res,202,result):send(res,409,{error:'Invalid selection or stale proposal list. Review current proposals.'});
      }
      return send(res,404,{error:'Unknown development operation.'});
    }

    // Everything below needs a valid install token.
    // A paired desktop may talk to Alice for its install (respond, speak, transcribe, live voice) and nothing else.
    const phoneId = verifyToken(req.headers.authorization);
    const desktopId = phoneId ? null : verifyDesktopToken(req.headers.authorization);
    const installId = phoneId ?? desktopId;
    if (!installId) return send(res, 401, { error: 'Not signed in. Reopen the app.' });
    if (desktopId && !((req.method === 'POST' && ['/v1/respond', '/v1/speak', '/v1/transcribe', '/v1/live', '/v1/sync'].includes(url.pathname)) || (req.method === 'GET' && ['/v1/sync', '/v1/budget'].includes(url.pathname)))) return send(res, 403, { error: 'Not available on a paired computer.' });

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
      const r = sendTaskToDesktop(installId, b.goal);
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
      return send(res, 200, revokeDesktopDevice(installId));
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/command') {
      if (!take('dcmd:' + installId, 120)) return send(res, 429, { error: 'Too many remote commands today.' });
      const b = await body(req);
      const r = sendRemoteCommand(installId, b.command, Date.now(), b.path);
      return r.ok ? send(res, 200, r) : send(res, 400, { error: r.error });
    }
    if (req.method === 'GET' && url.pathname === '/v1/desktop/command-result') {
      const cmdId = url.searchParams.get('cmdId');
      const r = getRemoteCommandResult(installId, cmdId);
      return r ? send(res, 200, { ready: true, ...r }) : send(res, 200, { ready: false });
    }
    if (req.method === 'POST' && url.pathname === '/v1/desktop/files/request') {
      if (!take('dfiles:' + installId, 300)) return send(res, 429, { error: 'Too many file requests today.' });
      const b = await body(req);
      const cr = fileRelay.createRequest(installId, b.op, b);
      if (!cr.ok) return send(res, 400, { error: cr.error });
      const q = queueDesktopEvent(installId, { kind: 'file_op', reqId: cr.reqId, op: b.op, path: clean(b.path, 500), query: clean(b.query, 120), goal: clean(b.goal, 600), base64: b.base64, conflictPolicy: clean(b.conflictPolicy, 20) });
      return q.ok ? send(res, 200, { reqId: cr.reqId, delivered: q.delivered, online: q.online }) : send(res, 409, { error: q.error });
    }
    if (req.method === 'GET' && url.pathname === '/v1/desktop/files/result') {
      const reqId = url.searchParams.get('reqId');
      const r = fileRelay.consumeResult(installId, reqId);
      if (!r.found) return send(res, 404, { error: 'Transfer request not found or expired.' });
      return send(res, 200, r);
    }
    if (req.method === 'GET' && url.pathname === '/v1/sync') {
      const since = Number(url.searchParams.get('since') ?? 0);
      return send(res, 200, syncStore.pull(installId, Number.isFinite(since) ? since : 0));
    }
    if (req.method === 'POST' && url.pathname === '/v1/sync') {
      if (!take('sync:' + installId, 600)) return send(res, 429, { error: 'Sync limit reached for today.' });
      return send(res, 200, syncStore.push(installId, await body(req), desktopId ? 'desktop' : 'phone'));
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

    if(req.method==='POST'&&url.pathname==='/v1/usage'){
      if(!take('usage-query:'+installId,120))return send(res,429,{error:'Usage refresh limit reached for today.'});
      return send(res,200,installUsage(installId));
    }

    // A problem the owner asked Alice to report, in his words. Printed as ALICE_REPORT so the scheduled Claude fixer
    // (docs/ALICE_FIX_LOOP.md) can read it from the Railway logs, fix the code and ship it.
    if (req.method === 'POST' && url.pathname === '/v1/report') {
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

    // Diagnostic diary from the app: events only (no conversation text), printed to the server log.
    if (req.method === 'POST' && url.pathname === '/v1/diag') {
      if (!take('d:' + installId, 400)) return send(res, 429, { error: 'Diagnostics limit reached for today.' });
      const b = await body(req);
      const events = Array.isArray(b.events) ? b.events.slice(0, 200) : [];
      let accepted=0;
      for (const e of events) {const safe=diagnosticSummary(e);if(!safe)continue;recordDiag(installId.slice(0, 8), safe);console.log('DIAG '+JSON.stringify(safe));accepted++;const filed=autoReport(installId,safe);if(filed)console.log('ALICE_REPORT '+JSON.stringify(filed));}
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

    if(req.method==='POST'&&['/v1/live','/v1/speak','/v1/respond','/v1/transcribe'].includes(url.pathname)&&!config.paidEnabled)return send(res,503,{error:'Paid AI is paused by the server operator.'});

    if (req.method === 'POST' && url.pathname === '/v1/live') {
      if (!config.mock && !config.keys.gemini && !config.keys.openai) return send(res, 503, { error: 'Real-time voice needs an AI key on the server.' });
      if(!takeTogether([['global-live',config.limits.globalPerDay],['l:'+installId,config.live.perInstallPerDay]]))return send(res,429,{error:'Conversation limit reached for today.'});
      const lb = await body(req);
      const geminiLive = async () => {
        const t = await (config.mock ? mock : gemini).liveToken({ unlocked: lb?.locked !== true });
        const base = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage';
        const endpoints = [t.version, t.version === 'v1beta' ? 'v1alpha' : 'v1beta'].map((v) => `${base}.${v}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(t.token)}`);
        return { provider: 'gemini', ...t, endpoints };
      };
      // The app may ask for a specific provider (the live test does); otherwise the server's choice.
      const want = lb?.provider === 'gemini' || lb?.provider === 'openai' ? lb.provider : config.liveProvider;
      if (config.mock || want === 'gemini' || !config.keys.openai) return send(res, 200, await geminiLive());
      try { return send(res, 200, await openai.liveToken()); }
      catch (e) { if (config.keys.gemini && isAccountProblem(e)) return send(res, 200, await geminiLive()); throw e; }
    }

    if (req.method === 'POST' && url.pathname === '/v1/speak') {
      if (!config.mock && !config.keys.gemini && !config.keys.openai) return send(res, 503, { error: 'Natural voice needs a Gemini or OpenAI key on the server.' });
      if(!takeTogether([['global-speech',config.limits.globalPerDay*2],['s:'+installId,config.limits.speechPerInstallPerDay]]))return send(res,429,{error:'Voice limit reached for today.'});
      const b = await body(req);
      const text = clean(b.text, 3000).trim();
      if (!text) return send(res, 400, { error: 'No text' });
      const voice = config.voices.includes(b.voice) ? b.voice : config.defaultVoice;
      const t0 = Date.now();
      const first = config.mock ? 'gemini' : (config.speakProvider === 'openai' && config.keys.openai) || !config.keys.gemini ? 'openai' : 'gemini';
      const { r, name } = await withFailover(first, (p) => p.speak({ text, voice, style: clean(b.style, 200) || undefined }));
      return send(res, 200, { audioBase64: r.audioBase64, mime: r.mime, voice, model: r.model, provider: name, ms: Date.now() - t0 });
    }

    const isAI = req.method === 'POST' && (url.pathname === '/v1/respond' || url.pathname === '/v1/transcribe');
    if (!isAI) return send(res, 404, { error: 'Not found' });
    const b = await body(req);
    const requestKey = clean(req.headers['idempotency-key'], 120);
    if (url.pathname === '/v1/respond' && /^[A-Za-z0-9._:-]{8,120}$/.test(requestKey)) {
      continuityKey = taskSignature({ installId, operation: 'respond', idempotencyKey: requestKey });
      const claim = taskContinuity.begin(continuityKey);
      if (claim.state === 'completed') return send(res, 200, claim.response);
      if (claim.state === 'running') return send(res, 409, { error: 'This response is already in progress. Reuse the same request result when it completes.' });
    }
    const limits=[['global',config.limits.globalPerDay],['i:'+installId,config.limits.perInstallPerDay]];
    if(url.pathname==='/v1/respond'&&route(clean(b.mode,32)||'general',b.provider,installId).tier==='research')limits.push(['research:'+installId,config.researchDailyLimit]);
    if(!takeTogether(limits))return send(res,429,{error:'You have reached today\'s limit (AI or research requests). It resets at midnight UTC.'});
    const t0 = Date.now();

    if (url.pathname === '/v1/transcribe') {
      const mime = AUDIO_TYPES.includes(b.mime) ? b.mime : 'audio/m4a';
      if (!b.audioBase64) return send(res, 400, { error: 'No audio' });
      let name = config.transcribeProvider;
      if (!hasKey(name)) name = Object.keys(PROVIDERS).find(hasKey) ?? name;
      const { r, name: used } = await withFailover(name, (p) => p.transcribe({ audioBase64: b.audioBase64, mime, hint: clean(b.hint, 1500) || undefined }), 'transcribe');
      return send(res, 200, { text: r.text, provider: used, model: r.model, ms: Date.now() - t0 });
    }

    if (url.pathname === '/v1/respond') {
      const gate = budget.checkAllowed(installId, clean(b.project, 60) || 'general');
      if (!gate.ok) return send(res, 429, { error: gate.reason });
    }
    const mode = clean(b.mode, 32) || 'general';
    const photos = b.photos;
    if (mode === 'photo_review' || photos !== undefined) {
      const valid = mode === 'photo_review' && Array.isArray(photos) && photos.length >= 1 && photos.length <= 4
        && photos.every(photo => typeof photo === 'string' && photo.length <= 8_000_000 && photo.startsWith('/9j/') && photo.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(photo))
        && photos.reduce((total, photo) => total + photo.length, 0) <= 8_000_000;
      if (!valid || b.file || b.audio || b.imageBase64) return send(res, 400, { error: 'Send one to four JPEG photos, up to 8 MB total encoded, without other attachments.' });
    }
    if(mode==='isolated'){const safe=isolatedInput(b);for(const k of Object.keys(b))delete b[k];Object.assign(b,safe);}
    const rt = route(mode, b.provider, installId);
    let audio = b.audio && typeof b.audio.base64 === 'string' && AUDIO_TYPES.includes(b.audio.mime) ? { mime: b.audio.mime, base64: b.audio.base64 } : undefined;
    let heard;
    if (audio && rt.name !== 'gemini') { // only Gemini takes audio directly; others transcribe first
      let tname = config.transcribeProvider; if (!hasKey(tname)) tname = rt.name;
      heard = (await providerFor(tname).transcribe({ audioBase64: audio.base64, mime: audio.mime })).text;
      b.text = heard; audio = undefined;
    }
    const history = Array.isArray(b.history) ? b.history.slice(-24).map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', text: clean(h.text, 4000) })) : [];
    const args = {
      system: withToday(clean(b.system, 20000), rt.search, clean(b.tz, 60)), history, text: clean(b.text, 8000),
      imageBase64: typeof b.imageBase64 === 'string' ? b.imageBase64 : undefined, photos, search: mode !== 'photo_review' && rt.search,
      audio,
      file: b.file && typeof b.file.base64 === 'string' && FILE_TYPES.includes(b.file.mime) ? { mime: b.file.mime, base64: b.file.base64, name: clean(b.file.name, 120) || 'document' } : undefined,
    };
    const { r, name: used } = await withFailover(rt.name, async (p, n) => {
      if (n !== rt.name && args.audio) { // the backup can't take audio directly: transcribe it first
        heard = (await p.transcribe({ audioBase64: args.audio.base64, mime: args.audio.mime })).text;
        return p.respond({ ...args, model: config.models[n][rt.tier], text: heard, audio: undefined });
      }
      return p.respond({ ...args, model: config.models[n][rt.tier] });
    }, 'respond');
    const model = config.models[used][rt.tier];
    const estimate=costUsd(model,r.usage);
    recordAnswerUsage(installId,rt.tier,estimate);
    budget.record(installId, {
      provider: used,
      model,
      device: desktopId ? 'desktop' : clean(b.device, 40) || 'phone',
      agent: clean(b.agent, 40) || mode,
      project: clean(b.project, 60) || 'general',
      inTokens: r.usage?.in ?? 0,
      outTokens: r.usage?.out ?? 0,
      costUsd: estimate,
    });
    const response = { text: r.text, heard, provider: used, model, tier: rt.tier, ms: Date.now() - t0, usage: r.usage, costUsd: estimate, sources: r.sources, ...(photos ? { photosReviewed: photos.length } : {}) };
    if (continuityKey) taskContinuity.complete(continuityKey, response);
    return send(res, 200, response);
  } catch (e) {
    if (continuityKey) taskContinuity.fail(continuityKey);
    const status = e.status && e.status >= 400 && e.status < 600 ? (e.status === 401 || e.status === 403 ? 502 : e.status) : 500;
    console.error(new Date().toISOString(), req.method, url.pathname, status, 'request-failed'); // never logs bodies or keys
    if (status === 413) res.setHeader('Connection', 'close'); // the rest of the oversized body is still on the socket: don't reuse it
    return send(res, status, { error: String(e.message ?? 'Server error').slice(0, 300) });
  }
});

export function start() {
  server.listen(config.port, () => console.log(`Alice server on :${config.port} providers=${Object.keys(PROVIDERS).filter(hasKey).join(',') || 'none'} mock=${config.mock}`));
}
