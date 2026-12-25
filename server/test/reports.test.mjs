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

import { createAutoReports } from '../src/autoReports.mjs';
test('automatic diagnostics file one report per repeated problem per day; fatal crashes file at once', () => {
  let t = Date.UTC(2027, 0, 4, 12); const store = createReportStore(undefined, () => t); const observe = createAutoReports(store, { now: () => t });
  assert.equal(observe('i1', { k: 'live-error', t: 1 }), null);
  assert.equal(observe('i1', { k: 'live-error', t: 2, d: { code: 7 } }), null);
  const r = observe('i1', { k: 'live-error', t: 3 });
  assert.match(r.text, /live conversation failed \(live-error\) 3 times today, codes 7/);
  assert.equal(observe('i1', { k: 'live-error', t: 4 }), null, 'once per day');
  assert.ok(observe('i1', { k: 'js-error', t: 5, d: { fatal: true } }), 'fatal crash files immediately');
  assert.equal(observe('i1', { k: 'app-start', t: 6 }), null, 'ordinary events ignored');
  assert.equal(observe('i1', { k: 'repair-outcome', t: 7, d: { status: 1 } }), null, 'successful repairs ignored');
  t += 86400000; observe('i1', { k: 'live-error' }); observe('i1', { k: 'live-error' });
  assert.ok(observe('i1', { k: 'live-error' }), 'new day, new report');
  assert.equal(store.open().filter((x) => x.source === 'auto').length, 3);
});

test('answer failures count separately and report HTTP statuses', () => {
  const observe = createAutoReports(createReportStore(), { threshold: 2 });
  const fail = (code, status) => observe('i', { k: 'ai-error', d: { code, status } });
  assert.equal(fail(2, 403), null);
  assert.equal(fail(undefined, 500), null);
  assert.equal(fail(1, 429), null);
  assert.match(fail(1, 503).text, /^Automatic diagnostics: answers failed \(ai-error\) 2 times today, HTTP statuses 429, 503\./);
  assert.match(fail(2, 403).text, /other requests failed/);
});
