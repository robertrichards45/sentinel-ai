import {Assignment,AssignmentArea,dependencyProblems,localDate,validArea} from './assignmentCore';
import type {WatchStore} from './watchCore';
import type {PageWatch} from './pageWatchCore';
export type FocusArea='all'|AssignmentArea;
export type DashboardFocus={area:FocusArea;expiresAt:number};
export const focusAreas:FocusArea[]=['all','personal','work','home','gym'];
export function effectiveFocus(raw:unknown,now:number):FocusArea{
 const f=raw as DashboardFocus;
 return f&&validArea(f.area)&&Number.isFinite(f.expiresAt)&&f.expiresAt>now&&f.expiresAt<=now+24*3600000?f.area:'all';
}
export function focusChoice(area:FocusArea,hours:number,now:number):DashboardFocus{
 if(!focusAreas.includes(area)||![1,4,8].includes(hours)||!Number.isFinite(now))throw Error('Invalid dashboard focus.');
 return {area,expiresAt:area==='all'?0:now+hours*3600000};
}
export type ReviewInputs={assignments:Assignment[]|null;watch:WatchStore|null;pages:PageWatch[]|null};
export function commandCenter(input:ReviewInputs,now=new Date(),focus:FocusArea='all'){
 const today=localDate(now),all=input.assignments;
 const open=all?.filter(a=>a.status!=='done')??[];
 const chosen=open.filter(a=>focus==='all'||(a.area??'personal')===focus);
 const candidates=chosen.map(a=>{
  const blocked=dependencyProblems(all??[],a),due=a.due??'',follow=a.followUp??'';
  const overdue=!!due&&due<today,followDue=!!follow&&follow<=today,dueToday=due===today;
  const rank=overdue?0:dueToday?1:followDue?2:a.priority==='high'?3:blocked.length?4:a.status==='waiting'?6:5;
  const reasons=[overdue?'Overdue':dueToday?'Due today':'',followDue?'Follow-up due':'',a.priority==='high'?'High priority':'',blocked.length?'Blocked by '+blocked.join(', '):'',a.status==='waiting'?'Waiting':''].filter(Boolean);
  return {id:a.id,title:a.title,rank,area:a.area??'personal',due:a.due,followUp:a.followUp,nextStep:a.nextStep,blocked:blocked.length>0,reasons};
 }).sort((a,b)=>a.rank-b.rank||(a.due??'9999-12-31').localeCompare(b.due??'9999-12-31')||a.id.localeCompare(b.id));
 const unavailable=[!all?'assignments':'',!input.watch?'local Watchtower':'',!input.pages?'public page watches':''].filter(Boolean);
 const localAlerts=input.watch?.alerts.filter(a=>!a.reviewed).length??null;
 const pageAlerts=input.pages?.reduce((sum,p)=>sum+p.unreviewed,0)??null;
 const pageFailures=input.pages?.filter(p=>p.lastFailure===true).length??null;
 const uncheckedPages=input.pages?.filter(p=>!p.checked).length??null;
 return {focus,today,unavailable,total:all?open.length:null,focused:all?chosen.length:null,overdue:all?open.filter(a=>a.due&&a.due<today).length:null,blocked:all?open.filter(a=>dependencyProblems(all,a).length>0).length:null,followUps:all?open.filter(a=>a.followUp&&a.followUp<=today).length:null,localAlerts,pageAlerts,pageFailures,uncheckedPages,priorities:candidates.slice(0,5)};
}
export function commandCenterText(s:ReturnType<typeof commandCenter>){
 const out=['Local command center for '+s.today+'.'];
 if(s.total!==null)out.push(s.total+' active assignments across all areas, '+s.overdue+' overdue and '+s.followUps+' follow-ups due, '+s.blocked+' blocked.');
 if(s.localAlerts!==null)out.push(s.localAlerts+' unreviewed local Watchtower alerts.');
 if(s.pageAlerts!==null)out.push(s.pageAlerts+' unreviewed public-page change observations.');
 if(s.pageFailures)out.push(s.pageFailures+' page watches have a failed last attempt.');
 if(s.uncheckedPages)out.push(s.uncheckedPages+' page watches have no successful baseline.');
 if(s.priorities.length)out.push('Priority items'+(s.focus==='all'?'':' in '+s.focus)+': '+s.priorities.slice(0,3).map(a=>a.title+(a.reasons.length?' ('+a.reasons.join(', ')+')':'')+(a.nextStep?'; next: '+a.nextStep:'')).join('; ')+'.');
 if(s.unavailable.length)out.push('Unavailable sources: '+s.unavailable.join(', ')+'.');
 out.push('Saved local data only. No live external check performed.');
 return out.join(' ');
}
export const isCommandCenterRequest=(text:string)=>/^(?:hey alice[,:]?\s+)?(?:show|read|review|open|check) (?:my |the )?(?:life )?command center[.!?]?$/i.test(text.trim());
