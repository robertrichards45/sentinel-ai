/** Pure Intelligent Meeting Minutes, Content Filtering & Multi-Format Export core (AL-27 to AL-33). */

export type MeetingStyle =
  | 'formal_minutes'
  | 'operations_briefing'
  | 'executive_summary'
  | 'detailed_discussion'
  | 'action_report'
  | 'training_notes';

export type TranscriptSegment = {
  index: number;
  timestamp: string;
  speaker?: string;
  text: string;
};

export type MeetingActionItem = {
  id: string;
  description: string;
  owner?: string;
  deadline?: string;
  sourceTimestamp?: string;
  completed: boolean;
};

export type MeetingMinutesRecord = {
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location?: string;
  participants: string[];
  executiveSummary: string;
  decisions: string[];
  discussions: { topic: string; points: string[]; timestamp?: string }[];
  actionItems: MeetingActionItem[];
  unresolved: string[];
  incompleteSegments: number[];
};

const SUBSTANTIVE_RE = /\b(decid|approv|policy|deadline|assign|action|must|safety|concern|risk|training|schedule|patrol|budget|require|complaint|by (?:monday|tuesday|wednesday|thursday|friday|tomorrow|next week|\d{1,2}))\b/i;
const FILLER_ONLY_RE = /^(?:hey|hi|hello|good morning|lol|haha|yeah|uh|um|okay|just kidding|how'?s the weather)[.!? ]*$/i;

/** Filters out banter/filler while preserving substantive operational discussions, safety concerns, and decisions even if informal. */
export function filterSubstantiveSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  return [...segments]
    .sort((a, b) => a.index - b.index)
    .filter((seg) => {
      const t = seg.text.trim();
      if (!t || FILLER_ONLY_RE.test(t)) return false;
      if (t.length < 18 && !SUBSTANTIVE_RE.test(t)) return false;
      return SUBSTANTIVE_RE.test(t) || t.length >= 40;
    });
}

export function formatMeetingExport(record: MeetingMinutesRecord, style: MeetingStyle, format: 'markdown' | 'csv' | 'text'): string {
  if (format === 'csv') {
    const rows = [['ID', 'Description', 'Owner', 'Deadline', 'Timestamp', 'Completed'].join(',')];
    for (const a of record.actionItems) {
      const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      rows.push([esc(a.id), esc(a.description), esc(a.owner ?? ''), esc(a.deadline ?? ''), esc(a.sourceTimestamp ?? ''), String(a.completed)].join(','));
    }
    return rows.join('\n');
  }

  const h = format === 'markdown' ? '# ' : '';
  const h2 = format === 'markdown' ? '## ' : '';
  const lines: string[] = [
    `${h}${record.title} (${style.replace(/_/g, ' ')})`,
    `Date: ${record.date} | ${record.startTime}–${record.endTime}${record.location ? ' | ' + record.location : ''}`,
    record.participants.length ? `Verified Participants: ${record.participants.join(', ')}` : 'Verified Participants: Not specified',
    '',
  ];

  if (record.incompleteSegments.length) {
    lines.push(`WARNING: Missing or incomplete recording segments: ${record.incompleteSegments.join(', ')}.`, '');
  }

  lines.push(`${h2}Executive Summary`, record.executiveSummary, '');
  if (style !== 'action_report' && record.decisions.length) {
    lines.push(`${h2}Decisions`, ...record.decisions.map((d) => `- ${d}`), '');
  }
  if ((style === 'formal_minutes' || style === 'detailed_discussion' || style === 'operations_briefing') && record.discussions.length) {
    lines.push(`${h2}Discussion`);
    for (const d of record.discussions) {
      lines.push(`- ${d.topic}${d.timestamp ? ` [${d.timestamp}]` : ''}: ${d.points.join(' ')}`);
    }
    lines.push('');
  }
  if (record.actionItems.length) {
    lines.push(`${h2}Action Items`);
    for (const a of record.actionItems) {
      lines.push(`- [${a.completed ? 'x' : ' '}] ${a.description}${a.owner ? ` (Owner: ${a.owner})` : ''}${a.deadline ? ` [Due: ${a.deadline}]` : ''}`);
    }
    lines.push('');
  }
  if (record.unresolved.length) {
    lines.push(`${h2}Unresolved Matters`, ...record.unresolved.map((u) => `- ${u}`), '');
  }
  return lines.join('\n');
}
