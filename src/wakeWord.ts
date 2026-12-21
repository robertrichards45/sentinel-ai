import { computerHasAlice } from './desktop';
import { AppState } from 'react-native';
/**
 * "Hey Alice" wake word, without Siri. Uses Apple's on-device speech recognition (free, private, nothing
 * leaves the phone until Alice actually wakes). It listens with the PHONE's microphone while Alice is open
 * or running in the background; iOS does not allow any app to listen after it has been fully closed.
 * It steps aside whenever Alice herself is listening or talking, and restarts itself every time iOS ends a
 * recognition session (about once a minute).
 */
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { getSettings, onSettings } from './settings';
import { appMicBusy,onPhoneMic } from './micState';
import { onSpeaking } from './voice';
import { live } from './live';
import { wakeInterrupted, updateKeepAlive, setLiveCheck, off as keepAliveOff, interruptionEnded } from './keepAlive';
import { AudioManager } from 'react-native-audio-api';
import { backgroundRetryDelay } from './wakeWordCore';
import { isDeepAsleep, wakeUp, whenSleeping, whenWoken } from './quiet';
import { glassesVoiceActive } from './glassesVoice';
import { wake } from './triggers';
import { note } from './diary';
import { activationBlocked, wakeRecoveryDelay } from './wakeWordCore';
import {VoiceGeneration,canWake} from './voiceLifecycleCore';

const WAKE = /\b(hey|hi|hay|okay|ok)[\s,.!]*(alice|alyce|alis|allis|elise|alys)\b/i;
export const heardWakeWord = (t: string) => WAKE.test(t);

let running = false;
let speaking = false;
let lastWake = 0;
let enabled = false;
let timer: ReturnType<typeof setInterval> | null = null;
let startedAt = 0;
let quickFails = 0;
let activationFails = 0;
let lastRepair = 0;
let pauseUntil = 0;
let waitForForeground = false;
let requested=false;
let permissionPending=false;
let wakePending=false;
let wakeHandoff:ReturnType<typeof setTimeout>|null=null;
const generation=new VoiceGeneration();
function cancelHandoff(){generation.invalidate();wakePending=false;if(wakeHandoff){clearTimeout(wakeHandoff);wakeHandoff=null;}}
onSpeaking((on) => { speaking = on; });

const aliceBusy = () => isDeepAsleep() || speaking || appMicBusy() || glassesVoiceActive() || (live.state !== 'off' && live.state !== 'error');

function start() {
  if (running || !enabled || !requested || wakePending || aliceBusy() || waitForForeground || Date.now() < pauseUntil) return;
  running = true; startedAt = Date.now();
  if (AppState.currentState !== 'active') note('wake-start-bg', {});
  try {
    ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      addsPunctuation: false,
      contextualStrings: ['Hey Alice', 'Alice'],
      // Keep Bluetooth glasses in music-quality mode and don't stop other audio.
      iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetoothA2DP', 'mixWithOthers'], mode: 'default' },
    });
  } catch { running = false; activationFails++; pauseUntil=Date.now()+wakeRecoveryDelay(activationFails); }
}
function stop() {
  if (!running) return;
  running = false;
  try { ExpoSpeechRecognitionModule.abort(); } catch {}
}

onPhoneMic(on=>{if(on){cancelHandoff();stop();}});
ExpoSpeechRecognitionModule.addListener('result', (ev: any) => {
  const text = (ev?.results ?? []).map((r: any) => r?.transcript ?? '').join(' ');
  if (!heardWakeWord(text)||!canWake({enabled:enabled&&requested,running,busy:aliceBusy(),pending:wakePending,deep:isDeepAsleep(),elapsed:Date.now()-lastWake}))return;
  lastWake=Date.now();wakePending=true;const token=generation.begin();
  note('wake-word');
  stop();
  wakeHandoff=setTimeout(()=>{wakeHandoff=null;if(!generation.current(token))return;
    // Alice is on the computer: the computer answers, the phone stays quiet and keeps listening.
    void computerHasAlice().then(there=>{
      if(!generation.current(token))return;wakePending=false;
      if(there){note('wake-ignored-on-computer');if(enabled&&!aliceBusy())start();return;}
      if(!enabled||!requested||aliceBusy()||isDeepAsleep())return;wakeUp();wake();
    });
  },500); // let iOS release the microphone before Alice opens it
});
// If recognition keeps ending straight away, back off instead of restarting every second (each restart
// reconfigures the iPhone's audio, which can upset Bluetooth audio devices).
function ended() {
  if(!running)return; // deliberate abort or duplicate native end/error event
  running = false;
  // The matching native `end` event follows an audio-session error. Do not let it schedule another
  // background attempt after iOS has told us activation is impossible there.
  if (waitForForeground) return;
  if (Date.now() - startedAt < 5000) quickFails++; else { quickFails = 0; activationFails = 0; }
  if (quickFails >= 3) { pauseUntil = Date.now() + 60000; note('wake-paused', { quickFails }); quickFails = 0; return; }
  // iOS ends each session after about a minute. Restart right away (in the background a 1-second wait can
  // be long enough for iOS to suspend the app).
  setTimeout(() => { if (enabled && !aliceBusy()) start(); }, 200);
}
ExpoSpeechRecognitionModule.addListener('end', ended);
ExpoSpeechRecognitionModule.addListener('error', (e: any) => {
  if(!running)return;
  if (e?.error === 'interrupted') wakeInterrupted();
  // Apple does not allow a background app to activate a session that would interrupt another app.
  // Retrying once a second only repeats the same failure and churns the Bluetooth route. Wait until
  // Alice is foregrounded, where iOS permits activation, then resume normally.
  if (activationBlocked(e)) {
    running = false;
    activationFails++;
    // In the background, keep trying on a gentle backoff (5 s → 60 s) instead of waiting for Alice to be opened:
    // the other app's audio often stops (a video ends, a call hangs up) and iOS then allows the microphone again.
    const bg = AppState.currentState !== 'active';
    waitForForeground = false;
    pauseUntil = Date.now() + (bg ? backgroundRetryDelay(activationFails) : wakeRecoveryDelay(activationFails));
    note('wake-deferred', { reason: 'audio-session-busy', bg, n: activationFails });
    return;
  }
  ended();
  if (e?.error && e.error !== 'no-speech' && e.error !== 'aborted') note('wake-error', { error: e.error, msg: e.message });
});

