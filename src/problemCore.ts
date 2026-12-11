export type ProblemArea='audio'|'interruption'|'connection'|'calendar'|'roster'|'music'|'general';
export function diagnosticRequest(input:string):ProblemArea|null{
 const t=input.trim().toLowerCase().replace(/[’]/g,"'");
 if(!t||t.length>600||/["“”]/.test(t)||/^(?:how (?:can|do|should)|what if|write|translate|explain how)/.test(t))return null;
 if(/\b(?:fix yourself|repair yourself|self[ -]?(?:check|diagnostics?)|run (?:a )?(?:full )?(?:system check|diagnostics?)(?: check)?|work on your (?:problems|issues)|fix your (?:problems|issues))\b/.test(t))return 'general';
 if(/\b(?:you|you're|your)\b/.test(t)){
  if(/\b(?:wouldn't stop talking|won't stop talking|can't interrupt|couldn't interrupt|keep talking|talking over me)\b/.test(t))return 'interruption';
  if(/\b(?:not listening|aren't you listening|can't hear me|won't listen|not hearing me|microphone (?:isn't|not) working)\b/.test(t))return 'audio';
  if(/\b(?:cutting out|glitching|disconnecting|keep dropping|stuck speaking|stuck thinking)\b/.test(t))return 'connection';
 }
 return null;
}
export type ProblemEvent={t:number;k:string;d?:Record<string,unknown>};
export type Problem={code:string;area:ProblemArea;count:number;last:number};
export function problemRegister(events:readonly ProblemEvent[]):Problem[]{
 const issues=new Map<string,Problem>();
 for(const e of events){
  let code='',area:ProblemArea='general';
  if(e.k==='diagnostic-interrupted'||e.k==='diagnostic-probe-failed'){code='diagnostic-probe-'+String(e.d?.code??'unknown');}
  else if(e.k==='wake-error'||e.k==='wake-bg-blocked'){code='wake-audio';area='audio';}
  else if(e.k==='live-error'||e.k==='live-resume-failed'||e.k==='ai-error'){code='live-connection';area='connection';}
  else if(e.k==='tool-loop'){code='tool-loop';}
  else if(e.k==='user-report'||e.k==='problem-feedback'){const t=String(e.d?.text??'');const inferred=diagnosticRequest(t);area=inferred??(/calendar|event/i.test(t)?'calendar':/roster|shift/i.test(t)?'roster':/music|playlist/i.test(t)?'music':'general');code='feedback-'+area;}
  else if(e.k==='repair-outcome'&&e.d?.status===2){code='repair-failure-'+String(e.d.code);area=e.d.code===1?'audio':e.d.code===2?'connection':'general';}
  if(!code)continue;
  const old=issues.get(code);issues.set(code,{code,area,count:(old?.count??0)+1,last:Math.max(old?.last??0,e.t)});
 }
 return [...issues.values()].sort((a,b)=>b.last-a.last);
}
