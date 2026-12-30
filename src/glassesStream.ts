/** Stream glasses Opus frames incrementally (O(1) per pump with 2-frame pre-roll instead of O(n^2) full-turn re-decode). */
import { decodeAudioData } from 'react-native-audio-api';
import { opusToOgg } from './oggOpus';
import { live } from './live';
import { getSettings } from './settings';
import { VoiceGeneration } from './voiceLifecycleCore';

const generation = new VoiceGeneration();
const SAMPLES_PER_FRAME = 320; // 20 ms at 16 kHz
const PREROLL_FRAMES = 2;

let frames: Uint8Array[] = [];
let decodedFrameIdx = 0;
let sentSamples = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let decoding: Promise<void> | null = null;
let active = false;
let token = 0;

const current = (t: number) => generation.current(t) && !getSettings().privacyMode;

function pump(t: number, final = false): Promise<void> {
  if (decoding) return decoding;
  if (!current(t) || decodedFrameIdx >= frames.length) return Promise.resolve();
  // Keep 2 frames in reserve while streaming for Opus decode overlap unless finalizing.
  const endIdx = final ? frames.length : Math.max(decodedFrameIdx, frames.length - 1);
  if (endIdx <= decodedFrameIdx) return Promise.resolve();

  const preStart = Math.max(0, decodedFrameIdx - PREROLL_FRAMES);
  const preCount = decodedFrameIdx - preStart;
  const slice = frames.slice(preStart, endIdx);
  const task = (async () => {
    try {
      const ogg = opusToOgg(slice);
      const buf = await decodeAudioData(ogg.buffer.slice(ogg.byteOffset, ogg.byteOffset + ogg.byteLength) as ArrayBuffer, 16000);
      if (!current(t)) return;
      const pcm = buf.getChannelData(0);
      const skip = Math.min(pcm.length, preCount * SAMPLES_PER_FRAME);
      if (pcm.length > skip && live.sendAudio16k(pcm.subarray(skip))) {
        decodedFrameIdx = endIdx;
        sentSamples += pcm.length - skip;
      }
    } catch {}
  })();
  decoding = task;
  void task.finally(() => { if (decoding === task) decoding = null; });
  return task;
}

export function streamAbort() {
  if (sentSamples > 0) live.clearExternalAudio();
  generation.invalidate();
  active = false;
  frames = [];
  decodedFrameIdx = 0;
  sentSamples = 0;
  if (timer) { clearInterval(timer); timer = null; }
}

export function streamStart() {
  streamAbort();
  token = generation.begin();
  active = true;
  const t = token;
  timer = setInterval(() => { if (active && current(t)) void pump(t); }, 250);
}

export function streamFrames(f: Uint8Array[]) {
  if (active && current(token)) frames.push(...f.slice(0, Math.max(0, 750 - frames.length)));
}

export async function streamEnd() {
  if (!active) return;
  const t = token;
  active = false;
  if (timer) { clearInterval(timer); timer = null; }
  if (decoding) await decoding;
  if (!current(t)) return;
  await pump(t, true);
  if (current(t) && sentSamples > 0) live.endAudio();
  if (current(t)) { frames = []; decodedFrameIdx = 0; sentSamples = 0; }
}

export const streaming = () => active;
