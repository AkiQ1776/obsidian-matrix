// Obsidian's page-side half. Runs in the client page AND in the Element Call iframe inside it
// (main.js sets nodeIntegrationInSubFrames), because calls and screen share live in the iframe.
//   every frame: screen-share audio + light share, follow-system-audio, call stats, device-busy help
//   top frame:   title bar, Obsidian Themes/Plugins settings pages, silent typing, link cleaning,
//                X links, Bluesky hider, blur media, holiday prompt
const { webFrame, contextBridge, ipcRenderer } = require('electron');

const isTop = webFrame.parent === null;
const PLATFORM = process.platform;

contextBridge.exposeInMainWorld('obsShareAudio', on => ipcRenderer.invoke('obs-share-audio', !!on));
contextBridge.exposeInMainWorld('obsShareApps', arg => ipcRenderer.invoke('obs-share-apps', arg));
contextBridge.exposeInMainWorld('obsPlugins', (action, arg) => ipcRenderer.invoke('obs-plugins', action, arg));
contextBridge.exposeInMainWorld('obsThemes', (action, arg) => ipcRenderer.invoke('obs-themes', action, arg));
contextBridge.exposeInMainWorld('obsAccounts', (action, arg) => ipcRenderer.invoke('obs-accounts', action, arg));
contextBridge.exposeInMainWorld('obsPlatform', PLATFORM);
contextBridge.exposeInMainWorld('obsHw', {
  fix: () => ipcRenderer.invoke('obs-hw-fix'),
  copy: text => ipcRenderer.invoke('obs-copy', String(text)),
});
contextBridge.exposeInMainWorld('obsHoliday', {
  pending: () => ipcRenderer.invoke('obs-holiday-pending'),
  answer: (key, yes) => ipcRenderer.invoke('obs-holiday-answer', String(key), !!yes),
  onAsk: cb => ipcRenderer.on('obs-holiday', (e, h) => cb(h)),
});
contextBridge.exposeInMainWorld('obsWindow', {
  frameless: isTop ? ipcRenderer.sendSync('obs-window', 'frameless') : false,
  minimize: () => ipcRenderer.sendSync('obs-window', 'minimize'),
  maximize: () => ipcRenderer.sendSync('obs-window', 'maximize'),
  close: () => ipcRenderer.sendSync('obs-window', 'close'),
});

// Runs a function in the page's own world (the page cannot see this preload's scope).
// Every-frame calls are also recorded as FRAME_KIT (see "Call frame rescue" below).
let KIT = [];
const inPage = (fn, ...args) => {
  if (KIT) KIT.push('(' + fn.toString() + ')(' + args.map(a => JSON.stringify(typeof a === 'boolean' ? false : a)).join(',') + ')');
  return webFrame.executeJavaScript('(' + fn.toString() + ')(' + args.map(a => JSON.stringify(a)).join(',') + ')');
};

// ---------------------------------------------------------------------------------------
// Every frame: lighter screen share, screen-share audio, follow system audio.
// ---------------------------------------------------------------------------------------

