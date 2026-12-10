import {AppState} from 'react-native';
import * as Crypto from 'expo-crypto';
import {readUrl} from './ai';
import {getSettings,onSettings} from './settings';
import {readJsonStrict,writeJson} from './storage';
import {PageWatch,addPageWatch,observePage,readableSnapshot,validatePageWatches} from './pageWatchCore';
const FILE='public-page-watches-v1.json';
let tail:Promise<unknown>=Promise.resolve(),privacyRevision=0;
onSettings(s=>{if(s.privacyMode)privacyRevision++;});
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;}
const load=async()=>validatePageWatches(await readJsonStrict<unknown>(FILE,[]));
async function save(items:PageWatch[]){await writeJson(FILE,items);return items;}
export const pageWatch={
 list:()=>queue(load),
 add:(title:string,url:string)=>queue(async()=>save(addPageWatch(await load(),{title,url},Crypto.randomUUID(),Date.now()))),
 remove:(id:string)=>queue(async()=>save((await load()).filter(w=>w.id!==id))),
 review:(id:string)=>queue(async()=>save((await load()).map(w=>w.id===id?{...w,unreviewed:0}:w))),
 check:(id:string)=>queue(async()=>{
  const rev=privacyRevision;
  const allowed=()=>!getSettings().privacyMode&&rev===privacyRevision&&AppState.currentState==='active';
  if(!allowed())throw Error('Open Alice with Privacy mode off to check a public page.');
  const items=await load(),w=items.find(x=>x.id===id);
  if(!w)throw Error('Page watch not found.');
  if(w.checked&&Date.now()-w.checked<60000)throw Error('This page was checked less than a minute ago.');
  if(!allowed())throw Error('Page check cancelled.');
  const page=await readUrl(w.url);
  if(!allowed())throw Error('Page check cancelled; baseline unchanged.');
  const digest=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,readableSnapshot(w.url,page.sourceUrl,page.text));
  if(!allowed())throw Error('Page check cancelled; baseline unchanged.');
  const result=observePage(w,digest,Date.now());
  return {items:await save(items.map(x=>x.id===id?result:x)),status:!w.digest?'Baseline saved. No change comparison yet.':w.digest===digest?'No readable-text change detected.':'Readable text changed. Open the source to verify what changed.'};
 }),
};
