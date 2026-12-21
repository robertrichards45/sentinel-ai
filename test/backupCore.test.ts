import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackupBundle, verifyAndRestoreBackup } from '../src/backupCore';

test('backupCore creates checksummed bundles and rejects tampered restores without erasing data', () => {
  const bundle = createBackupBundle({
    rosters: [{ id: 'r1', name: 'Lt. Richards' }],
    pronunciations: [{ written: 'Fultz', spokenForm: 'Fults' }],
    memory: [{ id: 'm1', text: 'Prefers dark mode' }],
  }, 1000);

  const ok = verifyAndRestoreBackup(bundle);
  assert.equal(ok.ok, true);
  assert.equal(ok.sections?.rosters?.length, 1);

  // Tamper with payload
  const tampered = { ...bundle, sections: { ...bundle.sections, memory: [] } };
  const bad = verifyAndRestoreBackup(tampered);
  assert.equal(bad.ok, false);
  assert.ok(bad.error?.includes('checksum'));
});
