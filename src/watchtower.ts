import { readJsonStrict,writeJson } from './storage';
import { assignments } from './assignments';
import { localDate } from './assignmentCore';
import { WatchStore,WatchKind,WatchState,emptyWatch,validateWatchStore,addRule,editRule,setRuleState,evaluateWatch,previewRule,ruleFingerprint,markReviewed,removeRule,watchText } from './watchCore';
const FILE='watchtower-v1.json';
let tail:Promise<unknown>=Promise.resolve();
const listeners=new Set<(s:WatchStore)=>void>();
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;}
async function load(){return validateWatchStore(await readJsonStrict<unknown>(FILE,emptyWatch()));}
async function save(s:WatchStore){await writeJson(FILE,s);listeners.forEach(fn=>{try{fn(s);}catch{}});return s;}
export const watchtower={
  list:()=>queue(load),
  on(fn:(s:WatchStore)=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  draft(input:{title:string;kind:WatchKind;days?:number;expires?:string;assignmentId?:string;cadence?:'daily'|'once'}){return queue(async()=>{
    if(input.assignmentId&&!(await assignments.list()).some(a=>a.id===input.assignmentId))throw Error('Assignment not found.');
    const now=Date.now(),r=addRule(await load(),input,now.toString(36)+'-'+Math.random().toString(36).slice(2,12),now);
    if(r.created)await save(r.store);return r;
  });},
  editFromScreen(id:string,patch:Parameters<typeof editRule>[2]){return queue(async()=>{if(patch.assignmentId&&!(await assignments.list()).some(a=>a.id===patch.assignmentId))throw Error('Assignment not found.');return save(editRule(await load(),id,patch));});},
  // Activation is deliberately exposed only to the review UI, never to model tools.
  preview(id:string){return queue(async()=>previewRule(await load(),await assignments.list(),id));},
  stateFromScreen(id:string,state:WatchState,expected?:string){return queue(async()=>{const s=await load();if(state==='active'){const r=s.rules.find(x=>x.id===id);if(!r||!expected||ruleFingerprint(r)!==expected)throw Error('Rule changed. Review the current preview before enabling.');previewRule(s,await assignments.list(),id);}return save(setRuleState(s,id,state,localDate(new Date())));});},
  reviewAll(){return queue(async()=>{const s=await load();return save({...s,alerts:s.alerts.map(a=>({...a,reviewed:true}))});});},
  review(id:string){return queue(async()=>save(markReviewed(await load(),id)));},
  removeFromScreen(id:string){return queue(async()=>save(removeRule(await load(),id)));},
  check(){return queue(async()=>{const s=await load();if(!s.rules.some(r=>r.state==='active'))return s;const next=evaluateWatch(s,await assignments.list());if(JSON.stringify(next)!==JSON.stringify(s))await save(next);return next;});},
  async describe(){return watchText(await watchtower.check());},
};
