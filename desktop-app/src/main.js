// Alice for Windows — hardened Electron companion host.
// Enforces main-process governance (gov.evaluate / gov.isExcluded), native confirmation dialogs for destructive ops,
// lock-screen kill switch, HiDPI + multi-monitor coordinate mapping, strict IPC sender validation, and safe updates.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, session, desktopCapturer, screen, clipboard, globalShortcut, Notification, powerMonitor, powerSaveBlocker, crashReporter, safeStorage, dialog } = require('electron');
try { crashReporter.start({ uploadToServer: false }); } catch {}
const path = require('node:path');
const fs = require('node:fs');
const actions = require('./actions');
const input = require('./input');
const systemMod = require('./system');
const bgbrowser = require('./bgbrowser');
const place = require('./placement');
const { createGovernance } = require('./governance');
const filesMod = require('./files');
const { createDesktopCalendar } = require('./calendar');
const { createCheckpointStore, buildDryRunPreview } = require('./taskCheckpoints');
const { startWake } = require('./wake');
const { autoUpdater } = require('electron-updater');

const DEFAULT_SERVER = 'https://alice-server-production-4be3ccd5.up.railway.app';
function resolveServer(raw) {
  const candidate = String(raw || DEFAULT_SERVER).trim();
  try {
    const u = new URL(candidate);
    const localDev = !app.isPackaged && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
    if (u.protocol === 'https:' || localDev) return u.origin;
  } catch {}
  return DEFAULT_SERVER;
}
const SERVER = resolveServer(process.env.ALICE_SERVER);
const ORIGIN = new URL(SERVER).origin;
const hidden = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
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
const taskCheckpoints = createCheckpointStore(path.join(app.getPath('userData'), 'task-checkpoints.json'));
taskCheckpoints.recoverOnBoot();
ipcMain.handle('alice:task-checkpoints', (e) => (fromAlice(e) ? { tasks: taskCheckpoints.list(), resumable: taskCheckpoints.resumable() } : null));
ipcMain.handle('alice:task-checkpoint-save', (e, task) => (fromAlice(e) ? taskCheckpoints.upsert(task) : null));
ipcMain.handle('alice:task-dry-run', (e, steps) => (fromAlice(e) ? buildDryRunPreview(steps) : null));
setInterval(() => { if (desktopCal.snapshot().sync.connected && !settings.privacy) desktopCal.syncNow().catch(() => {}); }, 5 * 60 * 1000);

// ---------- compact diagnostic log ----------
const LOG = path.join(app.getPath('userData'), 'alice.log');
function log(...parts) {
  try {
    const line = new Date().toISOString() + ' ' + parts.map((p) => typeof p === 'string' ? p : JSON.stringify(p)).join(' ').replace(/\s+/g, ' ').slice(0, 400) + '\n';
    fs.promises.appendFile(LOG, line).catch(() => {});
  } catch {}
}
process.on('uncaughtException', (e) => log('main error', String(e?.stack || e).slice(0, 300)));
process.on('unhandledRejection', (e) => log('main rejection', String(e?.stack || e).slice(0, 300)));
try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; settings.shortcuts = { ...DEFAULTS.shortcuts, ...(settings.shortcuts || {}) }; } catch {}
if (!(settings.settingsVersion >= 2)) settings = { ...settings, autoHideFullScreen: false, orbHidden: false, settingsVersion: 2 };
const save = (patch) => { settings = { ...settings, ...patch }; try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {} };

let win = null, orb = null, overlay = null, tray = null, quitting = false, driving = false;
let pageState = 'standby', approval = false, lastForeground = null, fullScreenHidden = false, screenLocked = false;
let wake = null, wakeStatus = 'off', convoOn = false, aliceHere = false, fgMisses = 0;
let watchdogTimer = null, lastShotDisplayId = null;
let drivingStartedAt = 0, drivingActionsCount = 0, emergencyStopUntil = 0;
const MAX_DRIVE_ACTIONS = 120;
const MAX_DRIVE_DURATION_MS = 10 * 60 * 1000;

function icon() {
  const p = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
}
const box = () => Math.round(settings.orbSize * 2);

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
    webPreferences: { preload: path.join(__dirname, 'orb-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true },
  });
  orb.webContents.on('will-navigate', (e) => e.preventDefault());
  orb.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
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

