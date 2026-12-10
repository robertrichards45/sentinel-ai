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
import {MeetingChunk,orderedTranscript,meetingAllowed,summaryInput} from './meetingCore';

export type Meeting = { id: string; title: string; started: number; ended?: number; transcript: string; summary?: string };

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
let lastPolicy=JSON.stringify([getSettings().privacyMode,contextRevision(),getSettings().serverUrl]);
const allowed=()=>meetingAllowed(meetingScope,contextRevision(),getSettings().privacyMode,isolated(getSettings()))&&sessionPolicy===policyRevision;
onSettings(()=>{const next=JSON.stringify([getSettings().privacyMode,contextRevision(),getSettings().serverUrl]);if(next!==lastPolicy){lastPolicy=next;policyRevision++;if(current)void stopNotes().catch(()=>{});}});
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => {try{l();}catch{}});

export const onMeetings = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const takingNotes = () => !!current;
export const currentMeeting = () => current;
let loading:Promise<Meeting[]>|null=null;
export async function listMeetings() {if(loaded)return meetings;if(loading)return loading;loading=readJsonStrict<Meeting[]>('meetings.json',[]).then(value=>{if(!Array.isArray(value)||value.some(m=>!m||typeof m.id!=='string'||typeof m.title!=='string'||typeof m.transcript!=='string'||!Number.isFinite(m.started)))throw Error('Meeting history could not be read safely. Existing data was not overwritten.');meetings=value;loaded=true;return meetings;}).finally(()=>{loading=null;});return loading;}
let saveTail:Promise<unknown>=Promise.resolve();
const save=()=>{const snapshot=meetings.slice(-100).map(m=>({...m}));const next=saveTail.then(()=>writeJson('meetings.json',snapshot)).then(changed);saveTail=next.catch(()=>{});return next;};

async function newRecorder(valid:()=>boolean) {
  const r = new (AudioModule as any).AudioRecorder({}) as AudioRecorder;
  await prepareRecorder(r); // same known-good iOS settings as the voice button
  // The iPhone's own mic hears a room better, and keeps the glasses free so their button can stop notes.
  try { const b = r.getAvailableInputs().find((i) => /builtin|built-in|iphone/i.test(`${i.type} ${i.name}`)); if (b) r.setInput(b.uid); } catch {}
  if(!valid()){try{await r.stop();}catch{}throw Error('Recording start cancelled.');}
  r.record();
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
  const uri=old.uri,index=sequence++;
  const capture=(chunk:MeetingChunk)=>{if(!meetings.includes(m))return;chunks.push(chunk);m.transcript=orderedTranscript(chunks);return save();};
  const task=(async()=>{
   if(!stopped||!uri){await capture({sequence:index,text:'',status:'failed'});return;}
   if(!allowed()){await capture({sequence:index,text:'',status:'skipped'});return;}
   let result:MeetingChunk;
   try{const t=await transcribe(uri);result={sequence:index,text:allowed()?t:'',status:allowed()?'ok':'skipped'};}
   catch{result={sequence:index,text:'',status:allowed()?'failed':'skipped'};}
   await capture(result);
  })().catch(()=>{note('notes-error',{step:'persist-chunk'});});
  pending.push(task);
  if(!final&&!stopRequested&&current===m&&allowed()){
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
  meetingScope=scope;sessionPolicy=policyRevision;stopRequested=false;chunks=[];sequence=0;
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

const SUMMARY = `You turn a meeting transcript into notes. Reply in plain text, no markdown symbols:
A one-line title on the first line.
Then "Summary:" with 2 to 5 short sentences.
Then "Decisions:" as lines starting with "- " (or "- None").
Then "Action items:" as lines starting with "- ", each with who and when if said (or "- None").
Use only what is in the transcript. The transcript comes from speech recognition and may have errors.`;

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
   m.ended=Date.now();
   await Promise.allSettled(pending);
   await save();
   await enablePlaybackSession().catch(()=>{});
   if(!allowed())return 'Recording stopped. Available transcript saved; online processing cancelled because privacy or connection settings changed.';
   if(!m.transcript.trim())return 'Recording stopped. No transcript was available.';
   const hasText=chunks.some(c=>c.status==='ok'&&c.text.trim());
   if(!hasText)return 'Recording stopped, but transcription was unavailable. Check your saved meeting.';
   const input=summaryInput(m.transcript);
   try{
    const r=await respond('general',SUMMARY+(input.truncated?' Only the final portion of the transcript is supplied. State that the summary is partial.':''),[],input.text);
    if(!allowed()||!meetings.includes(m))return 'Transcript saved. Summary cancelled.';
    m.summary=r.text.trim()?(input.truncated?'[Partial summary: final portion of meeting only]\n':'')+r.text.trim():'';
   }catch{note('notes-error',{step:'summary'});}
   await save();
   if(!allowed())return 'Meeting transcript saved. Further processing cancelled.';
   const gaps=chunks.some(c=>c.status!=='ok');
   note('notes-done',{chars:m.transcript.length});
   return m.summary?'Meeting notes saved on the Memory tab.'+(gaps?' Some segments could not be transcribed.':'')+(input.truncated?' The summary covers only the final portion.':''):'Transcript saved, but summary unavailable. You can retry it from the Memory tab.';
  }finally{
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
 const input=summaryInput(m.transcript);
 const r=await respond('general',SUMMARY+(input.truncated?' Only the final portion is supplied; label the summary partial.':''),[],input.text);
 if(!valid()||!meetings.includes(m))return;
 m.summary=(input.truncated?'[Partial summary: final portion of meeting only]\n':'')+r.text.trim();
 await save();
}
export async function deleteMeeting(id:string){
 if(current?.id===id||stopping)throw Error('Finish recording before deleting meeting notes.');
 meetings=(await listMeetings()).filter(m=>m.id!==id);await save();
}
