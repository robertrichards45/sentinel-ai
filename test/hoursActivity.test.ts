import test from 'node:test';
import assert from 'node:assert/strict';
import { balances, kindOf, overtimeBetween, summary, type HourEntry } from '../src/hoursCore';
import { activityEntry, addEntry, byDay } from '../src/activityCore';

test('leave and overtime: balances recompute from the ledger, latest stub "set" wins', () => {
  const e: HourEntry[] = [
    { id: '1', date: '2027-01-01', kind: 'annual', hours: 80, op: 'set' },
    { id: '2', date: '2027-01-05', kind: 'annual', hours: 10, op: 'use' },
    { id: '3', date: '2027-01-06', kind: 'annual', hours: 4.62, op: 'earn' },
    { id: '4', date: '2027-01-07', kind: 'overtime', hours: 6, op: 'earn' },
    { id: '5', date: '2027-02-02', kind: 'overtime', hours: 3, op: 'earn' },
  ];
  assert.equal(balances(e).annual, 74.62);
  assert.equal(overtimeBetween(e, '2027-01-01', '2027-01-31'), 6);
  assert.match(summary(e, '2027-01'), /Annual 74.62 h.*Overtime this month: 6 h/);
  assert.equal(kindOf('I worked 4 hours OT'), 'overtime'); assert.equal(kindOf('took a vacation day'), 'annual'); assert.equal(kindOf('lunch'), null);
});
test('activity log: outcomes, labels, grouping by day', () => {
  assert.equal(activityEntry('event', 'Added Range on Monday.').outcome, 'done');
  assert.equal(activityEntry('email_send', 'Email cancelled.').outcome, 'declined');
  assert.equal(activityEntry('pc_file', "I couldn't reach your PC right now.").outcome, 'failed');
  assert.equal(activityEntry('weather', 'Sunny').outcome, 'info');
  assert.match(activityEntry('event', 'Added X').summary, /^Calendar event: Added X/);
  const now = new Date(2027, 0, 5, 12).getTime();
  let list = addEntry([], activityEntry('note', 'a', now - 86400000));
  list = addEntry(list, activityEntry('note', 'b', now));
  assert.deepEqual(byDay(list, now).map((g) => [g.day, g.items.length]), [['Today', 1], ['Yesterday', 1]]);
});
