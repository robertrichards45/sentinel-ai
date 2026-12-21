import test from 'node:test';
import assert from 'node:assert/strict';
import { filterSubstantiveSegments, formatMeetingExport, type MeetingMinutesRecord } from '../src/meetingMinutesCore';

test('meetingMinutesCore filters banter while preserving safety/decisions and exports multiple formats', () => {
  const segs = [
    { index: 2, timestamp: '00:05', text: 'Safety concern: gate lock failed during night patrol, assign repair by Friday.' },
    { index: 1, timestamp: '00:01', text: 'Hey good morning lol' },
    { index: 3, timestamp: '00:08', text: 'haha yeah' },
  ];
  const kept = filterSubstantiveSegments(segs);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].index, 2);

  const rec: MeetingMinutesRecord = {
    id: 'm1', title: 'Watch Briefing', date: '2026-12-20', startTime: '06:00', endTime: '06:30',
    participants: ['Lt. Richards', 'Sgt. Fultz'],
    executiveSummary: 'Reviewed gate safety concern and patrol assignments.',
    decisions: ['Repair gate lock immediately'],
    discussions: [{ topic: 'Gate Security', points: ['Gate 2 lock failed.'], timestamp: '00:05' }],
    actionItems: [{ id: 'a1', description: 'Submit gate work order', owner: 'Sgt. Fultz', deadline: '2026-12-21', completed: false }],
    unresolved: ['Backup key count'],
    incompleteSegments: [4],
  };

  const md = formatMeetingExport(rec, 'formal_minutes', 'markdown');
  assert.ok(md.includes('WARNING: Missing or incomplete recording segments: 4'));
  assert.ok(md.includes('Repair gate lock immediately'));

  const csv = formatMeetingExport(rec, 'action_report', 'csv');
  assert.ok(csv.includes('"Submit gate work order","Sgt. Fultz","2026-12-21"'));
});

import { timestampedTranscript, parseMinutes, minutesText, searchMeetings, clock } from '../src/meetingCore';
test('meeting segments, structured minutes and search', () => {
  assert.equal(clock(65000), '1:05'); assert.equal(clock(3725000), '1:02:05');
  const t = timestampedTranscript([{ sequence: 1, atMs: 120000, text: 'Range moves to Friday.', status: 'ok' }, { sequence: 0, atMs: 0, text: 'Start.', status: 'ok', speaker: 'Sgt Lee' }, { sequence: 2, atMs: 240000, text: '', status: 'failed' }]);
  assert.equal(t, '[0:00] Sgt Lee: Start.\n[2:00] Range moves to Friday.\n[4:00] [Transcription unavailable]');
  const m = parseMinutes('Here: {"summary":"Range week moved.","decisions":["Range on Friday"],"actionItems":[{"task":"Book lanes","owner":"Smith","due":"Jan 6"},{"task":""}],"unresolved":[]}');
  assert.ok(m); assert.equal(m!.actionItems.length, 1); assert.match(minutesText('Ops', m!), /Book lanes — Smith \(due Jan 6\)/);
  assert.equal(parseMinutes('no json'), null);
  const list = [{ id: 'a', title: 'Ops', started: 1, transcript: 'rifle range friday' }, { id: 'b', title: 'Budget', started: 2, transcript: 'overtime' }];
  assert.deepEqual(searchMeetings(list, 'range').map((x) => x.id), ['a']);
  assert.deepEqual(searchMeetings(list, '').map((x) => x.id), ['b', 'a']);
});