// Obsidian's own chrome inside any frame (the Go-live picker and the call notices): dark glass,
// warm off-white text, ember accents. The glow is multiplied by --obs-glow (main.js sends the
// value, default 1; see app/themes/obsidian.css).
const FRAME_CSS = `
.obs-pk { position: fixed; inset: 0; z-index: 2147483003; display: grid; place-items: center; background: rgba(0, 0, 0,.6);
  backdrop-filter: blur(10px); font: 14px/1.4 Inter, 'Noto Sans', 'DejaVu Sans', sans-serif; color: #e8e2da; }
.obs-pk-card { width: min(420px, 92vw); padding: 22px; border-radius: 18px; box-sizing: border-box;
  background: linear-gradient(180deg, rgba(19, 19, 19,.94), rgba(6, 6, 6,.96)); backdrop-filter: blur(24px);
  border: 1px solid rgba(232,226,218,.13); box-shadow: 0 20px 60px rgba(0,0,0,.6), 0 0 calc(var(--obs-glow,1) * 40px) rgb(255 72 0 / calc(var(--obs-glow,1) * .10)); }
.obs-pk-title { font-size: 18px; font-weight: 700; margin-bottom: 14px; }
.obs-pk-lab { color: #b4ab9f; margin-bottom: 6px; }
.obs-pk-row { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.obs-chip { padding: 8px 14px; border: 1px solid rgba(232,226,218,.14); border-radius: 10px; background: rgba(232,226,218,.05);
  color: #e8e2da; cursor: pointer; font: inherit; font-weight: 600; transition: background .15s, border-color .15s; }
.obs-chip:hover { background: rgba(232,226,218,.10); }
.obs-chip.on { border-color: rgb(255 72 0 / .85); background: rgb(255 72 0 / .14); box-shadow: 0 0 calc(var(--obs-glow,1) * 12px) rgb(255 72 0 / calc(var(--obs-glow,1) * .22)); }
.obs-pk-audio { display: flex; gap: 8px; align-items: center; margin-bottom: 16px; }
.obs-pk-audio input { appearance: none; width: 17px; height: 17px; margin: 0; border-radius: 5px; border: 1px solid rgba(232,226,218,.28);
  background: rgba(232,226,218,.06); display: grid; place-content: center; cursor: pointer; }
.obs-pk-audio input:checked { background: #ff4800; border-color: #ff4800; }
.obs-pk-audio input:checked::after { content: ""; width: 4px; height: 8px; border: solid #000000; border-width: 0 2px 2px 0; transform: rotate(45deg) translate(-1px,-1px); }
.obs-pk-audio:has(+ .obs-pk-apps) { margin-bottom: 8px; }
.obs-pk-apps { margin: 0 0 16px 25px; }
.obs-pk-apps[hidden] { display: none; }
.obs-apps { display: flex; gap: 6px; flex-wrap: wrap; max-height: 150px; overflow-y: auto; }
.obs-apps .obs-chip { padding: 5px 11px; font-size: 13px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.obs-apps .obs-chip:not(.on) { color: #8d857b; text-decoration: line-through; }
.obs-apps-note { color: #b4ab9f; font-size: 12px; margin-top: 6px; }
.obs-pk-btns { display: flex; gap: 8px; justify-content: flex-end; }
.obs-pk-x, .obs-pk-go, .obs-mini { border: 0; border-radius: 10px; cursor: pointer; font: inherit; }
.obs-pk-x { padding: 8px 14px; background: rgba(232,226,218,.08); color: #e8e2da; }
.obs-pk-go { padding: 8px 18px; background: #ff4800; color: #000000; font-weight: 700; }
.obs-pk-go:hover, .obs-mini:hover { background: #ff7a45; }
.obs-pk button:focus-visible, .obs-note-box button:focus-visible { outline: 2px solid rgb(255 72 0 / .85); outline-offset: 2px; }
.obs-note-box { position: fixed; left: 50%; transform: translateX(-50%); z-index: 2147483002; max-width: 560px; padding: 14px 16px;
  border-radius: 16px; background: rgba(11, 11, 11,.92); backdrop-filter: blur(18px); border: 1px solid rgba(232,226,218,.13);
  border-left: 3px solid #ff4800; color: #e8e2da; font: 13px/1.45 Inter, 'Noto Sans', 'DejaVu Sans', sans-serif; box-shadow: 0 12px 40px rgba(0,0,0,.6); }
.obs-hwfix { bottom: 92px; }
.obs-toast { top: 44px; font-size: 14px; }
.obs-t-title { font-weight: 700; margin-bottom: 4px; }
.obs-t-btns { display: flex; gap: 8px; margin-top: 10px; justify-content: flex-end; }
.obs-hw-row { display: flex; gap: 6px; align-items: center; margin-top: 8px; }
.obs-hw-code { flex: 1; user-select: all; padding: 5px 8px; border-radius: 8px; background: rgba(0,0,0,.35); font-size: 12px; word-break: break-all; }
.obs-mini { padding: 6px 12px; background: #ff4800; color: #000000; font-weight: 700; font-size: 12px; }
.obs-mini.quiet { background: rgba(232,226,218,.1); color: #e8e2da; }
.obs-mini.quiet:hover { background: rgba(232,226,218,.16); }
`;
{
  const inject = css => {
    let el = document.getElementById('obs-frame-style');
    if (!el) { el = document.createElement('style'); el.id = 'obs-frame-style'; (document.head || document.documentElement).appendChild(el); }
    el.textContent = FRAME_CSS + (css || '');
  };
  const go = () => {
    inject('');
    // Element Call (a sub-frame) gets its palette and the glow value from the main process.
    // The top frame gets its themes from applyStyles; a copy here would go stale when switched.
    if (window.top !== window) ipcRenderer.invoke('obs-themes', 'frame-css').then(css => { if (typeof css === 'string') inject(css); }).catch(() => {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go, { once: true }); else go();
}

// Buttons for the apps whose sound goes into the share, used by the Go live window and the
// Obsidian Plugins page. Lit = shared. Refreshes while it is on screen.
inPage(() => {
  window.obsAppChips = box => {
    box.innerHTML = '<div class="obs-apps"></div><div class="obs-apps-note"></div>';
    const [list, note] = box.children;
    let shown = '';
    const draw = apps => {
      const now = JSON.stringify(apps);
      if (now === shown) return;
      shown = now;
      list.replaceChildren(...apps.map(a => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'obs-chip' + (a.on ? ' on' : '');
        b.textContent = a.name;   // app names come from other programs: never as HTML
        b.title = a.on ? 'Shared. Click to leave it out.' : 'Left out. Click to share it.';
        b.setAttribute('aria-pressed', a.on);
        b.onclick = async e => { e.preventDefault(); e.stopPropagation(); draw(await window.obsShareApps({ key: a.key, name: a.name, on: !a.on })); };
        return b;
      }));
      note.textContent = apps.length ? 'Click an app to leave its sound out. Apps that start later are shared too.' : 'No app is playing sound. Apps that start later are shared.';
    };
    const load = async () => { const apps = await window.obsShareApps().catch(() => null); if (apps) draw(apps); };
    load();
    const t = setInterval(() => { if (box.isConnected) load(); else clearInterval(t); }, 3000);
  };
});

// Quality picker shown before going live (in the call iframe), and sender tuning.
inPage(platform => {
  const PRESETS = [['720p', 1280, 720, 2500000], ['1080p', 1920, 1080, 6000000], ['1440p', 2560, 1440, 10000000], ['Source', 3840, 2160, 16000000]];
  window.obsPickQuality = hasAudio => new Promise(async resolve => {
    const saved = JSON.parse(localStorage.getItem('obs-share-pick') || '{"p":1,"fps":30,"audio":true}');
    const d = document.createElement('div');
    d.className = 'obs-pk';
    let st = { ...saved };
    const chip = (attr, val, on, label) => `<button data-${attr}="${val}" class="obs-chip${on ? ' on' : ''}">${label}</button>`;
    const draw = () => {
      d.innerHTML = `<div class="obs-pk-card">
        <div class="obs-pk-title">Go live</div>
        <div class="obs-pk-lab">Quality</div>
        <div class="obs-pk-row">${PRESETS.map((p, i) => chip('p', i, st.p === i, p[0])).join('')}</div>
        <div class="obs-pk-lab">Frame rate</div>
        <div class="obs-pk-row">${[30, 60].map(f => chip('f', f, st.fps === f, f + ' fps')).join('')}</div>
        ${hasAudio ? `<label class="obs-pk-audio"><input type="checkbox" data-a ${st.audio ? 'checked' : ''}> Share sound (all apps except Obsidian)</label>${platform === 'linux' ? `<div class="obs-pk-apps" ${st.audio ? '' : 'hidden'}></div>` : ''}` : ''}
        <div class="obs-pk-btns"><button data-x class="obs-pk-x">Cancel</button>
        <button data-go class="obs-pk-go">Choose screen…</button></div></div>`;
      const box = d.querySelector('.obs-pk-apps');
      if (box) window.obsAppChips(box);
    };
    d.onclick = e => {
      const t = e.target;
      if (t.dataset.p) { st.p = +t.dataset.p; draw(); }
      else if (t.dataset.f) { st.fps = +t.dataset.f; draw(); }
      else if (t.dataset.a !== undefined) { st.audio = t.checked; const box = d.querySelector('.obs-pk-apps'); if (box) box.hidden = !st.audio; }
      else if (t.dataset.x !== undefined) { d.remove(); resolve(null); }
      else if (t.dataset.go !== undefined) {
        localStorage.setItem('obs-share-pick', JSON.stringify(st)); d.remove();
        const [, w, h, br] = PRESETS[st.p];
        resolve({ w, h, fps: st.fps, audio: !!st.audio && hasAudio, bitrate: Math.round(br * (st.fps === 60 ? 1.5 : 1)) });
      }
    };
    draw(); document.body.appendChild(d);
  });
  // Sender tuning: screen-share video gets the chosen bitrate and frame rate, and keeps
  // resolution over frame rate for text and detail. The codec is H264 (scripts/tune-call.js).
  const RS = RTCRtpSender.prototype, origSet = RS.setParameters;
  RS.setParameters = function (p) {
    try {
      const pre = window.__obsPreset, t = this.track;
      if (pre && t && t.kind === 'video' && t.contentHint !== 'motion' && p && p.encodings) {
        const set = (window.__obsShareTrack && window.__obsShareTrack === t.id) || (t.label && /screen|window|monitor|display/i.test(t.label));
        if (set) {
          for (const e of p.encodings) { e.maxBitrate = pre.bitrate; e.maxFramerate = pre.fps; e.scaleResolutionDownBy = 1; }
          p.degradationPreference = 'maintain-resolution';
        }
      }
    } catch {}
    return origSet.call(this, p);
  };
}, PLATFORM);

// Lighter screen share: once the share is running, look at the encoder really in use. If it is
// the processor, cap the share at 720p30 and (Linux) offer the command that installs the driver.
// (mediaCapabilities is no help: it calls H264 slow and AV1 fast where the opposite is true.)
inPage(() => {
  window.obsLightShare = async stream => {
    try {
      const plug = await window.obsPlugins('get');
      if (!plug || plug.lightShare === false) return;
      const video = stream.getVideoTracks()[0];
      if (!video) return;
      for (let i = 0; i < 8; i++) {
        await new Promise(r => setTimeout(r, 2500));
        if (video.readyState !== 'live') return;
        for (const pc of window.__obsPcs || []) {
          const sender = pc.connectionState === 'connected' && pc.getSenders().find(s => s.track && s.track.id === video.id);
          if (!sender) continue;
          const out = [];
          (await sender.getStats()).forEach(r => { if (r.type === 'outbound-rtp' && r.encoderImplementation && r.framesEncoded > 10) out.push(r); });
          if (!out.length) continue;
          const hw = out.some(r => r.powerEfficientEncoder);
          console.warn('obs-share: encoder', out[0].encoderImplementation, 'hardware', hw);
          if (hw) return;
          await video.applyConstraints({ width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 30 } });
          window.obsHwHint && window.obsHwHint();
          return;
        }
      }
    } catch (e) { console.warn('obs-share: light share failed', e && e.message); }
  };
  // Card telling the user how to get hardware video (distro and GPU specific command).
  let shownAt = 0;
  window.obsHwHint = async () => {
    if (Date.now() - shownAt < 10 * 60000) return;
    const fix = await window.obsHw.fix().catch(() => null);
    if (!fix || !fix.cmd) return;
    shownAt = Date.now();
    document.getElementById('obs-hwfix')?.remove();
    const box = document.createElement('div');
    box.id = 'obs-hwfix';
    box.className = 'obs-note-box obs-hwfix';
    const say = document.createElement('div');
    say.innerHTML = '<b>Screen share is using the processor.</b> Your graphics chip is not encoding video, most likely because its video driver is missing. Run this in a terminal, then restart Obsidian:';
    const row = document.createElement('div');
    row.className = 'obs-hw-row';
    const code = document.createElement('code');
    code.textContent = fix.cmd;
    code.className = 'obs-hw-code';
    const mk = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; b.className = 'obs-mini'; return b; };
    const copy = mk('Copy', e => { e.stopPropagation(); window.obsHw.copy(fix.cmd); copy.textContent = 'Copied'; setTimeout(() => (copy.textContent = 'Copy'), 1500); });
    const close = mk('Dismiss', () => box.remove());
    close.classList.add('quiet');
    row.append(code, copy, close);
    box.append(say, row);
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 45000);
  };
});

