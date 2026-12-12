export type RepairComponent='wake'|'live'|'glasses';
export type RepairOutcome='pending'|'verified'|'failed'|'deferred';
export type RepairRecord={component:RepairComponent;attempts:number;failures:number;outcome:RepairOutcome;last:number;next:number};
export const REPAIR_CODES:Record<RepairComponent,number>={wake:1,live:2,glasses:3};
export class RepairLedger {
 private records=new Map<RepairComponent,RepairRecord>();
 constructor(private cooldown=60000){}
 restore(raw:unknown,now:number){
  if(!Array.isArray(raw))return;
  for(const v of raw){
   if(!v||!Object.prototype.hasOwnProperty.call(REPAIR_CODES,v.component)||!['pending','verified','failed','deferred'].includes(v.outcome))continue;
   if(![v.attempts,v.failures,v.last,v.next].every(n=>Number.isSafeInteger(n)&&n>=0)||v.attempts<1||v.failures>v.attempts)continue;
   const component=v.component as RepairComponent;
   const record:RepairRecord={component,attempts:v.attempts,failures:v.failures,outcome:v.outcome,last:v.last,next:Math.min(v.next,now+900000)};
   if(record.outcome==='pending'){record.outcome='deferred';record.next=now+this.cooldown;}
   const old=this.records.get(component);if(!old||record.last>=old.last)this.records.set(component,record);
  }
 }
 snapshot(){return [...this.records.values()].map(r=>({...r}));}
 begin(component:RepairComponent,now:number):boolean{
  const old=this.records.get(component);
  if(old&&(old.outcome==='pending'||now<old.next))return false;
  this.records.set(component,{component,attempts:(old?.attempts??0)+1,failures:old?.failures??0,outcome:'pending',last:now,next:now+this.cooldown});
  return true;
 }
 finish(component:RepairComponent,outcome:Exclude<RepairOutcome,'pending'>,now:number,attempt?:number){
  const old=this.records.get(component);if(!old||old.outcome!=='pending'||(attempt!==undefined&&old.attempts!==attempt))return null;
  const failures=outcome==='failed'?old.failures+1:outcome==='verified'?0:old.failures;
  const record={...old,outcome,failures,next:now+Math.min(900000,this.cooldown*2**Math.min(failures,4))};
  this.records.set(component,record);return {...record};
 }
}