const fromOrb = (e) => !!orb && !orb.isDestroyed() && e.sender === orb.webContents;
const fromOverlay = (e) => !!overlay && !overlay.isDestroyed() && e.sender === overlay.webContents;
const fromPointer = (e) => !!pointerWin && !pointerWin.isDestroyed() && e.sender === pointerWin.webContents;
const fromAlice = (e) => {
  try {
    return !!win && !win.isDestroyed()
      && e.sender === win.webContents
      && e.senderFrame === win.webContents.mainFrame
      && new URL(e.senderFrame.url).origin === ORIGIN;
  } catch { return false; }
};

let dragFrom = null;
ipcMain.on('orb:drag-start', (e) => { if (fromOrb(e)) dragFrom = orb?.getBounds() ?? null; });
ipcMain.on('orb:drag', (e, dx, dy) => { if (fromOrb(e) && dragFrom && orb) orb.setBounds({ x: dragFrom.x + Number(dx || 0), y: dragFrom.y + Number(dy || 0), width: dragFrom.width, height: dragFrom.height }); });
ipcMain.on('orb:drag-end', (e) => {
  if (!fromOrb(e) || !orb) return;
  const b = orb.getBounds(), displays = screen.getAllDisplays();
  const d = place.displayFor({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, displays);
  const p = place.settle(b, d.workArea, b.width);
  orb.setBounds({ ...p, width: b.width, height: b.height });
  save({ orbSpot: place.remember(p, displays, b.width) });
  dragFrom = null;
  if (win?.isVisible()) positionPanel();
});
ipcMain.on('orb:click', (e) => { if (fromOrb(e)) togglePanel(); });
ipcMain.on('orb:flick', (e, dir) => {
  if (!fromOrb(e)) return;
  if (dragFrom && orb) orb.setBounds(dragFrom);
  dragFrom = null;
  tell(dir === 'up' ? 'bring-here' : 'send-to-phone');
});
ipcMain.on('orb:menu', (e) => { if (fromOrb(e)) orbMenu().popup({ window: orb }); });

// ---------- the panel (Alice's engine page) ----------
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

  const guardNav = (e, url) => {
    let ok = false;
    try { ok = new URL(url).origin === ORIGIN; } catch {}
    if (!ok) {
      e.preventDefault();
      if (/^https:\/\//.test(String(url))) shell.openExternal(url);
    }
  };
  win.webContents.on('will-navigate', guardNav);
  win.webContents.on('will-redirect', guardNav);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(String(url))) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on('blur', () => { if (!settings.pinned && !approval && !driving) setTimeout(() => { if (win && !win.isFocused() && !settings.pinned && !approval) win.hide(); }, 150); });

  let loadFailCount = 0;
  let panelReady = false;
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    panelReady = false;
    loadFailCount++;
    const delay = Math.min(30000, Math.round(2000 * Math.pow(1.5, Math.min(loadFailCount - 1, 6))));
    log('panel failed to load', code, desc, `retrying in ${delay}ms`);
    setTimeout(() => win && !win.isDestroyed() && win.loadURL(SERVER + '/desktop?host=windows'), delay);
  });
  win.webContents.on('render-process-gone', (_e, d) => {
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

  clearInterval(watchdogTimer);
  watchdogTimer = setInterval(() => {
    if (!quitting && (!win || win.isDestroyed())) {
      log('panel missing; recreating');
      createPanel();
    } else if (!quitting && win && !panelReady && !win.webContents.isLoading()) {
      log('panel watchdog reloading unloaded page');
      win.loadURL(SERVER + '/desktop?host=windows');
    }
  }, 45000);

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
function wakeShouldListen() { return !screenLocked && aliceHere && settings.wakeWord && !settings.privacy && !settings.paused && !settings.micMuted && !convoOn && !driving; }
function syncWake() {
  if (!settings.wakeWord) { wake?.stop(); wake = null; wakeStatus = 'off'; return; }
  if (!wake) wake = startWake({
    phrase: settings.wakePhrase,
    helperDir: path.join(app.getPath('userData'), 'helpers'),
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

// ---------- true main-process emergency stop ----------
const tell = (cmd, data) => win?.webContents.send('alice:command', { cmd, data });
function emergencyStop(reason = 'Stopped') {
  emergencyStopUntil = Date.now() + 2000;
  if (driving) endDriving();
  systemMod.killActiveChildren();
  bgbrowser.abortAll();
  tell('stop');
  win?.webContents.send('alice:stop');
  orb?.webContents.send('orb:tip', reason);
  log('emergency stop:', reason);
}
function setPrivacy(on) { save({ privacy: on }); tell('privacy', on); pushOrbState(); buildTray(); syncWake(); }
function setPaused(on) { save({ paused: on }); tell('pause', on); pushOrbState(); buildTray(); syncWake(); }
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
    { label: 'Open Alice log', click: () => shell.openPath(LOG) },
    settings.sleeping ? { label: 'Turn Alice on', click: () => turnOn('tray') } : { label: 'Turn Alice off (your phone can wake her)', click: turnOff },
    { label: 'Quit completely', click: () => { quitting = true; app.quit(); } },
  ]);
}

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
  // Dedicated stop chord during driving instead of swallowing single Escape from all Windows apps.
  if (driving) reg('Shift+Escape', () => emergencyStop('Stopped (Shift+Esc)'));
}

// ---------- HiDPI & multi-monitor display helpers ----------
function targetDisplay() {
  const all = screen.getAllDisplays();
  if (lastShotDisplayId !== null) {
    const match = all.find((d) => d.id === lastShotDisplayId);
    if (match) return match;
  }
  return screen.getPrimaryDisplay();
}
function dipToPhysicalPoint(dipX, dipY) {
  if (typeof screen.dipToScreenPoint === 'function') {
    const pt = screen.dipToScreenPoint({ x: Math.round(dipX), y: Math.round(dipY) });
    return [pt.x, pt.y];
  }
  const d = targetDisplay();
  const sf = d.scaleFactor || 1;
  return [Math.round(dipX * sf), Math.round(dipY * sf)];
}
function physicalDisplays() {
  return screen.getAllDisplays().map((d) => {
    const sf = d.scaleFactor || 1;
    const dipToRect = (r) => (typeof screen.dipToScreenRect === 'function'
      ? screen.dipToScreenRect(null, r)
      : { x: Math.round(r.x * sf), y: Math.round(r.y * sf), width: Math.round(r.width * sf), height: Math.round(r.height * sf) });
    return { id: d.id, bounds: dipToRect(d.bounds), workArea: dipToRect(d.workArea), scaleFactor: sf };
  });
}

// ---------- on-screen pointer & overlay ----------
let pointerWin = null;
function pointerWindow(display = targetDisplay()) {
  if (!pointerWin || pointerWin.isDestroyed()) {
    pointerWin = new BrowserWindow({
      ...display.bounds, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true, show: false, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'pointer-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    pointerWin.webContents.on('will-navigate', (e) => e.preventDefault());
    pointerWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pointerWin.setAlwaysOnTop(true, 'screen-saver');
    pointerWin.setIgnoreMouseEvents(true);
    pointerWin.setContentProtection(true);
    pointerWin.loadFile(path.join(__dirname, 'pointer.html'));
  } else pointerWin.setBounds(display.bounds);
  return pointerWin;
}
ipcMain.on('pointer:idle', (e) => { if (fromPointer(e)) pointerWin?.hide(); });

async function showPointer(p) {
  const w = pointerWindow(targetDisplay());
  if (w.webContents.isLoading()) await new Promise((r) => w.webContents.once('did-finish-load', r));
  w.showInactive();
  w.webContents.send('pointer:show', p);
}
function positionOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  const { workArea } = targetDisplay();
  overlay.setBounds({ width: 560, height: 62, x: workArea.x + Math.round((workArea.width - 560) / 2), y: workArea.y + 6 });
}
function showOverlay() {
  const { workArea } = targetDisplay();
  if (!overlay || overlay.isDestroyed()) {
    overlay = new BrowserWindow({
      width: 560, height: 62, x: workArea.x + Math.round((workArea.width - 560) / 2), y: workArea.y + 6,
      frame: false, transparent: true, resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false,
      webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    overlay.webContents.on('will-navigate', (e) => e.preventDefault());
    overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setContentProtection(true);
    overlay.loadFile(path.join(__dirname, 'overlay.html'));
  } else positionOverlay();
  overlay.showInactive();
}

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
    if (moved < 8 || aliceActing > 0 || Date.now() - aliceMovedAt < 350) return;
    log('you moved the mouse: task stopped');
    emergencyStop('You took over. Task stopped.');
  }, 100);
}
function beginDriving() {
  drivingStartedAt = Date.now();
  drivingActionsCount = 0;
  watchForTakeover();
  driving = true;
  syncWake();
  input.warm();
  showOverlay();
  registerShortcuts();
  if (win?.isVisible()) win.hide();
  orb?.setContentProtection(true);
  pushOrbState();
}
function endDriving() {
  clearInterval(takeoverTimer);
  driving = false;
  syncWake();
  registerShortcuts();
  overlay?.hide();
  orb?.setContentProtection(false);
  pushOrbState();
}
ipcMain.on('alice:overlay-stop', (e) => { if (fromOverlay(e)) emergencyStop(); });

const toScreen = (nx, ny) => {
  const d = targetDisplay();
  const b = d.bounds;
  const cx = Math.max(0, Math.min(1000, Number(nx))), cy = Math.max(0, Math.min(1000, Number(ny)));
  return dipToPhysicalPoint(b.x + (cx / 1000) * b.width, b.y + (cy / 1000) * b.height);
};

// ---------- governance classification + native confirmation ----------
function actionGovernanceMeta(action) {
  const t = String(action?.type || '');
  if (['screenshot', 'point', 'caption', 'list_windows', 'controls'].includes(t)) return { capability: 'screen', impact: 'low', isReadOnly: true };
  if (t.startsWith('bg_')) return { capability: 'browser', impact: t === 'bg_look' || t === 'bg_read' ? 'low' : 'medium', isReadOnly: t === 'bg_look' || t === 'bg_read' };
  if (['read_file', 'find_files', 'search_text', 'open_folder', 'open_file'].includes(t)) return { capability: 'files', impact: 'low', isReadOnly: true };
  if (['edit_file', 'write_file'].includes(t)) return { capability: 'files', impact: 'medium', isReadOnly: false };
  if (t === 'move_to_drive') return { capability: 'files', impact: 'critical', isReadOnly: false };
  if (['pc_health', 'pc_details', 'find_program'].includes(t)) return { capability: 'devtools', impact: 'low', isReadOnly: true };
  if (['install_program', 'uninstall_program', 'pc_cleanup'].includes(t)) return { capability: 'devtools', impact: 'critical', isReadOnly: false };
  if (t === 'run_command') {
    const destructive = systemMod.isDestructiveCommand(action?.command);
    const readOnly = systemMod.SAFE.some((re) => re.test(String(action?.command || '').trim()));
    return { capability: 'devtools', impact: destructive ? 'critical' : readOnly ? 'low' : 'medium', isReadOnly: readOnly };
  }
  return { capability: 'control', impact: t === 'window' && action?.op === 'close' ? 'high' : 'medium', isReadOnly: false };
}

async function confirmNatively(title, detail) {
  approval = true;
  pushOrbState();
  try {
    const res = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
      type: 'warning',
      buttons: ['Cancel', 'Allow once'],
      defaultId: 0,
      cancelId: 0,
      title: 'Alice — Confirm action',
      message: title,
      detail: String(detail || '').slice(0, 500),
      noLink: true,
    });
    return res.response === 1;
  } finally {
    approval = false;
    pushOrbState();
  }
}

