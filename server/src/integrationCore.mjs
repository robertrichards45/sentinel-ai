import { createHash } from 'node:crypto';

const text = (value, max = 160) => String(value ?? '').slice(0, max);

/** Classify a provider error without retaining its message or any credentials. */
export function classifyProviderFailure(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.code);
  const message = String(error?.message ?? error ?? '');
  if (status === 401 || status === 403 || /unauthori[sz]ed|forbidden|invalid.+key/i.test(message)) return 'auth';
  if (status === 402 || /credit|quota|billing|resource_exhausted|insufficient/i.test(message)) return 'quota';
  if (status === 429 || /rate.?limit|too many requests|throttl/i.test(message)) return 'rate_limit';
  if (error?.name === 'AbortError' || status === 408 || status === 504 || /timeout|timed out|deadline/i.test(message)) return 'timeout';
  if (status >= 500 || /internal server|bad gateway|service unavailable|temporarily unavailable/i.test(message)) return 'server';
  if (/econn|enotfound|network|socket|fetch failed|connection reset|connection refused/i.test(message)) return 'connection';
  if (status >= 400 && status < 500) return 'invalid_request';
  return 'unknown';
}

export function isRetryableProviderFailure(error) {
  return ['quota', 'rate_limit', 'timeout', 'server', 'connection'].includes(classifyProviderFailure(error));
}

export function taskSignature({ installId = '', operation = '', idempotencyKey = '', text: requestText = '' } = {}) {
  return createHash('sha256').update([installId, operation, idempotencyKey, requestText].map((v) => text(v, 200)).join('\0')).digest('hex').slice(0, 32);
}

/** In-process idempotency for retryable AI requests. It prevents a client retry from starting a second call. */
export function createTaskContinuityStore({ now = () => Date.now(), ttlMs = 10 * 60_000, maxEntries = 200 } = {}) {
  const tasks = new Map();
  const purge = () => { for (const [key, value] of tasks) if (now() - value.at > ttlMs) tasks.delete(key); while (tasks.size > maxEntries) tasks.delete(tasks.keys().next().value); };
  return {
    begin(key) {
      purge(); const existing = tasks.get(text(key, 180));
      if (existing?.state === 'completed') return { state: 'completed', response: existing.response };
      if (existing?.state === 'running') return { state: 'running' };
      tasks.set(text(key, 180), { state: 'running', at: now() }); return { state: 'claimed' };
    },
    complete(key, response) { const k = text(key, 180); if (tasks.has(k)) tasks.set(k, { state: 'completed', at: now(), response }); },
    fail(key) { tasks.delete(text(key, 180)); },
    size() { purge(); return tasks.size; },
  };
}

export function createIntegrationRuntime({ providerNames, hasProvider, now = () => Date.now(), cooldownMs = 30_000, maxHistory = 50 }) {
  const state = new Map(providerNames.map((name) => [name, { failures: 0, lastFailureAt: null, lastSuccessAt: null, lastCategory: null, cooldownUntil: 0 }]));
  const history = [];
  const selected = new Map();
  const configured = (name) => typeof name === 'string' && providerNames.includes(name) && !!hasProvider(name);
  const available = (name) => configured(name) && (state.get(name)?.cooldownUntil ?? 0) <= now();
  const candidates = (preferred) => {
    const names = [preferred, ...providerNames].filter((name, i, all) => name && all.indexOf(name) === i && configured(name));
    const ready = names.filter(available);
    return ready.length ? ready : names;
  };
  const health = () => providerNames.map((name) => {
    const s = state.get(name);
    return { name, configured: configured(name), status: !configured(name) ? 'not_configured' : (s.cooldownUntil > now() ? 'degraded' : 'healthy'), consecutiveFailures: s.failures, lastFailureAt: s.lastFailureAt, lastSuccessAt: s.lastSuccessAt, lastCategory: s.lastCategory, cooldownUntil: s.cooldownUntil || null };
  });
  const recordSuccess = (name) => {
    const s = state.get(name); if (!s) return;
    s.failures = 0; s.lastCategory = null; s.cooldownUntil = 0; s.lastSuccessAt = new Date(now()).toISOString();
  };
  const recordFailure = (name, error, operation = 'request') => {
    const s = state.get(name); if (!s) return 'unknown';
    const category = classifyProviderFailure(error); s.failures += 1; s.lastCategory = category; s.lastFailureAt = new Date(now()).toISOString();
    if (isRetryableProviderFailure(error)) s.cooldownUntil = now() + Math.min(cooldownMs * Math.max(1, s.failures), 5 * 60_000);
    return category;
  };
  const recordFailover = (from, to, category, operation = 'request') => {
    history.push({ at: new Date(now()).toISOString(), from, to, category, operation: text(operation, 40) });
    if (history.length > maxHistory) history.splice(0, history.length - maxHistory);
  };
  return {
    configured,
    candidates,
    recordSuccess,
    recordFailure,
    recordFailover,
    health,
    history: () => history.slice(),
    select(installId, provider) { if (!configured(provider)) return false; selected.set(text(installId, 100), provider); return true; },
    selected(installId) { const provider = selected.get(text(installId, 100)); return configured(provider) ? provider : null; },
  };
}

export const integrationCatalog = [
  { id: 'openai-api', provider: 'openai', method: 'official-api', status: 'supported', note: 'Server-side OpenAI API, including Realtime short-lived sessions.' },
  { id: 'gemini-api', provider: 'gemini', method: 'official-api', status: 'supported', note: 'Server-side Gemini API and Live sessions.' },
  { id: 'anthropic-api', provider: 'anthropic', method: 'official-api', status: 'supported', note: 'Server-side Anthropic Messages API.' },
  { id: 'ollama-local', provider: 'ollama', method: 'official-api', status: 'supported', note: 'Optional local Ollama endpoint; no paid service required.' },
  { id: 'mcp-http', provider: null, method: 'mcp', status: 'documented', note: 'Use an authorized MCP endpoint with OAuth 2.1/PKCE; no arbitrary endpoint is auto-connected.' },
  { id: 'webhooks', provider: null, method: 'webhook', status: 'documented', note: 'Secure intermediary webhooks require an owner-configured endpoint and signing secret.' },
  { id: 'codex-github-action', provider: 'codex', method: 'GitHub Actions + OpenAI Codex action', status: 'conditional', note: 'Supported only when the owner enables the repository-scoped workflow bridge; not a direct Codex account connection.' },
  { id: 'codex-chatgpt-account', provider: null, method: 'official-account-connection', status: 'external-limitation', note: 'No direct account automation is claimed; use the official API or an authorized MCP/connector.' },
];
