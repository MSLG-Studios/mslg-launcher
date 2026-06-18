/* ============================================================
   low-launcher / src/preload.js
   Secure bridge — exposes only what the renderer needs
   ============================================================ */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  // window controls
  minimize:     ()       => ipcRenderer.send('win-minimize'),
  close:        ()       => ipcRenderer.send('win-close'),
  openExternal: (url)    => ipcRenderer.send('open-external', url),

  // async operations
  getState:      ()      => ipcRenderer.invoke('get-state'),
  browseFolder:  ()      => ipcRenderer.invoke('browse-folder'),
  verifyInstall: (path)  => ipcRenderer.invoke('verify-install', path),
  installGame:   (opts)  => ipcRenderer.invoke('install-game', opts),
  launchGame:    ()      => ipcRenderer.invoke('launch-game'),

  // progress events from main
  onProgress: (cb) => ipcRenderer.on('install-progress', (_, data) => cb(data))
});
