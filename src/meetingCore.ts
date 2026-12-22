export type MeetingChunk={sequence:number;text:string;status:'ok'|'failed'|'skipped'};
/** Transcriptions can complete out of order; retain capture order and visible gaps. */
export function orderedTranscript(chunks:MeetingChunk[]){
 return [...chunks].sort((a,b)=>a.sequence-b.sequence).map(c=>c.status==='ok'?c.text.trim():c.status==='failed'?'[Transcription unavailable]':'[Recording segment not transcribed]').filter(Boolean).join(' ');
}
export const meetingAllowed=(original:number,current:number,privateMode:boolean,isolated:boolean)=>original===current&&!privateMode&&!isolated;
export const summaryInput=(text:string,max=60000)=>({text:text.slice(-max),truncated:text.length>max});

/** A transcribed piece with its offset from the meeting start (pauses excluded), for timestamped transcripts. */
export type MeetingSegment={sequence:number;atMs:number;text:string;status:'ok'|'failed'|'skipped';speaker?:string};
export type MeetingMinutes={summary:string;decisions:string[];actionItems:{task:string;owner?:string;due?:string}[];unresolved:string[]};
export const clock=(ms:number)=>{const s=Math.max(0,Math.floor(ms/1000)),h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(x).padStart(2,'0');};
/** "[0:00] Speaker: text" lines in capture order, with visible gaps. */
export function timestampedTranscript(segs:MeetingSegment[]){
 return [...segs].sort((a,b)=>a.sequence-b.sequence).map(s=>`[${clock(s.atMs)}] ${s.speaker?s.speaker+': ':''}${s.status==='ok'?s.text.trim():s.status==='failed'?'[Transcription unavailable]':'[Not transcribed]'}`).join('\n');
}
/** Parse the model's JSON minutes; null when unusable (the plain-text summary is kept instead). */
export function parseMinutes(raw:string):MeetingMinutes|null{
 const m=/\{[\s\S]*\}/.exec(raw);if(!m)return null;
 let j:any;try{j=JSON.parse(m[0]);}catch{return null;}
 const list=(v:unknown,max=30)=>Array.isArray(v)?v.filter(x=>typeof x==='string'&&x.trim()).map(x=>(x as string).trim().slice(0,400)).slice(0,max):[];
 const summary=typeof j.summary==='string'?j.summary.trim().slice(0,2000):'';
 if(!summary)return null;
 const actionItems=Array.isArray(j.actionItems)?j.actionItems.filter((a:any)=>a&&typeof a.task==='string'&&a.task.trim()).slice(0,40).map((a:any)=>({task:a.task.trim().slice(0,300),...(typeof a.owner==='string'&&a.owner.trim()?{owner:a.owner.trim().slice(0,80)}:{}),...(typeof a.due==='string'&&a.due.trim()?{due:a.due.trim().slice(0,40)}:{})})):[];
 return {summary,decisions:list(j.decisions),actionItems,unresolved:list(j.unresolved)};
}
export function minutesText(title:string,m:MeetingMinutes){
 const items=m.actionItems.map(a=>`- ${a.task}${a.owner?' — '+a.owner:''}${a.due?' (due '+a.due+')':''}`);
 return [title,'Summary: '+m.summary,'Decisions:',...(m.decisions.length?m.decisions.map(d=>'- '+d):['- None']),'Action items:',...(items.length?items:['- None']),...(m.unresolved.length?['Open questions:',...m.unresolved.map(u=>'- '+u)]:[])].join('\n');
}
/** Plain words a person might use; every word must appear in the title, summary or transcript. Newest first. */
export function searchMeetings<T extends {id:string;title:string;started:number;transcript:string;summary?:string}>(list:T[],query:string){
 const words=query.toLowerCase().split(/\s+/).filter(w=>w.length>1);
 if(!words.length)return [...list].sort((a,b)=>b.started-a.started);
 return list.filter(m=>{const hay=(m.title+' '+(m.summary??'')+' '+m.transcript).toLowerCase();return words.every(w=>hay.includes(w));}).sort((a,b)=>b.started-a.started);
}
/** What startNotes returns when meeting mode actually starts. Meeting mode starts silently: nobody speaks it. */
export const MEETING_STARTED='Preparing to record. Press the glasses button or tap Stop notes when done. Make sure everyone consents to recording and online transcription.';
/** True when a tool/action result means meeting mode just started, so Alice must say nothing. */
export const silentMeetingStart=(type:string,action:unknown,result:string)=>type==='take_notes'&&(action===undefined||action==='start')&&result===MEETING_STARTED;
/** The meeting screen is shown while recording or writing minutes, or with finished minutes; minimizing always
 *  hides it (also while minutes are being written), so it can never trap the user away from the assistant. */
export const meetingScreenVisible=(s:{live:boolean;ending:boolean;finished:boolean;minimized:boolean})=>!s.minimized&&(s.live||s.ending||s.finished);
