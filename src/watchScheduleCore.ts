/** OS notification reconciliation. Only requests with Alice's dedicated marker are managed. */
export type ReviewSchedule={enabled:boolean;hour:number;minute:number};
export const defaultReview:ReviewSchedule={enabled:false,hour:8,minute:0};
export function validReview(v:unknown):v is ReviewSchedule{
  const x=v as ReviewSchedule;
  return !!x&&typeof x.enabled==='boolean'&&Number.isInteger(x.hour)&&x.hour>=0&&x.hour<24&&Number.isInteger(x.minute)&&x.minute>=0&&x.minute<60;
}
export type ScheduledReview={identifier:string;data?:Record<string,unknown>|null};
export const reviewKey=(s:ReviewSchedule)=>s.hour+':'+s.minute;
export function reconcileReview(s:ReviewSchedule,requests:ScheduledReview[],allowed:boolean){
  if(!validReview(s))throw Error('Invalid review schedule.');
  const own=requests.filter(r=>r.data?.aliceWatchReview===true),desired=s.enabled&&allowed;
  const keep=desired?own.find(r=>r.data?.reviewKey===reviewKey(s)):undefined;
  return {cancel:own.filter(r=>r.identifier!==keep?.identifier).map(r=>r.identifier),create:desired&&!keep,scheduled:!!keep};
}
