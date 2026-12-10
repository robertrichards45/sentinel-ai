/** Health probes are coalesced and tied to the current configured gateway. */
import {getSettings,onSettings} from './settings';
let offline=false,url='',generation=0;
let pending:{promise:Promise<boolean>;controller:AbortController}|null=null;
const listeners=new Set<(off:boolean)=>void>();
export const offlineNow=()=>offline;
export const onOffline=(fn:(off:boolean)=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};};
function invalidate(){generation++;pending?.controller.abort();pending=null;}
onSettings(s=>{if(s.privacyMode)invalidate();});
export function setHealthUrl(u:string){if(url!==u){invalidate();url=u;set(!u);}}
function clearPending(ctl:AbortController){if(pending?.controller===ctl)pending=null;}
export async function checkNet():Promise<boolean>{
 if(getSettings().privacyMode||!url)return false;
 if(pending)return pending.promise;
 const rev=generation,base=url,ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),3000);
 const current=()=>generation===rev&&url===base&&!getSettings().privacyMode;
 const promise=(async()=>{
  try{const r=await fetch(base,{signal:ctl.signal,redirect:'error'});if(!current())return false;set(!r.ok);return r.ok;}
  catch{if(current())set(true);return false;}
  finally{clearTimeout(timer);clearPending(ctl);}
 })();pending={promise,controller:ctl};return promise;
}
function set(off:boolean){if(off!==offline){offline=off;listeners.forEach(l=>{try{l(off);}catch{}});}}
setInterval(()=>{void checkNet();},45000);
