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
