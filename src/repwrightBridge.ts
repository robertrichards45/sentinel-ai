import {readJsonStrict,writeJson,deleteFile} from './storage';
import {parseRepwright,repwrightStatus,importDecision,importDecisionText,TrainingImport} from './repwrightCore';
import {getSettings,contextRevision} from './settings';
const file='repwright-summary.json';
let tail:Promise<unknown>=Promise.resolve();
const queue=<T>(fn:()=>Promise<T>)=>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;};
const listeners=new Set<()=>void>();
function publish(){listeners.forEach(fn=>{try{fn();}catch{}});}
export const onTrainingImport=(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};};
async function read(){
 const data=await readJsonStrict<unknown>(file,null);
 return data===null?null:parseRepwright(JSON.stringify(data));
}
export const readTrainingImport=()=>queue(read);
export const previewTrainingImport=(text:string)=>queue(async()=>{
 const incoming=parseRepwright(text),current=await read();
 return {incoming,decision:importDecision(incoming,current),previous:current?JSON.stringify(current.training):null,scope:contextRevision()};
});
export type TrainingPreview=Awaited<ReturnType<typeof previewTrainingImport>>;
export const saveTrainingImport=(preview:TrainingPreview)=>queue(async()=>{
 if(preview.scope!==contextRevision())throw Error('Conversation context changed. Preview the export again.');
 const current=await read();
 const d=importDecision(preview.incoming,current);
 if(d==='duplicate')return current;
 if(d!=='new'&&d!=='replace')throw Error(importDecisionText(d));
 if((current?JSON.stringify(current.training):null)!==preview.previous)throw Error('The saved summary changed. Preview the export again.');
 // Store only minimized fields. Never overwrite corrupt data implicitly.
 if(preview.scope!==contextRevision())throw Error('Conversation context changed.');
 await writeJson(file,preview.incoming.training);publish();return preview.incoming;
});
export const clearTrainingImport=()=>queue(async()=>{deleteFile(file);publish();});
export async function importedRepwrightStatus(brief=false){
 try{
  const data=await readTrainingImport();
  if(data===null)return brief?'':'No BeyondRep summary imported. Export for Alice in BeyondRep, then import it from Files.';
  return repwrightStatus(data.summary,new Date(),getSettings().trainingBoundaryMinute);
 }catch{return 'The imported BeyondRep summary could not be read. Clear it explicitly or import a fresh file after reviewing the saved data.';}
}
