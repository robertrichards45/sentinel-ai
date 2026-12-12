import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedBootState, crashSnapshot, failingComponent, needsSafeStart, redact } from '../src/crashCore';

test('redact hides personal and secret values but keeps the error shape', () => {
  const out = redact('TypeError: failed for bob@example.com at https://api.example.com/v1/x?token=abc sk-abcdefghijklmnop call +1 (555) 123-4567 /var/mobile/Containers/a.json');
  assert.ok(out.startsWith('TypeError: failed for [email]'));
  for (const bad of ['bob@', 'token=abc', 'sk-abc', '555', '/var/mobile']) assert.ok(!out.includes(bad), bad);
  assert.ok(out.includes('https://api.example.com/…'));
  assert.ok(redact('x'.repeat(900)).length <= 300);
});

test('failing component comes from the React stack', () => {
  assert.equal(failingComponent('\n    in Settings (created by App)\n    in App'), 'Settings');
  assert.equal(failingComponent(null), 'App');
});

test('boot state is validated and safe start triggers after three unfinished starts', () => {
  assert.deepEqual(checkedBootState('junk'), { boots: 0, last: null });
  assert.deepEqual(checkedBootState({ boots: -4, last: { at: 'x' } }), { boots: 0, last: null });
  const s = checkedBootState({ boots: 3, last: { at: 1, component: 'Home', message: 'Error: a@b.co' } });
  assert.equal(s.last?.message, 'Error: [email]');
  assert.equal(needsSafeStart(s), true);
  assert.equal(needsSafeStart({ boots: 2, last: null }), false);
});

test('snapshot holds build, runtime, update and the redacted failure only', () => {
  const text = crashSnapshot({ build: 'run 170 (abc1234)', runtime: '2', update: null, boots: 1,
    last: { at: 0, component: 'Assist', message: 'Error: key=hunter2' }, now: 0 });
  assert.match(text, /Build: run 170/);
  assert.match(text, /Code runtime: 2/);
  assert.match(text, /Code update: built in/);
  assert.match(text, /Last failure: Assist/);
  assert.ok(!text.includes('hunter2'));
});
