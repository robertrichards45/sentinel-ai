import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyError } from '../src/friendlyErrorCore';

test('errors read as plain English, and self-healing hiccups show nothing', () => {
  assert.equal(friendlyError('conversation_already_has_active_response: Conversation already has an active response'), null);
  assert.match(friendlyError(new Error('TypeError: Network request failed'))!, /can't reach the internet/);
  assert.match(friendlyError('HTTP 401 Unauthorized')!, /sign back in/);
  assert.match(friendlyError('503 Service Unavailable')!, /server is busy/);
  assert.equal(friendlyError('Calendar access is off. Turn it on in Settings.'), 'Calendar access is off. Turn it on in Settings.');
  assert.ok(friendlyError('x'.repeat(300))!.length <= 141);
  assert.equal(friendlyError(''), null);
});
