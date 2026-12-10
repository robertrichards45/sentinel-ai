import { readJsonStrict, writeJson } from './storage';
import {randomUUID} from 'expo-crypto';
import {getSettings} from './settings';
import { Person, addPersonNote, findPerson, describePerson,validatePeople,createPerson,editPerson,setRelationship,removePerson,personConnections } from './peopleCore';

let people: Person[] = [];
let loaded = false;
let pending:Promise<unknown>=Promise.resolve();
let loading:Promise<Person[]>|null=null;
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=pending.then(fn,fn);pending=next.catch(()=>undefined);return next;}
const listeners = new Set<() => void>();
export const onPeople = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export async function listPeople():Promise<Person[]> {if(loaded)return people;if(loading)return loading;loading=readJsonStrict<Person[]>('people.json',[]).then(v=>{people=validatePeople(v);loaded=true;return people;}).finally(()=>{loading=null;});return loading;}
export const peopleNames = () => getSettings().memoryEnabled?people.map((p) => p.name):[];
const save = async (next:Person[]) => { await writeJson('people.json', next);people=next;listeners.forEach(l=>{try{l();}catch{}}); };

export async function personNote(name: string, note: string,guard?:()=>boolean): Promise<string> {
  return queue(async()=>{if(!getSettings().memoryEnabled)return 'Personal memory is turned off. Nothing was saved.';await listPeople();if(!getSettings().memoryEnabled)return 'Personal memory is turned off. Nothing was saved.';if(guard&&!guard())return 'Person note approval expired. Nothing was saved.';const r=addPersonNote(people,name,note);await save(r.people);return `Got it, I'll remember that about ${r.person.name}.`;});
}
export async function personInfo(name: string): Promise<string> {
  if(!getSettings().memoryEnabled)return 'Personal memory is turned off.';
  await listPeople();
  if(!getSettings().memoryEnabled)return 'Personal memory is turned off.';
  const person=findPerson(people,name);const summary=describePerson(person,name);if(!person)return summary;
  const edges=personConnections(people,person.id);
  return summary+(person.group?' Group: '+person.group+'.':'')+(edges.length?' Explicitly saved links: '+edges.map(e=>e.direction==='outgoing'?person.name+' — '+e.label+' → '+e.name:e.name+' — '+e.label+' → '+person.name).join('; ')+'.':'');
}
export async function forgetPerson(id: string) { return queue(async()=>{await listPeople();await save(removePerson(people,id));}); }
void listPeople().catch(()=>{});

export function updatePerson(id:string,input:Parameters<typeof editPerson>[2]){return queue(async()=>{if(!getSettings().memoryEnabled)throw Error('Personal memory is turned off.');await listPeople();if(!getSettings().memoryEnabled)throw Error('Personal memory is turned off.');await save(editPerson(people,id,input));});}
export function linkPerson(from:string,to:string,label:string|null){return queue(async()=>{await listPeople();if(label!==null&&!getSettings().memoryEnabled)throw Error('Personal memory is turned off.');await save(setRelationship(people,from,to,label));});}

export function createPersonFromScreen(name:string){return queue(async()=>{await listPeople();if(!getSettings().memoryEnabled)throw Error('Personal memory is turned off.');await save(createPerson(people,name,randomUUID()));});}
