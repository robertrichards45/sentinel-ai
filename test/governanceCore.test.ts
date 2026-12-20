import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultGovernanceState,
  evaluateActionPolicy,
  enqueueApproval,
  resolveApproval,
  redactSecrets,
} from '../src/governanceCore';

test('autonomy levels and mandatory critical safeguard work as specified', () => {
  const s = defaultGovernanceState();

  // Level 1 Advisory: read-only allowed, execution blocked
  const l1 = { ...s, autonomy: 1 as const };
  assert.equal(evaluateActionPolicy(l1, { capability: 'files', impact: 'low', isReadOnly: true }).decision, 'allow');
  assert.equal(evaluateActionPolicy(l1, { capability: 'files', impact: 'low', isReadOnly: false }).decision, 'block');

  // Level 3 Trusted: low allowed, medium requires approval
  assert.equal(evaluateActionPolicy(s, { capability: 'files', impact: 'low' }).decision, 'allow');
  assert.equal(evaluateActionPolicy(s, { capability: 'files', impact: 'medium' }).decision, 'require_approval');

  // Level 5 Executive: critical ALWAYS requires approval
  const l5 = { ...s, autonomy: 5 as const };
  assert.equal(evaluateActionPolicy(l5, { capability: 'files', impact: 'medium' }).decision, 'allow');
  assert.equal(evaluateActionPolicy(l5, { capability: 'files', impact: 'critical' }).decision, 'require_approval');
});

test('sensitive app exclusions and privacy modes block actions', () => {
  const s = defaultGovernanceState();
  assert.equal(evaluateActionPolicy(s, { capability: 'screen', impact: 'low', app: '1Password' }).decision, 'block');
  assert.equal(evaluateActionPolicy({ ...s, privacy: { ...s.privacy, fullPrivacy: true } }, { capability: 'calendar', impact: 'low' }).decision, 'block');
  assert.equal(evaluateActionPolicy({ ...s, privacy: { ...s.privacy, micDisabled: true } }, { capability: 'mic', impact: 'low' }).decision, 'block');
});

test('approval center lifecycle handles expiry, recurring policy, and audit redaction', () => {
  let s = defaultGovernanceState();
  const t0 = 1_700_000_000_000;
  const { state: s1, item } = enqueueApproval(s, {
    action: 'Send email with Bearer secret_token_1234567890',
    reason: 'Follow-up requested',
    app: 'Gmail',
    expectedResult: 'Draft sent',
    consequences: 'External email delivered',
    estimatedCostUsd: 0.002,
    taskId: 't1',
    capability: 'email',
    impact: 'medium',
    alternatives: ['Save as draft'],
    ttlMs: 30_000,
  }, t0);
  s = s1;
  assert.equal(item.status, 'pending');

  // Approve as recurring policy
  const res = resolveApproval(s, item.id, 'approved_policy', t0 + 5_000);
  assert.equal(res.item?.status, 'approved_policy');
  assert.ok(res.state.recurringPolicies.includes('email:gmail'));
  assert.equal(res.state.audit.length, 1);
  assert.ok(!res.state.audit[0].action.includes('secret_token_1234567890'));
  assert.ok(res.state.audit[0].action.includes('[REDACTED]'));

  // Now medium email on Gmail is auto-allowed by recurring policy
  assert.equal(evaluateActionPolicy(res.state, { capability: 'email', impact: 'medium', app: 'Gmail' }).decision, 'allow');

  // Expired approval cannot be resolved
  const { state: s2, item: expItem } = enqueueApproval(res.state, {
    action: 'Delete file',
    reason: 'Cleanup',
    app: 'Explorer',
    expectedResult: 'Deleted',
    consequences: 'Permanent removal',
    estimatedCostUsd: null,
    taskId: null,
    capability: 'files',
    impact: 'high',
    alternatives: ['Move to Recycle Bin'],
    ttlMs: 15_000,
  }, t0);
  const late = resolveApproval(s2, expItem.id, 'approved_once', t0 + 20_000);
  assert.equal(late.item, null);
  assert.equal(redactSecrets('sk-1234567890abcdefghij'), '[REDACTED]');
});