// ---------- bridge for Alice's page ----------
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
ipcMain.handle('alice:governance-update', async (e, patch) => {
  if (!fromAlice(e)) return null;
  const safePatch = { ...(patch || {}) };
  // Prevent a compromised renderer from silently clearing password-manager exclusions.
  if (Array.isArray(safePatch.excludedApps)) {
    const ok = await confirmNatively('Update excluded privacy apps?', 'Allow changing the list of apps Alice is blocked from reading or controlling?');
    if (!ok) delete safePatch.excludedApps;
  }
  const snap = gov.update(safePatch);
  save({
    privacy: !!snap.privacy.fullPrivacy,
    screenAware: !snap.privacy.screenDisabled,
    micMuted: !!snap.privacy.micDisabled,
    autoHideFullScreen: !!snap.privacy.gaming,
  });
  tell('privacy', settings.privacy);
  tell('screen', settings.screenAware);
  tell('mic', !settings.micMuted); // fixed inverted mic state
  pushOrbState();
  syncWake();
  return snap;
});
ipcMain.handle('alice:governance-resolve', (e, payload) => fromAlice(e) ? gov.resolveApproval(payload?.id, payload?.decision) : null);

function checkFilesGov(isWrite = false) {
  if (settings.paused) throw Error('Alice is paused.');
  if (screenLocked && isWrite) throw Error('PC is locked; file writes are blocked.');
  const verdict = gov.evaluate({ capability: 'files', impact: isWrite ? 'medium' : 'low', isReadOnly: !isWrite });
  if (verdict.decision === 'block') {
    gov.recordAudit({ category: 'files', action: isWrite ? 'files_write' : 'files_read', reason: verdict.reason, outcome: 'blocked' });
    throw Error(verdict.reason);
  }
}
ipcMain.handle('alice:files-roots', (e) => { if (!fromAlice(e)) return null; checkFilesGov(false); return filesMod.defaultRoots(); });
ipcMain.handle('alice:files-list', (e, dirPath, opts) => {
  if (!fromAlice(e)) return null;
  checkFilesGov(false);
  const roots = filesMod.defaultRoots();
  const options = opts || {};
  if (options.query && String(options.query).trim() && (options.recursive !== false || !dirPath)) {
    return filesMod.searchFilesDetailed(options.query, roots, { ...options, path: dirPath || '' });
  }
  return filesMod.listDirectory(dirPath || roots[0]?.path, roots, options);
});
ipcMain.handle('alice:files-search', (e, query) => { if (!fromAlice(e)) return null; checkFilesGov(false); return filesMod.searchSmart(query, filesMod.defaultRoots()); });
ipcMain.handle('alice:files-hash', (e, filePath) => { if (!fromAlice(e)) return null; checkFilesGov(false); return filesMod.fileHashSha256(filePath, filesMod.defaultRoots()); });
ipcMain.handle('alice:files-read', (e, filePath) => { if (!fromAlice(e)) return null; checkFilesGov(false); return filesMod.fileReadBase64(filePath, filesMod.defaultRoots()); });
ipcMain.handle('alice:files-write', (e, destPath, base64, conflictPolicy) => {
  if (!fromAlice(e)) return null;
  checkFilesGov(true);
  const res = filesMod.safeWriteTransfer(destPath, Buffer.from(String(base64 || ''), 'base64'), filesMod.defaultRoots(), conflictPolicy || 'ask');
  gov.recordAudit({ category: 'files', action: `files_write ${path.basename(String(destPath || ''))}`, reason: 'File transfer', outcome: res?.ok ? 'success' : 'blocked' });
  return res;
});

