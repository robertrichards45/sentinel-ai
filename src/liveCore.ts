import { Buffer } from 'buffer';
/** Pure audio helpers for the live conversation (unit-tested on the PC). */

/** Float samples (-1..1) to 16-bit little-endian PCM, clipped. */
export function floatToPcm16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]));
    out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
  }
  return out;
}

/** Linear resampling, enough for speech going to a recogniser. */
export function resampleLinear(f: Float32Array, from: number, to: number): Float32Array {
  if (from === to || !f.length) return f;
  const n = Math.max(1, Math.round(f.length * to / from));
  const out = new Float32Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * step, k = Math.floor(x), w = x - k;
    const a = f[Math.min(k, f.length - 1)], b = f[Math.min(k + 1, f.length - 1)];
    out[i] = a + (b - a) * w;
  }
  return out;
}

/** WebSocket frames arrive as text or binary (ArrayBuffer / typed array) depending on the platform. */
export function frameText(d: unknown): string {
  if (typeof d === 'string') return d;
  if (d instanceof ArrayBuffer) return Buffer.from(new Uint8Array(d)).toString('utf8');
  if (ArrayBuffer.isView(d)) return Buffer.from(new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength)).toString('utf8');
  return '';
}

/**
 * Background-noise gate for the phone mic: learns the room's steady noise level (TV, fan, traffic) and only
 * lets sound through that is clearly louder than it — a voice close to the phone. While closed, the AI gets
 * silence, so it doesn't react to the TV or people nearby. The last ~300 ms before opening are let through
 * too, so the start of your first word isn't cut.
 */
export class NoiseGate {
  floor = 0.008;
  private openUntil = 0;
  private ring: Float32Array[] = [];
  constructor(private minOpen = 0.018, private ratio = 3, private holdMs = 900, private prefix = 3) {}
  /** Returns the frames to send (empty while closed). */
  process(f: Float32Array, now = Date.now()): Float32Array[] {
    let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    const rms = Math.sqrt(e / Math.max(1, f.length));
    const threshold = Math.max(this.minOpen, this.floor * this.ratio);
    const wasOpen = now < this.openUntil;
    if (rms > threshold) this.openUntil = now + this.holdMs;
    else if (!wasOpen) this.floor = Math.min(0.2, rms < this.floor ? this.floor * 0.9 + rms * 0.1 : this.floor * 0.995 + rms * 0.005); // learn the room
    const open = now < this.openUntil;
    if (!open) { this.ring.push(f); if (this.ring.length > this.prefix) this.ring.shift(); return []; }
    const out = wasOpen ? [f] : [...this.ring, f];
    this.ring = [];
    return out;
  }
}

/** Require a finalized utterance with words before starting a hands-free reply. */
export function usableVoiceTranscript(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value.trim().replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return false;
  return !/^(?:uh+|um+|hmm+|mm+|ah+|music|applause|inaudible|thank(?:s| you) for (?:watching|listening)|subtitles by .+)[.!?,\s]*$/i.test(text);
}

export function isPlaybackEcho(input: string, output: string): boolean {
  const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const heard = words(input);
  return heard.length >= 4 && (` ${words(output).join(' ')} `).includes(` ${heard.join(' ')} `);
}

/** Words heard while Alice is talking: are they really the user's, or her own voice coming back through the mic?
 *  A short "stop"/"wait" always counts. Otherwise most of the words must be ones Alice did not just say.
 *  final: the whole utterance is in (a lone word like "okay" then counts as the user's). */
export function bargeInIsReal(heardText: string, aliceText: string, final = false): boolean {
  const words = (v: string) => v.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const heard = words(heardText);
  if (!heard.length) return false;
  if (/^(stop|wait|hold on|hang on|alice|hey alice|no|pause|shh|quiet|enough)\b/.test(heard.join(' '))) return true;
  const said = new Set(words(aliceText));
  const fresh = heard.filter((w) => !said.has(w)).length;
  if (final) return heard.length < 3 || fresh > 0; // after they stop: only a run made entirely of her words is echo
  if (heard.length < 3) return false;              // mid-speech: wait for a few words before deciding
  return fresh / heard.length >= 0.5;
}

/** One provider response at a time even when speech completions or text sends overlap. */
export class RealtimeReplies {
  private busy = false;
  private id = '';
  private pending = false;
  get active() { return this.busy; }
  request() {
    if (this.busy) { this.pending = true; return false; }
    this.busy = true;
    return true;
  }
  started(id: string) { this.busy = true; this.id = id; }
  accepts(id: unknown) { return this.busy && (!this.id || !id || this.id === id); }
  finished(id: unknown) {
    if (!this.accepts(id)) return null;
    const next = this.pending;
    this.reset();
    return next;
  }
  reset() { this.busy = false; this.id = ''; this.pending = false; }
}

