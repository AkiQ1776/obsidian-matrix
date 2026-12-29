// Obsidian: Electron shell for the Cinny Matrix client (bundle in ./web or ../cinny/dist).
// Frosted auto-hiding title bar, tray with unread badge, themes, plugins, diagnostics, and
// screen share with audio. Linux (CachyOS/KDE) is the main target; Windows-only or
// Linux-only pieces are guarded by process.platform.
const { app, BrowserWindow, Tray, Menu, nativeImage, protocol, net, session, shell, Notification,
        desktopCapturer, ipcMain, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const opfill = require('./opfill');
const shareaudio = require('./shareaudio');
const themes = require('./themes');
const plugins = require('./plugins');
const accounts = require('./accounts');
const holidays = require('./holidays');
const diag = require('./diag');
const { DRAW } = require('./icondraw');
const { CONFIG_DIR, CACHE_DIR } = require('./paths');

const IS_LINUX = process.platform === 'linux';
const IS_WIN = process.platform === 'win32';
const NAME = process.env.OBS_NAME || 'Obsidian';
const HOME = 'app://obsidian/';
const BASE_ICON = path.join(__dirname, 'icon.png');
let ICON = BASE_ICON;   // follows the top theme's colours, see refreshIcon()
const BADGES = path.join(CACHE_DIR, 'badges');
const QUICK_CSS = path.join(CONFIG_DIR, 'quickCss.css');
const ALLOWED_PERMISSIONS = new Set(['notifications', 'media', 'display-capture', 'clipboard-sanitized-write',
  'clipboard-read', 'fullscreen', 'speaker-selection', 'mediaKeySystem']);

// The tray sends its icon uncompressed in many sizes: a 512 px one costs about 55 MB of memory.
const trayImage = p => nativeImage.createFromPath(p).resize({ width: 64, height: 64, quality: 'best' });
app.setName(NAME);
app.setPath('userData', CONFIG_DIR);
if (IS_LINUX) app.setDesktopName('obsidian-matrix.desktop');
app.commandLine.appendSwitch('lang', 'en-US');
// Privacy: no crash uploads, no background Chromium traffic (component/model updates, Safe
// Browsing, domain reliability, field trials, translate, hints).
app.commandLine.appendSwitch('disable-breakpad');
app.commandLine.appendSwitch('disable-crash-reporter');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-client-side-phishing-detection');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('no-default-browser-check');
app.commandLine.appendSwitch('disable-features', 'AcceleratedVideoDecodeLinuxGL,AcceleratedVideoDecodeLinuxZeroCopyGL,OptimizationHints,OptimizationGuideModelDownloading,Translate,MediaRouter,AutofillServerCommunication,SafeBrowsing,CertificateTransparencyComponentUpdater,InterestFeedContentSuggestions');
app.commandLine.appendSwitch('force-fieldtrials', '*');
if (IS_LINUX) {
  // Hardware video encoding (VA-API) and PipeWire capture, so streams don't max out the CPU.
  // Hardware decoding stays off: on AMD it dropped every frame of H264 calls (black video).
  app.commandLine.appendSwitch('enable-features', ['WebRTCPipeWireCapturer', 'AcceleratedVideoEncoder', 'VaapiVideoEncoder',
    'VaapiOnNvidiaGPUs', 'VaapiIgnoreDriverChecks'].join(','));
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-wayland-ime');
}
shareaudio.setOwnName(NAME);

const DIST = [path.join(__dirname, 'web'), path.join(__dirname, '..', 'cinny', 'dist')]
  .find(d => fs.existsSync(path.join(d, 'index.html')));
themes.setWebDir(DIST);

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true,
  allowServiceWorkers: true, stream: true, codeCache: true } }]);

// Never contacted: analytics, error reporting, Element's own servers, Google and other trackers.
const DENY_HOSTS = /(^|\.)(posthog\.com|sentry\.io|element\.io|googleapis\.com|gstatic\.com|google\.com|googletagmanager\.com|google-analytics\.com|gvt1\.com|gvt2\.com|doubleclick\.net|locize\.com|hubspot\.com|recaptcha\.net|cinny\.in|githubusercontent\.com|netlify\.app)$/i;

