// Mouse and keyboard for "do it for me" tasks. One long-lived PowerShell process does the input (fast after the
// first call); this module only ever sends it fixed commands with numbers, never text to run.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VK = {
  ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, win: 0x5b, windows: 0x5b, enter: 0x0d, return: 0x0d, tab: 0x09,
  esc: 0x1b, escape: 0x1b, backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, space: 0x20, up: 0x26, down: 0x28,
  left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, printscreen: 0x2c,
};
for (let i = 1; i <= 12; i++) VK['f' + i] = 0x6f + i;
const EXTENDED = new Set([0x26, 0x28, 0x25, 0x27, 0x24, 0x23, 0x21, 0x22, 0x2e, 0x2d, 0x5b]);

/** "ctrl+shift+t" -> [0x11, 0x10, 0x54]; null if any part is unknown. Exported for tests. */
function parseKeys(combo) {
  if (typeof combo !== 'string' || combo.length > 40) return null;
  const parts = combo.toLowerCase().replace(/\s+/g, '').split('+').filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const out = [];
  for (const p of parts) {
    if (VK[p] !== undefined) out.push(VK[p]);
    else if (/^[a-z0-9]$/.test(p)) out.push(p.toUpperCase().charCodeAt(0));
    else return null;
  }
  return out;
}

const SCRIPT = `
$ErrorActionPreference='SilentlyContinue'
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices;
public static class AliceIn {
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,int d,UIntPtr e);
 [DllImport("user32.dll")] public static extern void keybd_event(byte vk,byte sc,uint f,UIntPtr e);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
 delegate bool EnumProc(IntPtr h, IntPtr l);
 public struct RECT { public int L, T, R, B; }
 static string Proc(uint pid) { try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; } }
 static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString().Replace("|"," ").Replace("\\r"," ").Replace("\\n"," "); }
 static string Line(string tag, IntPtr h) {
  RECT r; GetWindowRect(h, out r); uint pid; GetWindowThreadProcessId(h, out pid);
  string st = IsIconic(h) ? "min" : IsZoomed(h) ? "max" : "normal";
  return tag + "|" + h.ToInt64() + "|" + r.L + "|" + r.T + "|" + (r.R - r.L) + "|" + (r.B - r.T) + "|" + pid + "|" + Proc(pid) + "|" + st + "|" + Title(h);
 }
 public static string Foreground() { return Line("FG", GetForegroundWindow()); }
 public static string Windows() {
  var list = new List<string>();
  EnumWindows((h, l) => {
   if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
   if ((GetWindowLong(h, -20) & 0x80) != 0) return true;           // tool windows
   if (GetWindow(h, 4) != IntPtr.Zero) return true;                  // owned popups
   int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // hidden store apps
   list.Add(Line("W", h)); return list.Count < 60;
  }, IntPtr.Zero);
  return string.Join("\\n", list);
 }
 public static void Focus(long hw) { var h = new IntPtr(hw); if (IsIconic(h)) ShowWindow(h, 9); keybd_event(0x12,0,0,UIntPtr.Zero); keybd_event(0x12,0,2,UIntPtr.Zero); SetForegroundWindow(h); }
 public static void Show(long hw, int cmd) { ShowWindow(new IntPtr(hw), cmd); }
 public static void Place(long hw, int x, int y, int w, int hh) { var h = new IntPtr(hw); ShowWindow(h, 9); SetWindowPos(h, IntPtr.Zero, x, y, w, hh, 0x0004 | 0x0040); }
 public static void Close(long hw) { PostMessage(new IntPtr(hw), 0x0010, IntPtr.Zero, IntPtr.Zero); }
}
"@
$ext=@(${[...EXTENDED].join(',')})
function Down($b){ [AliceIn]::mouse_event($b,0,0,0,[UIntPtr]::Zero) }
while(($l=[Console]::In.ReadLine()) -ne $null){
 $p=$l.Split(' ')
 switch($p[0]){
  'click' { [AliceIn]::SetCursorPos([int]$p[1],[int]$p[2]) | Out-Null; Start-Sleep -Milliseconds 60; Down 2; Down 4 }
  'dbl'   { [AliceIn]::SetCursorPos([int]$p[1],[int]$p[2]) | Out-Null; Start-Sleep -Milliseconds 60; Down 2; Down 4; Start-Sleep -Milliseconds 70; Down 2; Down 4 }
  'right' { [AliceIn]::SetCursorPos([int]$p[1],[int]$p[2]) | Out-Null; Start-Sleep -Milliseconds 60; Down 8; Down 16 }
  'move'  { [AliceIn]::SetCursorPos([int]$p[1],[int]$p[2]) | Out-Null }
  'wheel' { [AliceIn]::mouse_event(0x800,0,0,[int]$p[1],[UIntPtr]::Zero) }
  'fg'    { [Console]::Out.WriteLine([AliceIn]::Foreground()) }
  'wins'  { [Console]::Out.WriteLine([AliceIn]::Windows()) }
  'focus' { [AliceIn]::Focus([long]$p[1]) }
  'show'  { [AliceIn]::Show([long]$p[1],[int]$p[2]) }
  'place' { [AliceIn]::Place([long]$p[1],[int]$p[2],[int]$p[3],[int]$p[4],[int]$p[5]) }
  'close' { [AliceIn]::Close([long]$p[1]) }
  'keys'  { $v=@($p[1].Split(',') | ForEach-Object { [byte][int]$_ })
            foreach($k in $v){ $f=0; if($ext -contains $k){$f=1}; [AliceIn]::keybd_event($k,0,$f,[UIntPtr]::Zero) }
            [array]::Reverse($v)
            foreach($k in $v){ $f=2; if($ext -contains $k){$f=3}; [AliceIn]::keybd_event($k,0,$f,[UIntPtr]::Zero) } }
 }
 [Console]::Out.WriteLine('ok')
}`;

