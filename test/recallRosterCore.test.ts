import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractRecallRosterLocal,
  reconcileRecallRoster,
  applyRecallReconciliation,
  resolveRecallContact,
  redactContactForLog,
} from '../src/recallRosterCore';

test('recallRosterCore enforces strict data minimization, reconciliation, and duplicate-name clarification', () => {
  const rawCsv = [
    'Name,Phone,SSN,DOB,Address,Email,Clearance',
    'Sgt. Fultz,229-555-0101,123-45-6789,1988-04-12,123 Oak St,fultz@example.com,Secret',
    'John Doe,229-555-4921,987-65-4321,1990-01-01,456 Pine Rd,j1@example.com,TS',
    'John Doe Jr.,229-555-8304,,,,',
  ].join('\n');

  const ext = extractRecallRosterLocal(rawCsv);
  assert.equal(ext.disposedTempInput, true);
  assert.ok(ext.droppedSensitiveFields > 0);
  assert.equal(ext.preview.length, 3);
  assert.deepEqual(Object.keys(ext.preview[0]).sort(), ['name', 'phones', 'source']);
  assert.equal(ext.preview[0].phones[0], '(229) 555-0101');

  // Reconcile into directory
  const rec1 = reconcileRecallRoster([], ext.preview, 1000);
  const dir1 = applyRecallReconciliation([], rec1, 'merge');
  assert.equal(dir1.length, 3);

  // Duplicate name handling asks with last 4 digits
  const dupRes = resolveRecallContact(dir1, 'John Doe');
  assert.equal(dupRes.status, 'ambiguous_person');
  if (dupRes.status === 'ambiguous_person') {
    assert.ok(dupRes.prompt.includes('4921'));
    assert.ok(dupRes.prompt.includes('8304'));
  }

  // Pronunciation alias resolution ("False" -> "Fultz")
  const fultzRes = resolveRecallContact(dir1, 'False', { False: 'Fultz' });
  assert.equal(fultzRes.status, 'resolved');
  if (fultzRes.status === 'resolved') {
    assert.equal(fultzRes.contact.name, 'Sgt. Fultz');
    assert.equal(fultzRes.phone, '(229) 555-0101');
  }

  // Updated roster detects changed number and removed entry
  const updatedCsv = 'Sgt. Fultz,229-555-9999\nJohn Doe,229-555-4921';
  const ext2 = extractRecallRosterLocal(updatedCsv);
  const rec2 = reconcileRecallRoster(dir1, ext2.preview, 2000);
  assert.equal(rec2.updated.length, 1);
  assert.equal(rec2.updated[0].phones[0], '(229) 555-9999');
  assert.equal(rec2.removed.length, 1);

  const log = redactContactForLog('import', dir1.length);
  assert.equal(log.redacted, true);
  assert.equal(log.contactCount, 3);
});
