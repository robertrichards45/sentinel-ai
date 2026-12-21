import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDirectory, setDirectoryAddress, resolveDestination } from '../src/commsDirectoryCore';

test('commsDirectoryCore resolves aliases and blocks official docs to personal email', () => {
  let dir = emptyDirectory();
  dir = setDirectoryAddress(dir, 'personal', 'user.personal@example.com');
  dir = setDirectoryAddress(dir, 'work', 'user.work@example.mil');
  dir = { ...dir, defaultDestination: 'personal' };

  // Personal doc -> default personal email works
  const r1 = resolveDestination(dir, 'Email me the grocery list', 'personal');
  assert.equal(r1.status, 'resolved');
  assert.equal(r1.address, 'user.personal@example.com');

  // Official doc -> default personal email is blocked
  const r2 = resolveDestination(dir, 'Email me the completed form', 'official');
  assert.equal(r2.status, 'blocked_classification');

  // Explicit work email -> resolves cleanly for official doc
  const r3 = resolveDestination(dir, 'Email that to my work email', 'official');
  assert.equal(r3.status, 'resolved');
  assert.equal(r3.address, 'user.work@example.mil');

  // Explicit personal email for operational doc -> blocked
  const r4 = resolveDestination(dir, 'Send this to my personal email', 'operational');
  assert.equal(r4.status, 'blocked_classification');
});
