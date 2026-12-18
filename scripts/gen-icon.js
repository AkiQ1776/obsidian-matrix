// Draws app/icon.png (the default Obsidian gem) with Electron's own canvas.
// Run: /usr/lib/electron44/electron scripts/gen-icon.js   (or `npm run icon`)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { DRAW } = require('../app/icondraw');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<html></html>');
  const url = await win.webContents.executeJavaScript(`(${DRAW})(${JSON.stringify({ size: 512 })})`);
  fs.writeFileSync(path.join(__dirname, '..', 'app', 'icon.png'), Buffer.from(url.slice(22), 'base64'));
  console.log('wrote app/icon.png');
  app.quit();
});
