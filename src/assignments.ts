import { readJsonStrict, writeJson } from './storage';
import { Assignment, AssignmentInput, AssignmentPatch, newAssignment, changeAssignment, assignmentText, sortAssignments, validDue, assignmentPriorities,validateDependencies,validArea,dependencyProblems } from './assignmentCore';
const FILE='assignments-v1.json';
const listeners=new Set<(items:Assignment[])=>void>();
let tail:Promise<unknown>=Promise.resolve();
function queue<T>(work:()=>Promise<T>):Promise<T>{
  const next=tail.then(work,work);tail=next.catch(()=>undefined);return next;
}
async function load():Promise<Assignment[]>{
  const data=await readJsonStrict<unknown>(FILE,[]);
  if(!Array.isArray(data)||data.length>500||!data.every(x=>x&&typeof x.id==='string'&&typeof x.title==='string'&&x.title.trim()&&['open','waiting','done'].includes(x.status)&&Number.isFinite(x.created)&&Number.isFinite(x.updated)&&(x.due===undefined||validDue(x.due))&&(x.followUp===undefined||validDue(x.followUp))&&(x.nextStep===undefined||typeof x.nextStep==='string')&&(x.priority===undefined||assignmentPriorities.includes(x.priority))&&(x.area===undefined||validArea(x.area))&&(x.statusSince===undefined||Number.isFinite(x.statusSince))&&(x.dependencyIds===undefined||(Array.isArray(x.dependencyIds)&&x.dependencyIds.length<=20&&x.dependencyIds.every((d:unknown)=>typeof d==='string'))))||new Set(data.map(x=>x.id)).size!==data.length)throw new Error('Assignment data could not be read safely. Nothing was overwritten.');
  validateDependencies(data as Assignment[]);
  if(data.some(x=>x.status==='done'&&dependencyProblems(data,x).length))throw Error('Completed assignment has unfinished prerequisites. Nothing was overwritten.');
  return data as Assignment[];
}
async function save(items:Assignment[]){
  await writeJson(FILE,items);
  const sorted=sortAssignments(items);listeners.forEach(fn=>{try{fn(sorted);}catch{}});
}
export const assignments={
  list:()=>queue(async()=>sortAssignments(await load())),
  on(fn:(items:Assignment[])=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  create(input:AssignmentInput){return queue(async()=>{
    const now=Date.now(),r=newAssignment(await load(),input,now.toString(36)+'-'+Math.random().toString(36).slice(2,12),now);
    if(r.created)await save(r.items);return r;
  });},
  update(ref:string,patch:AssignmentPatch){return queue(async()=>{
    const r=changeAssignment(await load(),ref,patch,Date.now());await save(r.items);return r.assignment;
  });},
  removeCompleted(id:string){return queue(async()=>{
    const items=await load(),x=items.find(a=>a.id===id);
    if(!x||x.status!=='done')throw new Error('Only completed assignments can be removed.');
    if(items.some(a=>a.dependencyIds?.includes(id)))throw Error('This assignment is a prerequisite for another assignment. Remove that dependency first.');
    await save(items.filter(a=>a.id!==id));
  });},
  async describe():Promise<string>{return assignmentText(await assignments.list());},
};
