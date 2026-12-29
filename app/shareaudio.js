// Screen-share audio without Obsidian's own sound (Linux / PipeWire only).
// While a share with audio is live, this creates a virtual PipeWire microphone,
// "Obsidian Share Audio", and links every app's playback into it except Obsidian's.
// The page sends that mic as the stream's audio, so viewers hear your games and music
// but not the call coming back to them. Every app is shared unless it was switched off in the
// Go live window or on the Obsidian Plugins page (kept in share-apps.json).
// On Windows none of this runs: main.js asks Electron for native loopback audio instead.
const { execFile, execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CONFIG_DIR } = require('./paths');

// Tests: OBS_SHARE_SINK keeps a dummy off the installed app's virtual mic, and OBS_SHARE_ONLY
// limits the share to apps whose name starts with it, so the PC's real sound never enters a test call.
const SINK = process.env.OBS_SHARE_SINK || 'obsidian_share';
const ONLY = process.env.OBS_SHARE_ONLY || '';
const APP_NAME = 'Obsidian';   // PipeWire application.name of our own playback streams
const NEEDS_PIPEWIRE = 'Stream sound needs PipeWire as the sound system (package: pipewire-pulse).';
let moduleId = null, watcher = null, live = false, ownName = APP_NAME;

function supported() { return process.platform === 'linux'; }
function setOwnName(n) { ownName = n || APP_NAME; }

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10000, maxBuffer: 64 << 20 }, (err, out, errOut) =>
      err ? reject(new Error((errOut || err.message).trim())) : resolve(out));
  });
}

function unloadStale() {
  if (!supported()) return;
  try {
    const mods = execFileSync('pactl', ['list', 'modules', 'short'], { encoding: 'utf8', timeout: 5000 });
    for (const line of mods.split('\n')) {
      if (line.split(/\s+/).includes(`sink_name=${SINK}`)) {
        execFileSync('pactl', ['unload-module', line.split('\t')[0]], { timeout: 5000 });
      }
    }
  } catch {}
}

// Our own playback (the call) has application.name = the app's name (Electron sets it from
// app.getName(), so a test copy named "Obsidian Test" is matched through ownName).
function isOwn(props) {
  return props['application.name'] === ownName || props['application.name'] === APP_NAME
    || props['node.name'] === SINK;
}

// Apps switched off for the share: { key: shown name }. Anything not listed is shared.
const OFF_FILE = path.join(CONFIG_DIR, 'share-apps.json');
let off = null;
function offApps() {
  if (off) return off;
  off = new Map();
  try {
    for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(OFF_FILE, 'utf8')).off)) off.set(k, String(v));
  } catch {}
  return off;
}

// "PipeWire ALSA [game.exe]" -> "game.exe". The key ignores upper and lower case.
function appOf(props) {
  const raw = String(props['application.name'] || props['media.name'] || props['node.name'] || 'Unknown app');
  const name = (/^PipeWire ALSA \[(.+)\]$/.exec(raw) || [null, raw])[1].trim().slice(0, 80);
  return { key: name.toLowerCase(), name: name.charAt(0).toUpperCase() + name.slice(1) };
}

const isPlayback = n => n.info?.props?.['media.class'] === 'Stream/Output/Audio' && !isOwn(n.info.props)
  && (!ONLY || String(n.info.props['application.name'] || '').startsWith(ONLY));

