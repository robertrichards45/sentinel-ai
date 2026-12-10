/** Pure name matching for lists and shortcuts (unit-tested on the PC). */
const ALIAS: Record<string, string[]> = { shopping: ['shopping', 'grocery', 'groceries'], 'to-do': ['to do', 'to-do', 'todo', 'tasks', 'reminders'] };
export const clean = (s: string) => s.toLowerCase().replace(/\blist\b/g, '').replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim();
export function listMatches(title: string, want: string): boolean {
  const t = clean(title), w = clean(want).replace(/^(my|the)\s+/, '');
  if (!w) return false;
  if (t === w || t.includes(w) || w.includes(t)) return true;
  const group = Object.values(ALIAS).find((g) => g.includes(w));
  return !!group && group.some((g) => t.includes(g));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
/** Best saved shortcut name for what was asked, or the asked name itself. */
export function pickShortcut(asked: string, saved: string[]): string {
  const a = norm(asked);
  const exact = saved.find((s) => norm(s) === a);
  if (exact) return exact;
  const words = a.split(' ').filter((w) => w.length > 2);
  let best = '', score = 0;
  for (const s of saved) {
    const sw = norm(s).split(' ');
    const n = words.filter((w) => sw.includes(w)).length / Math.max(1, Math.max(words.length, sw.length));
    if (n > score) { score = n; best = s; }
  }
  return score >= 0.5 ? best : asked.trim();
}

/** Keep legacy fuzzy suggestions separate from execution. Exact configured names only for shortcuts. */
export function exactShortcut(asked:string,saved:string[]):string|null{
 const key=asked.trim().toLowerCase().replace(/\s+/g,' ');
 if(!key)return null;
 const hits=saved.filter(s=>s.trim().toLowerCase().replace(/\s+/g,' ')===key);
 return hits.length===1?hits[0]:null;
}
export type Selection<T>={kind:'found';value:T}|{kind:'missing'}|{kind:'ambiguous'};
function select<T>(hits:T[]):Selection<T>{return hits.length===1?{kind:'found',value:hits[0]}:hits.length?{kind:'ambiguous'}:{kind:'missing'};}
const listKey=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ').replace(/^(my|the)\s+/,'').replace(/\s+list$/,'').trim();
export function selectList<T extends {title?:string}>(lists:T[],want:string):Selection<T>{
 const key=listKey(want);if(!key)return {kind:'missing'};
 const exact=lists.filter(l=>listKey(l.title??'')===key);
 if(exact.length)return select(exact);
 const group=Object.values(ALIAS).find(g=>g.includes(key));
 return select(group?lists.filter(l=>group.includes(listKey(l.title??''))):[]);
}
export function selectOpenItem<T extends {title?:string;completed?:boolean}>(items:T[],wanted:string):Selection<T>{
 const key=wanted.trim().toLowerCase().replace(/\s+/g,' ');
 if(!key)return {kind:'missing'};
 return select(items.filter(x=>x.completed===false&&typeof x.title==='string'&&x.title.trim().toLowerCase().replace(/\s+/g,' ')===key));
}
