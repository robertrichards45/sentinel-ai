import * as Calendar from 'expo-calendar';
import {AppState} from 'react-native';
import {getSettings,contextRevision} from './settings';
import {isolated} from './contextScopeCore';
import {readTrainingImport} from './repwrightBridge';
import {workoutCalendarService,WorkoutSlot,WorkoutPreview} from './trainingCalendarCore';
import {calendarWrite} from './calendarWriteQueue';
const allowed=()=>AppState.currentState==='active'&&!isolated(getSettings());
export const trainingCalendarSource=(data:NonNullable<Awaited<ReturnType<typeof readTrainingImport>>>,boundary:number)=>JSON.stringify([data.training,boundary]);
async function allCalendars(){
 if((await Calendar.getCalendarPermissions()).status!=='granted')throw Error('Full calendar access is required to check for conflicts.');
 const cals:any[]=await Calendar.getCalendars('event' as any);
 if(!cals.length)throw Error('No accessible calendars. No event was added.');
 return cals;
}
export async function chooseTrainingCalendars(){
 if(!allowed())throw Error('Calendar scheduling requires personal conversation while Alice is open.');
 if((await Calendar.getCalendarPermissions()).status!=='granted'&&(await Calendar.requestCalendarPermissions()).status!=='granted')throw Error('Calendar permission was not granted.');
 return targets();
}
async function targets(){return (await allCalendars()).filter(c=>c.allowsModifications===true&&typeof c.id==='string').map(c=>({id:c.id,title:String(c.title??'Calendar')+' · '+String(c.source?.name??'Local')}));}
const service=workoutCalendarService({
 source:async()=>{const d=await readTrainingImport();return d?trainingCalendarSource(d,getSettings().trainingBoundaryMinute):null;},
 calendars:targets,
 events:async slot=>await Calendar.listEvents(await allCalendars(),new Date(slot.start),new Date(slot.end)) as any,
 create:async(id,slot,guard)=>{const c=(await allCalendars()).find(x=>x.id===id&&x.allowsModifications===true);if(!c||!allowed())throw Error('Writable calendar unavailable.');guard();await c.createEvent({title:slot.title,startDate:new Date(slot.start),endDate:new Date(slot.end)});},
 scope:contextRevision,allowed,clock:Date.now
});
export const previewWorkout=(slot:WorkoutSlot,source:string,id:string)=>service.preview(slot,source,id);
export const saveWorkout=(preview:WorkoutPreview)=>calendarWrite(()=>service.save(preview));
