import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createBackupBundle, verifyAndRestoreBackup, hmacSha256Hex } from '../src/backupCore';

test('backupCore computes RFC-2104 HMAC-SHA256, migrates v1, and rejects tampered bundles', async () => {
  const key = new TextEncoder().encode('owner-backup-key-at-least-32-chars');
  // Cross-check our pure-TS RFC-2104 HMAC-SHA256 against Node's native createHmac
  const msg = '{"hello":"world"}';
  assert.equal(await hmacSha256Hex(key, msg), createHmac('sha256', key).update(msg).digest('hex'));

  const bundle = await createBackupBundle({
    rosters: [{ id: 'r1', name: 'Lt. Richards' }],
    pronunciations: [{ written: 'Fultz', spokenForm: 'Fults' }],
    memory: [{ id: 'm1', text: 'Prefers dark mode' }],
  }, { now: 1000, hmacKey: key });

  assert.equal(bundle.integrityAlgorithm, 'SHA-256');
  assert.equal(bundle.sha256.length, 64);
  assert.equal(bundle.hmacSha256?.length, 64);

  const ok = await verifyAndRestoreBackup(bundle, { hmacKey: key });
  assert.equal(ok.ok, true);
  assert.equal(ok.authenticated, true);
  assert.equal(ok.sections?.rosters?.length, 1);

  // Tampered payload rejected
  const forged = { ...bundle, sections: { ...bundle.sections, memory: [] } };
  const badSha = await verifyAndRestoreBackup(forged, { hmacKey: key });
  assert.equal(badSha.ok, false);
  assert.equal(badSha.authenticated, false);

  // Legacy v1 migration succeeds unauthenticated when checksum matches, rejected if hmacKey required
  const v1Sections = { memory: [{ id: 'm0', text: 'Legacy' }] };
  const payload = JSON.stringify(v1Sections);
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) { h ^= payload.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  const v1 = { version: 1, createdAt: 500, checksum: (h >>> 0).toString(16).padStart(8, '0'), sections: v1Sections };

  const migrated = await verifyAndRestoreBackup(v1);
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migratedFromV1, true);
  assert.equal((await verifyAndRestoreBackup(v1, { hmacKey: key })).ok, false);
});

test('a backup from a lost phone can still be restored on a new one, but never a damaged one', async () => {
  const { createBackupBundle, verifyAndRestoreBackup } = await import('../src/backupCore');
  const oldPhone = new Uint8Array(32).fill(7), newPhone = new Uint8Array(32).fill(9);
  const bundle = await createBackupBundle({ memory: [{ facts: [{ id: 'f1', text: 'Opera is my browser' }] }], hours: [{ id: 'h1', hours: 2 }] }, { hmacKey: oldPhone });
  assert.equal((await verifyAndRestoreBackup(bundle, { hmacKey: oldPhone })).authenticated, true);
  const signed = await verifyAndRestoreBackup(bundle, { hmacKey: newPhone });
  assert.equal(signed.ok, false); // the new phone can't check the old phone's signature...
  assert.match(signed.error ?? '', /HMAC/);
  const plain = await verifyAndRestoreBackup(bundle, {}); // ...but the contents are intact, so Alice asks and restores
  assert.equal(plain.ok, true);
  assert.equal(plain.authenticated, false);
  assert.deepEqual(plain.sections?.hours, [{ id: 'h1', hours: 2 }]);
  const damaged = JSON.parse(JSON.stringify(bundle)); damaged.sections.hours[0].hours = 99;
  assert.equal((await verifyAndRestoreBackup(damaged, {})).ok, false);
});
