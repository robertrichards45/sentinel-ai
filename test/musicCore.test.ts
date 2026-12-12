// Music replies must match what the player actually did (AL-64-09).
import test from 'node:test';
import assert from 'node:assert/strict';
import { controlConfirmed, playbackConfirmed, PlayerState } from '../src/musicCore';

const s = (state: string, title = 'Song A'): PlayerState => ({ state, title, artist: 'X', album: 'Y' });

test('play is confirmed only when the player is playing something', () => {
  assert.equal(playbackConfirmed(s('playing')), true);
  assert.equal(playbackConfirmed(s('paused')), false);
  assert.equal(playbackConfirmed(s('playing', '')), false);
  assert.equal(playbackConfirmed(null), false);
});

test('controls are confirmed from the player state that follows', () => {
  assert.equal(controlConfirmed('pause', s('playing'), s('paused')), true);
  assert.equal(controlConfirmed('pause', s('playing'), s('playing')), false);
  assert.equal(controlConfirmed('stop', s('playing'), s('stopped')), true);
  assert.equal(controlConfirmed('resume', s('paused'), s('playing')), true);
  assert.equal(controlConfirmed('resume', s('paused'), s('paused')), false);
  assert.equal(controlConfirmed('next', s('playing'), s('playing', 'Song B')), true);
  assert.equal(controlConfirmed('next', s('playing'), s('stopped')), true, 'end of queue stops the player');
  assert.equal(controlConfirmed('next', s('playing'), s('playing')), false);
  assert.equal(controlConfirmed('next', s('playing'), { ...s('playing'), album: 'Live' }), true, 'same title, different version');
  assert.equal(controlConfirmed('previous', s('playing'), s('playing')), true, 'going back can restart the same song');
  assert.equal(controlConfirmed('pause', s('playing'), null), false, 'no reading means not confirmed');
});

test('shuffle and repeat are reported without a claimed readback', () => {
  for (const c of ['shuffle_on', 'shuffle_off', 'repeat_on', 'repeat_off']) assert.equal(controlConfirmed(c, s('playing'), s('playing')), null);
});
