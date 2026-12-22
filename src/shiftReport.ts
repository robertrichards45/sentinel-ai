/** Pre-shift briefing and end-of-shift report.
 *  start: who's on (with leave), today's calendar, open assignments, leave/overtime; opens the roster window.
 *  end: drafts a professional end-of-shift report from today's real data (and anything Robert adds), as a Word file
 *  in Library → Work → Shift Reports, shown full screen to print or send. Nothing is invented. */
import * as Calendar from 'expo-calendar';
import { File } from 'expo-file-system';
import { respond } from './ai';
import { roster } from './roster';
import { assignments } from './assignments';
import { localDate } from './assignmentCore';
import { shiftRows } from './shiftViewCore';
import { activityList } from './activity';
import { listMeetings } from './meetingNotes';
import { hoursEntries } from './hours';
import { summary as hoursSummary } from './hoursCore';
import { markdownToDocx } from './officeCore';
import { storeInLibrary } from './library';

async function today() {
  const date = localDate(new Date());
  const [y, m, d] = date.split('-').map(Number), from = new Date(y, m - 1, d), to = new Date(y, m - 1, d + 1);
  let events: { title: string; start: Date; allDay: boolean }[] = [];
  try { const p = await Calendar.getCalendarPermissions(); if (p.granted) { const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT); events = (await Calendar.listEvents(cals, from, to)).map((e) => ({ title: e.title ?? 'Event', start: new Date(e.startDate), allDay: !!e.allDay })); } } catch {}
  const list = await roster.list({ date, kind: 'work' }, 60);
  const lineup = (await roster.loadNames('My shift', date))?.names ?? null, regular = (await roster.loadNames('My shift'))?.names ?? null;
  const rows = shiftRows(list.rows, lineup, regular, events.map((e) => e.title));
  const open = (await assignments.list()).filter((a) => a.status !== 'done');
  return { date, from, events, rows, open };
}
const t = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export async function shiftReport(a: { when: 'start' | 'end'; details?: string }): Promise<string> {
  const x = await today();
  const onDuty = x.rows.filter((r) => !r.onLeave), leave = x.rows.filter((r) => r.onLeave);
  const hrs = await hoursEntries();
  if (a.when === 'start') {
    const { openShiftRoster } = await import('./screens/ShiftRoster'); openShiftRoster({ date: x.date });
    return [
      x.rows.length ? `${onDuty.length} on duty${onDuty.length ? `: ${onDuty.slice(0, 8).map((r) => r.person + (r.role ? ` (${r.role})` : '')).join(', ')}` : ''}.${leave.length ? ` On leave: ${leave.map((r) => r.person).join(', ')}.` : ''}` : 'No roster saved for today.',
      x.events.length ? `Today: ${x.events.slice(0, 6).map((e) => (e.allDay ? '' : t(e.start) + ' ') + e.title).join('; ')}.` : 'Nothing on the calendar today.',
      x.open.length ? `${x.open.length} open assignment${x.open.length > 1 ? 's' : ''}${x.open[0] ? `, top: ${x.open[0].title}${x.open[0].due ? ` (due ${x.open[0].due})` : ''}` : ''}.` : '',
      hrs.length ? hoursSummary(hrs, x.date.slice(0, 7)) : '',
      await (async () => { try { const { emailDigest, gmailConnected } = await import('./gmail'); return (await gmailConnected()) ? 'Email: ' + await Promise.race([emailDigest(), new Promise<string>((ok) => setTimeout(() => ok(''), 12000))]) : ''; } catch { return ''; } })(),
      'The roster is on screen.',
    ].filter(Boolean).join(' ');
  }
  const since = x.from.getTime();
  const acts = (await activityList()).filter((e) => e.at >= since && e.outcome === 'done').map((e) => `${t(new Date(e.at))} ${e.summary}`);
  const meetings = (await listMeetings()).filter((mt) => mt.started >= since).map((mt) => `${mt.title}: ${mt.minutes?.summary ?? mt.summary ?? ''}`.slice(0, 600));
  const facts = [
    `Date: ${x.date}`,
    `Personnel on duty: ${onDuty.map((r) => r.person + (r.role ? ` — ${r.role}` : '') + (r.assignment ? `, ${r.assignment}` : '')).join('; ') || 'none recorded'}`,
    `On leave: ${leave.map((r) => r.person).join(', ') || 'none'}`,
    `Calendar: ${x.events.map((e) => (e.allDay ? 'All day ' : t(e.start) + ' ') + e.title).join('; ') || 'none'}`,
    `Meetings: ${meetings.join(' | ') || 'none'}`,
    `Open assignments: ${x.open.map((o) => o.title + (o.due ? ` (due ${o.due})` : '') + (o.nextStep ? ` — next: ${o.nextStep}` : '')).join('; ') || 'none'}`,
    `What Alice did today: ${acts.slice(0, 40).join('; ') || 'nothing logged'}`,
    a.details ? `Robert's notes for this shift: ${a.details}` : '',
  ].filter(Boolean).join('\n');
  const r = await respond('general', 'Write a concise, professional end-of-shift report in Markdown from ONLY the facts given. Sections: # End of Shift Report (date), ## Summary, ## Personnel, ## Significant events (from Robert\'s notes and the calendar; write "None reported" if there are none), ## Meetings, ## Open items / pass-down, ## Notes. Never invent incidents, names, numbers or times. Plain, factual language.', [], facts);
  const md = r.text.trim() || `# End of Shift Report (${x.date})\n\n${facts}`;
  const name = `End of Shift ${x.date}.docx`;
  const saved = await storeInLibrary(name, markdownToDocx(md, { font: 'Calibri', size: 11, marginsIn: 1 }), 'Work/Shift Reports');
  void new File(saved.file.uri).preview().catch(() => {});
  return `Your end-of-shift report for ${x.date} is ready and on screen to review, print or send. It's in Library → Work → Shift Reports.${a.details ? '' : ' Tell me anything that happened during the shift and I\'ll add it.'}`;
}
