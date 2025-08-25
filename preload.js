const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Expose safe APIs here if needed (e.g., for notifications)
  sendNotification: (title, body) => ipcRenderer.send('notify', { title, body }),
});