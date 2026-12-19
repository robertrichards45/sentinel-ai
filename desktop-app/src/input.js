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
using System; using System.Runtime.InteropServices;
public static class AliceIn {
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,int d,UIntPtr e);
 [DllImport("user32.dll")] public static extern void keybd_event(byte vk,byte sc,uint f,UIntPtr e);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 public struct RECT { public int L, T, R, B; }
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
  'fg'    { $h=[AliceIn]::GetForegroundWindow(); $r=New-Object AliceIn+RECT; [AliceIn]::GetWindowRect($h,[ref]$r) | Out-Null
            $sb=New-Object System.Text.StringBuilder 512; [AliceIn]::GetWindowText($h,$sb,512) | Out-Null
            $procId=[uint32]0; [AliceIn]::GetWindowThreadProcessId($h,[ref]$procId) | Out-Null
            $pn=''; try { $pn=(Get-Process -Id $procId).ProcessName } catch {}
            $t=$sb.ToString() -replace '[\r\n|]',' '
            [Console]::Out.WriteLine("FG|$($r.L)|$($r.T)|$($r.R-$r.L)|$($r.B-$r.T)|$procId|$pn|$t") }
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
  const file = path.join(os.tmpdir(), 'alice-input-v1.ps1');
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
      for (const l of buf.split(/\r?\n/).slice(0, -1)) { if (l.startsWith('FG|')) data = l; if (l.trim() === 'ok') { done(); return; } }
      buf = buf.slice(buf.lastIndexOf('\n') + 1);
    };
    const t = setTimeout(done, 8000);
    p.stdout.on('data', onData);
    p.stdin.write(line + '\n');
  }));
  queue = job.catch(() => {});
  return job;
}

/** "FG|x|y|w|h|pid|process|title" -> object. Exported for tests. */
function parseForeground(line) {
  if (typeof line !== 'string' || !line.startsWith('FG|')) return null;
  const [, x, y, w, h, pid, proc, ...title] = line.split('|');
  return { x: +x, y: +y, width: +w, height: +h, pid: +pid, process: proc || '', title: title.join('|').trim() };
}

const int = (n) => Math.round(Number(n));
module.exports = {
  parseKeys, parseForeground,
  foreground: async () => parseForeground(await send('fg')),
  click: (x, y) => send(`click ${int(x)} ${int(y)}`),
  doubleClick: (x, y) => send(`dbl ${int(x)} ${int(y)}`),
  rightClick: (x, y) => send(`right ${int(x)} ${int(y)}`),
  move: (x, y) => send(`move ${int(x)} ${int(y)}`),
  wheel: (notches) => send(`wheel ${int(Math.max(-15, Math.min(15, notches)) * 120)}`),
  keys: (vks) => send(`keys ${vks.map(int).join(',')}`),
  warm: () => { try { helper(); } catch {} },
  stop: () => { try { proc?.kill(); } catch {} proc = null; },
};
