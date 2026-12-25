/**
 * Alice knows what she can do and what changed. After an update she mentions the new things once (at the start
 * of the next conversation, and on the Home screen), and "what's new?" / "what can you do now?" always works.
 * Add a line to RELEASES with every update.
 */
import * as Application from 'expo-application';
import { readJson, writeJson } from './storage';
import { getSettings,contextRevision,onSettings } from './settings';
import {Platform} from 'react-native';
import {BUILD_IDENTITY} from './buildIdentity';
import {parseRelease,updateReport,shaValid,installedBuildKey,installationNews,SeenBuild,gatewayReport} from './updateStatusCore';
import {healthUrl} from './ai';
import {isolated} from './contextScopeCore';
import {checkCodeUpdate,otaStatusText} from './otaUpdates';

export const RELEASES: { version: string; date: string; items: string[] }[] = [
  { version: '0.25.7', date: '2026-12-10', items: [
    'Fixed: automatic reports now count failed answers separately from other failed requests.',
    'Fixed: meeting mode now starts silently, with no spoken reply. Just the meeting screen.',
    'Fixed: after ending a meeting you can always get back to Alice: tap "Back to Alice" (also while the minutes are still being written); the minutes stay saved in Memory → Meetings.',
    'Clearer: Alice says "On it: …" the moment she starts a job, errors read in plain English, and Home shows a "Finish setting up" card (one tap per missing permission) plus whether PC Alice is online.',
    'Heads-ups: a "leave by" alert for calendar events with a place (drive time, plus weather if it matters), and a reminder the evening before early or important events.',
    'Email rundown: "what\'s important in my email?" (also in your morning briefing).',
    'Restore: "restore my backup" brings your PC backup back onto a new or reset phone.',
    'Alice can fill printed and scanned PDF forms too: she finds the blanks and writes your answers on the page.',
    'Say "do this on my computer" and Alice on your PC does it, then tells you here how it went.',
    'New Home Screen widget: Alice Shift shows today\'s shift. Long-press your Home Screen, tap +, search Alice.',
    'Alice on your PC and on your iPhone now share what they know about you, and PC Alice can add reminders, notes and calendar events to your phone.',
    'My orb moves freely now: it drifts around its spot and its rings swing in different directions. Calm when idle, still and focused while I listen, restless while I think, lively while I talk.',
    'Fixed: I no longer jump in when you pause mid-sentence ("move it to, um…"). I wait a moment for the rest before answering.',
    'New: I can change repeating events myself: one date, or that date and every repeat after it, including the weekday ("make it Thursdays") and how often ("every other week"). No more Manage calendar for that.',
    'Multi-day assignments: one entry up to 30 days, or the same hours every day (like a rifle range week). Conflicts now say exactly what clashes and offer options.',
    'Move or cancel a whole multi-day assignment at once.',
    'Repeating events and reminders on any schedule: every day, every 2 weeks, every 3 or 6 months, Mon/Wed/Fri, the 15th, the last day of the month, the second Tuesday, ending on a date or after a number of times.',
    'I act right away and only ask before permanent things, like removing events or memory.',
    '"Hey Alice" from other apps is more reliable: I start listening again by myself after a call, Siri, a video or a headphone change, instead of waiting for you to open me.',
    'Grab any file from your PC by voice from anywhere — describe it in your own words ("the report I wrote on turtles") and I search inside your documents too — or send a photo or file from your phone to your PC.',
    'Say "have Claude fix this" and the problem goes to Claude; ask me to add a feature to myself and Claude builds it. If Claude can\'t get to it, my own repair workflow on GitHub does. Ask "what happened with my report?" any time.',
    'Home Screen and Lock Screen widget: today\'s shift (who\'s on, leave, what\'s next). Long-press your Home Screen → + → Alice. Tap it to open the roster.',
    'Activity log: everything I did for you, by day (Home → Activity log, or ask "what did you do today?").',
    'Shift help: "brief me for my shift" (who\'s on, leave, today\'s calendar, open items) and "write my end-of-shift report" (a Word report from today, you review, print or send).',
    'Leave and overtime tracking by voice: "I worked 4 hours overtime", "took 8 hours annual", "what\'s my leave balance?"',
    'Weekly backup to your PC (Documents → Alice Backups), kept as one file updated in place, plus your Library files.',
    'New look: holographic rings around the orb (same colors), app color themes or your own color, and Home shortcuts you can reorder or hide (Home → Customize).',
    'Meeting mode: say "I\'m going into a meeting" and I go silent and record. A full-screen view shows the clock and notes as they come in; tap Mark moment for anything important, pause, or End meeting to see the finished minutes.',
    'When something in me keeps failing, I report it myself and it gets fixed, even if you don\'t say anything.',
    'Your Library: Forms, Work, Home, Personal and any folders you make. I file things automatically, find them from a description ("my leave form"), and open them full screen. Store your work forms there and say "fill out my leave form".',
    'I can organize a folder on your phone, or copy it into your Library and file everything. Say "undo" to put files back.',
    'Phone settings by voice: dark mode, Wi-Fi, Bluetooth, Low Power, brightness, volume, Focus and more (one-time setup: Home → Phone controls setup). On the PC: theme, volume and anything Windows allows.',
    'Say "show me my shift roster" for a full roster window: who is on, roles, leave from your calendar. Edit it right there, and approve or reject changes I suggest.',
    'Fill out forms for you: fillable PDFs and Word forms, from a file you give me, Files, or your PC. I fill what I know, ask for the rest, then show you the finished form to print or send.',
    'Write documents to a length ("a three-page paper on peacocks") and open them in Word on your PC if you ask.',
    'Meeting notes: pause and resume, timestamped transcripts, minutes with decisions and action items (owners and deadlines), search past meetings, export or share them, and turn action items into assignments.',
    'Ask about a calendar event’s location, notes, recurrence, or attendee status when the calendar provides it.',
    'Save a list of names for your regular shift, a date-specific lineup, an RSVP list or any group.',
    'Live voice prepares the connection and microphone together, with short buffering to smooth uneven audio.',
    'Alice waits for a completed transcript and ignores phrases that match her own recent playback.',
  ] },
  { version: '0.25.6', date: '2026-12-10', items: [
    'Calendar search understands surnames and remembered words. You can also ask to move, rename, or remove an event and review the exact change.',
    'Home → Manage calendar includes search and a native new-event editor.',
    'Talk shows live captions. Memory can show typed and spoken history separately.',
    '“Hey Alice” uses your selected Alice voice for “I’m listening” when the natural voice is available.',
  ] },
  { version: '0.25.5', date: '2026-12-10', items: [
    'Memory holds more saved facts and notes, and lets you search older conversations by topic or date.',
    'Memory approval shows the exact fact or note and gives you an Approve or Cancel button.',
    'Home → Plan includes a work and event roster for people, roles, and assignments. Ask Alice who’s on the roster, or have her propose a new entry.',
  ] },
  { version: '0.25.4', date: '2026-12-10', items: [
    'Say “Hey Alice” and listen for “I’m listening” before speaking.',
    'Live voice gives you longer to finish and waits for a completed transcript before answering on OpenAI.',
    'Home → Manage calendar shows past and future events from the calendars available on your iPhone. Tap an event to edit or remove it when its calendar allows changes.',
    'Ask Alice for events on specific dates, including past events.',
  ] },
  { version: '0.25.3', date: '2026-12-10', items: [
    'The Alice orb has a deeper violet glass finish and distinct lighting for listening, thinking, and speaking',
    'On the unfolded Duo, Talk can sit beside your current tab when both panes fit',
    'On the folded screen, the Talk, camera, and app controls stay reachable while content scrolls',
  ] },
  { version: '0.25.2', date: '2026-12-10', items: [
    'Home and Talk have quieter colors, clearer surfaces, and lavender primary controls',
    '“Stop listening” ends the conversation while keeping “Hey Alice” available when enabled',
    'Review up to four photos in Talk and confirm suggested calendar events, reminders, or notes before they are saved',
  ] },
  { version: '0.25.1', date: '2026-12-10', items: [
    'Home opens to your calendar and quick actions, with Talk one tap away',
    'Plan, Tools and Devices bring assignments, Watchtower and glasses controls into their own sections',
    'Calendar titles and locations wrap, and each event has an Ask Alice button',
  ] },
  { version:'0.25.0',date:'2026-12-10',items:[
    'Fresh release checks distinguish the installed build from published downloads and current development',
    'Improved personal memory, privacy, calendar and reminder approvals',
    'BeyondRep workout import and reviewed calendar scheduling',
    'Meeting recording, ordered transcripts and partial-summary reporting',
    'Life Command Center, assignments, Watchtower and local recaps',
  ] },
  { version: '0.24.2', date: '2026-12-06', items: [
    'Open RepWright by voice or import a training file in Settings',
  ] },
  { version: '0.24.0', date: '2026-12-04', items: [
    'A new app icon and opening screen',
    'Home now shows what\'s next on your calendar, plus one-tap shortcuts: My day, Look, Remind me and Music',
    'Settings shows whether I can hear Hey Alice while you\'re in other apps',
  ] },
  { version: '0.23.0', date: '2026-12-04', items: [
    'My voice and brain now run on OpenAI, with new natural voices to pick from in Settings (Marin is the default)',
    'Real-time back-and-forth conversation works again, and you can still interrupt me any time',
  ] },
  { version: '0.22.0', date: '2026-12-04', items: [
    'Hey Alice is now on, so I can hear you while you use other apps or with the phone locked. Just don\'t swipe me closed',
    'If my main AI account runs out of credit, I automatically switch to the backup so I keep answering',
  ] },
  { version: '0.21.0', date: '2026-11-28', items: [
    'A more polished look: glass that catches the light, a gliding tab highlight, smooth screen changes and a soft tap you can feel',
    'If my live voice is ever unavailable, I keep going one question at a time instead of going quiet',
  ] },
  { version: '0.20.1', date: '2026-11-28', items: [
    'On iPhone Duo I now fill the whole inner screen instead of sitting in a small window',
    'When your phone is folded I show a clean glance screen: the time, me, what I just said, and one big Talk button',
    'Opened up, there is a side rail on the left and I stay ready to talk on the right',
  ] },
  { version: '0.20.0', date: '2026-11-27', items: [
    'I fit folding phones: open an iPhone Duo or Galaxy Z Fold and I spread out, with your screen on the left and me ready to talk on the right',
    'There is now an Android version of me for the Galaxy Z Fold and other Android phones',
  ] },
  { version: '0.19.3', date: '2026-11-27', items: [
    'Gmail is ready: tap Connect Gmail in Settings once, then ask me to check, read, reply to, send or archive email',
  ] },
  { version: '0.19.2', date: '2026-11-27', items: [
    'Fixed the big one: my abilities, instructions and your chosen voice were being ignored in conversations. Calls, self-check, memory, weather and everything else now work by voice',
    'Every build is now tested against my real AI with 34 everyday requests before it reaches you',
  ] },
  { version: '0.19.0', date: '2026-11-27', items: [
    'If I ever say I can\'t remember our past conversations, or slip into Spanish, I catch it and correct myself right away',
    'Hey Alice is steadier in the background',
    'When I read you something, it\'s in my normal conversation voice',
    'Gmail by voice, once you connect it in Settings',
  ] },
  { version: '0.18.2', date: '2026-11-27', items: [
    'I control Apple Music: play any song, artist, album or playlist in your library, pause, skip, go back, shuffle, and tell you what\'s playing',
  ] },
  { version: '0.18.1', date: '2026-11-27', items: [
    'Say good morning and I give you a full briefing: your day, weather, the drive to work, deadlines coming up and the news',
  ] },
  { version: '0.18.0', date: '2026-11-27', items: [
    'I can control your smart home through Home Assistant, IFTTT or your own webhooks (Settings, Connections)',
    'I read your Apple Health (sleep, steps, heart rate, workouts) if you install the Health version and allow it',
    'I coach workouts with the camera: counting reps and calling out form',
    'I spot deadlines and dates in your notes and conversations that aren\'t on your calendar yet',
    'I can explain what I did and why, and I tell you what\'s new after each update',
    'Long conversations no longer drop after about 10 minutes',
    'There\'s a tour of everything I can do in Settings',
  ] },
  { version: '0.16.0', date: '2026-11-26', items: [
    'Real Word, Excel, PowerPoint and PDF files that follow official standards like federal resumes',
    'I remember everything from past conversations and can look things up in them',
    'I open apps, shop for you, ignore background noise, and fix myself when something gets stuck',
  ] },
  { version: '0.15.0', date: '2026-11-26', items: [
    'Calendar events by voice no longer get stuck, and you can say undo',
    'Better at names you teach me, nearby place choices for directions, Hey Alice in the background',
  ] },
];

