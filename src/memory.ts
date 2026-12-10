import { readJson, writeJson, deleteFile } from './storage';
import * as core from './memoryCore';
import { logTurn, wipeLog } from './convoLog';
import { getSettings } from './settings';

let state: core.MemoryState = core.EMPTY;
let revision = 0;
let pending: Promise<unknown> = Promise.resolve();
const listeners = new Set<(m: core.MemoryState) => void>();
const publish = () => listeners.forEach(l => { try { l(state); } catch {} });
const queue = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = pending.then(fn,fn); pending = next.catch(() => undefined); return next;
};
const save = async (next: core.MemoryState) => {
  await writeJson('memory.json',next);
  state=next;publish();
};
const invalidate = () => { revision++; deleteFile('foresight.json'); };
export const memory = {
  load() { return queue(async()=>{state=await readJson('memory.json',core.EMPTY);publish();return state;}); },
  get: () => state,
  revision: () => revision,
  on(fn: (m: core.MemoryState) => void) { listeners.add(fn); return () => listeners.delete(fn); },
  remember(text: string, expectedRevision?: number) { return queue(async()=>{if(!getSettings().memoryEnabled || (expectedRevision!==undefined && (expectedRevision!==revision || getSettings().privacyMode)))return;const next=core.addFact(state,text);if(next!==state)await save(next);}); },
  cacheForesight(value: unknown, expectedRevision: number) { return queue(async()=>{if(expectedRevision!==revision || !getSettings().memoryEnabled || getSettings().privacyMode)return false;await writeJson('foresight.json',value);return true;}); },
  forget(match: string) { return queue(async()=>{const r=core.forget(state,match);if(r.removed){invalidate();await save(r.state);}return r.removed;}); },
  note(text: string, image?: string) { return queue(async()=>{await save(core.addNote(state,text,Date.now(),image));}); },
  deleteNote(id: string) { return queue(async()=>{invalidate();await save({...state,notes:state.notes.filter(n=>n.id!==id)});}); },
  turn(role: core.Turn['role'], text: string) { return queue(async()=>{if(!getSettings().memoryEnabled)return;await save(core.addTurn(state,role,text));await logTurn(role,text);}); },
  clearHistory() { return queue(async()=>{invalidate();await save({...state,history:[]});await wipeLog();}); },
  /** Privacy: wait for previous writes before clearing so deleted records cannot reappear. */
  wipeAll() { return queue(async()=>{invalidate();await wipeLog();deleteFile('memory.json');state=core.EMPTY;publish();}); },
  prompt: () => core.memoryPrompt(state),
};
