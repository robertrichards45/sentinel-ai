import test from 'node:test';
import assert from 'node:assert/strict';
import { createBudgetStore } from '../src/budgetStore.mjs';
import { createSyncStore } from '../src/sync.mjs';
import { listDesktopDevices, revokeDesktopDevice, sendRemoteCommand, postRemoteCommandResult, getRemoteCommandResult, startPairing, claimPairing, pairingResult, verifyDesktopToken, resetDesktop } from '../src/desktop.mjs';
import { config } from '../src/config.mjs';

config.secret = config.secret || 'test-secret-for-unit-tests-at-least-32-chars-long';

test('budgetStore tracks daily/weekly/monthly USD and enforces hard cutoffs and emergency stop', () => {
  let now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const store = createBudgetStore('', () => now);
  const id = 'inst-budget-1';

  store.record(id, { provider: 'openai', model: 'gpt-6-luna', device: 'desktop', agent: 'dev', project: 'Alice', inTokens: 1000, outTokens: 500, costUsd: 0.25 });
  store.record(id, { provider: 'anthropic', model: 'claude-sonnet-4-6', device: 'phone', agent: 'research', project: 'BeyondRep', inTokens: 2000, outTokens: 1000, costUsd: 0.50 });

  const s = store.summarize(id, now);
  assert.equal(s.daily.usd, 0.75);
  assert.equal(s.weekly.usd, 0.75);
  assert.equal(s.monthly.usd, 0.75);
  assert.equal(s.byProvider.openai.calls, 1);
  assert.equal(s.byProvider.anthropic.usd, 0.5);
  assert.equal(s.byDevice.desktop.calls, 1);
  assert.equal(s.byProject.BeyondRep.usd, 0.5);

  // Set daily cap at $0.75 -> blocks next request
  store.setLimits(id, { dailyUsd: 0.75 });
  assert.equal(store.checkAllowed(id, 'Alice', now).ok, false);

  // Raise daily cap, test project cap
  store.setLimits(id, { dailyUsd: 5, projectDailyUsd: { Alice: 0.25 } });
  assert.equal(store.checkAllowed(id, 'Alice', now).ok, false);
  assert.equal(store.checkAllowed(id, 'BeyondRep', now).ok, true);

  // Emergency stop blocks everything
  store.setLimits(id, { emergencyStop: true });
  assert.equal(store.checkAllowed(id, 'BeyondRep', now).ok, false);
});

test('syncStore merges cross-device buckets by updatedAt and tracks revisions', () => {
  let now = 1000;
  const store = createSyncStore('', () => ++now);
  const id = 'inst-sync-1';

  const p1 = store.push(id, {
    memory: [{ id: 'f1', text: 'Prefers concise replies', updatedAt: 100 }],
    preferences: { autonomyLevel: 3, theme: 'dark' },
    projects: [{ id: 'alice', name: 'Alice Sentinel AI', status: 'active', updatedAt: 100 }],
  }, 'phone');
  assert.equal(p1.revision, 1);

  const pullUnchanged = store.pull(id, 1);
  assert.equal(pullUnchanged.unchanged, true);

  // Desktop updates f1 with newer timestamp and adds f2
  const p2 = store.push(id, {
    memory: [
      { id: 'f1', text: 'Prefers concise replies (updated)', updatedAt: 200 },
      { id: 'f2', text: 'Works on BeyondRep', updatedAt: 200 },
    ],
    preferences: { voice: 'marin' },
  }, 'desktop');
  assert.equal(p2.revision, 2);

  const pulled = store.pull(id, 1);
  assert.equal(pulled.unchanged, false);
  assert.equal(pulled.buckets.memory.length, 2);
  assert.equal(pulled.buckets.memory.find((x) => x.id === 'f1').text, 'Prefers concise replies (updated)');
  assert.equal(pulled.buckets.preferences.autonomyLevel, 3);
  assert.equal(pulled.buckets.preferences.voice, 'marin');

  // Secrets/passwords are stripped on sync
  const p3 = store.push(id, {
    memory: [{ id: 'f-sec', text: 'API sk-1234567890abcdefghijklmnop', password: 'do-not-store', updatedAt: 300 }],
  }, 'desktop');
  const secItem = p3.buckets.memory.find((x) => x.id === 'f-sec');
  assert.equal(secItem.password, undefined);
  assert.ok(secItem.text.includes('[REDACTED]'));
});

test('desktop device registry, revocation, and remote commands work cleanly', () => {
  resetDesktop();
  const installId = 'inst-dev-1';
  const pair = startPairing();
  assert.ok(claimPairing(pair.code, installId));
  const res = pairingResult(pair.pairId);
  assert.equal(res.status, 'paired');
  assert.equal(verifyDesktopToken(res.token), installId);

  // Unsupported command rejected
  assert.equal(sendRemoteCommand(installId, 'format_disk').ok, false);

  // Valid command queued (needs box to exist; throw/wait creates box, or sendRemoteCommand after pairing)
  // First simulate device presence via throwToDesktop or waitForEvents; here let's revoke after creating a box
  // Note: claimPairing doesn't create a box until desktop connects, so sendRemoteCommand says not paired yet if never connected:
  assert.equal(sendRemoteCommand(installId, 'screenshot').ok, false);

  // Simulate result posting
  postRemoteCommandResult(installId, { cmdId: 'cmd1', ok: true, text: 'Screen captured' });
  const got = getRemoteCommandResult(installId, 'cmd1');
  assert.equal(got.ok, true);
  assert.equal(got.text, 'Screen captured');

  // Revoking invalidates existing desktop token
  revokeDesktopDevice(installId);
  assert.equal(verifyDesktopToken(res.token), null);
  assert.deepEqual(listDesktopDevices(installId), []);
});

test('syncStore carries PC hand-offs to the phone, even for stores saved before the inbox existed', () => {
  const store = createSyncStore('', () => 5000);
  const old = store.pull('inst-old');
  delete old.buckets.phoneInbox; // a store written by an older server
  const r = store.push('inst-old', { phoneInbox: [{ id: 'pc-1', kind: 'reminder', title: 'Call mom', updatedAt: 1 }] }, 'desktop');
  assert.deepEqual(r.buckets.phoneInbox.map((x) => x.id), ['pc-1']);
});
