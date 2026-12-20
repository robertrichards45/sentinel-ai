// Anthropic Claude via the Messages API.
import { config } from '../config.mjs';

const BASE = 'https://api.anthropic.com/v1/messages';

async function call(body, timeoutMs = 60000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(BASE, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.keys.anthropic,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Anthropic ${r.status}: ${j.error?.message ?? 'request failed'}`), { status: r.status });
    return j;
  } finally { clearTimeout(t); }
}

export async function respond({ model, system, history, text, imageBase64, photos, file }) {
  const messages = (history ?? []).map((h) => ({
    role: h.role === 'assistant' ? 'assistant' : 'user',
    content: [{ type: 'text', text: String(h.text ?? '') }],
  }));
  const content = [];
  if (imageBase64) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } });
  for (const photo of photos ?? []) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo } });
  if (file && file.mime?.startsWith('image/')) {
    content.push({ type: 'image', source: { type: 'base64', media_type: file.mime, data: file.base64 } });
  } else if (file && file.mime === 'application/pdf') {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.base64 } });
  } else if (file) {
    content.push({ type: 'text', text: `Attached file "${file.name}":\n` + Buffer.from(file.base64, 'base64').toString('utf8').slice(0, 200000) });
  }
  content.push({ type: 'text', text: text || 'What do you see?' });
  messages.push({ role: 'user', content });
  const body = { model, max_tokens: 4096, system: system || undefined, messages };
  const j = await call(body);
  const out = (j.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n').trim();
  return {
    text: out,
    usage: { in: j.usage?.input_tokens ?? 0, out: j.usage?.output_tokens ?? 0 },
    sources: [],
  };
}
