import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  backoffDelayMs,
  classifyReconnectState,
  coalesceHistory,
  isSafeIdempotentTask,
} from '../src/reliabilityCore';

test('backoffDelayMs scales exponentially with jitter and respects max cap', () => {
  const first = backoffDelayMs(1, 1500, 30000, 0.5);
  const third = backoffDelayMs(3, 1500, 30000, 0.5);
  const capped = backoffDelayMs(25, 1500, 30000, 1);
  assert.equal(first, 1500);
  assert.ok(third > first);
  assert.equal(capped, 30000);
});

test('classifyReconnectState never reports connected when fails > 0 or offline', () => {
  assert.equal(classifyReconnectState(0, true), 'connected');
  assert.equal(classifyReconnectState(1, true), 'reconnecting');
  assert.equal(classifyReconnectState(0, false), 'offline');
  assert.equal(classifyReconnectState(4, false), 'offline');
});

test('isSafeIdempotentTask evaluates structured metadata first and blocks irreversible/mutating tasks', () => {
  assert.equal(isSafeIdempotentTask({ id: 1, actionType: 'pc_file_search', kind: 'background', permission: 'read', mutating: false, goal: 'Search for Fultz' }), true);
  assert.equal(isSafeIdempotentTask({ id: 2, actionType: 'pc_file_search', kind: 'background', permission: 'write', mutating: true, goal: 'Search for Fultz' }), false);
  assert.equal(isSafeIdempotentTask({ id: 3, actionType: 'email_send', kind: 'background', permission: 'read', goal: 'Follow up' }), false);
  assert.equal(isSafeIdempotentTask({ id: 4, kind: 'screen', goal: 'Check weather forecast' }), false);
  assert.equal(isSafeIdempotentTask({ id: 5, kind: 'background', goal: 'Buy dog food on Amazon' }), false);
  assert.equal(isSafeIdempotentTask({ id: 6, kind: 'background', goal: 'Send email to commander' }), false);
  assert.equal(isSafeIdempotentTask({ id: 7, kind: 'background', goal: 'Delete old project folder' }), false);
});

test('coalesceHistory deduplicates consecutive identical turns and bounds payload size', () => {
  const trimmed = coalesceHistory(
    [
      { role: 'user', text: 'hello' },
      { role: 'user', text: 'hello' },
      { role: 'assistant', text: 'hi there' },
      { role: 'user', text: '   ' },
      { role: 'user', text: 'x'.repeat(200) },
    ],
    2,
    50,
  );
  assert.equal(trimmed.length, 2);
  assert.equal(trimmed[0].text, 'hi there');
  assert.equal(trimmed[1].text.length, 50);
});

test('desktop page.html poll() restores waiting status only on recovery, never inside catch', () => {
  const html = readFileSync(join(__dirname, '..', 'server', 'src', 'desktop', 'page.html'), 'utf8');
  const pollStart = html.indexOf('async function poll()');
  const pollEnd = html.indexOf('function arrive(e)');
  assert.ok(pollStart > 0 && pollEnd > pollStart);
  const pollBody = html.slice(pollStart, pollEnd);
  assert.match(pollBody, /const recovered = fails > 0;/);
  assert.match(pollBody, /if \(recovered && !session\) waiting\(\);/);
  const catchPart = pollBody.slice(pollBody.indexOf('} catch (e) {'));
  assert.ok(!/if \(!session\) waiting\(\);/.test(catchPart), 'catch block must not overwrite status with Ready');
});
