/** Only explicitly configured HTTPS origins, never a path, login, token or fragment. */
export const DEFAULT_SERVER='https://alice-server-production-4be3ccd5.up.railway.app';
export function serverOrigin(raw:unknown):string|null{
 if(typeof raw!=='string'||raw.length>500||/[\x00-\x20\x7f\\]/.test(raw.trim()))return null;
 if(!raw.trim())return DEFAULT_SERVER;
 try{const u=new URL(raw.trim());if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return null;return u.origin;}catch{return null;}
}
export function credentialRecord(raw:unknown,origin:string):{origin:string;id:string;token?:string}|null{
 try{
 const r=typeof raw==='string'?JSON.parse(raw):raw;
 if(!r||r.origin!==origin||typeof r.id!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(r.id))return null;
 if(r.token!==undefined&&(typeof r.token!=='string'||r.token.length>256||!r.token.startsWith(r.id+'.')||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(r.token)))return null;
 return r;
 }catch{return null;}
}
/** Only one registration per captured origin/generation at a time. */
export class SingleFlight<T>{
 private pending=new Map<string,Promise<T>>();
 run(key:string,fn:()=>Promise<T>):Promise<T>{
  const old=this.pending.get(key);if(old)return old;
  const task=Promise.resolve().then(fn);this.pending.set(key,task);
  void task.then(()=>{if(this.pending.get(key)===task)this.pending.delete(key);},()=>{if(this.pending.get(key)===task)this.pending.delete(key);});
  return task;
 }
}
export function safeLiveEndpoints(raw:unknown,provider:'gemini'|'openai',token:string,model:string):string[]{
 if(!Array.isArray(raw)||raw.length<1||raw.length>2||!token||token.length>4000||!model||model.length>200)throw Error('Invalid live session response.');
 return raw.map(value=>{
  if(typeof value!=='string'||value.length>6000||/[\x00-\x20\x7f\\]/.test(value))throw Error('Invalid live endpoint.');
  const u=new URL(value);
  if(u.protocol!=='wss:'||u.username||u.password||u.port||u.hash)throw Error('Invalid live endpoint.');
  const params=[...u.searchParams.keys()];
  if(provider==='openai'){
   if(u.hostname!=='api.openai.com'||u.pathname!=='/v1/realtime'||params.length!==1||u.searchParams.get('model')!==model)throw Error('Unapproved live endpoint.');
  }else if(u.hostname!=='generativelanguage.googleapis.com'||!/^\/ws\/google\.ai\.generativelanguage\.v1(?:alpha|beta)\.GenerativeService\.BidiGenerateContentConstrained$/.test(u.pathname)||params.length!==1||u.searchParams.get('access_token')!==token)throw Error('Unapproved live endpoint.');
  return value;
 });
}
