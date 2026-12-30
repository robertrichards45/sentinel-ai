// Security, budget, revocation, SQLite WAL, OIDC workflow-binding, and resync hardening tests.
process.env.MOCK_PROVIDERS = 'true';
process.env.SERVER_SECRET = 'hardening-test-secret-not-for-production-0123456789';
process.env.REG_LIMIT_PER_IP = '20';

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, createSign } from 'node:crypto';

const { server } = await import('../src/index.mjs');
const { issueToken } = await import('../src/auth.mjs');
const { resetDesktop, verifyDesktopToken, revokeDesktopDevice, startPairing, claimPairing, pairingResult, throwToDesktop } = await import('../src/desktop.mjs');
const { createBudgetStore } = await import('../src/budgetStore.mjs');
const { createSyncStore } = await import('../src/sync.mjs');
const { dailyStore } = await import('../src/usageStore.mjs');
const { verifyGithubOidc, resetGithubOidcCache } = await import('../src/githubOidc.mjs');
const { privateAddress } = await import('../src/reader.mjs');
const { closeAllSqlite } = await import('../src/db.mjs');

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const req = (method, p, b, token, extra = {}) =>
  fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
    body: b === undefined ? undefined : JSON.stringify(b),
  });

test.after(() => {
  resetDesktop();
  closeAllSqlite();
  server.close();
});

test('POST /v1/register rejects claiming an already-registered installId (blocks account takeover)', async () => {
  const first = await req('POST', '/v1/register', { installId: 'victim-install-01' });
  assert.equal(first.status, 200);
  const { token: victimToken } = await first.json();
  assert.match(victimToken, /^victim-install-01\.[A-Za-z0-9_-]{59}$/, 'issues non-deterministic v2 token');

  const hijack = await req('POST', '/v1/register', { installId: 'victim-install-01' });
  assert.equal(hijack.status, 409, 'unauthenticated caller cannot steal victim token');

  const rotated = await req('POST', '/v1/register', { installId: 'victim-install-01' }, victimToken);
  assert.equal(rotated.status, 200, 'authenticated owner may rotate their own token');
  const { token: newToken } = await rotated.json();
  assert.notEqual(newToken, victimToken, 'rotation issues fresh nonce');
  assert.equal((await req('POST', '/v1/usage', {}, victimToken)).status, 401, 'old token rejected after rotation');
  assert.equal((await req('POST', '/v1/usage', {}, newToken)).status, 200, 'new rotated token accepted');
});

test('revoked desktop token stays permanently revoked even after pairing a new computer', async () => {
  resetDesktop();
  const installId = 'revoke-epoch-install';
  const p1 = startPairing();
  assert.equal(claimPairing(p1.code, installId), true);
  const oldToken = pairingResult(p1.pairId).token;
  assert.equal(verifyDesktopToken(oldToken), installId);

  revokeDesktopDevice(installId);
  assert.equal(verifyDesktopToken(oldToken), null, 'revoked token rejected');

  const p2 = startPairing();
  assert.equal(claimPairing(p2.code, installId), true);
  const newToken = pairingResult(p2.pairId).token;
  assert.equal(verifyDesktopToken(newToken), installId, 'newly paired PC works');
  assert.equal(verifyDesktopToken(oldToken), null, 'previously revoked token stays revoked after re-pair');
});

test('budget emergencyStop and caps block /v1/live, /v1/speak, and /v1/transcribe', async () => {
  const { token } = issueToken('budget-voice-install');
  await req('POST', '/v1/budget', { emergencyStop: true }, token);
  assert.equal((await req('POST', '/v1/live', {}, token)).status, 429);
  assert.equal((await req('POST', '/v1/speak', { text: 'hello' }, token)).status, 429);
  assert.equal((await req('POST', '/v1/transcribe', { audioBase64: 'AAAA', mime: 'audio/m4a' }, token)).status, 429);

  await req('POST', '/v1/budget', { emergencyStop: false, dailyUsd: 10 }, token);
  assert.equal((await req('POST', '/v1/live', {}, token)).status, 200);
  const b = await (await req('GET', '/v1/budget', undefined, token)).json();
  assert.ok(b.daily.usd > 0, 'live session spend recorded against budget');
});

test('idempotency key is released on early 400/429 and does not deadlock retries', async () => {
  const { token } = issueToken('idem-release-install');
  const key = 'idem-key-release-01';
  const bad = await req('POST', '/v1/respond', { mode: 'photo_review', photos: ['not-a-jpeg'] }, token, { 'Idempotency-Key': key });
  assert.equal(bad.status, 400);
  const retry = await req('POST', '/v1/respond', { mode: 'general', text: 'now valid' }, token, { 'Idempotency-Key': key });
  assert.equal(retry.status, 200, 'retry after 400 must not deadlock with 409');
});

test('post-restart desktop cursor ahead of server nextId auto-resyncs instead of blackholing events', async () => {
  resetDesktop();
  const installId = 'resync-cursor-install';
  const p = startPairing();
  claimPairing(p.code, installId);
  const deskToken = pairingResult(p.pairId).token;
  throwToDesktop(installId, { system: 'Alice', history: [{ role: 'user', text: 'hi' }] });

  // Simulate desktop still polling with a pre-restart cursor (after=99)
  const r = await req('GET', '/desktop/events?after=99&epoch=oldboot123', undefined, deskToken);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.resync, true);
  assert.equal(j.events.length, 1);
  assert.equal(j.events[0].kind, 'throw');
});

