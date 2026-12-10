/** Public readable-text change monitoring, not semantic or full-page verification. */
export type PageWatch={id:string;title:string;url:string;created:number;checked?:number;digest?:string;changed?:number;unreviewed:number;intervalHours?:number;lastAttempt?:number;lastFailure?:boolean;phrase?:string;phraseCount?:number;phraseChange?:{before:number;after:number;at:number;excerpt:string}};
export const MAX_PAGE_WATCHES=20;
export const PAGE_INTERVALS=[0,6,12,24] as const;
export const validInterval=(v:unknown):v is number=>typeof v==='number'&&(PAGE_INTERVALS as readonly number[]).includes(v);
export function duePageWatches(items:PageWatch[],now:number){return items.filter(w=>!!w.intervalHours&&validInterval(w.intervalHours)&&now-(w.lastAttempt??w.checked??0)>=w.intervalHours*3600000).sort((a,b)=>(a.lastAttempt??a.checked??0)-(b.lastAttempt??b.checked??0)||a.id.localeCompare(b.id));}
export function watchUrl(raw:unknown):string|null{
 if(typeof raw!=='string'||raw.length>1000||/[\x00-\x20\x7f\\]/.test(raw.trim()))return null;
 try{const u=new URL(raw.trim());if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!u.hostname.includes('.')||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal'))return null;return u.href;}catch{return null;}
}
export function addPageWatch(items:PageWatch[],input:{title:string;url:string},id:string,now:number){
 const title=input.title.trim().slice(0,100),url=watchUrl(input.url);
 if(!title||!url||!id||!Number.isFinite(now))throw Error('Enter a name and a public HTTPS page address without query parameters.');
 if(items.some(x=>x.url===url))throw Error('That page is already being watched.');
 if(items.length>=MAX_PAGE_WATCHES||items.some(x=>x.id===id))throw Error('Page watch limit reached.');
 return [...items,{id,title,url,created:now,unreviewed:0}];
}
export function readableSnapshot(original:string,source:unknown,text:unknown){
 const target=watchUrl(original),actual=watchUrl(source);
 if(!target||!actual||new URL(target).origin!==new URL(actual).origin)throw Error('The page redirected to a different site or an unsupported address. Review and add its final public URL instead.');
 if(typeof text!=='string')throw Error('No readable page content was returned.');
 const normalized=text.replace(/\s+/g,' ').trim();
 if(normalized.length<20)throw Error('Not enough readable content to compare safely.');
 return normalized.slice(0,60000);
}
export function normalizePhrase(raw:string){return raw.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();}
export function configurePhrase(w:PageWatch,raw:string):PageWatch{
 const phrase=normalizePhrase(raw);if(phrase.length>120||(phrase&&phrase.length<3))throw Error('Enter a phrase of 3–120 characters, or clear it for all changes.');
 if((w.phrase??'')===phrase)return w;
 return {...w,phrase:phrase||undefined,phraseCount:undefined,phraseChange:undefined};
}
export function phraseMatches(text:string,phrase:string){
 const hay=normalizePhrase(text),needle=normalizePhrase(phrase);if(!needle||needle.length>120)throw Error('Invalid watch phrase.');
 let count=0,at=0,first=-1;while((at=hay.indexOf(needle,at))!==-1){if(first<0)first=at;count++;at+=needle.length;}
 return {count,excerpt:first<0?'':hay.slice(Math.max(0,first-80),Math.min(hay.length,first+needle.length+80))};
}
export function observePage(w:PageWatch,digest:string,now:number,text?:string){
 if(!/^[a-f0-9]{64}$/i.test(digest)||!Number.isFinite(now)||now<w.created||(w.checked!==undefined&&now<w.checked))throw Error('Invalid page observation.');
 if(w.phrase){
  if(typeof text!=='string')throw Error('Readable content required for phrase watch.');
  const match=phraseMatches(text,w.phrase),before=w.phraseCount;
  const updated={...w,digest,checked:now,phraseCount:match.count};
  if(before===undefined||before===match.count)return updated;
  return {...updated,changed:now,unreviewed:Math.min(9999,w.unreviewed+1),phraseChange:{before,after:match.count,at:now,excerpt:match.excerpt}};
 }
 if(w.digest===digest)return {...w,checked:now};
 if(!w.digest)return {...w,digest,checked:now};
 return {...w,digest,checked:now,changed:now,unreviewed:Math.min(9999,w.unreviewed+1)};
}
export function validatePageWatches(v:unknown):PageWatch[]{
 if(!Array.isArray(v)||v.length>MAX_PAGE_WATCHES)throw Error('Saved page watches could not be read. Nothing was overwritten.');
 const ids=new Set<string>();
 for(const w of v){
  if(!w||(w.phrase!==undefined&&(typeof w.phrase!=='string'||w.phrase.length<3||w.phrase.length>120||normalizePhrase(w.phrase)!==w.phrase))||(w.phraseCount!==undefined&&(!w.phrase||!Number.isSafeInteger(w.phraseCount)||w.phraseCount<0||w.phraseCount>60000))||(w.phraseChange!==undefined&&(!w.phrase||!w.phraseChange||!Number.isSafeInteger(w.phraseChange.before)||w.phraseChange.before<0||!Number.isSafeInteger(w.phraseChange.after)||w.phraseChange.after<0||!Number.isFinite(w.phraseChange.at)||typeof w.phraseChange.excerpt!=='string'||w.phraseChange.excerpt.length>280))||(w.intervalHours!==undefined&&!validInterval(w.intervalHours))||(w.lastAttempt!==undefined&&!Number.isFinite(w.lastAttempt))||(w.lastFailure!==undefined&&typeof w.lastFailure!=='boolean')||typeof w.id!=='string'||!w.id||ids.has(w.id)||typeof w.title!=='string'||!w.title.trim()||!watchUrl(w.url)||!Number.isFinite(w.created)||!Number.isSafeInteger(w.unreviewed)||w.unreviewed<0||w.unreviewed>9999||(w.digest!==undefined&&!/^[a-f0-9]{64}$/i.test(w.digest))||(w.checked!==undefined&&!Number.isFinite(w.checked))||(w.changed!==undefined&&!Number.isFinite(w.changed)))throw Error('Invalid saved page watch.');
  ids.add(w.id);
 }
 return v;
}
