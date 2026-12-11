/** Stream a bounded turn, discarding stale native decode completions after cancellation. */
import {decodeAudioData} from 'react-native-audio-api';
import {opusToOgg} from './oggOpus';
import {live} from './live';
import {getSettings} from './settings';
import {VoiceGeneration} from './voiceLifecycleCore';
const generation=new VoiceGeneration();
let frames:Uint8Array[]=[];
let sent=0;
let timer:ReturnType<typeof setInterval>|null=null;
let decoding:Promise<void>|null=null;
let active=false;
let token=0;
const current=(t:number)=>generation.current(t)&&!getSettings().privacyMode;
function pump(t:number,final=false):Promise<void>{
  if(decoding)return decoding;
  if(!current(t)||!frames.length)return Promise.resolve();
  const snapshot=frames.slice();
  const task=(async()=>{
    try{
      const ogg=opusToOgg(snapshot);
      const buf=await decodeAudioData(ogg.buffer.slice(ogg.byteOffset,ogg.byteOffset+ogg.byteLength) as ArrayBuffer,16000);
      if(!current(t))return;
      const pcm=buf.getChannelData(0);
      const upto=final?pcm.length:Math.max(sent,pcm.length-1280);
      if(upto>sent&&live.sendAudio16k(pcm.subarray(sent,upto)))sent=upto;
    }catch{}
  })();
  decoding=task;
  void task.finally(()=>{if(decoding===task)decoding=null;});
  return task;
}
export function streamAbort(){if(sent>0)live.clearExternalAudio();generation.invalidate();active=false;frames=[];sent=0;if(timer){clearInterval(timer);timer=null;}}
export function streamStart(){streamAbort();token=generation.begin();active=true;const t=token;timer=setInterval(()=>{if(active&&current(t))void pump(t);},250);}
export function streamFrames(f:Uint8Array[]){if(active&&current(token))frames.push(...f.slice(0,Math.max(0,750-frames.length)));}
export async function streamEnd(){
  if(!active)return;
  const t=token;active=false;if(timer){clearInterval(timer);timer=null;}
  if(decoding)await decoding;
  if(!current(t))return;
  await pump(t,true);
  if(current(t)&&sent>0)live.endAudio();
  if(current(t)){frames=[];sent=0;}
}
export const streaming=()=>active;
