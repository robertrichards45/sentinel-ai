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
import {readJsonStrict,writeJson} from './storage';
import {emptyCheckpoint,recoverCheckpoint,beginProbe,finishProbe,PROBES,type Probe} from './diagnosticCheckpoint';
const CHECKPOINT_FILE='diagnostic-checkpoint.json';
let checkpoint=emptyCheckpoint();
let checkpointReady=false;
const checkpointLoad=(async()=>{
 try{
  const recovered=recoverCheckpoint(await readJsonStrict<unknown>(CHECKPOINT_FILE,emptyCheckpoint()));
  checkpoint=recovered.state;
  if(recovered.interrupted){
   await writeJson(CHECKPOINT_FILE,checkpoint);
   note('diagnostic-interrupted',{code:PROBES.indexOf(recovered.interrupted)+1});
   flushDiary();
  }
  checkpointReady=true;
 }catch{note('diagnostic-checkpoint-error');}
})();

import {RepairLedger,REPAIR_CODES,type RepairComponent} from './repairCore';
const ledger=new RepairLedger();
const LEDGER_FILE='repair-ledger.json';
let ledgerReady=false;
let ledgerWrites=Promise.resolve();
const ledgerLoad=(async()=>{
 try{ledger.restore(await readJsonStrict<unknown>(LEDGER_FILE,[]),Date.now());await writeJson(LEDGER_FILE,ledger.snapshot());ledgerReady=true;}
 catch{note('repair-ledger-storage-error');}
})();
function persistLedger(){
 const snapshot=ledger.snapshot();
 const write=ledgerWrites.then(()=>writeJson(LEDGER_FILE,snapshot));
 ledgerWrites=write.catch(()=>{ledgerReady=false;note('repair-ledger-storage-error');});
 return write;
}
export const repairSnapshot=()=>ledger.snapshot();
let fixes=0;
export async function repairStatus():Promise<string>{
 await Promise.all([checkpointLoad,ledgerLoad]);
 const events=diaryEvents();
 const latest=new Map<number,{t:number;status:number}>();
 for(const e of events){const code=e.d?.code,status=e.d?.status;if(e.k==='repair-outcome'&&typeof code==='number'&&[1,2,3].includes(code)&&typeof status==='number'&&[1,2,3].includes(status)){const old=latest.get(code);if(!old||e.t>=old.t)latest.set(code,{t:e.t,status});}}
 for(const r of ledger.snapshot()){
  const code=REPAIR_CODES[r.component];
  const old=latest.get(code);
  if(r.outcome!=='pending'&&(!old||r.last>=old.t))latest.set(code,{t:r.last,status:r.outcome==='verified'?1:r.outcome==='failed'?2:3});
 }
 const labels:Record<number,string>={1:'wake word',2:'live conversation',3:'glasses'};
 const records=[...latest].map(([code,r])=>labels[code]+': '+(r.status===1?(code===2?'stalled session closed; new conversation not verified':'recovery observed at the time of the check'):r.status===2?'attempt failed':'deferred')+' ('+new Date(r.t).toLocaleString()+')');
 const pending=ledger.snapshot().filter(r=>r.outcome==='pending').map(r=>r.component);
 const problems=problemRegister(events);
 return ['Repair evidence, not a guarantee of current health.',records.length?records.join('; '):'No recorded repair outcomes in retained evidence.',pending.length?'Pending: '+pending.join(', '):'',!ledgerReady?'Persistent repair storage is unavailable.':'',checkpoint.quarantined.length?'Isolated checks: '+checkpoint.quarantined.join(', '):'',problems.length?'Recorded problem categories (not proof they are still active): '+problems.map(p=>p.code).join(', '):'','Software upgrades are not performed by runtime diagnostics. I cannot confirm everything is fixed.'].filter(Boolean).join(' ');
}
let diagnosticRun:Promise<string>|null=null;
function recover(component:RepairComponent,_what:string,action:()=>boolean|void|Promise<unknown>,verify:()=>boolean){
 if(!ledgerReady||!ledger.begin(component,Date.now()))return;
 const attempt=ledger.snapshot().find(r=>r.component===component)!.attempts;
 let timeout:ReturnType<typeof setTimeout>|undefined;
 const finish=(outcome:'verified'|'failed'|'deferred')=>{
  const result=ledger.finish(component,outcome,Date.now(),attempt);
  if(!result)return;
  if(timeout)clearTimeout(timeout);
  void persistLedger().catch(()=>{});
  if(outcome==='verified')fixes++;
  note('repair-outcome',{code:REPAIR_CODES[component],attempt:result.attempts,count:result.failures,success:outcome==='verified',status:outcome==='verified'?1:outcome==='failed'?2:3});
 };
 persistLedger().then(()=>diagnosticRun||!ledgerReady?false:action()).then(accepted=>{
  if(accepted===false){finish('deferred');return;}
  setTimeout(()=>{try{finish(verify()?'verified':'failed');}catch{finish('failed');}},5000);
 },()=>finish('failed'));
 timeout=setTimeout(()=>finish('failed'),30000);
 note('repair-attempt',{code:REPAIR_CODES[component]});
}
function tick(){
 if(!ledgerReady||diagnosticRun)return; // a diagnostic tool is legitimate work, not a stalled response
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
  await checkpointLoad;
  note('self-check-start');
  const activeVoice=()=>live.state!=='off'&&live.state!=='error';
  const skipped:string[]=[];
  const bounded=async<T>(probe:Probe,fn:()=>Promise<T>,fallback:T):Promise<T>=>{
   if(!checkpointReady){skipped.push(probe+' (checkpoint unavailable)');return fallback;}
   const next=beginProbe(checkpoint,probe);
   if(!next){skipped.push(probe+' (isolated after interruption)');return fallback;}
   try{await writeJson(CHECKPOINT_FILE,next);checkpoint=next;}catch{checkpointReady=false;skipped.push(probe+' (checkpoint write failed)');return fallback;}
   let timer:ReturnType<typeof setTimeout>|undefined;
   let uncertain=false;
   let result=fallback;
   try{result=await Promise.race([Promise.resolve().then(fn),new Promise<T>(resolve=>{timer=setTimeout(()=>{uncertain=true;resolve(fallback);},2000);})]);}
   catch{uncertain=true;}finally{if(timer)clearTimeout(timer);}
   const finished=finishProbe(checkpoint,probe,uncertain);
   try{await writeJson(CHECKPOINT_FILE,finished);checkpoint=finished;}catch{checkpointReady=false;}
   if(uncertain){skipped.push(probe+' (failed or timed out; isolated)');note('diagnostic-probe-failed',{code:PROBES.indexOf(probe)+1});}
   return result;
  };
  const ok: string[] = [], bad: string[] = [], did: string[] = [];
  const online = await bounded('server',checkNet,false);
  (online ? ok : bad).push(online ? 'internet and my server' : "my server (I'll use no-signal mode until it's back)");
  const perm = async (label: Probe, f: () => Promise<any>) => { try { const p = await bounded(label,f,null); (p?.granted || p?.status === 'granted' || p === 'Granted' ? ok : bad).push(label); } catch { bad.push(label); } };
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
  else if (getSettings().heyAlice) { if(await bounded('wake recovery',async()=>restartWakeWord(),false)) did.push('requested Hey Alice recovery'); else if(wakeWordHealth().paused) bad.push('Hey Alice audio access temporarily unavailable'); }
  if (!activeVoice() && glasses.wantsConnection && glasses.state !== 'connected') { await bounded('glasses recovery',async()=>{await glasses.connect();return true;},false); did.push('checked glasses reconnection'); }
  else if (!activeVoice() && glasses.state === 'connected') { ok.push('glasses'); did.push('left connected glasses audio unchanged'); }
  note('self-check', { ok: ok.length, bad, did, fixesSoFar: fixes, offline: offlineNow() });
  flushDiary?.();
  const badText = bad.length ? ` Not working: ${bad.join(', ')}.${bad.some((b) => !b.startsWith('my server')) ? ' Turn those on in the iPhone Settings app, under Alice.' : ''}` : '';
  return `Self-check done. Working: ${ok.join(', ')}.${badText}${did.length ? ` I also ${did.join(', ')}.` : ''} ${skipped.length?' Isolated or skipped checks: '+skipped.join(', ')+'.':''} Recorded problem categories: ${problems.length?problems.map(p=>p.code+' ('+p.count+')').join(', '):'none in the retained diary'}. Unresolved software defects require a tested update.`;
}
