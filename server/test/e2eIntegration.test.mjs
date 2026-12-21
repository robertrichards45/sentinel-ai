import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { config } from '../src/config.mjs';
import { server } from '../src/index.mjs';
import { resetDesktop } from '../src/desktop.mjs';

config.secret = config.secret || 'e2e-test-secret-at-least-32-characters-long';
config.mock = true;

let base = '';
let srv;

async function req(method, path, body, token) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

test('E2E: phone + server + desktop sync, lock-state heartbeat, SHA-256 file relay, USD budget cutoff, and revocation', async () => {
  resetDesktop();
  await new Promise((resolve) => {
    srv = server.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      base = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  try {
    // 1. Phone registers
    const reg = await req('POST', '/v1/register', { installId: 'e2e-phone-1' });
    assert.equal(reg.status, 200);
    const phoneToken = reg.json.token;

    // 2. Desktop pairs with phone
    const pairStart = await req('POST', '/desktop/pair');
    assert.equal(pairStart.status, 200);
    const claim = await req('POST', '/v1/desktop/claim', { code: pairStart.json.code }, phoneToken);
    assert.equal(claim.status, 200);
    const pairRes = await req('GET', `/desktop/pair/${pairStart.json.pairId}`);
    assert.equal(pairRes.status, 200);
    assert.ok(pairRes.json.token);
    const deskToken = pairRes.json.token;

    // 3. Desktop sends locked-screen heartbeat -> phone sees locked_background_only capabilities
    const hb = await req('POST', '/desktop/heartbeat', { locked: true, version: '1.18.0', name: 'Office PC' }, deskToken);
    assert.equal(hb.status, 200);
    const devs = await req('GET', '/v1/desktop/devices', undefined, phoneToken);
    assert.equal(devs.status, 200);
    assert.equal(devs.json.devices[0].locked, true);
    assert.equal(devs.json.devices[0].capabilities.files, true);
    assert.equal(devs.json.devices[0].capabilities.interactiveControl, false);

    // 4. Phone pushes memory, recallContacts, and secret-containing text -> Desktop pulls sanitized sync
    const push = await req('POST', '/v1/sync', {
      memory: [{ id: 'm1', text: 'Fultz is spelled F-U-L-T-Z sk-1234567890abcdefghijklmnop', updatedAt: 1000 }],
      recallContacts: [{ id: 'rc1', name: 'Sgt. Fultz', phones: ['(229) 555-0101'], updatedAt: 1000 }],
    }, phoneToken);
    assert.equal(push.status, 200);

    const pull = await req('GET', '/v1/sync?since=0', undefined, deskToken);
    assert.equal(pull.status, 200);
    assert.equal(pull.json.buckets.recallContacts.length, 1);
    assert.ok(!pull.json.buckets.memory[0].text.includes('sk-1234567890'));
    assert.ok(pull.json.buckets.memory[0].text.includes('[REDACTED]'));

    // 5. E2E File Relay: Phone requests download -> Desktop long-polls -> Desktop responds -> Phone retrieves & single-consume
    const evInit = await req('GET', '/desktop/events', undefined, deskToken);
    const cursor = evInit.json.cursor;

    const pollPromise = req('GET', `/desktop/events?after=${cursor}`, undefined, deskToken);
    const fileReq = await req('POST', '/v1/desktop/files/request', { op: 'download', path: 'C:\\Users\\r\\Documents\\Brief.docx' }, phoneToken);
    assert.equal(fileReq.status, 200);

    const evGot = await pollPromise;
    assert.equal(evGot.json.events[0].kind, 'file_op');
    const reqId = evGot.json.events[0].reqId;

    const docxBytes = Buffer.from('PK-DOCX-CONTENT');
    const sha = createHash('sha256').update(docxBytes).digest('hex');
    const deskResp = await req('POST', '/desktop/files/respond', {
      reqId,
      result: { ok: true, name: 'Brief.docx', base64: docxBytes.toString('base64'), sha256: sha },
    }, deskToken);
    assert.equal(deskResp.status, 200);

    const phoneFile = await req('GET', `/v1/desktop/files/result?reqId=${reqId}`, undefined, phoneToken);
    assert.equal(phoneFile.status, 200);
    assert.equal(phoneFile.json.ready, true);
    assert.equal(phoneFile.json.result.sha256, sha);

    // Second consume returns 404 (zero permanent server retention)
    const phoneFileAgain = await req('GET', `/v1/desktop/files/result?reqId=${reqId}`, undefined, phoneToken);
    assert.equal(phoneFileAgain.status, 404);

    // 6. USD Emergency Spending Stop blocks /v1/respond with 429
    const bSet = await req('POST', '/v1/budget', { emergencyStop: true }, phoneToken);
    assert.equal(bSet.status, 200);
    const blockedAi = await req('POST', '/v1/respond', { mode: 'general', system: 'x', text: 'hi' }, phoneToken);
    assert.equal(blockedAi.status, 429);

    // 7. Device revocation immediately invalidates desktop token
    const rev = await req('POST', '/v1/desktop/revoke', {}, phoneToken);
    assert.equal(rev.status, 200);
    const denied = await req('GET', '/v1/sync', undefined, deskToken);
    assert.equal(denied.status, 401);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
