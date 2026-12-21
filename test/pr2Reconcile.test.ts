import assert from 'node:assert/strict';
import test from 'node:test';
import { hintsPrompt, pickHints } from '../src/proactiveCore';
import { classify, routeState } from '../src/deviceRouteCore';

test('proactiveCore pickHints selects bounded non-intrusive hints', () => {
  const now = new Date('2026-12-21T10:00:00Z');
  const hints = pickHints(
    {
      now,
      agenda: [{ when: new Date('2026-12-21T10:45:00Z'), text: 'Watch briefing' }],
      foresee: [{ title: 'Range qual', date: '2026-12-23', why: 'annual' }],
    },
    'normal',
  );
  assert.equal(hints.length, 2);
  assert.match(hintsPrompt(hints), /Watch briefing/);
  assert.equal(pickHints({ now, agenda: [], foresee: [] }, 'off').length, 0);
});

test('deviceRouteCore classifies audio ports truthfully without guessing', () => {
  assert.equal(classify({ name: 'iPhone Mic', category: 'BuiltInMic' }, 'in').kind, 'phone');
  assert.equal(classify({ name: 'Even G2', category: 'BluetoothHFP' }, 'in').kind, 'glasses');
  assert.equal(classify({ name: 'AirPods Pro', category: 'BluetoothA2DP' }, 'out').kind, 'bluetooth');

  const androidUnknown = routeState(null, { android: true });
  assert.equal(androidUnknown.mic.verified, false);
});
