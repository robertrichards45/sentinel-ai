/**
 * Take Notes: the pure parts (unit-tested on the PC). A session is recorded as short audio pieces saved on the
 * iPhone as they finish, so a crash, call or force-quit loses at most the piece in progress.
 */

export type NotesMode = 'meeting' | 'quick';
export type NotesStatus =
  | 'recording' | 'paused'        // capturing / paused by you or by an interruption
  | 'saved'                       // audio safe on the iPhone, not processed yet (offline, local-only, or waiting)
  | 'transcribing' | 'summarizing'
  | 'ready'                       // notes done
  | 'interrupted'                 // the app was closed mid-recording; the saved pieces are kept
  | 'failed';

export type Segment = { file: string; offsetSec: number; durSec: number; text?: string; failed?: boolean };
export type Line = { t: number; text: string };
export type ActionItem = { task: string; owner?: string; dueText?: string; dueISO?: string; t?: number; done?: 'reminder' | 'calendar' };
export type NotesOutput = {
  title: string;
  // meeting
  summary?: string; keyPoints?: string[]; decisions?: string[]; suggestions?: string[];
  actionItems?: ActionItem[]; openQuestions?: string[]; unclear?: string[];
  // quick
  cleaned?: string;
};
export type NotesEvent = { at: number; what: string };
export type NotesSession = {
  id: string; mode: NotesMode; title: string; titleEdited?: boolean;
  started: number; ended?: number;
  status: NotesStatus; pausedByInterruption?: boolean;
  input: string;                 // "iPhone microphone", "Glasses microphone", …
  segments: Segment[];
  lines?: Line[];                // timestamped transcript
  notes?: NotesOutput;
  summaryEdited?: boolean;
  localOnly?: boolean;           // nothing leaves the iPhone
  events: NotesEvent[];          // interruptions, input changes
  audioDeleted?: boolean;
  jobId?: string;                // one processing job at a time (Stop twice ≠ two notes)
  error?: string;
};

export const STATUS_LABEL: Record<NotesStatus, string> = {
  recording: 'Recording', paused: 'Paused', saved: 'Saved on iPhone', transcribing: 'Transcribing', summarizing: 'Writing notes',
  ready: 'Notes ready', interrupted: 'Interrupted, audio saved', failed: "Couldn't finish",
};

export const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

/** Recorded length (pieces only, not paused time). */
export const recordedSec = (s: Pick<NotesSession, 'segments'>) => s.segments.reduce((a, g) => a + g.durSec, 0);

/**
 * Split one piece's text into sentences, each with an estimated time inside the piece (by position in the
 * text). Good enough to jump to "about here" in the audio.
 */
export function linesForSegment(seg: Segment): Line[] {
  const text = (seg.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const parts = text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)?.map((p) => p.trim()).filter(Boolean) ?? [text];
  const total = text.length;
  let pos = 0;
  return parts.map((p) => {
    const t = seg.offsetSec + (total ? (pos / total) * seg.durSec : 0);
    pos += p.length + 1;
    return { t: Math.round(t * 10) / 10, text: p };
  });
}
export const buildLines = (segs: Segment[]) => segs.flatMap(linesForSegment);

/** What the AI reads: every line with its [m:ss] time, so it can point action items at the audio. */
export const transcriptForAI = (lines: Line[]) => lines.map((l) => `[${fmtTime(l.t)}] ${l.text}`).join('\n');
export const plainTranscript = (lines: Line[]) => lines.map((l) => l.text).join(' ');

export const NOTES_PROMPT = (mode: NotesMode, now: Date, tz: string) => mode === 'quick'
  ? `You turn a short voice note into a clean note. Reply ONLY with JSON: {"title":"3 to 6 words","cleaned":"what the user said, cleaned up: fix speech-recognition slips and filler words, keep their meaning and wording, short paragraphs"}. Do not add anything they did not say. Mark words you cannot make out as [unclear].`
  : `You turn a meeting transcript into notes. Each transcript line starts with its time [m:ss]. Today is ${now.toDateString()} (time zone ${tz}).
Reply ONLY with JSON:
{"title":"short title","summary":"2 to 4 sentences","keyPoints":["..."],"decisions":["only things actually decided"],"suggestions":["ideas raised but not decided"],
 "actionItems":[{"task":"...","owner":"name or null","dueText":"the exact words used, like next Friday, or null","dueISO":"YYYY-MM-DD if dueText can be resolved reliably, else null","at":"m:ss of the line it came from"}],
 "openQuestions":["things left unresolved, like who covers a shift"],"unclear":["m:ss: parts the transcript could not make out"]}
Rules: use ONLY what is in the transcript. Leave owner or dueISO null when nobody stated one or it cannot be resolved reliably; never guess. Keep suggestions separate from decisions. Use empty arrays when there is nothing. The transcript comes from speech recognition and may contain errors.
Example: "Robert will send the updated roster by Tuesday. We still need somebody to cover Friday night." gives one action item {"task":"Send the updated roster","owner":"Robert","dueText":"by Tuesday"} and one open question "Who will cover Friday night?".`;

