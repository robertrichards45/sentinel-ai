/** People you've told Alice about ("this is Mike from work"). Pure logic, unit-tested on the PC. */
export type Relationship={targetId:string;label:string};
export type Person = { id: string; name: string; notes: string[]; updated: number; relationships?:Relationship[]; group?:string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 '-]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(my|the)\s+/, '');
const tidyName = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60);

/** Exact name, then first name, then a unique "starts with" match. */
export function findPerson(people: Person[], name: string): Person | null {
  const n = norm(name);
  if (!n) return null;
  const exact = people.filter((p) => norm(p.name) === n);
  if (exact.length) return exact.length===1?exact[0]:null;
  const first = people.filter((p) => norm(p.name).split(' ')[0] === n.split(' ')[0]);
  if (first.length === 1 && (!n.includes(' ') || !norm(first[0].name).includes(' '))) return first[0];
  const starts = people.filter((p) => norm(p.name).startsWith(n));
  return starts.length === 1 ? starts[0] : null;
}

export function addPersonNote(people: Person[], name: string, note: string, now = Date.now()): { people: Person[]; person: Person } {
  const clean = note.trim().replace(/\s+/g, ' ').slice(0, 300);
  const n=norm(tidyName(name));
  if(!n)throw Error('Provide a person name.');
  let hit = findPerson(people, name);
  if(!hit&&!n.includes(' ')&&people.filter(p=>norm(p.name).split(' ')[0]===n).length>1)throw Error('Several people have that name. Please provide the full name.');
  // "Sarah Kim" is not "Sarah Lee": with a full name, only merge into an exact match or a first-name-only entry.
  if (hit && norm(name).includes(' ') && norm(hit.name) !== norm(name) && norm(hit.name).includes(' ')) hit = null;
  if (hit) {
    const fresh=clean&&!hit.notes.some(x=>x.toLowerCase()===clean.toLowerCase());
    if(fresh&&hit.notes.length>=30)throw Error('Person note limit reached. Edit existing notes before adding more.');
    const notes=fresh?[...hit.notes,clean]:hit.notes;
    // A fuller name wins ("Mike" then "Mike Torres").
    const better = norm(name).length > norm(hit.name).length && norm(name).startsWith(norm(hit.name).split(' ')[0]) ? tidyName(name) : hit.name;
    const p = { ...hit, name: better, notes, updated: now };
    return { people: people.map((x) => (x.id === hit.id ? p : x)), person: p };
  }
  if(people.length>=300)throw Error('People limit reached. Review existing records first.');
  const p: Person = { id: now.toString(36) + Math.random().toString(36).slice(2, 5), name: tidyName(name), notes: clean ? [clean] : [], updated: now };
  return { people: [...people, p], person: p };
}

export function describePerson(p: Person | null, asked: string): string {
  if (!p) return `I don't know anyone called ${asked} yet. Tell me, like "${asked} is my neighbor and has two kids".`;
  if (!p.notes.length) return `I know the name ${p.name}, but nothing else yet.`;
  return `${p.name}: ${p.notes.map((n) => n.replace(/\.$/, '')).join('; ')}.`;
}

/** The graph is explicitly maintained by the user; never infer relationships from a name or note. */
export function validatePeople(raw:unknown):Person[]{
 if(!Array.isArray(raw)||raw.length>300)throw Error('Saved people data is invalid. Nothing was overwritten.');
 const ids=new Set<string>();
 for(const p of raw){
  if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||typeof p.name!=='string'||!p.name.trim()||!Array.isArray(p.notes)||p.notes.length>30||p.notes.some((n:unknown)=>typeof n!=='string')||!Number.isFinite(p.updated)||(p.group!==undefined&&(typeof p.group!=='string'||p.group.length>60))||(p.relationships!==undefined&&(!Array.isArray(p.relationships)||p.relationships.length>30)))throw Error('Saved people data is invalid. Nothing was overwritten.');
  ids.add(p.id);
 }
 for(const p of raw){
  const targets=new Set<string>();
  for(const r of p.relationships??[]){
   if(!r||typeof r.targetId!=='string'||!ids.has(r.targetId)||r.targetId===p.id||typeof r.label!=='string'||!r.label.trim()||r.label.length>80||targets.has(r.targetId))throw Error('Invalid saved relationship. Nothing was overwritten.');
   targets.add(r.targetId);
  }
 }
 return raw;
}
export function createPerson(people:Person[],name:string,id:string,now=Date.now()):Person[]{
 name=name.trim().replace(/\s+/g,' ');
 if(!norm(name)||name.length>60||!id||people.some(p=>p.id===id))throw Error('Enter a valid distinguishing name.');
 if(people.some(p=>norm(p.name)===norm(name)))throw Error('That exact name already exists. Select the existing person or use a distinguishing name.');
 if(people.length>=300)throw Error('People limit reached. Review existing records first.');
 return [...people,{id,name,notes:[],updated:now}];
}
export function editPerson(people:Person[],id:string,input:{name:string;group:string;notes:string[];expectedUpdated?:number},now=Date.now()){
 const p=people.find(x=>x.id===id);if(!p)throw Error('Person not found.');
 if(input.expectedUpdated!==undefined&&p.updated!==input.expectedUpdated)throw Error('This person changed since you opened the editor. Reopen the record before saving.');
 const name=input.name.trim().replace(/\s+/g,' '),group=input.group.trim();
 if(!norm(name)||name.length>60||group.length>60||input.notes.length>30||input.notes.some(n=>typeof n!=='string'||n.trim().length>300))throw Error('Use a valid name, group and up to 30 notes of 300 characters each.');
 if(people.some(x=>x.id!==id&&norm(x.name)===norm(name)))throw Error('Another person has that name. Use a distinguishing name.');
 return people.map(x=>x.id===id?{...x,name,group:group||undefined,notes:input.notes.map(n=>n.trim()).filter(Boolean),updated:now}:x);
}
export function setRelationship(people:Person[],from:string,to:string,label:string|null,now=Date.now()){
 const source=people.find(p=>p.id===from),target=people.find(p=>p.id===to);
 if(!source||!target||from===to)throw Error('Choose two different existing people.');
 const text=label?.trim()??'';
 if(label!==null&&(!text||text.length>80))throw Error('Enter a relationship label up to 80 characters.');
 const others=(source.relationships??[]).filter(r=>r.targetId!==to);
 if(label!==null&&others.length>=30)throw Error('Relationship limit reached.');
 return people.map(p=>p.id===from?{...p,relationships:label===null?others:[...others,{targetId:to,label:text}],updated:now}:p);
}
export function removePerson(people:Person[],id:string){
 return people.filter(p=>p.id!==id).map(p=>p.relationships?.some(r=>r.targetId===id)?{...p,relationships:p.relationships.filter(r=>r.targetId!==id)}:p);
}
export function personConnections(people:Person[],id:string){
 const p=people.find(x=>x.id===id);if(!p)return [];
 return [...(p.relationships??[]).map(r=>({id:r.targetId,name:people.find(x=>x.id===r.targetId)?.name??'Unknown',label:r.label,direction:'outgoing' as const})),...people.flatMap(x=>(x.relationships??[]).filter(r=>r.targetId===id).map(r=>({id:x.id,name:x.name,label:r.label,direction:'incoming' as const})))];
}