function checkCalGov(isWrite = false) {
  if (settings.paused) throw Error('Alice is paused.');
  const verdict = gov.evaluate({ capability: 'calendar', impact: isWrite ? 'medium' : 'low', isReadOnly: !isWrite });
  if (verdict.decision === 'block') throw Error(verdict.reason);
}
ipcMain.handle('alice:cal-get', (e) => { if (!fromAlice(e)) return null; checkCalGov(false); return desktopCal.snapshot(); });
ipcMain.handle('alice:cal-upsert', (e, ev) => { if (!fromAlice(e)) return null; checkCalGov(true); return desktopCal.upsertEvent(ev || {}); });
ipcMain.handle('alice:cal-delete', (e, uid) => { if (!fromAlice(e)) return false; checkCalGov(true); return desktopCal.deleteEvent(uid); });
ipcMain.handle('alice:cal-prefs', (e, patch) => { if (!fromAlice(e)) return null; checkCalGov(true); return desktopCal.setPrefs(patch || {}); });
ipcMain.handle('alice:cal-toggle', (e, id) => { if (!fromAlice(e)) return null; checkCalGov(true); return desktopCal.toggleCalendarVisibility(id); });
ipcMain.handle('alice:cal-sync', async (e) => { if (!fromAlice(e)) return null; checkCalGov(true); return await desktopCal.syncNow(); });
ipcMain.handle('alice:cal-connect', (e, creds) => { if (!fromAlice(e)) return null; checkCalGov(true); return desktopCal.saveIcloudCredentials(creds || {}); });
ipcMain.handle('alice:cal-disconnect', (e) => { if (!fromAlice(e)) return null; checkCalGov(true); return desktopCal.disconnectIcloud(); });

