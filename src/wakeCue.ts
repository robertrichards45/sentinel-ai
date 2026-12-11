import * as Speech from 'expo-speech';

/** Local acknowledgement. The caller keeps the microphone stream muted until it ends. */
export function speakWakeCue(): Promise<void> {
  return new Promise(resolve => {
    const finish = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { void Speech.stop().catch(() => {}); finish(); }, 2200);
    try {
      Speech.speak('I’m listening.', { language: 'en-US', useApplicationAudioSession: true,
        onDone: finish, onStopped: finish, onError: finish });
    } catch { finish(); }
  });
}
