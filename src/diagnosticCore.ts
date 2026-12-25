// Only allow fixed event names and numeric/boolean telemetry. Never forward arbitrary text or nested data.
const EVENTS=new Set(['app-start','app-foreground','app-background','js-error','ai-error','live-error','live-connected','live-resume','tool-loop','translator-blocked','learned','learn-error','foresight','wake-word','offline-heard','offline-button','stream-no-reply','reply-timing','glasses-turn-error','repair-attempt','repair-outcome','live-barge-in','settings-recovered']);
const NUMBERS=new Set(['ms','chars','count','dropped','n','duration','elapsed','bytes','frames','attempt','retries','code','status','run','runtime']);
const BOOLS=new Set(['fatal','ok','success','embedded']);
export function diagnosticSummary(raw:unknown):{t:number;k:string;d?:Record<string,number|boolean>}|null{
 const e=raw as {t?:unknown;k?:unknown;d?:unknown};
 if(!e||typeof e.k!=='string'||!EVENTS.has(e.k)||typeof e.t!=='number'||!Number.isFinite(e.t)||e.t<0||e.t>8640000000000000)return null;
 const d:Record<string,number|boolean>={};
 if(e.d&&typeof e.d==='object'&&!Array.isArray(e.d))for(const [key,value] of Object.entries(e.d)){
  if(e.k==="ai-error" && key==="path" && typeof value==="string") d.code=value==="/v1/respond"?1:2;
  if(NUMBERS.has(key)&&typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e9)d[key]=value;
  else if(BOOLS.has(key)&&typeof value==='boolean')d[key]=value;
 }
 return {t:e.t,k:e.k,...(Object.keys(d).length?{d}:{})};
}
