import {validStyle,validLength, type ResponseStyle,type ResponseLength} from './responseStyleCore';
import type {ConversationScope} from './contextScopeCore';
import {isolated} from './contextScopeCore';
import { openaiVoice } from './liveCore';
import type {QuietHours} from './quietHoursCore';
import {defaultQuietHours} from './quietHoursCore';
import type {DashboardFocus} from './commandCenterCore';
import { readJsonRecovering, writeJson } from './storage';
import { setClockFormat } from './timeFormat';

export type Settings = {
  chatModel: string; // text + image model
  transcribeModel: string;
  translateTo: string; // spoken language for translation mode
  voiceLanguage: string; // iOS TTS voice language, e.g. en-US
  speechRate: number;
  preferGlassesMic: boolean;
  memoryEnabled: boolean;
  autoLearn:boolean;
  learningConsentAt:number;
  proactiveMemory:boolean;
  diagnosticsUpload:boolean;
  privacyMode: boolean; // true = nothing leaves the phone (AI features off)
  announceRecording: boolean; // speak "camera active" when glasses report busy
  buttonTriggersAssistant: boolean; // EXPERIMENTAL: glasses busy flag starts listening
  lowBatteryAlert: number; // % (heartbeat value is only LIKELY battery)
  activeMode: string;
  conversationScope:ConversationScope;
  dashboardFocus?:DashboardFocus; // local display filter only; never grants workspace access
  confirmActions: boolean; // always ask before creating reminders/events/emails
  serverUrl: string; // blank = Alice's hosted server
  providerOverride: '' | 'gemini' | 'openai'; // testing only; server must allow it
  voice: string; // a natural voice name from Alice's server, or 'iphone' for the built-in offline voice
  responseStyle:ResponseStyle;
  responseLength:ResponseLength;
  voiceStyle: string; // id from VOICE_STYLES in voice.ts
  voicePitch: number; // -2 (deeper) .. +2 (higher)
  modeVoices: Record<string, string>; // optional per-mode voice overrides, e.g. { research: 'Charon' }
  glassesModel: '' | 'g2' | 'headphones' | 'meta' | 'none'; // '' = not chosen yet (first-launch setup)
  quietHours:QuietHours;
  announcementSnoozeUntil:number;
  dailyHeadsUp: boolean; // first time the glasses connect each day, Alice tells you what's on today
  catchUp: boolean; // 'welcome back' summary when the glasses reconnect after 2+ hours
  eveningRecap: boolean; // daily recap notification
  recapHour: number; // 0-23
  morningBriefing: boolean; // daily morning briefing notification
  briefingHour: number; // 0-23
  briefingMinute: number; // 0-59
  trainingBoundaryMinute:number; // Alice display only; source export does not supply this setting
  companionPortals?:Partial<Record<'va'|'mcpd',string>>; // launch-only HTTPS addresses; never credentials
  homeAssistantUrl: string; // e.g. https://xyz.ui.nabu.casa (token is in the Keychain)
  webhooks: { name: string; url: string }[]; // custom connections
  toured: boolean; // has seen the 'what Alice can do' tour
  noiseFilter: boolean; // ignore background noise on the phone mic
  cameraHidden: boolean; // live camera runs without showing the preview
  foldable?: boolean;
  palette?: string; // app color theme id (themeCore.PALETTES) or 'custom'
  customColor?: string; // #RRGGBB when palette is 'custom'
  homeOrder?: string[]; // Home quick-action order (themeCore.HOME_ACTIONS)
  homeHidden?: string[]; // quick actions hidden from Home
  orbStyle?: 'hud' | 'classic'; // holographic rings around the orb, or the plain energy cloud
  bgSetup?: number; // one-time upgrade: turn on background listening (0.22) // this phone has been seen unfolded (iPhone Duo, Galaxy Z Fold)
  customWords: string[]; // names/words to bias speech recognition toward
  shortcuts: string[]; // Siri Shortcut names Alice may run
  emergencyContacts: string[]; // names from Contacts, or phone numbers
  heyAlice: boolean; // listen for "Hey Alice" (on-device, phone mic, while Alice is open or in the background)
  glassesConversation: boolean; // hands-free back-and-forth through the glasses mic (official app's commands)
  glassesAudio: boolean; // headset mode: glasses connect as Bluetooth headphones so Alice is heard through them
  clockFormat?: '' | '12' | '24'; // '' = 12-hour; '24' = military time
  liveConversation: boolean; // real-time, interruptible conversation (Gemini Live) instead of one question at a time
};

