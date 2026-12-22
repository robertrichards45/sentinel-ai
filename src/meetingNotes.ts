/**
 * Meeting notes: "Alice, take notes." She stops talking and listens with the iPhone mic, transcribes every
 * 2 minutes in the background, and when you say stop (glasses button, the banner in the app, or 3 hours)
 * she writes a summary with decisions and action items. Notes stay on this iPhone (meetings.json).
 * Recording people can need their consent where you live; the app reminds you once when you start.
 */
import type { AudioRecorder } from 'expo-audio';
// expo-audio doesn't export the recorder class outside its hook; this is the same object useAudioRecorder makes.
import AudioModule from 'expo-audio/build/AudioModule';
import { readJsonStrict, writeJson } from './storage';
import { enableVoiceSession, enablePlaybackSession, speak, prepareRecorder, onSpeaking } from './voice';
import { transcribe, respond } from './ai';
import { live } from './live';
import { setPhoneMic } from './micState';
import { note } from './diary';
import {getSettings,contextRevision,onSettings} from './settings';
import {isolated} from './contextScopeCore';
import {MeetingChunk,orderedTranscript,meetingAllowed,summaryInput,type MeetingSegment,type MeetingMinutes,parseMinutes,minutesText,timestampedTranscript} from './meetingCore';

