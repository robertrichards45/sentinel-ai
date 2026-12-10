import { Assignment, localDate, validDue } from './assignmentCore';
export type WatchKind='due_soon'|'overdue'|'waiting'|'follow_up';
export type WatchState='draft'|'active'|'paused';
export type WatchRule={id:string;title:string;kind:WatchKind;days:number;state:WatchState;created:number;expires?:string;assignmentId?:string;cadence?:'daily'|'once'};
export type WatchAlert={id:string;ruleId:string;assignmentId:string;title:string;reason:string;date:string;reviewed:boolean};
export type WatchStore={rules:WatchRule[];alerts:WatchAlert[];lastCheck?:string;capacityReached?:boolean};
export const emptyWatch=():WatchStore=>({rules:[],alerts:[]});
export const watchKinds:WatchKind[]=['due_soon','overdue','waiting','follow_up'];
export const kindLabel=(k:WatchKind)=>k==='due_soon'?'Due soon':k==='overdue'?'Overdue':k==='follow_up'?'Follow-up due':'Waiting for response';
export const validDays=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=1&&n<=30;
const normalizeRuleTitle = (title: string) => title.trim().replace(/\s+/g, ' ');
const ruleTitleKey = (title: string) => normalizeRuleTitle(title).toLowerCase();
export function addRule(s:WatchStore,input:{title:string;kind:WatchKind;days?:number;expires?:string;assignmentId?:string;cadence?:'daily'|'once'},id:string,now:number){
  const title = typeof input.title === 'string' ? normalizeRuleTitle(input.title).slice(0, 120).trimEnd() : '';
  if(!title||!watchKinds.includes(input.kind)||!id||!Number.isFinite(now))throw Error('Invalid automation draft.');
  const days=input.days??3;
  if(!validDays(days)||(input.expires!==undefined&&!validDue(input.expires)))throw Error('Use 1–30 days and a valid optional expiration date.');
  if(input.assignmentId!==undefined&&(typeof input.assignmentId!=='string'||!input.assignmentId.trim()))throw Error('Invalid assignment scope.');
  if(input.cadence!==undefined&&!['daily','once'].includes(input.cadence))throw Error('Invalid alert cadence.');
  const key = ruleTitleKey(title);
  const old = s.rules.find(r => ruleTitleKey(r.title) === key);
  if(old){
    if(old.kind!==input.kind||old.days!==days||old.expires!==input.expires||old.assignmentId!==input.assignmentId||(old.cadence??'daily')!==(input.cadence??'daily'))throw Error('A rule with that name already has different settings. Review or edit it first.');
    return {store:s,rule:old,created:false};
  }
  if(s.rules.length>=50||s.rules.some(r=>r.id===id))throw Error('Rule limit or identifier collision.');
  const rule:WatchRule={id,title,kind:input.kind,days,state:'draft',created:now,...(input.expires?{expires:input.expires}:{}),...(input.assignmentId?{assignmentId:input.assignmentId}:{}),cadence:input.cadence??'daily'};
  return {store:{...s,rules:[...s.rules,rule]},rule,created:true};
}
export function setRuleState(s:WatchStore,id:string,state:WatchState,today:string){
  if(!['draft','active','paused'].includes(state))throw Error('Invalid rule state.');
  const r=s.rules.find(x=>x.id===id);if(!r)throw Error('Rule not found.');
  if(state==='active'&&r.expires&&r.expires<today)throw Error('This rule has expired.');
  return {...s,rules:s.rules.map(x=>x.id===id?{...x,state}:x)};
}
export function editRule(s:WatchStore,id:string,patch:{title:string;kind:WatchKind;days:number;expires?:string;assignmentId?:string;cadence?:'daily'|'once'}):WatchStore{
  const old=s.rules.find(r=>r.id===id);if(!old)throw Error('Rule not found.');
  const result=addRule({...s,rules:s.rules.filter(r=>r.id!==id)},patch,id,old.created);
  if(!result.created)throw Error('A different rule already has that name.');
  return {...s,rules:s.rules.map(r=>r.id===id?result.rule:r)};
}
const day=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000;
export function ruleFingerprint(r:WatchRule){return JSON.stringify([r.id,r.title,r.kind,r.days,r.state,r.expires??null,r.assignmentId??null,r.cadence??'daily']);}
export function previewRule(s:WatchStore,items:Assignment[],id:string,today=localDate(new Date())){
  const rule=s.rules.find(r=>r.id===id);if(!rule)throw Error('Rule not found.');
  if(rule.assignmentId&&!items.some(a=>a.id===rule.assignmentId))throw Error('The scoped assignment no longer exists. Edit the rule first.');
  const enabled=setRuleState(s,id,'active',today);
  const isolated={...enabled,rules:enabled.rules.filter(r=>r.id===id),alerts:enabled.alerts.filter(a=>a.ruleId===id)};
  const before=new Set(isolated.alerts.map(a=>a.id));
  const result=evaluateWatch(isolated,items,today);
  const fresh=result.alerts.filter(a=>!before.has(a.id));
  return {fingerprint:ruleFingerprint(rule),title:rule.title,condition:kindLabel(rule.kind)+(rule.kind==='due_soon'||rule.kind==='waiting'?' ('+rule.days+' days)':''),scope:rule.assignmentId?items.find(a=>a.id===rule.assignmentId)!.title:'All assignments',cadence:rule.cadence==='once'?'Once per assignment':'Daily',expires:rule.expires??'No expiration',count:fresh.length,examples:fresh.slice(0,5).map(a=>a.title+' — '+a.reason)};
}
export function evaluateWatch(s:WatchStore,items:Assignment[],today=localDate(new Date())):WatchStore{
  if(!validDue(today))throw Error('Invalid review date.');
  const cutoff=day(today)-30;
  const retained=s.alerts.filter(a=>!a.reviewed||day(a.date)>=cutoff||s.rules.some(r=>r.id===a.ruleId&&r.cadence==='once'));
  const known=new Set(retained.map(a=>a.id)), fresh:WatchAlert[]=[];
  let capacityReached=false;
  for(const r of s.rules){
    if(r.state!=='active'||(r.expires&&r.expires<today))continue;
    for(const a of items){
      if(a.status==='done'||(r.assignmentId&&r.assignmentId!==a.id))continue;
      const distance=a.due&&validDue(a.due)?day(a.due)-day(today):null;
      const waitingDays=Math.max(0,day(today)-day(localDate(new Date(a.statusSince??a.updated))));
      const match=r.kind==='overdue'?distance!==null&&distance<0:r.kind==='due_soon'?distance!==null&&distance>=0&&distance<=r.days:r.kind==='follow_up'?!!a.followUp&&a.followUp<=today:a.status==='waiting'&&waitingDays>=r.days;
      if(!match)continue;
      const id=JSON.stringify([r.id,a.id,r.cadence==='once'?'once':today]);
      if(known.has(id))continue;
      if(retained.length+fresh.length>=10000){capacityReached=true;continue;}
      known.add(id);
      fresh.push({id,ruleId:r.id,assignmentId:a.id,title:a.title,reason:r.kind==='waiting'?'Waiting '+waitingDays+' days':r.kind==='follow_up'?'Follow up '+a.followUp:'Due '+a.due,date:today,reviewed:false});
    }
  }
  // Do not silently evict dedupe records or unreviewed history to make room.
  return {...s,lastCheck:today,alerts:[...retained,...fresh],capacityReached};
}
export function markReviewed(s:WatchStore,id:string):WatchStore{
  if(!s.alerts.some(a=>a.id===id))throw Error('Alert not found.');
  return {...s,alerts:s.alerts.map(a=>a.id===id?{...a,reviewed:true}:a)};
}
export function removeRule(s:WatchStore,id:string):WatchStore{
  if(!s.rules.some(r=>r.id===id))throw Error('Rule not found.');
  return {...s,rules:s.rules.filter(r=>r.id!==id),alerts:s.alerts.filter(a=>a.ruleId!==id)};
}
export function validateWatchStore(v:unknown):WatchStore{
  const s=v as WatchStore;
  if(!s||!Array.isArray(s.rules)||s.rules.length>50||!Array.isArray(s.alerts)||s.alerts.length>10000||(s.capacityReached!==undefined&&typeof s.capacityReached!=='boolean')||(s.lastCheck!==undefined&&!validDue(s.lastCheck)))throw Error('Invalid Watchtower data. Nothing was overwritten.');
  const ids=new Set<string>(),titles=new Set<string>();
  for(const r of s.rules){
    if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||typeof r.title!=='string'||!r.title.trim()||!watchKinds.includes(r.kind)||!validDays(r.days)||!['draft','active','paused'].includes(r.state)||!Number.isFinite(r.created)||(r.expires!==undefined&&!validDue(r.expires))||(r.assignmentId!==undefined&&(typeof r.assignmentId!=='string'||!r.assignmentId.trim()))||(r.cadence!==undefined&&!['daily','once'].includes(r.cadence)))throw Error('Invalid saved automation rule.');
    const title = ruleTitleKey(r.title);
    if(titles.has(title))throw Error('Duplicate saved automation rule name. Nothing was overwritten.');
    titles.add(title);ids.add(r.id);
  }
  const alertIds=new Set<string>();
  for(const a of s.alerts){
    if(!a||typeof a.id!=='string'||alertIds.has(a.id)||!ids.has(a.ruleId)||typeof a.assignmentId!=='string'||typeof a.title!=='string'||typeof a.reason!=='string'||!validDue(a.date)||typeof a.reviewed!=='boolean')throw Error('Invalid saved Watchtower alert.');
    alertIds.add(a.id);
  }
  return s;
}
export function watchText(s:WatchStore){
  const active=s.rules.filter(r=>r.state==='active').length, drafts=s.rules.filter(r=>r.state==='draft').length;
  const alerts=s.alerts.filter(a=>!a.reviewed).sort((a,b)=>b.date.localeCompare(a.date));
  return 'Local Watchtower: '+active+' enabled rules, '+drafts+' drafts, '+alerts.length+' unreviewed alerts. '+(s.capacityReached?'Alert storage limit reached; some matches were not recorded. ':'')+(s.lastCheck?'Last local review '+s.lastCheck+'. ':'Not checked yet. ')+alerts.slice(0,5).map(a=>a.title+' — '+a.reason+' (as of '+a.date+')').join('; ')+'. Checks occur while Alice is open or when requested; optional daily review notification is separate from checking. No external monitoring.';
}
