import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRule, describeRule, specFrom } from '../src/recurrenceCore';

const start = new Date(2027, 0, 15, 9, 0); // Fri Jan 15 2027
test('every N units, including every 3 and 6 months', () => {
  assert.deepEqual(buildRule({ unit: 'month', every: 3 }, start), { frequency: 'monthly', interval: 3 });
  assert.equal(describeRule(buildRule({ unit: 'month', every: 6 }, start)), 'every 6 months');
  assert.equal(describeRule(buildRule({ unit: 'week', every: 2 }, start)), 'every other week');
  assert.equal(describeRule(buildRule({ unit: 'day', every: 10, count: 5 }, start)), 'every 10 days, 5 times');
});
test('weekdays, nth weekday, day of month, end date', () => {
  assert.equal(describeRule(buildRule({ unit: 'week', weekdays: ['mon', 'wed', 'fri'] }, start)), 'every week on Monday, Wednesday, Friday');
  assert.equal(describeRule(buildRule({ unit: 'week', weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] }, start)), 'every week on weekdays');
  assert.equal(describeRule(buildRule({ unit: 'month', weekdays: ['tue'], nth: 2 }, start)), 'every month on the 2nd Tuesday');
  assert.equal(describeRule(buildRule({ unit: 'month', weekdays: ['fri'], nth: -1 }, start)), 'every month on the last Friday');
  assert.equal(describeRule(buildRule({ unit: 'month', monthDay: -1 }, start)), 'every month on the last day');
  assert.deepEqual(buildRule({ unit: 'year', monthDay: 15 }, start).monthsOfTheYear, [1]);
  assert.match(describeRule(buildRule({ unit: 'month', monthDay: 15, until: '2027-06-30' }, start)), /^every month on the 15th until Jun 30, 2027$/);
});
test('bad input is refused with a reason', () => {
  assert.throws(() => buildRule({ unit: 'week', every: 0 }, start));
  assert.throws(() => buildRule({ unit: 'day', weekdays: ['mon'] }, start));
  assert.throws(() => buildRule({ unit: 'week', weekdays: ['funday'] }, start));
  assert.throws(() => buildRule({ unit: 'month', until: '2026-01-01' }, start));
});
test('model fields: shorthand words and detailed fields', () => {
  assert.deepEqual(specFrom({ repeat: 'quarterly' }), { unit: 'month', every: 3 });
  assert.deepEqual(specFrom({ repeatUnit: 'months', repeatEvery: '6', repeatUntil: '2028-01-01' }), { unit: 'month', every: 6, until: '2028-01-01' });
  assert.deepEqual(specFrom({ repeat: 'weekly', repeatWeekdays: ['tue', 'thu'], repeatCount: 8 }), { unit: 'week', every: undefined, weekdays: ['tue', 'thu'], count: 8 });
  assert.equal(specFrom({}), null);
});