let win, tray, unread = 0, quitting = false;

// Serve the bundle. Unknown paths fall back to the nearest index.html (Cinny and
// Element Call are both single-page apps), which is what broke cinny-desktop's calls.
function serve(ses) {
  ses.protocol.handle('app', req => {
    const rel = decodeURIComponent(new globalThis.URL(req.url).pathname);
    let file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('no', { status: 403 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const ec = rel.startsWith('/public/element-call/');
      file = path.join(DIST, ec ? 'public/element-call/index.html' : 'index.html');
    }
    return net.fetch(pathToFileURL(file).toString());
  });
}

const isOurs = uri => { try { return new globalThis.URL(uri).origin === 'app://obsidian'; } catch { return false; } };

function openExternal(uri) {
  console.log('obsidian: external ->', uri);
  if (/^(https?|mailto):/i.test(uri)) shell.openExternal(uri);
}

// The title is "(3) Obsidian" for mentions, "• Obsidian" for plain unread (see ClientNonUIFeatures).
function unreadFromTitle(title) {
  const m = /\((\d+)\)/.exec(title || '');
  if (m) return Number(m[1]);
  return /^\s*[•●*]/.test(title || '') ? -1 : 0;
}

// Icons are drawn with <canvas> inside the page and saved as PNGs (no ImageMagick).
async function drawPng(out, spec) {
  if (!win) return false;
  const url = await win.webContents.executeJavaScript(`(${DRAW})(${JSON.stringify(spec)})`)
    .catch(e => { console.log('obsidian: icon draw failed:', e.message); return null; });
  if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,')) return false;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(url.slice(22), 'base64'));
  return true;
}

// Tray icon with a red count bubble (-1 = plain dot), drawn once per count.
async function badgeIcon(n) {
  if (n === 0) return ICON;
  const out = path.join(BADGES, `${path.basename(ICON, '.png')}-${n}.png`);
  if (fs.existsSync(out)) return out;
  const base = 'data:image/png;base64,' + fs.readFileSync(ICON).toString('base64');
  const badge = n < 0 ? '' : (n > 99 ? '99+' : String(n));
  return (await drawPng(out, { size: 64, base, badge })) ? out : ICON;
}

async function fillLogin() {
  try {
    const filled = await opfill.fill(win.webContents);
    if (!filled) new Notification({ title: NAME, body: 'No login field on this page', icon: ICON }).show();
  } catch (e) {
    console.log('obsidian: 1Password fill failed:', e.message);
    new Notification({ title: '1Password fill failed', body: e.message, icon: ICON }).show();
  }
}

// The app icon in the theme's colours: the gem with a rim and glow from that theme.
async function themedIcon(colors) {
  if (!colors) return BASE_ICON;
  const out = path.join(CACHE_DIR, 'icons', `icon-${colors.join('-').replace(/#/g, '')}.png`);
  if (fs.existsSync(out)) return out;
  return (await drawPng(out, { size: 512, colors })) ? out : BASE_ICON;
}

async function refreshIcon() {
  const next = await themedIcon(themes.iconColors());
  if (next === ICON) return;
  ICON = next;
  if (win) win.setIcon(nativeImage.createFromPath(ICON));
  if (tray) tray.setImage(trayImage(await badgeIcon(unread)));
}

// Styles: the enabled themes (in the order they were switched on), then Quick CSS on top.
// Applied on every page load and again whenever a theme is toggled or a file in the config
// folder is saved. One update at a time, so overlapping saves can't leave an old copy behind.
let cssKeys = [], cssQueue = Promise.resolve();
function applyStyles() {
  refreshIcon().catch(e => console.log('obsidian: icon failed:', e.message));
  cssQueue = cssQueue.then(async () => {
    if (!win) return;
    const wc = win.webContents;
    const sheets = themes.stylesheets();
    try { sheets.push(fs.readFileSync(QUICK_CSS, 'utf8')); } catch {}
    try {
      for (const key of cssKeys.splice(0)) await wc.removeInsertedCSS(key).catch(() => {});
      for (const css of sheets) if (css.trim()) cssKeys.push(await wc.insertCSS(css));
      wc.executeJavaScript('window.obsDecorRefresh && window.obsDecorRefresh()').catch(() => {});
    } catch (e) { console.log('obsidian: styles failed:', e.message); }
  });
  return cssQueue;
}

function watchStyles() {
  fs.mkdirSync(themes.USER_DIR, { recursive: true });
  if (!fs.existsSync(QUICK_CSS)) {
    fs.writeFileSync(QUICK_CSS, '/* Obsidian Quick CSS: applied live on every save. */\n');
  }
  let pending = null;
  const later = () => { clearTimeout(pending); pending = setTimeout(applyStyles, 150); };
  // Watch the folders, so editors that save by replacing the file are still seen.
  fs.watch(CONFIG_DIR, (ev, name) => { if (name === 'quickCss.css') later(); });
  fs.watch(themes.USER_DIR, (ev, name) => { if (name && name.endsWith('.css')) later(); });
}

// Requests from the "Obsidian Themes" settings page.
async function themeAction(action, arg) {
  switch (action) {
    case 'vars': return themes.colorVars(DIST);
    case 'frame-css': return themes.frameCss();
    case 'list': return { ...themes.list(), holidayMode: holidays.mode() };
    case 'holiday-mode': holidays.setMode(String(arg)); seasonCheck(); return { ...themes.list(), holidayMode: holidays.mode() };
    case 'toggle': themes.setEnabled(String(arg.id), !!arg.on); await applyStyles(); return themes.list();
    case 'wallpaper': {
      const r = await dialog.showOpenDialog(win, { title: 'Choose a wallpaper',
        properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      if (r.canceled || !r.filePaths[0]) return themes.list();
      themes.setWallpaper(r.filePaths[0]); await applyStyles(); return themes.list();
    }
    // Saved only: the page already shows the new value live while the slider moves.
    case 'opacity': themes.setOpacity(arg); return themes.list();
    case 'effect': themes.setEffect(String(arg.key), !!arg.on); await applyStyles(); return { ...themes.list(), holidayMode: holidays.mode() };
    case 'no-wallpaper': themes.setWallpaper(''); await applyStyles(); return themes.list();
    case 'decor': return { id: themes.decorTheme(), info: holidays.decorInfo(), state: themes.decorState() };
    case 'decor-save': return themes.saveDecor(arg);
    case 'titlebar': themes.setHideTitleBar(!!arg); return themes.list();
    case 'restart': quitting = true; diag.stop(); app.relaunch(); app.exit(0); return null;
    case 'folder': shell.openPath(themes.USER_DIR); return null;
    case 'quickcss': shell.openPath(QUICK_CSS); return null;
    default: return null;
  }
}

// Holiday seasons: checked when the page loads and every hour after.
function seasonCheck() {
  if (!win) return;
  const ask = holidays.check(() => applyStyles());
  if (ask) win.webContents.send('obs-holiday', ask);
}
// The page asks once it is ready, so the question isn't lost on a slow load.
function seasonCheckPending() { return holidays.check(() => applyStyles()); }
setInterval(seasonCheck, 3600000);

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function setupSession(ses) {
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    // OBS_NO_CAMERA=1: never open a camera (test instances share the real PC's webcam).
    const cam = process.env.OBS_NO_CAMERA && perm === 'media' && (details.mediaTypes || []).includes('video');
    const ok = ALLOWED_PERMISSIONS.has(perm) && !cam;
    if (!ok) console.log('obsidian: denied permission', perm);
    cb(ok);
  });
  ses.setPermissionCheckHandler((wc, perm) => ALLOWED_PERMISSIONS.has(perm));
  // Screen share (also used from inside the Element Call iframe). On Wayland the portal shows
  // KDE's own screen/window picker (useSystemPicker).
  //   Linux:   no loopback (it would include Obsidian's own call audio); preload.js adds the
  //            "Obsidian Share Audio" virtual mic from shareaudio.js instead.
  //   Windows: native loopback audio. It captures everything the PC plays, so Obsidian's own
  //            call audio is part of it (the viewers hear themselves). Not testable on Linux.
  ses.setDisplayMediaRequestHandler(async (req, cb) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      if (!sources.length) return cb({});
      if (IS_WIN) cb({ video: sources[0], audio: 'loopback' });
      else cb({ video: sources[0] });
    } catch (e) {
      console.log('obsidian: screen share failed', e);
      cb({});
    }
  }, { useSystemPicker: true });
  // Spellcheck uses local dictionaries only: never download one.
  try { ses.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/'); } catch {}
  // One gate for every request of the session (page, service worker, call iframe):
  //  - telemetry and third-party hosts are cancelled (Element Call bundles PostHog/Sentry and
  //    fetches a background-blur model from Google when blur is used),
  //  - silent typing, second line of defence: preload.js answers the "typing" request locally.
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, cb) => {
    let host = '';
    try { host = new globalThis.URL(details.url).hostname; } catch {}
    if (process.env.OBS_NETLOG) console.log('obsidian: net', details.method, host);
    if (DENY_HOSTS.test(host)) { console.log('obsidian: blocked', host); return cb({ cancel: true }); }
    const typing = details.method === 'PUT' && /\/_matrix\/client\/[^/]+\/rooms\/[^/]+\/typing\//.test(details.url);
    cb({ cancel: typing && plugins.get().silentTyping });
  });
}

