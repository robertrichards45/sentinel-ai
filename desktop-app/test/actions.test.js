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

test('windows are picked by app or title, and "that" means the window you were using', () => {
  const { pickWindow } = require('../src/actions');
  const wins = [{ hwnd: '1', process: 'chrome', title: 'GitHub - Google Chrome' }, { hwnd: '2', process: 'Code', title: 'BeyondRep - Visual Studio Code' }, { hwnd: '3', process: 'Spotify', title: 'Spotify Premium' }];
  assert.equal(pickWindow('beyondrep', wins).hwnd, '2');
  assert.equal(pickWindow('spotify', wins).hwnd, '3');
  assert.equal(pickWindow('that', wins, { hwnd: '1' }).hwnd, '1');
  assert.equal(pickWindow('', wins, null), null);
  assert.equal(pickWindow('excel', wins), null);
});

test('moving to the other monitor keeps the size and centres it; snapping uses half the screen', () => {
  const { targetRect } = require('../src/actions');
  const displays = [
    { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } },
  ];
  const w = { x: 100, y: 100, width: 1000, height: 700, state: 'normal' };
  assert.deepEqual(targetRect('other_monitor', w, displays), { x: 1920 + 780, y: 350, width: 1000, height: 700, maximize: false });
  assert.deepEqual(targetRect('left', w, displays), { x: 0, y: 0, width: 960, height: 1040 });
  assert.equal(targetRect('other_monitor', w, [displays[0]]), false);
  assert.equal(targetRect('monitor_3', w, displays), false);
  assert.equal(targetRect('focus', w, displays), null);
});

test('closing a window works directly for one clear match (Windows still asks about unsaved work)', async () => {
  const closed = [];
  let wins = [{ hwnd: '9', process: 'notepad', title: 'notes.txt - Notepad', state: 'normal' }];
  const host = { input: { windows: async () => wins, closeWindow: async (h) => { closed.push(h); wins = []; } }, currentWindow: () => null, displays: () => [] };
  const r = await run({ type: 'window', op: 'close', match: 'notepad' }, host);
  assert.equal(r.ok, true);
  assert.deepEqual(closed, ['9']);
});