// Screen share: video from the system picker. Audio:
//   Linux: the "Obsidian Share Audio" virtual mic (every app's sound except Obsidian's, shareaudio.js)
//   Windows: Electron's native loopback audio, which main.js attaches to the stream itself
inPage(platform => {
  const md = MediaDevices.prototype;
  const origDisplay = md.getDisplayMedia;
  md.getDisplayMedia = async function (constraints = {}) {
    console.warn('obs-share: getDisplayMedia', JSON.stringify(constraints));
    const pick = await window.obsPickQuality(!!constraints.audio);
    if (!pick) throw new DOMException('Cancelled', 'NotAllowedError');
    window.__obsPreset = pick;
    constraints = { ...constraints, video: { width: { ideal: pick.w }, height: { ideal: pick.h }, frameRate: { ideal: pick.fps, max: pick.fps } },
      audio: pick.audio ? constraints.audio : false };
    if (platform !== 'linux') {
      const stream = await origDisplay.call(this, constraints);
      window.__obsShareTrack = stream.getVideoTracks()[0] && stream.getVideoTracks()[0].id;
      window.obsLightShare(stream);
      return stream;
    }
    const stream = await origDisplay.call(this, { ...constraints, audio: false });
    window.__obsShareTrack = stream.getVideoTracks()[0] && stream.getVideoTracks()[0].id;
    window.obsLightShare(stream);
    if (!constraints.audio) return stream;
    const started = await window.obsShareAudio(true);
    console.warn('obs-share: virtual mic started', started);
    if (!started) return stream;
    let mic = null;
    for (let i = 0; i < 10 && !mic; i++) {
      const devs = await navigator.mediaDevices.enumerateDevices();
      mic = devs.find(d => d.kind === 'audioinput' && /^obsidian/i.test(d.label));
      if (!mic) await new Promise(r => setTimeout(r, 300));
    }
    console.warn('obs-share: mic', mic ? mic.label : 'NOT FOUND');
    if (!mic) { window.obsShareAudio(false); return stream; }
    const audio = await navigator.mediaDevices.getUserMedia({ audio: {
      deviceId: { exact: mic.deviceId }, channelCount: 2, obsKeep: true,
      echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const [track] = audio.getAudioTracks();
    stream.addTrack(track);
    const video = stream.getVideoTracks()[0];
    let done = false;
    const end = () => { if (done) return; done = true; track.stop(); window.obsShareAudio(false); };
    video.addEventListener('ended', end);
    const origStop = video.stop.bind(video);
    video.stop = () => { origStop(); end(); };
    return stream;
  };
}, PLATFORM);

// Follow system audio: open the system default mic/speakers instead of a fixed device; the
// default follows newly connected earbuds mid-call by itself.
inPage(() => {
  let plug = null;
  const load = () => window.obsPlugins('get').then(p => { plug = p; }).catch(() => {});
  load(); new BroadcastChannel('obs-plugins').onmessage = load;
  const follow = () => !plug || plug.followDevice !== false;
  const realGUM = MediaDevices.prototype.getUserMedia;
  MediaDevices.prototype.getUserMedia = function (c) {
    if (c && c.audio && typeof c.audio === 'object') {
      const audio = { ...c.audio };
      if (audio.obsKeep) delete audio.obsKeep;   // screen-share audio keeps its own device
      else if (follow()) delete audio.deviceId;
      c = { ...c, audio };
    }
    return realGUM.call(this, c);
  };
  for (const proto of [HTMLMediaElement.prototype, window.AudioContext && AudioContext.prototype]) {
    if (!proto || !proto.setSinkId) continue;
    const realSink = proto.setSinkId;
    proto.setSinkId = function (id) { return realSink.call(this, follow() ? '' : id); };
  }
});

// Diagnostics, page side (every frame): remembers call connections so a report can say whether
// sound leaves and arrives. The top frame also measures codecs, devices and the mic.
inPage(isTopFrame => {
  const pcs = window.__obsPcs = new Set();
  const PC = window.RTCPeerConnection;
  if (PC && !PC.__obs) {
    const Wrapped = function (...a) { const pc = new PC(...a); pcs.add(pc); pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'closed') pcs.delete(pc); }); return pc; };
    Wrapped.prototype = PC.prototype; Object.setPrototypeOf(Wrapped, PC); Wrapped.__obs = true;
    window.RTCPeerConnection = Wrapped;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // Live call numbers from this frame's connections.
  window.__obsCall = async () => {
    const out = []; let n = 0;
    for (const pc of pcs) {
      if (pc.connectionState !== 'connected') continue;
      try {
        const st = await pc.getStats(); const parts = [];
        st.forEach(r => {
          if (r.kind !== 'audio') return;
          if (r.type === 'media-source') parts.push(`mic level ${(r.audioLevel || 0).toFixed(3)}`);
          if (r.type === 'outbound-rtp') parts.push(`sent ${Math.round((r.bytesSent || 0) / 1024)} KB`);
          if (r.type === 'inbound-rtp') parts.push(`received ${Math.round((r.bytesReceived || 0) / 1024)} KB level ${(r.audioLevel || 0).toFixed(3)} lost ${r.packetsLost || 0}`);
        });
        st.forEach(r => {
          if (r.type === 'outbound-rtp' && r.kind === 'video') parts.push(`video out ${r.frameWidth || '?'}x${r.frameHeight || '?'}@${Math.round(r.framesPerSecond || 0)}fps${r.qualityLimitationReason && r.qualityLimitationReason !== 'none' ? ' limited by ' + r.qualityLimitationReason : ''}`);
          if (r.type === 'inbound-rtp' && r.kind === 'video') parts.push(`video in ${r.frameWidth || '?'}x${r.frameHeight || '?'}@${Math.round(r.framesPerSecond || 0)}fps dropped ${r.framesDropped || 0}`);
        });
        out.push(`Call connection ${++n}: ${parts.join(' · ') || 'no audio'}`);
      } catch {}
    }
    return out;
  };
  if (!isTopFrame) return;
  window.__obsDiag = async () => {
    const out = [];
    try {
      const res = [];
      for (const [name, type] of [['H264', 'video/H264'], ['VP8', 'video/VP8'], ['VP9', 'video/VP9'], ['AV1', 'video/AV1']]) {
        const cfg = { type: 'webrtc', video: { contentType: type, width: 1920, height: 1080, bitrate: 4e6, framerate: 30 } };
        const [e, d] = await Promise.all([navigator.mediaCapabilities.encodingInfo(cfg), navigator.mediaCapabilities.decodingInfo(cfg)]);
        const v = x => !x.supported ? 'no' : x.powerEfficient ? 'hw' : 'sw';
        res.push(`${name} enc ${v(e)} dec ${v(d)}`);
      }
      out.push('Video codecs (hw = graphics chip, sw = processor): ' + res.join(' · '));
    } catch (e) { out.push('Video codecs: check failed ' + e.message); }
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      for (const kind of ['audioinput', 'audiooutput', 'videoinput']) {
        const l = devs.filter(d => d.kind === kind);
        out.push(`${kind}: ${l.length} · ${l.map(d => (d.label || '?').slice(0, 50)).join(' | ')}`);
      }
    } catch (e) { out.push('Devices: ' + e.message); }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      const t = s.getAudioTracks()[0], set = t.getSettings();
      const ctx = new AudioContext(), an = ctx.createAnalyser();
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Float32Array(an.fftSize); let peak = 0;
      for (let i = 0; i < 20; i++) { await wait(100); an.getFloatTimeDomainData(buf); for (const x of buf) peak = Math.max(peak, Math.abs(x)); }
      out.push(`Mic test: "${(t.label || '?').slice(0, 50)}" ${t.muted ? 'MUTED by system' : 'live'} · ${set.sampleRate || '?'} Hz ${set.channelCount || '?'} ch · peak level ${(peak * 100).toFixed(1)}% ${peak < 0.002 ? '(SILENT: no sound reaches Obsidian)' : ''}`);
      s.getTracks().forEach(x => x.stop()); ctx.close();
    } catch (e) { out.push('Mic test: failed: ' + (e.name === 'NotReadableError' ? 'BUSY (another app is using it) ' : '') + e.name + ' ' + e.message); }
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      if (!devs.some(d => d.kind === 'videoinput')) out.push('Camera test: no camera');
      else {
        const s = await navigator.mediaDevices.getUserMedia({ video: true });
        const t = s.getVideoTracks()[0], v = document.createElement('video');
        v.muted = true; v.srcObject = s; await v.play().catch(() => {}); await wait(1200);
        const c = document.createElement('canvas'); c.width = 32; c.height = 18;
        const g = c.getContext('2d'); g.drawImage(v, 0, 0, 32, 18);
        const px = g.getImageData(0, 0, 32, 18).data; let sum = 0; for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
        const lum = sum / (px.length / 4) / 3;
        out.push(`Camera test: "${(t.label || '?').slice(0, 50)}" ${v.videoWidth}×${v.videoHeight} · brightness ${lum.toFixed(0)}/255 ${!v.videoWidth || lum < 3 ? '(BLACK: no picture reaches Obsidian)' : 'ok'}`);
        s.getTracks().forEach(x => x.stop());
      }
    } catch (e) { out.push('Camera test: ' + (e.name === 'NotReadableError' ? 'BUSY (another app is using it) ' : 'failed: ') + e.name + ' ' + e.message); }
    out.push(`Window ${innerWidth}×${innerHeight} @${devicePixelRatio}x · ${navigator.language}`);
    return out;
  };
}, isTop);

