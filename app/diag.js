// Anonymous diagnostics: what Obsidian needs to know to fix a problem, and nothing about who
// sent it. Kept: Obsidian/Electron version, OS, desktop session, GPU and its video features,
// audio devices, codec and microphone checks, and the last errors and crashes. Removed:
// names, accounts, messages, links, IDs, IP addresses and home folders. Sent only when the
// user clicks Send, after they have seen the full text, to the developer's ntfy.sh topic.
// Linux reports distro, VA drivers and PipeWire tools; Windows reports the OS build, GPU
// and audio devices (from the page).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// Also kept in <config dir>/ntfy-topic.
const TOPIC = 'obsidian-diag-38v5kke2ruzza4upsqu553';
const LOG_MAX = 60;
const log = [];
let flagFile = '';

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Mask anything that could point to a person.
function scrub(s) {
  let out = String(s)
    .replace(/https?:\/\/[^\s'")]+/g, u => { try { return new globalThis.URL(u).hostname + '/…'; } catch { return '<link>'; } })
    .replace(/\/home\/[^/\s]+/g, '~').replace(/[A-Za-z]:\\Users\\[^\\\s]+/g, '~')
    .replace(new RegExp(esc(os.homedir()), 'g'), '~')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
    .replace(/[@!#$][\w.=-]+:[\w.-]+\.[a-z]{2,}/gi, '<matrix-id>')   // Matrix user/room ids
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>')
    .replace(/\b[0-9a-f]{24,}\b/gi, '<hex>')
    .replace(/\b\d{12,}\b/g, '<id>');
  try { out = out.replace(new RegExp('\\b' + esc(os.userInfo().username) + '\\b', 'g'), '<user>'); } catch {}
  try { out = out.replace(new RegExp('\\b' + esc(os.hostname()) + '\\b', 'g'), '<host>'); } catch {}
  return out;
}

// Remember recent problems; the same line repeated only counts up.
function note(kind, msg) {
  const text = scrub(msg).slice(0, 220);
  const last = log[log.length - 1];
  if (last && last.text === text) { last.n++; return; }
  log.push({ t: new Date().toISOString().slice(11, 19), kind, text, n: 1 });
  if (log.length > LOG_MAX) log.shift();
}

// A flag file that exists while Obsidian runs: if it's still there at start, the last run crashed.
function start(configDir) {
  flagFile = path.join(configDir, 'running');
  try { if (fs.existsSync(flagFile)) note('crash', 'the previous run ended without closing (crash or forced stop)'); } catch {}
  try { fs.mkdirSync(configDir, { recursive: true }); fs.writeFileSync(flagFile, String(Date.now())); } catch {}
}
function stop() { try { fs.unlinkSync(flagFile); } catch {} }

function run(cmd, args, timeout = 3000) {
  return new Promise(r => execFile(cmd, args, { timeout, windowsHide: true }, (e, out) => r(e ? '' : String(out))));
}
const have = bin => { try { return fs.existsSync(bin); } catch { return false; } };

async function system(app) {
  const lines = [];
  lines.push(`Obsidian ${app.getVersion()} · Electron ${process.versions.electron} · Chrome ${process.versions.chrome}`);
  if (process.platform === 'linux') {
    let distro = '';
    try { distro = /^PRETTY_NAME="?([^"\n]*)/m.exec(fs.readFileSync('/etc/os-release', 'utf8'))[1]; } catch {}
    lines.push(`System: ${distro || 'Linux'} · kernel ${os.release()} · ${process.env.XDG_SESSION_TYPE || '?'} · ${process.env.XDG_CURRENT_DESKTOP || '?'}`);
  } else {
    // Windows: os.version() is e.g. "Windows 11 Pro"; release is the build number.
    lines.push(`System: ${typeof os.version === 'function' ? os.version() : process.platform} · ${process.platform} ${os.release()} ${os.arch()}`);
  }
  lines.push(`PC: ${os.cpus().length} threads, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM (${Math.round(os.freemem() / 2 ** 30)} GB free) · Obsidian using ${Math.round(app.getAppMetrics().reduce((a, m) => a + m.memory.workingSetSize, 0) / 1024)} MB · up ${Math.round(process.uptime() / 60)} min`);
  try {
    const g = await app.getGPUInfo('basic');
    for (const d of g.gpuDevice || [])
      lines.push(`GPU${d.active ? ' (in use)' : ''}: vendor 0x${d.vendorId.toString(16)} device 0x${d.deviceId.toString(16)}${d.driverVendor ? ' · ' + d.driverVendor + ' ' + (d.driverVersion || '') : ''}`);
  } catch {}
  try {
    const f = app.getGPUFeatureStatus();
    lines.push('GPU features: ' + ['gpu_compositing', 'video_decode', 'video_encode', 'webgl', 'rasterization'].map(k => `${k}=${f[k]}`).join(' '));
  } catch {}
  if (process.platform === 'linux') {
    for (const [bin, label] of [['/usr/bin/vainfo', 'vainfo'], ['/usr/bin/pactl', 'pactl'], ['/usr/bin/pw-cli', 'pipewire']])
      lines.push(`${label}: ${have(bin) ? 'installed' : 'missing'}`);
    const va = [];
    for (const dir of ['/usr/lib/x86_64-linux-gnu/dri', '/usr/lib/aarch64-linux-gnu/dri', '/usr/lib64/dri', '/usr/lib/dri'])
      try { va.push(...fs.readdirSync(dir).filter(f => /_drv_video\.so$/.test(f))); } catch {}
    lines.push('VA drivers: ' + ([...new Set(va)].join(' ') || 'none'));
  } else if (process.platform === 'win32') {
    lines.push('Screen-share audio: native loopback (includes Obsidian\'s own call audio)');
  }
  return lines;
}

// Other programs holding the mic or camera (a common reason for silence or a black camera).
// Linux only: asks PipeWire/PulseAudio and scans /proc. Windows cannot list this without
// extra tools, so it reports nothing there and the page-side device list is what counts.
async function holders(app) {
  const mic = new Set(), cam = new Set();
  if (process.platform !== 'linux') return { mic: [], cam: [] };
  const own = new Set(app.getAppMetrics().map(m => m.pid).concat(process.pid));
  for (const block of (await run('pactl', ['list', 'source-outputs'])).split(/\n(?=Source Output #)/)) {
    const name = /application\.name = "([^"]*)"/.exec(block), pid = /application\.process\.id = "(\d+)"/.exec(block);
    if (!name || (pid && own.has(+pid))) continue;
    mic.add(name[1] + (pid ? ` (pid ${pid[1]})` : ''));
  }
  for (const pid of fs.readdirSync('/proc').filter(p => /^\d+$/.test(p))) {
    if (own.has(+pid)) continue;
    let fds; try { fds = fs.readdirSync(`/proc/${pid}/fd`); } catch { continue; }
    for (const fd of fds) {
      let t; try { t = fs.readlinkSync(`/proc/${pid}/fd/${fd}`); } catch { continue; }
      if (/^\/dev\/video\d+$/.test(t)) {
        let comm = '?'; try { comm = fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim(); } catch {}
        cam.add(`${comm} (pid ${pid})`); break;
      }
    }
  }
  return { mic: [...mic], cam: [...cam] };
}

// page: what the renderer measured (codecs, devices, mic level). Builds the text the user sees.
async function report(app, page, comment) {
  const out = ['== Obsidian diagnostics ==', ...(await system(app))];
  if (page) {
    out.push('', '== In the page ==');
    for (const l of [].concat(page).slice(0, 30)) out.push(scrub(l).slice(0, 200));
  }
  const h = await holders(app).catch(() => ({ mic: [], cam: [] }));
  if (process.platform === 'linux') {
    out.push('', '== Other apps using the mic / camera ==',
      'Mic: ' + (h.mic.join(', ') || 'none'), 'Camera: ' + (h.cam.join(', ') || 'none'));
  }
  const p = [].concat(page || []).join('\n');
  const micBad = /Mic test: (failed|.*(SILENT|MUTED))/.test(p), camBad = /Camera test: (BUSY|failed|.*BLACK)/.test(p);
  if (micBad || camBad) {
    const what = [micBad && 'microphone', camBad && 'camera'].filter(Boolean).join(' and ');
    const busy = [...(micBad ? h.mic : []), ...(camBad ? h.cam : [])];
    out.push('', `WARNING: the ${what} is not picking up${micBad ? ' (did you talk during the check?)' : ''}.` + (busy.length
      ? ` It may be taken by another app: ${busy.join(', ')}. Close it (Discord, Zoom, OBS, a browser tab with a call), then check again.`
      : ' Check the mute switch or key, the input chosen in the call, and that the device is plugged in.'));
  }
  out.push('', `== Recent problems (${log.length}) ==`);
  for (const e of log.slice(-25)) out.push(`${e.t} ${e.kind}${e.n > 1 ? ' ×' + e.n : ''}: ${e.text}`);
  if (comment) out.push('', '== What happened (from the user) ==', scrub(comment).slice(0, 600));
  return out.join('\n').slice(0, 3900);
}

function send(net, app, text) {
  return new Promise(resolve => {
    const req = net.request({ method: 'POST', url: 'https://ntfy.sh/' + TOPIC });
    req.setHeader('Title', `Obsidian ${app.getVersion()} diagnostics`);
    req.setHeader('Tags', 'wrench');
    req.on('response', r => { r.on('data', () => {}); r.on('end', () => resolve(r.statusCode === 200)); });
    req.on('error', () => resolve(false));
    req.end(String(text).slice(0, 3900));
  });
}

module.exports = { note, start, stop, report, send, scrub, holders, TOPIC };
