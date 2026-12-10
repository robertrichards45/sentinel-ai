type Phone={number?:string;label?:string};
export type ContactCandidate={fullName?:string;nickname?:string;phones?:Phone[]};
export type PhoneTarget={name:string;number:string};
export type Selection<T>={kind:'found';value:T}|{kind:'missing'}|{kind:'ambiguous'};
const norm=(s:unknown)=>typeof s==='string'?s.trim().toLowerCase().replace(/\s+/g,' '):'';
const relation:Record<string,string[]>={mom:['mom','mother','mama','mommy'],dad:['dad','father','papa','daddy'],wife:['wife','wifey'],husband:['husband','hubby']};
export function safePhone(raw:unknown):string|null{
 if(typeof raw!=='string'||!/^\+?[\d\s().-]+$/.test(raw.trim()))return null;
 const n=raw.trim().replace(/[^\d+]/g,'');return /^\+?\d{7,15}$/.test(n)?n:null;
}
export function resolveContact(who:string,contacts:ContactCandidate[]):Selection<PhoneTarget>{
 const q=norm(who).replace(/^my\s+/,'');if(!q)return {kind:'missing'};
 const aliases=relation[q]??[q];
 const exact=contacts.filter(c=>c&&(norm(c.fullName)===q||norm(c.nickname)===q));
 const matches=exact.length?exact:contacts.filter(c=>c&&aliases.some(a=>norm(c.nickname)===a||norm(c.fullName)===a||(!relation[q]&&norm(c.fullName).split(' ').includes(a))));
 if(matches.length!==1)return {kind:matches.length?'ambiguous':'missing'};
 const c=matches[0],phones=Array.isArray(c.phones)?c.phones.filter(p=>p&&safePhone(p.number)):[],mobile=phones.filter(p=>/mobile|iphone|cell/i.test(p.label??''));
 const unique=[...new Set((mobile.length?mobile:phones).map(p=>safePhone(p.number)!))];
 return unique.length===1?{kind:'found',value:{name:c.fullName||c.nickname||who,number:unique[0]}}:{kind:unique.length?'ambiguous':'missing'};
}
export const timerSeconds=(n:number)=>Number.isSafeInteger(n)&&n>=1&&n<=86400?n:null;
export const futureAlarm=(at:string,now:number)=>{const t=Date.parse(at);return Number.isFinite(now)&&Number.isFinite(t)&&t>now?t:null;};
export type CancelKind='timer'|'alarm'|'all';
export type Scheduled={identifier:string;data?:unknown;title?:string|null};
export function selectCancellation(rows:Scheduled[],kind:CancelKind,all:boolean):Selection<Scheduled[]>{
 const candidates=rows.filter(x=>{const d=x.data as any;return d?.alice===true&&!d.recap&&!d.aliceWatchReview&&(kind==='all'||d.aliceKind===kind);});
 if(!candidates.length)return {kind:'missing'};
 if(!all&&candidates.length!==1)return {kind:'ambiguous'};
 return {kind:'found',value:candidates};
}
export function sameCancellation(a:Scheduled,b:Scheduled){return a.identifier===b.identifier&&a.title===b.title&&JSON.stringify(a.data)===JSON.stringify(b.data);}
