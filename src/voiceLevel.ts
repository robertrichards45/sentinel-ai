/**
 * How loud the conversation is right now, 0..1, for the orb to move with.
 * 'you': the live microphone (about 10 readings a second). 'alice': each chunk of Alice's voice as it's decoded.
 * Readings are only levels, never audio, and nothing is stored.
 */
type Listener = (level: number, who: 'you' | 'alice') => void;
const listeners = new Set<Listener>();

/** Typical speech RMS: phone mic ~0.01–0.1, Alice's synthesized PCM ~0.05–0.25. */
const GAIN = { you: 9, alice: 4.5 } as const;

export function reportLevel(who: 'you' | 'alice', rms: number) {
  if (!listeners.size || !Number.isFinite(rms)) return;
  const v = Math.min(1, Math.max(0, Math.sqrt(rms * GAIN[who]) * 0.9));
  for (const l of listeners) { try { l(v, who); } catch { /* a listener must not break audio */ } }
}

export function rmsOf(samples: Float32Array): number {
  let e = 0;
  const step = samples.length > 4800 ? 4 : 1; // a sample of a long chunk is plenty for a level
  let n = 0;
  for (let i = 0; i < samples.length; i += step) { e += samples[i] * samples[i]; n++; }
  return Math.sqrt(e / Math.max(1, n));
}

export function onLevel(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
