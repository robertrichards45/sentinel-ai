// Alice for Windows.
// Starts with Windows and waits in the system tray. The Desktop Alice page (served by Alice's server) runs in a
// hidden window and keeps listening for throws from the iPhone; when one lands, the window pops up and she
// flies in. The page can ask this app to do a fixed set of things on the PC (src/actions.js), nothing else.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, session, desktopCapturer, screen, clipboard, globalShortcut } = require('electron');
const input = require('./input');
const path = require('node:path');
const fs = require('node:fs');
const actions = require('./actions');

const SERVER = process.env.ALICE_SERVER || 'https://alice-server-production-4be3ccd5.up.railway.app';
const ORIGIN = new URL(SERVER).origin;
const hidden = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
// Alice talks and listens on her own when thrown over, without a click first.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('com.robert.alice.desktop');

let win = null, tray = null, quitting = false, overlay = null, driving = false, lastEsc = 0;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const writeSettings = (s) => { try { fs.writeFileSync(settingsFile(), JSON.stringify(s)); } catch {} };

function icon() {
  const p = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
}

function show(pop = false) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (pop) {
    // Make sure she actually appears over whatever you're doing, then behave like a normal window.
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    win.flashFrame(true);
    setTimeout(() => { if (win) { win.setAlwaysOnTop(false); win.flashFrame(false); } }, 3500);
  }
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 520, height = Math.min(880, workArea.height - 40);
  win = new BrowserWindow({
    width, height, x: workArea.x + workArea.width - width - 24, y: workArea.y + 20,
    show: false, title: 'Alice', icon: icon(), backgroundColor: '#05060F', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.removeMenu();
  win.loadURL(SERVER + '/desktop?host=windows');
  // Stay on Alice's page; anything else opens in the normal browser.
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== ORIGIN) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.on('did-fail-load', () => setTimeout(() => win && win.loadURL(SERVER + '/desktop?host=windows'), 5000));
  if (!hidden) win.once('ready-to-show', () => show());
}

function startWithWindows(on) {
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  writeSettings({ ...readSettings(), startWithWindows: on });
  buildTray();
}

function buildTray() {
  if (!tray) {
    tray = new Tray(icon().resize({ width: 16, height: 16 }));
    tray.setToolTip('Alice');
    tray.on('click', () => show());
  }
  const on = app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Alice', click: () => show() },
    { label: 'Start with Windows', type: 'checkbox', checked: on, click: (m) => startWithWindows(m.checked) },
    { type: 'separator' },
    { label: 'Quit Alice', click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- "Do it for me": Alice drives the PC, with a bar at the top showing what she's doing ----------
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
function stopDriving() {
  if (!driving) return;
  win?.webContents.send('alice:stop');
}
function beginDriving() {
  driving = true; input.warm();
  showOverlay();
  // Esc twice quickly stops her from anywhere.
  globalShortcut.register('Escape', () => { const now = Date.now(); if (now - lastEsc < 700) stopDriving(); lastEsc = now; });
  if (win?.isVisible()) win.minimize();
}
function endDriving() {
  driving = false;
  globalShortcut.unregister('Escape');
  overlay?.hide();
  show();
}
ipcMain.on('alice:overlay-stop', () => stopDriving());
const toScreen = (nx, ny) => {
  const b = screen.getPrimaryDisplay().bounds;
  const cx = Math.max(0, Math.min(1000, Number(nx))), cy = Math.max(0, Math.min(1000, Number(ny)));
  return [b.x + (cx / 1000) * b.width, b.y + (cy / 1000) * b.height];
};

// Only Alice's own page may use the bridge.
const fromAlice = (e) => { try { return new URL(e.senderFrame.url).origin === ORIGIN; } catch { return false; } };

ipcMain.on('alice:arrived', (e) => { if (fromAlice(e)) show(true); });
ipcMain.on('alice:show', (e) => { if (fromAlice(e)) show(); });
ipcMain.handle('alice:drive', (e, op) => {
  if (!fromAlice(e)) return false;
  if (op?.op === 'begin') beginDriving();
  else if (op?.op === 'status') overlay?.webContents.send('alice:overlay-status', String(op.text ?? ''));
  else if (op?.op === 'pause') { overlay?.hide(); show(); }
  else if (op?.op === 'resume') { showOverlay(); if (win?.isVisible()) win.minimize(); }
  else if (op?.op === 'end') endDriving();
  return true;
});
ipcMain.handle('alice:act', async (e, action) => {
  if (!fromAlice(e)) return { ok: false, text: 'Not allowed.' };
  return actions.run(action, {
    shell, clipboard,
    screenshot: async () => {
      const wasVisible = win?.isVisible() && !win.isMinimized();
      if (wasVisible) { win.setOpacity(0); await new Promise((r) => setTimeout(r, 180)); }
      try {
        const d = screen.getPrimaryDisplay();
        const scale = Math.min(1, 1600 / d.size.width);
        const [src] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) } });
        return src ? src.thumbnail.toJPEG(72).toString('base64') : null;
      } finally { if (wasVisible) win.setOpacity(1); }
    },
    input, toScreen, driving: () => driving,
    stepAside: async () => { if (win?.isVisible()) { win.minimize(); await new Promise((r) => setTimeout(r, 450)); } },
    comeBack: () => show(),
  });
});

app.whenReady().then(() => {
  // Microphone for talking to Alice; nothing else is granted to the page.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    let ok = false; try { ok = new URL(details.requestingUrl || wc.getURL()).origin === ORIGIN && (permission === 'media' || permission === 'clipboard-sanitized-write'); } catch {}
    cb(ok);
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => origin === ORIGIN && permission === 'media');
  const s = readSettings();
  if (s.startWithWindows === undefined) startWithWindows(true); else buildTray();
  createWindow();
});

app.on('second-instance', () => show());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); input.stop(); });
app.on('window-all-closed', (e) => e.preventDefault());
