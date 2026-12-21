import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnoseDeviceAvailability, formatPcFileSearchResult } from '../src/pcFileSearchCore';
import { validateAction } from '../src/intents';

test('diagnoseDeviceAvailability accurately distinguishes all connection & failure states', () => {
  const now = 1_700_000_000_000;
  assert.equal(diagnoseDeviceAvailability([], false, now).state, 'backend_unreachable');
  assert.equal(diagnoseDeviceAvailability([], true, now).state, 'no_device');

  const online = diagnoseDeviceAvailability([{ id: 'd1', name: 'Office PC', online: true, locked: false, lastHeartbeatAt: now - 5000 }], true, now);
  assert.equal(online.canSearch, true);
  assert.equal(online.state, 'online_available');

  const locked = diagnoseDeviceAvailability([{ id: 'd1', name: 'Office PC', online: true, locked: true, lastHeartbeatAt: now - 5000 }], true, now);
  assert.equal(locked.canSearch, true);
  assert.equal(locked.state, 'locked_background_only');

  const sleeping = diagnoseDeviceAvailability([{ id: 'd1', online: false, sleeping: true, lastHeartbeatAt: now - 5000 }], true, now);
  assert.equal(sleeping.canSearch, false);
  assert.equal(sleeping.state, 'sleeping');

  const revoked = diagnoseDeviceAvailability([{ id: 'd1', online: false, revoked: true, lastHeartbeatAt: now - 5000 }], true, now);
  assert.equal(revoked.canSearch, false);
  assert.equal(revoked.state, 'authorization_required');

  const reconnecting = diagnoseDeviceAvailability([{ id: 'd1', online: false, lastHeartbeatAt: now - 120_000 }], true, now);
  assert.equal(reconnecting.canSearch, false);
  assert.equal(reconnecting.state, 'reconnecting');

  const offline = diagnoseDeviceAvailability([{ id: 'd1', online: false, lastHeartbeatAt: now - 600_000 }], true, now);
  assert.equal(offline.canSearch, false);
  assert.equal(offline.state, 'offline');
  assert.ok(!/asleep|busy/i.test(offline.reason));
});

test('formatPcFileSearchResult distinguishes zero matches, matches, and permission errors', () => {
  const zero = formatPcFileSearchResult('Fultz', { ok: true, items: [], scannedCount: 42 });
  assert.match(zero, /42 files scanned/);
  assert.match(zero, /found no files matching "Fultz"/);

  const denied = formatPcFileSearchResult('Fultz', { ok: false, error: 'Access denied: path is outside authorized folders.' });
  assert.match(denied, /permission denied/i);

  const found = formatPcFileSearchResult('Fultz', {
    ok: true,
    items: [{ name: 'watch.txt', path: 'C:\\Users\\demo\\Documents\\watch.txt', isDir: false, ext: '.txt', size: 120, modifiedAt: 1000, matchType: 'content', snippet: 'Officer Fultz' }],
  });
  assert.match(found, /watch\.txt/);
  assert.match(found, /content match/);
});

test('validateAction accepts pc_file_search and rejects empty query', () => {
  assert.deepEqual(validateAction({ type: 'pc_file_search', query: 'Fultz' }, []), { type: 'pc_file_search', query: 'Fultz' });
  assert.equal(validateAction({ type: 'pc_file_search', query: '   ' }, []), null);
});