// Accounts: one is open at a time. Switching opens a window on the other account's own storage
// and closes the old one, so nobody has to log out.
const readySessions = new WeakSet();
// A crashed page never answers, so don't wait for it forever.
const ask = (w, js) => Promise.race([w.webContents.executeJavaScript(js), new Promise(r => setTimeout(r, 2000, null))]).catch(() => null);

// Who is signed in: a Matrix name, '' when signed out, null when the page can't tell right now.
async function readUser(w) {
  if (w.isDestroyed() || !w.webContents.getURL().startsWith(HOME)) return null;
  const u = await ask(w, "localStorage.getItem('cinny_access_token') ? localStorage.getItem('cinny_user_id') || '?' : ''");
  return typeof u === 'string' && u !== '?' ? u : null;
}

async function noteUser(w) {
  const id = w.obsAccount, user = await readUser(w);
  if (user !== null && accounts.setUser(id, user)) updateTrayMenu();
  return user;
}

let switching = false;
async function switchAccount(id) {
  if (switching || !win || (id !== null && (!accounts.has(id) || id === accounts.active()))) return;
  switching = true;
  try {
    const old = win, oldId = old.obsAccount;
    const user = await noteUser(old);
    const inCall = await ask(old, `!!document.querySelector('iframe[title="Call Embed"]')`);
    if (inCall) {
      const r = await dialog.showMessageBox(old, { type: 'question', title: NAME, message: 'Leave the call?',
        detail: 'Switching accounts ends the call you are in.', buttons: ['Leave and switch', 'Stay'], defaultId: 1, cancelId: 1, noLink: true });
      if (r.response !== 0) return;
    }
    accounts.setActive(id === null ? accounts.add() : id);
    if (user === '') accounts.drop(oldId);   // signed out for certain: nothing to come back to
    const max = old.isMaximized(), bounds = old.getNormalBounds();
    shareaudio.stop();
    cssKeys = [];
    unread = 0;
    createWindow(bounds);
    if (max) win.maximize();
    old.destroy();
    if (tray) { tray.setImage(trayImage(ICON)); tray.setToolTip(NAME); }
    updateTrayMenu();
    show();
  } finally { switching = false; }
}

