import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { createReportStore } from '../src/reportStore.mjs';
import { verifyGithubOidc } from '../src/githubOidc.mjs';

test('reports survive a restart, give Claude first turn, and can be marked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rep-')); let t = 1_000_000;
  const a = createReportStore(dir, () => t);
  const r = a.add({ kind: 'problem', text: 'calendar broke' });
  assert.equal(a.open(6 * 3600_000).length, 0);
  t += 7 * 3600_000;
  const b = createReportStore(dir, () => t);
  assert.equal(b.open(6 * 3600_000)[0].id, r.id);
  assert.equal(b.mark(r.id, 'fixed', 'claude').status, 'fixed');
  assert.equal(b.open().length, 0);
  assert.equal(b.mark(r.id, 'bogus'), null);
});

test('duplicate active reports reuse the queue item; fixed reports do not block a new report', () => {
  const a = createReportStore();
  const first = a.add({ kind: 'problem', text: 'voice reconnect loop', area: 'mobile', app: 'alice' });
  const duplicate = a.add({ kind: 'problem', text: 'voice reconnect loop', area: 'mobile', app: 'alice' });
  assert.equal(duplicate.id, first.id);
  assert.equal(duplicate.deduped, true);
  a.mark(first.id, 'fixed', 'test');
  const next = a.add({ kind: 'problem', text: 'voice reconnect loop', area: 'mobile', app: 'alice' });
  assert.notEqual(next.id, first.id);
});

test('GitHub OIDC: only this repository, main branch and audience are accepted', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  const fetchFn = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sign = (claims) => { const h = enc({ alg: 'RS256', kid: 'k1' }), p = enc(claims); return 'Bearer ' + h + '.' + p + '.' + createSign('RSA-SHA256').update(h + '.' + p).sign(privateKey).toString('base64url'); };
  const now = 2_000_000_000, base = { iss: 'https://token.actions.githubusercontent.com', aud: 'alice-server', repository: 'robertrichards45/sentinel-ai', ref: 'refs/heads/main', exp: now + 300 };
  const opts = { repository: 'robertrichards45/sentinel-ai', audience: 'alice-server' };
  assert.ok(await verifyGithubOidc(sign(base), opts, fetchFn, () => now));
  assert.equal(await verifyGithubOidc(sign({ ...base, repository: 'someone/else' }), opts, fetchFn, () => now), null);
  assert.equal(await verifyGithubOidc(sign({ ...base, ref: 'refs/heads/feature' }), opts, fetchFn, () => now), null);
  assert.equal(await verifyGithubOidc(sign({ ...base, exp: now - 1 }), opts, fetchFn, () => now), null);
  assert.equal(await verifyGithubOidc('Bearer x.y.z', opts, fetchFn, () => now), null);
});

import { createRepairSessions } from '../src/repairSessions.mjs';
test('repair sessions: random token, expires, bounded per session and per day', () => {
  let t = 0; const s = createRepairSessions({ ttlMs: 1000, perDay: 2, perSession: 2, now: () => t });
  const a = s.issue();
  assert.match(a.token, /^ars_/);
  assert.equal(s.use('Bearer ' + a.token), true);
  assert.equal(s.use('Bearer ' + a.token), true);
  assert.equal(s.use('Bearer ' + a.token), false, 'per-session cap');
  const b = s.issue(); t = 2000;
  assert.equal(s.use('Bearer ' + b.token), false, 'expired');
  assert.equal(s.issue(), null, 'per-day cap');
  assert.equal(s.use('Bearer sk-real-key-xxxxxxxxxxxxxxxxxxxx'), false);
});