test('SQLite WAL backs budgetStore, syncStore, and usageStore across reloads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alice-sqlite-'));
  try {
    const dbFile = join(dir, 'alice.db');
    const b1 = createBudgetStore(dbFile);
    b1.setLimits('inst-sql', { dailyUsd: 5 });
    b1.record('inst-sql', { provider: 'openai', model: 'gpt-6-luna', costUsd: 1.25, inTokens: 100, outTokens: 50 });
    const s1 = createSyncStore(dbFile);
    s1.push('inst-sql', { memory: [{ id: 'f1', text: 'prefers dark mode', updatedAt: 1000 }] }, 'phone');
    const u1 = dailyStore(dbFile, () => '2026-12-29');
    u1.update((m) => { m.set('global', 7); return true; });
    closeAllSqlite();

    const b2 = createBudgetStore(dbFile);
    assert.equal(b2.summarize('inst-sql').daily.usd, 1.25);
    assert.equal(b2.summarize('inst-sql').limits.dailyUsd, 5);
    const s2 = createSyncStore(dbFile);
    assert.equal(s2.pull('inst-sql').buckets.memory[0].text, 'prefers dark mode');
    const u2 = dailyStore(dbFile, () => '2026-12-29');
    assert.equal(u2.snapshot().counts.get('global'), 7);
    closeAllSqlite();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GitHub OIDC enforces job_workflow_ref and single-use JTI replay guard', async () => {
  resetGithubOidcCache();
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k-hardening' };
  const signJwt = (claims) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k-hardening' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(privateKey).toString('base64url');
    return `Bearer ${h}.${p}.${sig}`;
  };
  const fakeFetch = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
  const now = 1_800_000_000;
  const baseClaims = {
    iss: 'https://token.actions.githubusercontent.com',
    aud: 'alice-server',
    repository: 'robertrichards45/sentinel-ai',
    ref: 'refs/heads/main',
    job_workflow_ref: 'robertrichards45/sentinel-ai/.github/workflows/alice-self-repair.yml@refs/heads/main',
    jti: 'unique-jti-001',
    exp: now + 300,
    nbf: now - 10,
  };
  const opts = { repository: 'robertrichards45/sentinel-ai', audience: 'alice-server', jobWorkflowRef: baseClaims.job_workflow_ref, replayGuard: true };
  assert.ok(await verifyGithubOidc(signJwt(baseClaims), opts, fakeFetch, () => now));
  assert.equal(await verifyGithubOidc(signJwt(baseClaims), opts, fakeFetch, () => now), null, 'replayed JTI rejected');
  assert.equal(
    await verifyGithubOidc(signJwt({ ...baseClaims, jti: 'unique-jti-002', job_workflow_ref: 'robertrichards45/sentinel-ai/.github/workflows/other.yml@refs/heads/main' }), opts, fakeFetch, () => now),
    null,
    'wrong workflow ref rejected',
  );
});

test('reader privateAddress allows public global IPv6 like Google 2001:4860:: while blocking 2001:db8::', () => {
  assert.equal(privateAddress('2001:4860:4860::8888'), false);
  assert.equal(privateAddress('2001:db8::1'), true);
  assert.equal(privateAddress('fc00::1'), true);
  assert.equal(privateAddress('127.0.0.1'), true);
});

test('private-repo /pc/update/:asset enforces auth and 3-file allowlist, and /v1/owner/dashboard + /desktop/dashboard expose live telemetry & device revocation', async () => {
  resetDesktop();
  const reg = await req('POST', '/v1/register', { installId: 'inst-dash-1' });
  const { installId, token: phoneToken } = await reg.json();
  const p = startPairing();
  assert.equal(claimPairing(p.code, installId), true);
  const deskToken = pairingResult(p.pairId).token;

  // /pc/update/:asset blocks unauthenticated and disallowed asset paths
  const unauth = await req('GET', '/pc/update/latest.yml');
  assert.equal(unauth.status, 401);
  const badAsset = await req('GET', '/pc/update/evil.exe', undefined, deskToken);
  assert.equal(badAsset.status, 404);
  const traversal = await req('GET', '/pc/update/../../etc/passwd', undefined, deskToken);
  assert.ok([403, 404].includes(traversal.status));

  // Heartbeat registers PC metadata; dashboards expose budget, providers, sync, security, and devices
  const hb = await req('POST', '/desktop/heartbeat', { name: 'Work Laptop', platform: 'windows', version: '1.18.0' }, deskToken);
  assert.equal(hb.status, 200);

  const phoneDash = await req('GET', '/v1/owner/dashboard', undefined, phoneToken);
  assert.equal(phoneDash.status, 200);
  const pd = await phoneDash.json();
  assert.equal(pd.ok, true);
  assert.ok(typeof pd.uptimeSec === 'number');
  assert.ok(pd.budget && pd.sync && pd.security);
  assert.equal(pd.devices.length, 1);
  assert.equal(pd.devices[0].name, 'Work Laptop');

  const deskDash = await req('GET', '/desktop/dashboard', undefined, deskToken);
  assert.equal(deskDash.status, 200);
  const dd = await deskDash.json();
  assert.equal(dd.devices[0].name, 'Work Laptop');
  assert.ok(dd.selfDeviceId);

  // Multi-PC targeted throw carries targetDeviceId
  throwToDesktop(installId, { system: 'Alice', history: [], targetDeviceId: dd.selfDeviceId });
  const evRes = await req('GET', '/desktop/events?after=0', undefined, deskToken);
  const evJson = await evRes.json();
  assert.equal(evJson.events[0].targetDeviceId, dd.selfDeviceId);

  // Desktop can revoke a device token cleanly
  const rev = await req('POST', '/desktop/devices/revoke', { deviceId: dd.selfDeviceId }, deskToken);
  assert.equal(rev.status, 200);
  const afterRev = await req('GET', '/desktop/dashboard', undefined, deskToken);
  assert.equal(afterRev.status, 401);
});
