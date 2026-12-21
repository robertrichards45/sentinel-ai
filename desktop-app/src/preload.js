// The only things Alice's page can ask the Windows app for.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aliceHost', {
  platform: 'windows',
  arrived: () => ipcRenderer.send('alice:arrived'),
  sentAway: () => ipcRenderer.send('alice:sent-away'),
  show: () => ipcRenderer.send('alice:show'),
  convo: (on) => ipcRenderer.send('alice:convo', !!on),
  here: (on) => ipcRenderer.send('alice:here', !!on),
  hide: () => ipcRenderer.send('alice:hide'),
  orb: (on) => ipcRenderer.send('alice:orb', !!on),
  state: (s) => ipcRenderer.send('alice:state', String(s)),
  level: (v) => ipcRenderer.send('alice:level', Number(v) || 0),
  approval: (on) => ipcRenderer.send('alice:approval', !!on),
  notify: (title, body) => ipcRenderer.send('alice:notify', { title: String(title || ''), body: String(body || '') }),
  settings: () => ipcRenderer.invoke('alice:settings'),
  context: () => ipcRenderer.invoke('alice:context'),
  governance: () => ipcRenderer.invoke('alice:governance'),
  governanceUpdate: (patch) => ipcRenderer.invoke('alice:governance-update', patch),
  governanceResolve: (id, decision) => ipcRenderer.invoke('alice:governance-resolve', { id, decision }),
  filesRoots: () => ipcRenderer.invoke('alice:files-roots'),
  filesList: (dirPath, opts) => ipcRenderer.invoke('alice:files-list', dirPath, opts),
  filesHash: (filePath) => ipcRenderer.invoke('alice:files-hash', filePath),
  act: (action) => ipcRenderer.invoke('alice:act', action),
  drive: (op) => ipcRenderer.invoke('alice:drive', op),
  onStop: (cb) => { const h = () => cb(); ipcRenderer.on('alice:stop', h); return () => ipcRenderer.off('alice:stop', h); },
  onCommand: (cb) => { const h = (_e, m) => cb(m || {}); ipcRenderer.on('alice:command', h); return () => ipcRenderer.off('alice:command', h); },
});
