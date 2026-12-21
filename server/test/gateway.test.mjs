import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { desktopDiagnostics, gatewayCaller, handleGateway, recordDiag } from '../src/gateway.mjs';

test('gateway authenticates SHA-256 DIAG_READ_KEYS in constant time and serves read-only diagnostics', () => {
  const secret = 'test-claude-diagnostics-key-123456';
  const hash = createHash('sha256').update(secret).digest('hex');
  const prev = process.env.DIAG_READ_KEYS;
  process.env.DIAG_READ_KEYS = JSON.stringify({ claude: hash });
  try {
    assert.equal(gatewayCaller(`Bearer ${secret}`), 'claude');
    assert.equal(gatewayCaller('Bearer wrong-key-12345678901234567890'), null);

    recordDiag('inst1234', { t: Date.now(), k: 'ai-error', d: { code: 500 } });
    let status = 0;
    let payload = null;
    const handled = handleGateway(
      { method: 'GET', headers: { authorization: `Bearer ${secret}`, host: 'alice.test' } },
      new URL('https://alice.test/v1/diagnostics/summary?hours=24'),
      (code, data) => { status = code; payload = data; },
    );
    assert.equal(handled, true);
    assert.equal(status, 200);
    assert.ok(payload.total >= 1);
    assert.ok(payload.problems['ai-error'] >= 1);
  } finally {
    if (prev === undefined) delete process.env.DIAG_READ_KEYS;
    else process.env.DIAG_READ_KEYS = prev;
  }
});

test('paired desktop diagnostics are read-only and scoped to one install', () => {
  const now = Date.now();
  recordDiag('phone123', { t: now, k: 'live-error', d: { code: 1005 } });
  recordDiag('other999', { t: now, k: 'js-error', d: { fatal: true } });
  const result = desktopDiagnostics('phone123', 24, 10);
  assert.equal(result.total, 1);
  assert.equal(result.entries[0].k, 'live-error');
  assert.equal(result.entries[0].d.code, 1005);
});
