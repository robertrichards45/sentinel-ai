// The only things Alice's page can ask the Windows app for.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aliceHost', {
  platform: 'windows',
  arrived: () => ipcRenderer.send('alice:arrived'),
  show: () => ipcRenderer.send('alice:show'),
  act: (action) => ipcRenderer.invoke('alice:act', action),
  drive: (op) => ipcRenderer.invoke('alice:drive', op),
  onStop: (cb) => { const h = () => cb(); ipcRenderer.on('alice:stop', h); return () => ipcRenderer.off('alice:stop', h); },
});
