export type RepairComponent='wake'|'live'|'glasses';
export type RepairOutcome='pending'|'verified'|'failed'|'deferred';
export type RepairRecord={component:RepairComponent;attempts:number;failures:number;outcome:RepairOutcome;last:number;next:number};
export const REPAIR_CODES:Record<RepairComponent,number>={wake:1,live:2,glasses:3};
export class RepairLedger {
 private records=new Map<RepairComponent,RepairRecord>();
 constructor(private cooldown=60000){}
 snapshot(){return [...this.records.values()].map(r=>({...r}));}
 begin(component:RepairComponent,now:number):boolean{
  const old=this.records.get(component);
  if(old&&(old.outcome==='pending'||now<old.next))return false;
  this.records.set(component,{component,attempts:(old?.attempts??0)+1,failures:old?.failures??0,outcome:'pending',last:now,next:now+this.cooldown});
  return true;
 }
 finish(component:RepairComponent,outcome:Exclude<RepairOutcome,'pending'>,now:number){
  const old=this.records.get(component);if(!old||old.outcome!=='pending')return null;
  const failures=outcome==='failed'?old.failures+1:outcome==='verified'?0:old.failures;
  const record={...old,outcome,failures,next:now+Math.min(900000,this.cooldown*2**Math.min(failures,4))};
  this.records.set(component,record);return {...record};
 }
}
