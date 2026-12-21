import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftRows, validProposals, initials } from '../src/shiftViewCore';

const e = (id: number, person: string, role: string, assignment = '') => ({ id, revision: 1, kind: 'work' as const, roster: 'B Watch', date: '2027-01-04', person, role, assignment });
test('roster rows merge sources, mark leave from the calendar, and sort sensibly', () => {
  const rows = shiftRows([e(1, 'Sgt Lee', 'Supervisor', 'Desk'), e(2, 'Ana Cruz', 'Patrol', 'Zone 2')], ['Ana Cruz', 'Tom Hall'], ['Someone Else'], ['Hall annual leave']);
  assert.deepEqual(rows.map((r) => [r.person, r.source, !!r.onLeave]), [['Ana Cruz', 'roster', false], ['Sgt Lee', 'roster', false], ['Tom Hall', 'lineup', true]]);
  assert.equal(shiftRows([], null, ['A B'], []).length, 1, 'regular crew shows only when nothing else is saved');
  assert.equal(initials('ana maria cruz'), 'AM');
});
test('Alice proposals are validated against the roster', () => {
  const rows = shiftRows([e(1, 'Sgt Lee', 'Supervisor')], null, null);
  assert.deepEqual(validProposals([{ op: 'update', person: 'sgt lee', role: 'Watch Commander' }, { op: 'remove', person: 'Nobody' }, { op: 'add', person: 'Sgt Lee' }, { op: 'add', person: 'New Guy', role: 'Patrol' }, { op: 'fly', person: 'X' }], rows),
    [{ op: 'update', person: 'sgt lee', role: 'Watch Commander' }, { op: 'add', person: 'New Guy', role: 'Patrol' }]);
});
