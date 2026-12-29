const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pointer', {
  onShow: (fn) => ipcRenderer.on('pointer:show', (_e, p) => fn(p)),
  idle: () => ipcRenderer.send('pointer:idle'),
});
