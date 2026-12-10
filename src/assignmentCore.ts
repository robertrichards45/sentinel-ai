/** Persistent local assignments; tracking is not external execution. */
export const assignmentAreas=['personal','work','home','gym'] as const;
export type AssignmentArea=typeof assignmentAreas[number];
export const validArea=(v:unknown):v is AssignmentArea=>typeof v==='string'&&(assignmentAreas as readonly string[]).includes(v);
export type AssignmentStatus = 'open' | 'waiting' | 'done';
export type AssignmentPriority='low'|'normal'|'high';
export const assignmentPriorities:AssignmentPriority[]=['low','normal','high'];
export type Assignment = { id:string; title:string; due?:string; followUp?:string; nextStep?:string; status:AssignmentStatus; created:number; updated:number; priority?:AssignmentPriority; dependencyIds?:string[]; statusSince?:number; area?:AssignmentArea };
export type AssignmentInput = { title:string; due?:string; followUp?:string; nextStep?:string; priority?:AssignmentPriority; dependsOn?:string[]; area?:AssignmentArea };
export type AssignmentPatch = { expectedUpdated?:number; area?:AssignmentArea; status?:AssignmentStatus; due?:string|null; followUp?:string|null; nextStep?:string; priority?:AssignmentPriority; dependsOn?:string[] };
const clean=(v:unknown,max:number)=>typeof v==='string'?v.trim().replace(/\s+/g,' ').slice(0,max):'';
const norm=(s:string)=>clean(s,160).toLowerCase();
export const localDate=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export function validDue(v:unknown):v is string {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T12:00:00');
  return Number.isFinite(d.getTime())&&localDate(d)===v;
}
export function resolveDependencies(items:Assignment[],refs:string[]){
  if(!Array.isArray(refs)||refs.length>20||refs.some(r=>typeof r!=='string'||!r.trim()))throw Error('Use up to 20 exact assignment titles.');
  return [...new Set(refs.map(ref=>{const exact=items.find(x=>x.id===ref);const matches=exact?[exact]:items.filter(x=>norm(x.title)===norm(ref));if(matches.length!==1)throw Error('Missing or ambiguous prerequisite: '+ref);return matches[0].id;}))];
}
export function dependencyProblems(items:Assignment[],x:Assignment){
  const byId=new Map(items.map(a=>[a.id,a]));return (x.dependencyIds??[]).flatMap(id=>{const a=byId.get(id);return !a||a.status!=='done'?[a?.title??'Missing prerequisite']:[];});
}
export function validateDependencies(items:Assignment[]){
  const byId=new Map(items.map(a=>[a.id,a])),seen=new Set<string>(),active=new Set<string>();
  const visit=(id:string)=>{if(active.has(id))throw Error('Assignment dependencies cannot form a cycle.');if(seen.has(id))return;const x=byId.get(id);if(!x)throw Error('Missing assignment prerequisite.');active.add(id);for(const d of x.dependencyIds??[])visit(d);active.delete(id);seen.add(id);};
  for(const x of items)visit(x.id);
}
export function newAssignment(items:Assignment[],input:AssignmentInput,id:string,now:number){
  const title=clean(input.title,160),nextStep=clean(input.nextStep,240);
  if(!title)throw new Error('Give the assignment a title.');
  if(input.due!==undefined&&!validDue(input.due))throw new Error('Use a real due date (YYYY-MM-DD).');
  if(input.followUp!==undefined&&!validDue(input.followUp))throw Error('Use a real follow-up date (YYYY-MM-DD).');
  if(input.area!==undefined&&!validArea(input.area))throw Error('Invalid assignment area.');
  const same=items.find(x=>x.status!=='done'&&norm(x.title)===norm(title));
  if(same)return {items,assignment:same,created:false};
  if(items.length>=500)throw new Error('Assignment storage is full. Remove a completed assignment first.');
  if(!id||items.some(x=>x.id===id))throw new Error('Assignment identifier collision. Try again.');
  if(input.priority!==undefined&&!assignmentPriorities.includes(input.priority))throw Error('Invalid assignment priority.');
  const dependencyIds=resolveDependencies(items,input.dependsOn??[]);
  const assignment:Assignment={id,title,...(input.due?{due:input.due}:{}),...(input.followUp?{followUp:input.followUp}:{}),...(nextStep?{nextStep}:{}),priority:input.priority??'normal',...(input.area?{area:input.area}:{}),dependencyIds,status:'open',statusSince:now,created:now,updated:now};
  return {items:[...items,assignment],assignment,created:true};
}
export function changeAssignment(items:Assignment[],ref:string,patch:AssignmentPatch,now:number){
  const exact=items.find(x=>x.id===ref),matches=exact?[exact]:items.filter(x=>norm(x.title)===norm(ref));
  if(matches.length!==1)throw new Error(matches.length?'Several assignments match. Choose on screen.':'No matching assignment. Use its exact title.');
  if(patch.status!==undefined&&!['open','waiting','done'].includes(patch.status))throw new Error('Invalid status.');
  if(patch.followUp!==undefined&&patch.followUp!==null&&!validDue(patch.followUp))throw Error('Use a real follow-up date (YYYY-MM-DD).');
  if(patch.due!==undefined&&patch.due!==null&&!validDue(patch.due))throw new Error('Use a real due date (YYYY-MM-DD).');
  const x=matches[0];
  if(patch.expectedUpdated!==undefined&&patch.expectedUpdated!==x.updated)throw Error('Assignment changed since editing began. Reopen it before saving.');
  if(patch.area!==undefined&&!validArea(patch.area))throw Error('Invalid assignment area.');
  if(patch.priority!==undefined&&!assignmentPriorities.includes(patch.priority))throw Error('Invalid assignment priority.');
  const dependencyIds=patch.dependsOn!==undefined?resolveDependencies(items,patch.dependsOn):(x.dependencyIds??[]);
  if(patch.status&&patch.status!=='done'&&items.some(y=>y.id!==x.id&&y.status!=='done'&&norm(y.title)===norm(x.title)))throw new Error('Another active assignment already has that title.');
  const assignment:Assignment={...x,...(patch.status?{status:patch.status}:{}),...(patch.due!==undefined?{due:patch.due??undefined}:{}),...(patch.followUp!==undefined?{followUp:patch.followUp??undefined}:{}),...(patch.nextStep!==undefined?{nextStep:clean(patch.nextStep,240)||undefined}:{}),priority:patch.priority??x.priority??'normal',...(patch.area?{area:patch.area}:{}),dependencyIds,statusSince:patch.status&&patch.status!==x.status?now:x.statusSince??x.updated,updated:now};
  const next=items.map(y=>y.id===x.id?assignment:y);validateDependencies(next);
  if(next.some(y=>y.status==='done'&&dependencyProblems(next,y).length))throw Error('Complete the prerequisites first.');
  if(x.status==='done'&&assignment.status!=='done'&&next.some(y=>y.status==='done'&&y.dependencyIds?.includes(x.id)))throw Error('Reopen the completed dependent assignment first.');
  return {items:next,assignment};
}
export function sortAssignments(items:Assignment[]){
  return [...items].sort((a,b)=>Number(a.status==='done')-Number(b.status==='done')||(a.due??'9999-12-31').localeCompare(b.due??'9999-12-31')||assignmentPriorities.indexOf(b.priority??'normal')-assignmentPriorities.indexOf(a.priority??'normal')||Number(a.status==='waiting')-Number(b.status==='waiting')||b.updated-a.updated||a.id.localeCompare(b.id));
}
export function assignmentSummary(items:Assignment[],today=localDate(new Date())){
  const open=sortAssignments(items).filter(x=>x.status!=='done');
  return {open,followUps:open.filter(x=>x.followUp&&x.followUp<=today).length,overdue:open.filter(x=>x.due&&x.due<today).length,waiting:open.filter(x=>x.status==='waiting').length,blocked:open.filter(x=>dependencyProblems(items,x).length>0).length,done:items.length-open.length};
}
export function assignmentText(items:Assignment[]){
  const s=assignmentSummary(items);
  if(!s.open.length)return 'No active assignments.';
  return s.open.length+' active assignments, '+s.overdue+' overdue, '+s.waiting+' waiting, '+s.blocked+' blocked, '+s.followUps+' follow-ups due. '+s.open.slice(0,8).map(x=>x.title+(x.status==='waiting'?' (waiting)':'')+(x.priority==='high'?' (high priority)':'')+(dependencyProblems(items,x).length?' (blocked by '+dependencyProblems(items,x).join(', ')+')':'')+(x.due?', due '+x.due:'')+(x.followUp?', follow up '+x.followUp:'')+(x.nextStep?', next: '+x.nextStep:'')).join('; ')+(s.open.length>8?'; and '+(s.open.length-8)+' more.':'.');
}
