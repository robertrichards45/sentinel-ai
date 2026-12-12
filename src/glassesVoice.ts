import { liveWanted } from './live';
import { note } from './diary';
/**
 * Talk to Alice through the glasses themselves (verified protocol, see src/protocol.ts and DIAGNOSTIC_LOG 22):
 * press the glasses button -> the glasses stream your voice from THEIR microphone over Bluetooth as Opus -> Alice answers.
 *
 * With "Conversation through the glasses" on, Alice drives the glasses the way the official app does:
 *   button pressed -> ackButton + micOn -> Alice notices when you stop talking -> micOff -> answer
 *   -> micOn again for a follow-up -> if you say nothing for a few seconds -> micOff + endSession.
 * With it off, Alice only listens to whatever the glasses send by themselves (as in 0.7).
 * Runs app-wide (any tab, and in the background while connected).
 */
import { Buffer } from 'buffer';
import { glasses } from './ble';
import { opusToOgg } from './oggOpus';
import { ask, Exchange } from './assistant';
import { transcribeAudio } from './ai';
import { takingNotes, currentMeeting, stopNotes } from './meetingNotes';
import { offlineNow } from './netState';
import { offlineTurn } from './offline';
import { live, liveReady } from './live';
import { streamStart, streamFrames, streamEnd, streamAbort, streaming } from './glassesStream';
import { getSettings,onSettings,contextRevision } from './settings';
import {VoiceGeneration,canFollowUp} from './voiceLifecycleCore';
import { onSpeaking, stopSpeaking, speak } from './voice';
import { setSessionCheck } from './micState';
import { isAsleep, wakeUp, whenSleeping } from './quiet';

type Listener = { state?: (s: 'listening' | 'thinking' | 'idle') => void; exchange?: (e: Exchange) => void; error?: (m: string) => void };
const listeners = new Set<Listener>();
export const onGlassesVoice = (l: Listener) => { listeners.add(l); return () => { listeners.delete(l); }; };
const emit = <K extends keyof Listener>(k: K, v: Parameters<NonNullable<Listener[K]>>[0]) => listeners.forEach((l) => (l[k] as any)?.(v));

const FRAME_MS = 40;
const SILENCE_END_MS = 1250; // pause that ends your turn
const FOLLOW_UP_MS = 7000; // how long Alice waits for a follow-up before ending the conversation
const MAX_TURN_MS = 30000;

const generation=new VoiceGeneration();
let sessionToken=0;
const current=(t:number)=>generation.current(t)&&!isAsleep()&&!getSettings().privacyMode;
let recording = false;
let frames: Uint8Array[] = [];
let session = false; // Alice is driving the glasses' mic (conversation mode)
let heard = false; // this session produced at least one turn
let processing = false;
let closingSession:Promise<unknown>|null=null; // a turn is being answered; ignore new audio until it's done
let liveByGlasses = false; // the live conversation was opened for the glasses button (no phone mic)
let liveIdle: ReturnType<typeof setTimeout> | null = null;
let spoke = 0; // ms of speech in this turn
let quiet = 0; // ms of trailing silence
let followUpTimer: ReturnType<typeof setTimeout> | null = null;
export const glassesVoiceActive = () => session||recording||processing;
/** A glasses-button conversation is in progress (the glasses keep their busy flag up the whole time). */
export const glassesSessionActive = () => session || recording || processing;

const drive = () => getSettings().glassesConversation;
const cmd = (c: Parameters<typeof glasses.glassesCommand>[0]) => glasses.glassesCommand(c).catch(() => {});
const isSilent = (f: Uint8Array) => f.length <= 3; // the glasses send 1-byte frames when nothing is said
let speaking = false;
onSpeaking((on) => { speaking = on; });

const liveUp = () => live.state === 'listening' || live.state === 'speaking' || live.state === 'thinking';
/** Open the live conversation in advance (on the button press), so it's ready by the time you finish talking. */
function warmLive() {
  if (!liveWanted() || isAsleep() || getSettings().privacyMode) return;
  if (live.state === 'off' || live.state === 'error') { liveByGlasses = true; live.start({ mic: false }); }
  if (liveIdle) { clearTimeout(liveIdle); liveIdle = null; }
}

function startTurn() {
  if(recording||closingSession||getSettings().privacyMode||isAsleep())return;
  sessionToken=generation.begin();
  recording = true; frames = []; spoke = 0; quiet = 0;
  // Stream your voice into the live conversation while you talk (no speech-to-text step afterwards).
  if (liveWanted() && liveUp() && !live.useMic) streamStart();
  emit('state', 'listening');
}

