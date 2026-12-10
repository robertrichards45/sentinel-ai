import {parseRepwright,importDecision,importDecisionText,TrainingImport} from './repwrightCore';
export type TrainingPreview={incoming:TrainingImport;decision:ReturnType<typeof importDecision>;previous:string|null;scope:number};
export type TrainingIO={read:()=>Promise<string|null>;write:(value:string)=>Promise<void>;clear:()=>Promise<void>};
/** Serializes preview/save/clear operations. The native filesystem adapter is responsible for persistence. */
export function createTrainingStore(io:TrainingIO,scope:()=>number,clock=Date.now){
 let tail:Promise<unknown>=Promise.resolve();
 const queue=<T>(fn:()=>Promise<T>)=>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;};
 const listeners=new Set<()=>void>();
 const publish=()=>listeners.forEach(fn=>{try{fn();}catch{}});
 const read=async()=>{const text=await io.read();return text===null?null:parseRepwright(text);};
 const encoded=(data:TrainingImport|null)=>data?JSON.stringify(data.training):null;
 return {
  read:()=>queue(read),
  on(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  preview(text:string):Promise<TrainingPreview>{
   const rev=scope();
   return queue(async()=>{
    const incoming=parseRepwright(text),current=await read();
    if(rev!==scope())throw Error('Conversation context changed. Preview the export again.');
    return {incoming,decision:importDecision(incoming,current,clock()),previous:encoded(current),scope:rev};
   });
  },
  save(preview:TrainingPreview){
   return queue(async()=>{
    if(preview.scope!==scope())throw Error('Conversation context changed. Preview the export again.');
    const incoming=parseRepwright(JSON.stringify(preview.incoming.training)),current=await read();
    const d=importDecision(incoming,current,clock());
    if(preview.scope!==scope())throw Error('Conversation context changed.');
    if(d==='duplicate')return current;
    if(d!=='new'&&d!=='replace')throw Error(importDecisionText(d));
    if(encoded(current)!==preview.previous)throw Error('The saved summary changed. Preview the export again.');
    await io.write(JSON.stringify(incoming.training));publish();return incoming;
   });
  },
  clear(){return queue(async()=>{await io.clear();publish();});}
 };
}