/** She claims she can't remember past conversations (she can). */
export const saysNoMemory = (t: string) => /\b(don'?t|do not|can'?t|cannot)\b[^.]{0,40}\b(access|remember|see|recall)\b[^.]{0,60}\b(previous|past|earlier|prior|before)\b|\bno (memory|access) (of|to) (our |your |previous |past )/i.test(t);
/** She drifted into Spanish. */
export function looksSpanish(t: string): boolean {
  const l = t.toLowerCase();
  const es = (l.match(/(?<![\p{L}])(que|está|estás|puedo|ayudarte|hola|gracias|claro|para|pero|también|aquí|bueno|vale|sí|tú|usted|quieres|ahora|muy)(?![\p{L}])/gu) ?? []).length;
  const en = (l.match(/\b(the|you|and|that|is|it|to|what|your|can|i'm|i)\b/g) ?? []).length;
  return es >= 3 && es > en;
}

/** Gemini-style tool declarations (OBJECT/STRING types) as OpenAI Realtime function tools (JSON Schema). */
export function openaiTools(tools: { name: string; description: string; parameters: any }[]) {
  const conv = (s: any): any => {
    if (Array.isArray(s)) return s.map(conv);
    if (!s || typeof s !== 'object') return s;
    const o: any = {};
    for (const [k, v] of Object.entries(s)) o[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : conv(v);
    return o;
  };
  return tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: conv(t.parameters ?? { type: 'OBJECT', properties: {} }) }));
}

export const OPENAI_VOICES = ['marin', 'cedar', 'coral', 'sage', 'shimmer', 'alloy', 'ash', 'ballad', 'echo', 'verse'];
// Voices picked before the switch to OpenAI map to the closest OpenAI voice.
const FROM_GEMINI: Record<string, string> = { Sulafat: 'marin', Aoede: 'coral', Laomedeia: 'shimmer', Achernar: 'sage', Vindemiatrix: 'shimmer', Despina: 'coral', Gacrux: 'cedar', Kore: 'marin', Callirrhoe: 'sage', Erinome: 'shimmer', Leda: 'coral', Zephyr: 'shimmer', Autonoe: 'sage', Pulcherrima: 'marin' };
export const openaiVoice = (v?: string) => (v && OPENAI_VOICES.includes(v) ? v : (v && FROM_GEMINI[v]) || 'marin');

/** A provider may replay a tool call. Never execute an already-seen ID twice in the
 * same session, even if its reply was interrupted or lost. Bounded, fail closed. */
export class ToolCallLedger {
  private seen = new Map<string,{name:string,result?:string}>();
  constructor(private max=1024){}
  claim(id:string,name:string):{kind:'new'}|{kind:'replay';result:string}|{kind:'rejected';result:string}{
    if(typeof id!=='string'||!id.trim()||id.length>256||typeof name!=='string'||!name.trim())return {kind:'rejected',result:'Invalid tool call identity.'};
    const old=this.seen.get(id);
    if(old)return old.name!==name?{kind:'rejected',result:'Conflicting tool call identity. No action taken.'}:old.result===undefined?{kind:'rejected',result:'This call is already in progress; it will not be repeated.'}:{kind:'replay',result:old.result};
    if(this.seen.size>=this.max)return {kind:'rejected',result:'Session tool history is full. Start a new conversation; do not retry a previous action.'};
    this.seen.set(id,{name});return {kind:'new'};
  }
  finish(id:string,result:string){const old=this.seen.get(id);if(old&&old.result===undefined)old.result=result;}
}
export const currentLiveWork=(epoch:number,current:number,stopping:boolean,privacy:boolean,socketMatches:boolean)=>epoch===current&&!stopping&&!privacy&&socketMatches;

/**
 * Adaptive barge-in detector with noise-floor estimation and sustained-speech continuity.
 * Ignores brief transient spikes (coughs, keyboard clicks) and steady ambient noise (TV, vehicle, music),
 * while triggering immediate interruption on sustained near-field speech (>= minSustainedMs).
 */
export class AdaptiveBargeInDetector {
  private noiseFloor = 0.008;
  private sustainedMs = 0;
  private lastSpeechAt = 0;

  constructor(
    private readonly minSpeechRms = 0.042,
    private readonly noiseMultiplier = 2.6,
    private readonly minSustainedMs = 160,
  ) {}

  reset() {
    this.sustainedMs = 0;
  }

  get currentNoiseFloor() {
    return this.noiseFloor;
  }

  process(rms: number, frameMs: number, isSpeaking: boolean, now = Date.now()): 'ignore' | 'duck' | 'interrupt' {
    const safeRms = Number.isFinite(rms) && rms >= 0 ? rms : 0;
    const safeMs = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : 80;
    const threshold = Math.max(this.minSpeechRms, this.noiseFloor * this.noiseMultiplier);

    if (!isSpeaking) {
      // Adapt noise floor quickly downward and slowly upward when idle.
      const alpha = safeRms < this.noiseFloor ? 0.25 : 0.06;
      this.noiseFloor = Math.max(0.003, Math.min(0.12, this.noiseFloor * (1 - alpha) + safeRms * alpha));
      this.sustainedMs = 0;
      return 'ignore';
    }

    if (safeRms >= threshold) {
      this.sustainedMs += safeMs;
      this.lastSpeechAt = now;
      if (this.sustainedMs >= this.minSustainedMs) {
        this.sustainedMs = 0;
        return 'interrupt';
      }
      return 'duck';
    }

    // Gentle upward noise adaptation during speaking when signal is below speech threshold.
    if (safeRms < threshold * 0.75) {
      this.noiseFloor = Math.max(0.003, Math.min(0.12, this.noiseFloor * 0.95 + safeRms * 0.05));
    }
    this.sustainedMs = 0;
    return 'ignore';
  }

  hadRecentNearFieldSpeech(now = Date.now(), windowMs = 900): boolean {
    return now - this.lastSpeechAt <= windowMs;
  }
}

/** Words a sentence doesn't end on: when a pause comes right after one, the speaker is mid-thought. */
const TRAILING = new Set(('and but or so because cause cuz um uh umm uhh er like the a an to with for of my your our his her their ' +
  'if then when while that which who also plus about in on at from into than as is are was were be can could would should will ' +
  'need want wanna gonna just maybe actually basically every each this these those some any').split(' '));
/** True when a finished transcript sounds cut off ("move my range day to, um", "and then the…"): wait briefly for more. */
export function soundsUnfinished(text: string): boolean {
  const t = String(text ?? '').trim();
  if (!t || /\?\s*$/.test(t)) return false;
  if (/(,|…|\.\.\.|-|–|—)\s*$/.test(t)) return true;
  const last = t.replace(/[.!]+$/, '').toLowerCase().match(/[\p{L}']+$/u)?.[0];
  return !!last && TRAILING.has(last);
}
/** How long Alice waits for the rest of an unfinished sentence before answering what she has. */
export const UNFINISHED_HOLD_MS = 1600;
/** After they start talking again, the held words are answered anyway if nothing usable arrives in this time. */
export const HELD_FALLBACK_MS = 8000;

/** Local on-device acoustic telemetry (never stores audio or transcripts; tunes barge-in & tracks latency). */
export class AcousticTelemetry {
  private ttfbSamples: number[] = [];
  private bargeInRms: number[] = [];
  private ducks = 0;
  private interrupts = 0;
  private reconnects = 0;
  private lastNoiseFloor = 0;
  private turnStartAt = 0;

  markTurnStart(now = Date.now()) { this.turnStartAt = now; }
  markFirstAudio(now = Date.now()) {
    if (!this.turnStartAt) return;
    const ms = Math.max(0, Math.min(30_000, now - this.turnStartAt));
    this.turnStartAt = 0;
    this.ttfbSamples.push(ms);
    if (this.ttfbSamples.length > 60) this.ttfbSamples.shift();
  }
  recordBargeIn(kind: 'duck' | 'interrupt', rms: number, noiseFloor: number) {
    if (kind === 'duck') this.ducks++;
    else {
      this.interrupts++;
      if (Number.isFinite(rms)) {
        this.bargeInRms.push(Math.round(rms * 10000) / 10000);
        if (this.bargeInRms.length > 60) this.bargeInRms.shift();
      }
    }
    if (Number.isFinite(noiseFloor)) this.lastNoiseFloor = Math.round(noiseFloor * 10000) / 10000;
  }
  recordReconnect() { this.reconnects++; }

  snapshot() {
    const sorted = [...this.ttfbSamples].sort((a, b) => a - b);
    const pct = (p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : null;
    const avgRms = this.bargeInRms.length ? Math.round((this.bargeInRms.reduce((s, x) => s + x, 0) / this.bargeInRms.length) * 10000) / 10000 : null;
    return {
      turnsMeasured: sorted.length,
      ttfbP50Ms: pct(0.5),
      ttfbP95Ms: pct(0.95),
      lastTtfbMs: this.ttfbSamples.at(-1) ?? null,
      bargeInInterrupts: this.interrupts,
      bargeInDucks: this.ducks,
      avgInterruptRms: avgRms,
      lastNoiseFloor: this.lastNoiseFloor,
      reconnects: this.reconnects,
    };
  }
}
