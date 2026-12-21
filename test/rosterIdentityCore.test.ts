import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMANENT_ROSTER_HEADING,
  createShiftRosterState,
  setRotation,
  resolvePersonnelByName,
  addOrUpdateAlias,
  assignForDate,
  rosterForDate,
} from '../src/rosterIdentityCore';

test('rosterIdentityCore preserves Lieutenant Richards heading, Fultz spelling, and daily vs permanent edits', () => {
  let st = createShiftRosterState();
  st = {
    ...st,
    personnel: [
      {
        id: 'p-fultz', firstName: 'A.', lastName: 'Fultz', rank: 'Sgt.',
        spokenAliases: ['False'], permanentMember: true, defaultAssignment: 'patrol',
        createdAt: 1000, updatedAt: 1000,
      },
    ],
  };

  // Rotation change never changes permanent heading
  st = setRotation(st, 'night');
  assert.deepEqual(st.heading, PERMANENT_ROSTER_HEADING);
  assert.ok(!st.heading.join(' ').includes('Night Watch'));

  // Spoken alias "False" resolves to authoritative "Fultz"
  const found = resolvePersonnelByName(st, 'False');
  assert.equal(found?.lastName, 'Fultz');

  // Add another pronunciation alias
  st = addOrUpdateAlias(st, 'p-fultz', 'Foltz', 'FULTS', 2000);
  assert.equal(resolvePersonnelByName(st, 'Foltz')?.id, 'p-fultz');

  // Temporary today assignment does not alter permanent default
  st = assignForDate(st, '2026-12-20', 'p-fultz', 'desk', false, 3000);
  assert.equal(rosterForDate(st, '2026-12-20')[0].assignment, 'desk');
  assert.equal(rosterForDate(st, '2026-12-20')[0].temporaryToday, true);
  assert.equal(rosterForDate(st, '2026-12-21')[0].assignment, 'patrol');
  assert.equal(rosterForDate(st, '2026-12-21')[0].temporaryToday, false);
});
