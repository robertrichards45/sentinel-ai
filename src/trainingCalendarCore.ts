import {RepwrightSummary,trainingDay} from './repwrightCore';
import {localDate,validDue} from './assignmentCore';
import {calendarConflicts,CalendarCandidate} from './calendarConflictCore';
export type WorkoutSlot={workoutDay:string;name:string;start:number;end:number;title:string};
export function upcomingWorkouts(summary:RepwrightSummary,now:Date,boundary:number,minute:number,duration:number):WorkoutSlot[]{
 if(![boundary,minute].every(n=>Number.isInteger(n)&&n>=0&&n<1440)||!Number.isInteger(duration)||duration<15||duration>240)throw Error('Use a valid time and duration of 15–240 minutes.');
 const p=summary.program;if(!p||!p.weeksTotal||!validDue(summary.startDate))return [];
 const today=trainingDay(now,boundary),dayIndex=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000;
 const first=dayIndex(summary.startDate!);
 const result:WorkoutSlot[]=[];
 for(let offset=0;offset<14;offset++){
  const d=new Date(today);d.setHours(12,0,0,0);d.setDate(d.getDate()+offset);
  const workoutDay=localDate(d),index=dayIndex(workoutDay)-first,w=Math.floor(index/7)+1;
  if(index<0||w>p.weeksTotal)continue;
  const names=[...new Set(p.blocks.filter(b=>b.weeks.includes(w)).flatMap(b=>b.days.filter(x=>x.dow===d.getDay()).map(x=>x.name)))];
  const start=new Date(d);if(minute<boundary)start.setDate(start.getDate()+1);
  const expected=localDate(start);start.setHours(Math.floor(minute/60),minute%60,0,0);
  // Skip nonexistent wall-clock times at daylight-saving transitions instead of moving them.
  if(localDate(start)!==expected||start.getHours()*60+start.getMinutes()!==minute||start.getTime()<=now.getTime())continue;
  for(const name of names)result.push({workoutDay,name,start:start.getTime(),end:start.getTime()+duration*60000,title:'BeyondRep: '+name});
 }
 return result;
}
export function checkedConflicts(events:CalendarCandidate[],slot:WorkoutSlot){
 if(!Array.isArray(events)||events.some(e=>!e||!Number.isFinite(new Date(e.startDate instanceof Date?e.startDate.getTime():e.startDate).getTime())||!Number.isFinite(new Date(e.endDate instanceof Date?e.endDate.getTime():e.endDate).getTime())||new Date(e.startDate instanceof Date?e.startDate.getTime():e.startDate).getTime()>=new Date(e.endDate instanceof Date?e.endDate.getTime():e.endDate).getTime()))throw Error('Calendar returned an incomplete or invalid event range. No event was added.');
 return calendarConflicts(events,new Date(slot.start),new Date(slot.end),slot.title);
}
export type CalendarTarget={id:string;title:string};
export type WorkoutPreview={slot:WorkoutSlot;source:string;calendar:CalendarTarget;scope:number;created:number;conflicts:ReturnType<typeof checkedConflicts>};
type IO={source:()=>Promise<string|null>;calendars:()=>Promise<CalendarTarget[]>;events:(slot:WorkoutSlot)=>Promise<CalendarCandidate[]>;create:(calendarId:string,slot:WorkoutSlot,guard:()=>void)=>Promise<void>;scope:()=>number;allowed:()=>boolean;clock:()=>number};
export function workoutCalendarService(io:IO){
 const pending=new WeakSet<WorkoutPreview>();
 function check(scope:number){if(scope!==io.scope()||!io.allowed())throw Error('Calendar operation cancelled. Return to personal conversation and keep Alice open.');}
 return {
  async preview(slot:WorkoutSlot,source:string,calendarId:string):Promise<WorkoutPreview>{
   const scope=io.scope();check(scope);
   if(slot.start<=io.clock()||slot.end<=slot.start)throw Error('Choose a future workout time.');
   if(await io.source()!==source)throw Error('Training summary or workout-day setting changed. Refresh the plan.');
   const calendar=(await io.calendars()).find(c=>c.id===calendarId);if(!calendar)throw Error('The selected writable calendar is unavailable.');
   const conflicts=checkedConflicts(await io.events(slot),slot);check(scope);
   const p:WorkoutPreview={slot:Object.freeze({...slot}),source,calendar:Object.freeze({...calendar}),scope,created:io.clock(),conflicts};
   Object.freeze(p.conflicts);Object.freeze(p);pending.add(p);return p;
  },
  async save(p:WorkoutPreview){
   if(!pending.delete(p))throw Error('Preview already used or unavailable. Check the calendar again.');
   const guard=()=>{check(p.scope);const now=io.clock();if(now-p.created>=120000||now<p.created||p.slot.start<=now)throw Error('Preview expired. Check the calendar again.');};
   guard();
   if(p.conflicts.length)throw Error('This preview contains a conflict. Choose another time.');
   if(await io.source()!==p.source)throw Error('Training summary or workout-day setting changed. Refresh the plan.');
   const calendar=(await io.calendars()).find(c=>c.id===p.calendar.id);
   if(!calendar||calendar.title!==p.calendar.title)throw Error('Selected calendar changed. Preview again.');
   if(checkedConflicts(await io.events(p.slot),p.slot).length)throw Error('Calendar changed or already contains this workout. Nothing added.');
   check(p.scope);
   if(await io.source()!==p.source)throw Error('Training summary changed. Preview again.');
   guard();
   await io.create(calendar.id,p.slot,guard);
  }
 };
}
