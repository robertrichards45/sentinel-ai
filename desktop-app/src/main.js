// Alice for Windows.
// Alice's presence is a small floating orb (bottom-right, above the taskbar). Her "engine" is the Desktop Alice
// page from her server, running in a hidden panel window that keeps listening for throws and talking. Clicking
// the orb opens that panel as a compact floating window; it tucks away again when you click elsewhere.
// The page can ask this app for a fixed set of PC actions (src/actions.js), nothing else.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, session, desktopCapturer, screen, clipboard, globalShortcut, Notification, powerMonitor, powerSaveBlocker, crashReporter, safeStorage } = require('electron');
try { crashReporter.start({ uploadToServer: false }); } catch {} // crash dumps stay on this PC (Alice folder\\Crashpad)
const path = require('node:path');
const fs = require('node:fs');
const actions = require('./actions');
const input = require('./input');
const place = require('./placement');
const { createGovernance } = require('./governance');
const filesMod = require('./files');
const { createDesktopCalendar } = require('./calendar');
const { startWake } = require('./wake');
const { autoUpdater } = require('electron-updater');

const SERVER = process.env.ALICE_SERVER || 'https://alice-server-production-4be3ccd5.up.railway.app';
const ORIGIN = new URL(SERVER).origin;
const hidden = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
// Alice talks and listens on her own when thrown over, without a click first.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('com.robert.alice.desktop');

// ---------- settings ----------
const DEFAULTS = {
  orbSize: 44, orbOpacity: 1, clickThrough: false, orbHidden: false, autoHideFullScreen: false, pinned: false,
  privacy: false, paused: false, sleeping: false, micMuted: false, screenAware: true, orbSpot: null, startWithWindows: undefined,
  wakeWord: true, wakePhrase: 'hey alice', wakeConfidence: 0.8, settingsVersion: 2, keepAwake: true,
  shortcuts: { panel: 'Control+Alt+A', talk: 'Control+Alt+Space', stop: 'Control+Alt+X' },
};
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };
const gov = createGovernance(path.join(app.getPath('userData'), 'governance.json'));
const desktopCal = createDesktopCalendar({
  filePath: path.join(app.getPath('userData'), 'calendar-cache.json'),
  credPath: path.join(app.getPath('userData'), 'icloud-caldav.cred'),
  safeStorage,
});
// Background calendar sync independent of active voice/panel (every 5 min when connected)
setInterval(() => { if (desktopCal.snapshot().sync.connected && !settings.privacy) desktopCal.syncNow().catch(() => {}); }, 5 * 60 * 1000);

// ---------- a small log (Alice folder\alice.log) so problems like "she keeps turning off" can be traced ----------
// Only events and errors: never what's said, typed or on screen.
const LOG = path.join(app.getPath('userData'), 'alice.log');
function log(...parts) {
  try {
    const line = new Date().toISOString() + ' ' + parts.map((p) => typeof p === 'string' ? p : JSON.stringify(p)).join(' ').replace(/\s+/g, ' ').slice(0, 400) + '\n';
    fs.appendFileSync(LOG, line);
    if (fs.statSync(LOG).size > 1_000_000) { const t = fs.readFileSync(LOG, 'utf8'); fs.writeFileSync(LOG, t.slice(t.length / 2)); }
  } catch {}
}
process.on('uncaughtException', (e) => log('main error', String(e?.stack || e).slice(0, 300)));
process.on('unhandledRejection', (e) => log('main rejection', String(e?.stack || e).slice(0, 300)));
try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; settings.shortcuts = { ...DEFAULTS.shortcuts, ...(settings.shortcuts || {}) }; } catch {}
// v2: the orb stays visible unless you choose otherwise (1.3 hid it during full-screen apps by default).
if (!(settings.settingsVersion >= 2)) settings = { ...settings, autoHideFullScreen: false, orbHidden: false, settingsVersion: 2 };
const save = (patch) => { settings = { ...settings, ...patch }; try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {} };

let win = null, orb = null, overlay = null, tray = null, quitting = false, driving = false, lastEsc = 0;
let pageState = 'standby', approval = false, lastForeground = null, fullScreenHidden = false, screenLocked = false;
powerMonitor?.on?.('lock-screen', () => { screenLocked = true; });
powerMonitor?.on?.('unlock-screen', () => { screenLocked = false; });
let wake = null, wakeStatus = 'off', convoOn = false, aliceHere = false, fgMisses = 0;

function icon() {
  const p = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
}
const box = () => Math.round(settings.orbSize * 2); // the window around the orb leaves room for its glow and ring

// ---------- the orb ----------
function orbState() {
  if (settings.privacy) return 'privacy';
  if (settings.paused) return 'paused';
  if (approval) return 'approval';
  if (driving) return 'executing';
  if (!aliceHere && pageState === 'standby') return 'away';
  return pageState;
}
function pushOrbState() { orb?.webContents.send('orb:state', { state: orbState() }); tray?.setToolTip(`Alice · ${orbState()}`); }

