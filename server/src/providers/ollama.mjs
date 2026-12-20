// Local Ollama provider (zero cloud cost when running locally).
import { config } from '../config.mjs';

export async function respond({ model, system, history, text, imageBase64, photos }) {
  const base = (config.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  for (const h of history ?? []) {
    messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.text ?? '') });
  }
  const images = [];
  if (imageBase64) images.push(imageBase64);
  for (const p of photos ?? []) images.push(p);
  messages.push({ role: 'user', content: text || 'What do you see?', ...(images.length ? { images } : {}) });

  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(`${base}/api/chat`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Ollama ${r.status}: ${j.error ?? 'request failed'}`), { status: r.status });
    return {
      text: String(j.message?.content ?? '').trim(),
      usage: { in: j.prompt_eval_count ?? 0, out: j.eval_count ?? 0 },
      sources: [],
    };
  } finally { clearTimeout(t); }
}
