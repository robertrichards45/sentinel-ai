import * as Notifications from 'expo-notifications';
import {AppState} from 'react-native';
import {getSettings,onSettings} from './settings';
import {quietAtMinute} from './quietHoursCore';
import {readJsonStrict,writeJson} from './storage';
import {assignments} from './assignments';
import {watchtower} from './watchtower';
import {defaultReview,validReview,ReviewSchedule,reconcileReview,reviewKey} from './watchScheduleCore';
const FILE='watch-review-schedule.json';
let tail:Promise<unknown>=Promise.resolve();
function queue<T>(fn:()=>Promise<T>):Promise<T>{const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;}
async function load(){const s=await readJsonStrict<unknown>(FILE,defaultReview);if(!validReview(s))throw Error('Invalid saved review schedule.');return s;}
async function apply(s:ReviewSchedule,request=false){
  let permission=await Notifications.getPermissionsAsync();
  if(s.enabled&&request&&!permission.granted)permission=await Notifications.requestPermissionsAsync();
  const pending=await Notifications.getAllScheduledNotificationsAsync();
  const paused=quietAtMinute(getSettings().quietHours,s.hour*60+s.minute);
  const plan=reconcileReview(s,pending.map(n=>({identifier:n.identifier,data:n.content.data})),permission.granted&&!paused);
  for(const id of plan.cancel)await Notifications.cancelScheduledNotificationAsync(id);
  if(plan.create)await Notifications.scheduleNotificationAsync({content:{title:'Alice · Daily review',body:'Open Alice to check your assignments and Watchtower alerts.',data:{aliceWatchReview:true,reviewKey:reviewKey(s)}},trigger:{type:Notifications.SchedulableTriggerInputTypes.DAILY,hour:s.hour,minute:s.minute}});
  return {settings:s,scheduled:plan.create||plan.scheduled,permission:permission.granted,paused};
}
export const reviewSchedule={
  get:()=>queue(async()=>apply(await load())),
  saveFromScreen:(s:ReviewSchedule)=>queue(async()=>{
    if(!validReview(s))throw Error('Use a valid local time.');
    await writeJson(FILE,s);return apply(s,true);
  }),
};
let running=false;
let pending=false;
export function startWatchReviews(onOpen:()=>void){
  if(running)return ()=>{};
  running=true;let alive=true;
  const check=()=>{if(!alive||AppState.currentState!=='active'||pending)return;pending=true;watchtower.check().catch(()=>{}).finally(()=>{pending=false;});};
  const refresh=()=>{check();void reviewSchedule.get().catch(()=>{});};
  let quietKey=JSON.stringify(getSettings().quietHours);const settingsOff=onSettings(s=>{const key=JSON.stringify(s.quietHours);if(key!==quietKey){quietKey=key;void reviewSchedule.get().catch(()=>{});}});
  const state=AppState.addEventListener('change',s=>{if(s==='active')refresh();});
  const off=assignments.on(check);
  const tick=setInterval(check,60000);
  let lastResponse='';
  const handle=(r:Notifications.NotificationResponse|null)=>{if(!alive||!r||r.notification.request.content.data?.aliceWatchReview!==true)return;const key=r.notification.request.identifier+':'+r.notification.date;if(key===lastResponse)return;lastResponse=key;onOpen();check();void Notifications.clearLastNotificationResponseAsync().catch(()=>{});};
  const response=Notifications.addNotificationResponseReceivedListener(handle);
  void Notifications.getLastNotificationResponseAsync().then(handle).catch(()=>{});
  refresh();
  return()=>{alive=false;running=false;off();settingsOff();clearInterval(tick);state.remove();response.remove();};
}
