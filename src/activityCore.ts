/** What Alice did on her own (pure, unit-tested). Kept on the phone; never includes message bodies or file contents. */
export type ActivityEntry = { at: number; type: string; summary: string; outcome: 'done' | 'failed' | 'declined' | 'info' };
const READS = new Set(['recall', 'explain', 'email_digest', 'agenda', 'catch_up', 'assignment_list', 'repwright_status', 'watch_review', 'what_you_know', 'weather', 'where_am_i', 'look_up', 'glasses_status', 'whats_new', 'capabilities', 'health_summary', 'foresight', 'repair_status', 'report_status', 'computer_status', 'names_list', 'roster_list', 'person_info', 'email_check', 'email_read', 'list_read', 'daily_recap', 'briefing']);
const LABEL: Record<string, string> = { event: 'Calendar event', calendar_update: 'Calendar change', calendar_remove: 'Calendar removal', calendar_series: 'Calendar series', reminder: 'Reminder', place_reminder: 'Location reminder', email_send: 'Email sent', email_reply: 'Email reply', email_archive: 'Email archived', text: 'Text message', call: 'Phone call', note: 'Note saved', remember: 'Memory saved', forget: 'Memory removed', take_notes: 'Meeting notes', fill_form: 'Form', make_file: 'Document made', library: 'Library', pc_file: 'File from PC', pc_send: 'File to PC', pc_do: 'Job on PC', computer_task: 'PC task', phone_control: 'Phone setting', run_shortcut: 'Shortcut', home_control: 'Smart home', show_roster: 'Roster', roster_add: 'Roster change', names_save: 'Names list', assignment_create: 'Assignment', assignment_update: 'Assignment update', timer: 'Timer', alarm: 'Alarm', play_music: 'Music', music_control: 'Music', develop: 'Feature request', report_problem: 'Problem report', hours: 'Hours', shift_report: 'Shift report', undo_last: 'Undo', navigate: 'Navigation' };
export const isRead = (type: string) => READS.has(type);
export function activityEntry(type: string, result: string, at = Date.now()): ActivityEntry {
  const r = result.trim();
  const outcome: ActivityEntry['outcome'] = /\b(cancel|not approved|declined|nothing was (?:run|sent|added|changed|saved))/i.test(r) ? 'declined' : /^(failed|sorry|i couldn'?t|could not|couldn'?t|error)\b/i.test(r) || /\bfailed\b/i.test(r.slice(0, 60)) ? 'failed' : isRead(type) ? 'info' : 'done';
  return { at, type, summary: `${LABEL[type] ?? type.replace(/_/g, ' ')}: ${r.replace(/\s+/g, ' ').slice(0, 160)}`, outcome };
}
/** Newest first, capped; groups by day label for the screen. */
export function addEntry(list: ActivityEntry[], e: ActivityEntry, cap = 500) { return [e, ...list].slice(0, cap); }
export function byDay(list: ActivityEntry[], now = Date.now()) {
  const day = (t: number) => { const d = new Date(t), n = new Date(now); const diff = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000); return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }); };
  const out: { day: string; items: ActivityEntry[] }[] = [];
  for (const e of list) { const d = day(e.at); const last = out[out.length - 1]; if (last?.day === d) last.items.push(e); else out.push({ day: d, items: [e] }); }
  return out;
}