ipcMain.handle('alice:context', (e) => {
  if (!fromAlice(e) || !settings.screenAware || settings.privacy || screenLocked || !lastForeground) return null;
  if (gov.isExcluded(lastForeground.process) || gov.isExcluded(lastForeground.title)) {
    return { app: lastForeground.process, title: '[Excluded for privacy]', excluded: true };
  }
  return { app: lastForeground.process, title: lastForeground.title };
});
ipcMain.handle('alice:drive', (e, op) => {
  if (!fromAlice(e)) return false;
  if (screenLocked && op?.op !== 'end') return false;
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
  if (Date.now() < emergencyStopUntil) return { ok: false, text: 'Stopped by emergency stop.' };
  if (screenLocked) return { ok: false, text: 'PC is locked; actions are paused until you unlock.' };
  if (driving && (Date.now() - drivingStartedAt > MAX_DRIVE_DURATION_MS || ++drivingActionsCount > MAX_DRIVE_ACTIONS)) {
    emergencyStop('Task safety limit reached.');
    return { ok: false, text: 'Stopped: task reached safety duration/action limit.' };
  }

  const fgApp = lastForeground ? `${lastForeground.process || ''} ${lastForeground.title || ''}`.trim() : '';
  const targetApp = ['screenshot', 'controls', 'press', 'type_text', 'type_into', 'click', 'double_click', 'right_click', 'key'].includes(action?.type)
    ? fgApp
    : (action?.match || '');
  if (action?.type === 'screenshot' && (settings.privacy || !settings.screenAware)) {
    return { ok: false, text: 'Screen awareness is off (privacy mode or turned off in the orb menu).' };
  }

  const meta = actionGovernanceMeta(action);
  const verdict = gov.evaluate({ ...meta, app: targetApp });
  if (verdict.decision === 'block') {
    gov.recordAudit({ category: meta.capability, action: String(action?.type || 'unknown'), reason: verdict.reason, outcome: 'blocked' });
    return { ok: false, text: verdict.reason };
  }
  if (verdict.decision === 'require_approval') {
    const detail = action?.command || action?.id || action?.what || action?.path || action?.match || action?.type;
    const approved = await confirmNatively(`Allow ${action?.type}?`, `${verdict.reason}\n\nTarget: ${detail}`);
    if (!approved) {
      gov.recordAudit({ category: meta.capability, action: String(action?.type || 'unknown'), reason: 'User denied native confirmation', outcome: 'denied' });
      return { ok: false, text: 'Cancelled by user.' };
    }
    action = { ...action, confirmed: true };
  }

  const moves = driving && ['click', 'double_click', 'right_click', 'scroll', 'press', 'type_into', 'key'].includes(action?.type);
  if (moves) { markAliceInput(); aliceActing++; }
  try {
    const result = await actions.run(action, {
      shell, clipboard, input, toScreen, driving: () => driving,
      displays: physicalDisplays,
      pointer: (p) => showPointer(p),
      setting: (n, v) => applySetting(n, v),
      bg: (a) => bgbrowser.run(a),
      saveCursorSpeed: (sp) => save({ cursorSpeed: sp }),
      toLocal: (nx, ny) => {
        const b = targetDisplay().bounds;
        return [(Math.max(0, Math.min(1000, Number(nx))) / 1000) * b.width, (Math.max(0, Math.min(1000, Number(ny))) / 1000) * b.height];
      },
      currentWindow: () => lastForeground,
      screenshot: async (displayIndex) => {
        const wasVisible = win?.isVisible();
        if (wasVisible) { win.setOpacity(0); await new Promise((r) => setTimeout(r, 120)); }
        try {
          const all = screen.getAllDisplays();
          const idx = Number.isInteger(Number(displayIndex)) && Number(displayIndex) >= 0 && Number(displayIndex) < all.length ? Number(displayIndex) : 0;
          const d = all[idx] || screen.getPrimaryDisplay();
          lastShotDisplayId = d.id;
          const scale = Math.min(1, 1366 / d.size.width);
          const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) } });
          const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[idx] || sources[0];
          return src ? src.thumbnail.toJPEG(66).toString('base64') : null;
        } finally { if (wasVisible) win.setOpacity(1); }
      },
      stepAside: async () => { if (win?.isVisible()) { win.hide(); await new Promise((r) => setTimeout(r, 400)); } },
      comeBack: () => {},
    });
    if (action?.type && !['screenshot', 'list_windows', 'controls'].includes(action.type)) {
      gov.recordAudit({ category: meta.capability, action: `${action.type}${action.name ? ' ' + action.name : ''}`, reason: 'Desktop tool execution', outcome: result?.ok === false ? 'failed' : 'success' });
    }
    return result;
  } finally {
    if (moves) { aliceActing--; markAliceInput(); }
  }
});