function createWindow(bounds) {
  const account = accounts.active();
  const ses = session.fromPartition(accounts.partition(account));
  if (!readySessions.has(ses)) { readySessions.add(ses); serve(ses); setupSession(ses); }
  const w = win = new BrowserWindow({
    width: 1280, height: 820, ...bounds, title: NAME, icon: ICON, autoHideMenuBar: true,
    backgroundColor: '#000000',
    // "Hide title bar" (Linux): no KDE title bar; Obsidian draws a slim auto-hiding one in the page.
    frame: IS_WIN ? true : !themes.hideTitleBar(),
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false,
                      // Calls and screen share run in the Element Call iframe; it needs the preload too.
                      nodeIntegrationInSubFrames: true,
                      preload: path.join(__dirname, 'preload.js'), spellcheck: false },
  });
  w.obsAccount = account;
  win.setMenuBarVisibility(false);
  // Hide local network addresses from calls (only the public-facing address is offered).
  win.webContents.setWebRTCIPHandlingPolicy('default_public_interface_only');
  // A network blip while loading would leave a blank error page; retry instead.
  let retries = 0;
  win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3 = aborted by a normal navigation
    const wait = Math.min(30, 2 ** retries++) * 1000;
    console.log(`obsidian: load failed (${desc}), retrying in ${wait / 1000}s`);
    setTimeout(() => { if (!w.isDestroyed()) w.loadURL(HOME); }, wait);
  });
  win.webContents.on('did-finish-load', () => { retries = 0; });
  win.loadURL(HOME);

  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (url !== 'about:blank') openExternal(url);
    return { action: 'deny' };
  });
  wc.on('dom-ready', applyStyles);
  wc.on('dom-ready', () => noteUser(w));
  // The church-year symbols (decor.js) run in the page.
  const DECOR_JS = fs.readFileSync(path.join(__dirname, 'decor.js'), 'utf8');
  wc.on('dom-ready', () => {
    wc.executeJavaScript(DECOR_JS).catch(e => console.log('obsidian: decor failed:', e.message));
    seasonCheck();
  });
  wc.on('console-message', e => {
    if (e.level === 'error' || e.level === 'warning') {
      console.log(`obsidian: page ${e.level}: ${e.message}`);
      if (e.level === 'error' || !/preload/i.test(e.message)) diag.note('page ' + e.level, e.message);
    }
  });
  wc.on('will-navigate', (e, url) => {
    if (!isOurs(url)) { e.preventDefault(); openExternal(url); }
  });
  // Fill the login form from 1Password once per visit to /login.
  let autofilled = false;
  const onPage = url => {
    if (!isOurs(url)) return;
    if (new globalThis.URL(url).pathname.startsWith('/login')) {
      if (!autofilled && opfill.available()) { autofilled = true; setTimeout(fillLogin, 1500); }
    } else autofilled = false;
  };
  wc.on('did-navigate-in-page', (e, url) => { onPage(url); noteUser(w); });
  wc.on('did-navigate', (e, url) => onPage(url));
  wc.on('page-title-updated', (e, title) => {
    const n = unreadFromTitle(title);
    if (n !== unread) {
      unread = n;
      badgeIcon(n).then(p => { if (unread === n && tray) tray.setImage(trayImage(p)); });
      if (tray) tray.setToolTip(n === 0 ? NAME : n < 0 ? `${NAME}: unread` : `${NAME}: ${n} unread`);
    }
  });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = input.key.toLowerCase();
    if (input.control && input.shift && k === 'l') { e.preventDefault(); fillLogin(); }
    else if (input.control && k === 'q') { e.preventDefault(); quitting = true; app.quit(); }
    else if (k === 'f5' || (input.control && k === 'r')) { e.preventDefault(); wc.reload(); }
    else if (input.control && (k === '+' || k === '=')) { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() + 0.5); }
    else if (input.control && k === '-') { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() - 0.5); }
    else if (input.control && k === '0') { e.preventDefault(); wc.setZoomLevel(0); }
  });
  // Close to tray when there is one; without OBS_NO_TRAY the window just hides.
  w.on('close', e => { if (!quitting) { e.preventDefault(); w.hide(); } });
}

