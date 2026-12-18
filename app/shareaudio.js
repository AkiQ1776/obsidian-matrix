// Screen-share audio without Obsidian's own sound (Linux / PipeWire only).
// While a share with audio is live, this creates a virtual PipeWire microphone,
// "Obsidian Share Audio", and links every app's playback into it except Obsidian's.
// The page sends that mic as the stream's audio, so viewers hear your games and music
// but not the call coming back to them.
// On Windows none of this runs: main.js asks Electron for native loopback audio instead.
const { execFile, execFileSync } = require('child_process');

const SINK = 'obsidian_share';
const APP_NAME = 'Obsidian';   // PipeWire application.name of our own playback streams
let moduleId = null, timer = null, ownName = APP_NAME;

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
      if (line.includes(`sink_name=${SINK}`)) {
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

// Link any new playback stream into the virtual mic (left to left, right to right).
async function sync() {
  const objs = JSON.parse(await run('pw-dump', []));
  const nodes = objs.filter(o => o.type === 'PipeWire:Interface:Node');
  const ports = objs.filter(o => o.type === 'PipeWire:Interface:Port');
  const links = new Set(objs.filter(o => o.type === 'PipeWire:Interface:Link')
    .map(o => `${o.info.output_port_id}>${o.info.input_port_id}`));
  const target = nodes.find(n => n.info?.props?.['node.name'] === SINK);
  if (!target) return;
  const inputs = {};
  for (const p of ports) {
    if (p.info.direction === 'input' && p.info.props['node.id'] === target.id) {
      inputs[p.info.props['audio.channel']] = p.id;
    }
  }
  const sources = new Set(nodes
    .filter(n => n.info?.props?.['media.class'] === 'Stream/Output/Audio' && !isOwn(n.info.props))
    .map(n => n.id));
  for (const p of ports) {
    if (p.info.direction !== 'output' || !sources.has(p.info.props['node.id'])) continue;
    const ch = p.info.props['audio.channel'];
    const dests = ch === 'MONO' ? [inputs.FL, inputs.FR] : [inputs[ch]];
    for (const d of dests) {
      if (d != null && !links.has(`${p.id}>${d}`)) {
        await run('pw-link', [String(p.id), String(d)]).catch(() => {});
      }
    }
  }
}

async function start() {
  if (!supported()) return false;
  if (timer) return true;
  unloadStale();
  moduleId = (await run('pactl', ['load-module', 'module-null-sink',
    'media.class=Audio/Source/Virtual', `sink_name=${SINK}`,
    'channel_map=front-left,front-right',
    'sink_properties=device.description=Obsidian-Share-Audio'])).trim();
  await new Promise(r => setTimeout(r, 300));
  await sync();
  timer = setInterval(() => sync().catch(() => {}), 1000);
  return true;
}

function stop() {
  clearInterval(timer);
  timer = null;
  if (moduleId) {
    try { execFileSync('pactl', ['unload-module', moduleId], { timeout: 5000 }); } catch {}
    moduleId = null;
  }
}

module.exports = { start, stop, unloadStale, setOwnName, supported, SINK };
