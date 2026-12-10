import { readJsonStrict, writeJson } from './storage';
import {getSettings} from './settings';
import { Person, addPersonNote, findPerson, describePerson } from './peopleCore';

let people: Person[] = [];
let loaded = false;
let pending:Promise<unknown>=Promise.resolve();
let loading:Promise<Person[]>|null=null;
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=pending.then(fn,fn);pending=next.catch(()=>undefined);return next;}
const listeners = new Set<() => void>();
export const onPeople = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export async function listPeople():Promise<Person[]> {if(loaded)return people;if(loading)return loading;loading=readJsonStrict<Person[]>('people.json',[]).then(v=>{if(!Array.isArray(v)||v.some(p=>!p||typeof p.id!=='string'||typeof p.name!=='string'||!Array.isArray(p.notes)||p.notes.some(n=>typeof n!=='string')))throw Error('Saved people data is invalid. Nothing was overwritten.');people=v;loaded=true;return people;}).finally(()=>{loading=null;});return loading;}
export const peopleNames = () => getSettings().memoryEnabled?people.map((p) => p.name):[];
const save = async (next:Person[]) => { await writeJson('people.json', next);people=next;listeners.forEach(l=>{try{l();}catch{}}); };

export async function personNote(name: string, note: string): Promise<string> {
  return queue(async()=>{if(!getSettings().memoryEnabled)return 'Personal memory is turned off. Nothing was saved.';await listPeople();if(!getSettings().memoryEnabled)return 'Personal memory is turned off. Nothing was saved.';const r=addPersonNote(people,name,note);await save(r.people);return `Got it, I'll remember that about ${r.person.name}.`;});
}
export async function personInfo(name: string): Promise<string> {
  if(!getSettings().memoryEnabled)return 'Personal memory is turned off.';
  await listPeople();
  return describePerson(findPerson(people, name), name);
}
export async function forgetPerson(id: string) { return queue(async()=>{await listPeople();await save(people.filter(p=>p.id!==id));}); }
void listPeople().catch(()=>{});
