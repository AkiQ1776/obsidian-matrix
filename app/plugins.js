// Settings for Obsidian's built-in plugins (the "Obsidian Plugins" settings page),
// stored in the config folder as plugins.json.
const fs = require('fs');
const path = require('path');
const { CONFIG_DIR } = require('./paths');

const FILE = path.join(CONFIG_DIR, 'plugins.json');

const DEFAULTS = {
  silentTyping: true,   // never tell the room you are typing
  hidePresence: true,   // sync as offline: nobody sees when you are online
  followDevice: true,   // use the system default mic/speakers instead of a fixed device
  lightShare: true,     // cap the screen share at 720p30 when the GPU can't encode video
  compatVideo: false,   // send call video as VP8, for friends whose app can't play H264
  blurMedia: true,      // eye button on pictures and videos
  cleanLinks: true,     // strip tracking parameters from links you send
  xLinks: true,         // send X/Twitter links as fixupx.com so the preview works
  hideBluesky: true,    // hide Bluesky link previews
};
const KEYS = Object.keys(DEFAULTS);

let cache = null;

function get() {
  if (cache) return cache;
  let s = {};
  try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  cache = { ...DEFAULTS };
  for (const k of KEYS) if (typeof s[k] === 'boolean') cache[k] = s[k];
  return cache;
}

// Takes the whole settings object back from the page, keeping only known fields.
function set(next) {
  const cur = get();
  cache = { ...cur };
  for (const k of KEYS) if (next && typeof next[k] === 'boolean') cache[k] = next[k];
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(cache, null, 2) + '\n');
  return cache;
}

// Pictures and videos you blurred, by address (without the size part), newest last.
const BLUR_FILE = path.join(CONFIG_DIR, 'blurred.json');
let blurred = null;
function blurList() {
  if (!blurred) { try { blurred = JSON.parse(fs.readFileSync(BLUR_FILE, 'utf8')); } catch {} }
  if (!Array.isArray(blurred)) blurred = [];
  return blurred;
}
function setBlur(arg) {
  const key = String((arg && arg.key) || '').slice(0, 600);
  if (!key) return blurList();
  blurred = blurList().filter(k => k !== key);
  if (arg.on) blurred.push(key);
  blurred = blurred.slice(-5000);
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(BLUR_FILE, JSON.stringify(blurred) + '\n');
  return blurred;
}

module.exports = { get, set, blurList, setBlur };