// ---------- updates: private-repo-safe authenticated proxy + never silently auto-install unsigned binaries ----------
let updateReady = false, lastTalk = 0, updaterToken = '';
const SIGNED_AUTO_UPDATE = process.env.ALICE_SIGNED_AUTO_UPDATE === 'true';
ipcMain.on('alice:updater-token', (e, tok) => {
  if (!fromAlice(e)) return;
  const cleanTok = String(tok || '').trim();
  if (!cleanTok || cleanTok === updaterToken) return;
  updaterToken = cleanTok;
  if (!app.isPackaged) return;
  try {
    autoUpdater.setFeedURL({ provider: 'generic', url: `${SERVER}/pc/update` });
    autoUpdater.requestHeaders = { Authorization: `Bearer ${updaterToken}` };
  } catch (err) { log('updater feed config failed', String(err?.message || err).slice(0, 160)); }
});
function setupUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = SIGNED_AUTO_UPDATE;
  autoUpdater.autoInstallOnAppQuit = SIGNED_AUTO_UPDATE;
  try {
    autoUpdater.setFeedURL({ provider: 'generic', url: `${SERVER}/pc/update` });
  } catch {}
  autoUpdater.on('update-available', (info) => {
    log('update available:', info?.version || 'unknown');
    if (!SIGNED_AUTO_UPDATE) {
      notify('Alice update available', `Version ${info?.version || ''} is available. Verify and install from GitHub Releases.`);
    }
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = true;
    orb?.webContents.send('orb:tip', `Update ${info?.version ?? ''} ready`);
    if (SIGNED_AUTO_UPDATE) installWhenIdle();
  });
  autoUpdater.on('error', (err) => log('updater error', String(err?.message || err).slice(0, 200)));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 30000);
  setInterval(check, 3 * 60 * 60 * 1000);
}
function installWhenIdle() {
  if (!updateReady || !SIGNED_AUTO_UPDATE) return;
  const away = powerMonitor.getSystemIdleTime() >= 15 * 60 || powerMonitor.getSystemIdleState(60) === 'locked';
  if (!away || convoOn || driving || approval || pageState !== 'standby' || Date.now() - lastTalk < 20 * 60 * 1000) { setTimeout(installWhenIdle, 60000); return; }
  log('installing signed update while away');
  save({ justUpdated: true });
  quitting = true;
  autoUpdater.quitAndInstall(true, true);
}