function createOrb() {
  const b = box();
  const pos = place.restore(settings.orbSpot, screen.getAllDisplays(), screen.getPrimaryDisplay(), b);
  orb = new BrowserWindow({
    width: b, height: b, x: pos.x, y: pos.y, frame: false, transparent: true, resizable: false, movable: true,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'orb-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: true },
  });
  orb.setAlwaysOnTop(true, 'screen-saver');
  orb.setOpacity(settings.orbOpacity);
  orb.setIgnoreMouseEvents(!!settings.clickThrough, { forward: true });
  orb.loadFile(path.join(__dirname, 'orb.html'));
  orb.once('ready-to-show', () => { if (!settings.orbHidden && !settings.sleeping) orb.showInactive(); pushOrbState(); });
}
function placeOrb() {
  if (!orb) return;
  const b = box();
  orb.setBounds({ ...place.restore(settings.orbSpot, screen.getAllDisplays(), screen.getPrimaryDisplay(), b), width: b, height: b });
}
// Settings Alice can change when you ask out loud; each returns what it is now, so she can confirm it.
function applySetting(name, value) {
  const v = String(value ?? '').toLowerCase();
  const on = /^(on|yes|true|enable|show|start)$/.test(v), off = /^(off|no|false|disable|hide|stop)$/.test(v);
  switch (String(name)) {
    case 'orb_size': { const n = /small|tiny|smaller/.test(v) ? 32 : /large|big|bigger/.test(v) ? 64 : /medium|normal/.test(v) ? 44 : null; if (!n) return { ok: false, text: 'Sizes: small, medium, large.' }; save({ orbSize: n }); placeOrb(); return { ok: true, text: `Orb size is now ${n === 32 ? 'small' : n === 44 ? 'medium' : 'large'}.` }; }
    case 'orb_monitor': {
      const ds = screen.getAllDisplays(); if (ds.length < 2) return { ok: false, text: 'Only one monitor is connected.' };
      const b = orb.getBounds(), cur = place.displayFor({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, ds);
      const idx = /^\d$/.test(v) ? Number(v) - 1 : (ds.findIndex((d) => d.id === cur.id) + 1) % ds.length;
      const d = ds[idx]; if (!d) return { ok: false, text: 'That monitor isn’t connected.' };
      const wa = d.workArea, p = place.settle({ x: wa.x + wa.width - b.width - 24, y: wa.y + wa.height - b.height - 24, width: b.width, height: b.height }, wa, b.width);
      orb.setBounds({ ...p, width: b.width, height: b.height }); save({ orbSpot: place.remember(p, ds, b.width) });
      return { ok: true, text: `Moved to monitor ${idx + 1}.` };
    }
    case 'screen_awareness': if (!on && !off) break; save({ screenAware: on }); tell('screen', on); return { ok: true, text: on ? 'I can look at your screen again when you ask.' : 'I won’t look at your screen until you turn it back on.' };
    case 'gaming_mode': if (!on && !off) break; save({ autoHideFullScreen: on }); return { ok: true, text: on ? 'While a game or full-screen app is open, I’ll hide and stay quiet unless you call me.' : 'I’ll stay visible during full-screen apps.' };
    case 'wake_word': if (!on && !off) break; save({ wakeWord: on }); syncWake(); buildTray(); return { ok: true, text: on ? '“Hey Alice” is on.' : '“Hey Alice” is off; use the shortcut or click the orb.' };
    case 'notifications': if (!on && !off) break; save({ notifications: on }); return { ok: true, text: on ? 'Notifications are on.' : 'I won’t pop up notifications; I’ll just tell you.' };
    case 'orb_visible': if (!on && !off) break; setOrbVisible(on); return { ok: true, text: on ? 'Orb shown.' : 'Orb hidden; I’m still here.' };
    default: return { ok: false, text: 'I can change: orb_size, orb_monitor, screen_awareness, gaming_mode, wake_word, notifications, orb_visible.' };
  }
  return { ok: false, text: 'Say on or off.' };
}
function setOrbVisible(on) { save({ orbHidden: !on }); if (on && !fullScreenHidden) orb?.showInactive(); else orb?.hide(); buildTray(); }

let dragFrom = null;
ipcMain.on('orb:drag-start', () => { dragFrom = orb?.getBounds() ?? null; });
ipcMain.on('orb:drag', (_e, dx, dy) => { if (dragFrom && orb) orb.setBounds({ x: dragFrom.x + dx, y: dragFrom.y + dy, width: dragFrom.width, height: dragFrom.height }); });
ipcMain.on('orb:drag-end', () => {
  if (!orb) return;
  const b = orb.getBounds(), displays = screen.getAllDisplays();
  const d = place.displayFor({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, displays);
  const p = place.settle(b, d.workArea, b.width);
  orb.setBounds({ ...p, width: b.width, height: b.height });
  save({ orbSpot: place.remember(p, displays, b.width) });
  dragFrom = null;
  if (win?.isVisible()) positionPanel();
});
ipcMain.on('orb:click', () => togglePanel());
ipcMain.on('orb:flick', (_e, dir) => {
  if (dragFrom && orb) orb.setBounds(dragFrom); // a flick doesn't move the orb
  dragFrom = null;
  tell(dir === 'up' ? 'bring-here' : 'send-to-phone');
});
ipcMain.on('orb:menu', () => orbMenu().popup({ window: orb }));

// ---------- the panel (Alice's engine page) ----------
// Installed from a phone setup link? The installer saves its own file name (Alice-Setup-<code>.exe) next to the app;
// the code in it lets the page pair itself once. Read it once and delete it.
let startedFromInstaller = null;
function setupCodeFromInstaller() {
  try {
    const f = path.join(path.dirname(process.execPath), 'setup-from.txt');
    const text = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f);
    startedFromInstaller = String(text).trim().slice(0, 80) || 'installer';
    const m = /Alice-Setup-([A-HJ-NP-Z2-9]{8})/i.exec(text);
    return m ? m[1].toUpperCase() : null;
  } catch { return null; }
}
let firstLoadSetup = null;
function createPanel() {
  win = new BrowserWindow({
    width: 400, height: 620, show: false, frame: false, title: 'Alice', icon: icon(), backgroundColor: '#05060F',
    skipTaskbar: true, resizable: true, minWidth: 340, minHeight: 420, alwaysOnTop: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.removeMenu();
  win.loadURL(SERVER + '/desktop?host=windows' + (firstLoadSetup ? '&setup=' + firstLoadSetup : ''));
  if (firstLoadSetup) log('pairing from the phone setup link');
  firstLoadSetup = null;
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== ORIGIN) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on('blur', () => { if (!settings.pinned && !approval && !driving) setTimeout(() => { if (win && !win.isFocused() && !settings.pinned && !approval) win.hide(); }, 150); });
  let loadFailCount = 0;
  let panelReady = false;
  win.webContents.on('did-fail-load', (e, code, desc) => {
    panelReady = false;
    loadFailCount++;
    const delay = Math.min(30000, Math.round(2000 * Math.pow(1.5, Math.min(loadFailCount - 1, 6))));
    log('panel failed to load', code, desc, `retrying in ${delay}ms`);
    setTimeout(() => win && !win.isDestroyed() && win.loadURL(SERVER + '/desktop?host=windows'), delay);
  });
  win.webContents.on('render-process-gone', (e, d) => {
    panelReady = false;
    log('panel gone', d?.reason, d?.exitCode);
    setTimeout(() => win && !win.isDestroyed() && win.loadURL(SERVER + '/desktop?host=windows'), 1500);
  });
  win.webContents.on('unresponsive', () => {
    log('panel unresponsive; scheduling recovery check');
    setTimeout(() => {
      if (win && !win.isDestroyed() && win.webContents.isCrashed()) {
        log('panel crashed while unresponsive; reloading');
        win.loadURL(SERVER + '/desktop?host=windows');
      }
    }, 6000);
  });
  win.webContents.on('did-finish-load', () => { loadFailCount = 0; panelReady = true; log('panel loaded'); });
  // Background connectivity watchdog: ensure hidden panel recovers if ever left unloaded.
  setInterval(() => {
    if (!quitting && (!win || win.isDestroyed())) {
      log('panel missing; recreating');
      createPanel();
    } else if (!quitting && win && !panelReady && !win.webContents.isLoading()) {
      log('panel watchdog reloading unloaded page');
      win.loadURL(SERVER + '/desktop?host=windows');
    }
  }, 45000);
  // The page writes its own events as "[alice] ..." console lines (state changes, live voice opening/closing, errors).
  win.webContents.on('console-message', (e, level, message) => { const m = String(message ?? e?.message ?? ''); if (m.startsWith('[alice]') || level >= 2 || e?.level === 'error' || e?.level === 'warning') log('page', m.slice(0, 300)); });
}
function positionPanel() {
  if (!win || !orb) return;
  const o = orb.getBounds(), d = place.displayFor({ x: o.x + o.width / 2, y: o.y + o.height / 2 }, screen.getAllDisplays()), wa = d.workArea;
  const [w, h] = win.getSize();
  const x = o.x + o.width / 2 > wa.x + wa.width / 2 ? o.x - w - 4 : o.x + o.width + 4;
  const y = Math.min(Math.max(o.y + o.height - h, wa.y + 8), wa.y + wa.height - h - 8);
  win.setPosition(Math.round(Math.min(Math.max(x, wa.x + 8), wa.x + wa.width - w - 8)), Math.round(y));
}
function showPanel() { if (!win) return; positionPanel(); win.show(); win.focus(); }
function togglePanel() { if (win?.isVisible()) win.hide(); else showPanel(); }

// ---------- "Hey Alice" ----------
// Only the device Alice is on answers "Hey Alice": the computer listens only while she's here.
function wakeShouldListen() { return aliceHere && settings.wakeWord && !settings.privacy && !settings.paused && !settings.micMuted && !convoOn && !driving; }
function syncWake() {
  if (!settings.wakeWord) { wake?.stop(); wake = null; wakeStatus = 'off'; return; }
  if (!wake) wake = startWake({
    phrase: settings.wakePhrase,
    onWake: (conf) => {
      log('wake word heard', Math.round(conf * 100) / 100, wakeShouldListen() ? 'answering' : 'ignored');
      if (conf < settings.wakeConfidence || !wakeShouldListen()) return;
      wake.pause();
      tell('wake');
      orb?.webContents.send('orb:tip', 'Yes?');
    },
    onStatus: (st) => { if (st !== wakeStatus) log('wake word', st); wakeStatus = st; buildTray(); },
  });
  if (wakeShouldListen()) wake.resume(); else wake.pause();
}

// ---------- commands to the page ----------
const tell = (cmd, data) => win?.webContents.send('alice:command', { cmd, data });
function emergencyStop() {
  tell('stop');                    // page: stop speaking, stop listening, cancel the running task
  if (driving) win?.webContents.send('alice:stop');
  orb?.webContents.send('orb:tip', 'Stopped');
}
function setPrivacy(on) { save({ privacy: on }); tell('privacy', on); pushOrbState(); buildTray(); syncWake(); }
function setPaused(on) { save({ paused: on }); tell('pause', on); pushOrbState(); buildTray(); syncWake(); }
// "Off" = asleep: no orb, no microphone, no wake word, nothing on screen. She only keeps listening for your phone,
// so swiping her up on the iPhone switches her back on. "Quit completely" really closes her.
function turnOff() { log('turned off (asleep, waiting for the phone)'); save({ sleeping: true }); setPaused(true); orb?.hide(); win?.hide(); buildTray(); }
function turnOn(why) { if (!settings.sleeping) return; log('turned on', why || ''); save({ sleeping: false, orbHidden: false }); setPaused(false); placeOrb(); orb?.showInactive(); buildTray(); }
function setMic(muted) { save({ micMuted: muted }); tell('mic', !muted); buildTray(); syncWake(); }

function orbMenu() {
  const size = (n) => ({ label: n === 32 ? 'Small' : n === 44 ? 'Medium' : 'Large', type: 'radio', checked: settings.orbSize === n, click: () => { save({ orbSize: n }); placeOrb(); } });
  const opa = (v) => ({ label: `${Math.round(v * 100)}%`, type: 'radio', checked: settings.orbOpacity === v, click: () => { save({ orbOpacity: v }); orb.setOpacity(v); } });
  return Menu.buildFromTemplate([
    { label: 'Show conversation', click: () => showPanel() },
    { label: 'Show tasks', click: () => { showPanel(); tell('tasks'); } },
    { label: settings.paused ? 'Resume Alice' : 'Pause Alice', click: () => setPaused(!settings.paused) },
    { label: 'Mute microphone', type: 'checkbox', checked: settings.micMuted, click: (m) => setMic(m.checked) },
    { label: wakeStatus === 'unavailable' ? 'Listen for “Hey Alice” (Windows speech recognition unavailable)' : 'Listen for “Hey Alice”', type: 'checkbox', checked: settings.wakeWord, enabled: wakeStatus !== 'unavailable' || !settings.wakeWord, click: (m) => { save({ wakeWord: m.checked }); syncWake(); } },
    { label: 'Screen awareness', type: 'checkbox', checked: settings.screenAware, click: (m) => { save({ screenAware: m.checked }); tell('screen', m.checked); } },
    { label: 'Privacy mode', type: 'checkbox', checked: settings.privacy, click: (m) => setPrivacy(m.checked) },
    { type: 'separator' },
    { label: `Stop everything  (${settings.shortcuts.stop.replace('Control', 'Ctrl')})`, click: () => emergencyStop() },
    aliceHere ? { label: 'Send Alice to my phone  (flick the orb down)', click: () => tell('send-to-phone') } : { label: 'Bring Alice to this computer  (flick the orb up)', click: () => tell('bring-here') },
    { type: 'separator' },
    { label: 'Orb', submenu: [
      { label: 'Size', submenu: [size(32), size(44), size(64)] },
      { label: 'Transparency', submenu: [opa(1), opa(0.75), opa(0.5)] },
      { label: 'Click-through (turn off from the tray icon)', type: 'checkbox', checked: settings.clickThrough, click: (m) => { save({ clickThrough: m.checked }); orb.setIgnoreMouseEvents(m.checked, { forward: true }); buildTray(); } },
      { label: 'Hide during full-screen apps and games', type: 'checkbox', checked: settings.autoHideFullScreen, click: (m) => save({ autoHideFullScreen: m.checked }) },
      { label: 'Keep panel open (pin)', type: 'checkbox', checked: settings.pinned, click: (m) => save({ pinned: m.checked }) },
      { label: 'Move back to the corner', click: () => { save({ orbSpot: null }); placeOrb(); } },
      { label: 'Hide orb (Alice keeps working)', click: () => setOrbVisible(false) },
    ] },
    { type: 'separator' },
    { label: 'Show tasks', click: () => { showPanel(); tell('tasks'); } },
    { label: 'Open Alice log', click: () => shell.openPath(LOG) },
    settings.sleeping ? { label: 'Turn Alice on', click: () => turnOn('tray') } : { label: 'Turn Alice off (your phone can wake her)', click: turnOff },
    { label: 'Quit completely', click: () => { quitting = true; app.quit(); } },
  ]);
}

// Keep the PC reachable from the phone: while plugged in, Windows isn't allowed to sleep (the screen still turns off).
// On battery the normal sleep settings apply, so a laptop doesn't drain.
let awakeBlocker = null;
function applyKeepAwake() {
  const want = settings.keepAwake !== false && !(powerMonitor.isOnBatteryPower?.() ?? false);
  if (want && (awakeBlocker === null || !powerSaveBlocker.isStarted(awakeBlocker))) { awakeBlocker = powerSaveBlocker.start('prevent-app-suspension'); log('keeping the PC awake for the phone (plugged in)'); }
  else if (!want && awakeBlocker !== null) { try { powerSaveBlocker.stop(awakeBlocker); } catch {} awakeBlocker = null; log('normal sleep allowed'); }
}
function setKeepAwake(on) { save({ keepAwake: on }); applyKeepAwake(); buildTray(); }
function startWithWindows(on) { app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }); save({ startWithWindows: on }); buildTray(); }
function buildTray() {
  if (!tray) { tray = new Tray(icon().resize({ width: 16, height: 16 })); tray.on('click', () => showPanel()); }
  const on = app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
  tray.setToolTip(`Alice · ${orbState()}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show conversation', click: () => showPanel() },
    { label: settings.orbHidden ? 'Show orb' : 'Hide orb', click: () => setOrbVisible(settings.orbHidden) },
    ...(settings.clickThrough ? [{ label: 'Turn off orb click-through', click: () => { save({ clickThrough: false }); orb?.setIgnoreMouseEvents(false); buildTray(); } }] : []),
    { label: settings.paused ? 'Resume Alice' : 'Pause Alice', click: () => setPaused(!settings.paused) },
    { label: 'Privacy mode', type: 'checkbox', checked: settings.privacy, click: (m) => setPrivacy(m.checked) },
    { label: 'Stop everything', click: () => emergencyStop() },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: on, click: (m) => startWithWindows(m.checked) },
    { label: 'Keep PC awake for my phone (when plugged in)', type: 'checkbox', checked: settings.keepAwake !== false, click: (m) => setKeepAwake(m.checked) },
    settings.sleeping ? { label: 'Turn Alice on', click: () => turnOn('tray') } : { label: 'Turn Alice off (your phone can wake her)', click: turnOff },
    { label: 'Quit completely', click: () => { quitting = true; app.quit(); } },
  ]));
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const reg = (accel, fn) => { try { globalShortcut.register(accel, fn); } catch {} };
  reg(settings.shortcuts.panel, () => togglePanel());
  reg(settings.shortcuts.talk, () => tell('talk'));
  reg(settings.shortcuts.stop, () => emergencyStop());
  if (driving) reg('Escape', () => { const now = Date.now(); if (now - lastEsc < 700) emergencyStop(); lastEsc = now; });
}

// ---------- "Do it for me": Alice drives the PC, with a bar at the top showing what she's doing ----------
// ---------- on-screen pointer and captions (never takes clicks; left out of Alice's screenshots) ----------
let pointerWin = null;
function pointerWindow() {
  const d = screen.getPrimaryDisplay();
  if (!pointerWin || pointerWin.isDestroyed()) {
    pointerWin = new BrowserWindow({ ...d.bounds, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true, show: false, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'pointer-preload.js'), contextIsolation: true, sandbox: true } });
    pointerWin.setAlwaysOnTop(true, 'screen-saver');
    pointerWin.setIgnoreMouseEvents(true);
    pointerWin.setContentProtection(true);
    pointerWin.loadFile(path.join(__dirname, 'pointer.html'));
  } else pointerWin.setBounds(d.bounds);
  return pointerWin;
}
async function showPointer(p) {
  const w = pointerWindow();
  if (w.webContents.isLoading()) await new Promise((r) => w.webContents.once('did-finish-load', r));
  w.showInactive();
  w.webContents.send('pointer:show', p);
}
function showOverlay() {
  const { workArea } = screen.getPrimaryDisplay();
  if (!overlay) {
    overlay = new BrowserWindow({
      width: 560, height: 62, x: workArea.x + Math.round((workArea.width - 560) / 2), y: workArea.y + 6,
      frame: false, transparent: true, resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false,
      webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, sandbox: true },
    });
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setContentProtection(true); // left out of Alice's own screenshots
    overlay.loadFile(path.join(__dirname, 'overlay.html'));
  }
  overlay.showInactive();
}
// You take over by moving the mouse: during a task, any cursor movement Alice didn't make stops the task at once.
let takeoverTimer = null, aliceMovedAt = 0, aliceActing = 0;
const markAliceInput = () => { aliceMovedAt = Date.now(); };
function watchForTakeover() {
  clearInterval(takeoverTimer);
  let last = screen.getCursorScreenPoint();
  takeoverTimer = setInterval(() => {
    if (!driving) { clearInterval(takeoverTimer); return; }
    const p = screen.getCursorScreenPoint();
    const moved = Math.hypot(p.x - last.x, p.y - last.y);
    last = p;
    if (moved < 8 || aliceActing > 0 || Date.now() - aliceMovedAt < 900) return; // jitter, or Alice moving it herself
    log('you moved the mouse: task stopped');
    emergencyStop();
    orb?.webContents.send('orb:tip', 'You took over. Task stopped.');
  }, 120);
}
function beginDriving() { watchForTakeover(); driving = true; syncWake(); input.warm(); showOverlay(); registerShortcuts(); if (win?.isVisible()) win.hide(); orb?.setContentProtection(true); pushOrbState(); }
function endDriving() { clearInterval(takeoverTimer); driving = false; syncWake(); registerShortcuts(); overlay?.hide(); orb?.setContentProtection(false); pushOrbState(); }
ipcMain.on('alice:overlay-stop', () => emergencyStop());
const toScreen = (nx, ny) => {
  const b = screen.getPrimaryDisplay().bounds;
  const cx = Math.max(0, Math.min(1000, Number(nx))), cy = Math.max(0, Math.min(1000, Number(ny)));
  return [b.x + (cx / 1000) * b.width, b.y + (cy / 1000) * b.height];
};

// ---------- bridge for Alice's page ----------
const fromAlice = (e) => { try { return new URL(e.senderFrame.url).origin === ORIGIN; } catch { return false; } };
ipcMain.on('alice:arrived', (e) => { if (fromAlice(e)) { turnOn('swiped up from the phone'); orb?.webContents.send('orb:transfer', 'in'); orb?.webContents.send('orb:tip', 'Alice is here'); if (settings.orbHidden || fullScreenHidden) notify('Alice is here', 'She came over from your iPhone.'); } });
ipcMain.on('alice:sent-away', (e) => { if (fromAlice(e)) { orb?.webContents.send('orb:transfer', 'out'); orb?.webContents.send('orb:tip', 'Sent to phone'); } });
ipcMain.on('alice:show', (e) => { if (fromAlice(e)) showPanel(); });
ipcMain.on('alice:convo', (e, on) => { if (fromAlice(e)) { convoOn = !!on; lastTalk = Date.now(); log('conversation', convoOn ? 'on' : 'off'); syncWake(); } });
ipcMain.on('alice:here', (e, on) => { if (fromAlice(e)) { aliceHere = !!on; syncWake(); pushOrbState(); buildTray(); } });
ipcMain.on('alice:hide', (e) => { if (fromAlice(e)) win?.hide(); });
ipcMain.on('alice:orb', (e, on) => { if (fromAlice(e)) setOrbVisible(!!on); });
ipcMain.on('alice:state', (e, s) => { if (fromAlice(e) && typeof s === 'string') { pageState = s; pushOrbState(); } });
ipcMain.on('alice:level', (e, v) => { if (fromAlice(e)) orb?.webContents.send('orb:level', Math.max(0, Math.min(1, Number(v) || 0))); });
ipcMain.on('alice:approval', (e, on) => { if (!fromAlice(e)) return; approval = !!on; pushOrbState(); if (approval) showPanel(); });
ipcMain.on('alice:notify', (e, t) => { if (fromAlice(e)) { orb?.webContents.send('orb:tip', String(t?.title || '').slice(0, 40)); if (!win?.isVisible()) notify(String(t?.title || 'Alice'), String(t?.body || '')); } });
ipcMain.handle('alice:settings', (e) => fromAlice(e) ? { privacy: settings.privacy, paused: settings.paused, micMuted: settings.micMuted, screenAware: settings.screenAware, locked: screenLocked, version: app.getVersion(), shortcuts: settings.shortcuts, wakeWord: settings.wakeWord && wakeStatus !== 'unavailable', wakePhrase: settings.wakePhrase, governance: gov.snapshot() } : null);
ipcMain.handle('alice:governance', (e) => fromAlice(e) ? gov.snapshot() : null);
ipcMain.handle('alice:governance-update', (e, patch) => {
  if (!fromAlice(e)) return null;
  const snap = gov.update(patch || {});
  save({
    privacy: !!snap.privacy.fullPrivacy,
    screenAware: !snap.privacy.screenDisabled,
    micMuted: !!snap.privacy.micDisabled,
    autoHideFullScreen: !!snap.privacy.gaming,
  });
  tell('privacy', settings.privacy);
  tell('screen', settings.screenAware);
  tell('mic', settings.micMuted);
  pushOrbState();
  return snap;
});
ipcMain.handle('alice:governance-resolve', (e, payload) => fromAlice(e) ? gov.resolveApproval(payload?.id, payload?.decision) : null);
ipcMain.handle('alice:files-roots', (e) => fromAlice(e) ? filesMod.defaultRoots() : null);
ipcMain.handle('alice:files-list', (e, dirPath, opts) => {
  if (!fromAlice(e)) return null;
  const roots = filesMod.defaultRoots();
  const options = opts || {};
  if (options.query && String(options.query).trim() && (options.recursive !== false || !dirPath)) {
    return filesMod.searchFilesDetailed(options.query, roots, { ...options, path: dirPath || '' });
  }
  return filesMod.listDirectory(dirPath || roots[0]?.path, roots, options);
});
ipcMain.handle('alice:files-search', (e, query) => fromAlice(e) ? filesMod.searchSmart(query, filesMod.defaultRoots()) : null);
ipcMain.handle('alice:files-hash', (e, filePath) => {
  if (!fromAlice(e)) return null;
  return filesMod.fileHashSha256(filePath, filesMod.defaultRoots());
});
ipcMain.handle('alice:files-read', (e, filePath) => {
  if (!fromAlice(e)) return null;
  return filesMod.fileReadBase64(filePath, filesMod.defaultRoots());
});
ipcMain.handle('alice:files-write', (e, destPath, base64, conflictPolicy) => {
  if (!fromAlice(e)) return null;
  return filesMod.safeWriteTransfer(destPath, Buffer.from(String(base64 || ''), 'base64'), filesMod.defaultRoots(), conflictPolicy || 'ask');
});
ipcMain.handle('alice:cal-get', (e) => fromAlice(e) ? desktopCal.snapshot() : null);
ipcMain.handle('alice:cal-upsert', (e, ev) => fromAlice(e) ? desktopCal.upsertEvent(ev || {}) : null);
ipcMain.handle('alice:cal-delete', (e, uid) => fromAlice(e) ? desktopCal.deleteEvent(uid) : false);
ipcMain.handle('alice:cal-prefs', (e, patch) => fromAlice(e) ? desktopCal.setPrefs(patch || {}) : null);
ipcMain.handle('alice:cal-toggle', (e, id) => fromAlice(e) ? desktopCal.toggleCalendarVisibility(id) : null);
ipcMain.handle('alice:cal-sync', async (e) => fromAlice(e) ? await desktopCal.syncNow() : null);
ipcMain.handle('alice:cal-connect', (e, creds) => fromAlice(e) ? desktopCal.saveIcloudCredentials(creds || {}) : null);
ipcMain.handle('alice:cal-disconnect', (e) => fromAlice(e) ? desktopCal.disconnectIcloud() : null);
ipcMain.handle('alice:context', (e) => {
  if (!fromAlice(e) || !settings.screenAware || settings.privacy || !lastForeground) return null;
  if (gov.isExcluded(lastForeground.process) || gov.isExcluded(lastForeground.title)) {
    return { app: lastForeground.process, title: '[Excluded for privacy]', excluded: true };
  }
  return { app: lastForeground.process, title: lastForeground.title };
});
ipcMain.handle('alice:drive', (e, op) => {
  if (!fromAlice(e)) return false;
  if (op?.op === 'begin') beginDriving();
  else if (op?.op === 'status') overlay?.webContents.send('alice:overlay-status', String(op.text ?? ''));
  else if (op?.op === 'pause') { overlay?.hide(); showPanel(); }
  else if (op?.op === 'resume') { showOverlay(); win?.hide(); }
  else if (op?.op === 'end') endDriving();
  return true;
});
ipcMain.handle('alice:act', async (e, action) => {
  if (!fromAlice(e)) return { ok: false, text: 'Not allowed.' };
  if (settings.paused) return { ok: false, text: 'Alice is paused.' };
  if (action?.type === 'screenshot' && (settings.privacy || !settings.screenAware)) return { ok: false, text: 'Screen awareness is off (privacy mode or turned off in the orb menu).' };
  if (action?.type === 'screenshot' && lastForeground && (gov.isExcluded(lastForeground.process) || gov.isExcluded(lastForeground.title))) {
    gov.recordAudit({ category: 'computer', action: 'screenshot', reason: 'Sensitive app excluded: ' + lastForeground.process, outcome: 'blocked' });
    return { ok: false, text: `Screen capture paused for excluded sensitive app (${lastForeground.process}).` };
  }
  const moves = driving && ['click', 'double_click', 'right_click', 'scroll', 'press', 'type_into', 'key'].includes(action?.type);
  if (moves) { markAliceInput(); aliceActing++; }
  try { const result = await actions.run(action, {
    shell, clipboard, input, toScreen, driving: () => driving,
    displays: () => screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea })),
    pointer: (p) => showPointer(p),
    setting: (n, v) => applySetting(n, v),
    bg: (a) => require('./bgbrowser').run(a),
    saveCursorSpeed: (sp) => save({ cursorSpeed: sp }),
    toLocal: (nx, ny) => { const b = screen.getPrimaryDisplay().bounds; return [(Math.max(0, Math.min(1000, Number(nx))) / 1000) * b.width, (Math.max(0, Math.min(1000, Number(ny))) / 1000) * b.height]; },
    currentWindow: () => lastForeground,
    screenshot: async (displayIndex) => {
      const wasVisible = win?.isVisible();
      if (wasVisible) { win.setOpacity(0); await new Promise((r) => setTimeout(r, 120)); }
      try {
        const all = screen.getAllDisplays();
        const idx = Number.isInteger(Number(displayIndex)) && Number(displayIndex) >= 0 && Number(displayIndex) < all.length ? Number(displayIndex) : 0;
        const d = all[idx] || screen.getPrimaryDisplay();
        const scale = Math.min(1, 1366 / d.size.width); // smaller picture: faster to send and to read, still sharp enough to click
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) } });
        const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[idx] || sources[0];
        return src ? src.thumbnail.toJPEG(66).toString('base64') : null;
      } finally { if (wasVisible) win.setOpacity(1); }
    },
    stepAside: async () => { if (win?.isVisible()) { win.hide(); await new Promise((r) => setTimeout(r, 400)); } },
    comeBack: () => {},
  });
  if (action?.type && !['screenshot', 'list_windows', 'controls'].includes(action.type)) {
    gov.recordAudit({ category: 'computer', action: `${action.type}${action.name ? ' ' + action.name : ''}`, reason: 'Desktop tool execution', outcome: result?.ok === false ? 'failed' : 'success' });
  }
  return result;
  } finally { if (moves) { aliceActing--; markAliceInput(); } }
});

// ---------- updates: Alice keeps herself up to date; no installers to run ----------
// Checks GitHub at start and every 3 hours, downloads in the background, and restarts into the new version
// when she's idle (never in the middle of a conversation or a task).
let updateReady = false, lastTalk = 0;
function setupUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => { updateReady = true; orb?.webContents.send('orb:tip', `Update ${info?.version ?? ''} ready`); installWhenIdle(); });
  autoUpdater.on('error', () => {});
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 30000);
  setInterval(check, 3 * 60 * 60 * 1000);
}
function installWhenIdle() {
  if (!updateReady) return;
  const away = powerMonitor.getSystemIdleTime() >= 15 * 60 || powerMonitor.getSystemIdleState(60) === 'locked';
  if (!away || convoOn || driving || approval || pageState !== 'standby' || Date.now() - lastTalk < 20 * 60 * 1000) { setTimeout(installWhenIdle, 60000); return; }
  log('installing update while you were away');
  save({ justUpdated: true });
  quitting = true;
  autoUpdater.quitAndInstall(true, true); // silent install, then start Alice again
}

function notify(title, body) { if (settings.notifications === false) return; try { if (Notification.isSupported()) new Notification({ title, body, icon: icon(), silent: true }).show(); } catch {} }

// ---------- what's in front: active app for context, and full-screen apps hide the orb ----------
async function watchForeground() {
  try {
    if (!settings.privacy && (settings.screenAware || settings.autoHideFullScreen)) {
      const fg = await input.foreground();
      // If the window check stops answering (sleep, lock, helper restart), never leave the orb hidden.
      if (!fg) { if (++fgMisses >= 2 && fullScreenHidden) { fullScreenHidden = false; if (!settings.orbHidden && !settings.sleeping) orb?.showInactive(); } }
      else fgMisses = 0;
      if (fg) {
        const mine = /^(alice|electron)$/i.test(fg.process);
        if (!mine) lastForeground = fg;
        const full = settings.autoHideFullScreen && !mine && place.isFullScreen(fg, screen.getAllDisplays());
        if (full !== fullScreenHidden) { fullScreenHidden = full; if (full) orb?.hide(); else if (!settings.orbHidden && !settings.sleeping) orb?.showInactive(); }
      }
    }
  } catch {}
  setTimeout(watchForeground, fullScreenHidden ? 4000 : 2500);
}
// Windows can drop "always on top" after other topmost windows, explorer restarts or sleep: re-assert it.
function keepOrbUp() {
  if (orb && !settings.orbHidden && !settings.sleeping && !fullScreenHidden) {
    orb.setAlwaysOnTop(true, 'screen-saver');
    if (!orb.isVisible()) orb.showInactive();
  }
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    let ok = false; try { ok = new URL(details.requestingUrl || wc.getURL()).origin === ORIGIN && ['media', 'clipboard-sanitized-write', 'notifications'].includes(permission); } catch {}
    cb(ok);
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => origin === ORIGIN && (permission === 'media' || permission === 'notifications'));
  if (settings.startWithWindows === undefined) startWithWindows(true); else buildTray();
  applyKeepAwake();
  powerMonitor.on('on-ac', applyKeepAwake);
  powerMonitor.on('on-battery', applyKeepAwake);
  log('Alice started', app.getVersion());
  firstLoadSetup = setupCodeFromInstaller();
  // Why did Alice start? A run file says whether the last run ended normally; the installer leaves its name behind.
  const RUN = path.join(app.getPath('userData'), 'run.json');
  let prev = null; try { prev = JSON.parse(fs.readFileSync(RUN, 'utf8')); } catch {}
  const dumps = (() => { try { const d = path.join(app.getPath('crashDumps')); return fs.readdirSync(d, { recursive: true }).filter((n) => /\.dmp$/i.test(n) && fs.statSync(path.join(d, n)).mtimeMs > (prev?.startedAt ?? 0)).length; } catch { return 0; } })();
  const why = startedFromInstaller ? `after an install or update (${/installer\.exe/i.test(startedFromInstaller) ? 'self-update' : startedFromInstaller})`
    : !prev ? 'first start' : prev.cleanExit ? `normal start (last run ended normally${prev.exitReason ? ': ' + prev.exitReason : ''})`
    : dumps ? `after a crash (${dumps} crash dump${dumps > 1 ? 's' : ''} saved)` : 'after the last run ended without a normal exit (closed by another program, Task Manager, an installer, sign-out or power loss)';
  log('start reason:', why, process.argv.includes('--hidden') ? '(started with Windows)' : '');
  const runInfo = { pid: process.pid, version: app.getVersion(), startedAt: Date.now(), cleanExit: false };
  try { fs.writeFileSync(RUN, JSON.stringify(runInfo)); } catch {}
  const markExit = (reason) => { try { fs.writeFileSync(RUN, JSON.stringify({ ...runInfo, cleanExit: true, exitReason: reason, endedAt: Date.now() })); } catch {} };
  app.on('will-quit', () => markExit(quitting ? 'quit or update' : 'app closed'));
  powerMonitor.on('shutdown', () => { log('Windows is shutting down'); markExit('Windows shut down'); });
  powerMonitor.on('suspend', () => log('PC going to sleep'));
  powerMonitor.on('lock-screen', () => log('screen locked'));
  if (settings.justUpdated) { save({ justUpdated: false }); setTimeout(() => orb?.webContents.send('orb:tip', `Updated to ${app.getVersion()}`), 4000); }
  app.on('before-quit', () => log('Alice quitting', quitting ? '(on purpose)' : ''));
  app.on('child-process-gone', (e, d) => log('helper gone', d?.type, d?.reason));
  createPanel();
  createOrb();
  registerShortcuts();
  input.warm();
  if (settings.cursorSpeed) input.setCursorSpeed(settings.cursorSpeed);
  syncWake();
  setupUpdates();
  setTimeout(watchForeground, 3000);
  screen.on('display-removed', placeOrb);
  screen.on('display-added', placeOrb);
  screen.on('display-metrics-changed', placeOrb);
  powerMonitor.on('resume', () => { log('PC woke up'); fullScreenHidden = false; placeOrb(); keepOrbUp(); tell('resume-from-sleep'); });
  powerMonitor.on('unlock-screen', () => { fullScreenHidden = false; keepOrbUp(); tell('resume-from-sleep'); });
  setInterval(keepOrbUp, 20000);
  // First run (not started by Windows): show the panel so pairing is easy to find.
  if (!hidden) win.once('ready-to-show', () => setTimeout(showPanel, 600));
});

app.on('second-instance', () => showPanel());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); input.stop(); wake?.stop(); });
app.on('window-all-closed', (e) => e.preventDefault());
