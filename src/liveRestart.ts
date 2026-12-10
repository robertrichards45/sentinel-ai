/** Coalesce delayed mode/voice restarts; invalidate pending restarts on explicit sleep. */
import {whenSleeping,isAsleep} from './quiet';
import {getSettings} from './settings';
type Fn=()=>Promise<void>;
let restarter:Fn|null=null;
let timer:ReturnType<typeof setTimeout>|null=null;
export const setLiveRestarter=(fn:Fn)=>{restarter=fn;};
whenSleeping(()=>{if(timer){clearTimeout(timer);timer=null;}});
export const restartLiveSoon=()=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=null;if(!isAsleep()&&!getSettings().privacyMode)void restarter?.().catch(()=>{});},4000);};
