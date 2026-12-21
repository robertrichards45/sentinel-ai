import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRoutine, formatActionVerification, lookupIphoneCapability } from '../src/iphoneControlCore';

test('iphoneControlCore distinguishes direct APIs, Shortcut handoffs, and unsupported actions', () => {
  assert.equal(lookupIphoneCapability('flashlight')?.mechanism, 'direct_api');
  assert.equal(lookupIphoneCapability('focus_mode')?.mechanism, 'shortcut_handoff');
  assert.equal(lookupIphoneCapability('uninstall_apps')?.mechanism, 'unsupported');

  const directRoutine = classifyRoutine({
    id: 'r1', name: 'Torch', triggerPhrase: 'light up', enabled: true, createdAt: 1, updatedAt: 1,
    steps: [{ capabilityId: 'flashlight', params: { on: true } }],
  });
  assert.equal(directRoutine.executableDirectly, true);
  assert.equal(directRoutine.requiresShortcutSetup, false);

  const shortcutRoutine = classifyRoutine({
    id: 'r2', name: 'Night Shift', triggerPhrase: 'night shift', enabled: true, createdAt: 1, updatedAt: 1,
    steps: [
      { capabilityId: 'focus_mode', params: { name: 'Work' } },
      { capabilityId: 'brightness', params: { level: 0.3 } },
    ],
  });
  assert.equal(shortcutRoutine.executableDirectly, false);
  assert.equal(shortcutRoutine.requiresShortcutSetup, true);

  // Never claims Shortcut launch verified the setting change
  const vShortcut = formatActionVerification('focus_mode', true);
  assert.equal(vShortcut.confirmed, false);
  assert.equal(vShortcut.status, 'handed_off_to_ios');

  // Direct verifiable API confirms
  const vFlash = formatActionVerification('flashlight', true, 'Flashlight is on.');
  assert.equal(vFlash.confirmed, true);
  assert.equal(vFlash.status, 'verified_changed');

  // Unsupported action provides honest alternative
  const vUninstall = formatActionVerification('uninstall_apps', false);
  assert.equal(vUninstall.status, 'unsupported');
  assert.ok(vUninstall.message.includes('Offload Unused Apps'));
});
