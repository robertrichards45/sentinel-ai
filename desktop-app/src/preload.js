// The only things Alice's page can ask the Windows app for.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aliceHost', {
  platform: 'windows',
  arrived: () => ipcRenderer.send('alice:arrived'),
  show: () => ipcRenderer.send('alice:show'),
  act: (action) => ipcRenderer.invoke('alice:act', action),
});
