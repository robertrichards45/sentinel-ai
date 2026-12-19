const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('aliceOverlay', {
  stop: () => ipcRenderer.send('alice:overlay-stop'),
  onStatus: (cb) => ipcRenderer.on('alice:overlay-status', (_e, t) => cb(String(t).slice(0, 160))),
});
