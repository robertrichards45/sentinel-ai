import test from 'node:test';
import assert from 'node:assert/strict';
import { pcHandoffs, localStamp } from '../src/pcHandoffCore';

test('PC handoffs become phone reminders, notes and events once', () => {
  const now = Date.now();
  const items = [
    { id: 'pc-a', kind: 'reminder', title: 'Call mom', due: '2026-12-22 14:00', updatedAt: now },
    { id: 'pc-b', kind: 'note', text: 'Gate code is on the fridge', updatedAt: now },
    { id: 'pc-c', kind: 'event', title: 'Range day', start: '2026-12-23 07:30', durationMin: 480, place: 'Range 4', updatedAt: now },
    { id: 'pc-d', kind: 'event', title: 'Bad date', start: 'tomorrow', updatedAt: now },
    { id: 'pc-e', kind: 'reminder', title: 'Old', updatedAt: now - 8 * 86400000 },
    { id: 'phone-x', kind: 'note', text: 'not from the PC', updatedAt: now },
    { id: 'pc-f', kind: 'note', text: 'already done', updatedAt: now },
    { id: 'pc-g', kind: 'note', text: 'deleted', updatedAt: now, deletedAt: now },
  ];
  const got = pcHandoffs(items, new Set(['pc-f']), now);
  assert.deepEqual(got.map((h) => h.id), ['pc-a', 'pc-b', 'pc-c']);
  assert.deepEqual(got[0].action, { type: 'reminder', title: 'Call mom', due: '2026-12-22T14:00:00' });
  assert.deepEqual(got[2].action, { type: 'event', title: 'Range day', start: '2026-12-23T07:30:00', durationMin: 480, place: 'Range 4' });
  assert.deepEqual(pcHandoffs('nope', new Set()), []);
});

test('local stamps accept date-only and reject impossible dates', () => {
  assert.equal(localStamp('2026-12-22'), '2026-12-22T09:00:00');
  assert.equal(localStamp('2026-02-30 10:00'), null);
  assert.equal(localStamp('2026-12-22T25:00'), null);
});
