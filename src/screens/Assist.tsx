import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Linking, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { throwToDesktop, onBackFromComputer, rememberComputerTurns, takeAliceBack, desktopOnline } from '../desktop';
import { onComputerJobDone } from '../computerJobs';
import { showBriefingWith } from '../morningBriefing';
import { runAction } from '../actions';
import { onConversationalCard, recentConversationalCards, type CardAction, type ConversationalCard } from '../conversationalCardsCore';
import { ConversationCardView } from './ConversationCard';
import { useAudioRecorder } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { Attachment } from '../ai';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { ask, Exchange } from '../assistant';
import { allModes } from '../modeStore';
import { onListenRequest } from '../triggers';
import { prepareWakeCue, speakWakeCue } from '../wakeCue';
import { setLastAttachment } from '../attachments';
import { offlineNow } from '../netState';
import { offlineTurn,offlineListening,onOfflineListening,cancelOffline } from '../offline';
import { live, LiveState, LiveLine, liveBlocked } from '../live';
import { onGlassesVoice } from '../glassesVoice';
import {isolated} from '../contextScopeCore';
import { updateSettings,contextRevision,onSettings,getSettings } from '../settings';
import { useSettings } from '../hooks';
import { setPhoneMic } from '../micState';
import { goToSleep, wakeUp, isAsleep, isDeepAsleep, whenSleeping, whenWoken } from '../quiet';
import { VOICE_PRESET, enableVoiceSession, chooseInput, stopSpeaking, prepareRecorder, onSpeaking, speak } from '../voice';
import { Orb, VoiceBars, OrbState } from '../Orb';
import { LiveCamera } from '../LiveCamera';
import { onLook, onAsk } from '../triggers';
import { Btn, C, Card, F, FeaturePanel, Glass, Ionicons, Pill, S, Surface, tick } from '../ui';
import { CoverGlance } from './CoverGlance';
import { PhotoReview } from './PhotoReview';
import { friendlyError } from '../friendlyErrorCore';

const HINT: Record<string, string> = {
  general: 'Ask anything. Try "remind me to call the VA at 9 tomorrow".',
  research: 'Ask a question that needs the web. Alice checks sources and says where they disagree.',
  vision: 'Tap Take photo (or pick a glasses photo), then ask about it by voice.',
  reader: 'Tap Take photo of the page, or Read a file. Alice reads it aloud.',
  scene: 'Hold and say "what should I watch out for".',
  mechanic: 'Take a photo of the problem, then describe it.',
  electronics: 'Take a photo of the board, then describe the fault.',
  pc: 'Point at the error message and ask what it means.',
  navigator: 'Try "where am I" or "walking directions to…".',
};

