// The accounts signed in on this PC. Each one has its own browser storage (Electron partition),
// so logins and encryption keys never mix. accounts.json holds only the storage id and the
// Matrix name; the login itself stays inside the partition.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CONFIG_DIR } = require('./paths');

const FILE = path.join(CONFIG_DIR, 'accounts.json');
const FIRST = 'main';   // the login from before there were several accounts

let state = null;

function load() {
  if (state) return state;
  let s = {};
  try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  const list = (Array.isArray(s.list) ? s.list : [])
    .filter(a => a && /^[a-z0-9]{1,16}$/.test(a.id))
    .map(a => ({ id: a.id, user: typeof a.user === 'string' ? a.user : '' }));
  if (!list.length) list.push({ id: FIRST, user: '' });
  state = { list, active: list.some(a => a.id === s.active) ? s.active : list[0].id };
  return state;
}

function save() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(FILE + '.new', JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(FILE + '.new', FILE);
}

const partition = id => (id === FIRST ? 'persist:obsidian' : `persist:obsidian-${id}`);
const get = () => { const s = load(); return { active: s.active, list: s.list.map(a => ({ ...a })) }; };
const active = () => load().active;
const has = id => load().list.some(a => a.id === id);

function setActive(id) { if (has(id) && id !== active()) { state.active = id; save(); } }

// Remembers who is signed in; '' = signed out. True when that changed.
function setUser(id, user) {
  const a = load().list.find(x => x.id === id);
  if (!a || a.user === user) return false;
  a.user = user;
  save();
  return true;
}

function add() {
  load();
  const id = crypto.randomBytes(4).toString('hex');
  state.list.push({ id, user: '' });
  save();
  return id;
}

// Takes an entry off the list. Its storage is left alone, so a mistake can't destroy keys.
function drop(id) {
  if (load().list.length < 2 || id === state.active) return;
  state.list = state.list.filter(a => a.id !== id);
  save();
}

module.exports = { partition, get, active, has, setActive, setUser, add, drop };