function createTray() {
  tray = new Tray(trayImage(ICON));
  tray.setToolTip(NAME);
  updateTrayMenu();
  tray.on('click', show);
}

function updateTrayMenu() {
  if (!tray) return;
  const a = accounts.get();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Open ${NAME}`, click: show },
    ...(opfill.available() ? [{ label: 'Fill login from 1Password', click: () => { show(); fillLogin(); } }] : []),
    { label: 'Accounts', submenu: [
      ...a.list.map(x => ({ label: x.user || 'Not signed in', type: 'radio', checked: x.id === a.active, click: () => switchAccount(x.id) })),
      { type: 'separator' },
      { label: 'Add account…', click: () => switchAccount(null) },
    ] },
    { label: 'Edit Quick CSS', click: () => shell.openPath(QUICK_CSS) },
    { label: 'Reload', click: () => win.webContents.reload() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

// Error pop-ups: the main answer is sending a diagnostics report, after showing it.
let lastOffer = 0;
async function offerDiag(title, detail, force) {
  if (!force && Date.now() - lastOffer < 60000) return;
  lastOffer = Date.now();
  console.log('obsidian: offering diagnostics:', title);
  const parent = win && !win.isDestroyed() ? win : undefined;
  const r = await dialog.showMessageBox(parent, { type: 'error', title: NAME, message: title,
    detail: detail + '\n\nSend an anonymous diagnostics report so it can be fixed? You will see it first.',
    buttons: ['Send diagnostics', 'Close'], defaultId: 0, cancelId: 1, noLink: true });
  if (r.response !== 0) return;
  let page = [];
  try { if (parent && !parent.webContents.isCrashed()) page = await parent.webContents.executeJavaScript('window.__obsDiag ? window.__obsDiag() : []'); } catch {}
  const text = await diag.report(app, page, title + ': ' + detail);
  const ok = await dialog.showMessageBox(parent, { type: 'info', title: NAME, message: 'This is what will be sent',
    detail: text, buttons: ['Send', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true });
  if (ok.response !== 0) return;
  const sent = await diag.send(net, app, text);
  dialog.showMessageBox(parent, { type: sent ? 'info' : 'warning', title: NAME, message: sent ? 'Sent. Thank you!' : 'Could not send (offline?). Try later from Obsidian Plugins → Send diagnostics.' });
}

// Package manager command for hardware video on this PC (Linux only), from GPU maker and distro.
async function hwFix() {
  if (!IS_LINUX) return null;
  let vendor = 0;
  try { vendor = ((await app.getGPUInfo('basic')).gpuDevice || []).find(g => g.active)?.vendorId || 0; } catch {}
  let osr = '';
  try { osr = fs.readFileSync('/etc/os-release', 'utf8'); } catch {}
  const ids = (osr.match(/^(ID|ID_LIKE)=.*$/gm) || []).join(' ').toLowerCase();
  const pm = /arch|cachyos|manjaro|endeavour/.test(ids) ? 'pacman' : /fedora|rhel/.test(ids) ? 'dnf'
    : /debian|ubuntu/.test(ids) ? 'apt' : null;
  if (!pm) return null;   // unknown distro: no command is better than a wrong one
  const gpu = vendor === 0x8086 ? 'intel' : vendor === 0x1002 ? 'amd' : vendor === 0x10de ? 'nvidia' : 'unknown';
  const pkgs = {
    apt: { intel: 'intel-media-va-driver-non-free i965-va-driver vainfo', amd: 'mesa-va-drivers vainfo',
      nvidia: 'nvidia-vaapi-driver vainfo', unknown: 'intel-media-va-driver-non-free mesa-va-drivers vainfo' },
    pacman: { intel: 'intel-media-driver libva-utils', amd: 'mesa libva-utils',
      nvidia: 'libva-nvidia-driver libva-utils', unknown: 'intel-media-driver mesa libva-utils' },
    dnf: { intel: 'intel-media-driver libva-utils', amd: 'mesa-va-drivers-freeworld libva-utils',
      nvidia: 'libva-nvidia-driver libva-utils', unknown: 'intel-media-driver mesa-va-drivers libva-utils' },
  }[pm][gpu];
  const cmd = pm === 'apt' ? `sudo apt update && sudo apt install -y ${pkgs}`
    : pm === 'pacman' ? `sudo pacman -S --needed ${pkgs}` : `sudo dnf install -y ${pkgs}`;
  return { gpu, pm, cmd };
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => show());
  app.whenReady().then(() => {
    diag.start(CONFIG_DIR);
    if (process.env.OBS_TEST_ERROR) setTimeout(() => { throw new Error('Test error (OBS_TEST_ERROR)'); }, 20000);
    shareaudio.unloadStale();   // remove a share mic left behind by a crash
    watchStyles();
    if (!process.env.OBS_NO_TRAY) createTray();
    createWindow();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('render-process-gone', (e, wc, d) => {
    if (!win || wc !== win.webContents) return;   // the old window after an account switch
    diag.note('crash', `page process ${d.reason} (exit ${d.exitCode})`);
    if (d.reason !== 'clean-exit' && !quitting) offerDiag('The Obsidian page crashed', `It stopped (${d.reason}). Obsidian will reload it.`).then(() => { if (win && !win.isDestroyed()) win.reload(); });
  });
  app.on('child-process-gone', (e, d) => { if (d.reason !== 'clean-exit') diag.note('crash', `${d.type} process ${d.reason} (exit ${d.exitCode})`); });
  process.on('uncaughtException', err => {
    diag.note('obsidian error', err && err.stack || err); console.log('obsidian: uncaught:', err);
    offerDiag('Obsidian ran into an error', String(err && err.message || err));
  });
  app.on('will-quit', () => { shareaudio.stop(); diag.stop(); });

  // IPC from the page (top frame and the Element Call iframe share one webContents).
  const mine = e => win && e.sender === win.webContents;
  ipcMain.handle('obs-holiday-answer', (e, key, yes) => {
    if (!mine(e)) return;
    holidays.answer(String(key), !!yes, () => applyStyles());
  });
  ipcMain.handle('obs-holiday-pending', e => (mine(e) ? seasonCheckPending() : null));
  ipcMain.handle('obs-hw-fix', e => (mine(e) ? hwFix() : null));
  ipcMain.handle('obs-op-fill', e => { if (mine(e)) fillLogin(); });
  ipcMain.handle('obs-op-available', e => mine(e) && opfill.available());
  ipcMain.handle('obs-copy', (e, text) => { if (mine(e)) clipboard.writeText(String(text)); });
  ipcMain.handle('obs-share-audio', (e, on) => {
    if (!mine(e) || !shareaudio.supported()) return false;
    if (!on) { shareaudio.stop(); return true; }
    return shareaudio.start().catch(err => {
      console.log('obsidian: share audio failed:', err.message);
      new Notification({ title: 'Sharing without sound', body: err.message, icon: ICON }).show();
      return false;
    });
  });
  ipcMain.handle('obs-share-apps', (e, arg) => {
    if (!mine(e)) return [];
    return (arg ? shareaudio.setApp(arg) : shareaudio.apps()).catch(err => { console.log('obsidian: share apps failed:', err.message); return []; });
  });
  ipcMain.handle('obs-themes', (e, action, arg) => {
    if (!mine(e)) return null;
    return themeAction(action, arg).catch(err => { console.log('obsidian: theme action failed:', err.message); return null; });
  });
  ipcMain.handle('obs-plugins', async (e, action, arg) => {
    if (!mine(e)) return null;
    try {
      if (action === 'get') return plugins.get();
      if (action === 'set') return plugins.set(arg);
      if (action === 'blurred') return plugins.blurList();
      if (action === 'blur') return plugins.setBlur(arg);
      if (action === 'diag') return await diag.report(app, arg && arg.page, arg && arg.comment);
      if (action === 'diag-send') return await diag.send(net, app, arg);
      if (action === 'holders') return await diag.holders(app);
      if (action === 'diag-offer') return offerDiag(String(arg && arg.title || 'Problem'), String(arg && arg.detail || ''), true);
    } catch (err) { console.log('obsidian: plugin action failed:', err.message); }
    return null;
  });
  ipcMain.handle('obs-accounts', async (e, action, arg) => {
    if (!mine(e)) return null;
    if (action === 'switch') { switchAccount(String(arg)); return null; }
    if (action === 'add') { switchAccount(null); return null; }
    await noteUser(win);
    return accounts.get();
  });
  ipcMain.on('obs-window', (e, action) => {
    if (!mine(e)) { e.returnValue = null; return; }
    if (action === 'frameless') { e.returnValue = IS_WIN ? false : themes.hideTitleBar(); return; }
    e.returnValue = null;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (action === 'close') win.close();
  });
  app.on('window-all-closed', e => e.preventDefault());
}
