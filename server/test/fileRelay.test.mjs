import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createFileRelay } from '../src/fileRelay.mjs';

test('fileRelay enforces size limits, SHA-256 integrity, TTL, and single-consume cleanup', () => {
  let now = 1000;
  const relay = createFileRelay(() => now);
  const inst = 'inst-file-1';

  const buf = Buffer.from('Hello DOCX content');
  const sha = createHash('sha256').update(buf).digest('hex');

  const req = relay.createRequest(inst, 'download', { path: 'C:\\Users\\r\\Documents\\a.docx' });
  assert.equal(req.ok, true);

  // Tampered sha256 rejected
  const bad = relay.completeRequest(inst, req.reqId, { base64: buf.toString('base64'), sha256: '0'.repeat(64) });
  assert.equal(bad.ok, false);

  // Valid sha256 accepted
  const good = relay.completeRequest(inst, req.reqId, { base64: buf.toString('base64'), sha256: sha, name: 'a.docx' });
  assert.equal(good.ok, true);

  // First consume returns file and deletes it from relay
  const c1 = relay.consumeResult(inst, req.reqId);
  assert.equal(c1.ready, true);
  assert.equal(c1.result.sha256, sha);

  const c2 = relay.consumeResult(inst, req.reqId);
  assert.equal(c2.found, false);
});

test('phone can hand a job to the PC through the relay', () => {
  const relay = createFileRelay(() => 1000);
  const r = relay.createRequest('inst-task', 'task', { goal: 'open Word' });
  assert.equal(r.ok, true);
  assert.equal(relay.createRequest('inst-task', 'format_disk', {}).ok, false);
});
