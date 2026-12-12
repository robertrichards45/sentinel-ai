import * as Speech from 'expo-speech';
import { speechAudio } from './ai';
import { note } from './diary';
import { openaiVoice } from './liveCore';
import { offlineNow } from './netState';
import { getSettings } from './settings';
import { playWakeAudio, VOICE_STYLES } from './voice';

const phrase = 'I’m listening.';
let cue: { key: string; audio: Promise<string | undefined> } | undefined;

/** Begin fetching as soon as the wake handoff starts, while the mic and network are preparing. */
export function prepareWakeCue() {
  const settings = getSettings();
  const selected = settings.modeVoices[settings.activeMode] || settings.voice;
  if (selected === 'iphone' || settings.privacyMode || offlineNow()) return;
  const voice = openaiVoice(selected);
  const style = VOICE_STYLES.find(item => item.id === settings.voiceStyle)?.style;
  const key = JSON.stringify([voice, style, settings.serverUrl]);
  if (cue?.key === key) return cue.audio;
  const audio = speechAudio(phrase, voice, style).then(result => result.audioBase64).catch(() => {
    if (cue?.key === key) cue = undefined;
    return undefined;
  });
  cue = { key, audio };
  return audio;
}

/** Wait briefly for Alice's selected voice. The mic stays out of the conversation until playback ends. */
export async function speakWakeCue(current = () => true): Promise<void> {
  const audio = prepareWakeCue();
  if (audio) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ready = await Promise.race([audio, new Promise<undefined>(resolve => { timer = setTimeout(resolve, 2300); })]);
    clearTimeout(timer);
    if (!current()) return;
    if (ready && !getSettings().privacyMode) {
      try {
        await playWakeAudio(ready);
        if (current()) note('wake-cue', { natural: true });
        return;
      } catch {}
    }
  }
  if (!current()) return;
  note('wake-cue', { natural: false });
  return new Promise(resolve => {
    const finish = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { void Speech.stop().catch(() => {}); finish(); }, 2200);
    try {
      Speech.speak(phrase, { language: 'en-US', useApplicationAudioSession: true,
        onDone: finish, onStopped: finish, onError: finish });
    } catch { finish(); }
  });
}