export const appVersion = () => Application.nativeApplicationVersion ?? 'unknown';

let freshUpdate:string[]|null=null;
let newsTail:Promise<unknown>=Promise.resolve();
const key=()=>installedBuildKey(appVersion(),Application.nativeBuildVersion??null,BUILD_IDENTITY);
export const installedBuildText=()=> 'Alice '+appVersion()+(Application.nativeBuildVersion?' · build '+Application.nativeBuildVersion:'')+(BUILD_IDENTITY?' · '+BUILD_IDENTITY.sha.slice(0,7):'');
function newsQueue<T>(fn:()=>Promise<T>){const next=newsTail.then(fn,fn);newsTail=next.catch(()=>{});return next;}
export function checkUpdated(){return newsQueue(async()=>{
 const v=appVersion(),k=key();
 const st=await readJson<SeenBuild>('version.json',{v:'',told:true});
 freshUpdate=installationNews(st,k,v,RELEASES,!!getSettings().glassesModel);
 if(!freshUpdate.length)freshUpdate=null;
 const seen=RELEASES.find(r=>r.version===v)?.items??[];
 await writeJson('version.json',{v,key:k,told:!freshUpdate,pending:freshUpdate??[],seen});
});}
export const pendingNews=()=>freshUpdate;
export function markNewsTold(){return newsQueue(async()=>{if(!freshUpdate)return;await writeJson('version.json',{v:appVersion(),key:key(),told:true,pending:[],seen:RELEASES.find(r=>r.version===appVersion())?.items??[]});freshUpdate=null;});}