async function setEnabled(on:boolean){
  requested=on;
  if(!on){cancelHandoff();enabled=false;if(timer){clearInterval(timer);timer=null;}stop();return;}
  if(enabled||permissionPending)return;
  permissionPending=true;
  try{
    const p=await ExpoSpeechRecognitionModule.requestPermissionsAsync().catch(()=>null);
    if(!requested||!getSettings().heyAlice||!p?.granted)return;
    enabled=true;
    if(!timer)timer=setInterval(()=>{if(aliceBusy())stop();else start();},1000);
    start();
  }finally{permissionPending=false;}
}

onSettings((s) => { setEnabled(!!s.heyAlice); });
let watchingLive = false;
export function wakeWordReady() {
  // Attach after startup resolves the shared Live → Actions → Diagnostics imports.
  if (!watchingLive) {
    live.subscribe({ state: (state) => {
      if (state === 'connecting' || state === 'off' || state === 'error') updateKeepAlive();
    } });
    watchingLive = true;
  }
  return setEnabled(!!getSettings().heyAlice);
}
/** For self-repair: is "Hey Alice" supposed to be on, and has it been idle (not listening) too long? */
export const wakeWordHealth = () => ({ enabled, running, idleMs: running ? 0 : Date.now() - startedAt, busy: aliceBusy(), paused: waitForForeground || Date.now() < pauseUntil });
export function restartWakeWord():boolean {
  if (!enabled || !requested || running || wakePending || aliceBusy() || waitForForeground || Date.now()<pauseUntil || Date.now()-lastRepair<60000) return false;
  lastRepair=Date.now();
  setTimeout(start,300);
  return true;
}

// Only an explicit full sleep pauses wake-word recognition.
whenSleeping(() => { cancelHandoff();if (isDeepAsleep()) { stop(); keepAliveOff(); note('wake-paused-by-user', {}); } });
whenWoken(() => { setTimeout(() => { if (enabled && !aliceBusy()) start(); updateKeepAlive(); }, 500); });
setLiveCheck(() => live.state !== 'off' && live.state !== 'error');

// iOS tells us when an interruption (call, Siri, another app's audio) ends or the audio route changes
// (headphones, Bluetooth, CarPlay). Restart listening straight away instead of waiting for the next retry.
function resumeAfterAudioChange(why: string) {
  if (!enabled || !requested || isDeepAsleep()) return;
  waitForForeground = false; pauseUntil = 0; quickFails = 0;
  note('wake-resume', { why });
  setTimeout(() => { if (enabled && !aliceBusy() && !running) start(); updateKeepAlive(); }, 400);
}
try {
  AudioManager.observeAudioInterruptions(true);
  AudioManager.addSystemEventListener('interruption', (e) => { if (e?.type === 'ended') { interruptionEnded(); resumeAfterAudioChange('interruption-ended'); } else note('wake-interrupted', {}); });
  AudioManager.addSystemEventListener('routeChange', (e) => { if (!running && e?.reason !== 'CategoryChange') resumeAfterAudioChange('route-' + String(e?.reason ?? '')); });
} catch { note('wake-observe-failed', {}); }
// While Alice is in the background with "Hey Alice" on, reclaim the audio session as soon as other audio goes quiet.
const reclaim = (on: boolean) => { try { AudioManager.activelyReclaimSession(on); } catch {} };

// Diagnostics: each time Alice goes to the background, record whether she can still hear you there.
AppState.addEventListener('change', (st) => {
  reclaim(st !== 'active' && !!getSettings().heyAlice && !isDeepAsleep());
  if (st === 'active' && (waitForForeground || Date.now() < pauseUntil)) {
    waitForForeground = false; pauseUntil = 0; quickFails = 0; activationFails = 0;
    setTimeout(() => { if (enabled && !aliceBusy()) start(); }, 300);
  }
  if (st === 'background') note('bg-status', { heyAlice: !!getSettings().heyAlice, enabled, running, busy: aliceBusy(), deepAsleep: isDeepAsleep(), paused: waitForForeground || Date.now() < pauseUntil, live: live.state });
});