const parseTime = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const m = String(v ?? '').match(/^\s*(?:(\d+):)?(\d+):(\d{2})\s*$/);
  return m ? (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) : undefined;
};
const strs = (v: unknown, max = 20): string[] => (Array.isArray(v) ? v : []).map((x) => String(x ?? '').trim()).filter((x) => x && !/^none\.?$/i.test(x)).slice(0, max);
const opt = (v: unknown) => { const s = String(v ?? '').trim(); return s && !/^(null|none|unknown|n\/a|tbd)$/i.test(s) ? s.slice(0, 120) : undefined; };

/** Read the AI's JSON (tolerates code fences or extra words around it). null if unusable. */
export function parseNotes(text: string, mode: NotesMode): NotesOutput | null {
  const m = String(text ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: any; try { j = JSON.parse(m[0]); } catch { return null; }
  const title = String(j.title ?? '').trim().slice(0, 90) || (mode === 'quick' ? 'Quick note' : 'Meeting');
  if (mode === 'quick') { const cleaned = String(j.cleaned ?? '').trim(); return cleaned ? { title, cleaned } : null; }
  const actionItems: ActionItem[] = (Array.isArray(j.actionItems) ? j.actionItems : []).slice(0, 30).map((a: any) => {
    const task = String(a?.task ?? '').trim().slice(0, 300);
    if (!task) return null;
    const dueISO = /^\d{4}-\d{2}-\d{2}$/.test(String(a?.dueISO ?? '')) ? String(a.dueISO) : undefined;
    const r: ActionItem = { task };
    const owner = opt(a?.owner), dueText = opt(a?.dueText), t = parseTime(a?.at);
    if (owner) r.owner = owner; if (dueText) r.dueText = dueText; if (dueISO) r.dueISO = dueISO; if (t !== undefined) r.t = t;
    return r;
  }).filter(Boolean) as ActionItem[];
  return {
    title, summary: String(j.summary ?? '').trim().slice(0, 2000),
    keyPoints: strs(j.keyPoints), decisions: strs(j.decisions), suggestions: strs(j.suggestions),
    actionItems, openQuestions: strs(j.openQuestions), unclear: strs(j.unclear),
  };
}

/** Markdown for Copy / Export. */
export function toMarkdown(s: NotesSession): string {
  const n = s.notes, out: string[] = [];
  out.push(`# ${s.title}`, '', `${new Date(s.started).toLocaleString()} · ${fmtTime(recordedSec(s))} · ${s.mode === 'quick' ? 'Quick note' : 'Meeting notes'}`, '');
  if (n?.cleaned) out.push(n.cleaned, '');
  if (n?.summary) out.push('## Summary', n.summary, '');
  const list = (h: string, xs?: string[]) => { if (xs?.length) out.push(`## ${h}`, ...xs.map((x) => `- ${x}`), ''); };
  list('Key points', n?.keyPoints); list('Decisions', n?.decisions); list('Suggestions (not decided)', n?.suggestions);
  if (n?.actionItems?.length) {
    out.push('## Action items', ...n.actionItems.map((a) => `- [ ] ${a.task}${a.owner ? ` (owner: ${a.owner})` : ''}${a.dueText ? ` (due: ${a.dueText}${a.dueISO ? ` = ${a.dueISO}` : ''})` : ''}${a.t !== undefined ? ` [${fmtTime(a.t)}]` : ''}`), '');
  }
  list('Open questions', n?.openQuestions); list('Unclear in the recording', n?.unclear);
  if (s.lines?.length) out.push('## Transcript', ...s.lines.map((l) => `[${fmtTime(l.t)}] ${l.text}`), '');
  return out.join('\n').trim() + '\n';
}

/** Search titles, notes and transcripts; returns matching sessions with the first matching line's time. */
export function searchNotes(all: NotesSession[], q: string): { s: NotesSession; t?: number; snippet?: string }[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all.map((s) => ({ s }));
  const hit = (txt: string) => words.every((w) => txt.toLowerCase().includes(w));
  const res: { s: NotesSession; t?: number; snippet?: string }[] = [];
  for (const s of all) {
    const line = s.lines?.find((l) => hit(l.text)) ?? s.lines?.find((l) => words.some((w) => l.text.toLowerCase().includes(w)));
    const notesText = JSON.stringify(s.notes ?? {});
    if (hit(`${s.title} ${notesText} ${plainTranscript(s.lines ?? [])}`)) res.push({ s, t: line?.t, snippet: line?.text });
  }
  return res;
}

/** "take a quick note" → quick; "take notes", "start taking notes", "record the meeting" → meeting. */
export const modeFromWords = (text: string): NotesMode => (/\bquick\b|\bvoice note\b|\bjot\b/i.test(text) ? 'quick' : 'meeting');

/** Which piece, and where in it, holds second t of the recording. */
export function locate(segs: Segment[], t: number): { index: number; within: number } {
  for (let i = 0; i < segs.length; i++) if (t < segs[i].offsetSec + segs[i].durSec || i === segs.length - 1) return { index: i, within: Math.max(0, t - segs[i].offsetSec) };
  return { index: 0, within: 0 };
}
