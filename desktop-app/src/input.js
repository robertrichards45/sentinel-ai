// Mouse, keyboard, window management, and UI Automation for Alice on Windows.
// Hardened: Per-Monitor DPI-Aware v2, separate foreground vs background UIA control tables (no race),
// request-ID-tagged framing (no stdout desync after timeout), private helper directory (no tmpdir hijack),
// and immediate exit wakeup on helper crash.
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
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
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
 [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
 [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
 [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 delegate bool EnumProc(IntPtr h, IntPtr l);
 public struct RECT { public int L, T, R, B; }
 static string Proc(uint pid) { try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; } }
 static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString().Replace("|"," ").Replace("\\r"," ").Replace("\\n"," "); }
 static string Line(string tag, IntPtr h) {
  RECT r; GetWindowRect(h, out r); uint pid; GetWindowThreadProcessId(h, out pid);
  string st = IsIconic(h) ? "min" : IsZoomed(h) ? "max" : "normal";
  return tag + "|" + h.ToInt64() + "|" + r.L + "|" + r.T + "|" + (r.R - r.L) + "|" + (r.B - r.T) + "|" + pid + "|" + Proc(pid) + "|" + st + "|" + Title(h);
 }
 public static void InitDpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {} }
 public static string Foreground() { return Line("FG", GetForegroundWindow()); }
 public static string Windows() {
  var list = new List<string>();
  EnumWindows((h, l) => {
   if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
   if ((GetWindowLong(h, -20) & 0x80) != 0) return true;
   if (GetWindow(h, 4) != IntPtr.Zero) return true;
   int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
   list.Add(Line("W", h)); return list.Count < 60;
  }, IntPtr.Zero);
  return string.Join("\\n", list);
 }
 public static string Front(long hw) {
  var h = new IntPtr(hw); if (IsIconic(h)) ShowWindow(h, 9);
  IntPtr fg = GetForegroundWindow(); uint pid; uint fgT = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, out pid); uint me = GetCurrentThreadId();
  bool att = fgT != 0 && fgT != me && AttachThreadInput(me, fgT, true);
  BringWindowToTop(h); SetForegroundWindow(h);
  if (att) AttachThreadInput(me, fgT, false);
  return Line("FG", GetForegroundWindow());
 }
 public static void Focus(long hw) { Front(hw); }
 public static void AllowAny() { AllowSetForegroundWindow(-1); }
 public static void Show(long hw, int cmd) { ShowWindow(new IntPtr(hw), cmd); }
 public static void Place(long hw, int x, int y, int w, int hh) { var h = new IntPtr(hw); ShowWindow(h, 9); SetWindowPos(h, IntPtr.Zero, x, y, w, hh, 0x0004 | 0x0040); }
 public static void Close(long hw) { PostMessage(new IntPtr(hw), 0x0010, IntPtr.Zero, IntPtr.Zero); }
 [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
 public struct POINT { public int X, Y; }
 public static void Glide(int x, int y, int ms) {
  POINT a; GetCursorPos(out a);
  int n = Math.Max(1, ms / 16);
  for (int i = 1; i <= n; i++) { double t = (double)i / n; t = t < 0.5 ? 2*t*t : 1 - Math.Pow(-2*t + 2, 2) / 2;
   SetCursorPos(a.X + (int)Math.Round((x - a.X) * t), a.Y + (int)Math.Round((y - a.Y) * t)); System.Threading.Thread.Sleep(16); }
 }
}
"@
[AliceIn]::InitDpi()
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
Add-Type -ReferencedAssemblies ([System.Windows.Automation.AutomationElement].Assembly.Location),([System.Windows.Automation.ControlType].Assembly.Location),([System.Windows.Point].Assembly.Location) @"
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Windows.Automation;
public static class AliceUia {
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] static extern void mouse_event(uint f,uint dx,uint dy,int d,UIntPtr e);
 // Separate foreground vs background lists prevent concurrent tasks from clobbering each other's control IDs.
 static List<AutomationElement> fgLast = new List<AutomationElement>();
 static List<AutomationElement> bgLast = new List<AutomationElement>();
 static readonly Dictionary<ControlType,string> Kinds = new Dictionary<ControlType,string> {
  {ControlType.Button,"button"},{ControlType.SplitButton,"button"},{ControlType.MenuItem,"menu item"},{ControlType.Hyperlink,"link"},
  {ControlType.TabItem,"tab"},{ControlType.ListItem,"list item"},{ControlType.TreeItem,"tree item"},{ControlType.CheckBox,"checkbox"},
  {ControlType.RadioButton,"option"},{ControlType.Edit,"text box"},{ControlType.ComboBox,"dropdown"},{ControlType.DataItem,"row"}};
 static string Clean(string t) { if (t == null) return ""; t = t.Replace("|"," ").Replace("\\r"," ").Replace("\\n"," ").Trim(); return t.Length > 70 ? t.Substring(0,70) : t; }
 static string WalkInto(IntPtr h, List<AutomationElement> target) {
  target.Clear();
  var outp = new List<string>();
  if (h == IntPtr.Zero) return "";
  AutomationElement root; try { root = AutomationElement.FromHandle(h); } catch { return ""; }
  var walker = TreeWalker.ControlViewWalker; var sw = Stopwatch.StartNew();
  var queue = new Queue<AutomationElement>(); queue.Enqueue(root); int seen = 0;
  while (queue.Count > 0 && sw.ElapsedMilliseconds < 1400 && seen < 4000 && target.Count < 150) {
   var e = queue.Dequeue(); seen++;
   try {
    var c = e.Current; string kind;
    if (e != root && Kinds.TryGetValue(c.ControlType, out kind) && !c.IsOffscreen && c.IsEnabled && !c.IsPassword) {
     string name = Clean(c.Name);
     if (name.Length > 0 || c.ControlType == ControlType.Edit) { target.Add(e); outp.Add("E|" + (target.Count - 1) + "|" + kind + "|" + (name.Length > 0 ? name : "(unnamed)")); }
    }
    if (c.IsOffscreen && e != root) continue;
    var ch = walker.GetFirstChild(e); while (ch != null) { queue.Enqueue(ch); ch = walker.GetNextSibling(ch); }
   } catch { }
  }
  return string.Join("\\n", outp);
 }
 public static string List() { return WalkInto(GetForegroundWindow(), fgLast); }
 public static string ListFor(IntPtr h) { return WalkInto(h, bgLast); }
 public static string PressBg(int i) {
  if (i < 0 || i >= bgLast.Count) return "P|no|That control isn't on the list any more; look again.";
  var e = bgLast[i];
  try {
   object pat;
   if (e.TryGetCurrentPattern(InvokePattern.Pattern, out pat)) { ((InvokePattern)pat).Invoke(); return "P|ok|pressed"; }
   if (e.TryGetCurrentPattern(TogglePattern.Pattern, out pat)) { ((TogglePattern)pat).Toggle(); return "P|ok|toggled"; }
   if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat)) { ((SelectionItemPattern)pat).Select(); return "P|ok|selected"; }
   if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out pat)) { ((ExpandCollapsePattern)pat).Expand(); return "P|ok|opened"; }
   return "P|no|This control only works with a real click, so it needs the screen (an on-screen task).";
  } catch (Exception x) { return "P|no|" + Clean(x.Message); }
 }
 public static string SetText(int i, string b64) {
  if (i < 0 || i >= bgLast.Count) return "P|no|That control isn't on the list any more; look again.";
  var e = bgLast[i];
  try {
   if (e.Current.IsPassword) return "P|no|That is a password box; the user types it.";
   object pat;
   if (e.TryGetCurrentPattern(ValuePattern.Pattern, out pat)) { var v = (ValuePattern)pat; if (v.Current.IsReadOnly) return "P|no|That box is read-only."; v.SetValue(System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(b64))); return "P|ok|filled in"; }
   return "P|no|This box can't be filled in the background; it needs the screen.";
  } catch (Exception x) { return "P|no|" + Clean(x.Message); }
 }
 public static string Press(int i) {
  if (i < 0 || i >= fgLast.Count) return "P|no|That control isn't on the list any more; look again.";
  var e = fgLast[i];
  try {
   object pat;
   if (e.Current.ControlType == ControlType.Edit) { e.SetFocus(); return "P|ok|focused"; }
   if (e.TryGetCurrentPattern(InvokePattern.Pattern, out pat)) { ((InvokePattern)pat).Invoke(); return "P|ok|pressed"; }
   if (e.TryGetCurrentPattern(TogglePattern.Pattern, out pat)) { ((TogglePattern)pat).Toggle(); return "P|ok|toggled"; }
   if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat)) { ((SelectionItemPattern)pat).Select(); return "P|ok|selected"; }
   if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out pat)) { ((ExpandCollapsePattern)pat).Expand(); return "P|ok|opened"; }
   System.Windows.Point pt;
   if (e.TryGetClickablePoint(out pt)) { SetCursorPos((int)pt.X,(int)pt.Y); System.Threading.Thread.Sleep(60); mouse_event(2,0,0,0,UIntPtr.Zero); mouse_event(4,0,0,0,UIntPtr.Zero); return "P|ok|clicked"; }
   return "P|no|It can't be pressed.";
  } catch (Exception x) { return "P|no|" + Clean(x.Message); }
 }
}
"@
$ext=@(${[...EXTENDED].join(',')})
function Down($b){ [AliceIn]::mouse_event($b,0,0,0,[UIntPtr]::Zero) }
while(($l=[Console]::In.ReadLine()) -ne $null){
 $p=$l.Split(' ')
 if($p.Length -lt 2){ continue }
 $reqId=$p[0]
 $cmd=$p[1]
 switch($cmd){
  'click' { [AliceIn]::SetCursorPos([int]$p[2],[int]$p[3]) | Out-Null; Start-Sleep -Milliseconds 60; Down 2; Down 4 }
  'dbl'   { [AliceIn]::SetCursorPos([int]$p[2],[int]$p[3]) | Out-Null; Start-Sleep -Milliseconds 60; Down 2; Down 4; Start-Sleep -Milliseconds 70; Down 2; Down 4 }
  'right' { [AliceIn]::SetCursorPos([int]$p[2],[int]$p[3]) | Out-Null; Start-Sleep -Milliseconds 60; Down 8; Down 16 }
  'move'  { [AliceIn]::SetCursorPos([int]$p[2],[int]$p[3]) | Out-Null }
  'glide' { [AliceIn]::Glide([int]$p[2],[int]$p[3],[int]$p[4]) }
  'wheel' { [AliceIn]::mouse_event(0x800,0,0,[int]$p[2],[UIntPtr]::Zero) }
  'fg'    { [Console]::Out.WriteLine([AliceIn]::Foreground()) }
  'wins'  { [Console]::Out.WriteLine([AliceIn]::Windows()) }
  'focus' { [AliceIn]::Focus([long]$p[2]) }
  'front' { [Console]::Out.WriteLine([AliceIn]::Front([long]$p[2])) }
  'allowfg' { [AliceIn]::AllowAny() }
  'show'  { [AliceIn]::Show([long]$p[2],[int]$p[3]) }
  'place' { [AliceIn]::Place([long]$p[2],[int]$p[3],[int]$p[4],[int]$p[5],[int]$p[6]) }
  'close' { [AliceIn]::Close([long]$p[2]) }
  'uia'   { [Console]::Out.WriteLine([AliceUia]::List()) }
  'press' { [Console]::Out.WriteLine([AliceUia]::Press([int]$p[2])) }
  'uiaw'  { [Console]::Out.WriteLine([AliceUia]::ListFor([IntPtr][long]$p[2])) }
  'pressbg' { [Console]::Out.WriteLine([AliceUia]::PressBg([int]$p[2])) }
  'settext' { [Console]::Out.WriteLine([AliceUia]::SetText([int]$p[2], $p[3])) }
  'keys'  { $v=@($p[2].Split(',') | ForEach-Object { [byte][int]$_ })
            foreach($k in $v){ $f=0; if($ext -contains $k){$f=1}; [AliceIn]::keybd_event($k,0,$f,[UIntPtr]::Zero) }
            [array]::Reverse($v)
            foreach($k in $v){ $f=2; if($ext -contains $k){$f=3}; [AliceIn]::keybd_event($k,0,$f,[UIntPtr]::Zero) } }
 }
 [Console]::Out.WriteLine("OK|" + $reqId)
}`;

let proc = null, queue = Promise.resolve(), reqSeq = 0;
let helperDir = path.join(os.homedir(), '.alice-desktop-helpers');
let glideMs = 150;
const glideTo = (x, y) => (glideMs > 0 ? send(`glide ${Math.round(x)} ${Math.round(y)} ${glideMs}`) : Promise.resolve());

function setHelperDir(dir) { if (dir) helperDir = dir; }

function helper() {
  if (proc && proc.exitCode === null) return proc;
  fs.mkdirSync(helperDir, { recursive: true, mode: 0o700 });
  const file = path.join(helperDir, 'alice-input-v7.ps1');
  fs.writeFileSync(file, SCRIPT, { mode: 0o600 });
  proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  proc.on('error', () => { proc = null; });
  proc.stdin.on('error', () => {});
  return proc;
}

function send(line) {
  const job = queue.then(() => new Promise((resolve) => {
    const p = helper();
    if (!p || !p.stdout) { resolve(null); return; }
    const id = ++reqSeq;
    const expectedOk = `OK|${id}`;
    let buf = '', data = null, finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(t);
      p.stdout.off('data', onData);
      p.off('exit', onExit);
      resolve(data);
    };
    const onExit = () => { proc = null; done(); };
    const onData = (d) => {
      buf += String(d);
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const l of lines) {
        if (l.startsWith('FG|') || l.startsWith('P|')) data = l;
        else if (l.startsWith('W|') || l.startsWith('E|')) (data = Array.isArray(data) ? data : []).push(l);
        if (l.trim() === expectedOk) { done(); return; }
      }
    };
    const t = setTimeout(done, 8000);
    p.stdout.on('data', onData);
    p.once('exit', onExit);
    p.stdin.write(`${id} ${line}\n`);
  }));
  queue = job.catch(() => {});
  return job;
}

function parseControl(line) {
  if (typeof line !== 'string' || !line.startsWith('E|')) return null;
  const [, id, kind, ...name] = line.split('|');
  if (!/^\d+$/.test(id)) return null;
  return { id: +id, kind: kind || '', name: name.join('|').trim() };
}

function parseWindow(line) {
  if (typeof line !== 'string' || !/^(FG|W)\|/.test(line)) return null;
  const [, hwnd, x, y, w, h, pid, procName, st, ...title] = line.split('|');
  return { hwnd: String(hwnd), x: +x, y: +y, width: +w, height: +h, pid: +pid, process: procName || '', state: st || 'normal', title: title.join('|').trim() };
}
const parseForeground = parseWindow;

const int = (n) => Math.round(Number(n));
const hwndArg = (h) => { const s = String(h); if (!/^\d{1,20}$/.test(s)) throw Error('bad window'); return s; };
module.exports = {
  parseKeys, parseForeground, parseWindow, parseControl, setHelperDir,
  controls: async () => { const d = await send('uia'); return (Array.isArray(d) ? d : []).filter((l) => l.startsWith('E|')).map(parseControl).filter(Boolean); },
  controlsOf: async (hwnd) => { const d = await send(`uiaw ${hwndArg(hwnd)}`); return (Array.isArray(d) ? d : []).filter((l) => l.startsWith('E|')).map(parseControl).filter(Boolean); },
  pressBg: async (id) => { const d = await send(`pressbg ${Math.max(0, Math.min(999, int(id)))}`); const [, ok, ...msg] = String(d || 'P|no|No answer from the PC.').split('|'); return { ok: ok === 'ok', how: msg.join('|') }; },
  setText: async (id, text) => { const d = await send(`settext ${Math.max(0, Math.min(999, int(id)))} ${Buffer.from(String(text).slice(0, 4000), 'utf8').toString('base64')}`); const [, ok, ...msg] = String(d || 'P|no|No answer from the PC.').split('|'); return { ok: ok === 'ok', how: msg.join('|') }; },
  press: async (id) => { const d = await send(`press ${Math.max(0, Math.min(999, int(id)))}`); const [, ok, ...msg] = String(d || 'P|no|No answer from the PC.').split('|'); return { ok: ok === 'ok', how: msg.join('|') }; },
  foreground: async () => parseWindow(await send('fg')),
  windows: async () => { const d = await send('wins'); return (Array.isArray(d) ? d : []).map(parseWindow).filter(Boolean); },
  focusWindow: (hwnd) => send(`focus ${hwndArg(hwnd)}`),
  front: async (hwnd) => parseWindow(await send(`front ${hwndArg(hwnd)}`)),
  allowForeground: () => send('allowfg'),
  showWindow: (hwnd, cmd) => send(`show ${hwndArg(hwnd)} ${int(cmd)}`),
  placeWindow: (hwnd, x, y, w, h) => send(`place ${hwndArg(hwnd)} ${int(x)} ${int(y)} ${int(w)} ${int(h)}`),
  closeWindow: (hwnd) => send(`close ${hwndArg(hwnd)}`),
  click: async (x, y) => { await glideTo(x, y); return send(`click ${int(x)} ${int(y)}`); },
  doubleClick: async (x, y) => { await glideTo(x, y); return send(`dbl ${int(x)} ${int(y)}`); },
  rightClick: async (x, y) => { await glideTo(x, y); return send(`right ${int(x)} ${int(y)}`); },
  move: async (x, y) => { await glideTo(x, y); return send(`move ${int(x)} ${int(y)}`); },
  setCursorSpeed: (speed) => { const ms = { instant: 0, fastest: 0, fast: 150, normal: 350, slow: 800 }[speed]; if (ms === undefined) return false; glideMs = ms; return true; },
  cursorSpeed: () => glideMs,
  wheel: (notches) => send(`wheel ${int(Math.max(-15, Math.min(15, notches)) * 120)}`),
  keys: (vks) => send(`keys ${vks.map(int).join(',')}`),
  warm: () => { try { helper(); } catch {} },
  stop: () => { try { proc?.kill(); } catch {} proc = null; },
};
