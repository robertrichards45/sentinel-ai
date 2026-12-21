import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { soundsUnfinished } from '../src/liveCore';
import { checkedCalendarChange, seriesWeekdayShift } from '../src/calendarEventCore';
import { buildRule, describeRule } from '../src/recurrenceCore';

// Report RMXWTRBW1NR0: Alice answered during a mid-sentence pause and cut Robert off.
test('a pause after an unfinished sentence is not the end of the turn', () => {
  for (const t of ['Move my range day to, um', 'and then the', 'I need you to check my calendar and', 'Can you change the meeting so', 'Put it on the…', 'Tell Smith that -', 'Schedule it for.'])
    assert.equal(soundsUnfinished(t), true, t);
  for (const t of ['What is on my calendar tomorrow?', 'Move it to Thursday.', 'Thanks', 'Stop', '', 'Is it on the?'])
    assert.equal(soundsUnfinished(t), false, t);
});

test('live session holds unfinished turns and answers them after the wait', () => {
  const src = readFileSync(new URL('../src/live.ts', import.meta.url), 'utf8');
  assert.match(src, /soundsUnfinished\(said\)/);
  assert.match(src, /holdTurn\(said, UNFINISHED_HOLD_MS, id\)/);
  assert.match(src, /speech_started':\n\s*\/\/[^\n]*\n\s*if \(this\.heldTurn\) this\.holdTurn/);
});

// Report RMXWTRBW1NR0: "change my weekly training to Thursdays" was refused with "open Manage calendar".
test('calendar_update accepts a series flag and a new repeat pattern', () => {
  const c = checkedCalendarChange({ repeatUnit: 'week', repeatWeekdays: ['thu'] });
  assert.deepEqual(c?.repeatSpec, { unit: 'week', every: undefined, weekdays: ['thu'] });
  assert.equal(c?.series, true);
  assert.equal(checkedCalendarChange({ series: true, start: '2026-12-24T09:00:00-05:00' })?.series, true);
  assert.equal(checkedCalendarChange({ series: 'yes', start: '2026-12-24T09:00:00-05:00' }), null);
  assert.equal(checkedCalendarChange({ series: true }), null); // nothing to change
  assert.equal(checkedCalendarChange({ repeat: 'biweekly' })?.repeatSpec?.every, 2);
});

test('a weekly series moves to its new weekday, keeping the time', () => {
  const tue = new Date(2026, 11, 22, 9, 30); // Tue Dec 22 2026
  assert.equal(seriesWeekdayShift(tue, { unit: 'week', weekdays: ['thu'] }), 2);
  assert.equal(seriesWeekdayShift(tue, { unit: 'week', weekdays: ['mon'] }), 6);
  assert.equal(seriesWeekdayShift(tue, { unit: 'week', weekdays: ['tue', 'fri'] }), 0);
  assert.equal(seriesWeekdayShift(tue, { unit: 'week', weekdays: ['fri', 'wed'] }), 1);
  assert.equal(seriesWeekdayShift(tue, { unit: 'week', every: 2 }), 0);
  assert.equal(seriesWeekdayShift(tue, { unit: 'month', weekdays: ['thu'], nth: 2 }), 0);
  assert.equal(describeRule(buildRule({ unit: 'week', every: 2, weekdays: ['thu'] }, new Date(2026, 11, 24, 9, 30))), 'every other week on Thursday');
});

test('repeating events are no longer sent to Manage calendar for edits', () => {
  const src = readFileSync(new URL('../src/calendarEvents.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /to change a repeating event or an exception/);
  assert.match(src, /getOccurrenceSync\(\{ futureEvents: wholeSeries/);
});
