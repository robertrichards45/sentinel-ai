/**
 * Take Notes: record → save on the iPhone → transcribe → notes you can search and edit.
 *
 *  - Records in 30-second pieces, each saved to Documents/Alice Recordings/<id>/ the moment it closes, so a
 *    call, crash or force-quit loses at most the piece in progress. Keeps recording with the phone locked
 *    (iOS background audio; the recording was started by you).
 *  - Pause / Resume / Stop. Stop twice = one note, one processing job.
 *  - A call or another app taking the microphone pauses it: Alice says so on screen and in a notification,
 *    and you choose Resume. If the input changes (glasses disconnect → iPhone mic) it's noted.
 *  - Reopening after the app was closed mid-recording shows the session as Interrupted with its audio.
 *  - Processing: cloud (Alice's server; provider keys stay there) or Local-only (on-device speech
 *    recognition, nothing leaves the iPhone, no AI summary). No connection → "Saved on iPhone"; it
 *    processes when you're back online.
 */
import type { AudioRecorder } from 'expo-audio';
import AudioModule from 'expo-audio/build/AudioModule';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { readJson, writeJson } from './storage';
import { enableVoiceSession, enablePlaybackSession, prepareRecorder } from './voice';
import { transcribe, respond } from './ai';
import { live } from './live';
import { setPhoneMic } from './micState';
import { note } from './diary';
import { getSettings } from './settings';
import { offlineNow, onOffline } from './netState';
const isOnline = () => !offlineNow();
import { AliceNative } from '../modules/alice-native';
import {
  NotesSession, NotesMode, Segment, buildLines, transcriptForAI, parseNotes, NOTES_PROMPT, recordedSec,
} from './notesCore';

export type { NotesSession, NotesMode } from './notesCore';

const SEG_SEC = 30;
const MAX_SEC = 3 * 3600;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'local'; } };

let sessions: NotesSession[] = [];
let loaded = false;
let current: NotesSession | null = null;
let rec: AudioRecorder | null = null;
let segStart = 0;           // when the open piece started (ms)
let segTimer: ReturnType<typeof setTimeout> | null = null;
let watch: ReturnType<typeof setInterval> | null = null;
let rotating = false;
let stopping = false;
const jobs = new Set<string>();

const listeners = new Set<() => void>();
export const onNotes = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const changed = () => listeners.forEach((f) => f());
const save = async () => { await writeJson('notes.json', sessions); changed(); };

const dirFor = (id: string) => { const d = new Directory(Paths.document, 'Alice Recordings', id); if (!d.exists) d.create({ intermediates: true }); return d; };

/** Load, bring over old meeting notes, and mark recordings that were cut off by the app closing. */
export async function listNotes(): Promise<NotesSession[]> {
  if (loaded) return sessions;
  sessions = await readJson<NotesSession[]>('notes.json', []);
  loaded = true;
  if (!sessions.length) {
    const old = await readJson<{ id: string; title: string; started: number; ended?: number; transcript: string; summary?: string }[]>('meetings.json', []);
    sessions = old.map((m) => ({
      id: m.id, mode: 'meeting', title: m.title, started: m.started, ended: m.ended ?? m.started, status: 'ready', input: 'iPhone microphone',
      segments: [{ file: '', offsetSec: 0, durSec: Math.max(1, ((m.ended ?? m.started) - m.started) / 1000), text: m.transcript }],
      lines: buildLines([{ file: '', offsetSec: 0, durSec: Math.max(1, ((m.ended ?? m.started) - m.started) / 1000), text: m.transcript }]),
      notes: m.summary ? { title: m.title, summary: m.summary } : undefined, events: [], audioDeleted: true,
    }));
  }
  let fixed = false;
  for (const s of sessions) {
    if (s.status === 'recording' || (s.status === 'paused' && !current)) {
      s.status = 'interrupted';
      s.events.push({ at: Date.now(), what: `Alice was closed while recording. ${Math.round(recordedSec(s))} seconds of audio were saved.` });
      fixed = true;
      note('notes-recovered', { id: s.id, segs: s.segments.length });
    }
    if (s.status === 'transcribing' || s.status === 'summarizing') { s.status = 'saved'; fixed = true; } // the job was cut off; it reruns
  }
  if (fixed) await save();
  return sessions;
}
export const getNote = (id: string) => sessions.find((s) => s.id === id);
export const currentNotes = () => current;
export const notesRunning = () => !!current;

