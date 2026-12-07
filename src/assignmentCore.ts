/** Persistent local assignments; tracking is not external execution. */
export type AssignmentStatus = 'open' | 'waiting' | 'done';
export type Assignment = { id:string; title:string; due?:string; nextStep?:string; status:AssignmentStatus; created:number; updated:number };
export type AssignmentInput = { title:string; due?:string; nextStep?:string };
export type AssignmentPatch = { status?:AssignmentStatus; due?:string; nextStep?:string };
const clean=(v:unknown,max:number)=>typeof v==='string'?v.trim().replace(/\s+/g,' ').slice(0,max):'';
const norm=(s:string)=>clean(s,160).toLowerCase();
export const localDate=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export function validDue(v:unknown):v is string {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T12:00:00');
  return Number.isFinite(d.getTime())&&localDate(d)===v;
}
export function newAssignment(items:Assignment[],input:AssignmentInput,id:string,now:number){
  const title=clean(input.title,160),nextStep=clean(input.nextStep,240);
  if(!title)throw new Error('Give the assignment a title.');
  if(input.due!==undefined&&!validDue(input.due))throw new Error('Use a real due date (YYYY-MM-DD).');
  const same=items.find(x=>x.status!=='done'&&norm(x.title)===norm(title));
  if(same)return {items,assignment:same,created:false};
  if(items.length>=500)throw new Error('Assignment storage is full. Remove a completed assignment first.');
  if(!id||items.some(x=>x.id===id))throw new Error('Assignment identifier collision. Try again.');
  const assignment:Assignment={id,title,...(input.due?{due:input.due}:{}),...(nextStep?{nextStep}:{}),status:'open',created:now,updated:now};
  return {items:[...items,assignment],assignment,created:true};
}
export function changeAssignment(items:Assignment[],ref:string,patch:AssignmentPatch,now:number){
  const exact=items.find(x=>x.id===ref),matches=exact?[exact]:items.filter(x=>norm(x.title)===norm(ref));
  if(matches.length!==1)throw new Error(matches.length?'Several assignments match. Choose on screen.':'No matching assignment. Use its exact title.');
  if(patch.status!==undefined&&!['open','waiting','done'].includes(patch.status))throw new Error('Invalid status.');
  if(patch.due!==undefined&&!validDue(patch.due))throw new Error('Use a real due date (YYYY-MM-DD).');
  const x=matches[0];
  if(patch.status&&patch.status!=='done'&&items.some(y=>y.id!==x.id&&y.status!=='done'&&norm(y.title)===norm(x.title)))throw new Error('Another active assignment already has that title.');
  const assignment:Assignment={...x,...(patch.status?{status:patch.status}:{}),...(patch.due?{due:patch.due}:{}),...(patch.nextStep!==undefined?{nextStep:clean(patch.nextStep,240)||undefined}:{}),updated:now};
  return {items:items.map(y=>y.id===x.id?assignment:y),assignment};
}
export function sortAssignments(items:Assignment[]){
  return [...items].sort((a,b)=>Number(a.status==='done')-Number(b.status==='done')||(a.due??'9999-12-31').localeCompare(b.due??'9999-12-31')||Number(a.status==='waiting')-Number(b.status==='waiting')||b.updated-a.updated||a.id.localeCompare(b.id));
}
export function assignmentSummary(items:Assignment[],today=localDate(new Date())){
  const open=sortAssignments(items).filter(x=>x.status!=='done');
  return {open,overdue:open.filter(x=>x.due&&x.due<today).length,waiting:open.filter(x=>x.status==='waiting').length,done:items.length-open.length};
}
export function assignmentText(items:Assignment[]){
  const s=assignmentSummary(items);
  if(!s.open.length)return 'No active assignments.';
  return s.open.length+' active assignments, '+s.overdue+' overdue, '+s.waiting+' waiting. '+s.open.slice(0,8).map(x=>x.title+(x.status==='waiting'?' (waiting)':'')+(x.due?', due '+x.due:'')+(x.nextStep?', next: '+x.nextStep:'')).join('; ')+(s.open.length>8?'; and '+(s.open.length-8)+' more.':'.');
}
