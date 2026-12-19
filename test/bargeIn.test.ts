import test from 'node:test';
import assert from 'node:assert/strict';
import { bargeInIsReal } from '../src/liveCore';
const alice = 'Tomorrow looks sunny with a high of seventy two and a light breeze in the afternoon';
test('Alice’s own voice coming back through the mic does not stop her', () => {
  assert.equal(bargeInIsReal('sunny with a high of', alice), false);
  assert.equal(bargeInIsReal('high of seventy two', alice, true), false);
  assert.equal(bargeInIsReal('with a', alice), false);
});
test('the user talking over her stops her', () => {
  assert.equal(bargeInIsReal('stop', alice), true);
  assert.equal(bargeInIsReal('hold on a second', alice), true);
  assert.equal(bargeInIsReal('what about saturday instead', alice), true);
  assert.equal(bargeInIsReal('okay', alice, true), true);
  assert.equal(bargeInIsReal('', alice, true), false);
});
