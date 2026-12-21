import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSyncedFacts, activeFactsOnly } from '../src/syncMergeCore';

test('syncMergeCore deduplicates identical facts and honors tombstone deletions across devices', () => {
  const phoneFacts = [
    { id: 'f1', text: 'Prefers 24-hour time', updatedAt: 100 },
    { id: 'f2', text: 'Old fact', updatedAt: 100, deletedAt: 250 },
  ];
  const desktopFacts = [
    { id: 'f1-dup', text: 'prefers 24-hour time', updatedAt: 200 },
    { id: 'f2', text: 'Old fact', updatedAt: 150 }, // older than tombstone on phone
    { id: 'f3', text: 'Works at MCLB Albany', updatedAt: 300 },
  ];

  const merged = mergeSyncedFacts(phoneFacts, desktopFacts);
  const active = activeFactsOnly(merged);
  assert.equal(active.length, 2);
  assert.ok(active.some((f) => f.id === 'f1-dup'));
  assert.ok(active.some((f) => f.id === 'f3'));
  assert.ok(!active.some((f) => f.id === 'f2'));
});
