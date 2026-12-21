import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDeviceState, sortAndFilterFiles, breadcrumbsForPath } from '../src/remoteFilesCore';

test('remoteFilesCore classifies accurate device states, sorts/filters files, and builds breadcrumbs', () => {
  const now = 1_000_000;
  assert.equal(classifyDeviceState({ online: true, locked: false, lastHeartbeatAt: now - 5000 }, now), 'online_available');
  assert.equal(classifyDeviceState({ online: true, locked: true, lastHeartbeatAt: now - 5000 }, now), 'locked_background_only');
  assert.equal(classifyDeviceState({ online: false, lastHeartbeatAt: now - 120_000 }, now), 'reconnecting');
  assert.equal(classifyDeviceState({ online: false, lastHeartbeatAt: now - 600_000 }, now), 'offline');
  assert.equal(classifyDeviceState({ revoked: true, lastHeartbeatAt: now }, now), 'authorization_required');
  assert.equal(classifyDeviceState({ lastHeartbeatAt: null }, now), 'unknown');

  const files = [
    { name: 'notes.txt', path: 'C:\\Users\\r\\Documents\\notes.txt', isDir: false, ext: '.txt', size: 100, modifiedAt: 10 },
    { name: 'Briefing.docx', path: 'C:\\Users\\r\\Documents\\Briefing.docx', isDir: false, ext: '.docx', size: 5000, modifiedAt: 50 },
    { name: 'Work', path: 'C:\\Users\\r\\Documents\\Work', isDir: true, ext: '', size: 0, modifiedAt: 5 },
  ];
  const sorted = sortAndFilterFiles(files, { sortBy: 'modified' });
  assert.equal(sorted[0].name, 'Work'); // folders always first
  assert.equal(sorted[1].name, 'Briefing.docx');

  const crumbs = breadcrumbsForPath('C:\\Users\\r\\Documents');
  assert.equal(crumbs[0].label, 'C:');
  assert.equal(crumbs[crumbs.length - 1].label, 'Documents');
});