async function newRecorder(): Promise<{ r: AudioRecorder; input: string }> {
  const r = new (AudioModule as any).AudioRecorder({}) as AudioRecorder;
  await prepareRecorder(r);
  let input = 'iPhone microphone';
  try {
    const all = r.getAvailableInputs();
    const bt = all.find((i) => /bluetooth|hfp|hands-?free|g2|glasses/i.test(`${i.type} ${i.name}`));
    const builtIn = all.find((i) => /builtin|built-in|iphone/i.test(`${i.type} ${i.name}`));
    if (getSettings().notesGlassesMic && bt) { r.setInput(bt.uid); input = `Glasses microphone (${bt.name})`; }
    else if (builtIn) r.setInput(builtIn.uid);
  } catch {}
  r.record();
  return { r, input };
}

/** Close the open piece and keep it (moved into the session's folder, saved in the list). */
async function closePiece(): Promise<void> {
  const s = current, r = rec;
  rec = null;
  if (segTimer) { clearTimeout(segTimer); segTimer = null; }
  if (!s || !r) return;
  const dur = (Date.now() - segStart) / 1000;
  try { await r.stop(); } catch {}
  const uri = (r as any).uri as string | undefined;
  if (!uri || dur < 0.5) return;
  try {
    const dest = new File(dirFor(s.id), `piece-${String(s.segments.length + 1).padStart(4, '0')}.m4a`);
    new File(uri).move(dest);
    s.segments.push({ file: dest.uri, offsetSec: recordedSec(s), durSec: Math.round(dur * 10) / 10 });
  } catch (e: any) {
    s.segments.push({ file: uri, offsetSec: recordedSec(s), durSec: Math.round(dur * 10) / 10 });
    note('notes-error', { step: 'keep-piece', msg: String(e?.message ?? e) });
  }
  await save();
}

async function openPiece(): Promise<void> {
  const s = current; if (!s) return;
  const { r, input } = await newRecorder();
  rec = r; segStart = Date.now();
  if (input !== s.input) {
    if (s.segments.length) s.events.push({ at: Date.now(), what: `Now recording with the ${input}.` });
    s.input = input;
  }
  segTimer = setTimeout(rotate, SEG_SEC * 1000);
}

async function rotate() {
  if (!current || current.status !== 'recording' || rotating) return;
  rotating = true;
  try {
    await closePiece();
    if (recordedSec(current) >= MAX_SEC) { rotating = false; stopNotes(); return; }
    await openPiece();
  } catch (e: any) {
    note('notes-error', { step: 'rotate', msg: String(e?.message ?? e) });
    await interrupted('The microphone stopped unexpectedly.');
  } finally { rotating = false; }
}

/** A call or another app took the microphone (or it failed): keep what's saved, pause, tell the user. */
async function interrupted(why: string) {
  const s = current; if (!s || s.status !== 'recording') return;
  await closePiece();
  s.status = 'paused'; s.pausedByInterruption = true;
  s.events.push({ at: Date.now(), what: `${why} Recording is paused. Tap Resume to continue.` });
  await save();
  note('notes-interrupted', { why });
  liveActivity();
  Notifications.scheduleNotificationAsync({ content: { title: 'Recording paused', body: `${why} Open Alice and tap Resume to keep recording.` }, trigger: null }).catch(() => {});
}

/** Every 2 s: is the recorder still running, and on which microphone? */
function startWatch() {
  if (watch) clearInterval(watch);
  watch = setInterval(async () => {
    const s = current, r = rec;
    if (!s || s.status !== 'recording' || rotating || !r) return;
    try {
      const st: any = r.getStatus();
      if (st && st.isRecording === false && Date.now() - segStart > 1500) { await interrupted('A phone call or another app took the microphone.'); return; }
      const cur = await r.getCurrentInput();
      const name = cur ? (/bluetooth|hfp|hands-?free/i.test(`${cur.type} ${cur.name}`) ? `Glasses microphone (${cur.name})` : 'iPhone microphone') : s.input;
      if (name !== s.input) {
        s.events.push({ at: Date.now(), what: /iPhone/.test(name) ? 'The glasses disconnected. Recording continues with the iPhone microphone.' : `Now recording with the ${name}.` });
        s.input = name; await save();
      }
    } catch {}
  }, 2000);
}

const pausedSec = (s: NotesSession) => Math.max(0, (Date.now() - s.started) / 1000 - recordedSec(s) - (s.status === 'recording' && rec ? (Date.now() - segStart) / 1000 : 0));
function liveActivity() {
  const s = current; if (!s) return;
  AliceNative?.updateMeetingActivity(s.status !== 'recording', pausedSec(s), s.mode === 'quick' ? 'Recording a note' : 'Recording').catch(() => {});
}

/** Seconds recorded so far, including the open piece (for the on-screen timer). */
export const elapsedSec = () => (current ? recordedSec(current) + (current.status === 'recording' && rec ? (Date.now() - segStart) / 1000 : 0) : 0);

