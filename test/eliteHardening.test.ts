import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeSleepIntervalsMs } from '../src/healthCore';
import { actionRiskTier, requiresConfirmation } from '../src/actionPolicyCore';
import {
  EMPTY,
  addFact,
  forget,
  upsertSyncedFact,
  applyRemoteFactTombstone,
} from '../src/memoryCore';
import { createFormDraft, setFieldAnswer, clearFormField } from '../src/formsCore';

test('mergeSleepIntervalsMs deduplicates overlapping watch + phone HealthKit sleep intervals and ignores inBed/awake', () => {
  const h = 3600_000;
  // Two devices reporting overlapping asleep stages: [0..4h] (Core=3), [1..6h] (Deep=4),
  // plus a separate [7..8h] REM=5 nap, plus inBed=0 [0..9h] and awake=2 [6..7h] which must be excluded.
  // Expected asleep time = 6h + 1h = 7h.
  const total = mergeSleepIntervalsMs([
    { startDate: 0, endDate: 9 * h, value: 0 }, // inBed (excluded)
    { startDate: 0, endDate: 4 * h, value: 3 }, // asleepCore
    { startDate: 1 * h, endDate: 6 * h, value: 4 }, // asleepDeep (overlaps)
    { startDate: 6 * h, endDate: 7 * h, value: 2 }, // awake (excluded)
    { startDate: 7 * h, endDate: 8 * h, value: 5 }, // asleepREM
    { startDate: 2 * h, endDate: 2 * h, value: 1 }, // zero-length ignored
    { startDate: 9 * h, endDate: 5 * h, value: 1 }, // reversed ignored
  ]);
  assert.equal(total, 7 * h);
  assert.equal(mergeSleepIntervalsMs([]), 0);
});

test('actionPolicyCore classifies high-risk & permanent actions for confirmation', () => {
  assert.equal(actionRiskTier('text'), 'write_external');
  assert.equal(actionRiskTier('call_911'), 'emergency');
  assert.equal(actionRiskTier('calendar_remove'), 'destructive');
  assert.equal(actionRiskTier('pc_do'), 'remote_pc');
  assert.equal(actionRiskTier('weather'), 'read');

  // Always requires confirmation regardless of confirmActionsSetting
  assert.equal(requiresConfirmation('Call 911', false, 'call_911'), true);
  assert.equal(requiresConfirmation('Remove shift', false, 'calendar_remove'), true);
  assert.equal(requiresConfirmation('Run PC task', false, 'pc_do'), true);
  assert.equal(requiresConfirmation('Restore Alice backup', false), true);

  // External writes respect confirmActionsSetting
  assert.equal(requiresConfirmation('Send text to Sam', false, 'text'), false);
  assert.equal(requiresConfirmation('Send text to Sam', true, 'text'), true);

  // Pure reads never require confirmation
  assert.equal(requiresConfirmation('Check weather', true, 'weather'), false);
});

test('memoryCore bidirectional sync preserves canonical IDs and propagates tombstones', () => {
  let state = EMPTY;
  state = upsertSyncedFact(state, 'fact-remote-1', 'Prefers dark roast coffee', 1000, 'user');
  assert.equal(state.facts.length, 1);
  assert.equal(state.facts[0].id, 'fact-remote-1');

  // Updating the same remote ID with a newer timestamp updates text in place
  state = upsertSyncedFact(state, 'fact-remote-1', 'Prefers espresso', 2000, 'user');
  assert.equal(state.facts.length, 1);
  assert.equal(state.facts[0].text, 'Prefers espresso');

  // Older timestamp does not overwrite newer fact
  state = upsertSyncedFact(state, 'fact-remote-1', 'Stale text', 1500, 'user');
  assert.equal(state.facts[0].text, 'Prefers espresso');

  // Remote tombstone deletes the fact and prevents stale resurrection
  state = applyRemoteFactTombstone(state, 'fact-remote-1', 3000);
  assert.equal(state.facts.length, 0);
  assert.equal(state.deletedFacts?.length, 1);
  state = upsertSyncedFact(state, 'fact-remote-1', 'Resurrected stale', 2500, 'user');
  assert.equal(state.facts.length, 0);

  // Local forget records a tombstone
  state = addFact(state, 'Temp reminder note', 4000, 'user');
  const fId = state.facts[0].id;
  const { state: afterForget, removed } = forget(state, 'Temp reminder');
  assert.equal(removed, 1);
  assert.ok(afterForget.deletedFacts?.some((d) => d.id === fId));
});

test('clearFormField resets a previously answered field back to empty', () => {
  const tpl = {
    id: 'tpl-1',
    title: 'Test Form',
    category: 'general' as const,
    sourceFormat: 'custom' as const,
    originalFileName: 'test.pdf',
    version: 1,
    fields: [{ id: 'notes', label: 'Notes', type: 'text' as const, required: false }],
    createdAt: 1,
    updatedAt: 1,
  };
  let draft = createFormDraft(tpl, {}, 10);
  draft = setFieldAnswer(draft, tpl, 'notes', 'Hello', 'manual', 20);
  assert.equal(draft.values.notes.state, 'answered');
  draft = clearFormField(draft, 'notes', 30);
  assert.equal(draft.values.notes.state, 'empty');
  assert.equal(draft.values.notes.value, null);
});