function notify(title, body) { if (settings.notifications === false) return; try { if (Notification.isSupported()) new Notification({ title, body, icon: icon(), silent: true }).show(); } catch {} }

async function watchForeground() {
  try {
    if (!settings.privacy && !screenLocked && (settings.screenAware || settings.autoHideFullScreen)) {
      const fg = await input.foreground();
      if (!fg) { if (++fgMisses >= 2 && fullScreenHidden) { fullScreenHidden = false; if (!settings.orbHidden && !settings.sleeping) orb?.showInactive(); } }
      else fgMisses = 0;
      if (fg) {
        const mine = /^(alice|electron)$/i.test(fg.process);
        if (!mine) lastForeground = fg;
        // Compare physical Win32 GetWindowRect against physical display bounds (fixes HiDPI false positives/negatives).
        const full = settings.autoHideFullScreen && !mine && place.isFullScreen(fg, physicalDisplays());
        if (full !== fullScreenHidden) { fullScreenHidden = full; if (full) orb?.hide(); else if (!settings.orbHidden && !settings.sleeping) orb?.showInactive(); }
      }
    }
  } catch {}
  setTimeout(watchForeground, fullScreenHidden ? 4000 : 2500);
}
function keepOrbUp() {
  if (orb && !settings.orbHidden && !settings.sleeping && !fullScreenHidden) {
    orb.setAlwaysOnTop(true, 'screen-saver');
    if (!orb.isVisible()) orb.showInactive();
  }
}

