import { playAppleMusic } from './music';
/** Calls, texts, timers, alarms and music: the everyday things you ask a phone assistant for. */
import { Linking, Platform } from 'react-native';
import * as SMS from 'expo-sms';
import * as Notifications from 'expo-notifications';
import { Contact, ContactField, requestPermissionsAsync as contactsPermission } from 'expo-contacts';
import { speak } from './voice';
import { note } from './diary';
import {getSettings,contextRevision} from './settings';
import {quietNow,optionalReviewNotice} from './quietHoursCore';
import {isolated} from './contextScopeCore';
import {resolveContact,PhoneTarget,Selection,timerSeconds,futureAlarm,selectCancellation,sameCancellation,CancelKind} from './commsCore';
import { recallRoster } from './recallRoster';
import { clockTime, clockDateTime, clockParts } from './timeFormat';

// ---------- Contacts ----------
type Review=(title:string,body:string)=>Promise<(()=>boolean)|null>;
const direct:Review=async()=>()=>true;
function scoped(){const revision=contextRevision();return ()=>revision===contextRevision()&&!isolated(getSettings());}
async function contactSelection(who:string):Promise<Selection<PhoneTarget>&{prompt?:string}>{
 const rec=await recallRoster.resolve(who).catch(()=>null);
 if(rec?.status==='resolved')return {kind:'found',value:{name:rec.contact.name,number:rec.phone}};
 if(rec?.status==='ambiguous_person'||rec?.status==='ambiguous_number')return {kind:'ambiguous',prompt:rec.prompt};
 const p=await contactsPermission();if(!p.granted)throw Error('I need Contacts permission for that.');
 const fields=[ContactField.FULL_NAME,ContactField.NICKNAME,ContactField.PHONES] as const;
 return resolveContact(who,await Contact.getAllDetails(fields) as any[]);
}
export async function findContact(who:string):Promise<PhoneTarget|null>{
 const r=await contactSelection(who);return r.kind==='found'?r.value:null;
}
const missing=(who:string,kind:string)=>kind==='ambiguous'?'More than one contact or number matches. Specify an exact contact with one usable number.':"I couldn't find a usable phone number for "+who+".";
async function reviewedContact(who:string,review:Review,title:string,body?:string){
 const scope=scoped();if(!scope())return {message:'Contact action cancelled.'};
 const r=await contactSelection(who);if(!scope())return {message:'Contact action cancelled.'};
 if(r.kind!=='found')return {message:r.prompt??missing(who,r.kind)};
 const target=r.value,guard=await review(title,target.name+' · '+target.number+(body?'\n'+body:''));
 if(!guard||!guard()||!scope())return {message:'Contact action cancelled.'};
 const again=await contactSelection(who);
 if(again.kind!=='found'||again.value.name!==target.name||again.value.number!==target.number||!guard()||!scope())return {message:'Contact changed or approval expired. Nothing was opened.'};
 return {target,guard:()=>guard()&&scope()};
}
export async function callContact(who:string,review:Review=direct):Promise<string>{
 const r=await reviewedContact(who,review,'Open phone call?');
 if(!r.target||!r.guard)return r.message??'Call cancelled.';
 if(!r.guard())return 'Call cancelled.';
 await Linking.openURL('tel:'+r.target.number);
 return 'Opened the phone dialer for '+r.target.name+'. Call completion is not verified.';
}
export async function textContact(who:string,body:string,review:Review=direct):Promise<string>{
 if(!await SMS.isAvailableAsync())return 'Messages is not available on this phone.';
 const r=await reviewedContact(who,review,'Prepare text message?',body);
 if(!r.target||!r.guard)return r.message??'Message cancelled.';
 if(!r.guard())return 'Message cancelled.';
 const result=await SMS.sendSMSAsync([r.target.number],body);
 return result.result==='sent'?'Sent to '+r.target.name+'.':result.result==='cancelled'?'Message cancelled.':'Message composer opened for '+r.target.name+'. Sending is not verified.';
}

// ---------- Timers & alarms (local notifications; they sound through the glasses when connected) ----------
Notifications.setNotificationHandler({
  handleNotification: async n=>{const quiet=optionalReviewNotice(n.request.content.data)&&quietNow(getSettings().quietHours);return {shouldShowBanner:!quiet,shouldShowList:true,shouldPlaySound:!quiet,shouldSetBadge:false};},
});
// If Alice is open when it goes off, she says it too.
Notifications.addNotificationReceivedListener((n) => {
  const d: any = n.request.content.data ?? {};
  if (d.alice&&!getSettings().privacyMode&&!isolated(getSettings())) void speak(d.say || n.request.content.title || 'Time is up.',undefined,undefined,true).catch(()=>{});
});
async function notifyPermission() {
  const p = await Notifications.requestPermissionsAsync();
  if (!p.granted) throw new Error('I need notification permission for timers and alarms.');
}
const human = (s: number) => (s >= 3600 ? `${Math.round(s / 360) / 10} hours` : s >= 60 ? `${Math.round(s / 6) / 10} minutes` : `${s} seconds`);