// Viewer: clicking a stream tile (a video element in the call) opens it large; Esc or a second
// click closes it. Fullscreen via the element's own requestFullscreen.
inPage(isTopFrame => {
  if (isTopFrame) return;
  document.addEventListener('dblclick', e => {
    const v = e.target.closest && (e.target.closest('video') || (e.target.querySelector && e.target.querySelector('video')));
    if (!v) return;
    if (document.fullscreenElement) document.exitFullscreen(); else v.requestFullscreen && v.requestFullscreen().catch(() => {});
  }, true);
}, isTop);

// Self-help (every frame): a camera or mic that will not start names the app holding it.
// The button sends diagnostics.
inPage(() => {
  const md = navigator.mediaDevices;
  if (!md || md.__obsHelp) return;
  md.__obsHelp = true;
  const shown = {};
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (key, title, text, extra) => {
    if (shown[key] && Date.now() - shown[key] < 10 * 60000) return;
    shown[key] = Date.now();
    document.getElementById('obs-help')?.remove();
    const d = document.createElement('div');
    d.id = 'obs-help';
    d.className = 'obs-note-box obs-toast';
    d.innerHTML = `<div class="obs-t-title">⚠️ ${title}</div><div class="obs-t-text">${text}</div>
      <div class="obs-t-btns">
        <button data-a="close" class="obs-mini quiet">Dismiss</button>
        <button data-a="send" class="obs-mini">Send diagnostics</button></div>`;
    d.onclick = e => {
      const a = e.target.dataset && e.target.dataset.a;
      if (!a) return;
      d.remove();
      if (a === 'send') window.obsPlugins('diag-offer', { title, detail: d.innerText.split('\n').slice(1, -1).join(' ') + (extra ? ' ' + extra : '') });
    };
    document.body.appendChild(d);
  };
  const busy = async (kind, err) => {
    const h = await window.obsPlugins('holders').catch(() => null) || { mic: [], cam: [] };
    const who = kind === 'camera' ? h.cam : h.mic;
    toast('busy-' + kind, `Your ${kind} won't start`, who.length
      ? `It is being used by <b>${esc(who.join(', '))}</b>. Close that app (or leave its call), then try again.`
      : `Another app may be using it (Discord, Zoom, OBS, a browser call). Close it and try again. If none is open, unplug and replug the ${kind}.`, err);
  };
  const gum = md.getUserMedia.bind(md);
  md.getUserMedia = async c => {
    try { return await gum(c); } catch (e) {
      if (e && (e.name === 'NotReadableError' || e.name === 'TrackStartError' || e.name === 'AbortError'))
        busy(c && c.video ? 'camera' : 'microphone', e.name + ': ' + e.message);
      throw e;
    }
  };
});

// ---------------------------------------------------------------------------------------
// Top frame only from here on.
// ---------------------------------------------------------------------------------------
// Call frame rescue. Electron sometimes skips this preload in the Element Call iframe when a
// call starts (it only runs after a reload, which would drop the call). Then the frame has no
// Go-live picker, share sound, follow-system-audio or call styling. The top frame watches for
// such a frame and sets it up itself while it is still loading: it lends its bridge functions
// and runs the same every-frame code in it (same origin, so this is allowed).
const FRAME_KIT = KIT; KIT = null;
if (isTop) {
  webFrame.executeJavaScript('(' + ((kit, css) => {
    const BRIDGES = ['obsShareAudio', 'obsShareApps', 'obsPlugins', 'obsThemes', 'obsHw', 'obsHoliday'];
    const setup = w => {
      if (!w || w.__obsKit || typeof w.obsShareAudio === 'function') return true;
      let href = '';
      try { href = w.location.href; } catch { return true; }   // not same origin: leave it
      if (!/element-call/.test(href)) return false;            // still about:blank, try again
      w.__obsKit = true;
      for (const k of BRIDGES) if (window[k]) w[k] = window[k];
      w.obsWindow = { frameless: false, minimize() {}, maximize() {}, close() {} };
      const style = () => {
        const d = w.document;
        let el = d.getElementById('obs-frame-style');
        if (!el) { el = d.createElement('style'); el.id = 'obs-frame-style'; (d.head || d.documentElement).appendChild(el); }
        el.textContent = css;
        window.obsThemes('frame-css').then(c => { if (typeof c === 'string') el.textContent = css + c; }).catch(() => {});
      };
      if (w.document.readyState === 'loading') w.document.addEventListener('DOMContentLoaded', style, { once: true }); else style();
      for (const code of kit) { try { w.eval(code); } catch (e) { console.warn('obs-kit: frame code failed', e && e.message); } }
      console.warn('obs-kit: call frame set up by the top frame');
      return true;
    };
    const watch = f => {
      if (f.__obsWatch) return; f.__obsWatch = true;
      const t0 = Date.now();
      const tick = () => { let done = false; try { done = setup(f.contentWindow); } catch {} if (!done && Date.now() - t0 < 15000) setTimeout(tick, 5); };
      tick();
      f.addEventListener('load', () => { try { setup(f.contentWindow); } catch {} });
    };
    const scan = () => document.querySelectorAll('iframe').forEach(watch);
    const start = () => { new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true }); scan(); };
    if (document.documentElement) start(); else document.addEventListener('readystatechange', start, { once: true });
  }).toString() + ')(' + JSON.stringify(FRAME_KIT) + ',' + JSON.stringify(FRAME_CSS) + ')');
}