export function whatsNewText(): string {
  const r = RELEASES.find((x) => x.version === appVersion());
  return r ? `Installed version ${appVersion()}. Bundled changes: ${r.items.join('; ')}.` : `Installed version ${appVersion()}. No matching bundled changelog is available.`;
}

/** For Alice's own instructions: who she is right now. */
export function selfKnowledge(): string {
  const news = pendingNews();
  return [
    `You are Alice, version ${appVersion()}. Be self-aware: if asked what you can do, what changed, or how you work, answer from your tools and this list; for ANY question about updates, latest build, version or whether you are up to date, ALWAYS call whats_new for a fresh release check, never answer from memory or the bundled version alone. Do not equate main development with a released build.`,
    news?.length ? `You were just updated. At the start of this conversation, briefly mention one or two of these new abilities in a sentence (only once), then help as usual: ${news.join('; ')}.` : '',
  ].filter(Boolean).join(' ');
}

/** Fresh public metadata only; no credentials, personal data, or paid AI calls. */
let updateEpoch=0;
let lastPolicy=JSON.stringify([getSettings().privacyMode,contextRevision()]);
const pendingChecks=new Set<AbortController>();
onSettings(()=>{const policy=JSON.stringify([getSettings().privacyMode,contextRevision()]);if(policy!==lastPolicy){lastPolicy=policy;updateEpoch++;pendingChecks.forEach(c=>c.abort());}});
export async function checkReleaseStatus():Promise<string>{
 const scope=contextRevision(),epoch=updateEpoch;
 const identity=BUILD_IDENTITY;
 const installed=()=>updateReport(appVersion(),Application.nativeBuildVersion??null,identity,null,null);
 if(getSettings().privacyMode||isolated(getSettings()))return installed()+' Online update checking is disabled in this mode.';
 const ctl=new AbortController();
 pendingChecks.add(ctl);
 const timer=setTimeout(()=>ctl.abort(),8000);
 const valid=()=>epoch===updateEpoch&&scope===contextRevision()&&!getSettings().privacyMode&&!isolated(getSettings());
 const fetchJson=async(path:string)=>{
  try{if(!valid())return null;
   const response=await fetch('https://api.github.com/repos/robertrichards45/sentinel-ai/'+path,{signal:ctl.signal,headers:{Accept:'application/vnd.github+json','Cache-Control':'no-cache'},cache:'no-store'});
   return response.ok?await response.json():null;
  }catch{return null;}
 };
 try{
  const health=async()=>{try{const u=healthUrl();if(!u||!valid())return null;const r=await fetch(u,{signal:ctl.signal,redirect:'error',cache:'no-store'});return r.ok?await r.json():null;}catch{return null;}};
  const [release,main,gateway]=await Promise.all([fetchJson('releases/latest'),fetchJson('commits/main'),health()]);
  if(!valid())return installed()+' Update check cancelled.';
  if(Platform.OS!=='ios'&&Platform.OS!=='android')return installed()+' Native release comparison is unavailable on this platform.';
  void checkCodeUpdate(); // also look for an over-the-air code update; it downloads in the background
  return updateReport(appVersion(),Application.nativeBuildVersion??null,identity,parseRelease(release,Platform.OS),shaValid(main?.sha)?main.sha:null)+' '+otaStatusText()+' '+gatewayReport(gateway,shaValid(main?.sha)?main.sha:null);
 }finally{clearTimeout(timer);pendingChecks.delete(ctl);}
}
