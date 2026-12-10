import {AppState} from 'react-native';
import * as Crypto from 'expo-crypto';
import {readUrl} from './ai';
import {getSettings,onSettings} from './settings';
import {readJsonStrict,writeJson} from './storage';
import {PageWatch,addPageWatch,observePage,readableSnapshot,validatePageWatches,duePageWatches,validInterval,configurePhrase} from './pageWatchCore';
const FILE='public-page-watches-v1.json';
let tail:Promise<unknown>=Promise.resolve(),privacyRevision=0;
onSettings(s=>{if(s.privacyMode)privacyRevision++;});
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;}
const load=async()=>validatePageWatches(await readJsonStrict<unknown>(FILE,[]));
const listeners=new Set<(items:PageWatch[])=>void>();
async function save(items:PageWatch[]){await writeJson(FILE,items);listeners.forEach(fn=>{try{fn(items);}catch{}});return items;}
export const pageWatch={
 list:()=>queue(load),
 on:(fn:(items:PageWatch[])=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
 schedule:(id:string,hours:number)=>queue(async()=>{if(!validInterval(hours))throw Error('Invalid check interval.');const items=await load();if(!items.some(w=>w.id===id))throw Error('Page watch not found.');return save(items.map(w=>w.id===id?{...w,intervalHours:hours}:w));}),
 setPhrase:(id:string,phrase:string)=>queue(async()=>{const items=await load();if(!items.some(w=>w.id===id))throw Error('Page watch not found.');return save(items.map(w=>w.id===id?configurePhrase(w,phrase):w));}),
 add:(title:string,url:string)=>queue(async()=>save(addPageWatch(await load(),{title,url},Crypto.randomUUID(),Date.now()))),
 remove:(id:string)=>queue(async()=>save((await load()).filter(w=>w.id!==id))),
 review:(id:string)=>queue(async()=>save((await load()).map(w=>w.id===id?{...w,unreviewed:0}:w))),
 check:(id:string,automatic=false)=>queue(async()=>{
  const rev=privacyRevision;
  const allowed=()=>!getSettings().privacyMode&&rev===privacyRevision&&AppState.currentState==='active';
  if(!allowed())throw Error('Open Alice with Privacy mode off to check a public page.');
  const items=await load(),w=items.find(x=>x.id===id);
  if(!w)throw Error('Page watch not found.');
  if(automatic&&!duePageWatches([w],Date.now()).length)return {items,status:'Not due.'};
  if(Date.now()-(w.lastAttempt??w.checked??0)<60000)throw Error('This page was checked less than a minute ago.');
  if(!allowed())throw Error('Page check cancelled.');
  const attempt=Date.now();
  const attempted=items.map(x=>x.id===id?{...x,lastAttempt:attempt}:x);await save(attempted);
  try{
  if(!allowed())throw Error('Page check cancelled.');
  const page=await readUrl(w.url);
  if(!allowed())throw Error('Page check cancelled; baseline unchanged.');
  const snapshot=readableSnapshot(w.url,page.sourceUrl,page.text);
  const digest=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,snapshot);
  if(!allowed())throw Error('Page check cancelled; baseline unchanged.');
  const result={...observePage(w,digest,Date.now(),snapshot),lastAttempt:attempt,lastFailure:false};
  return {items:await save(items.map(x=>x.id===id?result:x)),status:w.phrase?(w.phraseCount===undefined?'Phrase baseline saved ('+result.phraseCount+' matches).':result.phraseCount===w.phraseCount?'No change in phrase count. Other text may have changed.':'Phrase count changed from '+w.phraseCount+' to '+result.phraseCount+'. Verify the source.'):!w.digest?'Baseline saved. No change comparison yet.':w.digest===digest?'No readable-text change detected.':'Readable text changed. Open the source to verify what changed.'};
  }catch(e){await save(attempted.map(x=>x.id===id?{...x,lastFailure:true}:x));throw e;}
 }),
};
/** One due public page at a time, at most once per minute, only while foregrounded. */
export function startPageWatchScheduler(){let alive=true,busy=false,lastTick=0;const tick=async()=>{if(!alive||busy||Date.now()-lastTick<60000||getSettings().privacyMode||AppState.currentState!=='active')return;busy=true;lastTick=Date.now();try{const next=duePageWatches(await pageWatch.list(),Date.now())[0];if(next&&alive&&AppState.currentState==='active'&&!getSettings().privacyMode)await pageWatch.check(next.id,true);}catch{}finally{busy=false;}};const timer=setInterval(()=>{void tick();},60000);const sub=AppState.addEventListener('change',s=>{if(s==='active')void tick();});void tick();return()=>{alive=false;clearInterval(timer);sub.remove();};}