if (isTop) {

// Privacy defaults: on a fresh profile the client's own settings start private (seeded once, so
// anything you change later sticks). Read receipts go out as m.read.private (hideActivity),
// link previews are off in every room, media loads only when clicked.
try {
  // Applied once per profile (also over settings an older build left behind); later changes stick.
  if (localStorage.getItem('obs-seeded') !== '2') {
    const cur = JSON.parse(localStorage.getItem('settings') || '{}');
    localStorage.setItem('settings', JSON.stringify({ ...cur, hideActivity: true, urlPreview: false, encUrlPreview: false, mediaAutoLoad: false }));
    localStorage.setItem('obs-seeded', '2');
  }
} catch {}

// Plugins that watch the Matrix traffic: silent typing, clean links, X links, Bluesky hider.
//   presence: GET .../sync gets set_presence=offline
//   typing:   PUT .../rooms/{id}/typing/{user}  -> answered locally with {} (main.js also cancels it)
//   sending:  PUT .../rooms/{id}/send/m.room.message/{txn}  -> links in the text are cleaned/fixed
//   previews: GET .../preview_url?url=...  -> x.com links are fetched as fixupx.com, Bluesky is hidden
inPage(() => {
  let plug = null;
  const load = () => window.obsPlugins('get').then(p => { plug = p; localStorage.setItem('obs-compat-video', p.compatVideo ? '1' : ''); }).catch(() => {});
  load();
  window.obsReloadPlugins = load;
  const X = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w{1,15}\/status\/\d+[^\s<>)\]"']*)/gi;
  const BSKY = /(^|\.)(bsky\.app|bsky\.social)$/i;
  // ClearURLs-style: drop tracking parameters and keep everything else as typed.
  const TRACK = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|msclkid|yclid|twclid|igsh|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|ref_src|ref_url|si|feature|share_id|rcm|wt_mc|spm|scm|trk|trackingId|_ga|_gl|oly_\w+|vero_\w+)$/i;
  const PER_SITE = { 'x.com': /^(s|t)$/, 'twitter.com': /^(s|t)$/, 'fixupx.com': /^(s|t)$/, 'reddit.com': /^(share_id|context|rdt)$/,
    'tiktok.com': /^(_r|_t|is_from_webapp|sender_device|web_id)$/, 'amazon.com': /^(ref|ref_|pd_rd_\w+|pf_rd_\w+|psc|content-id|crid|sprefix|qid)$/ };
  const clean = raw => {
    let tail = '';
    const m = /[).,!?]+$/.exec(raw);
    if (m) { tail = m[0]; raw = raw.slice(0, -tail.length); }
    try {
      const u = new URL(raw);
      const host = u.hostname.replace(/^(www|m|mobile|old)\./, '');
      const site = Object.keys(PER_SITE).find(h => host === h || host.endsWith('.' + h));
      let dropped = false;
      for (const k of [...u.searchParams.keys()]) {
        if (TRACK.test(k) || (site && PER_SITE[site].test(k))) { u.searchParams.delete(k); dropped = true; }
      }
      if (!dropped) return raw + tail;
      return u.toString().replace(/\?$/, '') + tail;
    } catch { return raw + tail; }
  };
  window.__obsClean = clean;
  const fixText = s => {
    if (typeof s !== 'string' || !/https?:/i.test(s)) return s;
    if (plug.cleanLinks) s = s.replace(/https?:\/\/[^\s<>"']+/gi, clean);
    if (plug.xLinks) s = s.replace(X, 'https://fixupx.com/$1');
    return s;
  };
  const FIELDS = ['body', 'formatted_body'];
  const fixContent = c => {
    if (!c || typeof c !== 'object') return c;
    for (const k of FIELDS) if (typeof c[k] === 'string') c[k] = fixText(c[k]);
    if (c['m.new_content']) fixContent(c['m.new_content']);
    return c;
  };
  const path = u => { try { return new URL(u, location.href).pathname; } catch { return ''; } };
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : input && input.url;
      const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (plug && url) {
        const p = path(url);
        if (method === 'PUT' && /\/_matrix\/client\/[^/]+\/rooms\/[^/]+\/typing\/[^/]+$/.test(p) && plug.silentTyping)
          return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
        if (method === 'PUT' && /\/_matrix\/client\/[^/]+\/rooms\/[^/]+\/send\/m\.room\.message\//.test(p)
            && (plug.cleanLinks || plug.xLinks) && init && typeof init.body === 'string') {
          try { init = { ...init, body: JSON.stringify(fixContent(JSON.parse(init.body))) }; } catch {}
        }
        if (method === 'GET' && plug.hidePresence && /\/_matrix\/client\/[^/]+\/sync$/.test(p)) {
          const u = new URL(url, location.href);
          u.searchParams.set('set_presence', 'offline');
          input = typeof input === 'string' ? u.toString() : new Request(u.toString(), input);
        }
        if (method === 'GET' && /\/_matrix\/(client|media)\/[^/]+\/preview_url$/.test(p)) {
          const u = new URL(url, location.href);
          const target = u.searchParams.get('url') || '';
          let host = ''; try { host = new URL(target).hostname; } catch {}
          if (plug.hideBluesky && BSKY.test(host))
            return Promise.resolve(new Response('{"errcode":"M_NOT_FOUND","error":"hidden"}', { status: 404, headers: { 'Content-Type': 'application/json' } }));
          if (plug.xLinks && X.test(target)) {
            X.lastIndex = 0;
            u.searchParams.set('url', target.replace(X, 'https://fixupx.com/$1'));
            input = typeof input === 'string' ? u.toString() : new Request(u.toString(), input);
          }
          X.lastIndex = 0;
        }
      }
    } catch (e) { console.warn('obs-plugins: fetch hook failed', e && e.message); }
    return realFetch.call(this, input, init);
  };
});

