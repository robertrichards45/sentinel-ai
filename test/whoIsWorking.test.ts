import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whoIsWorkingBrief } from '../src/whoIsWorkingCore';

const base = { date: '2026-12-18', lineup: null, scheduled: [], scheduledMore: false, regular: ['Ann', 'Bo', 'Cy'], calendar: 'Friday, December 18, 2026 (all day): Bo vacation. Checked 2 calendars on this phone: Work, Home.' };

test('the calendar is always part of the answer, next to the crew', () => {
  const b = whoIsWorkingBrief(base);
  assert.match(b, /Regular shift crew.*Ann, Bo, Cy/);
  assert.match(b, /Calendar events on 2026-12-18: Friday.*Bo vacation/);
  assert.match(b, /already been checked, including the calendar/);
  assert.match(b, /off, on leave, sick.*NOT working/);
});

test('a dated lineup and roster entries are both included', () => {
  const b = whoIsWorkingBrief({ ...base, lineup: ['Dee', 'Ed'], scheduled: ['Fay, day shift', 'Gus, nights'], scheduledMore: true });
  assert.match(b, /Saved shift lineup for 2026-12-18: Dee, Ed/);
  assert.match(b, /Fay, day shift\nGus, nights\n\(more roster entries/);
});

test('an unreadable calendar is said once, not hidden', () => {
  const b = whoIsWorkingBrief({ ...base, calendar: null, calendarProblem: 'Calendar access is needed.' });
  assert.match(b, /could not be read \(Calendar access is needed\.\)/);
  assert.match(b, /If the calendar couldn’t be read, say so/);
});
