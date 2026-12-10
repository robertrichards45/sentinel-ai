/** Local recap facts have explicit source coverage; no inference that a calendar event actually happened. */
export type RecapData={lines:string[];unavailable:string[];omitted:number};
export function localRecap(data:RecapData){
 const facts=data.lines.filter(s=>typeof s==='string'&&s.trim()).slice(0,12).map(s=>s.replace(/\s+/g,' ').slice(0,180));
 const more=Math.max(0,data.lines.length-facts.length)+data.omitted;
 const out=[facts.length?'Here is your saved daily review: '+facts.join('; ')+'.':'No daily items found in the available sources.'];
 if(more)out.push(more+' additional items omitted from this brief review.');
 if(data.unavailable.length)out.push('Unavailable or disabled sources: '+data.unavailable.join(', ')+'.');
 return out.join(' ');
}
export function recapPlan(hour:number,enabled:boolean,allowed:boolean,requests:{identifier:string;data?:Record<string,unknown>|null}[]){
 const own=requests.filter(r=>r.data?.recap===true);
 const desired=enabled&&allowed&&Number.isInteger(hour)&&hour>=0&&hour<24;
 const keep=desired?own.find(r=>r.data?.recapHour===hour):undefined;
 return {cancel:own.filter(r=>r.identifier!==keep?.identifier).map(r=>r.identifier),create:desired&&!keep,scheduled:!!keep};
}
