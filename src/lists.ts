/** Native reminder lists: never guess a write target or report a partial write as complete. */
import * as Calendar from 'expo-calendar';
import { listMatches,selectList,selectOpenItem } from './matchCore';
import {getSettings,contextRevision} from './settings';
import {isolated} from './contextScopeCore';
export { listMatches };
type Review=(title:string,body:string)=>Promise<(()=>boolean)|null>;
const direct:Review=async()=>()=>true;
const scopeGuard=()=>{const rev=contextRevision();return ()=>rev===contextRevision()&&!isolated(getSettings());};
async function calendars():Promise<any[]>{
 const p=await Calendar.requestRemindersPermissions();
 if(p.status!=='granted')throw Error('I need Reminders permission for lists.');
 return Calendar.getCalendars('reminder' as any);
}
const same=(a:any,b:any)=>a?.id&&a.id===b?.id&&a.title===b?.title;
const writable=(l:any)=>l?.allowsModifications===true;
async function recheckList(original:any,name:string){
 const r=selectList(await calendars(),name);
 return r.kind==='found'&&same(original,r.value)&&writable(r.value)?r.value:null;
}
export async function addToList(list:string,items:string[],review:Review=direct):Promise<string>{
 const scope=scopeGuard();if(!scope())return 'Lists unavailable in isolated conversation.';
 const initial=await calendars(),found=selectList(initial,list);
 if(!scope())return 'List action cancelled.';
 if(found.kind==='ambiguous')return 'More than one list matches. Use its exact name.';
 const existing=found.kind==='found'?found.value:null;
 if(existing&&!writable(existing))return 'That list is read-only.';
 const title=existing?.title??list.replace(/^(my|the)\s+/i,'').replace(/\s+list$/i,'').trim();
 if(!title||!items.length)return 'A list name and items are required.';
 const guard=await review(existing?'Add reminder items?':'Create list and add items?',title+'\n'+items.join('\n'));
 if(!guard||!guard()||!scope())return 'List action cancelled. Nothing was added.';
 let l:any;
 if(existing){
  l=await recheckList(existing,list);
  if(!l||!guard()||!scope())return 'List changed or approval expired. Nothing was added.';
 }else{
  const fresh=await calendars(),r=selectList(fresh,list);
  if(r.kind!=='missing'||!guard()||!scope())return 'List changed or approval expired. Nothing was added.';
  const base=fresh.find(writable);
  if(!base?.source)return 'No writable reminders source is available.';
  l=await Calendar.createCalendar({title,entityType:'reminder',sourceId:base.source.id,source:base.source,color:'#8C6BFF'} as any);
 }
 const added:string[]=[];
 for(const it of items){
  if(!guard()||!scope())break;
  try{await l.createReminder({title:it});added.push(it);}catch{break;}
 }
 return added.length===items.length?`Added ${added.join(', ')} to your ${title} list.`:
 `Confirmed ${added.length} of ${items.length} items added to ${title}. The remaining items were not confirmed; check Reminders before retrying.`;
}
export async function readList(list:string):Promise<string>{
 const scope=scopeGuard();if(!scope())return 'Lists unavailable in isolated conversation.';
 const found=selectList(await calendars(),list);
 if(!scope())return 'List action cancelled.';
 if(found.kind==='ambiguous')return 'More than one list matches. Use its exact name.';
 if(found.kind==='missing')return `You don't have a ${list} list yet.`;
 const l=found.value;
 const items:any[]=await l.listReminders(null,null,'incomplete' as any).catch(()=>l.listReminders());
 if(!scope())return 'List action cancelled.';
 const open=items.filter(r=>!r.completed).map(r=>r.title).filter(Boolean);
 return open.length?`${open.length} on your ${l.title} list: ${open.slice(0,20).join(', ')}${open.length>20?`, and ${open.length-20} more`:''}.`:`Your ${l.title} list is empty.`;
}
export async function checkOff(list:string,item:string,review:Review=direct):Promise<string>{
 const scope=scopeGuard();if(!scope())return 'Lists unavailable in isolated conversation.';
 const found=selectList(await calendars(),list);
 if(!scope())return 'List action cancelled.';
 if(found.kind==='ambiguous')return 'More than one list matches. Use its exact name.';
 if(found.kind==='missing')return `You don't have a ${list} list.`;
 const l=found.value;if(!writable(l))return 'That list is read-only.';
 const selected=selectOpenItem<any>(await l.listReminders(),item);
 if(!scope())return 'List action cancelled.';
 if(selected.kind!=='found')return selected.kind==='ambiguous'?'Multiple open items have that name. Complete the intended item in Reminders.':'No exact open item matches.';
 const target=selected.value;
 const guard=await review('Check off reminder?',l.title+'\n'+target.title);
 if(!guard||!guard()||!scope())return 'List action cancelled.';
 const fresh=await recheckList(l,list);
 if(!fresh||!guard()||!scope())return 'List changed or approval expired.';
 const again=selectOpenItem<any>(await fresh.listReminders(),item);
 if(again.kind!=='found'||!same(target,again.value)||!guard()||!scope())return 'Item changed or approval expired. Nothing was checked off.';
 await again.value.update({completed:true,completionDate:new Date()});
 return `Checked off ${target.title}.`;
}
