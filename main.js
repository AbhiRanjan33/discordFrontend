const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), // Secure bridge to renderer
      nodeIntegration: false, // Security best practice
      contextIsolation: true,
    },
  });

  win.loadFile('login.html'); // Loads the entry HTML
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// IPC for secure communication (e.g., from renderer to main)
ipcMain.handle('store-data', async (event, key, value) => {
  // Use electron-store or localStorage for token storage
  // For now, placeholder
});