/**
 * Self-repair. A watchdog checks Alice's parts every 15 seconds and fixes what it can on its own:
 *  - a conversation stuck "thinking" or "connecting" → cut off / restart it
 *  - "Hey Alice" switched on but not listening → restart it
 *  - glasses dropped → reconnect (and re-send the headphones setup when they come back)
 *  - the server unreachable → re-check, and use no-signal mode meanwhile
 * Every fix is written to the diagnostic diary, so repeated faults reach the developer and get fixed for good
 * in the next update. "Alice, fix yourself" / "run a self-check" runs a full check and says what it found.
 * (An app can't rewrite its own code on an iPhone; Apple doesn't allow it. This repairs the running app.)
 */
import * as Calendar from 'expo-calendar';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { AudioManager } from 'react-native-audio-api';
import { getPermissionsAsync as contactsPerm } from 'expo-contacts';
import { live } from './live';
import { glasses } from './ble';
import { getSettings } from './settings';
import { checkNet, offlineNow } from './netState';
import { wakeWordHealth, restartWakeWord } from './wakeWord';
import { note, flushDiary, diaryEvents } from './diary';
import {problemRegister} from './problemCore';

import {RepairLedger,REPAIR_CODES,type RepairComponent} from './repairCore';
const ledger=new RepairLedger();
export const repairSnapshot=()=>ledger.snapshot();
let fixes=0;
let diagnosticRun:Promise<string>|null=null;
function recover(component:RepairComponent,_what:string,action:()=>boolean|void|Promise<unknown>,verify:()=>boolean){
 if(!ledger.begin(component,Date.now()))return;
 const finish=(outcome:'verified'|'failed'|'deferred')=>{
  const result=ledger.finish(component,outcome,Date.now());
  if(!result)return;
  if(outcome==='verified')fixes++;
  note('repair-outcome',{code:REPAIR_CODES[component],attempt:result.attempts,count:result.failures,success:outcome==='verified',status:outcome==='verified'?1:outcome==='failed'?2:3});
 };
 Promise.resolve().then(()=>diagnosticRun?false:action()).then(accepted=>{
  if(accepted===false){finish('deferred');return;}
  setTimeout(()=>{try{finish(verify()?'verified':'failed');}catch{finish('failed');}},5000);
 },()=>finish('failed'));
 setTimeout(()=>finish('failed'),30000);
 note('repair-attempt',{code:REPAIR_CODES[component]});
}
function tick(){
 if(diagnosticRun)return; // a diagnostic tool is legitimate work, not a stalled response
 try{
  const age=Date.now()-live.stateSince;
  if((live.state==='thinking'&&age>30000)||(live.state==='connecting'&&age>25000)||(live.state==='speaking'&&age>120000)){
   recover('live','live-stalled',()=>live.stop(),()=>live.state==='off');
  }
  const w=wakeWordHealth();
  if(getSettings().heyAlice&&w.enabled&&!w.running&&!w.busy&&!w.paused&&w.idleMs>20000)
   recover('wake','wake-word-restart',()=>restartWakeWord(),()=>wakeWordHealth().running);
  if(glasses.wantsConnection&&glasses.state==='error')
   recover('glasses','glasses-reconnect',()=>glasses.connect(),()=>glasses.state==='connected');
 }catch{note('self-repair-error');}
}
setInterval(tick, 15000);

/** Full self-check, spoken back. */
export function selfCheck():Promise<string>{
 if(diagnosticRun)return diagnosticRun;
 diagnosticRun=Promise.resolve().then(runSelfCheck).catch(()=>{note('self-check-error');return 'Diagnostics could not finish. The failure was recorded; your conversation was not deliberately stopped.';}).finally(()=>{diagnosticRun=null;});
 return diagnosticRun;
}
async function runSelfCheck(): Promise<string> {
  note('self-check-start');
  const activeVoice=()=>live.state!=='off'&&live.state!=='error';
  const bounded=async<T>(fn:()=>Promise<T>,fallback:T):Promise<T>=>{
   let timer:ReturnType<typeof setTimeout>|undefined;
   try{return await Promise.race([Promise.resolve().then(fn),new Promise<T>(resolve=>{timer=setTimeout(()=>resolve(fallback),2000);})]);}catch{return fallback;}finally{if(timer)clearTimeout(timer);}
  };
  const ok: string[] = [], bad: string[] = [], did: string[] = [];
  const online = await bounded(checkNet,false);
  (online ? ok : bad).push(online ? 'internet and my server' : "my server (I'll use no-signal mode until it's back)");
  const perm = async (label: string, f: () => Promise<any>) => { try { const p = await bounded(f,null); (p?.granted || p?.status === 'granted' || p === 'Granted' ? ok : bad).push(label); } catch { bad.push(label); } };
  if(activeVoice())ok.push('active voice session (native audio probes deferred)');
  else {await perm('microphone', async () => AudioManager.checkRecordingPermissions());await perm('speech recognition', () => ExpoSpeechRecognitionModule.getPermissionsAsync());}
  await perm('calendar', () => Calendar.getCalendarPermissions());
  await perm('reminders', () => Calendar.getRemindersPermissions());
  await perm('location', () => Location.getForegroundPermissionsAsync());
  await perm('contacts', () => contactsPerm());
  await perm('notifications', () => Notifications.getPermissionsAsync());
  // A diagnostic invoked by a live tool must not cancel its own response.
  const problems=problemRegister(diaryEvents());
  if (activeVoice()) {did.push('deferred audio repairs until the conversation ends');}
  else if (getSettings().heyAlice) { if(restartWakeWord()) did.push('requested Hey Alice recovery'); else if(wakeWordHealth().paused) bad.push('Hey Alice audio access temporarily unavailable'); }
  if (!activeVoice() && glasses.wantsConnection && glasses.state !== 'connected') { glasses.connect().catch(() => {}); did.push('reconnecting the glasses'); }
  else if (!activeVoice() && glasses.state === 'connected') { ok.push('glasses'); try { (glasses as any).syncAudio?.(true); did.push('re-sent the glasses headphones setup'); } catch {} }
  note('self-check', { ok: ok.length, bad, did, fixesSoFar: fixes, offline: offlineNow() });
  flushDiary?.();
  const badText = bad.length ? ` Not working: ${bad.join(', ')}.${bad.some((b) => !b.startsWith('my server')) ? ' Turn those on in the iPhone Settings app, under Alice.' : ''}` : '';
  return `Self-check done. Working: ${ok.join(', ')}.${badText}${did.length ? ` I also ${did.join(', ')}.` : ''} Recorded problem categories: ${problems.length?problems.map(p=>p.code+' ('+p.count+')').join(', '):'none in the retained diary'}. Unresolved software defects require a tested update.`;
}
