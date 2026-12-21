import test from 'node:test';
import assert from 'node:assert/strict';
import { createRepairIntegrationRuntime } from '../src/repairIntegrationCore.mjs';

test('repair integration reports Codex authorization honestly and scopes provider choice', () => {
  const r = createRepairIntegrationRuntime({ env: { CODEX_REPAIR_ENABLED: 'false' }, now: () => 1000 });
  const before = r.snapshot('phone-1');
  assert.equal(before.selectedProvider, 'auto');
  assert.equal(before.connections.find((x) => x.provider === 'codex').connection, 'not_authorized');
  assert.equal(r.test('codex').ok, false);
  assert.equal(r.select('phone-1', 'codex'), true);
  assert.equal(r.snapshot('phone-1').selectedProvider, 'codex');
  assert.equal(r.snapshot('phone-2').selectedProvider, 'auto');
});

test('configured Codex bridge exposes only scoped permissions and no key material', () => {
  const r = createRepairIntegrationRuntime({ env: { CODEX_REPAIR_ENABLED: 'true', OPENAI_API_KEY: 'secret-value' } });
  const codex = r.snapshot('x').connections.find((x) => x.provider === 'codex');
  assert.equal(codex.connection, 'configured');
  assert.deepEqual(codex.permissions, ['approved repository only', 'read reports', 'submit repair result']);
  assert.equal(JSON.stringify(codex).includes('secret-value'), false);
});