function endSession() {
  generation.invalidate();streamAbort();recording=false;frames=[];
  if (followUpTimer) { clearTimeout(followUpTimer); followUpTimer = null; }
  // Close the glasses' live conversation after 90 s without use (saves AI cost; reopening takes ~1.5 s).
  if (liveByGlasses) { if (liveIdle) clearTimeout(liveIdle); liveIdle = setTimeout(() => { if (liveByGlasses && !session) { liveByGlasses = false; live.stop(); } }, 90000); }
  if (!session) return;
  session = false;
  const closing=cmd('micOff').then(()=>cmd('endSession'));
  closingSession=closing;void closing.finally(()=>{if(closingSession===closing)closingSession=null;});
}

async function followUp(t:number) {
  // After Alice has finished speaking, open the glasses mic again for a follow-up.
  // Wait until Alice has finished talking (normal voice or live conversation), plus a short gap, so the
  // glasses' mic doesn't pick up her own voice.
  const started=Date.now(),busy=()=>speaking||live.state==='speaking'||live.state==='thinking';
  while(current(t)&&session&&busy()&&Date.now()-started<30000)await new Promise(r=>setTimeout(r,200));
  if(!current(t)||!session)return;
  if(!canFollowUp(current(t),busy(),Date.now()-started)){endSession();return;}
  await new Promise(r=>setTimeout(r,500));
  if(!current(t)||!session)return;
  if(busy()){endSession();return;}
  // Reserve the next turn before enabling the native mic. A synchronous voice event must not reset it.
  startTurn();const next=sessionToken;
  await cmd('micOn');
  if(!current(next)||!session||!recording)return;
  followUpTimer=setTimeout(()=>{if(current(next)&&recording&&spoke===0){emit('state','idle');endSession();}},FOLLOW_UP_MS);
}

async function finish() {
  if (!recording || processing) return;
  const t=sessionToken;
  recording = false;
  processing = true; // claim the turn before any await, so the glasses' own "mic off" signal doesn't end the session
  if (followUpTimer) { clearTimeout(followUpTimer); followUpTimer = null; }
  try {
    if (session) await cmd('micOff');
    if(!current(t))return;
    const f = frames; frames = [];
    const said = f.filter((x) => !isSilent(x)).length;
    const wasStreaming = streaming();
    if (said < 5 || getSettings().privacyMode) { if (wasStreaming) streamAbort(); emit('state', 'idle'); endSession(); return; } // nothing said
    heard = true; emit('state', 'thinking');
    const tEnd = Date.now();
    if (wasStreaming && liveUp()) {
      // Fastest path: the AI already heard you live; just tell it you're done.
      await streamEnd();
      if(!current(t))return;
      const t0 = Date.now();
      while (current(t)&&Date.now() - t0 < 7000 && live.state === 'listening') await new Promise((r) => setTimeout(r, 80));
      if(!current(t))return;
      if (live.state === 'speaking' || live.state === 'thinking') {
        const first = await waitLiveReply(t);
        note('reply-timing', { path: 'live-stream', firstVoiceMs: first ? first - tEnd : null });
        return;
      }
      // Audio was already submitted. Do not automatically replay a potentially actionable request.
      note('stream-no-reply');emit('error','No reply confirmed. Please check the result before repeating your request.');endSession();return;
    }
    note('glasses-turn', { speechMs: spoke, frames: f.length });
    const audio = { mime: 'audio/ogg', base64: Buffer.from(opusToOgg(f)).toString('base64') };
    // Fast path: answer through the live conversation (streams Alice's voice as it is generated, ~2-3 s)
    // instead of the one-question path (whole answer, then a separate voice step, 5-10 s).
    const useLive = liveWanted();
    if (isAsleep()) { emit('state', 'idle'); endSession(); return; }
    if (useLive && (live.state === 'off' || live.state === 'error')) { liveByGlasses = true; live.start({ mic: false }); }
    if (liveIdle) { clearTimeout(liveIdle); liveIdle = null; }
    if (useLive || (live.state !== 'off' && live.state !== 'error')) {
      const [text, ready] = await Promise.all([transcribeAudio(audio), liveReady()]); // in parallel
      if(!current(t))return;
      const tHeard = Date.now();
      if (text && ready) { if(!live.sendText(text, true, 'voice')){if(!isAsleep())emit('error','Conversation disconnected before the request was sent.');endSession();return;} const first = await waitLiveReply(t); note('reply-timing', { path: 'live', transcribeMs: tHeard - tEnd, firstVoiceMs: first ? first - tEnd : null }); }
      else if (text) { const ex = await ask({ text,isCurrent:()=>current(t) }); if(current(t))emit('exchange', ex); note('reply-timing', { path: 'fallback', liveReady: ready, totalMs: Date.now() - tEnd }); }
      else note('reply-timing', { path: 'live', heard: false, transcribeMs: tHeard - tEnd });
    } else {
      const ex = await ask({ audioData: audio,isCurrent:()=>current(t) });
      if(current(t))emit('exchange', ex);
      note('reply-timing', { path: 'classic', totalMs: Date.now() - tEnd });
    }
  } catch (e: any) {
    if(!current(t))return;
    note('glasses-turn-error', { msg: String(e?.message ?? e) });
    emit('error', String(e?.message ?? e));
    endSession();
  } finally {
    processing = false; emit('state', 'idle');
    // Listen for a follow-up (also after the fast streaming path, which returns early).
    if (session && current(t)) setTimeout(()=>{void followUp(t);},300); else if (isAsleep()||getSettings().privacyMode) endSession();
  }
}