export async function startNotes(mode: NotesMode = 'meeting', title?: string): Promise<string> {
  await listNotes();
  if (current) return current.status === 'paused' ? 'A recording is paused. Tap Resume to continue it, or Stop to finish it.' : "I'm already recording. Tap Stop when you're done.";
  const s: NotesSession = {
    id: Date.now().toString(36), mode, title: (title ?? '').slice(0, 80) || (mode === 'quick' ? 'Quick note' : 'Meeting'), titleEdited: !!title,
    started: Date.now(), status: 'recording', input: 'iPhone microphone', segments: [], events: [], localOnly: !!getSettings().notesLocalOnly,
  };
  current = s; sessions.push(s);
  stopping = false;
  setPhoneMic(true); // keeps "Hey Alice" off the microphone
  await save();
  // If Alice is talking (you asked by voice), let her finish, then hang up the conversation.
  for (let t = 0; t < 40 && (live.state === 'speaking' || live.state === 'thinking'); t++) await sleep(250);
  if (live.state !== 'off') { live.stop(); await sleep(500); }
  try {
    await enableVoiceSession();
    s.started = Date.now();
    await openPiece();
    startWatch();
    note('notes-start', { mode, input: s.input });
    AliceNative?.startMeetingActivity(s.started).catch(() => {});
    liveActivity();
  } catch (e: any) {
    note('notes-error', { step: 'start', msg: String(e?.message ?? e) });
    sessions = sessions.filter((x) => x !== s); current = null; setPhoneMic(false); await save();
    return /permission/i.test(String(e?.message)) ? 'I need microphone access to take notes. Allow it in Settings, Alice, Microphone.' : "Sorry, I couldn't start the recording.";
  }
  await save();
  return mode === 'quick' ? "Recording. Say your note, then tap Stop." : 'Recording. You can lock your phone. Tap Stop when the meeting ends. Make sure everyone is OK being recorded.';
}

export async function pauseNotes(): Promise<string> {
  const s = current; if (!s || s.status !== 'recording') return 'Nothing is recording.';
  await closePiece();
  s.status = 'paused'; s.pausedByInterruption = false;
  await save(); liveActivity();
  return 'Paused.';
}

export async function resumeNotes(id?: string): Promise<string> {
  // An interrupted session (app was closed) can carry on too: new pieces are added after the saved ones.
  if (!current && id) {
    const s = getNote(id);
    if (s && s.status === 'interrupted') { current = s; setPhoneMic(true); AliceNative?.startMeetingActivity(Date.now() - recordedSec(s) * 1000).catch(() => {}); }
  }
  const s = current; if (!s || (s.status !== 'paused' && s.status !== 'interrupted')) return 'Nothing to resume.';
  try {
    await enableVoiceSession();
    s.status = 'recording'; s.pausedByInterruption = false;
    await openPiece(); startWatch();
    s.events.push({ at: Date.now(), what: 'Recording resumed.' });
    await save(); liveActivity();
    return 'Recording again.';
  } catch (e: any) { s.status = 'paused'; await save(); return "I couldn't restart the microphone. Try again in a moment."; }
}

/** Stop and save. Safe to call twice: the second call does nothing. Processing starts automatically. */
export async function stopNotes(id?: string): Promise<string> {
  if (!current && id) { const s = getNote(id); if (s?.status === 'interrupted') { s.status = 'saved'; s.ended = Date.now(); await save(); processNotes(s.id); return 'Saved. Making the notes now.'; } }
  if (!current || stopping) return stopping ? 'Already stopping.' : "I wasn't recording.";
  stopping = true;
  const s = current;
  if (watch) { clearInterval(watch); watch = null; }
  await closePiece();
  current = null;
  s.status = 'saved'; s.ended = Date.now();
  await save();
  AliceNative?.endMeetingActivity().catch(() => {});
  setPhoneMic(false);
  await enablePlaybackSession();
  stopping = false;
  const secs = Math.round(recordedSec(s));
  note('notes-stop', { secs, pieces: s.segments.length });
  if (!secs) { s.status = 'failed'; s.error = 'Nothing was recorded.'; await save(); return "Nothing was recorded."; }
  processNotes(s.id); // runs on its own; the Notes screen shows progress
  return `Saved on your iPhone (${Math.max(1, Math.round(secs / 60))} min). ${s.localOnly ? 'Transcribing on your iPhone.' : isOnline() ? 'Making the notes now.' : "I'll make the notes when you're back online."}`;
}

