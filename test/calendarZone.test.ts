import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventZoneNote, phoneZoneLine } from '../src/calendarEventCore';

const july = new Date('2026-07-01T16:00:00Z'), jan = new Date('2026-01-15T16:00:00Z');

test('an event set in another zone shows its original time', () => {
  assert.equal(eventZoneNote('America/Los_Angeles', 'America/New_York', july, false), ' (set for 9:00 AM PDT)');
  assert.equal(eventZoneNote('America/Los_Angeles', 'America/New_York', jan, false), ' (set for 8:00 AM PST)');
});

test('no note for the same zone, all-day events, missing zones or bad dates', () => {
  assert.equal(eventZoneNote('America/New_York', 'America/New_York', july, false), '');
  assert.equal(eventZoneNote('America/Los_Angeles', 'America/New_York', july, true), '');
  assert.equal(eventZoneNote(null, 'America/New_York', july, false), '');
  assert.equal(eventZoneNote('America/Los_Angeles', null, july, false), '');
  assert.equal(eventZoneNote('America/Los_Angeles', 'America/New_York', new Date('x'), false), '');
  assert.equal(eventZoneNote('Not/AZone', 'America/New_York', july, false), '');
});

test('zones with the same clock at that moment need no note', () => {
  assert.equal(eventZoneNote('America/Detroit', 'America/New_York', july, false), '');
});

test('zone line names the phone zone', () => {
  assert.match(phoneZoneLine('America/New_York'), /America\/New_York/);
  assert.match(phoneZoneLine(null), /phone's time zone/);
});
