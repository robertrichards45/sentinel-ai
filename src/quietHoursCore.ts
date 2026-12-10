/** Local civil-time quiet hours for optional assistant announcements, not alarms. */
export type QuietHours={enabled:boolean;startMinute:number;endMinute:number};
export const defaultQuietHours:QuietHours={enabled:false,startMinute:22*60,endMinute:7*60};
const minute=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<1440;
export function validQuietHours(v:unknown):v is QuietHours{
 const x=v as QuietHours;return !!x&&typeof x.enabled==='boolean'&&minute(x.startMinute)&&minute(x.endMinute)&&x.startMinute!==x.endMinute;
}
export function quietAtMinute(q:unknown,m:number){
 if(!validQuietHours(q)||!q.enabled||!minute(m))return false;
 return q.startMinute<q.endMinute?m>=q.startMinute&&m<q.endMinute:m>=q.startMinute||m<q.endMinute;
}
export function quietNow(q:unknown,now=new Date()){return quietAtMinute(q,now.getHours()*60+now.getMinutes());}
export function parseQuietClock(raw:string):number|null{
 const m=raw.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);return m?Number(m[1])*60+Number(m[2]):null;
}
export const clockText=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export function snoozed(until:unknown,now:number){return typeof until==='number'&&Number.isFinite(until)&&until>now&&until<=now+8*3600000;}
export function automaticAllowed(s:{privacyMode:boolean;quietHours?:QuietHours;announcementSnoozeUntil?:number},asleep:boolean,now=new Date()){
 return !s.privacyMode&&!asleep&&!quietNow(s.quietHours,now)&&!snoozed(s.announcementSnoozeUntil,now.getTime());
}
export const optionalReviewNotice=(data:unknown)=>{const d=data as Record<string,unknown>|null;return !!d&&(d.recap===true||d.aliceWatchReview===true);};
