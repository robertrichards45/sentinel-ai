// All configuration comes from environment variables (set in Railway).
// Provider keys are never logged and never returned by any endpoint.
import { join } from 'node:path';

const env = process.env;
const json = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const csv = (s) => new Set(String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean));

export const config = {
  port: Number(env.PORT ?? 8080),
  dbFile: env.ALICE_DB_FILE ?? (env.ALICE_DATA_DIR ? join(env.ALICE_DATA_DIR, 'alice.db') : ''),
  usageFile: env.USAGE_STORE_FILE ?? '', // optional mounted persistent volume, single gateway replica only
  budgetFile: env.BUDGET_STORE_FILE ?? '',
  syncFile: env.SYNC_STORE_FILE ?? '',
  paidEnabled: env.PAID_AI_ENABLED !== 'false',
  researchDailyLimit: Number(env.RESEARCH_DAILY_LIMIT ?? 30),
  secret: env.SERVER_SECRET ?? '',                 // signs install tokens (Railway: ${{secret(48)}})
  githubToken: env.GITHUB_TOKEN ?? env.GH_TOKEN ?? '', // read-only token for GitHub releases pagination / private repo OTA
  ownerInstallIds: csv(env.ALICE_OWNER_INSTALL_IDS), // optional allowlist of owner install IDs allowed to file repair reports
  trustedProxyHops: Math.max(0, Number(env.TRUSTED_PROXY_HOPS ?? 1)),
  keys: { gemini: env.GEMINI_API_KEY ?? '', openai: env.OPENAI_API_KEY ?? '', anthropic: env.ANTHROPIC_API_KEY ?? '' },
  ollamaUrl: env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
  ollamaEnabled: env.OLLAMA_ENABLED === 'true',
  // Which provider answers each mode. "default" covers modes not listed.
  routes: json(env.ROUTES, { default: 'gemini' }),
  transcribeProvider: env.TRANSCRIBE_PROVIDER ?? 'gemini',
  models: {
    gemini: { fast: env.GEMINI_FAST_MODEL ?? 'gemini-3.8-flash', research: env.GEMINI_RESEARCH_MODEL ?? 'gemini-4-argon', transcribe: env.GEMINI_TRANSCRIBE_MODEL ?? 'gemini-3.8-flash', tts: env.GEMINI_TTS_MODEL ?? 'gemini-3.8-flash-tts' },
    openai: { fast: env.OPENAI_FAST_MODEL ?? 'gpt-6-luna', research: env.OPENAI_RESEARCH_MODEL ?? 'gpt-6-luna', transcribe: env.OPENAI_TRANSCRIBE_MODEL ?? 'gpt-transcribe', tts: env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts', live: env.OPENAI_LIVE_MODEL ?? 'gpt-realtime-2.1', liveTranscribe: env.OPENAI_LIVE_TRANSCRIBE_MODEL ?? 'gpt-4o-mini-transcribe' },
    anthropic: { fast: env.ANTHROPIC_FAST_MODEL ?? 'claude-haiku-4-5', research: env.ANTHROPIC_RESEARCH_MODEL ?? 'claude-sonnet-4-6' },
    ollama: { fast: env.OLLAMA_FAST_MODEL ?? 'llama3.2', research: env.OLLAMA_RESEARCH_MODEL ?? 'qwen2.5:14b' },
  },
  // Modes that may use web search (Google Search / OpenAI web_search)
  searchModes: json(env.SEARCH_MODES, ['general', 'research', 'navigator', 'pc']),
  researchModes: json(env.RESEARCH_MODES, ['research', 'council']),
  // USD per 1M tokens [input, output], used for cost estimates & budget caps.
  // Models with unverified pricing use conservative fallback caps when enforcing budget ceilings.
  prices: json(env.PRICES, {
    'gpt-6-luna': [0.10, 0.50],
    'gemini-3.8-flash': [1.50, 9.00],
    'gemini-4-argon': [null, null],
    'claude-haiku-4-5': [0.80, 4.00],
    'claude-sonnet-4-6': [3.00, 15.00],
    'llama3.2': [0, 0],
    'qwen2.5:14b': [0, 0],
  }),
  // Conservative fallback USD estimates for endpoints/models without exact token pricing so caps still protect spend.
  fallbackCosts: {
    unknownModelPer1kTokens: Number(env.UNKNOWN_MODEL_FALLBACK_USD_PER_1K ?? 0.015),
    liveSessionUsd: Number(env.LIVE_SESSION_RESERVE_USD ?? 0.20),
    speakPer1kCharsUsd: Number(env.SPEAK_USD_PER_1K_CHARS ?? 0.015),
    transcribeCallUsd: Number(env.TRANSCRIBE_USD_ESTIMATE ?? 0.006),
    ownerRepairCallUsd: Number(env.OWNER_REPAIR_CALL_USD ?? 0.05),
  },
  // Which AI runs real-time conversation: 'openai' (OpenAI Realtime) or 'gemini' (Gemini Live).
  liveProvider: env.LIVE_PROVIDER ?? (env.OPENAI_API_KEY ? 'openai' : 'gemini'),
  speakProvider: env.SPEAK_PROVIDER ?? (env.OPENAI_API_KEY ? 'openai' : 'gemini'),
  live: { model: env.GEMINI_LIVE_MODEL ?? 'gemini-3.8-live', perInstallPerDay: Number(env.LIVE_DAILY_LIMIT ?? 150) },
  // Natural voices for Alice. OpenAI voices first (current main voice provider), then Gemini's.
  voices: json(env.VOICES, ['marin', 'cedar', 'coral', 'sage', 'shimmer', 'alloy', 'ash', 'ballad', 'echo', 'verse', 'Sulafat', 'Aoede', 'Laomedeia', 'Achernar', 'Vindemiatrix', 'Despina', 'Gacrux', 'Kore', 'Callirrhoe', 'Erinome', 'Leda', 'Zephyr', 'Autonoe', 'Pulcherrima']),
  defaultVoice: env.DEFAULT_VOICE ?? 'marin',
  openaiVoice: env.OPENAI_VOICE ?? 'marin',
  limits: {
    speechPerInstallPerDay: Number(env.SPEECH_DAILY_LIMIT ?? 600),
    perInstallPerDay: Number(env.DAILY_LIMIT ?? 300),
    globalPerDay: Number(env.GLOBAL_DAILY_LIMIT ?? 5000),     // hard spend brake for the whole server
    registrationsPerIpPerDay: Number(env.REG_LIMIT_PER_IP ?? 10),
    defaultBodyBytes: Number(env.DEFAULT_BODY_BYTES ?? 262_144), // 256 KB for ordinary JSON endpoints
    mediaBodyBytes: Number(env.MEDIA_BODY_BYTES ?? 25_000_000),  // 25 MB for audio/image/PDF AI requests
    maxBodyBytes: Number(env.MAX_BODY_BYTES ?? 72_000_000),      // 72 MB ONLY for authenticated 50 MB file relay
  },
  allowProviderOverride: env.ALLOW_PROVIDER_OVERRIDE === 'true', // on only while benchmarking
  mock: env.MOCK_PROVIDERS === 'true',                             // tests: no real API calls
};

export function costUsd(model, usage) {
  const p = config.prices[model];
  if (!Array.isArray(p) || p.length !== 2 || p.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0) || !usage || !Number.isFinite(usage.in) || !Number.isFinite(usage.out) || usage.in < 0 || usage.out < 0) return null;
  return +(((usage.in ?? 0) * p[0] + (usage.out ?? 0) * p[1]) / 1e6).toFixed(6);
}

/** Conservative USD estimate used for budget enforcement even when exact model pricing is unknown. */
export function budgetCostUsd(model, usage) {
  const exact = costUsd(model, usage);
  if (exact !== null) return exact;
  const totalTokens = Math.max(1000, (Number(usage?.in) || 0) + (Number(usage?.out) || 0));
  return +((totalTokens / 1000) * config.fallbackCosts.unknownModelPer1kTokens).toFixed(6);
}
