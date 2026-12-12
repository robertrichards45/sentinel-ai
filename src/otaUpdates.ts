/**
 * Over-the-air code updates from the Alice server (expo-updates, signed in CI, verified on the phone against
 * ota/certificate.pem). Only JavaScript and images change this way; native changes still need a new install.
 * Checks run at launch and when Alice comes to the foreground at most every 6 hours, never in Privacy or
 * Isolated mode. A downloaded update starts on the next launch, or now from Settings → App updates.
 */
import * as Updates from 'expo-updates';
import {AppState} from 'react-native';
import {getSettings} from './settings';
import {isolated} from './contextScopeCore';
import {otaSummary,shouldAutoCheck,OtaView} from './otaCore';

export type OtaResult='disabled'|'blocked'|'none'|'downloaded'|'error';
let ready=false,lastCheck:number|null=null,lastError:string|null=null,running:Promise<OtaResult>|null=null;
const active=()=>Updates.isEnabled&&!__DEV__;
const blocked=()=>{const s=getSettings();return !!s.privacyMode||isolated(s);};

export function checkCodeUpdate():Promise<OtaResult>{
 if(!active())return Promise.resolve('disabled');
 if(blocked())return Promise.resolve('blocked');
 if(running)return running;
 const job=(async():Promise<OtaResult>=>{
  try{
   const check=await Updates.checkForUpdateAsync();
   if(!check.isAvailable){lastError=null;return 'none';}
   if(blocked())return 'blocked'; // Privacy or Isolated mode may have turned on while the check was out.
   const fetched=await Updates.fetchUpdateAsync();
   lastError=null;
   if(fetched.isNew){ready=true;return 'downloaded';}
   return 'none';
  }catch(e){lastError=String((e as Error)?.message??e).slice(0,200);return 'error';}
  finally{lastCheck=Date.now();running=null;}
 })();
 running=job;
 return job;
}

export function otaView():OtaView{
 return {enabled:active(),embedded:Updates.isEmbeddedLaunch,createdAt:Updates.createdAt?Updates.createdAt.toISOString():null,runtime:Updates.runtimeVersion,ready,emergency:Updates.isEmergencyLaunch,lastError,lastCheck};
}
export const otaStatusText=()=>otaSummary(otaView());
export const codeUpdateReady=()=>ready;
/** Restarts Alice into the downloaded update. Only call from a user's tap. */
export function restartIntoUpdate(){return Updates.reloadAsync();}

let started=false;
export function startAutoUpdates(){
 if(started||!active())return;
 started=true;
 const maybe=()=>{if(shouldAutoCheck(lastCheck,Date.now(),blocked()))void checkCodeUpdate();};
 maybe();
 AppState.addEventListener('change',s=>{if(s==='active')maybe();});
}
