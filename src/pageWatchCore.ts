/** Public readable-text change monitoring, not semantic or full-page verification. */
export type PageWatch={id:string;title:string;url:string;created:number;checked?:number;digest?:string;changed?:number;unreviewed:number;intervalHours?:number;lastAttempt?:number;lastFailure?:boolean};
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
export function observePage(w:PageWatch,digest:string,now:number){
 if(!/^[a-f0-9]{64}$/i.test(digest)||!Number.isFinite(now)||now<w.created||(w.checked!==undefined&&now<w.checked))throw Error('Invalid page observation.');
 if(w.digest===digest)return {...w,checked:now};
 if(!w.digest)return {...w,digest,checked:now};
 return {...w,digest,checked:now,changed:now,unreviewed:Math.min(9999,w.unreviewed+1)};
}
export function validatePageWatches(v:unknown):PageWatch[]{
 if(!Array.isArray(v)||v.length>MAX_PAGE_WATCHES)throw Error('Saved page watches could not be read. Nothing was overwritten.');
 const ids=new Set<string>();
 for(const w of v){
  if(!w||(w.intervalHours!==undefined&&!validInterval(w.intervalHours))||(w.lastAttempt!==undefined&&!Number.isFinite(w.lastAttempt))||(w.lastFailure!==undefined&&typeof w.lastFailure!=='boolean')||typeof w.id!=='string'||!w.id||ids.has(w.id)||typeof w.title!=='string'||!w.title.trim()||!watchUrl(w.url)||!Number.isFinite(w.created)||!Number.isSafeInteger(w.unreviewed)||w.unreviewed<0||w.unreviewed>9999||(w.digest!==undefined&&!/^[a-f0-9]{64}$/i.test(w.digest))||(w.checked!==undefined&&!Number.isFinite(w.checked))||(w.changed!==undefined&&!Number.isFinite(w.changed)))throw Error('Invalid saved page watch.');
  ids.add(w.id);
 }
 return v;
}