export type Meeting = { id: string; title: string; started: number; ended?: number; transcript: string; summary?: string; segments?: MeetingSegment[]; minutes?: MeetingMinutes; pausedMs?: number; interrupted?: boolean; participants?: string[]; marks?: { atMs: number; label: string }[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let talking = false;
onSpeaking((on) => { talking = on; });
const isSpeaking = () => talking;

const CHUNK_MS = 2 * 60_000;
const MAX_MS = 3 * 60 * 60_000;

let meetings: Meeting[] = [];
let loaded = false;
let current: Meeting | null = null;
let rec: AudioRecorder | null = null;
let chunkTimer: ReturnType<typeof setTimeout> | null = null;
let pending: Promise<void>[] = [];
let chunks:MeetingChunk[]=[];
let sequence=0,meetingScope=0,policyRevision=0,sessionPolicy=0;
let stopping:Promise<string>|null=null,rotation:Promise<void>|null=null,startup:Promise<void>|null=null;
let stopRequested=false;
let paused=false,pausedAt=0,chunkStartMs=0;
/** Meeting time so far, pauses excluded. */
const meetingClock=(m:Meeting)=>Date.now()-m.started-(m.pausedMs??0)-(paused?Date.now()-pausedAt:0);
let lastPolicy=JSON.stringify([getSettings().privacyMode,contextRevision(),getSettings().serverUrl]);
const allowed=()=>meetingAllowed(meetingScope,contextRevision(),getSettings().privacyMode,isolated(getSettings()))&&sessionPolicy===policyRevision;
onSettings(()=>{const next=JSON.stringify([getSettings().privacyMode,contextRevision(),getSettings().serverUrl]);if(next!==lastPolicy){lastPolicy=next;policyRevision++;if(current)void stopNotes().catch(()=>{});}});
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => {try{l();}catch{}});

export const onMeetings = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const takingNotes = () => !!current;
export const notesPaused = () => !!current && paused;
export const currentMeeting = () => current;
/** Meeting time so far (pauses excluded), for the meeting screen's clock. */
export const meetingElapsed = () => (current ? meetingClock(current) : 0);
/** "Mark that" / the bookmark button: a labelled moment in the transcript and minutes. */
export function markMoment(label = 'Important'): string {
  const m = current; if (!m) return "I'm not taking notes.";
  const at = meetingClock(m); (m.marks ??= []).push({ atMs: at, label: label.slice(0, 80) }); void save(); changed();
  const s = Math.floor(at / 1000); return `Marked at ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`;
}
let loading:Promise<Meeting[]>|null=null;
export async function listMeetings() {if(loaded)return meetings;if(loading)return loading;loading=readJsonStrict<Meeting[]>('meetings.json',[]).then(value=>{if(!Array.isArray(value)||value.some(m=>!m||typeof m.id!=='string'||typeof m.title!=='string'||typeof m.transcript!=='string'||!Number.isFinite(m.started)))throw Error('Meeting history could not be read safely. Existing data was not overwritten.');for(const m of value)if(!m.ended){m.ended=m.started+Math.max(0,...(m.segments??[]).map(x=>x.atMs+CHUNK_MS));m.interrupted=true;if(!m.summary)m.summary='Recording was interrupted (the app closed). The transcript up to that point is saved.';}meetings=value;loaded=true;return meetings;}).finally(()=>{loading=null;});return loading;}
let saveTail:Promise<unknown>=Promise.resolve();
const save=()=>{const snapshot=meetings.slice(-100).map(m=>({...m}));const next=saveTail.then(()=>writeJson('meetings.json',snapshot)).then(changed);saveTail=next.catch(()=>{});return next;};

async function newRecorder(valid:()=>boolean) {
  const r = new (AudioModule as any).AudioRecorder({}) as AudioRecorder;
  await prepareRecorder(r); // same known-good iOS settings as the voice button
  // The iPhone's own mic hears a room better, and keeps the glasses free so their button can stop notes.
  try { const b = r.getAvailableInputs().find((i) => /builtin|built-in|iphone/i.test(`${i.type} ${i.name}`)); if (b) r.setInput(b.uid); } catch {}
  if(!valid()){try{await r.stop();}catch{}throw Error('Recording start cancelled.');}
  r.record();
  if(current)chunkStartMs=meetingClock(current);
  return r;
}

/** Close the current 2-minute piece, start the next one right away, transcribe the closed one in the background. */
function scheduleRotation(){
 if(chunkTimer)clearTimeout(chunkTimer);
 chunkTimer=setTimeout(()=>{chunkTimer=null;if(!current)return;if(!allowed()||Date.now()-current.started>=MAX_MS)void stopNotes().catch(()=>{});else void rotate().catch(()=>{void stopNotes().catch(()=>{});});},CHUNK_MS);
}
function rotate(final=false):Promise<void>{
 if(rotation)return rotation;
 const m=current,old=rec;
 if(!m||!old)return Promise.resolve();
 rec=null;
 const work=(async()=>{
  let stopped=true;try{await old.stop();}catch{stopped=false;}
  const uri=old.uri,index=sequence++,atMs=chunkStartMs;
  const capture=(chunk:MeetingChunk)=>{if(!meetings.includes(m))return;chunks.push(chunk);m.transcript=orderedTranscript(chunks);m.segments=[...(m.segments??[]).filter(x=>x.sequence!==chunk.sequence),{sequence:chunk.sequence,atMs,text:chunk.text,status:chunk.status}].sort((a,b)=>a.sequence-b.sequence);return save();};
  const task=(async()=>{
   if(!stopped||!uri){await capture({sequence:index,text:'',status:'failed'});return;}
   if(!allowed()){await capture({sequence:index,text:'',status:'skipped'});return;}
   let result:MeetingChunk;
   try{const t=await transcribe(uri);result={sequence:index,text:allowed()?t:'',status:allowed()?'ok':'skipped'};}
   catch{result={sequence:index,text:'',status:allowed()?'failed':'skipped'};}
   await capture(result);
  })().catch(()=>{note('notes-error',{step:'persist-chunk'});});
  pending.push(task);
  if(!final&&!paused&&!stopRequested&&current===m&&allowed()){
   try{rec=await newRecorder(()=>current===m&&!stopRequested&&allowed());}
   catch{note('notes-error',{step:'restart'});}
   if(rec&&!stopRequested&&allowed())scheduleRotation();
   else if(!stopRequested)void Promise.resolve().then(()=>stopNotes()).catch(()=>{});
  }
 })();
 rotation=work.finally(()=>{rotation=null;});
 return rotation;
}

export async function startNotes(title = 'Meeting'): Promise<string> {
  if(current||stopping||startup)return 'A meeting is recording or finishing. Stop it before starting another.';
  const scope=contextRevision(),policy=policyRevision;
  if(isolated(getSettings())||getSettings().privacyMode)return 'Meeting recording requires personal conversation with privacy mode off for transcription.';
  await listMeetings();
  if(policy!==policyRevision||scope!==contextRevision()||isolated(getSettings())||getSettings().privacyMode||current||stopping||startup)return 'Meeting recording was not started.';
  meetingScope=scope;sessionPolicy=policyRevision;stopRequested=false;chunks=[];sequence=0;paused=false;pausedAt=0;chunkStartMs=0;
  setPhoneMic(true); // keeps "Hey Alice" out of the way
  current = { id: Date.now().toString(36), title: title.slice(0, 80) || 'Meeting', started: Date.now(), transcript: '' };
  const m=current;
  meetings.push(m);
  pending = [];
  try{await save();}catch(e){meetings=meetings.filter(x=>x!==m);if(current===m){current=null;setPhoneMic(false);}throw e;}
  if(current!==m||stopRequested||!allowed())return 'Meeting recording was cancelled before startup.';
  // Let her finish speaking before starting recording.
  startup=(async () => {
    await sleep(1500);
    for (let t = 0; t < 40 && (live.state === 'speaking' || live.state === 'thinking' || isSpeaking()); t++) await sleep(250);
    if (current !== m||stopRequested||!allowed()) return;
    if (live.state !== 'off') { live.stop(); await sleep(500); }
    try {
      await enableVoiceSession();
      if(current!==m||stopRequested||!allowed())return;
      rec = await newRecorder(()=>current===m&&!stopRequested&&allowed());
      m.started = Date.now();
      if(!stopRequested&&allowed())scheduleRotation();
      note('notes-start', {});
    } catch (e: any) {
      note('notes-error', { step: 'start', msg: String(e?.message ?? e) });
      if(current===m&&!stopRequested){meetings=meetings.filter(x=>x!==m);current=null;setPhoneMic(false);await save();speak("Sorry, I couldn't start the recording.").catch(()=>{});}
    }
    changed();
  })().catch(()=>{note('notes-error',{step:'startup'});}).finally(()=>{startup=null;});
  return 'Preparing to record. Press the glasses button or tap Stop notes when done. Make sure everyone consents to recording and online transcription.';
}

const SUMMARY = `You turn a meeting transcript into minutes. Reply with JSON only, no markdown:
{"title":"short title","summary":"2 to 5 short sentences","decisions":["..."],"actionItems":[{"task":"...","owner":"name if said","due":"deadline if said, e.g. Jan 6 or Friday"}],"unresolved":["open questions"]}
Use only what is in the transcript (timestamps in [m:ss] are for reference). Leave out small talk. The transcript comes from speech recognition and may have errors.`;
/** Structured minutes when the model returns usable JSON; otherwise its plain text as the summary. */
function applySummary(m:Meeting,text:string,partial:boolean){
 const parsed=parseMinutes(text);
 if(parsed){m.minutes=parsed;m.summary=(partial?'[Partial summary: final portion of meeting only]\n':'')+minutesText(m.title,parsed);}
 else m.summary=text.trim()?(partial?'[Partial summary: final portion of meeting only]\n':'')+text.trim():'';
}
const transcriptForSummary=(m:Meeting)=>(m.segments?.length?timestampedTranscript(m.segments):m.transcript)+(m.marks?.length?'\nMoments Robert marked as important (give them weight): '+m.marks.map(x=>`[${Math.floor(x.atMs/60000)}:${String(Math.floor(x.atMs/1000)%60).padStart(2,'0')}] ${x.label}`).join('; '):'');

/** Pause the recording (nothing is captured until resume); the meeting stays open. */
export async function pauseNotes():Promise<string>{
 const m=current;if(!m)return "I'm not taking notes.";if(paused)return 'Notes are already paused.';
 await startup;paused=true;pausedAt=Date.now();if(chunkTimer)clearTimeout(chunkTimer);chunkTimer=null;
 await rotate(true);note('notes-pause',{});changed();return 'Paused. Nothing is being recorded. Say resume when you want me to continue.';
}
export async function resumeNotes():Promise<string>{
 const m=current;if(!m)return "I'm not taking notes.";if(!paused)return "I'm already recording.";
 if(!allowed())return stopNotes();
 m.pausedMs=(m.pausedMs??0)+(Date.now()-pausedAt);paused=false;
 try{rec=await newRecorder(()=>current===m&&!stopRequested&&allowed());scheduleRotation();}catch{note('notes-error',{step:'resume'});paused=true;pausedAt=Date.now();changed();return "I couldn't restart the microphone. Notes are still paused.";}
 note('notes-resume',{});changed();return 'Recording again.';
}

export function stopNotes():Promise<string>{
 if(stopping)return stopping;
 const m=current;
 if(!m)return Promise.resolve("I wasn't taking notes.");
 stopRequested=true;
 if(chunkTimer)clearTimeout(chunkTimer);chunkTimer=null;
 const work=(async()=>{
  try{
   await startup;
   await rotation;
   await rotate(true);
   current=null;setPhoneMic(false);
   if(paused){m.pausedMs=(m.pausedMs??0)+(Date.now()-pausedAt);paused=false;}
   m.ended=Date.now();
   await Promise.allSettled(pending);
   await save();
   await enablePlaybackSession().catch(()=>{});
   if(!allowed())return 'Recording stopped. Available transcript saved; online processing cancelled because privacy or connection settings changed.';
   if(!m.transcript.trim())return 'Recording stopped. No transcript was available.';
   const hasText=chunks.some(c=>c.status==='ok'&&c.text.trim());
   if(!hasText)return 'Recording stopped, but transcription was unavailable. Check your saved meeting.';
   if(paused){m.pausedMs=(m.pausedMs??0)+(Date.now()-pausedAt);paused=false;}
   const input=summaryInput(transcriptForSummary(m));
   try{
    const r=await respond('general',SUMMARY+(input.truncated?' Only the final portion of the transcript is supplied. State that the summary is partial.':''),[],input.text);
    if(!allowed()||!meetings.includes(m))return 'Transcript saved. Summary cancelled.';
    applySummary(m,r.text,input.truncated);
   }catch{note('notes-error',{step:'summary'});}
   await save();
   if(!allowed())return 'Meeting transcript saved. Further processing cancelled.';
   const gaps=chunks.some(c=>c.status!=='ok');
   note('notes-done',{chars:m.transcript.length});
   return m.summary?'Meeting notes saved on the Memory tab.'+(gaps?' Some segments could not be transcribed.':'')+(input.truncated?' The summary covers only the final portion.':''):'Transcript saved, but summary unavailable. You can retry it from the Memory tab.';
  }finally{
   paused=false;
   if(current===m)current=null;
   setPhoneMic(false);changed();
  }
 })();
 stopping=work.finally(()=>{stopping=null;});
 return stopping;
}

/** Re-run a saved summary only while its original record and online context remain current. */
export async function resummarize(id:string){
 if(current||stopping||startup)throw Error('Finish the active meeting first.');
 const rev=policyRevision;
 const valid=()=>rev===policyRevision&&!getSettings().privacyMode&&!isolated(getSettings());
 if(!valid())throw Error('Online summaries are unavailable in privacy or isolated mode.');
 const m=(await listMeetings()).find(x=>x.id===id);
 if(!m?.transcript||!valid()||!meetings.includes(m))return;
 const input=summaryInput(transcriptForSummary(m));
 const r=await respond('general',SUMMARY+(input.truncated?' Only the final portion is supplied; label the summary partial.':''),[],input.text);
 if(!valid()||!meetings.includes(m))return;
 applySummary(m,r.text,input.truncated);
 await save();
}
export async function deleteMeeting(id:string){
 if(current?.id===id||stopping)throw Error('Finish recording before deleting meeting notes.');
 meetings=(await listMeetings()).filter(m=>m.id!==id);await save();
}
export async function renameMeetingSpeaker(id:string,fromSpeaker:string,toSpeaker:string):Promise<boolean>{
 const m=(await listMeetings()).find(x=>x.id===id);
 if(!m||!fromSpeaker.trim()||!toSpeaker.trim())return false;
 const from=fromSpeaker.trim().toLowerCase(),to=toSpeaker.trim().slice(0,60);
 let changedCount=0;
 if(Array.isArray(m.segments)){
  for(const seg of m.segments as (MeetingSegment&{speaker?:string})[]){
   if((seg.speaker??'').trim().toLowerCase()===from||(from==='speaker 1'&&!seg.speaker)){seg.speaker=to;changedCount++;}
  }
 }
 if(Array.isArray(m.participants)){
  m.participants=m.participants.map(p=>p.trim().toLowerCase()===from?to:p);
  if(!m.participants.includes(to))m.participants.push(to);
 }else{m.participants=[to];}
 await save();
 return changedCount>0||true;
}
export async function setMeetingParticipants(id:string,participants:string[]):Promise<boolean>{
 const m=(await listMeetings()).find(x=>x.id===id);
 if(!m)return false;
 m.participants=participants.map(p=>p.trim()).filter(Boolean).slice(0,30);
 await save();
 return true;
}

/** After a crash or forced close mid-meeting: if it happened in the last 20 minutes, offer once to keep recording.
 *  Recording only restarts on the user's own tap (recording is a permanent action that needs a yes). */
export async function offerResumeAfterCrash(ask: (title: string, msg: string) => Promise<boolean>): Promise<string | null> {
 const all = await listMeetings();
 const m = [...all].reverse().find((x) => x.interrupted && !(x as any).resumeOffered && Date.now() - (x.ended ?? x.started) < 20 * 60 * 1000);
 if (!m || current) return null;
 (m as any).resumeOffered = true; await save();
 const mins = Math.max(1, Math.round((Date.now() - (m.ended ?? m.started)) / 60000));
 const yes = await ask('Keep recording?', `Your meeting "${m.title}" stopped recording when Alice closed about ${mins} min ago. The notes so far are saved. Start recording again as a continuation?`);
 if (!yes) return null;
 return await startNotes(m.title.replace(/ \(continued\)$/, '') + ' (continued)');
}
