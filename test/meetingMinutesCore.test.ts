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