/** On-device speech recognition of one saved piece (Local-only). */
function transcribeOnDevice(uri: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = ''; const subs: { remove(): void }[] = [];
    const done = (err?: any) => { subs.forEach((x) => x.remove()); err ? reject(err) : resolve(text.trim()); };
    subs.push(ExpoSpeechRecognitionModule.addListener('result', (e: any) => { if (e.isFinal) text += ' ' + (e.results?.[0]?.transcript ?? ''); }));
    subs.push(ExpoSpeechRecognitionModule.addListener('error', (e: any) => done(new Error(e?.message ?? e?.error ?? 'on-device recognition failed'))));
    subs.push(ExpoSpeechRecognitionModule.addListener('end', () => done()));
    try { ExpoSpeechRecognitionModule.start({ lang: 'en-US', requiresOnDeviceRecognition: true, continuous: true, audioSource: { uri } } as any); } catch (e) { done(e); }
  });
}

/**
 * Transcribe the pieces that aren't done yet, then write the notes. One job per session at a time; pieces
 * already transcribed are never sent again, so a retry after a dropped connection doesn't duplicate anything.
 */
export async function processNotes(id: string, opts: { modeOverride?: NotesMode } = {}): Promise<void> {
  const s = getNote(id);
  if (!s || jobs.has(id) || current?.id === id) return;
  jobs.add(id);
  const job = Date.now().toString(36); s.jobId = job; s.error = undefined;
  try {
    if (opts.modeOverride) s.mode = opts.modeOverride;
    const todo = s.segments.filter((g) => g.text === undefined && g.file && !s.audioDeleted);
    if (todo.length) {
      if (!s.localOnly && !isOnline()) { s.status = 'saved'; await save(); return; }
      s.status = 'transcribing'; await save();
      for (const g of todo) {
        try { g.text = s.localOnly ? await transcribeOnDevice(g.file) : await transcribe(g.file); g.failed = false; }
        catch (e: any) {
          g.failed = true;
          note('notes-error', { step: 'transcribe', msg: String(e?.message ?? e) });
          if (s.localOnly) { s.status = 'saved'; s.error = "On-device transcription isn't available for this recording. The audio is kept; turn off Local-only to transcribe it with Alice's server."; await save(); return; }
          if (!isOnline()) { s.status = 'saved'; await save(); return; }
        }
        await save();
      }
      if (s.segments.some((g) => g.failed)) { s.status = 'saved'; s.error = "Some of the audio couldn't be transcribed. Tap Make notes to try again."; await save(); return; }
    }
    s.lines = buildLines(s.segments);
    if (!s.lines.length) { s.status = 'ready'; s.notes = { title: s.title, summary: 'Nothing intelligible was heard.' }; await save(); return; }
    if (s.localOnly) { s.status = 'ready'; await save(); return; } // no AI summary without the cloud
    if (!isOnline()) { s.status = 'saved'; await save(); return; }
    s.status = 'summarizing'; await save();
    const r = await respond('general', NOTES_PROMPT(s.mode, new Date(), tz()), [], transcriptForAI(s.lines).slice(-80000));
    if (s.jobId !== job) return;
    const n = parseNotes(r.text, s.mode);
    if (!n) throw new Error('The notes came back unreadable.');
    s.notes = n; s.summaryEdited = false;
    if (!s.titleEdited) s.title = n.title;
    s.status = 'ready';
    await save();
    note('notes-ready', { id, mode: s.mode, items: n.actionItems?.length ?? 0 });
  } catch (e: any) {
    s.status = s.lines?.length ? 'saved' : 'failed'; s.error = `Couldn't write the notes: ${String(e?.message ?? e).slice(0, 140)}`;
    await save();
  } finally { jobs.delete(id); }
}

/** Waiting recordings are processed when the connection comes back. */
onOffline((off) => { if (!off) listNotes().then((all) => all.filter((s) => s.status === 'saved' && !s.localOnly && !s.error).forEach((s) => processNotes(s.id))); });

export async function updateNote(id: string, patch: Partial<NotesSession>) {
  const s = getNote(id); if (!s) return;
  Object.assign(s, patch);
  await save();
}

/** Delete just the audio, just the transcript, just the notes, or everything. */
export async function deleteNotePart(id: string, part: 'audio' | 'transcript' | 'notes' | 'all') {
  const s = getNote(id); if (!s || current?.id === id) return;
  if (part === 'audio' || part === 'all') {
    try { const d = new Directory(Paths.document, 'Alice Recordings', id); if (d.exists) d.delete(); } catch {}
    s.audioDeleted = true; s.segments.forEach((g) => { g.file = ''; });
  }
  if (part === 'transcript') { s.lines = []; s.segments.forEach((g) => { g.text = ''; }); }
  if (part === 'notes') s.notes = undefined;
  if (part === 'all') sessions = sessions.filter((x) => x.id !== id);
  await save();
}
