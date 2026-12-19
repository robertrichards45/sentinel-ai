import React,{useEffect,useState} from 'react';
import {AppState,Text,View} from 'react-native';
import {useSettings} from '../hooks';
import {updateSettings} from '../settings';
import {clockText,defaultQuietHours,parseQuietClock,quietNow,snoozed,validQuietHours} from '../quietHoursCore';
import {Card,Btn,Field,S} from '../ui';
import { clockTime, clockDateTime, clockParts } from '../timeFormat';
export function QuietHoursCard(){
 const s=useSettings(),q=validQuietHours(s.quietHours)?s.quietHours:defaultQuietHours;
 const [start,setStart]=useState(clockText(q.startMinute)),[end,setEnd]=useState(clockText(q.endMinute)),[now,setNow]=useState(Date.now()),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{const tick=()=>setNow(Date.now());const t=setInterval(tick,30000);const sub=AppState.addEventListener('change',tick);return()=>{clearInterval(t);sub.remove();};},[]);
 useEffect(()=>{setStart(clockText(q.startMinute));setEnd(clockText(q.endMinute));},[q.startMinute,q.endMinute]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();setNow(Date.now());}catch(e:any){setMessage(String(e?.message??e));}finally{setBusy(false);}};
 const save=()=>{const a=parseQuietClock(start),b=parseQuietClock(end);if(a===null||b===null||a===b){setMessage('Enter different start and end times in 24-hour HH:MM format.');return;}void run(async()=>{await updateSettings({quietHours:{enabled:true,startMinute:a,endMinute:b}});setMessage('Quiet hours saved.');});};
 const paused=snoozed(s.announcementSnoozeUntil,now);
 return <Card title="Quiet hours & interruptions">
 <Text style={S.dim}>Suppress optional automatic spoken heads-ups and catch-ups. Daily review and recap notifications scheduled inside quiet hours are paused. Direct conversations, requested timers and alarms still work. This does not replace your phone's Focus settings or turn off the wake word.</Text>
 <Text style={S.body}>{q.enabled?(quietNow(q,new Date(now))?'Quiet hours active':'Quiet hours scheduled'):'Quiet hours off'} · device local time</Text>
 <Field label="Quiet starts (HH:MM)" value={start} onChange={setStart}/><Field label="Quiet ends (HH:MM)" value={end} onChange={setEnd}/>
 <Btn title={q.enabled?'Save quiet hours':'Enable quiet hours'} disabled={busy} onPress={save}/>
 {q.enabled?<Btn kind="ghost" title="Disable quiet hours" disabled={busy} onPress={()=>{void run(()=>updateSettings({quietHours:{...q,enabled:false}}));}}/>:null}
 <Text style={S.body}>{paused?'Automatic spoken announcements paused until '+clockTime(new Date(s.announcementSnoozeUntil)):'Automatic spoken announcements not snoozed'}</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{[1,4,8].map(h=><Btn key={h} kind="ghost" title={'Pause '+h+'h'} disabled={busy} onPress={()=>{void run(()=>updateSettings({announcementSnoozeUntil:Date.now()+h*3600000}));}}/>)}</View>
 {paused?<Btn kind="ghost" title="Resume automatic announcements" disabled={busy} onPress={()=>{void run(()=>updateSettings({announcementSnoozeUntil:0}));}}/>:null}
 {message?<Text style={S.dim}>{message}</Text>:null}
 </Card>;
}
