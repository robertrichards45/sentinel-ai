import React,{useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {useSettings} from '../hooks';
import {isolated} from '../contextScopeCore';
import {parseQuietClock} from '../quietHoursCore';
import {TrainingImport} from '../repwrightCore';
import {upcomingWorkouts,WorkoutPreview,CalendarTarget} from '../trainingCalendarCore';
import {chooseTrainingCalendars,previewWorkout,saveWorkout,trainingCalendarSource} from '../trainingCalendar';
import {Btn,Card,Field,S} from '../ui';
export function TrainingCalendarCard({data,boundary}:{data:TrainingImport;boundary:number}){
 const s=useSettings(),[expanded,setExpanded]=useState(false),[time,setTime]=useState('18:00'),[duration,setDuration]=useState('60'),[calendars,setCalendars]=useState<CalendarTarget[]>([]),[id,setId]=useState(''),[preview,setPreview]=useState<WorkoutPreview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn();}catch(e:any){setMessage(String(e?.message??e));}finally{lock.current=false;setBusy(false);}};
 const clock=parseQuietClock(time),mins=/^\d+$/.test(duration)?Number(duration):0,valid=clock!==null&&mins>=15&&mins<=240;
 const source=trainingCalendarSource(data,boundary);
 const slots=valid?upcomingWorkouts(data.summary,new Date(),boundary,clock!,mins):[];
 const disabled=busy||isolated(s);
 const reset=()=>{setPreview(null);setMessage('');};
 return <Card title="Workout calendar planning">
 <Text style={S.dim}>Review the next 14 workout days from the imported plan. Choose a time, duration and destination calendar; add one event at a time. No AI requests or automatic calendar changes. A time before your workout-day cutoff falls on the following civil date.</Text>
 <Btn kind="ghost" title={expanded?'Hide calendar planner':'Open calendar planner'} disabled={busy} onPress={()=>{setExpanded(!expanded);reset();}}/>
 {expanded?<><Field label="Workout start (HH:MM)" value={time} onChange={v=>{setTime(v);reset();}}/><Field label="Duration (minutes, 15–240)" value={duration} onChange={v=>{setDuration(v);reset();}}/>
 <Text style={S.dim}>Imported {new Date(data.summary.exported).toLocaleString()}. Check BeyondRep for recent changes before scheduling. Default 18:00 and 60 minutes are suggestions, not imported workout duration.</Text>
 <Btn kind="ghost" title="Load writable calendars" disabled={disabled} onPress={()=>{void run(async()=>{const c=await chooseTrainingCalendars();setCalendars(c);setId('');reset();if(!c.length)setMessage('No writable calendar found.');});}}/>
 {calendars.map(c=><Btn key={c.id} kind="ghost" title={(id===c.id?'✓ ':'')+c.title} disabled={disabled} onPress={()=>{setId(c.id);reset();}}/>)}
 {!valid?<Text style={S.dim}>Enter a valid time and duration.</Text>:!slots.length?<Text style={S.dim}>No future matching workout in this 14-day window.</Text>:slots.slice(0,28).map((slot,i)=><View key={slot.start+':'+slot.name+':'+i} style={{gap:4}}><Text style={S.body}>{slot.name} · workout day {slot.workoutDay}</Text><Text style={S.dim}>{new Date(slot.start).toLocaleString()} – {new Date(slot.end).toLocaleString()}</Text><Btn kind="ghost" title="Check conflicts" disabled={disabled||!id} onPress={()=>{void run(async()=>{setPreview(null);setPreview(await previewWorkout(slot,source,id));});}}/></View>)}
 {slots.length>28?<Text style={S.dim}>First 28 candidates shown.</Text>:null}
 {preview?<View style={{gap:4}}><Text style={S.body}>Calendar preview: {preview.slot.title}</Text><Text style={S.dim}>{preview.calendar.title} · {new Date(preview.slot.start).toLocaleString()} – {new Date(preview.slot.end).toLocaleString()}</Text>
 {preview.conflicts.length?<Text style={S.dim}>Blocked by {preview.conflicts.slice(0,5).map(c=>c.title+(c.duplicate?' (duplicate)':'')).join('; ')}. Choose a different time.</Text>:<Text style={S.dim}>No conflict found in accessible calendars at preview time. Rechecked before saving. No alarm is added by this planner.</Text>}
 <Btn title="Confirm add workout event" disabled={disabled||preview.conflicts.length>0||preview.source!==source||preview.calendar.id!==id} onPress={()=>{void run(async()=>{await saveWorkout(preview);setPreview(null);setMessage('Workout calendar event added. BeyondRep was not changed.');});}}/><Btn kind="ghost" title="Discard preview" onPress={reset} disabled={busy}/></View>:null}
 {message?<Text style={S.dim} accessibilityLiveRegion="polite">{message}</Text>:null}</>:null}
 </Card>;
}