app.whenReady().then(() => {
  input.setHelperDir(path.join(app.getPath('userData'), 'helpers'));
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    let ok = false; try { ok = new URL(details.requestingUrl || wc.getURL()).origin === ORIGIN && ['media', 'clipboard-sanitized-write', 'notifications'].includes(permission); } catch {}
    cb(ok);
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => origin === ORIGIN && (permission === 'media' || permission === 'notifications'));
  if (settings.startWithWindows === undefined) startWithWindows(true); else buildTray();
  applyKeepAwake();
  powerMonitor.on('on-ac', applyKeepAwake);
  powerMonitor.on('on-battery', applyKeepAwake);
  powerMonitor.on('lock-screen', () => {
    screenLocked = true;
    log('screen locked — stopping active tasks and pausing wake word');
    emergencyStop('Screen locked');
    syncWake();
  });
  powerMonitor.on('unlock-screen', () => {
    screenLocked = false;
    fullScreenHidden = false;
    keepOrbUp();
    syncWake();
    tell('resume-from-sleep');
  });
  powerMonitor.on('suspend', () => {
    log('PC going to sleep — stopping active tasks and pausing wake word');
    emergencyStop('PC sleeping');
    wake?.pause();
  });
  powerMonitor.on('resume', () => {
    log('PC woke up');
    fullScreenHidden = false;
    placeOrb();
    keepOrbUp();
    syncWake();
    tell('resume-from-sleep');
  });

  log('Alice started', app.getVersion());
  firstLoadSetup = setupCodeFromInstaller();
  const RUN = path.join(app.getPath('userData'), 'run.json');
  let prev = null; try { prev = JSON.parse(fs.readFileSync(RUN, 'utf8')); } catch {}
  const dumps = (() => { try { const d = path.join(app.getPath('crashDumps')); return fs.readdirSync(d, { recursive: true }).filter((n) => /\.dmp$/i.test(n) && fs.statSync(path.join(d, n)).mtimeMs > (prev?.startedAt ?? 0)).length; } catch { return 0; } })();
  const why = startedFromInstaller ? `after an install or update (${/installer\.exe/i.test(startedFromInstaller) ? 'self-update' : startedFromInstaller})`
    : !prev ? 'first start' : prev.cleanExit ? `normal start (last run ended normally${prev.exitReason ? ': ' + prev.exitReason : ''})`
    : dumps ? `after a crash (${dumps} crash dump${dumps > 1 ? 's' : ''} saved)` : 'after the last run ended without a normal exit';
  log('start reason:', why, process.argv.includes('--hidden') ? '(started with Windows)' : '');
  const runInfo = { pid: process.pid, version: app.getVersion(), startedAt: Date.now(), cleanExit: false };
  try { fs.writeFileSync(RUN, JSON.stringify(runInfo)); } catch {}
  const markExit = (reason) => { try { fs.writeFileSync(RUN, JSON.stringify({ ...runInfo, cleanExit: true, exitReason: reason, endedAt: Date.now() })); } catch {} };
  app.on('will-quit', () => markExit(quitting ? 'quit or update' : 'app closed'));
  powerMonitor.on('shutdown', () => { log('Windows is shutting down'); markExit('Windows shut down'); });
  if (settings.justUpdated) { save({ justUpdated: false }); setTimeout(() => orb?.webContents.send('orb:tip', `Updated to ${app.getVersion()}`), 4000); }
  app.on('before-quit', () => log('Alice quitting', quitting ? '(on purpose)' : ''));
  app.on('child-process-gone', (_e, d) => log('helper gone', d?.type, d?.reason));

  createPanel();
  createOrb();
  registerShortcuts();
  input.warm();
  if (settings.cursorSpeed) input.setCursorSpeed(settings.cursorSpeed);
  syncWake();
  setupUpdates();
  setTimeout(watchForeground, 3000);
  const onDisplayChange = () => { placeOrb(); positionOverlay(); };
  screen.on('display-removed', onDisplayChange);
  screen.on('display-added', onDisplayChange);
  screen.on('display-metrics-changed', onDisplayChange);
  setInterval(keepOrbUp, 20000);
  if (!hidden) win.once('ready-to-show', () => setTimeout(showPanel, 600));
});

app.on('second-instance', () => showPanel());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { clearInterval(watchdogTimer); globalShortcut.unregisterAll(); systemMod.killActiveChildren(); input.stop(); wake?.stop(); });
app.on('window-all-closed', (e) => e.preventDefault());
