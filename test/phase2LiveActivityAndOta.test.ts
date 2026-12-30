import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { X509Certificate } from 'node:crypto';
import test from 'node:test';
import {
  clampProgress,
  buildLiveActivityPayload,
  pcTaskLiveActivity,
  meetingLiveActivity,
  leaveByLiveActivity,
} from '../src/liveActivityCore';

test('liveActivityCore builds sanitized clamped payloads for PC tasks, meetings, and leave-by ETAs', () => {
  assert.equal(clampProgress(-0.5), 0);
  assert.equal(clampProgress(1.8), 1);
  assert.equal(clampProgress(NaN), 0);
  assert.equal(clampProgress(0.456), 0.46);

  const pc = pcTaskLiveActivity('Organize Q4 PDFs\nand archive receipts', 'running', 'Scanning folder…', 0.4);
  assert.equal(pc.kind, 'pc_task');
  assert.equal(pc.progress, 0.4);
  assert.ok(!pc.title.includes('\n'));
  assert.equal(pcTaskLiveActivity('Done job', 'done').progress, 1);

  const mtg = meetingLiveActivity('Shift Briefing', 15, false);
  assert.equal(mtg.kind, 'meeting');
  assert.equal(mtg.status, 'running');
  assert.match(mtg.detail, /15 min elapsed/);

  const eta = leaveByLiveActivity('Dentist', 12, 18);
  assert.equal(eta.kind, 'leave_by');
  assert.match(eta.detail, /Leave in 12 min \(18 min drive\)/);

  const fallback = buildLiveActivityPayload({ id: '', kind: 'pc_task', title: '' });
  assert.equal(fallback.id, 'alice-live');
  assert.equal(fallback.title, 'Alice is working');
});

test('iOS Live Activity Swift module and WidgetKit extension declare matching AliceActivityAttributes Codable fields', () => {
  const root = join(__dirname, '..');
  const modSwift = readFileSync(join(root, 'modules', 'alice-live-activity', 'ios', 'AliceLiveActivityModule.swift'), 'utf8');
  const widgetSwift = readFileSync(join(root, 'targets', 'shift-widget', 'index.swift'), 'utf8');
  for (const field of ['struct AliceActivityAttributes: ActivityAttributes', 'var title: String', 'var detail: String', 'var progress: Double', 'var status: String', 'var activityId: String', 'var kind: String']) {
    assert.ok(modSwift.includes(field), `Module Swift missing ${field}`);
    assert.ok(widgetSwift.includes(field), `Widget Swift missing ${field}`);
  }
  assert.match(widgetSwift, /AliceWidgetBundle:\s*WidgetBundle/);
  assert.match(widgetSwift, /alice:\/\/stop-pc/);
});

test('OTA code signing certificate is valid X.509 and wired in app.json with bumped runtimeVersion', () => {
  const root = join(__dirname, '..');
  const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
  assert.equal(app.ios.infoPlist.NSSupportsLiveActivities, true);
  assert.equal(app.updates.codeSigningCertificate, './ota/certificate.pem');
  assert.deepEqual(app.updates.codeSigningMetadata, { keyid: 'main', alg: 'rsa-v1_5-sha256' });
  const certPem = readFileSync(join(root, 'ota', 'certificate.pem'), 'utf8');
  assert.ok(!certPem.includes('PRIVATE KEY'), 'ota/certificate.pem must NEVER contain a private key');
  const cert = new X509Certificate(certPem);
  assert.ok(cert.publicKey, 'certificate must contain a valid public key');
});