export async function setTimer(seconds: number, label?: string,review:Review=direct): Promise<string> {
  if(timerSeconds(seconds)===null)return 'Choose a timer duration from 1 second to 24 hours.';
  const scope=scoped();await notifyPermission();if(!scope())return 'Timer cancelled.';
  const guard=await review('Set timer?',human(seconds)+(label?' · '+label:''));if(!guard||!guard()||!scope())return 'Timer cancelled.';
  const title = label ? `${label} timer is done` : 'Timer is done';
  await Notifications.scheduleNotificationAsync({
    content: { title, body: label ? `Your ${human(seconds)} ${label} timer.` : `Your ${human(seconds)} timer.`, sound: 'default', data: { alice: true, aliceKind:'timer', say: `Hey, your ${label ? label + ' ' : ''}timer is done.` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.max(1, Math.round(seconds)) },
  });
  note('timer', { seconds });
  return `Timer set for ${human(seconds)}.`;
}

export async function setAlarm(atIso: string, label?: string,review:Review=direct): Promise<string> {
  const at=futureAlarm(atIso,Date.now());if(at===null)return 'Choose a future alarm time. I did not move it to another day.';
  const scope=scoped();await notifyPermission();if(!scope())return 'Alarm cancelled.';
  const when=new Date(at);
  const guard=await review('Set alarm?',when.toLocaleString()+(label?' · '+label:''));
  if(!guard||!guard()||!scope()||futureAlarm(atIso,Date.now())===null)return 'Alarm cancelled or time passed. Nothing scheduled.';
  await Notifications.scheduleNotificationAsync({
    content: { title: label || 'Alarm', body: clockTime(when), sound: 'default', interruptionLevel: 'timeSensitive', data: { alice: true, aliceKind:'alarm', say: label ? `It's time: ${label}.` : 'Good morning, this is your alarm.' } } as any,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
  });
  note('alarm', { at: when.toISOString() });
  return `Alarm set for ${clockDateTime(when, { weekday: 'long' })}. Keep your ringer on so you hear it.`;
}

export async function cancelTimers(kind:CancelKind='all',all=false,review:Review=direct):Promise<string>{
 const scope=scoped();if(!scope())return 'Cancellation unavailable.';
 const rows=async()=>(await Notifications.getAllScheduledNotificationsAsync()).map(n=>({identifier:n.identifier,data:n.content.data,title:n.content.title}));
 const selected=selectCancellation(await rows(),kind,all);
 if(!scope())return 'Cancellation stopped.';
 if(selected.kind==='missing')return 'No matching Alice timer or alarm was found.';
 if(selected.kind==='ambiguous')return 'Multiple timers or alarms match. Say which type, or explicitly ask to cancel all matching items.';
 const target=selected.value;
 const guard=await review('Cancel scheduled notifications?',target.map(x=>x.title??'Alice timer or alarm').join('\n'));
 if(!guard||!guard()||!scope())return 'Cancellation stopped.';
 const fresh=await rows();if(!guard()||!scope())return 'Cancellation stopped.';
 if(target.some(t=>!fresh.some(n=>sameCancellation(t,n))))return 'The scheduled items changed. Nothing cancelled.';
 let confirmed=0;
 for(const t of target){if(!guard()||!scope())break;try{await Notifications.cancelScheduledNotificationAsync(t.identifier);confirmed++;}catch{break;}}
 return confirmed===target.length?'Cancelled '+confirmed+' scheduled timer or alarm notification(s).':'Confirmed '+confirmed+' of '+target.length+' cancellations. Check the remaining notifications before retrying.';
}

// ---------- Music ----------
export async function playMusic(query: string, app?: string): Promise<string> {
  const spotify = /spotify/i.test(app ?? '');
  if (Platform.OS === 'android') {
    // Android has no Apple Music library to drive; open the search in Spotify or YouTube Music.
    const url = spotify ? `spotify:search:${encodeURIComponent(query)}` : `https://music.youtube.com/search?q=${encodeURIComponent(query)}`;
    try { await Linking.openURL(url); } catch { return spotify ? "Spotify isn't installed." : "I couldn't open YouTube Music."; }
    return `Opening ${query} in ${spotify ? 'Spotify' : 'YouTube Music'}. Tap play.`;
  }
  if (!spotify) { const r = await playAppleMusic(query); if (r) return r; }
  const url = spotify ? `spotify:search:${encodeURIComponent(query)}` : `music://music.apple.com/us/search?term=${encodeURIComponent(query)}`;
  const ok = await Linking.canOpenURL(url).catch(() => false);
  if (!ok && spotify) return "Spotify isn't installed.";
  await Linking.openURL(url);
  return `Opening ${query} in ${spotify ? 'Spotify' : 'Apple Music'}. Tap play; after that your glasses button pauses and plays.`;
}