let proc = null, queue = Promise.resolve();
function helper() {
  if (proc && proc.exitCode === null) return proc;
  const file = path.join(os.tmpdir(), 'alice-input-v2.ps1');
  fs.writeFileSync(file, SCRIPT);
  proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  proc.on('error', () => { proc = null; });
  proc.stdin.on('error', () => {});
  return proc;
}
function send(line) {
  const job = queue.then(() => new Promise((resolve) => {
    const p = helper();
    if (!p || !p.stdout) { resolve(null); return; }
    let buf = '', data = null;
    const done = () => { clearTimeout(t); p.stdout.off('data', onData); resolve(data); };
    const onData = (d) => {
      buf += String(d);
      for (const l of buf.split(/\r?\n/).slice(0, -1)) { if (l.startsWith('FG|')) data = l; else if (l.startsWith('W|')) (data = Array.isArray(data) ? data : []).push(l); if (l.trim() === 'ok') { done(); return; } }
      buf = buf.slice(buf.lastIndexOf('\n') + 1);
    };
    const t = setTimeout(done, 8000);
    p.stdout.on('data', onData);
    p.stdin.write(line + '\n');
  }));
  queue = job.catch(() => {});
  return job;
}

/** "FG|hwnd|x|y|w|h|pid|process|state|title" (or "W|...") -> object. Exported for tests. */
function parseWindow(line) {
  if (typeof line !== 'string' || !/^(FG|W)\|/.test(line)) return null;
  const [, hwnd, x, y, w, h, pid, proc, st, ...title] = line.split('|');
  return { hwnd: String(hwnd), x: +x, y: +y, width: +w, height: +h, pid: +pid, process: proc || '', state: st || 'normal', title: title.join('|').trim() };
}
const parseForeground = parseWindow;

const int = (n) => Math.round(Number(n));
const hwndArg = (h) => { const s = String(h); if (!/^\d{1,20}$/.test(s)) throw Error('bad window'); return s; };
module.exports = {
  parseKeys, parseForeground, parseWindow,
  foreground: async () => parseWindow(await send('fg')),
  windows: async () => { const d = await send('wins'); return (Array.isArray(d) ? d : []).map(parseWindow).filter(Boolean); },
  focusWindow: (hwnd) => send(`focus ${hwndArg(hwnd)}`),
  showWindow: (hwnd, cmd) => send(`show ${hwndArg(hwnd)} ${int(cmd)}`),
  placeWindow: (hwnd, x, y, w, h) => send(`place ${hwndArg(hwnd)} ${int(x)} ${int(y)} ${int(w)} ${int(h)}`),
  closeWindow: (hwnd) => send(`close ${hwndArg(hwnd)}`),
  click: (x, y) => send(`click ${int(x)} ${int(y)}`),
  doubleClick: (x, y) => send(`dbl ${int(x)} ${int(y)}`),
  rightClick: (x, y) => send(`right ${int(x)} ${int(y)}`),
  move: (x, y) => send(`move ${int(x)} ${int(y)}`),
  wheel: (notches) => send(`wheel ${int(Math.max(-15, Math.min(15, notches)) * 120)}`),
  keys: (vks) => send(`keys ${vks.map(int).join(',')}`),
  warm: () => { try { helper(); } catch {} },
  stop: () => { try { proc?.kill(); } catch {} proc = null; },
};
