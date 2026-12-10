import {isolated} from './contextScopeCore';
import {getSettings,onSettings} from './settings';
import {micExplainsBusy} from './micState';
import {isDeepAsleep,whenSleeping} from './quiet';
import {automaticAllowed,quietNow,snoozed} from './quietHoursCore';
import {speechGeneration,speak,stopSpeaking,isSpeaking} from './voice';
let revision=0,last=JSON.stringify([getSettings().privacyMode,getSettings().quietHours,getSettings().announcementSnoozeUntil,getSettings().dailyHeadsUp,getSettings().catchUp,getSettings().conversationScope]),ownSpeech:number|null=null;
export const automaticSpeechAllowed=()=>!isolated(getSettings())&&automaticAllowed(getSettings(),isDeepAsleep());
export const announcementRevision=()=>revision;
function interrupt(){revision++;if(ownSpeech!==null&&speechGeneration()===ownSpeech)stopSpeaking();}
onSettings(s=>{const key=JSON.stringify([s.privacyMode,s.quietHours,s.announcementSnoozeUntil,s.dailyHeadsUp,s.catchUp,s.conversationScope]);if(last!==key){last=key;interrupt();}});
whenSleeping(interrupt);
export const announcementPaused=()=>quietNow(getSettings().quietHours)||snoozed(getSettings().announcementSnoozeUntil,Date.now());
export async function speakAutomatic(text:string,expected:number){
 if(expected!==revision||!automaticSpeechAllowed())return false;
 // Do not interrupt an explicit user utterance or pay for unsolicited voice output.
 const gen=speechGeneration();if(ownSpeech!==null||isSpeaking()||micExplainsBusy())return false;
 const task=speak(text,undefined,undefined,true);ownSpeech=gen+1;
 try{await task;return expected===revision&&automaticSpeechAllowed()&&speechGeneration()===gen+1;}
 finally{if(ownSpeech===gen+1)ownSpeech=null;}
}
