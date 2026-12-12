/**
 * Diagnostic diary: what happened today, so problems can be found afterwards.
 * Records EVENTS only (glasses connected/dropped, commands sent, how long each answer took, errors) - never
 * Local diary can include error and user-reported text. Only opt-in allowlisted telemetry is uploaded.
 */
import { AppState } from 'react-native';
import { readJson, writeJson } from './storage';
import { getSettings,onSettings } from './settings';
import {diagnosticSummary} from './diagnosticCore';
import * as Updates from 'expo-updates';
import { BUILD_IDENTITY } from './buildIdentity';

/** Which release is running, so each failure can be matched to a build and code update (AL-42-05). */
function release(): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  if (BUILD_IDENTITY) out.run = BUILD_IDENTITY.run;
  const runtime = Number(Updates.runtimeVersion);
  if (Number.isFinite(runtime)) out.runtime = runtime;
  out.embedded = !!Updates.isEmbeddedLaunch;
  return out;
}

export type DiaryEvent = { t: number; k: string; d?: Record<string, unknown> };
const FILE = 'diary.json';
const MAX = 3000;
let events: DiaryEvent[] = [];
let unsent: DiaryEvent[] = [];
let loaded = false;
let dirty = false;
let saving=false,uploading=false;
let uploadRevision=0;
onSettings(s=>{if(!s.diagnosticsUpload||s.privacyMode){unsent=[];uploadRevision++;}});

const short = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : v);
export function note(k: string, d?: Record<string, unknown>) {
  const e: DiaryEvent = { t: Date.now(), k, d: d ? Object.fromEntries(Object.entries(d).map(([a, b]) => [a, short(b)])) : undefined };
  events.push(e);
  if(getSettings().diagnosticsUpload&&!getSettings().privacyMode){const summary=diagnosticSummary(e);if(summary)unsent.push(summary);}
  if (events.length > MAX) events.splice(0, events.length - MAX);
  if (unsent.length > 500) unsent.splice(0, unsent.length - 500);
  dirty = true;
}
export const diaryEvents = () => events;

async function load() {
  if (loaded) return;
  const saved = await readJson<DiaryEvent[]>(FILE, []);
  events = [...saved, ...events].slice(-MAX);loaded=true;
}
async function save() {
  if (!loaded||!dirty||saving) return;
  saving=true;dirty=false;
  try{await writeJson(FILE,events.slice());}catch{dirty=true;}finally{saving=false;}
}

type Sender = (events: DiaryEvent[]) => Promise<void>;
let sender: Sender | null = null;
export const setDiarySender = (fn: Sender) => { sender = fn; };
async function upload() {
  if (!sender||uploading||!unsent.length||getSettings().privacyMode||!getSettings().diagnosticsUpload)return;
  uploading=true;const revision=uploadRevision,batch=unsent.slice(0,200);
  try{await sender(batch);if(revision===uploadRevision){const sent=new Set(batch);unsent=unsent.filter(e=>!sent.has(e));}}catch{}finally{uploading=false;}
}

// Catch JavaScript errors anywhere in the app.
const EU: any = (globalThis as any).ErrorUtils;
if (EU?.getGlobalHandler) {
  const prev = EU.getGlobalHandler();
  EU.setGlobalHandler((err: any, fatal?: boolean) => {
    note('js-error', { msg: String(err?.message ?? err), stack: String(err?.stack ?? '').slice(0, 600), fatal: !!fatal, ...release() });
    save();
    prev?.(err, fatal);
  });
}

load().then(() => note('app-start', release()));
setInterval(save, 20000);
setInterval(upload, 4 * 60 * 1000);
setTimeout(upload, 30000);

/** Save now and send soon (used when the user reports a problem). */
export const flushDiary = () => { dirty = true; save(); setTimeout(upload, 2000); };

// Background diagnostics: record when Alice goes to the background and back, and send the log right away
// when she leaves the screen (iOS may suspend her before the next 4-minute upload).
AppState.addEventListener('change', (st) => {
  note(st === 'active' ? 'app-foreground' : 'app-background', { state: st });
  if (st !== 'active') { dirty = true; save(); upload(); }
});
