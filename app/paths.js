// Where Obsidian keeps its files. Linux: ~/.config/obsidian-matrix, Windows: %APPDATA%\obsidian-matrix.
// OBS_CONFIG moves everything (used to run a second copy side by side).
const os = require('os');
const path = require('path');

function configDir() {
  if (process.env.OBS_CONFIG) return process.env.OBS_CONFIG;
  const home = os.homedir();
  let base;
  if (process.platform === 'win32') base = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  else if (process.platform === 'darwin') base = path.join(home, 'Library', 'Application Support');
  else base = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'obsidian-matrix');
}

const CONFIG_DIR = configDir();
// Generated icons (tray badges, themed icon): cache folder per platform.
const CACHE_DIR = path.join(CONFIG_DIR, 'cache');

module.exports = { CONFIG_DIR, CACHE_DIR };