test('named controls parse, and pressing one only works during a task', async () => {
  const { parseControl } = require('../src/input');
  assert.deepEqual(parseControl('E|3|button|Save | as'), { id: 3, kind: 'button', name: 'Save | as' });
  assert.equal(parseControl('E|x|button|Save'), null);
  assert.equal(parseControl('W|1|2'), null);
  const pressed = [];
  const host = { driving: () => false, input: { press: async (id) => { pressed.push(id); return { ok: true, how: 'pressed' }; }, controls: async () => [{ id: 0, kind: 'button', name: 'OK' }] } };
  assert.equal((await run({ type: 'press', id: 0 }, host)).ok, false);
  host.driving = () => true;
  assert.equal((await run({ type: 'press', id: -1 }, host)).ok, false);
  const r = await run({ type: 'press', id: 0 }, host);
  assert.equal(r.ok, true); assert.deepEqual(pressed, [0]);
  const c = await run({ type: 'controls' }, host);
  assert.match(c.text, /#0 button: OK/);
});

test('what Alice opens is brought to the front: a new window, else the app by name, else the browser', async () => {
  const { bringForward } = require('../src/actions');
  const W = (hwnd, process, title) => ({ hwnd, process, title });
  const mk = (later) => { const fronted = []; return { fronted, host: { input: { windows: async () => later, front: async (h) => { fronted.push(h); } } } }; };
  let t = mk([W('1', 'explorer', 'Desktop'), W('9', 'notepad', 'Untitled - Notepad'), W('5', 'Alice', 'Alice')]);
  await bringForward(t.host, [W('1', 'explorer', 'Desktop'), W('5', 'Alice', 'Alice')]);
  assert.deepEqual(t.fronted, ['9']);
  t = mk([W('1', 'explorer', 'Desktop'), W('2', 'Spotify', 'Spotify Premium')]);
  await bringForward(t.host, [W('1', 'explorer', 'Desktop'), W('2', 'Spotify', 'Spotify Premium')], { match: 'Spotify' });
  assert.deepEqual(t.fronted, ['2']);
  t = mk([W('1', 'explorer', 'Desktop'), W('3', 'chrome', 'YouTube - Google Chrome')]);
  await bringForward(t.host, [W('1', 'explorer', 'Desktop'), W('3', 'chrome', 'YouTube - Google Chrome')], { browser: true });
  assert.deepEqual(t.fronted, ['3']);
});

test('program search output is read safely; bad ids are refused; cleanup still needs a spoken yes', async () => {
  const { parseWingetTable, validId, cleanQuery, installProgram, pcCleanup } = require('../src/system');
  const table = 'Name                Id                    Version  Source\n-------------------------------------------------------\nGoogle Chrome       Google.Chrome         131.0    winget\nVLC media player    VideoLAN.VLC          3.0.21   winget\n';
  assert.deepEqual(parseWingetTable(table).map((r) => r.id), ['Google.Chrome', 'VideoLAN.VLC']);
  assert.equal(validId('Google.Chrome'), true);
  assert.equal(validId('x & calc.exe'), false);
  assert.equal(cleanQuery('vlc"; rm -rf'), 'vlc rm -rf');
  // Installs no longer need a yes (owner policy, Dec 2026), so the test never calls a real install.
  assert.equal((await installProgram('bad id;', true)).ok, false);
  assert.equal((await pcCleanup('recycle_bin', false)).ok, false);
  assert.equal((await pcCleanup('system32', true)).ok, false);
});

test('closing is strict: no near misses, no guessing after the user closed it, ask when two match', () => {
  const { closeTarget } = require('../src/actions');
  const W = (hwnd, process, title) => ({ hwnd, process, title });
  const wins = [W('1', 'chrome', 'WWE Raw - Google Chrome'), W('2', 'explorer', 'Downloads'), W('3', 'chrome', 'Gmail - Google Chrome')];
  assert.equal(closeTarget('wwe', wins).window.hwnd, '1');
  assert.ok(closeTarget('spotify', wins).error, 'not open: close nothing');
  assert.ok(closeTarget('chrome', wins).error, 'two Chrome windows: ask which');
  assert.ok(closeTarget('w', wins).error, 'no weak partial matches');
  // "close that": only when what's in front is still the window the user was using
  assert.equal(closeTarget('that', wins, wins[1], wins[1]).window.hwnd, '2');
  assert.ok(closeTarget('that', wins, wins[1], wins[2]).error);
  assert.ok(closeTarget('that', [wins[0]], W('9', 'notepad', 'x'), W('9', 'notepad', 'x')).error, 'already closed');
});

test('on-screen pointer and captions: positions mapped to the screen, colors checked', async () => {
  const shown = [];
  const host = { pointer: async (p) => { shown.push(p); }, toLocal: (x, y) => [x * 1.92, y * 1.08] };
  assert.equal((await run({ type: 'point', x: 500, y: 250, label: 'Crop' }, host)).ok, true);
  assert.deepEqual([Math.round(shown[0].x), Math.round(shown[0].y), shown[0].label], [960, 270, 'Crop']);
  assert.equal((await run({ type: 'point', label: 'nowhere' }, host)).ok, false);
  await run({ type: 'caption', text: 'Hello', color: 'yellow', background: 'url(javascript:x)' }, host);
  assert.equal(shown[1].caption, 'Hello'); assert.equal(shown[1].fg, 'yellow'); assert.equal(shown[1].bg, undefined);
  assert.equal((await run({ type: 'point', x: 1, y: 1 }, {})).ok, false, 'older app: says it needs an update');
});

test('background browser actions go to Alice’s own browser, never the real mouse', async () => {
  const seen = [];
  const host = { bg: async (a) => { seen.push(a.type); return { ok: true, text: 'ok' }; }, input: { click: () => { throw new Error('real mouse used'); } }, driving: () => false };
  assert.equal((await run({ type: 'bg_click', id: 1 }, host)).ok, true);
  assert.equal((await run({ type: 'bg_type', text: 'x' }, host)).ok, true);
  assert.deepEqual(seen, ['bg_click', 'bg_type']);
  assert.equal((await run({ type: 'bg_open', url: 'https://example.com' }, {})).ok, false, 'older app says it needs 1.16');
});

test('code editing: own folders only, unique match, no prompt, backup kept', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { editFile, writeNewFile } = require('../src/system');
  const dir = fs.mkdtempSync(path.join(os.homedir(), 'alice-edit-')), f = path.join(dir, 'app.ts');
  fs.writeFileSync(f, 'const a = 1;\nconst b = 1;\n');
  assert.match(editFile(f, '= 1;', '= 3;', true).text, /appears 2 times/);
  assert.equal(editFile(f, 'const a = 1;', 'const a = 2;', true).ok, true);
  assert.equal(fs.readFileSync(f, 'utf8'), 'const a = 2;\nconst b = 1;\n');
  assert.equal(fs.readFileSync(f + '.alice-backup', 'utf8'), 'const a = 1;\nconst b = 1;\n');
  assert.equal(editFile('/etc/hosts', 'x', 'y', true).ok, false, 'outside home');
  assert.equal(editFile(path.join(dir, '.env'), 'x', 'y', true).ok, false, 'never .env');
  assert.equal(writeNewFile(path.join(dir, 'notes.md'), '# hi').ok, true);
  assert.equal(writeNewFile(path.join(dir, 'notes.md'), '# again').ok, true, 'replacing keeps a backup');
  assert.equal(fs.readFileSync(path.join(dir, 'notes.md.alice-backup'), 'utf8'), '# hi');
  const { runCommand } = require('../src/system');
  return runCommand('Remove-Item x').then((r) => { assert.equal(r.ok, false, 'permanent delete needs a yes'); assert.match(r.text, /confirmed true/); fs.rmSync(dir, { recursive: true, force: true }); });
});