/** AI models are chosen on Alice's server (server/src/config.mjs), not on the phone. */
export const DEFAULTS: Settings = {
  chatModel: '',
  transcribeModel: '',
  translateTo: 'Spanish',
  voiceLanguage: 'en-US',
  speechRate: 1.0,
  preferGlassesMic: true,
  memoryEnabled: true,
  autoLearn:false,
  learningConsentAt:0,
  proactiveMemory:false,
  // Sanitized diagnostic events only: no conversation text, recordings or secrets.
  diagnosticsUpload:true,
  privacyMode: false,
  announceRecording: true,
  buttonTriggersAssistant: false,
  lowBatteryAlert: 15,
  activeMode: 'general',
  conversationScope:'personal',
  confirmActions: true,
  serverUrl: '',
  providerOverride: '',
  voice: 'marin',
  responseStyle:'balanced',
  responseLength:'auto',
  voiceStyle: 'natural',
  voicePitch: 0,
  modeVoices: {},
  liveConversation: true,
  clockFormat: '',
  glassesModel: '',
  quietHours:defaultQuietHours,
  announcementSnoozeUntil:0,
  dailyHeadsUp: true,
  catchUp: true,
  eveningRecap: false,
  recapHour: 21,
  morningBriefing: false,
  briefingHour: 7,
  briefingMinute: 0,
  trainingBoundaryMinute:0,
  companionPortals:{},
  homeAssistantUrl: '',
  webhooks: [],
  toured: false,
  noiseFilter: true,
  cameraHidden: false,
  customWords: [],
  shortcuts: [],
  emergencyContacts: [],
  heyAlice: true, // on by default so Alice hears you while you're in other apps
  glassesConversation: false, // off until Robert approves the commands
  glassesAudio: false, // off until Robert approves the command
};

let cache: Settings = DEFAULTS;
const listeners = new Set<(s: Settings) => void>();
let scopeVersion=0;
export const contextRevision=()=>scopeVersion;
let writeTail:Promise<unknown>=Promise.resolve();
const publish=()=>listeners.forEach(l=>{try{l(cache);}catch{}});
function persist(snapshot:Settings){const next=writeTail.then(()=>writeJson('settings.json',snapshot));writeTail=next.catch(()=>undefined);return next;}

/** Set when the saved settings could not be read at startup: 'backup' (last good restored) or 'default'. */
let recovery:'backup'|'default'|null=null;
export const settingsRecovery=()=>recovery;

export async function loadSettings() {
  const read=await readJsonRecovering('settings.json', DEFAULTS);
  const was=isolated(cache);cache = { ...DEFAULTS, ...read.value };
  setClockFormat(cache.clockFormat);
  recovery=read.quarantined?(read.source==='backup'?'backup':'default'):null;
  if(recovery)void import('./diary').then(d=>d.note('settings-recovered',{ok:recovery==='backup'})).catch(()=>{});
  if(!validStyle(cache.responseStyle))cache.responseStyle='balanced';
  if(!validLength(cache.responseLength))cache.responseLength='auto';
  if(was!==isolated(cache))scopeVersion++;
  // 0.22: Alice should keep listening for "Hey Alice" while you use other apps. Installs from before
  // this had it off by default, so turn it on once (it can still be switched off in Settings).
  if ((cache.bgSetup ?? 0) < 1) { cache = { ...cache, bgSetup: 1 }; await persist(cache); }
  // 0.23: Alice's voice moved to OpenAI. A Gemini voice picked earlier becomes the closest OpenAI voice.
  if ((cache.bgSetup ?? 0) < 2) {
    const mv = (v?: string) => (!v || v === 'iphone' ? v : openaiVoice(v));
    cache = { ...cache, voice: mv(cache.voice) as string, modeVoices: Object.fromEntries(Object.entries(cache.modeVoices ?? {}).map(([k, v]) => [k, mv(v as string) ?? ''])), bgSetup: 2 };
    await persist(cache);
  }
  // 0.24: background repair telemetry is enabled so Codex/Claude can fix Alice without a manual export.
  // The uploader still sends only the diagnostic allowlist and pauses completely in privacy mode.
  if ((cache.bgSetup ?? 0) < 3) { cache = { ...cache, diagnosticsUpload: true, bgSetup: 3 }; await persist(cache); }
  publish();
  return cache;
}
export const getSettings = () => cache;
export async function updateSettings(patch: Partial<Settings>) {
  const was=isolated(cache);cache = { ...cache, ...patch };
  setClockFormat(cache.clockFormat);
  if(was!==isolated(cache))scopeVersion++;
  const pending=persist(cache);
  publish(); // privacy and origin cancellation must not wait for disk IO
  await pending;
}
export function onSettings(fn: (s: Settings) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