// Apps playing now, plus the ones switched off earlier: [{ key, name, on, playing }].
async function apps() {
  if (!supported() || missingTool()) return [];
  const found = new Map();
  for (const o of JSON.parse(await run('pw-dump', []))) {
    if (o.type !== 'PipeWire:Interface:Node' || !isPlayback(o)) continue;
    const a = appOf(o.info.props);
    found.set(a.key, { ...a, on: !offApps().has(a.key), playing: true });
  }
  for (const [key, name] of offApps()) if (!found.has(key)) found.set(key, { key, name, on: false, playing: false });
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function setApp(arg) {
  const key = String((arg && arg.key) || '').slice(0, 80);
  if (key) {
    if (arg.on) offApps().delete(key); else offApps().set(key, String(arg.name || key).slice(0, 80));
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(OFF_FILE, JSON.stringify({ off: Object.fromEntries(offApps()) }, null, 2) + '\n');
    if (live) await sync();
  }
  return apps();
}

// One pass at a time, so an older pass can't link an app that was just switched off.
let queue = Promise.resolve();
function sync() { return (queue = queue.catch(() => {}).then(syncNow)); }

// Link every shared playback stream into the virtual mic (left to left, right to right) and
// unlink the ones that were switched off.
async function syncNow() {
  const objs = JSON.parse(await run('pw-dump', []));
  const nodes = objs.filter(o => o.type === 'PipeWire:Interface:Node');
  const ports = objs.filter(o => o.type === 'PipeWire:Interface:Port');
  const links = new Set(objs.filter(o => o.type === 'PipeWire:Interface:Link')
    .map(o => `${o.info['output-port-id']}>${o.info['input-port-id']}`));
  const target = nodes.find(n => n.info?.props?.['node.name'] === SINK);
  if (!target) return false;
  const inputs = {};
  for (const p of ports) {
    if (p.info.direction === 'input' && p.info.props['node.id'] === target.id) {
      inputs[p.info.props['audio.channel']] = p.id;
    }
  }
  const sources = new Map(nodes.filter(isPlayback).map(n => [n.id, !offApps().has(appOf(n.info.props).key)]));
  for (const p of ports) {
    if (p.info.direction !== 'output' || !sources.has(p.info.props['node.id'])) continue;
    const ch = p.info.props['audio.channel'];
    const dests = ch === 'MONO' ? [inputs.FL, inputs.FR] : [inputs[ch]];
    for (const d of dests) {
      const on = sources.get(p.info.props['node.id']);
      if (d != null && links.has(`${p.id}>${d}`) !== on) {
        await run('pw-link', [...(on ? [] : ['-d']), String(p.id), String(d)]).catch(() => {});
      }
    }
  }
  return true;
}

// The programs this needs, and what distros call the package.
const TOOLS = [['pactl', 'pulseaudio-utils (Arch: libpulse)'],
  ['pw-dump', 'pipewire-bin (Fedora: pipewire-utils, openSUSE: pipewire-tools)'],
  ['pw-link', 'pipewire-bin (Fedora: pipewire-utils, openSUSE: pipewire-tools)']];
function missingTool() {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  return TOOLS.find(([bin]) => !dirs.some(d => d && fs.existsSync(path.join(d, bin))));
}

// Sleeps until the sound server reports a new playback stream, then links it. The second pass
// catches streams whose ports show up late.
function watch() {
  let soon = null, late = null, tail = '';
  const link = () => { if (live) sync().catch(() => {}); };
  const p = watcher = spawn('pactl', ['subscribe'], { env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] });
  p.stdout.on('data', d => {
    const lines = (tail + d).split('\n');
    tail = lines.pop();
    if (!lines.some(l => /'new' on sink-input/.test(l))) return;
    clearTimeout(soon); clearTimeout(late);
    soon = setTimeout(link, 150); late = setTimeout(link, 1500);
  });
  let ended = false;
  const again = () => {   // sound server restarted: listen again
    if (ended) return;
    ended = true;
    clearTimeout(soon); clearTimeout(late);
    if (live && watcher === p) setTimeout(() => { if (live && watcher === p) { watch(); link(); } }, 2000);
  };
  p.on('error', again); p.on('exit', again);
}

async function start() {
  if (!supported()) return false;
  if (live) return true;
  const missing = missingTool();
  if (missing) throw new Error(`${missing[0]} is not installed. Package: ${missing[1]}.`);
  unloadStale();
  try {
    moduleId = (await run('pactl', ['load-module', 'module-null-sink',
      'media.class=Audio/Source/Virtual', `sink_name=${SINK}`,
      'channel_map=front-left,front-right',
      'sink_properties=device.description=Obsidian-Share-Audio'])).trim();
  } catch (e) {   // plain PulseAudio refuses media.class
    console.log('obsidian: share mic refused:', e.message);
    throw new Error(NEEDS_PIPEWIRE);
  }
  // Systems that still play sound through PulseAudio never show the mic in PipeWire.
  let ready = false;
  for (let i = 0; i < 10 && !ready; i++) {
    await new Promise(r => setTimeout(r, 300));
    ready = await sync().catch(() => false);
  }
  if (!ready) { stop(); throw new Error(NEEDS_PIPEWIRE); }
  live = true;
  watch();
  sync().catch(() => {});   // anything that started while the listener was starting
  return true;
}

function stop() {
  live = false;
  if (watcher) { watcher.kill(); watcher = null; }
  if (moduleId) {
    try { execFileSync('pactl', ['unload-module', moduleId], { timeout: 5000 }); } catch {}
    moduleId = null;
  }
}

module.exports = { start, stop, apps, setApp, unloadStale, setOwnName, supported, SINK };