/** Wait for the live reply to start and finish (or give up after 30 s). */
async function waitLiveReply(token:number): Promise<number | null> {
  const t = Date.now();
  while (current(token)&&Date.now() - t < 8000 && live.state !== 'speaking') await new Promise((r) => setTimeout(r, 100));
  const first = live.state === 'speaking' ? Date.now() : null;
  while (current(token)&&Date.now() - t < 30000 && (live.state === 'speaking' || live.state === 'thinking')) await new Promise((r) => setTimeout(r, 150));
  return first;
}

glasses.on((e: any) => {
  if(getSettings().privacyMode||closingSession)return;
  // Taking meeting notes: the glasses button means "stop notes" (ignore the first few seconds).
  if (takingNotes()) {
    if (e.kind === 'busy' && e.on && Date.now() - (currentMeeting()?.started ?? 0) > 5000) {
      note('notes-stop', { by: 'glasses-button' });
      stopNotes().then((t) => speak(t)).catch(() => {});
    }
    return;
  }
  // Button pressed while Alice is talking: cut her off and listen to you instead.
  if (e.kind === 'busy' && e.on && (live.state === 'speaking' || speaking)) {
    note('cut-off', { by: 'glasses-button' });
    live.cutOff(); stopSpeaking(); wakeUp();
    return;
  }
  // No signal: the glasses button still works for the basics (on-device listening, iPhone voice).
  if (e.kind === 'busy' && e.on && drive() && !session && !recording && !processing && offlineNow()) {
    wakeUp();note('offline-button',{});const token=generation.begin();
    cmd('ackButton').finally(()=>{if(current(token))void offlineTurn();});
    return;
  }
  if (e.kind === 'busy' && e.on && drive() && !session && !recording && !processing) {
    // Button pressed: answer it the way the official app does, then switch the glasses mic on.
    wakeUp(); // pressing the button is you asking for Alice
    session = true; heard = false;sessionToken=generation.begin();const t=sessionToken;
    warmLive();
    cmd('ackButton').then(() => setTimeout(() => { if (session&&current(t)) void cmd('micOn'); }, 300));
  } else if (e.kind === 'busy' && !e.on && session && !recording && !processing && !heard) {
    endSession(); // glasses closed the session before anything was said (or it was only a photo)
  } else if (e.kind === 'voice') {
    if (e.on) { if (!recording && !processing&&!isAsleep()&&(session||!drive())) startTurn(); }
    else finish();
  } else if (e.kind === 'voiceAudio') {
    if (processing) return; // still answering the last turn
    if ((isAsleep()||drive()) && !session) return; // unsolicited audio must not reopen a stopped managed session
    if (!recording) startTurn(); // start record missed
    if(!recording)return;
    const incoming=(e.frames as Uint8Array[]).slice(0,Math.max(0,750-frames.length));
    frames.push(...incoming);
    streamFrames(incoming);
    for (const f of incoming) {
      if (isSilent(f)) quiet += FRAME_MS; else { spoke += FRAME_MS; quiet = 0; if (followUpTimer) { clearTimeout(followUpTimer); followUpTimer = null; } }
    }
    // In conversation mode Alice decides when you've finished (the glasses keep streaming until told to stop).
    if ((session&&spoke>=300&&quiet>=SILENCE_END_MS)||frames.length*FRAME_MS>=MAX_TURN_MS)void finish();
  } else if (e.kind === 'voiceEnd') {
    finish();
  }
});

setSessionCheck(glassesSessionActive);

// "Stop listening": close the glasses conversation right away and stop the live session it opened.
function stopGlasses(){
  recording = false; frames = [];
  endSession();
  if (liveByGlasses) { liveByGlasses = false; live.stop(); }
  emit('state', 'idle');
}
whenSleeping(stopGlasses);
let glassesScope=contextRevision();onSettings(s=>{const changed=glassesScope!==contextRevision();glassesScope=contextRevision();if(s.privacyMode||changed)stopGlasses();});
