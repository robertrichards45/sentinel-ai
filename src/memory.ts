import { readJsonStrict, writeJson, deleteFile } from './storage';
import {isolated} from './contextScopeCore';
import * as core from './memoryCore';
import { logTurn, wipeLog } from './convoLog';
import { getSettings,contextRevision,onSettings } from './settings';
import type { ConversationSource } from './recallCore';

let state: core.MemoryState = core.EMPTY;
let revision = 0;
let lastScope=contextRevision();onSettings(()=>{if(lastScope!==contextRevision()){lastScope=contextRevision();revision++;}});
let loadError:string|null=null;
let loaded=false;
let pending: Promise<unknown> = Promise.resolve();
const listeners = new Set<(m: core.MemoryState) => void>();
const publish = () => listeners.forEach(l => { try { l(state); } catch {} });
const queue = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = pending.then(fn,fn); pending = next.catch(() => undefined); return next;
};
const save = async (next: core.MemoryState) => {
  if(loadError)throw Error(loadError);
  if(!loaded)throw Error('Memory has not loaded. Try again after startup.');
  await writeJson('memory.json',next);
  state=next;publish();
};
const invalidate = () => { revision++; deleteFile('foresight.json'); };
export const memory = {
  load() { return queue(async()=>{try{state=core.validateMemory(await readJsonStrict('memory.json',core.EMPTY));loadError=null;loaded=true;}catch{loadError='Saved memory could not be read safely. Existing data was not overwritten.';loaded=false;}publish();return state;}); },
  problem:()=>loadError,
  get: () => state,
  revision: () => revision,
  on(fn: (m: core.MemoryState) => void) { listeners.add(fn); return () => listeners.delete(fn); },
  remember(text: string, expectedRevision?: number, guard?:()=>boolean) { return queue(async()=>{if(guard&&!guard())throw Error('Memory approval expired. Nothing was saved.');if(!getSettings().memoryEnabled || (expectedRevision!==undefined && (expectedRevision!==revision || getSettings().privacyMode || isolated(getSettings()) || !getSettings().autoLearn)))return false;const next=core.addFact(state,text,Date.now(),expectedRevision===undefined?'user':'learned');if(next!==state)await save(next);return next!==state;}); },
  editFact(id:string,text:string){return queue(async()=>{invalidate();await save(core.editFact(state,id,text));});},
  deleteFact(id:string){return queue(async()=>{invalidate();await save(core.removeFact(state,id));});},
  upsertSyncedFact(id:string,text:string,updatedAt:number,source:core.FactSource='user'){return queue(async()=>{if(!getSettings().memoryEnabled)return false;const next=core.upsertSyncedFact(state,id,text,updatedAt,source);if(next!==state)await save(next);return next!==state;});},
  applyRemoteDeletion(id:string,deletedAt:number){return queue(async()=>{const next=core.applyRemoteFactTombstone(state,id,deletedAt);if(next!==state)await save(next);return next!==state;});},
  upsertSyncedNote(id:string,text:string,created:number){return queue(async()=>{if(!getSettings().memoryEnabled||!text.trim())return false;if(state.notes.some(n=>n.id===id||n.text.trim()===text.trim()))return false;await save({...state,notes:[...state.notes,{id,text,created}].slice(-core.MAX_NOTES)});return true;});},
  cacheForesight(value: unknown, expectedRevision: number) { return queue(async()=>{if(expectedRevision!==revision || !getSettings().memoryEnabled || getSettings().privacyMode || !getSettings().proactiveMemory||isolated(getSettings()))return false;await writeJson('foresight.json',value);return true;}); },
  forget(match: string,guard?:()=>boolean) { return queue(async()=>{if(guard&&!guard())throw Error('Memory approval expired. Nothing was removed.');const r=core.forget(state,match);if(r.removed){invalidate();await save(r.state);}return r.removed;}); },
  note(text: string, image?: string,guard?:()=>boolean) { return queue(async()=>{if(guard&&!guard())throw Error('Note approval expired. Nothing was saved.');await save(core.addNote(state,text,Date.now(),image));}); },
  deleteNote(id: string) { return queue(async()=>{invalidate();await save({...state,learnAfter:Date.now(),notes:state.notes.filter(n=>n.id!==id)});}); },
  turn(role: core.Turn['role'], text: string, source?: ConversationSource) { const scope=contextRevision();return queue(async()=>{if(scope!==contextRevision()||isolated(getSettings())||!getSettings().memoryEnabled||getSettings().privacyMode)return;await save(core.addTurn(state,role,text));if(scope===contextRevision()&&!isolated(getSettings()))await logTurn(role,text,source);}); },
  clearHistory() { return queue(async()=>{invalidate();await save({...state,history:[],summaries:[],learnAfter:Date.now()});await wipeLog();}); },
  /** Privacy: wait for previous writes before clearing so deleted records cannot reappear. */
  wipeAll() { return queue(async()=>{invalidate();await wipeLog();deleteFile('memory.json');state=core.EMPTY;loadError=null;loaded=true;publish();}); },
  prompt: (query='') => core.memoryPrompt(state,new Date(),query),
  history:()=>core.boundedHistory(state),
  search:(query:string)=>getSettings().memoryEnabled&&!loadError?core.searchSavedMemory(state,query):'',
};
