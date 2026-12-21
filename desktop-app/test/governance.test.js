const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGovernance, redact } = require('../src/governance');

test('desktop governance persists autonomy, permissions, approvals, and redacted audit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-gov-'));
  const file = path.join(dir, 'gov.json');
  const g1 = createGovernance(file);
  assert.equal(g1.evaluate({ capability: 'screen', impact: 'low', app: '1Password' }).decision, 'block');
  assert.equal(g1.evaluate({ capability: 'control', impact: 'critical', app: 'Explorer' }).decision, 'require_approval');

  const apr = g1.enqueueApproval({ action: 'Run script with sk-1234567890abcdefghij', reason: 'Fix', app: 'Terminal', capability: 'devtools', impact: 'high' });
  const resolved = g1.resolveApproval(apr.id, 'approved_once');
  assert.equal(resolved.status, 'approved_once');
  g1.update({ autonomy: 4 });

  // Reload from disk
  const g2 = createGovernance(file);
  const snap = g2.snapshot();
  assert.equal(snap.autonomy, 4);
  assert.equal(snap.audit.length, 1);
  assert.ok(!snap.audit[0].action.includes('sk-1234567890abcdefghij'));
  assert.equal(redact('dsk.abc123456789012345.xyz'), '[REDACTED]');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('policy v2: executive autonomy and every capability on; old saved settings are upgraded once', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { createGovernance } = require('../src/governance');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gov-')), 'g.json');
  fs.writeFileSync(f, JSON.stringify({ autonomy: 3, permissions: { finance: false, smarthome: false } }));
  const g = createGovernance(f);
  assert.equal(g.evaluate({ capability: 'finance', impact: 'high' }).decision, 'allow');
  assert.equal(g.evaluate({ capability: 'files', impact: 'critical' }).decision, 'require_approval');
});
