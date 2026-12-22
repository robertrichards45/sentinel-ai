import test from 'node:test';
import assert from 'node:assert/strict';
import { planHeadsUps, weatherNote } from '../src/arrivalAlertsCore';

test('heads-ups: leave-by with drive time and weather, and the evening before early or important events', () => {
  const now = new Date(2026, 11, 22, 18, 0).getTime();
  const range = new Date(2026, 11, 23, 7, 30).getTime();
  const lunch = new Date(2026, 11, 23, 12, 0).getTime();
  const plan = planHeadsUps([
    { id: 'r', title: 'Range Day', start: range, location: 'Range 4' },
    { id: 'l', title: 'Lunch with Sam', start: lunch },
    { id: 'p', title: 'Past', start: now - 1000 },
  ], { r: 25 }, { r: { rainChance: 70 } }, now);
  assert.deepEqual(plan.map((h) => h.key.split(':')[0]), ['eve', 'leave']);
  const leave = plan.find((h) => h.key.startsWith('leave'))!;
  assert.equal(leave.at, range - 35 * 60000);
  assert.match(leave.title, /Leave by 6:55 AM for Range Day/);
  assert.match(leave.body, /About 25 min drive.*Rain is likely \(70%\)/);
  const eve = plan.find((h) => h.key.startsWith('eve'))!;
  assert.equal(new Date(eve.at).getHours(), 20);
  assert.match(eve.body, /7:30 AM at Range 4/);
});

test('weather only speaks up when it changes what you do', () => {
  assert.equal(weatherNote({ rainChance: 20, tempF: 60 }), '');
  assert.match(weatherNote({ tempF: 20 }), /dress warm/);
  assert.match(weatherNote({ snow: true }), /Snow/);
});
