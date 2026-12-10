/** A connection name identifies a single explicitly configured target, never a fuzzy match. */
export type Hook={name:string;url:string};
export const normalizeHook=(s:string)=>s.trim().replace(/\s+/g,' ').toLowerCase();
export function exactHook(hooks:Hook[],name:string):Hook|null{
  const key=normalizeHook(name);if(!key)return null;
  const matches=hooks.filter(h=>normalizeHook(h.name)===key);
  return matches.length===1?matches[0]:null;
}
export function secureConnectionUrl(raw:string,base=false):URL|null{
  if(typeof raw!=='string'||raw.length>2000||/[\x00-\x20\x7f\\]/.test(raw.trim()))return null;
  try{const u=new URL(raw.trim());if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.hash||(base&&u.search))return null;return u;}catch{return null;}
}
export const validEvent=(event:string)=>/^[A-Za-z0-9_]{1,60}$/.test(event.trim());
export const connectionApprovalCurrent=(approved:boolean,active:boolean,privateMode:boolean,same:boolean,elapsed:number)=>approved&&active&&!privateMode&&same&&elapsed>=0&&elapsed<60000;

/** Compare the revision captured before target resolution with the current state. */
export const connectionContextCurrent=(original:number,current:number,allowed:boolean,requestCurrent:boolean)=>Number.isSafeInteger(original)&&original===current&&allowed&&requestCurrent;