export default function Assist({ variant = 'full', onOpenApp, orbSize = 250, paneWidth }: {
  variant?: 'full' | 'cover'; onOpenApp?: () => void; orbSize?: number; paneWidth?: number;
} = {}) {
  const s = useSettings();
  const rec = useAudioRecorder(VOICE_PRESET);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localOn,setLocalOn]=useState(offlineListening());
  useEffect(()=>onOfflineListening(setLocalOn),[]);
  const starting=useRef(false);
  const [speaking, setSpeakingState] = useState(false);
  const [mic, setMic] = useState('');
  const [typed, setTyped] = useState('');
  const {width,height,fontScale}=useWindowDimensions();
  const displayOrb = Math.min(orbSize, Math.max(1, Math.round(Math.min((paneWidth ?? width) * 0.33, height * 0.17))));
  const compact = paneWidth !== undefined && paneWidth < 340;
  const sidePadding = compact ? 10 : 20;
  const [photoOpen, setPhotoOpen] = useState(false);
  const [pcOnline, setPcOnline] = useState(false);
  const isIso = isolated(s);
  useEffect(() => {
    let alive = true;
    const checkPc = () => { if (!s.privacyMode && !isIso) void desktopOnline().then((on) => { if (alive) setPcOnline(on); }).catch(() => {}); };
    checkPc();
    const id = setInterval(checkPc, 45_000);
    return () => { alive = false; clearInterval(id); };
  }, [s.privacyMode, isIso]);
  const [idleMode, setIdleMode] = useState(() => isDeepAsleep() ? 'sleeping' : isAsleep() ? 'standby' : 'ready');
  useEffect(() => {
    const offSleep = whenSleeping(() => setIdleMode(isDeepAsleep() ? 'sleeping' : 'standby'));
    const offWake = whenWoken(() => setIdleMode('ready'));
    return () => { offSleep(); offWake(); };
  }, []);
  const [toolsOpen,setToolsOpen]=useState(false);
  const [log, setLog] = useState<Exchange[]>([]);
  const [err, setErrRaw] = useState('');
  // Plain English on screen; hiccups she recovers from show nothing.
  const setErr = useCallback((m: string) => setErrRaw(m ? friendlyError(m) ?? '' : ''), []);
  const [attached, setAttached] = useState<Attachment | null>(null);
  const lastPhoto = useRef<string | undefined>(undefined);
  const [liveState, setLiveState] = useState<LiveState>(live.state);
  const [liveNote, setLiveNote] = useState(live.detail);
  const [lines, setLines] = useState<LiveLine[]>(live.lines);
  const [caption, setCaption] = useState({ you: '', alice: '' });
  const liveOn = liveState !== 'off' && liveState !== 'error';
  // Live voice is used unless it's turned off or Google refused it (out of credit): then one question at a time.
  const restricted=isolated(s);
  const useLive = !restricted&&s.liveConversation && !liveBlocked();
  const localRoute=localOn||s.privacyMode||offlineNow();
  const fallbackRef = useRef<() => void>(() => {});
  useEffect(() => live.subscribe({
    state: (st, detail) => {
      setLiveState(st);
      if (st === 'error' && (liveBlocked() || offlineNow())) { setErr(''); setLiveNote(detail ?? ''); setTimeout(() => fallbackRef.current(), 400); return; }
      if (st === 'error') setErr(detail ?? 'The conversation stopped.'); else setLiveNote(detail ?? '');
    },
    line: () => setLines(live.lines),
    caption: setCaption,
  }), []);
  const [glassesNote, setGlassesNote] = useState('');
  useEffect(() => onGlassesVoice({
    state: (st) => setGlassesNote(st === 'listening' ? 'Listening through your glasses…' : st === 'thinking' ? 'Thinking…' : ''),
    exchange: (ex) => setLog((l) => [ex, ...l].slice(0, 30)),
    error: (m) => setErr(m),
  }), []);
  const toggleLive = async (announceReady = false) => {
    if(offlineListening()){goToSleep();cancelOffline();return;}
    if(live.state!=='off'&&live.state!=='error'){goToSleep();await live.stop();return;}
    if(starting.current){goToSleep();return;}
    starting.current=true;wakeUp();
    try{if(s.privacyMode||offlineNow()){if(!isAsleep())void offlineTurn(announceReady);return;}
    if(isAsleep())return;stopSpeaking();setErr('');setLiveNote('');await live.start({ announceReady });}finally{starting.current=false;}
  };
  const mode = allModes().find((m) => m.id === s.activeMode) ?? allModes()[0];
  const listeningRef = useRef(false);
  const pressingRef = useRef(false);
  const handsFreeRef = useRef(false);
  const pressedAt = useRef(0);
  const vad = useRef<ReturnType<typeof setInterval> | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  useEffect(() => onSpeaking(setSpeakingState), []);

  const run = async (o: Parameters<typeof ask>[0]) => {
    const scope=contextRevision();if(busy)return;setBusy(true);setErr('');
    try {const ex=await ask({file:restricted?undefined:attached??undefined,...o,modeId:mode.id,isCurrent:()=>scope===contextRevision()});if(scope===contextRevision())setLog(l=>[ex,...l].slice(0,30));}
    catch(e:any){if(scope===contextRevision())setErr(String(e?.message??e));}
    finally { setBusy(false); }
  };

  /** Hands-free: listen until you stop talking (1.4 s of quiet), give up after 7 s of silence, max 20 s. */
  const watchSilence = () => {
    const t0 = Date.now(); let heard = false; let quietSince = 0;
    if (vad.current) clearInterval(vad.current);
    vad.current = setInterval(() => {
      if (!listeningRef.current) { clearInterval(vad.current!); vad.current = null; return; }
      const db = rec.getStatus().metering ?? -160;
      const now = Date.now();
      if (db > -38) { heard = true; quietSince = 0; } else if (heard && !quietSince) quietSince = now;
      if ((heard && quietSince && now - quietSince > 1400) || now - t0 > 20000) finish();
      else if (!heard && now - t0 > 7000) { cancel(); }
    }, 150);
  };
  const listenHandsFree = async (announceReady = false) => {
    if(isAsleep()||listeningRef.current||busy||offlineListening())return;
    if(s.privacyMode||offlineNow()){void offlineTurn(announceReady);return;}
    handsFreeRef.current = true; setHandsFree(true);
    pressingRef.current = true;
    await start(true, announceReady);
    pressingRef.current = false;
    if (listeningRef.current) watchSilence();
  };
  const cancel = async () => {
    pressingRef.current=false;if(vad.current){clearInterval(vad.current);vad.current=null;}
    listeningRef.current = false; setListening(false); handsFreeRef.current = false; setHandsFree(false);
    try { await rec.stop(); } catch {}
    setPhoneMic(false);
  };
  const finish = () => { handsFreeRef.current = false; setHandsFree(false); stop(true); };
  fallbackRef.current = () => { if(isAsleep())return;if(s.privacyMode||offlineNow()){void offlineTurn();return;}speak("My live voice isn't available right now, so I'll answer one question at a time. Go ahead.").catch(() => {}).finally(() => {if(!isAsleep())void listenHandsFree();}); };
  const [look, setLook] = useState(false);
  useEffect(()=>{let scope=contextRevision();return onSettings(()=>{if(scope===contextRevision())return;scope=contextRevision();goToSleep();void cancel();cancelOffline();stopSpeaking();setLog([]);setLines([]);setAttached(null);setLastAttachment(null);lastPhoto.current=undefined;setLook(false);setTyped('');setErr('');});},[]);
  useEffect(() => onLook((on) => setLook(on)), []);
  // A shortcut on Home ("What's my day?"): in a live conversation she hears it as if you said it.
  const askRef = useRef<(t: string) => void>(() => {});
  askRef.current = (t: string) => { if (liveOn) live.sendText(t, true); else run({ text: t }); };
  useEffect(() => onAsk((t) => askRef.current(t)), []);
  const listenHandlerRef = useRef<(announceReady?: boolean) => void>(() => {});
  listenHandlerRef.current = (announceReady) => {
    if (offlineListening()) return;
    wakeUp();
    if (s.privacyMode || offlineNow()) void offlineTurn(announceReady);
    else if (useLive) { if (!liveOn) void toggleLive(announceReady); }
    else void listenHandsFree(announceReady);
  };
  useEffect(() => onListenRequest((announceReady) => listenHandlerRef.current(announceReady)), []);
  useEffect(() => () => { if (vad.current) { clearInterval(vad.current); vad.current = null; } }, []);
  useEffect(() => {
    const active = listening || speaking || liveOn || busy;
    if (active) { void activateKeepAwakeAsync('alice-assist').catch(() => {}); }
    else { void deactivateKeepAwake('alice-assist').catch(() => {}); }
    return () => { void deactivateKeepAwake('alice-assist').catch(() => {}); };
  }, [listening, speaking, liveOn, busy]);

  const start = async (fromHandsFree = false, announceReady = false) => {
    const scope=contextRevision();
    if(!fromHandsFree){wakeUp();pressedAt.current=Date.now();handsFreeRef.current=false;}
    if(isAsleep()||offlineListening()||s.privacyMode)return;
    if (announceReady) void prepareWakeCue();
    pressingRef.current = true; setErr('');
    try {
      stopSpeaking();
      await enableVoiceSession();
      const fmt = await prepareRecorder(rec);
      setMic(`${await chooseInput(rec)}, ${fmt}`);
      if (announceReady) await speakWakeCue(() => scope===contextRevision() && !isAsleep() && pressingRef.current);
      if (scope!==contextRevision()||isAsleep()||(!pressingRef.current && !handsFreeRef.current)) return; // cancelled while preparing: no stray recording
      rec.record(); setPhoneMic(true);
      listeningRef.current = true; setListening(true);
      if (handsFreeRef.current && !fromHandsFree) watchSilence(); // quick tap landed before the mic was ready
    } catch (e: any) { setErr(String(e?.message ?? e)); }
  };
  const stop = async (force = false) => {
    const scope=contextRevision();
    pressingRef.current = false;
    const quickTap = !force && Date.now() - pressedAt.current < 400;
    // A quick tap (not a hold) switches to hands-free: keep listening until you stop talking.
    if (quickTap && !handsFreeRef.current) { handsFreeRef.current = true; setHandsFree(true); if (listeningRef.current) watchSilence(); return; }
    if (!listeningRef.current) return;
    if (!force && handsFreeRef.current) return;
    if (vad.current) { clearInterval(vad.current); vad.current = null; }
    listeningRef.current = false; setListening(false);
    await rec.stop(); setPhoneMic(false);
    // Voice never opens the camera by itself; in photo modes the last photo you took is reused.
    if (scope===contextRevision()&&rec.uri)run({audioUri:rec.uri,imageBase64:!restricted&&mode.wantsImage?lastPhoto.current:undefined});
  };


  const snap = async (fromLibrary: boolean): Promise<string | undefined> => {
    const scope=contextRevision();if(isolated(getSettings()))return;
    const opts: ImagePicker.ImagePickerOptions = { base64: true, quality: 0.6, mediaTypes: ['images'] };
    const r = fromLibrary ? await ImagePicker.launchImageLibraryAsync(opts) : await (async () => {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      return p.granted ? ImagePicker.launchCameraAsync(opts) : ({ canceled: true } as const);
    })();
    const b64 = !r.canceled && r.assets?.[0]?.base64 ? r.assets[0].base64 : undefined;
    if(scope!==contextRevision())return;
    if (b64) lastPhoto.current = b64; // follow-up voice questions are about this photo
    return b64;
  };

  /** Pick a PDF, text file or picture; Alice reads it aloud and keeps it for follow-up questions. */
  const pickFile = async () => {
    const scope=contextRevision();if(isolated(getSettings()))return;
    setErr('');
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'text/*', 'image/*'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    if ((a.size ?? 0) > 8_000_000) { setErr('That file is over 8 MB. Try a smaller PDF or a photo of the page.'); return; }
    const ext = (a.name.split('.').pop() ?? '').toLowerCase();
    const mime = a.mimeType && a.mimeType !== 'application/octet-stream' ? a.mimeType
      : ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ['jpg', 'jpeg'].includes(ext) ? 'image/jpeg' : ext === 'md' ? 'text/markdown' : ext === 'csv' ? 'text/csv' : 'text/plain';
    const file: Attachment = { mime: mime.startsWith('text/') && !['text/plain', 'text/markdown', 'text/csv', 'text/html'].includes(mime) ? 'text/plain' : mime, base64: await new File(a.uri).base64(), name: a.name };
    if(scope!==contextRevision())return;
    setAttached(file);
    setLastAttachment(file);
    run({ file });
  };

  const liveOrb: Record<LiveState, OrbState> = { off: 'idle', error: 'idle', connecting: 'thinking', listening: 'listening', thinking: 'thinking', speaking: 'speaking' };
  const liveStatus: Record<LiveState, string> = { off: 'Tap Alice to start talking', error: 'Tap Alice to try again', connecting: liveNote || 'Connecting…', listening: 'Listening… just talk', thinking: liveNote || 'Got it. Thinking…', speaking: 'Speaking · just talk to interrupt' };
  const state: OrbState = localOn || listening ? 'listening' : busy ? 'thinking' : liveOn && useLive ? liveOrb[liveState] : speaking ? 'speaking' : 'idle';
  const status = localOn ? 'Local voice session · tap to stop' : listening ? (handsFree ? 'Listening… just talk' : 'Listening… let go to send') : busy ? 'Thinking…' : liveOn && useLive ? liveStatus[liveState] : speaking ? 'Speaking · tap Alice to stop' : idleMode === 'sleeping' ? 'Microphone paused' : idleMode === 'standby' ? 'Conversation ended' : useLive && liveState==='error' ? 'Ready to try again' : 'Ready when you are';
  const routeLabel=restricted?'Isolated session':s.privacyMode||offlineNow()||localOn?'Local voice':useLive?'Live voice':'Voice & text';
  const submitText=()=>{const text=typed.trim();if(!text||busy||listening||localOn||offlineListening())return; if(liveOn){if(liveState==='connecting'||!live.sendText(text,true))return;}else void run({text});setTyped('');};
  const canSend=!!typed.trim()&&!busy&&!listening&&!localOn&&(!liveOn||liveState!=='connecting');
  // Swipe up on the orb to throw Alice onto the paired computer (src/desktop.ts).
  const [throwNote,setThrowNote]=useState<string|null>(null);
  const [cards, setCards] = useState<ConversationalCard[]>(() => recentConversationalCards());
  useEffect(() => onConversationalCard((c) => { setCards((prev) => [c, ...prev.filter((x) => x.id !== c.id)].slice(0, 8)); }), []);
  const handleCardAction = (act: CardAction) => {
    if (act.actionType === 'call' && act.payload?.who) void runAction({ type: 'call', who: act.payload.who } as any);
    else if (act.actionType === 'text' && act.payload?.who) void runAction({ type: 'text', who: act.payload.who, body: act.payload.body || '' } as any);
    else if (act.actionType === 'open_roster') void runAction({ type: 'show_roster', ...(act.payload?.date ? { date: act.payload.date } : {}) } as any);
    else if (act.actionType === 'track_items' && act.payload?.query) void runAction({ type: 'meeting_history', action: 'track_items', query: act.payload.query } as any);
    else if (act.actionType === 'export_meeting' && act.payload?.query) void runAction({ type: 'meeting_history', action: 'export', query: act.payload.query, format: (act.payload.format as any) || 'markdown' } as any);
    else if (act.actionType === 'open_files' && act.payload?.query) void runAction({ type: 'pc_file_search', query: act.payload.query } as any);
  };
  const [orbTouch,setOrbTouch]=useState(false); // the screen doesn't scroll while a finger is on the orb
  const flicking=useRef(false); // an orb flick took over the touch: don't treat it as hold-to-talk
  const throwY=useRef(new Animated.Value(0)).current, throwFade=useRef(new Animated.Value(1)).current, throwStretch=useRef(new Animated.Value(1)).current, throwGrow=useRef(new Animated.Value(1)).current;
  const dragTick=useRef(0);
  const throwing=useRef(false);
  const liveOnRef=useRef(liveOn);liveOnRef.current=liveOn;
  const useLiveRef=useRef(useLive);useLiveRef.current=useLive;
  const toggleLiveRef=useRef(toggleLive);toggleLiveRef.current=toggleLive;
  const throwPan=useRef(PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>!throwing.current&&g.dy<-14&&Math.abs(g.dy)>Math.abs(g.dx)*1.2,
    onMoveShouldSetPanResponderCapture:(_,g)=>!throwing.current&&g.dy<-14&&Math.abs(g.dy)>Math.abs(g.dx)*1.2,
    onPanResponderGrant:()=>{flicking.current=true;dragTick.current=0;void Haptics.selectionAsync().catch(()=>{});},
    onPanResponderTerminationRequest:()=>false,
    onPanResponderMove:(_,g)=>{const up=Math.max(0,-g.dy);throwY.setValue(-up);throwFade.setValue(Math.max(0.5,1-up/700));throwGrow.setValue(1+Math.min(0.18,up/600));const step=Math.floor(up/45);if(step>dragTick.current){dragTick.current=step;void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(()=>{});}},
    onPanResponderRelease:(_,g)=>{
      const back=()=>Animated.parallel([Animated.spring(throwY,{toValue:0,useNativeDriver:true,friction:6}),Animated.timing(throwFade,{toValue:1,duration:250,useNativeDriver:true}),Animated.spring(throwGrow,{toValue:1,useNativeDriver:true})]).start();
      if(!(g.dy<-90||(g.dy<-40&&g.vy<-0.6))){back();return;}
      throwing.current=true;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(()=>{});
      // Launch: a quick crouch, then she stretches into a streak and shoots off the top.
      Animated.sequence([
        Animated.timing(throwGrow,{toValue:0.9,duration:70,useNativeDriver:true}),
        Animated.parallel([
          Animated.timing(throwY,{toValue:-Math.max(700,height*1.1),duration:420,easing:Easing.in(Easing.exp),useNativeDriver:true}),
          Animated.timing(throwStretch,{toValue:2.4,duration:420,easing:Easing.in(Easing.quad),useNativeDriver:true}),
          Animated.timing(throwGrow,{toValue:0.75,duration:420,useNativeDriver:true}),
          Animated.timing(throwFade,{toValue:0,duration:420,easing:Easing.in(Easing.quad),useNativeDriver:true}),
        ]),
      ]).start();
      void throwToDesktop().then(async r=>{
        setThrowNote(r.message);
        if(r.result==='sent'){
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(()=>{});
          stopSpeaking();
          if(liveOnRef.current)await toggleLiveRef.current().catch(()=>{});
        }else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(()=>{});
        setTimeout(()=>{throwY.setValue(Math.max(600,height));throwStretch.setValue(1);throwGrow.setValue(1);Animated.parallel([Animated.spring(throwY,{toValue:0,useNativeDriver:true,friction:7}),Animated.timing(throwFade,{toValue:r.result==='sent'?0.45:1,duration:400,useNativeDriver:true})]).start(()=>{throwing.current=false;if(r.result==='sent')setTimeout(()=>Animated.timing(throwFade,{toValue:1,duration:600,useNativeDriver:true}).start(),6000);});},r.result==='sent'?1600:500);
        setTimeout(()=>setThrowNote(null),8000);
      });
    },
    onPanResponderTerminate:()=>{Animated.spring(throwY,{toValue:0,useNativeDriver:true}).start();throwFade.setValue(1);throwGrow.setValue(1);throwStretch.setValue(1);},
  })).current;
  // Back from the computer: she flies in from the top and the conversation carries on here.
  // A job the phone handed to the computer finished: show it, and say it if she isn't busy talking.
  useEffect(()=>onComputerJobDone(text=>{setLog(l=>[{you:'',alice:text,outcomes:[],mode:'computer',t:Date.now(),via:'computer'} as Exchange,...l].slice(0,30));if(!isAsleep())void speak(text).catch(()=>{});}),[]);
  // Tapped the morning-briefing notification: build today's briefing and show it (read aloud only when asked).
  useEffect(()=>showBriefingWith(()=>{void runAction({type:'briefing'} as any).then(text=>{if(typeof text==='string'&&text)setLog(l=>[{you:'Good morning',alice:text,outcomes:[],mode:'general',t:Date.now(),via:'briefing'} as Exchange,...l].slice(0,30));}).catch(()=>{});}),[]);
  useEffect(()=>onBackFromComputer(b=>{
    void rememberComputerTurns(b.history);
    throwing.current=true;
    throwY.setValue(-Math.max(700,height));throwStretch.setValue(2);throwGrow.setValue(0.8);throwFade.setValue(0);
    Animated.parallel([
      Animated.spring(throwY,{toValue:0,useNativeDriver:true,friction:6,tension:50}),
      Animated.timing(throwStretch,{toValue:1,duration:500,easing:Easing.out(Easing.cubic),useNativeDriver:true}),
      Animated.spring(throwGrow,{toValue:1,useNativeDriver:true,friction:5}),
      Animated.timing(throwFade,{toValue:1,duration:350,useNativeDriver:true}),
    ]).start(()=>{throwing.current=false;});
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(()=>{});
    setThrowNote('Alice is back from your computer.');setTimeout(()=>setThrowNote(null),8000);
    setTimeout(()=>{if(useLiveRef.current&&!liveOnRef.current)void toggleLiveRef.current(true).catch(()=>{});},900);
  }),[height]);
  const hint = restricted?'Isolated · one question at a time, no saved personal context or assistant actions.':mode.id === 'translator' ? `Speak, and Alice says it in ${s.translateTo}.` : HINT[mode.id] ?? mode.prompt.slice(0, 90);
  const standbyHint = !localOn && !listening && !busy && !liveOn && !speaking
    ? idleMode === 'sleeping' ? 'Tap Start talking to wake Alice.' : idleMode === 'standby' && s.heyAlice ? 'Say “Hey Alice” or tap Start talking.' : undefined
    : undefined;

  const latestVoice = (who: 'you' | 'alice') => liveOn
    ? caption[who] || lines.find(line => line.who === who)?.text
    : who === 'you' ? log[0]?.you : log[0]?.alice;
  const lastAlice = latestVoice('alice'), lastYou = latestVoice('you');
  if (variant === 'cover') {
    const active = localOn || (useLive ? liveOn : listening);
    return (
      <CoverGlance state={state} status={status} lastAlice={err || lastAlice} lastYou={err ? undefined : lastYou} isError={!!err}
        talking={active} voiceActive={localOn||(useLive ? liveState === 'listening' : listening)}
        onTalk={localOn||s.privacyMode||offlineNow()||useLive ? () => toggleLive() : () => (listeningRef.current ? finish() : speaking ? stopSpeaking() : listenHandsFree())}
        look={look} onLook={() => setLook(!look)} cameraHidden={s.cameraHidden}
        onOpenApp={onOpenApp} />
    );
  }

  return (
    <ScrollView style={S.screen} scrollEnabled={!orbTouch} contentContainerStyle={[S.pad, compact && { paddingHorizontal: sidePadding, gap: 12 }]} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 4 }}><Text accessibilityRole="header" style={S.h1}>Talk to Alice</Text><Text style={S.dim}>{routeLabel} · {mode.name}</Text>{!restricted&&mode.id!=='translator'?<Text accessibilityLiveRegion="polite" style={{color:C.cyan,fontFamily:F.medium,fontSize:13}}>Tone: {s.responseStyle} · {s.responseLength==='auto'?'Adaptive':s.responseLength} answers</Text>:null}</View>
      {restricted?<Text style={S.dim}>Isolated conversation · current question only. Uses online AI; not Privacy mode. Change in Settings.</Text>:null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: sidePadding, paddingTop: 4 }} style={{ marginHorizontal: -sidePadding }}>
        {(restricted?[]:allModes()).map((m) => {
          const on = m.id === mode.id;
          return (
            <Pressable key={m.id} onPress={() => updateSettings({ activeMode: m.id })} accessibilityRole="button" accessibilityLabel={m.name} accessibilityState={{ selected: on }}>
              {on
                ? <View style={{ paddingVertical: 11, paddingHorizontal: 15, minHeight:44, justifyContent:'center', borderRadius: 999, backgroundColor: C.violet, shadowColor: C.violet, shadowOpacity: 0.8, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } }}>
                    <Text style={{ color: '#FFFFFF', fontFamily: F.semibold, fontSize: 15 }}>{m.name}</Text>
                  </View>
                : <Surface radius={999} style={{ paddingVertical: 11, paddingHorizontal: 15, minHeight:44, justifyContent:'center', backgroundColor: 'rgba(255,255,255,0.06)' }}>
                    <Text style={{ color: C.ink, fontFamily: F.regular, fontSize: 15 }}>{m.name}</Text>
                  </Surface>}
            </Pressable>
          );
        })}
      </ScrollView>

      <FeaturePanel style={{ overflow: 'visible', zIndex: 5, ...(s.privacyMode || restricted ? { borderColor: 'rgba(255,92,122,0.55)' } : {}) }}>
      {/* State-reactive ambient aura behind the Orb */}
      <LinearGradient
        pointerEvents="none"
        colors={
          s.privacyMode || restricted ? ['rgba(255,92,122,0.18)', 'rgba(255,92,122,0.0)']
          : state === 'listening' ? ['rgba(89,216,255,0.22)', 'rgba(89,216,255,0.0)']
          : state === 'speaking' ? ['rgba(255,122,217,0.20)', 'rgba(140,107,255,0.0)']
          : state === 'thinking' ? ['rgba(255,196,107,0.18)', 'rgba(255,196,107,0.0)']
          : ['rgba(140,107,255,0.16)', 'rgba(140,107,255,0.0)']
        }
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.85 }}
        style={[StyleSheet.absoluteFill, { borderRadius: 28 }]}
      />
      <View style={{ alignItems: 'center', gap: 6 }}>
        {pcOnline && !restricted && !s.privacyMode ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(76,245,181,0.12)', borderWidth: 1, borderColor: 'rgba(76,245,181,0.28)' }}>
            <Ionicons name="chevron-up" size={13} color={C.mint} />
            <Text style={{ color: C.mint, fontFamily: F.medium, fontSize: 12 }}>Swipe up to throw to computer</Text>
          </View>
        ) : null}
        <View {...throwPan.panHandlers} onTouchStart={()=>{flicking.current=false;setOrbTouch(true);}} onTouchEnd={()=>setOrbTouch(false)} onTouchCancel={()=>setOrbTouch(false)}>
        <Pressable onPressIn={useLive||localRoute ? undefined : () => (listeningRef.current && handsFreeRef.current ? finish() : start())}
          onPressOut={useLive||localRoute ? undefined : () => { if (flicking.current) { void cancel(); return; } stop(); }}
          onPress={useLive||localRoute ? () => { if (flicking.current) return; tick(); void takeAliceBack(); toggleLive(); } : () => speaking && stopSpeaking()}
          accessibilityActions={[{name:'throw',label:'Throw Alice to your computer'}]} onAccessibilityAction={e=>{if(e.nativeEvent.actionName==='throw')void throwToDesktop().then(r=>{setThrowNote(r.message);if(r.result==='sent'&&liveOnRef.current)void toggleLiveRef.current();});}}
          accessibilityRole="button" accessibilityLabel={useLive||localRoute ? (liveOn||localOn ? 'End conversation with Alice' : 'Start conversation with Alice') : listening ? 'Listening. Release to send.' : 'Hold to talk to Alice'}>
          <Animated.View style={{transform:[{translateY:throwY},{scaleY:throwStretch},{scale:throwGrow}],opacity:throwFade}}>
            <Orb size={displayOrb} state={state} />
          </Animated.View>
        </Pressable>
        </View>
        <View style={{minHeight:32,justifyContent:'center',alignItems:'center',gap:6}}>
          {state==='listening'?<VoiceBars active/>:null}
          <Text accessibilityLiveRegion="polite" style={{fontFamily:F.display,fontSize:fontScale>1.3?19:22,color:C.ink,textAlign:'center'}}>{status}</Text>
          {(busy || state === 'thinking' || glassesNote || (liveOn && liveNote)) ? (
            <Pill dot text={glassesNote || liveNote || 'Working on it…'} color={state === 'thinking' || busy ? C.amber : C.cyan} />
          ) : null}
        </View>
        <Text style={[S.dim, { textAlign: 'center' }]}>{throwNote || standbyHint || (listening ? `Microphone: ${mic}` : hint)}</Text>
      </View>

      <Btn kind={localOn || liveOn ? 'ghost' : 'accent'} title={localOn||liveOn?'End conversation':listening?'Send recording':speaking?'Stop speaking':'Start talking'} icon={localOn||liveOn||listening||speaking?'stop-circle-outline':'mic'} disabled={busy&&!liveOn&&!listening&&!localOn} onPress={()=>{if(localOn||liveOn)void toggleLive();else if(listening)finish();else if(speaking)stopSpeaking();else{void takeAliceBack();if(useLive||localRoute)void toggleLive();else{wakeUp();void listenHandsFree();}}}}/>
      <Btn kind="ghost" icon="desktop-outline" title="Send to computer" onPress={()=>{void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(()=>{});void throwToDesktop().then(async r=>{setThrowNote(r.message);setTimeout(()=>setThrowNote(null),8000);if(r.result==='sent'){stopSpeaking();if(liveOnRef.current)await toggleLiveRef.current().catch(()=>{});}});}}/>
      {(liveOn || localOn || listening || busy || speaking) && (lastYou || lastAlice) ? (
        <Surface radius={16} style={{ padding: 12, gap: 6, backgroundColor: 'rgba(10,12,26,0.72)' }}>
          {lastYou ? <Text style={[S.dim, { color: C.cyan }]} numberOfLines={3}>You · {lastYou}</Text> : null}
          {lastAlice ? <Text style={S.body} numberOfLines={5}>Alice · {lastAlice}</Text> : null}
        </Surface>
      ) : null}
      </FeaturePanel>
      <View style={{gap:6}}>
        <Text accessibilityRole="header" style={S.h2}>Message Alice</Text>
        <Glass radius={20} style={{flexDirection:'row',alignItems:'center',paddingLeft:14,paddingRight:6,paddingVertical:6,gap:6,backgroundColor:C.surface}}>
          <TextInput style={{flex:1,minHeight:44,fontFamily:F.regular,fontSize:16,color:C.ink,paddingVertical:8}} value={typed} onChangeText={setTyped}
            placeholder="Type a question or request" placeholderTextColor={C.sub} returnKeyType="send" accessibilityLabel="Type a question" keyboardAppearance="dark" onSubmitEditing={submitText}/>
          <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{disabled:!canSend}} disabled={!canSend} onPress={submitText}
            style={{width:48,height:48,borderRadius:24,backgroundColor:canSend?C.lavender:C.surfaceRaised,alignItems:'center',justifyContent:'center'}}>
            <Ionicons name="arrow-up" size={22} color={canSend ? C.onLavender : C.sub}/>
          </Pressable>
        </Glass>
        {listening||localOn?<Text style={S.dim}>Finish the current recording before sending a typed message.</Text>:null}
      </View>
      {!restricted && !s.privacyMode ? photoOpen
        ? <PhotoReview close={() => setPhotoOpen(false)} />
        : <Btn kind="ghost" icon="images-outline" title="Review photos" onPress={() => setPhotoOpen(true)} />
        : null}

      <Pressable accessibilityRole="button" accessibilityLabel="Conversation tools" accessibilityState={{expanded:toolsOpen}} onPress={()=>setToolsOpen(v=>!v)} style={{minHeight:48,justifyContent:'center'}}>
        <View style={{flexDirection:'row',alignItems:'center',gap:10}}><Ionicons name="construct-outline" size={20} color={C.cyan}/><Text style={[S.h2,{flex:1}]}>Conversation tools</Text><Ionicons name={toolsOpen?'chevron-up':'chevron-down'} size={20} color={C.sub}/></View>
      </Pressable>
      {(toolsOpen||!!attached||look||mode.wantsImage)?<>
      <View style={[S.row, compact && { flexWrap: 'wrap' }]}>
        <Btn style={{ flex: 1 }} kind="ghost" icon="document-text-outline" title={attached ? 'Read another file' : 'Read a file'} disabled={restricted} onPress={pickFile} />
        {attached ? <Btn kind="ghost" icon="close" title="Done" onPress={() => setAttached(null)} /> : null}
      </View>
      {attached ? <Text style={[S.dim, { textAlign: 'center' }]} numberOfLines={1}>Ask anything about "{attached.name}". Tap Done to stop.</Text> : null}

      {look&&!restricted ? <LiveCamera hidden={s.cameraHidden} onClose={() => setLook(false)} /> : null}
      {useLive ? (
        <View style={[S.row, compact && { flexWrap: 'wrap' }]}>
          <Btn style={{ flex: 1 }} kind={look ? 'primary' : 'ghost'} icon={look ? 'eye-off-outline' : 'eye-outline'} title={look ? 'Stop showing Alice' : 'Show Alice (live camera)'} onPress={() => setLook(!look)} />
          <Btn kind="ghost" icon={s.cameraHidden ? 'videocam-outline' : 'videocam-off-outline'} title={s.cameraHidden ? 'Show view' : 'Hide view'} onPress={() => updateSettings({ cameraHidden: !s.cameraHidden })} />
        </View>
      ) : null}
      {mode.wantsImage || liveOn ? (
        <View style={[S.row, compact && { flexWrap: 'wrap' }]}>
          <Btn style={{ flex: 1 }} icon="camera-outline" title="Take photo" onPress={async () => { const i = await snap(false); if (i) (liveOn ? live.sendImage(i) : run({ imageBase64: i })); }} />
          <Btn style={{ flex: 1 }} kind="ghost" icon="images-outline" title="Glasses photo" onPress={async () => { const i = await snap(true); if (i) (liveOn ? live.sendImage(i) : run({ imageBase64: i })); }} />
        </View>
      ) : null}

      </>:null}

      <Text accessibilityRole="header" style={S.h2}>Conversation</Text>
      {cards.slice(0, 3).map((card) => (
        <ConversationCardView key={card.id} card={card} onAction={handleCardAction} />
      ))}
      {!lines.length&&!log.length&&!err?<Text style={S.dim}>Your messages and Alice’s responses will appear here.</Text>:null}

      {err ? (
        <Card tone="alert">
          <View style={S.row}><Ionicons name="alert-circle" size={18} color={C.red} /><Text style={[S.h2, { color: C.red, flex: 1 }]}>That didn't work</Text></View>
          <Text style={S.dim} selectable>{err}</Text>
        </Card>
      ) : null}

      {lines.map((l, index) => (
        l.who === 'you'
          ? <View key={l.t + l.who + index} style={{alignSelf:'flex-end',maxWidth:'92%',gap:4,backgroundColor:C.violetSoft,borderRadius:18,padding:12}}><Text style={{color:C.cyan,fontFamily:F.semibold,fontSize:11}}>YOU</Text><Text style={S.body} selectable>{l.text}</Text></View>
          : l.who === 'done'
            ? <View key={`${l.t}-${l.who}-${index}`} style={S.row}><Ionicons name="checkmark-circle" size={16} color={C.mint} /><Text style={[S.dim, { color: C.mint, flex: 1 }]}>{l.text}</Text></View>
            : <Surface key={`${l.t}-${l.who}-${index}`} radius={18} style={{ padding: 15, gap: 5 }}><Text style={{color:C.cyan,fontFamily:F.semibold,fontSize:11,letterSpacing:0.8}}>ALICE</Text><Text style={S.body} selectable>{l.text}</Text></Surface>
      ))}

      {log.map((e) => (
        <View key={e.t} style={{ gap: 10 }}>
          {e.you ? <View style={{alignSelf:'flex-end',maxWidth:'92%',gap:4,padding:12,borderRadius:18,backgroundColor:C.violetSoft}}><Text style={{color:C.cyan,fontFamily:F.semibold,fontSize:11,letterSpacing:0.8}}>YOU</Text><Text style={S.body} selectable>{e.you}</Text></View> : null}
          <Surface radius={18} style={{ padding: 15, gap: 8 }}>
            <Text style={{color:C.cyan,fontFamily:F.semibold,fontSize:11,letterSpacing:0.8}}>ALICE</Text><Text style={S.body} selectable>{e.alice}</Text>
            {e.outcomes.map((o, i) => (
              <View key={i} style={S.row}><Ionicons name="checkmark-circle" size={16} color={C.mint} /><Text style={[S.dim, { color: C.mint, flex: 1 }]}>{o}</Text></View>
            ))}
            {e.sources?.length ? (
              <View style={{ gap: 4, marginTop: 2 }}>
                {e.sources.slice(0, 4).map((src, i) => (
                  <Pressable key={i} onPress={() => Linking.openURL(src.url)} accessibilityRole="link" style={S.row}>
                    <Ionicons name="link-outline" size={14} color={C.cyan} />
                    <Text numberOfLines={1} style={[S.dim, { color: C.cyan, flex: 1 }]}>{src.title || src.url}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {e.via ? <Text style={[S.dim, S.tabular, { fontSize: 12, color: C.faint }]}>{e.via}{e.ms ? ` · ${(e.ms / 1000).toFixed(1)} s` : ''}</Text> : null}
          </Surface>
        </View>
      ))}
    </ScrollView>
  );
}
