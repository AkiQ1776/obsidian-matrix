// 1Password fill for Obsidian. Asks the 1Password CLI (`op`, unlocked through the
// desktop app's own prompt) for Matrix logins and fills the client's login form. With more
// than one login it shows a small picker (titles only). Nothing is stored by Obsidian.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// A login counts as Matrix when one of its websites is on these hosts.
const HOSTS = ['matrix.org', 'app.cinny.in', 'cinny.in', 'app.element.io', 'element.io'];

// True when the 1Password CLI is installed; filling is skipped otherwise.
// Full path to the 1Password CLI, or ''. Apps started from a desktop launcher may get
// no PATH at all, so the usual install folders are checked as well.
function findOp() {
  const bin = process.platform === 'win32' ? 'op.exe' : 'op';
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  if (process.platform !== 'win32') dirs.push('/usr/bin', '/usr/local/bin', '/usr/sbin', '/opt/1Password', path.join(require('os').homedir(), '.local/bin'));
  for (const d of dirs) {
    const p = path.join(d, bin);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return '';
}

function available() { return !!findOp(); }

function op(args) {
  return new Promise((resolve, reject) => {
    execFile(findOp(), args, { timeout: 120000, windowsHide: true, maxBuffer: 8 << 20 }, (err, out, errOut) => {
      if (err) reject(new Error((errOut || err.message).trim().slice(0, 200)));
      else resolve(out);
    });
  });
}

function matches(item) {
  return (item.urls || []).some(u => {
    let host = '';
    try { host = new globalThis.URL(u.href.includes('://') ? u.href : 'https://' + u.href).hostname; } catch {}
    return HOSTS.some(h => host === h || host.endsWith('.' + h));
  });
}

// Picker shown over the login page; resolves with the chosen index or -1.
const PICK_JS = `new Promise(done => {
  const titles = __TITLES__;
  const box = document.createElement('div');
  box.id = 'obs-op-pick';
  box.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);backdrop-filter:blur(6px)';
  const card = document.createElement('div');
  card.style.cssText = 'min-width:280px;padding:18px;border-radius:16px;background:rgba(30,30,34,.92);color:#eee;font:14px system-ui;box-shadow:0 10px 40px rgba(0,0,0,.5)';
  card.innerHTML = '<div style="font-weight:600;margin-bottom:10px">Fill from 1Password</div>';
  const end = i => { box.remove(); done(i); };
  titles.forEach((t, i) => {
    const b = document.createElement('button');
    b.textContent = t;
    b.style.cssText = 'display:block;width:100%;margin:6px 0;padding:10px 12px;border:0;border-radius:10px;background:rgba(255,255,255,.08);color:inherit;text-align:left;cursor:pointer;font:inherit';
    b.onclick = () => end(i);
    card.appendChild(b);
  });
  const c = document.createElement('button');
  c.textContent = 'Cancel';
  c.style.cssText = 'margin-top:6px;padding:6px 10px;border:0;background:none;color:#aaa;cursor:pointer;font:inherit';
  c.onclick = () => end(-1);
  card.appendChild(c);
  box.appendChild(card);
  box.addEventListener('click', e => { if (e.target === box) end(-1); });
  document.getElementById('obs-op-pick')?.remove();
  document.body.appendChild(box);
})`;

const FILL_JS = `((data) => {
  const set = (el, value) => {
    if (!el || value == null) return false;
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const filled = [];
  if (set(document.querySelector('input[name="usernameInput"]'), data.username)) filled.push('username');
  if (set(document.querySelector('input[name="passwordInput"]'), data.password)) filled.push('password');
  return filled.join(', ');
})(__DATA__)`;

async function waitForForm(wc) {
  for (let i = 0; i < 30; i++) {
    if (await wc.executeJavaScript(`!!document.querySelector('input[name="usernameInput"]')`, true)) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

// Returns what was filled ('' when there was no form or the picker was cancelled).
async function fill(wc) {
  if (!(await waitForForm(wc))) return '';
  const items = JSON.parse(await op(['item', 'list', '--categories', 'Login', '--format', 'json']))
    .filter(matches)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  if (!items.length) throw new Error('No Matrix login found in 1Password');
  let pick = 0;
  if (items.length > 1) {
    const titles = items.map(i => [i.title, i.additional_information].filter(Boolean).join(' — '));
    pick = await wc.executeJavaScript(PICK_JS.replace('__TITLES__', JSON.stringify(titles)), true);
    if (pick < 0) return '';
  }
  const item = JSON.parse(await op(['item', 'get', items[pick].id, '--reveal', '--format', 'json']));
  const field = purpose => (item.fields || []).find(f => f.purpose === purpose)?.value;
  const data = { username: field('USERNAME'), password: field('PASSWORD') };
  return wc.executeJavaScript(FILL_JS.replace('__DATA__', JSON.stringify(data)), true);
}

module.exports = { fill, available };
