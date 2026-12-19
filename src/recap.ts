/** Recap notification and explicit recap use a local summary by default. */
import * as Calendar from 'expo-calendar';
import * as Notifications from 'expo-notifications';
import {AppState} from 'react-native';
import {memory} from './memory';
import {listMeetings} from './meetingNotes';
import {assignments} from './assignments';
import {localDate} from './assignmentCore';
import {speak} from './voice';
import {isolated} from './contextScopeCore';
import {getSettings,onSettings,updateSettings,contextRevision} from './settings';
import {note} from './diary';
import {quietAtMinute} from './quietHoursCore';
import {localRecap,recapPlan,RecapData} from './recapCore';
import { clockTime, clockDateTime, clockParts } from './timeFormat';
const time=(d:Date)=>clockTime(d);
export async function dayReview():Promise<RecapData>{
 const from=new Date();from.setHours(0,0,0,0);const now=new Date(),lines:string[]=[],unavailable:string[]=[];
 try{
  if((await Calendar.getCalendarPermissions()).status!=='granted')throw Error();
  const evs:any[]=await Calendar.listEvents(await Calendar.getCalendars('event' as any),from,now);
  for(const e of evs)lines.push('Calendar entry: '+(e.title||'event')+(e.allDay?'':' at '+time(new Date(e.startDate))));
 }catch{unavailable.push('calendar');}
 try{
  if((await Calendar.getRemindersPermissions()).status!=='granted')throw Error();
  for(const l of await Calendar.getCalendars('reminder' as any)){
   try{for(const r of await l.listReminders(from,now,'completed' as any) as any[])lines.push('Finished reminder: '+r.title);}
   catch{if(!unavailable.includes('reminders'))unavailable.push('reminders');}
  }
 }catch{unavailable.push('reminders');}
 try{
  for(const a of await assignments.list()){
   if(a.status==='done'&&a.updated>=from.getTime())lines.push('Assignment marked complete: '+a.title);
   if(a.status!=='done'&&((a.due&&a.due<=localDate(now))||(a.followUp&&a.followUp<=localDate(now))))lines.push('Open assignment: '+a.title+(a.nextStep?' — next: '+a.nextStep:''));
  }
 }catch{unavailable.push('assignments');}
 if(getSettings().memoryEnabled&&!memory.problem()){
  const m=memory.get();
  for(const n of m.notes.filter(x=>x.created>=from.getTime()))lines.push('Note: '+n.text);
  for(const f of m.facts.filter(x=>x.created>=from.getTime()))lines.push('Saved fact: '+f.text);
  try{for(const mt of (await listMeetings()).filter(x=>x.started>=from.getTime()&&x.summary))lines.push('Meeting note: '+mt.title+' — '+mt.summary!.slice(0,180));}
  catch{unavailable.push('meeting notes');}
 }else unavailable.push('personal memory and meeting notes');
 return {lines:lines.slice(0,80),unavailable,omitted:Math.max(0,lines.length-80)};
}
export async function dayFacts(){return (await dayReview()).lines;}
export async function recapText(){const review=await dayReview();note('recap',{facts:review.lines.length});return localRecap(review);}
let speaking=false;
export async function speakRecap(){
 if(speaking||isolated(getSettings())||AppState.currentState!=='active')return;
 const scope=contextRevision();
 speaking=true;try{const text=await recapText().catch(()=>'Daily review could not be loaded.');if(scope===contextRevision()&&!isolated(getSettings())&&AppState.currentState==='active')await speak(text,undefined,undefined,true);}finally{speaking=false;}
}
let tail:Promise<unknown>=Promise.resolve(),ready=false;
let settingsKey='';
function key(){const s=getSettings();return JSON.stringify([s.eveningRecap,s.recapHour,s.quietHours]);}
function schedule(){
 const next=tail.then(async()=>{
  const s=getSettings(),p=await Notifications.getPermissionsAsync(),pending=await Notifications.getAllScheduledNotificationsAsync();
  const paused=quietAtMinute(s.quietHours,s.recapHour*60);
  const plan=recapPlan(s.recapHour,s.eveningRecap,p.granted&&!paused,pending.map(n=>({identifier:n.identifier,data:n.content.data})));
  for(const id of plan.cancel)await Notifications.cancelScheduledNotificationAsync(id);
  if(plan.create)await Notifications.scheduleNotificationAsync({content:{title:'Your day with Alice',body:'Open Alice to read your local daily review.',data:{recap:true,recapHour:s.recapHour}},trigger:{type:Notifications.SchedulableTriggerInputTypes.DAILY,hour:s.recapHour,minute:0}});
  return {scheduled:plan.create||plan.scheduled,paused,permission:p.granted};
 });
 tail=next.catch(()=>{note('recap-error',{});});return next;
}
export async function setEveningRecap(enabled:boolean){
 if(enabled&&!(await Notifications.getPermissionsAsync()).granted){const p=await Notifications.requestPermissionsAsync();if(!p.granted)throw Error('Notification permission was not granted.');}
 await updateSettings({eveningRecap:enabled});return schedule();
}
export const recapStatus=()=>schedule();
onSettings(()=>{if(!ready)return;const k=key();if(k!==settingsKey){settingsKey=k;void schedule().catch(()=>{});}});
AppState.addEventListener('change',s=>{if(ready&&s==='active')void schedule().catch(()=>{});});
let lastTap='';
function handle(r:Notifications.NotificationResponse|null){
 if(!r||r.notification.request.content.data?.recap!==true||!ready)return;
 const id=r.notification.request.identifier+':'+r.notification.date;if(id===lastTap)return;
 lastTap=id;
 // Tapping an optional notification must not read personal details aloud automatically.
 void Notifications.clearLastNotificationResponseAsync().catch(()=>{});
}
Notifications.addNotificationResponseReceivedListener(handle);
export const recapReady=()=>{ready=true;settingsKey=key();void Notifications.getLastNotificationResponseAsync().then(handle).catch(()=>{});return schedule().catch(()=>null);};
