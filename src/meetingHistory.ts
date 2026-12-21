/** Meeting history by voice: search past meetings, export/share minutes, list or track action items. */
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { listMeetings, type Meeting } from './meetingNotes';
import { searchMeetings, timestampedTranscript, clock } from './meetingCore';
import { formatMeetingExport, type MeetingMinutesRecord } from './meetingMinutesCore';
import { assignments } from './assignments';
import { pushConversationalCard } from './conversationalCardsCore';

const day = (t: number) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function record(m: Meeting): MeetingMinutesRecord {
  const mi = m.minutes;
  return {
    id: m.id, title: m.title, date: day(m.started), startTime: time(m.started), endTime: m.ended ? time(m.ended) : '—', participants: m.participants ?? [],
    executiveSummary: mi?.summary ?? (m.summary ?? 'No summary.'), decisions: mi?.decisions ?? [], discussions: [],
    actionItems: (mi?.actionItems ?? []).map((a, i) => ({ id: String(i + 1), description: a.task, owner: a.owner, deadline: a.due, completed: false })),
    unresolved: mi?.unresolved ?? [], incompleteSegments: (m.segments ?? []).filter((s) => s.status !== 'ok').map((s) => s.sequence + 1),
  };
}

async function pick(query?: string, which?: number) {
  const list = searchMeetings(await listMeetings(), query ?? '');
  return { list, m: list[(which && which > 0 ? which : 1) - 1] };
}

export async function meetingHistory(a: { action: 'search' | 'export' | 'action_items' | 'track_items'; query?: string; which?: number; format?: 'markdown' | 'text' | 'csv' | 'word' }): Promise<string> {
  const { list, m } = await pick(a.query, a.which);
  if (!m) return a.query ? `No saved meeting mentions "${a.query}".` : 'There are no saved meetings yet.';
  const emitMeetingCard = () => {
    const rec = record(m);
    pushConversationalCard({
      id: `mtg-${m.id}`,
      kind: 'meeting_minutes',
      title: rec.title,
      subtitle: `${rec.date} · ${rec.startTime}–${rec.endTime}`,
      badge: rec.actionItems.length ? `${rec.actionItems.length} action${rec.actionItems.length === 1 ? '' : 's'}` : 'Minutes',
      sections: [
        { heading: 'Summary', items: [rec.executiveSummary] },
        ...(rec.decisions.length ? [{ heading: 'Decisions', items: rec.decisions }] : []),
        ...(rec.actionItems.length ? [{ heading: 'Action Items', items: rec.actionItems.map((x) => `${x.description}${x.owner ? ` (${x.owner})` : ''}${x.deadline ? ` [Due ${x.deadline}]` : ''}`) }] : []),
      ],
      actions: [
        ...(rec.actionItems.length ? [{ label: 'Track Action Items', actionType: 'track_items', payload: { query: m.title } }] : []),
        { label: 'Export Markdown', actionType: 'export_meeting', payload: { query: m.title, format: 'markdown' } },
      ],
    });
  };
  if (a.action === 'search') {
    emitMeetingCard();
    return `${list.length} meeting${list.length > 1 ? 's' : ''}${a.query ? ` mention "${a.query}"` : ''}:\n` + list.slice(0, 6).map((x, i) => `${i + 1}. ${x.title} — ${day(x.started)}${x.ended ? ` (${clock(x.ended - x.started - (x.pausedMs ?? 0))})` : ''}${x.minutes ? `, ${x.minutes.actionItems.length} action items` : ''}`).join('\n') + (list.length > 1 ? '\nSay the number to open, export or track one.' : '');
  }
  if (a.action === 'action_items') {
    emitMeetingCard();
    const items = m.minutes?.actionItems ?? [];
    if (!items.length) return `${m.title} (${day(m.started)}) has no structured action items.${m.summary ? ' Summary: ' + m.summary.slice(0, 400) : ''}`;
    return `Action items from ${m.title}, ${day(m.started)}:\n` + items.map((x, i) => `${i + 1}. ${x.task}${x.owner ? ' — ' + x.owner : ''}${x.due ? ' (due ' + x.due + ')' : ''}`).join('\n');
  }
  if (a.action === 'track_items') {
    const items = m.minutes?.actionItems ?? [];
    if (!items.length) return `${m.title} has no action items to track.`;
    let made = 0;
    for (const x of items) { const r = await assignments.create({ title: x.task.slice(0, 120), nextStep: `From ${m.title} (${day(m.started)})${x.owner ? ', owner ' + x.owner : ''}${x.due ? ', due ' + x.due : ''}` }); if (r.created) made++; }
    return `Tracking ${made} action item${made === 1 ? '' : 's'} from ${m.title} as assignments${made < items.length ? ` (${items.length - made} were already tracked)` : ''}.`;
  }
  if (a.format === 'word') {
    const { makeFile } = await import('./makeFile');
    const md = formatMeetingExport(record(m), 'formal_minutes', 'markdown') + `\n## Transcript\n` + (m.segments?.length ? timestampedTranscript(m.segments) : m.transcript || 'No transcript.');
    return await makeFile('word', md, m.title);
  }
  const format = a.format ?? 'markdown';
  const body = formatMeetingExport(record(m), 'formal_minutes', format) + (format === 'csv' ? '' : `\n${format === 'markdown' ? '## ' : ''}Transcript\n` + (m.segments?.length ? timestampedTranscript(m.segments) : m.transcript || 'No transcript.'));
  const dir = new Directory(Paths.document, 'Meetings');
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, `${m.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60)} ${new Date(m.started).toISOString().slice(0, 10)}.${format === 'markdown' ? 'md' : format === 'csv' ? 'csv' : 'txt'}`);
  f.create({ overwrite: true });
  f.write(body);
  Sharing.shareAsync(f.uri, { dialogTitle: m.title }).catch(() => {});
  return `Exported ${m.title} (${day(m.started)}). It's in Files, On My iPhone, Alice, Meetings, and the share sheet is open.`;
}
