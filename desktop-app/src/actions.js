// What Alice can do on the PC. Every action is validated here; the page can't run anything else.
//   open_app {name}          a program from the Start menu (fuzzy match), or a built-in Windows app
//   open_url {url}           an http(s) page in the default browser
//   web_search {query}       a web search in the default browser
//   open_folder {folder}     desktop, documents, downloads, pictures, music, videos, or a folder in your user folder
//   find_files {query}       search Desktop, Documents, Downloads, Pictures for matching names (returns paths)
//   open_file {path}         open a found document/photo/etc. in your user folder (not programs or scripts)
//   media {key}              play_pause, next, previous, volume_up, volume_down, mute
//   type_text {text}         type text into the window you were using (the page asks you first)
//   screenshot               a picture of your screen, so Alice can tell you what's on it
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const HOME = os.homedir();
const FOLDERS = {
  desktop: ['Desktop', 'OneDrive/Desktop'], documents: ['Documents', 'OneDrive/Documents'], downloads: ['Downloads'],
  pictures: ['Pictures', 'OneDrive/Pictures'], music: ['Music'], videos: ['Videos'],
};
const BUILT_IN = {
  notepad: 'notepad.exe', calculator: 'calc.exe', calc: 'calc.exe', paint: 'mspaint.exe', 'file explorer': 'explorer.exe',
  explorer: 'explorer.exe', 'task manager': 'taskmgr.exe', settings: 'ms-settings:', 'snipping tool': 'ms-screenclip:',
  'command prompt': 'cmd.exe', terminal: 'wt.exe', powershell: 'powershell.exe',
};
const BLOCKED_OPEN = /\.(exe|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|pif|reg|hta|cpl|jar|lnk|url|appref-ms)$/i;

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Score how well a Start menu entry name matches what was asked (0 = no match). Exported for tests. */
function matchScore(want, name) {
  const w = norm(want), n = norm(name);
  if (!w || !n) return 0;
  if (n === w) return 100;
  if (n.startsWith(w)) return 80;
  const words = w.split(' ');
  if (words.every((x) => n.split(' ').includes(x))) return 70;
  if (n.includes(w)) return 60;
  if (words.every((x) => n.includes(x))) return 40;
  return 0;
}

function startMenuEntries() {
  const roots = [
    path.join(process.env.ProgramData || 'C:/ProgramData', 'Microsoft/Windows/Start Menu/Programs'),
    path.join(process.env.APPDATA || path.join(HOME, 'AppData/Roaming'), 'Microsoft/Windows/Start Menu/Programs'),
    path.join(HOME, 'Desktop'), path.join(HOME, 'OneDrive/Desktop'),
  ];
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 4 || out.length > 3000) return;
    let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      const p = path.join(dir, it.name);
      if (it.isDirectory()) walk(p, depth + 1);
      else if (/\.(lnk|url|appref-ms)$/i.test(it.name) && !/uninstall|readme|help|website/i.test(it.name)) out.push({ name: it.name.replace(/\.(lnk|url|appref-ms)$/i, ''), path: p });
    }
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

function bestApp(name, entries) {
  const ranked = entries.map((e) => ({ ...e, score: matchScore(name, e.name) })).filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  return ranked;
}

function userFolder(which) {
  const key = norm(which);
  if (FOLDERS[key]) for (const rel of FOLDERS[key]) { const p = path.join(HOME, rel); if (fs.existsSync(p)) return p; }
  return insideHome(which) && fs.existsSync(which) && fs.statSync(which).isDirectory() ? path.resolve(which) : null;
}

