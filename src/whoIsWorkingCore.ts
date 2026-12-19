/**
 * "Who's working today?" must be answered from everything Alice has, in one go: the saved lineup for that
 * day, the work roster, the regular crew, and the calendar (time off, swaps, overtime, training).
 * Before, she stopped at the first list that had names and never looked at the calendar.
 */
export type ShiftSources = {
  date: string;
  lineup: string[] | null;
  scheduled: string[]; scheduledMore: boolean;
  regular: string[] | null;
  calendar: string | null;      // calendar events that day as text, or null if it couldn't be read
  calendarProblem?: string;     // why the calendar couldn't be read (permission, error)
};

export function whoIsWorkingBrief(s: ShiftSources): string {
  const list = (names: string[] | null) => (names && names.length ? names.join(', ') : null);
  const lines = [
    `Everything on file for who works on ${s.date}. All of it has already been checked, including the calendar; use all of it in ONE complete answer.`,
    `1. Saved shift lineup for ${s.date}: ${list(s.lineup) ?? 'none saved for that date'}.`,
    `2. Work roster entries for ${s.date}: ${s.scheduled.length ? '\n' + s.scheduled.join('\n') + (s.scheduledMore ? '\n(more roster entries exist for this date)' : '') : 'none'}.`,
    `3. Regular shift crew (applies unless something dated says otherwise): ${list(s.regular) ?? 'not saved'}.`,
    `4. Calendar events on ${s.date}: ${s.calendar ?? `could not be read${s.calendarProblem ? ` (${s.calendarProblem})` : ''}`}.`,
    'How to answer: give the full list of who is working. Start from the dated lineup or roster if there is one, otherwise the regular crew. Then apply the calendar: anyone off, on leave, sick, at training or swapped out is NOT working; anyone added, covering, on overtime or swapped in IS working. Name the change and its source in a few words. If a source was empty, don’t dwell on it. If the calendar couldn’t be read, say so in one sentence. Don’t ask whether to check the calendar; it is already included above.',
  ];
  return lines.join('\n');
}
