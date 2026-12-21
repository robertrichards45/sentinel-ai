import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyProviderFailure, createIntegrationRuntime, createTaskContinuityStore, isRetryableProviderFailure, taskSignature } from '../src/integrationCore.mjs';

test('provider failures are classified without treating bad requests as failover-safe', () => {
  assert.equal(classifyProviderFailure({ status: 429 }), 'rate_limit');
  assert.equal(classifyProviderFailure({ status: 400, message: 'Invalid image' }), 'invalid_request');
  assert.equal(classifyProviderFailure({ status: 503 }), 'server');
  assert.equal(classifyProviderFailure(Object.assign(new Error('fetch failed'), { name: 'TypeError' })), 'connection');
  assert.equal(isRetryableProviderFailure({ status: 429 }), true);
  assert.equal(isRetryableProviderFailure({ status: 401 }), false);
});

test('runtime skips a cooling provider, records failover, and keeps secrets out of health data', () => {
  let now = 1_000; const configured = new Set(['openai', 'gemini']);
  const r = createIntegrationRuntime({ providerNames: ['openai', 'gemini', 'ollama'], hasProvider: (n) => configured.has(n), now: () => now, cooldownMs: 100 });
  assert.deepEqual(r.candidates('openai'), ['openai', 'gemini']);
  r.recordFailure('openai', { status: 503, message: 'Bearer sk-secret must not appear' }, 'respond');
  assert.deepEqual(r.candidates('openai'), ['gemini']);
  r.recordFailover('openai', 'gemini', 'server', 'respond');
  assert.equal(r.history()[0].from, 'openai');
  assert.equal(JSON.stringify(r.health()).includes('sk-secret'), false);
  now += 101;
  assert.deepEqual(r.candidates('openai'), ['openai', 'gemini']);
});

test('manual provider selection is scoped to the installation and rejects unconfigured providers', () => {
  const r = createIntegrationRuntime({ providerNames: ['openai', 'gemini'], hasProvider: (n) => n === 'openai' });
  assert.equal(r.select('phone-1', 'gemini'), false);
  assert.equal(r.select('phone-1', 'openai'), true);
  assert.equal(r.selected('phone-1'), 'openai');
  assert.equal(r.selected('phone-2'), null);
});

test('task signatures are stable and bounded', () => {
  const a = taskSignature({ installId: 'i', operation: 'respond', idempotencyKey: 'k', text: 'hello' });
  assert.equal(a, taskSignature({ installId: 'i', operation: 'respond', idempotencyKey: 'k', text: 'hello' }));
  assert.match(a, /^[a-f0-9]{32}$/);
});

test('task continuity reuses completed work and blocks concurrent duplicates', () => {
  let now = 0; const tasks = createTaskContinuityStore({ now: () => now, ttlMs: 100 });
  assert.equal(tasks.begin('same-key').state, 'claimed');
  assert.equal(tasks.begin('same-key').state, 'running');
  tasks.complete('same-key', { text: 'done' });
  assert.deepEqual(tasks.begin('same-key'), { state: 'completed', response: { text: 'done' } });
  now = 101;
  assert.equal(tasks.begin('same-key').state, 'claimed');
});
