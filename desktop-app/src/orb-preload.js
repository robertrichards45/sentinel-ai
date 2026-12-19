const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('aliceOrb', {
  onState: (cb) => ipcRenderer.on('orb:state', (_e, s) => cb(s || {})),
  onLevel: (cb) => ipcRenderer.on('orb:level', (_e, v) => cb(Number(v) || 0)),
  onTransfer: (cb) => ipcRenderer.on('orb:transfer', (_e, d) => cb(d)),
  onTip: (cb) => ipcRenderer.on('orb:tip', (_e, t) => cb(String(t || '').slice(0, 60))),
  dragStart: () => ipcRenderer.send('orb:drag-start'),
  dragTo: (dx, dy) => ipcRenderer.send('orb:drag', Math.round(dx), Math.round(dy)),
  dragEnd: () => ipcRenderer.send('orb:drag-end'),
  click: () => ipcRenderer.send('orb:click'),
  flick: (dir) => ipcRenderer.send('orb:flick', dir === 'up' ? 'up' : 'down'),
  menu: () => ipcRenderer.send('orb:menu'),
});
