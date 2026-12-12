/** Local one-turn recognition. No model or network TTS is needed for supported commands. */
import {ExpoSpeechRecognitionModule} from 'expo-speech-recognition';
import {parseOffline,OFFLINE_HELP} from './offlineCore';
import {runAction,byVoice} from './actions';
import {validateAction,Action} from './intents';
import {speak,stopSpeaking} from './voice';
import {isolated} from './contextScopeCore';
import {getSettings,contextRevision,onSettings} from './settings';
import {setPhoneMic} from './micState';
import {note} from './diary';
import {vocabList} from './vocab';
import {goToSleep,isAsleep,whenSleeping,wakeUp} from './quiet';
import {VoiceGeneration,voiceStopMode} from './voiceLifecycleCore';

let active=false;
let finishHeard:((text:string)=>void)|null=null;
let lastText='';
let recognizing=false;
const generation=new VoiceGeneration();
const listeners=new Set<(on:boolean)=>void>();
export const offlineListening=()=>active;
export const onOfflineListening=(fn:(on:boolean)=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};};
const setActive=(on:boolean)=>{active=on;listeners.forEach(fn=>{try{fn(on);}catch{}});};
const say=(text:string)=>speak(text,undefined,undefined,true);
export function cancelOffline(){
  if(!active)return;
  generation.invalidate();
  if(recognizing){try{ExpoSpeechRecognitionModule.abort();}catch{}}
  finishHeard?.('');
  stopSpeaking();
  // The owning turn releases the mic and busy flag in finally.
}
whenSleeping(cancelOffline);
let offlineScope=contextRevision();onSettings(()=>{if(offlineScope!==contextRevision()){offlineScope=contextRevision();cancelOffline();}});
ExpoSpeechRecognitionModule.addListener('result',(ev:any)=>{
  if(!active||!recognizing||!finishHeard)return;
  // Speech-recognition results are alternatives, not pieces to concatenate.
  lastText=String(ev?.results?.[0]?.transcript??'').trim()||lastText;
  if(ev?.isFinal)finishHeard(lastText);
});
ExpoSpeechRecognitionModule.addListener('end',()=>{if(active&&recognizing)finishHeard?.(lastText);});
ExpoSpeechRecognitionModule.addListener('error',()=>{if(active&&recognizing)finishHeard?.('');});
function hear():Promise<string>{
  lastText='';
  return new Promise(resolve=>{
    let done=false;
    const finish=(text:string)=>{
      if(done)return;done=true;clearTimeout(soft);clearTimeout(hard);finishHeard=null;
      if(recognizing){recognizing=false;try{ExpoSpeechRecognitionModule.abort();}catch{}}
      resolve(text);
    };
    const soft=setTimeout(()=>{if(!done){try{ExpoSpeechRecognitionModule.stop();}catch{finish(lastText);}}},9000);
    const hard=setTimeout(()=>finish(lastText),11000);
    finishHeard=finish;recognizing=true;
    try{ExpoSpeechRecognitionModule.start({lang:'en-US',interimResults:true,continuous:false,requiresOnDeviceRecognition:true,addsPunctuation:false,contextualStrings:vocabList(100),iosCategory:{category:'playAndRecord',categoryOptions:['defaultToSpeaker','allowBluetoothA2DP'],mode:'default'}});}
    catch{finish('');}
  });
}
export async function offlineTurn(announceReady = false):Promise<void>{
  if(active)return;
  if(isolated(getSettings())){await say('Isolated conversation is unavailable offline. Switch to personal conversation for local commands.');return;}
  wakeUp();setActive(true);setPhoneMic(true);
  const token=generation.begin(),current=()=>generation.current(token)&&!isAsleep();
  try{
    const p=await ExpoSpeechRecognitionModule.requestPermissionsAsync().catch(()=>null);
    if(!current())return;
    if(!p?.granted){await say('I need speech recognition permission to work offline.');return;}
    await say(announceReady ? "I'm listening." : getSettings().privacyMode?'Privacy mode is on. What local command do you need?':"I'm offline. What do you need?");
    if(!current())return;
    const text=await hear();
    if(!current())return;
    note('offline-heard',{chars:text.length});
    if(!text){await say("I didn't catch that.");return;}
    const stopMode = voiceStopMode(text);
    if (stopMode) { goToSleep(stopMode === 'microphone'); return; }
    const r=parseOffline(text,getSettings().shortcuts??[]);
    if(!r){await say(OFFLINE_HELP);return;}
    if('say'in r){await say(r.say);return;}
    const a=validateAction(r.action,[]) as Action|null;
    if(!a){await say(OFFLINE_HELP);return;}
    const out=await byVoice(()=>runAction(a)).catch(e=>String(e?.message??e));
    if(current())await say(out);
  }finally{finishHeard?.('');recognizing=false;setPhoneMic(false);setActive(false);}
}
