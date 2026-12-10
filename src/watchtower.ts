import { readJsonStrict,writeJson } from './storage';
import { assignments } from './assignments';
import { localDate } from './assignmentCore';
import { WatchStore,WatchKind,WatchState,emptyWatch,validateWatchStore,addRule,setRuleState,evaluateWatch,markReviewed,removeRule,watchText } from './watchCore';
const FILE='watchtower-v1.json';
let tail:Promise<unknown>=Promise.resolve();
const listeners=new Set<(s:WatchStore)=>void>();
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;}
async function load(){return validateWatchStore(await readJsonStrict<unknown>(FILE,emptyWatch()));}
async function save(s:WatchStore){await writeJson(FILE,s);listeners.forEach(fn=>{try{fn(s);}catch{}});return s;}
export const watchtower={
  list:()=>queue(load),
  on(fn:(s:WatchStore)=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  draft(input:{title:string;kind:WatchKind;days?:number;expires?:string}){return queue(async()=>{
    const now=Date.now(),r=addRule(await load(),input,now.toString(36)+'-'+Math.random().toString(36).slice(2,12),now);
    if(r.created)await save(r.store);return r;
  });},
  // Activation is deliberately exposed only to the review UI, never to model tools.
  stateFromScreen(id:string,state:WatchState){return queue(async()=>save(setRuleState(await load(),id,state,localDate(new Date()))));},
  review(id:string){return queue(async()=>save(markReviewed(await load(),id)));},
  removeFromScreen(id:string){return queue(async()=>save(removeRule(await load(),id)));},
  check(){return queue(async()=>{const s=await load();if(!s.rules.some(r=>r.state==='active'))return s;const next=evaluateWatch(s,await assignments.list());if(JSON.stringify(next)!==JSON.stringify(s))await save(next);return next;});},
  async describe(){return watchText(await watchtower.check());},
};