// Blur media: an eye button on pictures and videos in the timeline. Blurred ones are remembered
// by message (event id + position) in <config>/blurred.json, so they stay blurred after a restart.
inPage(() => {
  let on = true, set = new Set();
  const load = async () => {
    const p = await window.obsPlugins('get'); on = !!(p && p.blurMedia);
    set = new Set(await window.obsPlugins('blurred') || []);
    document.documentElement.classList.toggle('obs-blur-on', on);
    apply();
  };
  const MEDIA = '[data-message-item] img, [data-message-item] video';
  const big = el => (el.clientWidth || el.width) >= 64 && (el.clientHeight || el.height) >= 64;
  const key = el => {
    const item = el.closest('[data-message-item]'); if (!item) return '';
    const all = [...item.querySelectorAll('img, video')].filter(big);
    const i = all.indexOf(el);
    return i < 0 ? '' : (item.getAttribute('data-message-id') || '') + '#' + i;
  };
  const apply = () => {
    for (const el of document.querySelectorAll(MEDIA)) {
      if (!big(el)) { el.classList.remove('obs-blurred'); continue; }
      const k = key(el);
      el.classList.toggle('obs-blurred', on && !!k && set.has(k));
    }
  };
  const style = document.createElement('style');
  style.textContent = `
    .obs-blurred { filter: blur(28px) !important; transition: filter .2s; }
    .obs-blur-btn { position: fixed; z-index: 2147483001; width: 30px; height: 30px; border: 0; border-radius: 999px; cursor: pointer;
      display: grid; place-items: center; color: #fff; background: #000a; backdrop-filter: blur(10px); opacity: .9; }
    .obs-blur-btn:hover { opacity: 1; background: #000d; }
    .obs-blur-btn svg { width: 17px; height: 17px; }`;
  const eye = shut => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${shut ? '<path d="M3 3l18 18"/>' : ''}</svg>`;
  let btn = null, target = null, hideT = null;
  const place = () => {
    if (!btn || !target || !target.isConnected) return;
    const r = target.getBoundingClientRect();
    btn.style.left = (r.left + 8) + 'px'; btn.style.top = (r.top + 8) + 'px';
  };
  const show = el => {
    if (!btn) {
      btn = document.createElement('button');
      btn.className = 'obs-blur-btn';
      btn.onmouseenter = () => clearTimeout(hideT);
      btn.onmouseleave = () => { hideT = setTimeout(() => btn && btn.remove(), 300); };
      btn.onclick = async e => {
        e.preventDefault(); e.stopPropagation();
        const k = key(target); if (!k) return;
        set = new Set(await window.obsPlugins('blur', { key: k, on: !set.has(k) }) || []);
        apply(); show(target);
      };
    }
    target = el;
    const b = set.has(key(el));
    btn.innerHTML = eye(!b);
    btn.title = b ? 'Unblur' : 'Blur this (stays blurred)';
    btn.setAttribute('aria-label', btn.title);
    if (!btn.isConnected) document.body.appendChild(btn);
    clearTimeout(hideT); place();
  };
  const start = () => {
    document.head.appendChild(style);
    load(); new BroadcastChannel('obs-plugins').onmessage = load;
    document.addEventListener('mouseover', e => {
      if (!on) return;
      const el = e.target.closest && e.target.closest(MEDIA);
      if (el && big(el) && key(el)) show(el);
      else if (btn && e.target !== btn && !btn.contains(e.target) && !(target && target.contains && target.contains(e.target))) {
        clearTimeout(hideT); hideT = setTimeout(() => btn && btn.remove(), 300);
      }
    }, true);
    document.addEventListener('scroll', place, true);
    let q = false;
    new MutationObserver(() => { if (q || !set.size) return; q = true; requestAnimationFrame(() => { q = false; apply(); }); })
      .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
});

// ---------------------------------------------------------------------------------------
// UI in the page: the slim title bar, the "Obsidian Themes" / "Obsidian Plugins" settings pages,
// and the holiday question. The client's colours are hashed variables; main.js maps them (VARS).
// ---------------------------------------------------------------------------------------
const obsUi = async (platform) => {
  const VARS = await window.obsThemes('vars') || {};
  const tok = css => css.replace(/\$([A-Z]\w+\.[A-Z]\w+)/g, (all, k) => VARS[k] ? `var(${VARS[k]})` : '#888');
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const css = tok(`
  html.obs-frameless { --obs-titlebar: 26px; }
  html.obs-frameless body { margin-top: var(--obs-titlebar) !important; height: calc(100vh - var(--obs-titlebar)) !important; }
  html.obs-frameless #root { height: 100% !important; }
  #obs-titlebar { position: fixed; top: 0; left: 0; right: 0; height: var(--obs-titlebar); z-index: 2147483000;
    display: flex; align-items: center; justify-content: flex-end; -webkit-app-region: drag;
    background: transparent; user-select: none; transition: background .2s, backdrop-filter .2s; }
  #obs-titlebar:hover { background: color-mix(in srgb, $Background.Container 55%, transparent); backdrop-filter: blur(14px) saturate(1.2); }
  #obs-titlebar .obs-title { position: absolute; left: 14px; font: 600 11px/1 system-ui, sans-serif;
    letter-spacing: .04em; color: $Background.OnContainer; opacity: 0; transition: opacity .2s; }
  #obs-titlebar:hover .obs-title { opacity: .85; }
  #obs-titlebar button { -webkit-app-region: no-drag; appearance: none; border: 0; background: transparent;
    width: 40px; height: 100%; display: grid; place-items: center; color: $Background.OnContainer;
    opacity: 0; transition: opacity .15s, background .15s, color .15s; cursor: pointer; }
  #obs-titlebar:hover button { opacity: .85; }
  #obs-titlebar button:hover { opacity: 1; background: $Background.ContainerHover; }
  #obs-titlebar button.obs-close:hover { background: #e5484d; color: #fff; }
  #obs-titlebar svg { width: 10px; height: 10px; }

  [data-obs-item].obs-on { background: $Background.ContainerActive; }
  /* While one of our pages is open, the client's own selected entry stops looking selected. */
  .obs-own-open > [aria-pressed="true"]:not([data-obs-item]) { background: transparent !important; }
  #obs-panel { position: absolute; top: 0; bottom: 0; right: 0; z-index: 50; overflow-y: auto; padding: 28px 40px 60px; box-sizing: border-box; }
  #obs-panel h1 { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
  #obs-panel h2 { font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; opacity: .65; margin: 26px 0 10px; }
  #obs-panel .obs-sub { opacity: .72; font-size: 13.5px; margin: 0; }
  .obs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; }
  .obs-card { border: 1px solid $Surface.ContainerLine; border-radius: 12px; padding: 13px 15px; background: $SurfaceVariant.Container;
    display: flex; flex-direction: column; gap: 6px; transition: border-color .15s, box-shadow .15s; }
  .obs-card.on { border-color: $Primary.Main; box-shadow: 0 0 0 1px $Primary.Main inset; }
  .obs-card .top { display: flex; align-items: center; gap: 8px; }
  .obs-card .name { font-weight: 700; font-size: 15px; flex: 1; }
  .obs-card .order { font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 99px; background: $Primary.Main; color: $Primary.OnMain; }
  .obs-card .desc { font-size: 13px; opacity: .75; }
  .obs-card .meta { font-size: 11px; opacity: .55; }
  .obs-switch { position: relative; width: 40px; height: 24px; border-radius: 99px; border: 0; cursor: pointer;
    background: $Secondary.Container; transition: background .15s; flex: none; }
  .obs-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
  .obs-switch.on { background: $Primary.Main; }
  .obs-switch.on::after { transform: translateX(16px); }
  .obs-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
  .obs-row .grow { flex: 1; min-width: 200px; }
  .obs-seg { display: inline-flex; gap: 6px; }
  .obs-btn { border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 600; font-size: 13px; cursor: pointer; background: $Secondary.Container; color: $Secondary.OnContainer; }
  .obs-btn.primary { background: $Primary.Main; color: $Primary.OnMain; }
  .obs-btn:hover { filter: brightness(1.12); }
  .obs-slider { display: flex; align-items: center; gap: 10px; font-size: 12px; opacity: .85; }
  .obs-slider input { flex: 1; accent-color: $Primary.Main; }
  .obs-slider span { width: 36px; text-align: right; }
  .obs-time, .obs-text { background: $Background.Container; color: inherit; border: 1px solid $Surface.ContainerLine; border-radius: 6px; padding: 4px 8px; font: inherit; font-size: 13px; color-scheme: dark; }
  #obs-acct-back { position: fixed; top: 38px; left: 18px; z-index: 2147482999; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
  .obs-note { font-size: 12px; color: $Primary.OnContainer; }
  #obs-holiday { position: fixed; inset: 0; z-index: 2147483002; display: grid; place-items: center; background: rgba(0,0,0,.35); backdrop-filter: blur(10px); }
  #obs-holiday .card { width: min(380px, 90vw); padding: 26px 28px 18px; border-radius: 16px; text-align: center;
    background: $Surface.Container; color: $Surface.OnContainer; border: 1px solid $Surface.ContainerLine; box-shadow: 0 16px 48px rgba(0,0,0,.5); font-size: 14px; line-height: 1.5; }
  #obs-holiday .sym { font-size: 40px; line-height: 1; margin-bottom: 10px; }
  #obs-holiday .t { font-size: 19px; font-weight: 700; margin-bottom: 6px; }
  #obs-holiday .d { opacity: .75; }
  #obs-holiday .b { display: flex; gap: 10px; justify-content: center; margin-top: 18px; }
  #obs-holiday .f { margin-top: 14px; font-size: 11px; opacity: .55; }`);
  const style = document.createElement('style');
  style.id = 'obs-ui-style';
  style.textContent = css;
  document.head.appendChild(style);

  // ---- title bar (Linux: Obsidian draws its own slim one; Windows keeps the native frame) ----
  const icons = {
    minimize: '<svg viewBox="0 0 10 10"><path d="M1 5h8" stroke="currentColor" stroke-width="1.2"/></svg>',
    maximize: '<svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
    close: '<svg viewBox="0 0 10 10"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.2"/></svg>',
  };
  function titlebar() {
    const frameless = window.obsWindow.frameless;
    document.documentElement.classList.toggle('obs-frameless', !!frameless);
    if (!frameless || document.getElementById('obs-titlebar')) return;
    const bar = document.createElement('div');
    bar.id = 'obs-titlebar';
    bar.innerHTML = `<span class="obs-title">Obsidian</span>${['minimize', 'maximize', 'close'].map(a => `<button class="obs-${a}" data-w="${a}" aria-label="${a}">${icons[a]}</button>`).join('')}`;
    bar.addEventListener('click', e => { const b = e.target.closest('button'); if (b) window.obsWindow[b.dataset.w](); });
    bar.addEventListener('dblclick', e => { if (!e.target.closest('button')) window.obsWindow.maximize(); });
    document.body.appendChild(bar);
  }

  // ---- pages in Settings ----
  let state = null, plug = null, open = null, diagText = '';
  const ORDER = ['advent', 'christmas', 'epiphany', 'st-patrick', 'lent', 'palm-sunday', 'good-friday', 'easter',
    'ascension', 'pentecost', 'trinity', 'reformation', 'all-saints'].map(n => `builtin:${n}.css`);
  const pages = {
    themes: { label: 'Obsidian Themes', load: async () => { state = await window.obsThemes('list'); }, draw: drawThemes },
    plugins: { label: 'Obsidian Plugins', load: async () => { plug = await window.obsPlugins('get'); }, draw: drawPlugins },
  };
  const render = panel => pages[open].draw(panel);

  // On the login page: the way back to an account that is already signed in.
  let backBusy = false;
  async function loginBack() {
    const box = document.getElementById('obs-acct-back');
    if (!/^\/(login|register|reset-password)/.test(location.pathname)) { if (box) box.remove(); return; }
    if (box || backBusy) return;
    backBusy = true;
    const a = await window.obsAccounts('get').catch(() => null);
    backBusy = false;
    const others = a ? a.list.filter(x => x.id !== a.active && x.user) : [];
    if (!others.length || document.getElementById('obs-acct-back')) return;
    const d = document.createElement('div');
    d.id = 'obs-acct-back';
    d.innerHTML = others.map(x => `<button class="obs-btn" data-acct="${esc(x.id)}">← Back to ${esc(x.user)}</button>`).join('');
    d.onclick = e => { const b = e.target.closest('button'); if (b) window.obsAccounts('switch', b.dataset.acct); };
    document.body.appendChild(d);
  }

  function drawThemes(panel) {
    if (!state) { panel.innerHTML = '<p class="obs-sub">Loading…</p>'; return; }
    const card = t => `
        <div class="obs-card ${t.position ? 'on' : ''}">
          <div class="top"><span class="name">${esc(t.name)}</span>
            ${t.position ? `<span class="order">#${t.position}</span>` : ''}
            <button class="obs-switch ${t.position ? 'on' : ''}" data-theme="${esc(t.id)}" aria-label="Toggle ${esc(t.name)}"></button></div>
          <div class="desc">${esc(t.description)}</div>
          ${t.slider === 'opacity' && t.position ? `<label class="obs-slider">Solid
            <input type="range" min="30" max="100" step="1" value="${Math.round(state.opacity * 100)}" data-opacity>
            <span>${Math.round(state.opacity * 100)}%</span></label>` : ''}
          <div class="meta">${esc(t.credit || ('by ' + t.author))}${t.license ? ' · ' + esc(t.license) : ''}${t.source === 'user' ? ' · your file' : ''}</div>
        </div>`;
    const tb = state.hideTitleBar !== state.titleBarNow;
    panel.innerHTML = `
      <h1>Obsidian Themes</h1>
      <p class="obs-sub">Switch on as many as you like: they stack in the order you turn them on (#1 at the bottom). Quick CSS always goes on top.</p>
      <h2>Themes</h2>
      <div class="obs-grid">${state.themes.filter(t => t.group !== 'church').map(card).join('')}</div>
      <h2>Church year</h2>
      <p class="obs-sub">The seasons and feasts of the Lutheran church year (LCMS), in calendar order. Each has a symbol you can drag and click.</p>
      <div class="obs-grid" style="margin-top:10px">${state.themes.filter(t => t.group === 'church').sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)).map(card).join('')}</div>
      <h2>Holidays</h2>
      <div class="obs-row"><span class="grow"><b>Holiday themes</b><br>
        <span class="obs-sub" style="font-size:12px">Every church-year theme above, plus Halloween. When one starts, Obsidian can ask you, switch by itself, or leave your theme alone. Your own theme comes back when it ends.</span></span>
        <span class="obs-seg">${[['ask', 'Ask me'], ['auto', 'Switch'], ['off', 'Off']].map(([v, l]) =>
          `<button class="obs-btn ${state.holidayMode === v ? 'primary' : ''}" data-holiday="${v}">${l}</button>`).join('')}</span></div>
      <h2>Effects</h2>
      ${[['blur', 'Glass blur', 'Frosted blur behind panels, menus and the title bar. Uses the graphics chip all the time.'],
         ['motion', 'Moving decorations', 'Flickering candles, falling snow and other movement. Keeps the PC busy while the window is open.']].map(([k, n, d]) =>
        `<div class="obs-row"><span class="grow"><b>${n}</b><br><span class="obs-sub" style="font-size:12px">${d}</span></span>
        <button class="obs-switch ${state[k] ? 'on' : ''}" data-effect="${k}" aria-label="${n}"></button></div>`).join('')}
      <h2>Wallpaper</h2>
      <div class="obs-row"><span class="grow">${state.wallpaper === 'builtin:golden-island.jpg' ? 'Golden island (built-in)' : state.wallpaper ? esc(state.wallpaper) : 'None'}
        <br><span class="obs-sub" style="font-size:12px">Shown behind the warm and see-through themes.</span></span>
        <button class="obs-btn" data-act="wallpaper">Choose image…</button>
        ${state.wallpaper ? '<button class="obs-btn" data-act="no-wallpaper">Remove</button>' : ''}</div>
      ${platform === 'win32' ? '' : `<h2>Window</h2>
      <div class="obs-row"><span class="grow"><b>Hide title bar</b><br>
        <span class="obs-sub" style="font-size:12px">Removes the system title bar for a cleaner look. Drag the window from the thin strip at the top; the buttons appear when you hover there.</span></span>
        <button class="obs-switch ${state.hideTitleBar ? 'on' : ''}" data-act="titlebar" aria-label="Hide title bar"></button></div>
      ${tb ? '<div class="obs-row"><span class="obs-note grow">Restart to apply. You\'ll leave any voice call.</span><button class="obs-btn primary" data-act="restart">Restart now</button></div>' : ''}`}
      <h2>Your own</h2>
      <div class="obs-row"><span class="grow obs-sub">Drop .css files in the themes folder and they show up here. Quick CSS is for small tweaks.</span>
        <button class="obs-btn" data-act="folder">Open themes folder</button>
        <button class="obs-btn" data-act="quickcss">Edit Quick CSS</button></div>`;
    panel.oninput = e => {
      if (!('opacity' in e.target.dataset)) return;
      const v = e.target.value / 100;
      document.documentElement.style.setProperty('--obs-opacity', v);
      e.target.nextElementSibling.textContent = e.target.value + '%';
    };
    panel.onchange = async e => {
      if ('opacity' in e.target.dataset) state = await window.obsThemes('opacity', e.target.value / 100) || state;
    };
    panel.onclick = async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.theme) state = await window.obsThemes('toggle', { id: b.dataset.theme, on: !b.classList.contains('on') });
      else if (b.dataset.effect) state = await window.obsThemes('effect', { key: b.dataset.effect, on: !b.classList.contains('on') }) || state;
      else if (b.dataset.holiday) state = await window.obsThemes('holiday-mode', b.dataset.holiday) || state;
      else if (b.dataset.act === 'titlebar') state = await window.obsThemes('titlebar', !b.classList.contains('on'));
      else if (b.dataset.act) { const r = await window.obsThemes(b.dataset.act); if (r) state = r; }
      render(panel);
    };
  }

  async function diagClick(b, panel) {
    const box = panel.querySelector('#obs-diag');
    if (b.dataset.act === 'diag') {
      b.disabled = true; b.textContent = 'Checking… say something now (mic and camera test, 3 s)';
      const comment = (box.querySelector('textarea') || {}).value || '';
      const page = await (window.__obsDiag ? window.__obsDiag().catch(err => ['page check failed: ' + err.message]) : []);
      diagText = await window.obsPlugins('diag', { page, comment }) || 'Could not build the report.';
      b.disabled = false; b.textContent = 'Check again';
      box.innerHTML = `<textarea class="obs-text" rows="2" placeholder="Optional: what went wrong? (e.g. my friend can't hear me)" style="width:100%;box-sizing:border-box;margin:8px 0;resize:vertical">${esc(comment)}</textarea>
        ${/^WARNING: .*/m.test(diagText) ? `<div style="margin:0 0 8px;padding:10px 12px;border-radius:10px;background:rgba(240,170,40,.18);border:1px solid rgba(240,170,40,.5);font-size:13px">⚠️ ${esc(/^WARNING: (.*)/m.exec(diagText)[1])}</div>` : ''}
        <pre style="max-height:260px;overflow:auto;white-space:pre-wrap;font-size:11.5px;padding:10px;border-radius:10px;background:rgba(0,0,0,.3);margin:0">${esc(diagText)}</pre>
        <div class="obs-row" style="margin-top:8px"><button class="obs-btn primary" data-act="diag-send">Send to the developer</button><span class="obs-sub" style="font-size:12px">Edit your note, then press Check again to include it.</span></div>`;
    } else if (b.dataset.act === 'diag-send') {
      b.disabled = true; b.textContent = 'Sending…';
      const ok = await window.obsPlugins('diag-send', diagText);
      b.textContent = ok ? 'Sent. Thank you!' : 'Could not send (offline?)';
      if (!ok) b.disabled = false;
    }
  }

  function drawPlugins(panel) {
    if (!plug) { panel.innerHTML = '<p class="obs-sub">Loading…</p>'; return; }
    const sw = (key, label) => `<button class="obs-switch ${plug[key] ? 'on' : ''}" data-plug="${key}" aria-label="${label}"></button>`;
    const row = (title, desc, control) => `<div class="obs-row"><span class="grow"><b>${title}</b><br><span class="obs-sub" style="font-size:12px">${desc}</span></span>${control}</div>`;
    panel.innerHTML = `
      <h1>Obsidian Plugins</h1>
      <p class="obs-sub">Obsidian extras. Changes apply right away.</p>
      <div style="display:flex;align-items:center;gap:14px;padding:14px 16px;margin:10px 0 6px;border-radius:14px;background:color-mix(in srgb, $Primary.Main 14%, transparent)">
        <div style="flex:1"><div style="font-weight:700;font-size:15px">Something not working?</div>
          <div class="obs-sub" style="font-size:12.5px;margin:2px 0 0">Nothing is ever sent by itself. Only if you press this and then Send, after you have read every line, an anonymous report goes to the developer.</div></div>
        <button class="obs-btn primary" data-act="diag" style="padding:9px 16px;font-weight:700">Send diagnostics</button>
      </div>
      <div id="obs-diag"></div>
      <h2>Silent typing</h2>
      ${row('Hide that I\'m typing', 'People in the room won\'t see "… is typing" under your name. You still see when they type.', sw('silentTyping', 'Silent typing'))}
      <h2>Presence</h2>
      ${row('Appear offline', 'Obsidian syncs as offline, so nobody sees when you are online or when you were last active.', sw('hidePresence', 'Appear offline'))}
      <h2>Follow system audio</h2>
      ${row('Use the system mic and speakers', 'Calls switch to earbuds or a headset as soon as they connect, without rejoining. Turn off to use the device picked in the call.', sw('followDevice', 'Follow system audio'))}
      <h2>Screen share</h2>
      ${row('Lighter screen share', "When this PC can't encode video on its graphics chip, your share is capped at 720p and 30 fps so it doesn't max out the processor.", sw('lightShare', 'Lighter screen share'))}
      ${row('Compatible call video', "Turn this on if a friend can't see your camera or stream. It uses more processor and starts with your next call.", sw('compatVideo', 'Compatible call video'))}
      ${window.obsPlatform === 'linux' ? '<div class="obs-row"><span class="grow"><b>Stream sound</b><br><span class="obs-sub" style="font-size:12px">Every app except Obsidian is shared. You can change this during a stream.</span><div id="obs-share-apps" style="margin-top:8px"></div></span></div>' : ''}
      <h2>Blur media</h2>
      ${row('Blur button on pictures and videos', 'Point at a picture or video in the timeline and click the eye to blur it. It stays blurred, even after a restart; click again to unblur.', sw('blurMedia', 'Blur media'))}
      <h2>Clean links</h2>
      ${row('Strip tracking from links', 'Links you send lose their tracking junk (utm_, fbclid, ?si=, ?s=20 and the like), like the ClearURLs extension.', sw('cleanLinks', 'Clean links'))}
      <h2>X and Bluesky</h2>
      ${row('Better X links', 'X and Twitter post links get a full preview (text, pictures, video) through fixupx.com, in what you send and in what you receive. Clicking still opens the post on X.', sw('xLinks', 'Better X links'))}
      ${row('Hide Bluesky previews', 'Link previews for bsky.app links are not loaded or shown.', sw('hideBluesky', 'Hide Bluesky'))}`;
    const apps = panel.querySelector('#obs-share-apps');
    if (apps) window.obsAppChips(apps);
    panel.onclick = async e => {
      const d = e.target.closest('button[data-act^="diag"]');
      if (d) return diagClick(d, panel);
      const b = e.target.closest('button[data-plug]');
      if (!b) return;
      plug[b.dataset.plug] = !plug[b.dataset.plug];
      plug = await window.obsPlugins('set', plug) || plug;
      window.obsReloadPlugins && window.obsReloadPlugins();
      const bc = new BroadcastChannel('obs-plugins'); bc.postMessage(1); bc.close();   // every frame reloads its copy
      render(panel);
    };
  }

  // Settings page structure: PageRoot = [nav, line, page]. The page is hidden while ours is open and
  // ours copies its classes, so it gets the client's own surface colours (and the theme on top of them).
  const findNav = () => {
    const btn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'About' && b.parentElement.querySelectorAll('button').length >= 5);
    if (!btn) return null;
    let nav = btn;
    for (let i = 0; i < 10 && nav.parentElement; i++) {
      nav = nav.parentElement;
      const root = nav.parentElement;
      if (root && root.children.length >= 3 && nav.offsetWidth > 150 && nav.offsetWidth < 420 && root.children[0] === nav) return { btn, nav, root, page: root.children[root.children.length - 1] };
    }
    return null;
  };

  function show(id) {
    const f = findNav(); if (!f) return;
    hide(true);
    open = id;
    document.querySelectorAll('[data-obs-item="' + id + '"]').forEach(e => { e.classList.add('obs-on'); e.setAttribute('aria-pressed', 'true'); e.parentElement.classList.add('obs-own-open'); });
    pages[id].load().then(() => {
      const nav = findNav(); if (!nav || open !== id) return;
      let panel = document.getElementById('obs-panel');
      if (!panel) {
        panel = document.createElement('div');
        panel.id = 'obs-panel';
        panel.className = nav.page.className;
        nav.root.style.position = 'relative';
        nav.page.dataset.obsHidden = nav.page.style.visibility || ' ';
        nav.page.style.visibility = 'hidden';
        nav.root.appendChild(panel);
      }
      panel.style.left = (nav.nav.offsetWidth + 2) + 'px';
      render(panel);
    });
  }
  function hide(keepOpen) {
    if (!keepOpen) open = null;
    document.querySelectorAll('[data-obs-item]').forEach(e => { e.classList.remove('obs-on'); e.setAttribute('aria-pressed', 'false'); e.parentElement.classList.remove('obs-own-open'); });
    const panel = document.getElementById('obs-panel');
    if (panel) {
      const p = panel.parentElement && [...panel.parentElement.children].find(c => c.dataset && c.dataset.obsHidden !== undefined);
      if (p) { p.style.visibility = p.dataset.obsHidden.trim(); delete p.dataset.obsHidden; }
      panel.remove();
    }
  }

  // Adds the entries to the client's Settings menu (right above "About") whenever Settings opens.
  function addTab() {
    const f = findNav();
    if (!f) { if (open) hide(); return; }
    if (f.btn.parentElement.querySelector('[data-obs-item]')) return;
    for (const [id, page] of Object.entries(pages)) {
      const item = f.btn.cloneNode(true);
      item.dataset.obsItem = id;
      item.setAttribute('aria-pressed', 'false');
      item.classList.remove('obs-on');
      const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      for (let n; (n = walker.nextNode());) if (n.textContent.trim()) n.textContent = page.label;
      item.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); show(id); });
      f.btn.before(item);
    }
    // Any other Settings entry closes ours (React then shows its own page again).
    f.btn.parentElement.addEventListener('click', e => {
      const it = e.target.closest('button');
      if (it && !it.dataset.obsItem) hide();
    }, true);
  }

  // ---- holiday question ----
  function holidayCard(h) {
    document.getElementById('obs-holiday')?.remove();
    const d = document.createElement('div');
    d.id = 'obs-holiday';
    d.innerHTML = `<div class="card"><div class="sym">${esc(h.symbol || '✦')}</div><div class="t">${esc(h.title)}</div>
      <div class="d">${esc(h.text)}</div>
      <div class="b"><button class="obs-btn primary" data-y="1">Switch theme</button><button class="obs-btn" data-y="0">Not now</button></div>
      <div class="f">You can change this in Obsidian Themes → Holidays.</div></div>`;
    d.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      d.remove();
      await window.obsHoliday.answer(h.key, b.dataset.y === '1');
    };
    document.body.appendChild(d);
  }
  window.obsHoliday.onAsk(holidayCard);
  window.obsHoliday.pending().then(h => { if (h) holidayCard(h); });

  let queued = false;
  const uiObs = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (document.body) titlebar();
      addTab();
      loginBack();
      if (open && !document.getElementById('obs-panel')) show(open);
    });
  });
  titlebar();
  loginBack();
  uiObs.observe(document.documentElement, { childList: true, subtree: true });
  window.__obsUi = { show, hide, findNav };
};

// The UI function runs in the page (it needs the page-side APIs), so it is shipped as a string.
webFrame.executeJavaScript('window.__obsStartUi = () => { if (window.__obsUiStarted) return; window.__obsUiStarted = true; (' + obsUi.toString() + ')(' + JSON.stringify(PLATFORM) + '); };');

webFrame.executeJavaScript('(' + (() => {
  const go = () => window.__obsStartUi && window.__obsStartUi();
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go, { once: true });
}).toString() + ')()');
}

// "Fill from 1Password" button under the client's login form (same as Ctrl+Shift+L).
if (process.isMainFrame) {
  let opOk = null;
  const addOpButton = async () => {
    if (!location.pathname.startsWith('/login')) return;
    const pass = document.querySelector('input[name="passwordInput"]');
    const form = pass && pass.closest('form');
    if (!form || form.querySelector('#obs-op-btn')) return;
    if (opOk === null) opOk = await ipcRenderer.invoke('obs-op-available');
    if (!opOk || form.querySelector('#obs-op-btn')) return;
    const b = document.createElement('button');
    b.id = 'obs-op-btn';
    b.type = 'button';
    b.title = 'Fill your Matrix login from 1Password (Ctrl+Shift+L)';
    b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><rect x="10.5" y="6" width="3" height="12" rx="1.5" fill="currentColor"/></svg><span>Fill from 1Password</span>';
    b.className = 'obs-op-btn';
    if (!document.getElementById('obs-op-style')) {
      const st = document.createElement('style');
      st.id = 'obs-op-style';
      // Matches the Obsidian login card: glass button, ember outline only on hover/focus (glow follows --obs-glow).
      st.textContent = `.obs-op-btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 44px; margin-top: 4px;
        padding: 0 14px; border-radius: 12px; border: 1px solid rgba(232,226,218,.16); background: rgba(232,226,218,.06); color: #e8e2da;
        font: inherit; font-weight: 600; cursor: pointer; transition: background .15s, border-color .15s, box-shadow .15s; }
        .obs-op-btn svg { color: #ff4800; }
        .obs-op-btn:hover { background: rgb(255 72 0 / .10); border-color: rgb(255 72 0 / .55); }
        .obs-op-btn:focus-visible { outline: 2px solid rgb(255 72 0 / .8); outline-offset: 2px; box-shadow: 0 0 calc(var(--obs-glow,1) * 10px) rgb(255 72 0 / calc(var(--obs-glow,1) * .25)); }`;
      document.head.appendChild(st);
    }
    b.onclick = () => ipcRenderer.invoke('obs-op-fill');
    form.appendChild(b);
  };
  window.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(() => { addOpButton(); }).observe(document.body, { childList: true, subtree: true });
    addOpButton();
  });
}
