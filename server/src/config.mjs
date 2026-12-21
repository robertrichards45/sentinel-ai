// All configuration comes from environment variables (set in Railway).
// Provider keys are never logged and never returned by any endpoint.
const env = process.env;
const json = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

export const config = {
  port: Number(env.PORT ?? 8080),
  usageFile:env.USAGE_STORE_FILE??'', // optional mounted persistent volume, single gateway replica only
  budgetFile:env.BUDGET_STORE_FILE??'',
  syncFile:env.SYNC_STORE_FILE??'',
  paidEnabled:env.PAID_AI_ENABLED!=='false',
  researchDailyLimit:Number(env.RESEARCH_DAILY_LIMIT??30),
  secret: env.SERVER_SECRET ?? '',                 // signs install tokens (Railway: ${{secret(48)}})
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
  researchModes: json(env.RESEARCH_MODES, ['research','council']),
  // USD per 1M tokens [input, output], used only for cost estimates in responses/benchmarks.
  // gpt-6-luna verified on OpenAI's model page 2026-11-25; Gemini values are PLACEHOLDERS until checked.
  prices: json(env.PRICES, {
    'gpt-6-luna': [0.10, 0.50],
    'gemini-3.8-flash': [1.50, 9.00],
    'gemini-4-argon': [null, null],
    'claude-haiku-4-5': [0.80, 4.00],
    'claude-sonnet-4-6': [3.00, 15.00],
    'llama3.2': [0, 0],
    'qwen2.5:14b': [0, 0],
  }),
  // Real-time conversation (Gemini Live). The phone connects to Google directly with a short-lived token.
  // Which AI runs real-time conversation: 'openai' (OpenAI Realtime) or 'gemini' (Gemini Live).
  liveProvider: env.LIVE_PROVIDER ?? (env.OPENAI_API_KEY ? 'openai' : 'gemini'),
  speakProvider: env.SPEAK_PROVIDER ?? (env.OPENAI_API_KEY ? 'openai' : 'gemini'),
  live: { model: env.GEMINI_LIVE_MODEL ?? 'gemini-3.8-live', perInstallPerDay: Number(env.LIVE_DAILY_LIMIT ?? 150) },
  // Natural voices for Alice (Gemini prebuilt voices). The app may pick any of these.
  // OpenAI voices first (current main voice provider), then Gemini's.
  voices: json(env.VOICES, ['marin', 'cedar', 'coral', 'sage', 'shimmer', 'alloy', 'ash', 'ballad', 'echo', 'verse', 'Sulafat', 'Aoede', 'Laomedeia', 'Achernar', 'Vindemiatrix', 'Despina', 'Gacrux', 'Kore', 'Callirrhoe', 'Erinome', 'Leda', 'Zephyr', 'Autonoe', 'Pulcherrima']),
  defaultVoice: env.DEFAULT_VOICE ?? 'marin',
  openaiVoice: env.OPENAI_VOICE ?? 'marin', // used when Gemini's voice is unavailable
  limits: {
    speechPerInstallPerDay: Number(env.SPEECH_DAILY_LIMIT ?? 600),
    perInstallPerDay: Number(env.DAILY_LIMIT ?? 300),
    globalPerDay: Number(env.GLOBAL_DAILY_LIMIT ?? 5000),     // hard spend brake for the whole server
    registrationsPerIpPerDay: Number(env.REG_LIMIT_PER_IP ?? 10),
    maxBodyBytes: Number(env.MAX_BODY_BYTES ?? 72_000_000), // fits a 50 MB file as base64 from the desktop
  },
  allowProviderOverride: env.ALLOW_PROVIDER_OVERRIDE === 'true', // on only while benchmarking
  mock: env.MOCK_PROVIDERS === 'true',                             // tests: no real API calls
};

export function costUsd(model, usage) {
  const p = config.prices[model];
  if (!Array.isArray(p)||p.length!==2||p.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0)||!usage||!Number.isFinite(usage.in)||!Number.isFinite(usage.out)||usage.in<0||usage.out<0)return null;
  return +(((usage.in ?? 0) * p[0] + (usage.out ?? 0) * p[1]) / 1e6).toFixed(6);
}
