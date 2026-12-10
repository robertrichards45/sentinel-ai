export type MeetingChunk={sequence:number;text:string;status:'ok'|'failed'|'skipped'};
/** Transcriptions can complete out of order; retain capture order and visible gaps. */
export function orderedTranscript(chunks:MeetingChunk[]){
 return [...chunks].sort((a,b)=>a.sequence-b.sequence).map(c=>c.status==='ok'?c.text.trim():c.status==='failed'?'[Transcription unavailable]':'[Recording segment not transcribed]').filter(Boolean).join(' ');
}
export const meetingAllowed=(original:number,current:number,privateMode:boolean,isolated:boolean)=>original===current&&!privateMode&&!isolated;
export const summaryInput=(text:string,max=60000)=>({text:text.slice(-max),truncated:text.length>max});
