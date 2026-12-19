const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { matchScore, insideHome, bestApp, BLOCKED_OPEN, run } = require('../src/actions');

test('program names match the way people say them', () => {
  assert.equal(matchScore('chrome', 'Google Chrome') > 0, true);
  assert.equal(matchScore('google chrome', 'Google Chrome'), 100);
  assert.equal(matchScore('word', 'Word'), 100);
  assert.equal(matchScore('excel', 'Word'), 0);
  const ranked = bestApp('spotify', [{ name: 'Spotify', path: 'a' }, { name: 'Spotify Uninstaller', path: 'b' }, { name: 'Steam', path: 'c' }]);
  assert.equal(ranked[0].path, 'a');
  assert.equal(ranked.length, 2);
});

test('files must be inside the user folder', () => {
  const home = path.resolve('/home/robert');
  assert.equal(insideHome('/home/robert/Documents/a.pdf', home), true);
  assert.equal(insideHome('/home/robert/../other/a.pdf', home), false);
  assert.equal(insideHome('/etc/passwd', home), false);
  assert.equal(insideHome('/home/robert', home), false);
});

test('programs and scripts are never opened by file', () => {
  for (const f of ['a.exe', 'b.BAT', 'c.ps1', 'd.vbs', 'e.lnk', 'f.msi', 'g.hta']) assert.equal(BLOCKED_OPEN.test(f), true, f);
  for (const f of ['a.pdf', 'b.docx', 'c.jpg', 'd.xlsx']) assert.equal(BLOCKED_OPEN.test(f), false, f);
});

test('only web addresses open in the browser; unknown actions are refused', async () => {
  const opened = [];
  const host = { shell: { openExternal: async (u) => opened.push(u), openPath: async () => '' } };
  assert.equal((await run({ type: 'open_url', url: 'file:///C:/Windows/System32/cmd.exe' }, host)).ok, false);
  assert.equal((await run({ type: 'open_url', url: 'javascript:alert(1)' }, host)).ok, false);
  assert.equal((await run({ type: 'open_url', url: 'https://example.com/x' }, host)).ok, true);
  assert.equal((await run({ type: 'web_search', query: 'weather' }, host)).ok, true);
  assert.match(opened[1], /^https:\/\/www\.google\.com\/search\?q=weather$/);
  assert.equal((await run({ type: 'run_command', cmd: 'del *' }, host)).ok, false);
  assert.equal((await run({ type: 'open_file', path: '/etc/passwd' }, host)).ok, false);
  assert.equal((await run({ type: 'media', key: 'format_disk' }, host)).ok, false);
});

test('clicking and typing only work during a task, and keys must be known', async () => {
  const calls = [];
  const input = { click: async (x, y) => calls.push(['click', x, y]), keys: async (v) => calls.push(['keys', v]), wheel: async (n) => calls.push(['wheel', n]), move: async () => {} };
  const base = { input, toScreen: (x, y) => [x * 2, y], clipboard: { readText: () => '', writeText: () => {} } };
  assert.equal((await run({ type: 'click', x: 10, y: 20 }, { ...base, driving: () => false })).ok, false);
  assert.equal(calls.length, 0);
  const driving = { ...base, driving: () => true };
  assert.equal((await run({ type: 'click', x: 10, y: 20 }, driving)).ok, true);
  assert.deepEqual(calls[0], ['click', 20, 20]);
  assert.equal((await run({ type: 'key', keys: 'ctrl+l' }, driving)).ok, true);
  assert.equal((await run({ type: 'key', keys: 'format c:' }, driving)).ok, false);
  assert.equal((await run({ type: 'key', keys: 'win+l' }, driving)).ok, false);
  assert.equal((await run({ type: 'scroll', direction: 'down', amount: 3 }, driving)).ok, true);
  assert.deepEqual(calls.at(-1), ['wheel', -3]);
  assert.equal((await run({ type: 'click', x: 'a', y: 1 }, driving)).ok, false);
});

test('key names parse to virtual keys', () => {
  const { parseKeys } = require('../src/input');
  assert.deepEqual(parseKeys('ctrl+l'), [0x11, 0x4c]);
  assert.deepEqual(parseKeys('Alt + Tab'), [0x12, 0x09]);
  assert.deepEqual(parseKeys('enter'), [0x0d]);
  assert.equal(parseKeys('rm -rf /'), null);
  assert.equal(parseKeys('a+b+c+d+e'), null);
});
