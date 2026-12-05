/**
 * Older name for Take Notes (src/notes.ts). Kept so the voice tool, recap, foresight and the glasses button
 * keep working; everything is stored by notes.ts now.
 */
import * as N from './notes';
import { plainTranscript } from './notesCore';

export type Meeting = { id: string; title: string; started: number; ended?: number; transcript: string; summary?: string };
const toMeeting = (s: N.NotesSession): Meeting => ({
  id: s.id, title: s.title, started: s.started, ended: s.ended,
  transcript: plainTranscript(s.lines ?? []),
  summary: s.notes ? [s.notes.summary ?? s.notes.cleaned, ...(s.notes.actionItems ?? []).map((a) => `- ${a.task}${a.owner ? ` (${a.owner})` : ''}`)].filter(Boolean).join('\n') : undefined,
});
export async function listMeetings(): Promise<Meeting[]> { return (await N.listNotes()).map(toMeeting); }
// A function, not a copy: notes.ts and this file import each other, so N.onNotes can still be undefined
// when this module loads (0.25-0.27.1 closed on launch with "undefined is not a function" here).
export const onMeetings = (fn: () => void) => N.onNotes(fn);
export const deleteMeeting = (id: string) => N.deleteNotePart(id, 'all');
export const resummarize = (id: string) => N.processNotes(id);
export const takingNotes = () => N.notesRunning();
export const notesRunning = () => N.notesRunning();
export const currentMeeting = () => { const c = N.currentNotes(); return c ? toMeeting(c) : null; };
export const startNotes = (title?: string, mode: 'meeting' | 'quick' = 'meeting') => N.startNotes(mode, title);
export const stopNotes = () => N.stopNotes();
