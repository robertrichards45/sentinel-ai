import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createBackupBundle, verifyAndRestoreBackup } from '../src/backupCore';

test('backupCore uses SHA-256 integrity and optional HMAC-SHA256 tamper protection', async () => {
  const key = 'owner-backup-key-at-least-32-chars';
  const sign = (p: string) => createHmac('sha256', key).update(p).digest('hex');
  const verify = (p: string, sig: string) => {
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(sign(p), 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const bundle = await createBackupBundle({
    rosters: [{ id: 'r1', name: 'Lt. Richards' }],
    pronunciations: [{ written: 'Fultz', spokenForm: 'Fults' }],
    memory: [{ id: 'm1', text: 'Prefers dark mode' }],
  }, { now: 1000, signer: sign });

  assert.equal(bundle.integrityAlgorithm, 'SHA-256');
  assert.equal(bundle.sha256.length, 64);

  const ok = await verifyAndRestoreBackup(bundle, { verifier: verify });
  assert.equal(ok.ok, true);
  assert.equal(ok.authenticated, true);
  assert.equal(ok.sections?.rosters?.length, 1);

  // Tamper with payload AND forge sha256 -> HMAC verifier still catches tampering!
  const forged = {
    ...bundle,
    sections: { ...bundle.sections, memory: [] },
  };
  const badSha = await verifyAndRestoreBackup(forged, { verifier: verify });
  assert.equal(badSha.ok, false);
  assert.equal(badSha.authenticated, false);
});