/** True for a real path inside the user's own folder (no escaping with ..). Exported for tests. */
function insideHome(p, home = HOME) {
  if (typeof p !== 'string' || !p) return false;
  const full = path.resolve(p), rel = path.relative(home, full);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function findFiles(query) {
  const q = norm(query);
  if (!q) return [];
  const words = q.split(' ');
  const roots = ['desktop', 'documents', 'downloads', 'pictures'].map(userFolder).filter(Boolean);
  const hits = []; let seen = 0;
  const walk = (dir, depth) => {
    if (depth > 5 || seen > 20000 || hits.length >= 40) return;
    let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      seen++;
      if (it.name.startsWith('.') || it.name === 'node_modules' || it.name === 'AppData') continue;
      const p = path.join(dir, it.name);
      if (it.isDirectory()) { walk(p, depth + 1); continue; }
      const n = norm(it.name);
      if (words.every((w) => n.includes(w))) { let m = 0; try { m = fs.statSync(p).mtimeMs; } catch {} hits.push({ path: p, name: it.name, m }); }
    }
  };
  [...new Set(roots)].forEach((r) => walk(r, 0));
  return hits.sort((a, b) => b.m - a.m).slice(0, 10);
}

const MEDIA = { play_pause: 179, next: 176, previous: 177, volume_up: 175, volume_down: 174, mute: 173 };
function sendKey(code, times = 1) {
  const n = Math.max(1, Math.min(10, times | 0));
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$w=New-Object -ComObject WScript.Shell; 1..${n} | ForEach-Object { $w.SendKeys([string][char]${code | 0}) }`], { windowsHide: true, timeout: 8000 }, () => resolve()));
}
function pasteKeys() {
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(New-Object -ComObject WScript.Shell).SendKeys("^v")'], { windowsHide: true, timeout: 8000 }, () => resolve()));
}

async function run(a, host) {
  try {
    const type = a?.type;
    if (type === 'open_app') {
      const name = String(a.name ?? '').slice(0, 80).trim();
      if (!name) return { ok: false, text: 'Which program?' };
      const builtIn = BUILT_IN[norm(name)];
      const ranked = bestApp(name, startMenuEntries());
      if (ranked.length && (ranked[0].score >= 60 || !builtIn)) {
        const err = await host.shell.openPath(ranked[0].path);
        return err ? { ok: false, text: `Couldn't open ${ranked[0].name}: ${err}` } : { ok: true, text: `Opened ${ranked[0].name}.` };
      }
      if (builtIn) {
        if (builtIn.endsWith(':')) await host.shell.openExternal(builtIn);
        else execFile(builtIn, [], { windowsHide: false, detached: true }).unref?.();
        return { ok: true, text: `Opened ${name}.` };
      }
      return { ok: false, text: `I couldn't find a program called "${name}" in your Start menu.` };
    }
    if (type === 'open_url') {
      let u; try { u = new URL(String(a.url)); } catch { return { ok: false, text: 'That isn’t a web address.' }; }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, text: 'I only open web pages.' };
      await host.shell.openExternal(u.toString());
      return { ok: true, text: `Opened ${u.hostname}.` };
    }
    if (type === 'web_search') {
      const q = String(a.query ?? '').slice(0, 300).trim();
      if (!q) return { ok: false, text: 'Search for what?' };
      await host.shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q));
      return { ok: true, text: `Searched the web for ${q}.` };
    }
    if (type === 'open_folder') {
      const p = userFolder(String(a.folder ?? ''));
      if (!p) return { ok: false, text: 'I can open Desktop, Documents, Downloads, Pictures, Music, Videos or a folder inside your user folder.' };
      const err = await host.shell.openPath(p);
      return err ? { ok: false, text: err } : { ok: true, text: `Opened ${path.basename(p)}.` };
    }
    if (type === 'find_files') {
      const hits = findFiles(a.query);
      return hits.length ? { ok: true, text: 'Found:\n' + hits.map((h) => h.path).join('\n'), files: hits.map((h) => h.path) }
        : { ok: true, text: `No files matching "${String(a.query ?? '').slice(0, 80)}" in Desktop, Documents, Downloads or Pictures.`, files: [] };
    }
    if (type === 'open_file') {
      const p = String(a.path ?? '');
      if (!insideHome(p) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return { ok: false, text: 'I can only open files in your user folder. Find it first.' };
      if (BLOCKED_OPEN.test(p)) return { ok: false, text: 'I don’t open programs or scripts by file. Ask me to open the program by name instead.' };
      const err = await host.shell.openPath(p);
      return err ? { ok: false, text: err } : { ok: true, text: `Opened ${path.basename(p)}.` };
    }
    if (type === 'media') {
      const code = MEDIA[a.key];
      if (!code) return { ok: false, text: 'Unknown media key.' };
      await sendKey(code, /volume/.test(a.key) ? 5 : 1);
      return { ok: true, text: { play_pause: 'Play/pause.', next: 'Next track.', previous: 'Previous track.', volume_up: 'Volume up.', volume_down: 'Volume down.', mute: 'Mute toggled.' }[a.key] };
    }
    if (type === 'type_text') {
      const text = String(a.text ?? '').slice(0, 4000);
      if (!text) return { ok: false, text: 'Nothing to type.' };
      const before = host.clipboard.readText();
      host.clipboard.writeText(text);
      await host.stepAside();
      await pasteKeys();
      setTimeout(() => { try { host.clipboard.writeText(before); } catch {} }, 1500);
      return { ok: true, text: 'Typed it into the window you were using.' };
    }
    if (type === 'screenshot') {
      const jpeg = await host.screenshot();
      return jpeg ? { ok: true, text: 'Took a picture of the screen.', imageBase64: jpeg } : { ok: false, text: 'Couldn’t capture the screen.' };
    }
    // Driving actions: only while a "do it for me" task is running (the bar is showing and Esc Esc stops it).
    if (['click', 'double_click', 'right_click', 'scroll', 'key', 'type_into'].includes(type)) {
      if (!host.driving?.()) return { ok: false, text: 'That only works during a task.' };
      if (type === 'key') {
        const vks = require('./input').parseKeys(a.keys);
        if (!vks) return { ok: false, text: `Unknown keys "${String(a.keys).slice(0, 40)}".` };
        if (vks.includes(0x5b) && vks.length === 2 && vks[1] === 0x4c) return { ok: false, text: 'I won’t lock the computer.' };
        await host.input.keys(vks);
        return { ok: true, text: `Pressed ${a.keys}.` };
      }
      if (type === 'type_into') {
        const text = String(a.text ?? '').slice(0, 2000);
        if (!text) return { ok: false, text: 'Nothing to type.' };
        const before = host.clipboard.readText();
        host.clipboard.writeText(text);
        await host.input.keys([0x11, 0x56]);
        setTimeout(() => { try { host.clipboard.writeText(before); } catch {} }, 1200);
        return { ok: true, text: 'Typed it.' };
      }
      if (type === 'scroll') {
        const n = Math.max(1, Math.min(10, Number(a.amount) || 3)) * (a.direction === 'up' ? 1 : -1);
        if (a.x !== undefined && a.y !== undefined) { const [x, y] = host.toScreen(a.x, a.y); await host.input.move(x, y); }
        await host.input.wheel(n);
        return { ok: true, text: `Scrolled ${a.direction === 'up' ? 'up' : 'down'}.` };
      }
      if (!Number.isFinite(Number(a.x)) || !Number.isFinite(Number(a.y))) return { ok: false, text: 'Missing a position.' };
      const [x, y] = host.toScreen(a.x, a.y);
      await (type === 'click' ? host.input.click(x, y) : type === 'double_click' ? host.input.doubleClick(x, y) : host.input.rightClick(x, y));
      return { ok: true, text: `${type.replace('_', ' ')} at ${Math.round(a.x)},${Math.round(a.y)}.` };
    }
    return { ok: false, text: 'I can’t do that on this computer yet.' };
  } catch (e) {
    return { ok: false, text: String(e?.message ?? e).slice(0, 200) };
  }
}

module.exports = { run, matchScore, insideHome, bestApp, BLOCKED_OPEN };
