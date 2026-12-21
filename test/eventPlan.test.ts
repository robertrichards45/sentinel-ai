import test from 'node:test';
import assert from 'node:assert/strict';
import { planEventSlots, evaluateSlots, conflictReport, eventDurationMin } from '../src/eventPlanCore';
import { strictCalendarConflicts } from '../src/calendarConflictCore';

test('rifle range week 05:30-18:00 Mon-Fri becomes five daily entries', () => {
  const slots = planEventSlots({ start: '2027-01-04T05:30:00-05:00', end: '2027-01-08T18:00:00-05:00', daily: true });
  assert.equal(slots.length, 5);
  for (const s of slots) assert.equal(s.end.getTime() - s.start.getTime(), 12.5 * 3600000);
  assert.equal(slots[4].start.toISOString(), '2027-01-08T10:30:00.000Z');
});

test('one continuous multi-day entry is allowed up to 30 days (was silently cut to 60 min)', () => {
  const [s] = planEventSlots({ start: '2027-01-04T05:30:00-05:00', end: '2027-01-06T18:00:00-05:00' });
  assert.equal((s.end.getTime() - s.start.getTime()) / 60000, 60 * 60.5);
  assert.equal(eventDurationMin({ start: '2027-01-04T05:30:00-05:00', durationMin: 3 * 1440 }), 4320);
  assert.equal(eventDurationMin({ start: '2027-01-04T05:30:00-05:00', durationMin: 30 * 1440 }), 43200);
  assert.throws(() => planEventSlots({ start: '2027-01-04T05:30:00-05:00', durationMin: 31 * 1440 }));
  assert.throws(() => planEventSlots({ start: '2027-01-04T05:30:00-05:00', end: '2027-01-03T05:30:00-05:00' }));
});

test('overlapping existing items on the range do not block the assignment', () => {
  const slots = planEventSlots({ start: '2027-01-04T05:30:00-05:00', end: '2027-01-06T18:00:00-05:00', daily: true });
  const events = [
    { id: 'a', title: 'Day shift', startDate: '2027-01-04T06:00:00-05:00', endDate: '2027-01-04T18:00:00-05:00' },
    { id: 'b', title: 'Holiday', startDate: '2027-01-05T00:00:00-05:00', endDate: '2027-01-06T00:00:00-05:00', allDay: true },
    { id: 'c', title: 'Marker', startDate: '2027-01-05T09:00:00-05:00', endDate: '2027-01-05T09:00:00-05:00' },
  ];
  const evals = evaluateSlots(events, slots, 'Richards rifle range');
  assert.equal(conflictReport(evals, 'Richards rifle range'), null);
});

test('zero-length calendar items no longer fail the whole conflict check', () => {
  const s = new Date('2027-01-04T10:00:00Z'), e = new Date('2027-01-04T12:00:00Z');
  assert.equal(strictCalendarConflicts([{ startDate: s, endDate: s }], s, e, 'x').length, 0);
  assert.throws(() => strictCalendarConflicts([{ startDate: e, endDate: s }], s, e, 'x'));
});

test('a real conflict returns a structured report naming the day, the item and the options', () => {
  const slots = planEventSlots({ start: '2027-01-04T05:30:00-05:00', end: '2027-01-05T18:00:00-05:00', daily: true });
  const events = [{ id: 'd', title: 'Richards rifle range', startDate: slots[0].start, endDate: slots[0].end }];
  const r = conflictReport(evaluateSlots(events, slots, 'Richards rifle range'), 'Richards rifle range')!;
  assert.equal(r.blocked.length, 1);
  assert.equal(r.clearSlots.length, 1);
  assert.match(r.message, /already on the calendar/);
  assert.ok(r.alternatives.some((x) => /without a conflict/.test(x)));
});
