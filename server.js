// Ctrl server. On this PC: SQLite and files on disk. Online (CTRL_SHEET_URL is set): Google Sheet and Drive, see cloud.js.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import * as webpush from 'web-push';
import { prepare } from './media.js';
import { CLOUD, connect } from './cloud.js';

if (CLOUD) process.env.TZ = process.env.CTRL_TZ || 'Asia/Kolkata'; // months and days follow the office, not the server

const ROOT = import.meta.dirname;
const PORT = Number(process.env.PORT || 3100);
const DATA = path.resolve(process.env.CTRL_DATA || path.join(ROOT, 'data'));
const FILES = path.join(DATA, 'files');
const PUBLIC = path.join(ROOT, 'public');
const MAX_FILE = 20 * 1024 ** 3;
if (!CLOUD) fs.mkdirSync(FILES, { recursive: true });

const FIRST_CATEGORIES = ['Facial aesthetic', 'Oral oncology'];
const SERVICES = ['Short-form video'];
const TAGS = ['Music', 'Vocal', 'SFX', 'Text', 'Subtitle', 'Cut', 'B-roll', 'Colour', 'Logo', 'Script'];
// Online there is no converter, so only files that browsers can play are taken.
const MEDIA_EXT = CLOUD ? ['.mp4', '.mov', '.m4v', '.webm', '.mp3', '.wav', '.m4a'] : ['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.mxf', '.mp3', '.wav', '.m4a', '.aac', '.aif', '.aiff', '.flac', '.ogg'];

/* ---------- database ---------- */
const db = new DatabaseSync(CLOUD ? ':memory:' : path.join(DATA, 'ctrl.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, pin TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('head','bro')), active INTEGER NOT NULL DEFAULT 1,
  fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS videos(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT, status TEXT NOT NULL DEFAULT 'raw',
  assignee_id INTEGER REFERENCES users(id), deadline TEXT, urgent INTEGER NOT NULL DEFAULT 0,
  raw_link TEXT, raw_file TEXT, raw_name TEXT, raw_size INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS versions(
  id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE, n INTEGER NOT NULL,
  file TEXT, name TEXT, size INTEGER, state TEXT NOT NULL DEFAULT 'empty', error TEXT,
  kind TEXT, play TEXT, thumb TEXT, duration REAL, fps REAL,
  script_file TEXT, script_name TEXT, user_id INTEGER REFERENCES users(id), submitted_at INTEGER, UNIQUE(video_id, n));
CREATE TABLE IF NOT EXISTS downloads(id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notes(
  id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  t_in REAL, t_out REAL, text TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'draft', reply TEXT, rounds INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id), text TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE, text TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), sub TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS categories(name TEXT PRIMARY KEY COLLATE NOCASE, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), service TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(client_id, service));
CREATE TABLE IF NOT EXISTS task_members(task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(task_id, user_id));
CREATE TABLE IF NOT EXISTS chat(
  id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id),
  cid TEXT, type TEXT NOT NULL, kind TEXT, text TEXT NOT NULL, url TEXT, file TEXT, file_name TEXT, size INTEGER, duration REAL, wave TEXT,
  state TEXT, pin INTEGER NOT NULL DEFAULT 0, reply_to INTEGER, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chat_marks(chat_id INTEGER NOT NULL REFERENCES chat(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), mark TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(chat_id, user_id));
CREATE TABLE IF NOT EXISTS chat_seen(video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), at INTEGER NOT NULL, PRIMARY KEY(video_id, user_id));
CREATE TABLE IF NOT EXISTS chat_final(
  id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE, kind TEXT NOT NULL, chat_id INTEGER,
  type TEXT NOT NULL, text TEXT NOT NULL, url TEXT, file TEXT, file_name TEXT, size INTEGER, duration REAL, wave TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS saved(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), project TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL,
  type TEXT NOT NULL, text TEXT NOT NULL, url TEXT, file TEXT, file_name TEXT, size INTEGER, duration REAL, wave TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS online(user_id INTEGER PRIMARY KEY REFERENCES users(id), at INTEGER NOT NULL, away INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS task_qty(task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, month TEXT NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY(task_id, month));
`);
// Columns added after the first version of the app.
for (const [table, col, type] of [['videos', 'got_at', 'INTEGER'], ['videos', 'insta_at', 'INTEGER'], ['videos', 'insta_link', 'TEXT'], ['downloads', 'confirmed', 'INTEGER NOT NULL DEFAULT 0'],
  ['videos', 'approved_at', 'INTEGER'], ['videos', 'hidden', 'INTEGER NOT NULL DEFAULT 0'], ['videos', 'manager_id', 'INTEGER REFERENCES users(id)'], ['notifications', 'task_id', 'INTEGER REFERENCES tasks(id) ON DELETE CASCADE'], ['notifications', 'chat', 'INTEGER NOT NULL DEFAULT 0']])
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).get(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
db.exec(`UPDATE videos SET approved_at=COALESCE((SELECT MIN(h.at) FROM history h WHERE h.video_id=videos.id AND h.text LIKE 'Approved V%'), updated_at) WHERE approved_at IS NULL AND status IN ('approved','posted')`);
function firstCategories() {
  if (db.prepare('SELECT 1 FROM categories LIMIT 1').get()) return;
  for (const c of FIRST_CATEGORIES) db.prepare('INSERT INTO categories(name) VALUES(?)').run(c);
  db.exec('INSERT OR IGNORE INTO categories(name) SELECT DISTINCT category FROM videos WHERE category IS NOT NULL');
}
// Note states: draft -> open -> done | cant -> fixed | notfixed -> open ...   (cancelled at any time)

const stmts = new Map();
const q = sql => { if (!stmts.has(sql)) stmts.set(sql, db.prepare(sql)); return stmts.get(sql); };
const one = (sql, ...a) => q(sql).get(...a);
const all = (sql, ...a) => q(sql).all(...a);
const run = (sql, ...a) => q(sql).run(...a);
const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
const now = () => Date.now();

let rev = now();               // bumps on every change; open pages poll it
const changed = () => { if (CLOUD) return; rev = Math.max(rev + 1, now()); };

/* ---------- helpers ---------- */
class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new Fail(code, msg); };
const need = (cond, msg, code = 400) => { if (!cond) fail(code, msg); };
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const filePath = f => path.join(FILES, path.basename(f));
const unlink = f => { if (f && !CLOUD) fs.rm(filePath(f), { force: true }, () => {}); };

// Online the PIN is mixed with the server's secret, so the Sheet alone is not enough to work out a PIN.
const pepper = pw => CLOUD ? crypto.createHmac('sha256', process.env.CTRL_SECRET).update(`pin.${pw}`).digest('hex') : pw;
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pepper(pw), salt, 32).toString('hex')}`;
const verify = (pw, stored) => {
  const [salt, h] = stored.split(':'), a = Buffer.from(h || '', 'hex'), b = crypto.scryptSync(pepper(pw), salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const DUMMY = hash('nobody');
const tokenHash = t => crypto.createHash('sha256').update(t).digest('hex');
const checkPin = p => { need(/^\d{4}$/.test(String(p ?? '')), 'PIN must be 4 digits'); return String(p); };
// +91 90000 00001, 090000 00001 and 9000000001 are all the same person.
const phoneOf = v => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};
const checkPhone = v => { const d = phoneOf(v); need(d.length >= 8 && d.length <= 15, 'Enter a valid phone number'); return d; };
const roleOf = r => { need(['head', 'bro'].includes(r), 'Choose a role'); return r; };

// First start on this PC: add the starter users. Online, the first manager is typed into the Sheet.
function starterUsers() {
  if (one('SELECT 1 FROM users LIMIT 1')) return;
  const own = path.join(ROOT, 'starter-users.json'), file = process.env.CTRL_STARTER || (fs.existsSync(own) ? own : path.join(ROOT, 'starter-users.example.json'));
  for (const u of JSON.parse(fs.readFileSync(file, 'utf8')))
    run('INSERT INTO users(name,phone,pin,role,created_at) VALUES(?,?,?,?,?)', u.name, checkPhone(u.phone), hash(checkPin(u.pin)), roleOf(u.role), now());
}
// A person typed into the Sheet by hand gets an id, a tidy phone number and a hidden PIN.
function fixUser(o, nextId) {
  if (!o.phone) return false;
  const was = JSON.stringify(o);
  for (const k in o) if (typeof o[k] === 'string') o[k] = o[k].trim() || null;
  if (!phoneOf(o.phone)) return false;
  o.name ||= /^(head|manager)$/i.test(o.role || '') ? 'Manager' : 'Employee';
  if (!/^[1-9]\d*$/.test(o.id || '')) o.id = String(nextId()); o.phone = phoneOf(o.phone); o.active = /^(0|no|off|false)$/i.test(o.active ?? '1') ? '0' : '1';
  o.role = /^(head|manager)$/i.test(o.role || '') ? 'head' : 'bro'; o.fails ??= '0'; o.locked_until ??= '0'; o.created_at ??= String(now());
  // A new PIN typed by hand also opens a locked number. A sheet can drop the first zeros of a PIN.
  if (/^\d{1,4}$/.test(o.pin || '')) { o.pin = hash(o.pin.padStart(4, '0')); o.fails = '0'; o.locked_until = '0'; }
  return JSON.stringify(o) !== was;
}

/* ---------- notifications ---------- */
let vapid = null;
function firstKeys() {
  let k = one(`SELECT value FROM settings WHERE key='vapid'`)?.value;
  if (!k) { k = JSON.stringify(webpush.generateVAPIDKeys()); run(`INSERT INTO settings VALUES('vapid',?)`, k); }
  vapid = JSON.parse(k); webpush.setVapidDetails(process.env.CTRL_CONTACT || 'mailto:noreply@example.com', vapid.publicKey, vapid.privateKey);
}
const cloud = CLOUD ? connect({ db, Fail, fixUser, seed: () => { firstCategories(); firstKeys(); } }) : null;
if (!CLOUD) { firstCategories(); starterUsers(); firstKeys(); }

// Phone notifications leave only after the data is saved.
let outbox = [];
async function sendOut(list) {
  let dead = 0;
  await Promise.all(list.map(([p, msg]) => webpush.sendNotification(JSON.parse(p.sub), msg, { TTL: 86400, timeout: 10000 }).catch(e => {
    if (e.statusCode === 404 || e.statusCode === 410) { run('DELETE FROM push WHERE endpoint=?', p.endpoint); dead++; }
    else console.error('Push failed:', e.statusCode || e.message);
  })));
  if (dead && CLOUD) await cloud.saveLater();
}

// item: a video {id, title}, or a client task {task_id, title}
function notify(userIds, item, text) {
  const task = item.task_id;
  for (const uid of new Set(userIds)) {
    run('INSERT INTO notifications(user_id,video_id,task_id,text,at) VALUES(?,?,?,?,?)', uid, task ? null : item.id, task ?? null, text, now());
    for (const p of all('SELECT * FROM push WHERE user_id=?', uid)) {
      outbox.push([p, JSON.stringify({ title: item.title, body: text, url: task ? `/#/tasks/${task}` : `/#/v/${item.id}`, tag: task ? `t${task}` : `v${item.id}` })]);
    }
  }
}
// Chat: one unread line per project, always showing the newest message.
function tellChat(userIds, v, text) {
  for (const uid of new Set(userIds)) {
    run('DELETE FROM notifications WHERE user_id=? AND video_id=? AND chat=1 AND read=0', uid, v.id);
    run('INSERT INTO notifications(user_id,video_id,text,at,chat) VALUES(?,?,?,?,1)', uid, v.id, text, now());
    for (const p of all('SELECT * FROM push WHERE user_id=?', uid)) outbox.push([p, JSON.stringify({ title: v.title, body: text, url: `/#/v/${v.id}/chat`, tag: `c${v.id}` })]);
  }
}
const heads = () => all(`SELECT id FROM users WHERE role='head' AND active=1`).map(u => u.id);
const bros = () => all(`SELECT id FROM users WHERE role='bro' AND active=1`).map(u => u.id);
const log = (vid, uid, text) => run('INSERT INTO history(video_id,user_id,text,at) VALUES(?,?,?,?)', vid, uid, text, now());

/* ---------- media processing, one at a time ---------- */
let chain = Promise.resolve();
function process_(versionId) {
  chain = chain.then(async () => {
    const v = one('SELECT * FROM versions WHERE id=?', versionId);
    if (!v || v.state !== 'processing') return;
    const file = v.file;
    let r, err;
    try { r = await prepare(filePath(file), path.extname(file), filePath(path.parse(file).name)); }
    catch (e) { err = e; }
    // The file may have been replaced while we were working on it.
    if (one('SELECT file FROM versions WHERE id=?', versionId)?.file !== file) {
      if (r) { if (path.basename(r.play) !== file) unlink(r.play); unlink(r.thumb); }
      return;
    }
    if (err) {
      console.error('Media:', err.message);
      run(`UPDATE versions SET state='failed', error=? WHERE id=?`, err.code === 'ENOENT' ? 'ffmpeg is not installed on the server' : 'This file cannot be opened', versionId);
    } else {
      run(`UPDATE versions SET state='ready', error=NULL, kind=?, play=?, thumb=?, duration=?, fps=? WHERE id=?`,
        r.kind, path.basename(r.play), path.basename(r.thumb), r.duration, r.fps, versionId);
    }
    changed();
  }).catch(e => console.error(e));
}
if (!CLOUD) for (const v of all(`SELECT id FROM versions WHERE state='processing'`)) process_(v.id);

/* ---------- data for screens ---------- */
// own: the employee started this project, not the manager. hidden: no manager was added yet, so only the employee sees it.
const OWN = `EXISTS(SELECT 1 FROM history h WHERE h.video_id=v.id AND h.user_id=v.assignee_id AND h.text='Started')`;
const LIST = `
SELECT v.id, v.title, v.category, v.status, v.deadline, v.urgent, v.assignee_id, v.created_at, v.updated_at,
  v.raw_link, v.raw_name, v.raw_size, v.got_at, v.insta_at, v.insta_link, v.approved_at, u.name AS bro,
  v.hidden, v.manager_id, (SELECT name FROM users m WHERE m.id=v.manager_id) AS manager, ${OWN} AS own,
  (SELECT MAX(n) FROM versions x WHERE x.video_id=v.id AND x.submitted_at IS NOT NULL) AS version,
  (SELECT x.id FROM versions x WHERE x.video_id=v.id AND x.submitted_at IS NOT NULL ORDER BY n DESC LIMIT 1) AS version_id,
  (SELECT x.submitted_at FROM versions x WHERE x.video_id=v.id AND x.submitted_at IS NOT NULL ORDER BY n DESC LIMIT 1) AS submitted_at,
  (SELECT COUNT(*) FROM notes n WHERE n.video_id=v.id AND n.state='open') AS open_notes,
  (SELECT COUNT(*) FROM notes n WHERE n.video_id=v.id AND n.state IN ('open','done','cant')) AS sent_notes
FROM videos v LEFT JOIN users u ON u.id=v.assignee_id`;

function withDownloads(rows) {
  const by = new Map();
  for (const d of all('SELECT d.video_id, d.user_id, u.name, MAX(d.at) AS at, MAX(d.confirmed) AS ok FROM downloads d JOIN users u ON u.id=d.user_id GROUP BY d.video_id, d.user_id ORDER BY at')) {
    if (!by.has(d.video_id)) by.set(d.video_id, []);
    by.get(d.video_id).push({ user_id: d.user_id, name: d.name, at: d.at, ok: !!d.ok });
  }
  return rows.map(r => ({ ...r, has_raw: !!(r.raw_link || r.raw_name), raw_link: undefined, downloads: by.get(r.id) || [] }));
}

const getVideo = id => one('SELECT * FROM videos WHERE id=?', Number(id)) || fail(404, 'Video not found');
const canSee = (u, v) => u.role === 'head' ? !v.hidden : v.assignee_id === u.id;
const isOwn = v => !!one(`SELECT ${OWN} AS own FROM videos v WHERE v.id=?`, v.id).own;
const finished = v => ['approved', 'posted'].includes(v.status);
const manager = id => one(`SELECT id,name FROM users WHERE id=? AND role='head' AND active=1`, Number(id)) || fail(400, 'Choose a manager');
// Who hears about a project: the manager who was added to it, or every manager.
const headsOf = v => { const m = v.manager_id && one(`SELECT id FROM users WHERE id=? AND role='head' AND active=1`, v.manager_id); return m ? [m.id] : heads(); };
function mine(u, id) { const v = getVideo(id); need(canSee(u, v), 'This video is not yours', 403); return v; }
function headOnly(u) { need(u.role === 'head', 'Only the manager can do this', 403); }
function assignee(u, v) { need(v.assignee_id === u.id, 'This video is not yours', 403); }
const touch = (id, status) => status
  ? run('UPDATE videos SET status=?, updated_at=? WHERE id=?', status, now(), id)
  : run('UPDATE videos SET updated_at=? WHERE id=?', now(), id);
const lastSent = vid => one('SELECT * FROM versions WHERE video_id=? AND submitted_at IS NOT NULL ORDER BY n DESC LIMIT 1', vid);
const draftOf = vid => one('SELECT * FROM versions WHERE video_id=? AND submitted_at IS NULL', vid);
const count = (vid, ...states) => one(`SELECT COUNT(*) c FROM notes WHERE video_id=? AND state IN (${states.map(() => '?').join()})`, vid, ...states).c;

function detail(u, id) {
  const v = mine(u, id);
  const row = withDownloads([one(`${LIST} WHERE v.id=?`, v.id)])[0];
  const versions = all('SELECT id,n,name,size,state,error,kind,duration,fps,script_name,submitted_at FROM versions WHERE video_id=? ORDER BY n', v.id)
    .filter(x => x.submitted_at || v.assignee_id === u.id);
  const notes = all(`SELECT n.*, x.n AS version FROM notes n JOIN versions x ON x.id=n.version_id WHERE n.video_id=? ORDER BY x.n DESC, n.t_in IS NULL DESC, n.t_in, n.id`, v.id)
    .filter(n => u.role === 'head' || n.state !== 'draft')
    // Bro learns the verdict only when the head presses Send changes.
    .map(n => ({ ...n, tags: JSON.parse(n.tags), state: u.role === 'bro' && n.state === 'notfixed' ? (n.reply ? 'cant' : 'done') : n.state }));
  const history = all('SELECT h.text, h.at, u.name FROM history h LEFT JOIN users u ON u.id=h.user_id WHERE h.video_id=? ORDER BY h.id DESC', v.id);
  return { ...row, versions, notes, history, chat_new: newChat(u).get(v.id) || 0 };
}

/* ---------- uploads ---------- */
const writing = new Set();
const upPath = id => path.join(FILES, `${id}.part`);
const sizeOf = f => { try { return fs.statSync(f).size; } catch { return 0; } };
function claimUpload(u, id, exts, media = true) {
  if (CLOUD) {
    const o = cloud.open(id, u); need(o.file, 'Upload is not finished');
    const ext = path.extname(o.name).toLowerCase(); if (exts) need(exts.includes(ext) && (o.kind || !media), `${ext || 'This file type'} is not supported`);
    return { ...o, file: o.file + (/^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '') };
  }
  const up = one('SELECT * FROM uploads WHERE id=? AND user_id=?', str(id), u.id) || fail(400, 'Upload the file again');
  need(!writing.has(up.id) && sizeOf(upPath(up.id)) === up.size, 'Upload is not finished');
  const ext = path.extname(up.name).toLowerCase();
  if (exts) need(exts.includes(ext), `${ext || 'This file type'} is not supported`);
  const file = up.id + (/^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '');
  fs.renameSync(upPath(up.id), filePath(file));
  run('DELETE FROM uploads WHERE id=?', up.id);
  return { file, name: up.name, size: up.size };
}
// Clear uploads abandoned for more than 2 days.
for (const up of all('SELECT id FROM uploads WHERE created_at<?', now() - 2 * 864e5)) { unlink(`${up.id}.part`); run('DELETE FROM uploads WHERE id=?', up.id); }

/* ---------- sign in ---------- */
function startSession(req, res, uid) {
  const t = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO sessions VALUES(?,?,?)', tokenHash(t), uid, now() + 90 * 864e5);
  useAccount(req, res, { ...userByToken(t), token: t });
}
// Only a manager can switch users, so only a manager's device keeps other logins.
// Once an employee is active the rest are forgotten, and going back needs the PIN.
function useAccount(req, res, to) {
  const others = accounts(req).filter(a => a.id !== to.id);
  if (to.role === 'head') return setCookies(req, res, to.token, [...others.slice(-4).map(a => a.token), to.token]);
  for (const a of others) run('DELETE FROM sessions WHERE token=?', tokenHash(a.token));
  setCookies(req, res, to.token, [to.token]);
}
function setCookies(req, res, active, tokens) {
  const end = `; HttpOnly; SameSite=Lax; Path=/${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}; Max-Age=`;
  res.setHeader('Set-Cookie', [`ctrl=${active}${end}${active ? 90 * 86400 : 0}`, `ctrl_all=${tokens.join('.')}${end}${tokens.length ? 90 * 86400 : 0}`]);
}
const userByToken = t => one('SELECT u.id,u.name,u.role,u.phone FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1', tokenHash(t), now());
function accounts(req) {
  const list = (/(?:^|;\s*)ctrl_all=([^;]+)/.exec(req.headers.cookie || '')?.[1] || '').split('.').filter(Boolean).slice(-5);
  const active = cookie(req); if (active && !list.includes(active)) list.push(active);
  const by = new Map();
  for (const token of list) { const u = userByToken(token); if (u) by.set(u.id, { ...u, token }); }
  return [...by.values()].sort((a, b) => a.id - b.id);
}
const cookie = req => /(?:^|;\s*)ctrl=([^;]+)/.exec(req.headers.cookie || '')?.[1];
function userOf(req) {
  const t = cookie(req);
  return t && userByToken(t);
}

/* ---------- routes ---------- */
const routes = [];
const route = (method, pattern, fn, opts = {}) =>
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '([\\w-]+)') + '$'), fn, ...opts });

route('GET', '/api/me', ({ user, req }) => ({ user: user || null, accounts: user?.role === 'head' ? accounts(req).map(({ id, name, role }) => ({ id, name, role })) : [], push: vapid.publicKey, cloud: CLOUD, categories: user ? categoriesFor(user) : [], services: SERVICES, tags: TAGS, accept: MEDIA_EXT }), { open: true });
route('POST', '/api/login', ({ body, req, res }) => {
  const u = one('SELECT * FROM users WHERE phone=? AND active=1', phoneOf(body.phone));
  need(!u || u.locked_until < now(), 'Too many wrong tries. Try later or ask the manager for a new PIN.', 429);
  const ok = verify(String(body.pin ?? '').slice(0, 20), u?.pin || DUMMY) && u;
  if (!ok) {
    // Every 5 wrong tries lock the number: 15 min, 30 min, 1 h ... up to 24 h.
    if (u) {
      const fails = u.fails + 1;
      const lock = fails % 5 ? 0 : now() + Math.min(864e5, 9e5 * 2 ** (fails / 5 - 1));
      run('UPDATE users SET fails=?, locked_until=? WHERE id=?', fails, lock, u.id);
    }
    fail(401, 'Wrong phone number or PIN');
  }
  run('UPDATE users SET fails=0, locked_until=0 WHERE id=?', u.id);
  startSession(req, res, u.id);
  return {};
}, { open: true });
route('POST', '/api/logout', ({ user, req, res, body }) => {
  run('DELETE FROM sessions WHERE token=?', tokenHash(cookie(req)));
  run('UPDATE online SET at=?, away=1 WHERE user_id=?', now(), user.id);
  if (body.endpoint) run('DELETE FROM push WHERE endpoint=?', str(body.endpoint, 1000));
  for (const a of accounts(req)) run('DELETE FROM sessions WHERE token=?', tokenHash(a.token));
  setCookies(req, res, '', []);
  return {};
});
route('POST', '/api/switch', ({ user, req, res, body }) => {
  need(user.role === 'head', 'Only the manager can switch user', 403);
  useAccount(req, res, accounts(req).find(a => a.id === Number(body.id)) || fail(400, 'Login that user first'));
  return {};
});
// Everyone can change their own name. Phone, role and PIN are changed by the manager on the Users page.
route('POST', '/api/profile', ({ user, body }) => {
  const name = str(body.name, 40); need(name, 'Enter your name');
  run('UPDATE users SET name=? WHERE id=?', name, user.id);
  changed(); return {};
});

// Who has Ctrl open. The Sheet is slow, so online it is written down less often and takes longer to notice that someone left.
const BEAT = CLOUD ? 120e3 : 15e3, GONE = CLOUD ? 200e3 : 35e3;
const onlineNow = () => all('SELECT o.user_id AS id FROM online o JOIN users u ON u.id=o.user_id WHERE u.active=1 AND o.away=0 AND o.at>?', now() - GONE).map(x => x.id);
function here(uid) {
  const o = one('SELECT * FROM online WHERE user_id=?', uid);
  if (!o || o.away || o.at < now() - BEAT) run('INSERT INTO online VALUES(?,?,0) ON CONFLICT(user_id) DO UPDATE SET at=excluded.at, away=0', uid, now());
}
route('POST', '/api/away', ({ user }) => { run('UPDATE online SET at=?, away=1 WHERE user_id=?', now(), user.id); return {}; });
route('GET', '/api/people', ({ user }) => { here(user.id); const on = onlineNow(); return all('SELECT u.id,u.name,u.role,o.at FROM users u LEFT JOIN online o ON o.user_id=u.id WHERE u.active=1 ORDER BY u.name').map(u => ({ ...u, on: on.includes(u.id) })).sort((a, b) => b.on - a.on || (b.at || 0) - (a.at || 0)); });
route('GET', '/api/ping', ({ user }) => (here(user.id), { online: onlineNow(), rev: CLOUD ? cloud.rev : rev, uid: user.id, unread: one('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0', user.id).c,
  // how many videos are waiting for this person
  projects: user.role === 'head' ? one(`SELECT COUNT(*) c FROM videos WHERE status IN ('review','approved')`).c : one(`SELECT COUNT(*) c FROM videos v WHERE v.assignee_id=? AND (v.status='changes' OR (v.status='editing' AND ${OWN}))`, user.id).c,
  raw: user.role === 'head' ? 0 : one(`SELECT COUNT(*) c FROM videos v WHERE v.status='editing' AND v.assignee_id=? AND NOT ${OWN}`, user.id).c }));
route('GET', '/api/notifications', ({ user }) => all(
  `SELECT n.id,n.text,n.at,n.read,n.video_id,n.task_id,n.chat,COALESCE(v.title,c.name) AS title FROM notifications n LEFT JOIN videos v ON v.id=n.video_id
   LEFT JOIN tasks t ON t.id=n.task_id LEFT JOIN clients c ON c.id=t.client_id WHERE n.user_id=? ORDER BY n.id DESC LIMIT 60`, user.id));
route('POST', '/api/notifications/read', ({ user }) => { run('UPDATE notifications SET read=1 WHERE user_id=?', user.id); return {}; });
route('POST', '/api/push', ({ user, body }) => {
  const s = body.sub;
  need(s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000 && s.keys, 'Bad subscription');
  run('INSERT INTO push VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, sub=excluded.sub', s.endpoint, user.id, JSON.stringify(s));
  return {};
});

// team
route('GET', '/api/users', ({ user }) => {
  headOnly(user);
  return all(`SELECT u.id,u.name,u.phone,u.role,u.active,
    (SELECT COUNT(*) FROM videos v WHERE v.assignee_id=u.id AND v.hidden=0 AND v.status IN ('editing','changes')) AS working,
    (SELECT COUNT(*) FROM videos v WHERE v.assignee_id=u.id AND v.status IN ('approved','posted')) AS approved,
    (SELECT COUNT(*) FROM push p WHERE p.user_id=u.id) AS devices
    FROM users u ORDER BY u.role DESC, u.active DESC, u.name`);
});
route('GET', '/api/managers', () => all(`SELECT id,name FROM users WHERE role='head' AND active=1 ORDER BY name`));
route('GET', '/api/employees', ({ user }) => { headOnly(user); return all(`SELECT id,name FROM users WHERE role='bro' AND active=1 ORDER BY name`); });
const phoneFree = (phone, id = 0) => need(!one('SELECT 1 FROM users WHERE phone=? AND id<>?', phone, id), 'This phone number is already used');
route('POST', '/api/users', ({ user, body }) => {
  headOnly(user);
  const name = str(body.name, 40), phone = checkPhone(body.phone); need(name, 'Enter a name'); phoneFree(phone);
  run('INSERT INTO users(name,phone,pin,role,created_at) VALUES(?,?,?,?,?)', name, phone, hash(checkPin(body.pin)), roleOf(body.role), now());
  changed(); return {};
});
route('PATCH', '/api/users/:id', ({ user, body, p }) => {
  headOnly(user);
  const u = one('SELECT * FROM users WHERE id=?', Number(p[0])) || fail(404, 'Not found');
  const name = body.name !== undefined ? str(body.name, 40) : u.name; need(name, 'Enter a name');
  const phone = body.phone !== undefined ? checkPhone(body.phone) : u.phone; phoneFree(phone, u.id);
  const role = body.role !== undefined ? roleOf(body.role) : u.role;
  const active = body.active !== undefined ? (body.active ? 1 : 0) : u.active;
  const pin = body.pin ? hash(checkPin(body.pin)) : u.pin;
  if (u.id === user.id) need(role === 'head' && active, 'You cannot remove your own access');
  if (u.role === 'bro' && (role !== 'bro' || !active)) {
    const c = one(`SELECT COUNT(*) c FROM videos WHERE assignee_id=? AND status IN ('editing','changes','review')`, u.id).c;
    need(!c, `${u.name} still has ${c} ${c > 1 ? 'videos' : 'video'} in work`);
  }
  run('UPDATE users SET name=?,phone=?,role=?,active=?,pin=?,fails=?,locked_until=? WHERE id=?', name, phone, role, active, pin, body.pin ? 0 : u.fails, body.pin ? 0 : u.locked_until, u.id);
  if (u.id !== user.id && (pin !== u.pin || role !== u.role || !active)) {
    run('DELETE FROM sessions WHERE user_id=?', u.id); run('DELETE FROM push WHERE user_id=?', u.id);
  }
  changed(); return {};
});

// uploads: sent in small pieces so a dropped connection continues where it stopped
route('POST', '/api/uploads', ({ user, body, req }) => {
  const size = Number(body.size), name = path.basename(str(body.name, 200).replace(/[\x00-\x1f]/g, ''));
  need(name && Number.isSafeInteger(size) && size > 0, 'This file is empty');
  need(size <= MAX_FILE, 'File is over 20 GB');
  if (CLOUD) return cloud.startUpload(user, { name, size, type: MIME[path.extname(name).toLowerCase()]?.split(';')[0] || 'application/octet-stream', origin: `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}` });
  const id = crypto.randomBytes(12).toString('hex');
  run('INSERT INTO uploads VALUES(?,?,?,?,?)', id, user.id, name, size, now());
  return { id };
}, { free: true });
if (CLOUD) {
  route('POST', '/api/uploads/at', async ({ user, body }) => ({ at: (await cloud.uploadAt(cloud.open(body.id, user))).at }), { free: true });
  route('POST', '/api/uploads/done', ({ user, body }) => cloud.finishUpload(user, body.id, body.look), { free: true });
}
const ownUpload = (u, id) => one('SELECT * FROM uploads WHERE id=? AND user_id=?', id, u.id) || fail(404, 'Upload not found');
route('GET', '/api/uploads/:id', ({ user, p }) => { ownUpload(user, p[0]); return { at: sizeOf(upPath(p[0])) }; });
route('PUT', '/api/uploads/:id', async ({ user, p, req, url }) => {
  const up = ownUpload(user, p[0]);
  need(!writing.has(up.id), 'Still writing', 409);
  const at = sizeOf(upPath(up.id));
  if (Number(url.searchParams.get('at')) !== at) return { at };
  writing.add(up.id);
  let got = at;
  try {
    await pipeline(req, async function* (src) {
      for await (const c of src) { got += c.length; if (got > up.size) fail(400, 'Too much data'); yield c; }
    }, fs.createWriteStream(upPath(up.id), { flags: 'a' }));
  } finally { writing.delete(up.id); }
  return { at: sizeOf(upPath(up.id)) };
}, { raw: true });

// videos
route('GET', '/api/videos', ({ user }) => { const fresh = newChat(user); return withDownloads(user.role === 'head'
  ? all(`${LIST} WHERE v.hidden=0 ORDER BY v.updated_at DESC`)
  : all(`${LIST} WHERE v.assignee_id=? ORDER BY v.updated_at DESC`, user.id)).map(v => ({ ...v, chat_new: fresh.get(v.id) || 0 })); });
route('GET', '/api/raw', () => withDownloads(all(
  `${LIST} WHERE (v.raw_link IS NOT NULL OR v.raw_file IS NOT NULL) AND v.status IN ('raw','editing') ORDER BY v.status='editing', v.urgent DESC, v.deadline IS NULL, v.deadline, v.id`)));
const cat = c => (one('SELECT name FROM categories WHERE name=?', str(c)) || fail(400, 'Choose a category')).name;
const day = d => { if (!d) return null; need(/^\d{4}-\d\d-\d\d$/.test(d), 'Bad date'); return d; };
const link = l => {
  let u; try { u = new URL(str(l, 2000)); } catch { fail(400, 'This link is not valid'); }
  need(['http:', 'https:'].includes(u.protocol), 'This link is not valid'); return u.href;
};
route('POST', '/api/videos', ({ user, body }) => {
  headOnly(user);
  need(Array.isArray(body.items) && body.items.length && body.items.length <= 200, 'Add a link or a file');
  const category = body.category ? cat(body.category) : null, deadline = day(body.deadline);
  const to = body.assignee_id ? one(`SELECT id,name FROM users WHERE id=? AND role='bro' AND active=1`, Number(body.assignee_id)) || fail(400, 'Employee not found') : null;
  const items = body.items.map(i => ({ title: str(i.title, 120) || 'Untitled', link: i.link ? link(i.link) : null, uploadId: i.uploadId }));
  need(items.every(i => i.link || i.uploadId), 'Add a link or a file');
  let first;
  tx(() => {
    for (const i of items) {
      const f = i.uploadId ? claimUpload(user, i.uploadId) : null;
      const r = run('INSERT INTO videos(title,category,deadline,urgent,raw_link,raw_file,raw_name,raw_size,created_at,updated_at,assignee_id,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        i.title, category, deadline, body.urgent ? 1 : 0, i.link, f?.file ?? null, f?.name ?? null, f?.size ?? null, now(), now(), to?.id ?? null, to ? 'editing' : 'raw');
      log(r.lastInsertRowid, user.id, to ? `Added raw video for ${to.name}` : 'Added raw video');
      first ??= { id: r.lastInsertRowid, title: i.title };
    }
  });
  const n = items.length;
  notify(to ? [to.id] : bros(), n > 1 ? { ...first, title: 'Raw videos' } : first, `${n > 1 ? `${n} new raw videos` : 'New raw video'}${to ? ' for you' : ''}`);
  changed(); return {};
});
// an edit that did not start from a raw video in Ctrl
route('POST', '/api/own', ({ user, body }) => {
  need(user.role === 'bro', 'Only employees upload edits', 403);
  const title = str(body.title, 120); need(title, 'Enter a file name');
  const category = cat(body.category), m = body.manager_id ? manager(body.manager_id) : null;
  const id = Number(run(`INSERT INTO videos(title,category,status,assignee_id,hidden,created_at,updated_at) VALUES(?,?,'editing',?,1,?,?)`, title, category, user.id, now(), now()).lastInsertRowid);
  log(id, user.id, 'Started'); if (m) addManager(user, getVideo(id), m);
  changed(); return { id };
});
function addManager(user, v, m) {
  if (v.manager_id === m.id && !v.hidden) return;
  run('UPDATE videos SET manager_id=?, hidden=0, updated_at=? WHERE id=?', m.id, now(), v.id);
  log(v.id, user.id, `Added ${m.name}`); notify([m.id], v, `${user.name} added you to this project`);
}
route('PUT', '/api/videos/:id/manager', ({ user, body, p }) => {
  const v = getVideo(p[0]); assignee(user, v); need(isOwn(v) && !finished(v), 'You cannot change the manager here');
  addManager(user, v, manager(body.manager_id)); changed(); return {};
});
route('GET', '/api/videos/:id', ({ user, p }) => detail(user, p[0]));
route('PATCH', '/api/videos/:id', ({ user, body, p }) => {
  const v = mine(user, p[0]);
  if (user.role === 'bro') { // an employee can only rename
    const title = str(body.title, 120); need(title, 'Enter a file name');
    if (title !== v.title) { run('UPDATE videos SET title=?, updated_at=? WHERE id=?', title, now(), v.id); log(v.id, user.id, `Renamed to ${title}`); }
    changed(); return {};
  }
  const title = body.title !== undefined ? str(body.title, 120) : v.title; need(title, 'Enter a file name');
  let { assignee_id, status } = v;
  if (body.assignee_id !== undefined && Number(body.assignee_id || 0) !== (assignee_id || 0)) {
    need(['raw', 'editing', 'changes'].includes(status), 'Cannot change the employee now');
    assignee_id = body.assignee_id ? Number(body.assignee_id) : null;
    if (assignee_id) need(one(`SELECT 1 FROM users WHERE id=? AND role='bro' AND active=1`, assignee_id), 'Employee not found');
    else need(status !== 'changes', 'Choose an employee');
    if (status !== 'changes') status = assignee_id ? 'editing' : 'raw';
  }
  run('UPDATE videos SET title=?,category=?,deadline=?,urgent=?,assignee_id=?,status=?,updated_at=? WHERE id=?',
    title, body.category !== undefined ? (body.category ? cat(body.category) : null) : v.category,
    body.deadline !== undefined ? day(body.deadline) : v.deadline, body.urgent !== undefined ? (body.urgent ? 1 : 0) : v.urgent,
    assignee_id, status, now(), v.id);
  if (assignee_id !== v.assignee_id) {
    const name = assignee_id && one('SELECT name FROM users WHERE id=?', assignee_id).name;
    log(v.id, user.id, name ? `Gave to ${name}` : 'Took back');
    if (assignee_id) notify([assignee_id], { id: v.id, title }, 'New video for you');
  }
  changed(); return {};
});
// several raw videos to one employee, with one notification
route('POST', '/api/give', ({ user, body }) => {
  headOnly(user);
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids.slice(0, 500) : []).map(Number))].filter(Number.isInteger); need(ids.length, 'Choose a video');
  const to = one(`SELECT id,name FROM users WHERE id=? AND role='bro' AND active=1`, Number(body.assignee_id)) || fail(400, 'Employee not found');
  const given = tx(() => ids.filter(id => {
    const ok = run(`UPDATE videos SET assignee_id=?, status='editing', updated_at=? WHERE id=? AND status='raw' AND assignee_id IS NULL`, to.id, now(), id).changes;
    if (ok) log(id, user.id, `Gave to ${to.name}`);
    return ok;
  }));
  need(given.length, 'Someone already took this', 409);
  notify([to.id], getVideo(given[0]), given.length > 1 ? `${given.length} new videos for you` : 'New video for you');
  changed(); return { given: given.length };
});
route('DELETE', '/api/videos/:id', ({ user, p }) => {
  const v = mine(user, p[0]);
  // An employee can delete what they started, until it is approved.
  if (user.role === 'bro') { need(isOwn(v), 'Only the manager can delete this', 403); need(!finished(v), 'This is approved. Ask the manager to delete it', 403); }
  const files = [v.raw_file, ...all('SELECT file,play,thumb,script_file FROM versions WHERE video_id=?', v.id).flatMap(x => Object.values(x))], chat = chatFiles(v.id);
  run('DELETE FROM videos WHERE id=?', v.id);
  files.forEach(unlink); dropFiles(chat); changed(); return {};
});
route('POST', '/api/videos/:id/take', ({ user, p }) => {
  need(user.role === 'bro', 'Only employees take videos', 403);
  const v = getVideo(p[0]);
  const r = run(`UPDATE videos SET assignee_id=?, status='editing', updated_at=? WHERE id=? AND status='raw' AND assignee_id IS NULL`, user.id, now(), v.id);
  need(r.changes, 'Someone already took this video', 409);
  log(v.id, user.id, 'Took this video');
  notify(heads(), v, `${user.name} took this video`);
  changed(); return {};
});
route('POST', '/api/videos/:id/release', ({ user, p }) => {
  const v = getVideo(p[0]); assignee(user, v);
  need(v.status === 'editing' && (v.raw_link || v.raw_file), 'You cannot give this back now');
  need(!draftOf(v.id), 'Remove your upload first');
  run(`UPDATE videos SET assignee_id=NULL, status='raw', updated_at=? WHERE id=?`, now(), v.id);
  log(v.id, user.id, 'Gave back'); changed(); return {};
});
route('GET', '/api/videos/:id/raw', ({ user, p, req, res }) => {
  const v = mine(user, p[0]);
  need(v.raw_link || v.raw_file, 'No raw video', 404);
  if (/^(bytes=0-.*)?$/.test(req.headers.range || '') && user.role === 'bro') {
    if (!one('SELECT 1 FROM downloads WHERE video_id=? AND user_id=?', v.id, user.id)) log(v.id, user.id, v.raw_link ? 'Opened raw link' : 'Started raw download');
    run('INSERT INTO downloads(video_id,user_id,at) VALUES(?,?,?)', v.id, user.id, now()); changed();
  }
  if (v.raw_link) return { goto: v.raw_link };
  return { file: v.raw_file, download: v.raw_name };
});

route('POST', '/api/videos/:id/downloaded', ({ user, p }) => {
  const v = getVideo(p[0]); assignee(user, v);
  need(v.raw_link || v.raw_file, 'No raw video');
  if (!one('SELECT 1 FROM downloads WHERE video_id=? AND user_id=? AND confirmed=1', v.id, user.id)) {
    run('INSERT INTO downloads(video_id,user_id,at,confirmed) VALUES(?,?,?,1)', v.id, user.id, now());
    log(v.id, user.id, 'Confirmed raw download'); touch(v.id); changed();
  }
  return {};
});

// edited versions
function editable(user, v) {
  assignee(user, v);
  need(['editing', 'changes'].includes(v.status), 'This video is with the manager now');
}
function ensureDraft(user, v) {
  const d = draftOf(v.id); if (d) return d;
  const prev = lastSent(v.id);
  const r = run('INSERT INTO versions(video_id,n,user_id,script_file,script_name) VALUES(?,?,?,?,?)', v.id, (prev?.n || 0) + 1, user.id, prev?.script_file ?? null, prev?.script_name ?? null);
  return one('SELECT * FROM versions WHERE id=?', r.lastInsertRowid);
}
route('POST', '/api/videos/:id/media', ({ user, p, body }) => {
  const v = getVideo(p[0]); editable(user, v);
  const f = claimUpload(user, body.uploadId, MEDIA_EXT), d = ensureDraft(user, v);
  [d.file, d.play, d.thumb].forEach(unlink);
  if (CLOUD) run(`UPDATE versions SET file=?,play=?,name=?,size=?,state='ready',error=NULL,kind=?,thumb=?,duration=?,fps=?,user_id=? WHERE id=?`, f.file, f.file, f.name, f.size, f.kind, f.thumb ?? null, f.duration, f.fps, user.id, d.id);
  else run(`UPDATE versions SET file=?,name=?,size=?,state='processing',error=NULL,kind=NULL,play=NULL,thumb=NULL,user_id=? WHERE id=?`, f.file, f.name, f.size, user.id, d.id);
  if (!CLOUD) process_(d.id); touch(v.id); changed(); return {};
});
route('POST', '/api/videos/:id/script', ({ user, p, body }) => {
  const v = getVideo(p[0]); editable(user, v);
  const f = claimUpload(user, body.uploadId), d = ensureDraft(user, v);
  // The script file can be shared with the previous version, so only delete it when nothing else uses it.
  run('UPDATE versions SET script_file=?, script_name=? WHERE id=?', f.file, f.name, d.id);
  if (d.script_file && !one('SELECT 1 FROM versions WHERE script_file=?', d.script_file)) unlink(d.script_file);
  touch(v.id); changed(); return {};
});
route('DELETE', '/api/videos/:id/draft', ({ user, p }) => {
  const v = getVideo(p[0]); assignee(user, v);
  const d = draftOf(v.id);
  if (d) {
    run('DELETE FROM versions WHERE id=?', d.id);
    [d.file, d.play, d.thumb].forEach(unlink);
    if (d.script_file && !one('SELECT 1 FROM versions WHERE script_file=?', d.script_file)) unlink(d.script_file);
  }
  changed(); return {};
});
route('POST', '/api/videos/:id/submit', ({ user, p, body }) => {
  const v = getVideo(p[0]); editable(user, v);
  const d = draftOf(v.id);
  need(d?.file, 'Add the edited video');
  need(d.state !== 'processing', 'Preview is still getting ready');
  need(d.state === 'ready', d.error || 'This file cannot be opened');
  need(d.script_file || d.n === 1, 'Add the script');
  const title = body.title === undefined ? v.title : str(body.title, 120); need(title, 'Enter a file name');
  const category = cat(body.category === undefined ? v.category : body.category);
  if (d.n > 1) need(body.confirm === true, 'Confirm that all changes are done');
  if (v.hidden) need(body.manager_id, 'Add a manager first');
  const m = v.hidden ? manager(body.manager_id) : null;
  tx(() => {
    run(`UPDATE notes SET state='done', reply=NULL WHERE video_id=? AND state='open'`, v.id);
    run('UPDATE versions SET submitted_at=? WHERE id=?', now(), d.id);
    run('UPDATE videos SET title=?, category=? WHERE id=?', title, category, v.id);
    if (m) { run('UPDATE videos SET manager_id=?, hidden=0 WHERE id=?', m.id, v.id); log(v.id, user.id, `Added ${m.name}`); }
    touch(v.id, 'review'); log(v.id, user.id, `Sent V${d.n}`);
  });
  notify(m ? [m.id] : headsOf(v), { id: v.id, title }, `${user.name} sent V${d.n}`);
  changed(); return {};
});

// notes
const cleanTags = t => JSON.stringify([...new Set(Array.isArray(t) ? t : [])].filter(x => TAGS.includes(x)));
function getNote(id) { return one('SELECT * FROM notes WHERE id=?', Number(id)) || fail(404, 'Note not found'); }
const underReview = v => need(['review', 'changes'].includes(v.status), 'This video is not in review');
route('POST', '/api/videos/:id/notes', ({ user, p, body }) => {
  headOnly(user);
  const v = getVideo(p[0]); underReview(v);
  const ver = one('SELECT * FROM versions WHERE id=? AND video_id=? AND submitted_at IS NOT NULL', Number(body.version_id), v.id) || fail(400, 'Version not found');
  const text = str(body.text, 2000), tags = cleanTags(body.tags);
  need(text || tags !== '[]', 'Write a note or choose a tag');
  const num = x => x === null || x === undefined ? null : (Number.isFinite(Number(x)) ? Math.min(Math.max(0, Number(x)), ver.duration || 1e9) : null);
  let a = num(body.t_in), b = num(body.t_out);
  if (a === null) b = null; else if (b !== null && b < a) [a, b] = [b, a];
  run('INSERT INTO notes(video_id,version_id,t_in,t_out,text,tags,created_at) VALUES(?,?,?,?,?,?,?)', v.id, ver.id, a, b, text, tags, now());
  changed(); return {};
});
route('DELETE', '/api/notes/:id', ({ user, p }) => {
  headOnly(user);
  const n = getNote(p[0]);
  if (n.state === 'draft') run('DELETE FROM notes WHERE id=?', n.id);
  else {
    need(['open', 'done', 'cant', 'notfixed'].includes(n.state), 'This note is closed');
    run(`UPDATE notes SET state='cancelled' WHERE id=?`, n.id);
    const v = getVideo(n.video_id);
    if (n.state === 'open' && v.assignee_id) notify([v.assignee_id], v, 'A change was cancelled');
  }
  changed(); return {};
});
route('POST', '/api/notes/:id/reply', ({ user, p, body }) => {
  const n = getNote(p[0]), v = getVideo(n.video_id); assignee(user, v);
  need(v.status === 'changes' && ['open', 'done', 'cant'].includes(n.state), 'This note is closed');
  need(['open', 'done', 'cant'].includes(body.state), 'Bad state');
  const reply = body.state === 'cant' ? str(body.reply, 500) : null;
  if (body.state === 'cant') need(reply, 'Write the reason');
  run('UPDATE notes SET state=?, reply=? WHERE id=?', body.state, reply, n.id);
  changed(); return {};
});
route('POST', '/api/notes/:id/verdict', ({ user, p, body }) => {
  headOnly(user);
  const n = getNote(p[0]), v = getVideo(n.video_id);
  need(v.status === 'review' && ['done', 'cant', 'fixed', 'notfixed'].includes(n.state), 'This video is not in review');
  run('UPDATE notes SET state=? WHERE id=?', body.fixed ? 'fixed' : 'notfixed', n.id);
  changed(); return {};
});
route('POST', '/api/videos/:id/send', ({ user, p, body }) => {
  headOnly(user);
  const v = getVideo(p[0]); underReview(v);
  if (v.status === 'review' && body.rest !== true) { const c = count(v.id, 'done', 'cant'); need(!c, `Check ${c} earlier ${c > 1 ? 'changes' : 'change'} first`); }
  const n = count(v.id, 'draft', 'notfixed'); need(n, 'Add a note first');
  tx(() => {
    if (v.status === 'review') run(`UPDATE notes SET state='fixed' WHERE video_id=? AND state IN ('done','cant')`, v.id);
    run(`UPDATE notes SET state='open', reply=NULL, rounds=rounds+1 WHERE video_id=? AND state IN ('draft','notfixed')`, v.id);
    touch(v.id, 'changes'); log(v.id, user.id, `Sent ${n} ${n > 1 ? 'changes' : 'change'}`);
  });
  notify([v.assignee_id], v, `${n} ${n > 1 ? 'changes' : 'change'} needed`);
  changed(); return {};
});
route('POST', '/api/videos/:id/approve', ({ user, p }) => {
  headOnly(user);
  const v = getVideo(p[0]); need(v.status === 'review', 'This video is not in review');
  const n = count(v.id, 'draft', 'notfixed'); need(!n, `${n} ${n > 1 ? 'notes are' : 'note is'} still open`);
  tx(() => {
    run(`UPDATE notes SET state='fixed' WHERE video_id=? AND state IN ('done','cant')`, v.id);
    // A video opened again and approved later still counts in the month it was first approved.
    run('UPDATE videos SET approved_at=COALESCE(approved_at, ?) WHERE id=?', now(), v.id);
    touch(v.id, 'approved'); log(v.id, user.id, `Approved V${lastSent(v.id).n}`);
  });
  notify([v.assignee_id], v, 'Approved'); changed(); return {};
});
// after approval: download -> uploaded on Instagram -> Instagram link
route('POST', '/api/videos/:id/insta', ({ user, p, body }) => {
  headOnly(user); const v = getVideo(p[0]); need(v.status === 'approved', 'Approve it first');
  need(v.got_at, 'Download the video first');
  run('UPDATE videos SET insta_at=? WHERE id=?', body.done ? now() : null, v.id);
  if (body.done && !v.insta_at) log(v.id, user.id, 'Uploaded on Instagram');
  touch(v.id); changed(); return {};
});
route('POST', '/api/videos/:id/posted', ({ user, p, body }) => {
  headOnly(user); const v = getVideo(p[0]); need(['approved', 'posted'].includes(v.status), 'Approve it first');
  need(v.insta_at, 'Upload it on Instagram first');
  const url = link(body.link);
  need(/^(www\.)?(instagram\.com|instagr\.am)$/.test(new URL(url).hostname), 'This is not an Instagram link');
  run('UPDATE videos SET insta_link=? WHERE id=?', url, v.id);
  touch(v.id, 'posted'); log(v.id, user.id, v.insta_link ? 'Changed Instagram link' : 'Added Instagram link');
  if (v.status !== 'posted') notify([v.assignee_id], v, 'Live on Instagram');
  changed(); return {};
});
route('POST', '/api/videos/:id/reopen', ({ user, p }) => {
  headOnly(user); const v = getVideo(p[0]); need(['approved', 'posted'].includes(v.status), 'This video is already open');
  run('UPDATE videos SET got_at=NULL, insta_at=NULL, insta_link=NULL WHERE id=?', v.id);
  touch(v.id, 'review'); log(v.id, user.id, 'Opened review again'); changed(); return {};
});

/* ---------- project chat ----------
   A file, picture or link has a kind and waits for the manager's emoji. A final choice and a saved item are copies,
   so they stay when the message or the whole chat is deleted. A file goes only when nothing uses it any more. */
const COLOUR = 'Colour code', KINDS = ['Music', 'Colour grading', 'Reference', COLOUR]; // a colour keeps its hex code in url
const CHAT_EXT = { music: ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'], image: ['.jpg', '.jpeg', '.png', '.webp', '.gif'] };
const ITEM = 'type,text,url,file,file_name,size,duration,wave';
const itemOf = x => ITEM.split(',').map(c => x[c]);
const chatFiles = vid => all('SELECT file FROM chat WHERE video_id=? AND file IS NOT NULL UNION SELECT file FROM chat_final WHERE video_id=? AND file IS NOT NULL', vid, vid).map(x => x.file);
function dropFiles(files) {
  for (const f of new Set(files)) if (f && !one('SELECT 1 FROM chat WHERE file=? UNION ALL SELECT 1 FROM chat_final WHERE file=? UNION ALL SELECT 1 FROM saved WHERE file=?', f, f, f)) unlink(f);
}
const newChat = u => new Map(all(`SELECT c.video_id AS id, COUNT(*) AS n FROM chat c LEFT JOIN chat_seen s ON s.video_id=c.video_id AND s.user_id=? WHERE c.user_id<>? AND c.at>COALESCE(s.at,0) GROUP BY c.video_id`, u.id, u.id).map(x => [x.id, x.n]));
const kindOf = k => { need(KINDS.includes(k), 'Choose what it is for'); return k; };
// What a screen gets: never the stored file name, only a short key that changes with the file.
const show = ({ file, cid, ...x }) => ({ ...x, k: file ? tokenHash(file).slice(0, 12) : null });
const savedAs = x => one(`SELECT id,note FROM saved WHERE (file IS NOT NULL AND file=?) OR (url IS NOT NULL AND url=? AND (type<>'color' OR text=?))`, x.file, x.url, x.text);
// Online a message can be seen before it is saved, so its number must never change or be used twice.
const newId = req => CLOUD ? req.newId ??= now() * 1000 + crypto.randomInt(1000) : null;
function getChat(u, id) { const m = one('SELECT * FROM chat WHERE id=?', Number(id)) || fail(404, 'This message was deleted'); return { m, v: mine(u, m.video_id) }; }
const others = (u, v) => [...(v.hidden ? [] : headsOf(v)), v.assignee_id].filter(x => x && x !== u.id);

route('GET', '/api/videos/:id/chat', ({ user, p }) => {
  const v = mine(user, p[0]), marks = new Map();
  for (const k of all('SELECT k.chat_id,k.user_id,k.mark FROM chat_marks k JOIN chat c ON c.id=k.chat_id WHERE c.video_id=? ORDER BY k.at', v.id)) { if (!marks.has(k.chat_id)) marks.set(k.chat_id, []); marks.get(k.chat_id).push(k); }
  const msgs = all('SELECT c.*, u.name FROM chat c JOIN users u ON u.id=c.user_id WHERE c.video_id=? ORDER BY c.at DESC LIMIT 1000', v.id).reverse()
    .map(m => ({ ...show(m), cid: m.user_id === user.id ? m.cid : undefined, marks: [...new Set((marks.get(m.id) || []).map(k => k.mark))], mine: marks.get(m.id)?.find(k => k.user_id === user.id)?.mark, saved: m.kind ? savedAs(m)?.note : undefined }));
  return { msgs, told: one('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND video_id=? AND chat=1 AND read=0', user.id, v.id).c, finals: all('SELECT * FROM chat_final WHERE video_id=?', v.id).map(show), seen: one('SELECT at FROM chat_seen WHERE video_id=? AND user_id=?', v.id, user.id)?.at || 0,
    title: v.title, with: all(`SELECT u.id,u.name,o.at FROM users u LEFT JOIN online o ON o.user_id=u.id WHERE u.id IN (${others(user, v).join() || 0}) ORDER BY u.id`) };
});
route('POST', '/api/videos/:id/chat', ({ user, p, body, req }) => {
  const v = mine(user, p[0]), cid = str(body.cid, 40) || null;
  // Sent again after a lost connection: it is already here.
  const same = cid && one('SELECT id FROM chat WHERE video_id=? AND user_id=? AND cid=?', v.id, user.id, cid); if (same) return { id: same.id };
  const to = body.to ? one('SELECT id FROM chat WHERE id=? AND video_id=?', Number(body.to), v.id)?.id ?? 0 : null;
  let x = { type: 'text', text: str(body.text, 4000) }, kind = null;
  if (body.type !== 'text') {
    kind = body.type === 'color' ? COLOUR : kindOf(body.kind); need((kind === COLOUR) === (body.type === 'color'), 'Choose what it is for');
    if (body.saved) x = { ...(one('SELECT * FROM saved WHERE id=?', Number(body.saved)) || fail(404, 'This is not in Saved any more')) };
    else if (body.type === 'color') { const hex = str(body.url, 7).toUpperCase(); need(/^#[0-9A-F]{6}$/.test(hex), 'Enter a hex code like #F26A1B'); x = { type: 'color', url: hex, text: str(body.text, 300) || hex }; }
    else if (body.type === 'link') { const url = link(body.url); x = { type: 'link', url, text: str(body.text, 300) || `Link from ${new URL(url).hostname.replace(/^www\./, '')}` }; }
    else {
      need(CHAT_EXT[body.type], 'Choose a file');
      const f = claimUpload(user, body.uploadId, CHAT_EXT[body.type], false), music = body.type === 'music';
      x = { type: body.type, file: f.file, file_name: f.name, size: f.size, text: str(body.text, 300) || path.parse(f.name).name,
        duration: music && Number(body.duration) > 0 ? Math.min(86400, Number(body.duration)) : null, wave: music && /^\d{10,80}$/.test(body.wave || '') ? body.wave : null };
    }
  }
  need(x.text, 'Write a message');
  const at = Math.max(now(), (one('SELECT MAX(at) AS at FROM chat WHERE video_id=?', v.id).at || 0) + 1);
  const id = Number(run(`INSERT INTO chat(id,video_id,user_id,cid,kind,state,reply_to,at,${ITEM}) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    newId(req), v.id, user.id, cid, kind, !kind ? null : user.role === 'head' ? 'approved' : 'wait', to, at, ...itemOf(x).map(y => y ?? null)).lastInsertRowid);
  if (kind && user.role === 'head') run(`INSERT INTO chat_marks VALUES(?,?,'yes',?)`, id, user.id, now());
  tellChat(others(user, v), v, `${user.name}: ${kind ? `${kind}, ` : ''}${x.text.slice(0, 120)}${x.type === 'color' && x.text !== x.url ? ` ${x.url}` : ''}`);
  changed(); return { id };
});
route('POST', '/api/videos/:id/chat/seen', ({ user, p, body }) => {
  const v = mine(user, p[0]), at = Math.min(Number(body.at) || 0, one('SELECT MAX(at) AS at FROM chat WHERE video_id=?', v.id).at || 0);
  run('INSERT INTO chat_seen VALUES(?,?,?) ON CONFLICT(video_id,user_id) DO UPDATE SET at=MAX(at,excluded.at)', v.id, user.id, at);
  run('UPDATE notifications SET read=1 WHERE user_id=? AND video_id=? AND chat=1 AND read=0', user.id, v.id);
  return {};
});
// Anyone can put an emoji on anything. On a file or link the manager's emoji is the answer.
route('POST', '/api/chat/:id/mark', ({ user, p, body }) => {
  const { m, v } = getChat(user, p[0]); need([null, 'yes', 'no'].includes(body.mark ?? null), 'Bad emoji');
  run('DELETE FROM chat_marks WHERE chat_id=? AND user_id=?', m.id, user.id);
  if (body.mark) run('INSERT INTO chat_marks VALUES(?,?,?,?)', m.id, user.id, body.mark, now());
  if (m.kind && user.role === 'head') {
    const last = one(`SELECT k.mark FROM chat_marks k JOIN users u ON u.id=k.user_id WHERE k.chat_id=? AND u.role='head' ORDER BY k.at DESC, k.rowid DESC LIMIT 1`, m.id)?.mark;
    const state = { yes: 'approved', no: 'denied' }[last] || 'wait';
    run('UPDATE chat SET state=? WHERE id=?', state, m.id);
    if (state !== 'approved') run('DELETE FROM chat_final WHERE chat_id=?', m.id);
    if (body.mark && state !== m.state) tellChat(others(user, v), v, `${m.kind} ${state === 'approved' ? 'approved' : 'disapproved'}: ${m.text.slice(0, 120)}`);
  }
  changed(); return {};
});
route('POST', '/api/chat/:id/final', ({ user, p, req }) => {
  headOnly(user); const { m, v } = getChat(user, p[0]); need(m.kind && m.state === 'approved', 'Approve it first');
  if (one('SELECT 1 FROM chat_final WHERE chat_id=?', m.id)) return {};
  // One final music, grade and reference. Colours can be many: one for each element.
  const old = m.kind === COLOUR ? null : one('SELECT * FROM chat_final WHERE video_id=? AND kind=?', v.id, m.kind);
  if (old) run('DELETE FROM chat_final WHERE id=?', old.id);
  run(`INSERT INTO chat_final(id,video_id,kind,chat_id,at,${ITEM}) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, newId(req), v.id, m.kind, m.id, now(), ...itemOf(m));
  dropFiles([old?.file]); log(v.id, user.id, `Final ${m.kind.toLowerCase()}: ${m.text.slice(0, 120)}`);
  tellChat(others(user, v), v, `${m.kind} is final: ${m.text.slice(0, 120)}`); changed(); return {};
});
route('DELETE', '/api/final/:id', ({ user, p }) => {
  headOnly(user); const f = one('SELECT * FROM chat_final WHERE id=?', Number(p[0])) || fail(404, 'Not found'); mine(user, f.video_id);
  run('DELETE FROM chat_final WHERE id=?', f.id); dropFiles([f.file]); changed(); return {};
});
route('POST', '/api/chat/:id/pin', ({ user, p, body }) => { const { m } = getChat(user, p[0]); run('UPDATE chat SET pin=? WHERE id=?', body.pin ? 1 : 0, m.id); changed(); return {}; });
route('DELETE', '/api/chat/:id', ({ user, p }) => {
  const { m } = getChat(user, p[0]); need(user.role === 'head' || m.user_id === user.id, 'You can delete only your own messages', 403);
  tx(() => {
    run('UPDATE chat SET reply_to=0 WHERE reply_to=?', m.id); run('UPDATE chat_final SET chat_id=NULL WHERE chat_id=?', m.id);
    run('DELETE FROM chat WHERE id=?', m.id); run('DELETE FROM notifications WHERE video_id=? AND chat=1', m.video_id); // the words must not stay in a notification
  });
  dropFiles([m.file]); changed(); return {};
});
route('DELETE', '/api/videos/:id/chat', ({ user, p }) => {
  headOnly(user); const v = mine(user, p[0]), files = chatFiles(v.id);
  tx(() => {
    run('UPDATE chat_final SET chat_id=NULL WHERE video_id=?', v.id);
    run('DELETE FROM chat WHERE video_id=?', v.id); run('DELETE FROM notifications WHERE video_id=? AND chat=1', v.id); log(v.id, user.id, 'Deleted the chat');
  });
  dropFiles(files); changed(); return {};
});
// Saved: one shelf for the whole team.
route('POST', '/api/chat/:id/save', ({ user, p, body, req }) => {
  const { m, v } = getChat(user, p[0]); need(m.kind, 'Only files and links can be saved');
  const note = str(body.note, 300), old = savedAs(m);
  if (old) run('UPDATE saved SET note=? WHERE id=?', note, old.id);
  else run(`INSERT INTO saved(id,user_id,project,note,kind,at,${ITEM}) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, newId(req), user.id, v.title, note, m.kind, now(), ...itemOf(m));
  changed(); return {};
});
route('GET', '/api/saved', () => all('SELECT s.*, u.name FROM saved s JOIN users u ON u.id=s.user_id ORDER BY s.at DESC, s.id DESC').map(show));
const getSaved = id => one('SELECT * FROM saved WHERE id=?', Number(id)) || fail(404, 'This is not in Saved any more');
route('PATCH', '/api/saved/:id', ({ p, body }) => { const s = getSaved(p[0]); run('UPDATE saved SET note=? WHERE id=?', str(body.note, 300), s.id); changed(); return {}; });
route('DELETE', '/api/saved/:id', ({ user, p }) => {
  const s = getSaved(p[0]); need(user.role === 'head' || s.user_id === user.id, 'Only the manager or the person who saved it can remove it', 403);
  run('DELETE FROM saved WHERE id=?', s.id); dropFiles([s.file]); changed(); return {};
});
route('GET', '/api/file/:what/:id', ({ user, p, url }) => {
  const t = { chat: 'chat', final: 'chat_final', saved: 'saved' }[p[0]] || fail(404, 'Not found');
  const x = one(`SELECT * FROM ${t} WHERE id=?`, Number(p[1])) || fail(404, 'Not found'); if (t !== 'saved') mine(user, x.video_id);
  need(x.file, 'Not found', 404);
  return { file: x.file, download: url.searchParams.has('dl') ? x.file_name : undefined, cache: 'private, max-age=604800' };
});

// What does not have to wait for the Google Sheet, see cloud.js.
for (const r of routes) {
  const is = (...l) => l.some(([m, u]) => r.method === m && r.re.test(u));
  r.soft = is(['GET', '/api/me'], ['GET', '/api/ping'], ['GET', '/api/people'], ['GET', '/api/notifications'], ['POST', '/api/notifications/read']) || /\/(chat|final|saved|file)\b/.test(r.re.source);
  r.lazy = is(['GET', '/api/ping'], ['GET', '/api/people'], ['POST', '/api/videos/1/chat/seen'], ['POST', '/api/notifications/read']); r.beat = is(['GET', '/api/ping']);
}

/* ---------- client tasks: so many videos a month for one client ----------
   A category belongs to one client. Every approved video in the client's categories counts in the month it was approved. */
const monthOf = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const isMember = (u, tid) => u.role === 'head' || !!one('SELECT 1 FROM task_members WHERE task_id=? AND user_id=?', tid, u.id);
// Employees see a client's name only when they are in one of its tasks.
function categoriesFor(u) {
  return all(`SELECT k.name, c.name AS client, k.client_id FROM categories k LEFT JOIN clients c ON c.id=k.client_id ORDER BY c.name, k.name`)
    .map(k => ({ name: k.name, client: u.role === 'head' || one('SELECT 1 FROM task_members m JOIN tasks t ON t.id=m.task_id WHERE t.client_id=? AND m.user_id=?', k.client_id, u.id) ? k.client : null }));
}
const TASK = 'SELECT t.*, c.name AS client FROM tasks t JOIN clients c ON c.id=t.client_id';
function taskOf(u, id) {
  const t = one(`${TASK} WHERE t.id=?`, Number(id)) || fail(404, 'Group not found');
  need(isMember(u, t.id), 'This group is not yours', 403); return t;
}
function taskData(u, t, month) {
  const [y, m] = month.split('-').map(Number), from = +new Date(y, m - 1, 1), to = +new Date(y, m, 1), thisMonth = month === monthOf(now());
  // The number can change from month to month; older months keep the number they had.
  const qty = (one('SELECT qty FROM task_qty WHERE task_id=? AND month<=? ORDER BY month DESC LIMIT 1', t.id, month) || one('SELECT qty FROM task_qty WHERE task_id=? ORDER BY month LIMIT 1', t.id)).qty;
  const inClient = 'v.category IN (SELECT name FROM categories WHERE client_id=?)';
  const show = v => u.role === 'head' || v.assignee_id === u.id
    ? { ...v, raw_link: undefined, open: true }
    : { title: v.title, category: v.category, status: v.status, bro: v.bro, assignee_id: v.assignee_id, version: v.version, approved_at: v.approved_at };
  const done = all(`${LIST} WHERE ${inClient} AND v.status IN ('approved','posted') AND v.approved_at>=? AND v.approved_at<? ORDER BY v.approved_at DESC`, t.client_id, from, to).map(show);
  const work = thisMonth ? all(`${LIST} WHERE ${inClient} AND (v.hidden=0 OR v.assignee_id=?) AND v.status IN ('review','changes','editing','raw') ORDER BY CASE v.status WHEN 'review' THEN 0 WHEN 'changes' THEN 1 WHEN 'editing' THEN 2 ELSE 3 END, v.updated_at DESC`, t.client_id, u.id).map(show) : [];
  const members = all('SELECT u.id,u.name,u.role FROM task_members m JOIN users u ON u.id=m.user_id WHERE m.task_id=? AND u.active=1 ORDER BY u.name', t.id)
    .map(x => ({ ...x, done: done.filter(v => v.assignee_id === x.id).length }));
  return { id: t.id, client: t.client, service: t.service, qty, month, first: monthOf(t.created_at), now: monthOf(now()), done, work, members,
    tags: all('SELECT name FROM categories WHERE client_id=? ORDER BY name', t.client_id).map(x => x.name) };
}
route('GET', '/api/tasks', ({ user }) => all(`${TASK} ORDER BY c.name, t.service`).filter(t => isMember(user, t.id)).map(t => taskData(user, t, monthOf(now()))));
route('GET', '/api/tasks/:id', ({ user, p, url }) => {
  const t = taskOf(user, p[0]), m = url.searchParams.get('month') || monthOf(now());
  need(/^\d{4}-(0[1-9]|1[0-2])$/.test(m), 'Bad month');
  return taskData(user, t, m);
});
function saveTask(body, t) {
  const name = str(body.client, 60); need(name, 'Enter the client name');
  const service = str(body.service); need(SERVICES.includes(service), 'Choose a service');
  const qty = Number(body.qty); need(Number.isInteger(qty) && qty >= 1 && qty <= 1000, 'Enter how many videos a month');
  const list = v => Array.isArray(v) ? v.slice(0, 200) : [];
  const tags = [...new Map(list(body.tags).map(x => str(x, 40)).filter(Boolean).map(x => [x.toLowerCase(), x])).values()]; need(tags.length, 'Add a tag');
  const members = [...new Set(list(body.members).map(Number))]; need(members.length, 'Choose an employee');
  for (const m of members) need(one(`SELECT 1 FROM users WHERE id=? AND role='bro' AND active=1`, m), 'Employee not found');
  return tx(() => {
    const same = one('SELECT id FROM clients WHERE name=?', name);
    let cid = t?.client_id ?? same?.id;
    if (t) { need(!same || same.id === cid, `${name} already exists`); run('UPDATE clients SET name=? WHERE id=?', name, cid); }
    cid ??= Number(run('INSERT INTO clients(name) VALUES(?)', name).lastInsertRowid);
    need(!one('SELECT 1 FROM tasks WHERE client_id=? AND service=? AND id<>?', cid, service, t?.id ?? 0), `${name} already has this group`);
    let tid = t?.id;
    if (t) run('UPDATE tasks SET service=? WHERE id=?', service, tid);
    else tid = Number(run('INSERT INTO tasks(client_id,service,created_at) VALUES(?,?,?)', cid, service, now()).lastInsertRowid);
    for (const x of tags) {
      const k = one('SELECT k.client_id, c.name AS client FROM categories k LEFT JOIN clients c ON c.id=k.client_id WHERE k.name=?', x);
      need(!k?.client_id || k.client_id === cid, `${x} is already under ${k?.client}`);
      run('INSERT INTO categories(name,client_id) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET client_id=excluded.client_id', x, cid);
    }
    // A tag taken off the client disappears, unless videos still use it.
    for (const k of all('SELECT name FROM categories WHERE client_id=?', cid)) if (!tags.some(x => x.toLowerCase() === k.name.toLowerCase())) dropTag(k.name);
    run('INSERT INTO task_qty VALUES(?,?,?) ON CONFLICT(task_id,month) DO UPDATE SET qty=excluded.qty', tid, monthOf(now()), qty);
    const before = all('SELECT user_id FROM task_members WHERE task_id=?', tid).map(x => x.user_id);
    run('DELETE FROM task_members WHERE task_id=?', tid);
    for (const m of members) run('INSERT INTO task_members VALUES(?,?)', tid, m);
    return { id: tid, added: members.filter(m => !before.includes(m)), client: name, qty };
  });
}
function dropTag(name) {
  if (one('SELECT 1 FROM videos WHERE category=?', name)) run('UPDATE categories SET client_id=NULL WHERE name=?', name);
  else run('DELETE FROM categories WHERE name=?', name);
}
const tellTask = r => { if (r.added.length) notify(r.added, { task_id: r.id, title: r.client }, `New group, ${r.qty} videos a month`); };
route('POST', '/api/tasks', ({ user, body }) => { headOnly(user); const r = saveTask(body); tellTask(r); changed(); return { id: r.id }; });
route('PUT', '/api/tasks/:id', ({ user, p, body }) => { headOnly(user); const r = saveTask(body, taskOf(user, p[0])); tellTask(r); changed(); return {}; });
// Videos stay. The client's tags stay too, free to be used by another client.
route('DELETE', '/api/tasks/:id', ({ user, p }) => {
  headOnly(user); const t = taskOf(user, p[0]);
  tx(() => { run('DELETE FROM tasks WHERE id=?', t.id); if (!one('SELECT 1 FROM tasks WHERE client_id=?', t.client_id)) run('DELETE FROM clients WHERE id=?', t.client_id); });
  changed(); return {};
});

// which problems each editor gets, counting only notes that were really sent
route('GET', '/api/stats', ({ user }) => {
  headOnly(user);
  return all(`SELECT u.name AS bro, j.value AS tag, COUNT(*) AS n FROM notes n JOIN versions x ON x.id=n.version_id JOIN users u ON u.id=x.user_id, json_each(n.tags) j
    WHERE n.state NOT IN ('draft','cancelled') GROUP BY u.id, j.value`);
});

// media
const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.png': 'image/png', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const attach = name => `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;
async function sendFile(req, res, file, { download, cache = 'private, no-cache' } = {}) {
  let st; try { st = fs.statSync(file); } catch { fail(404, 'File not found'); }
  const h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
  if (download) h['Content-Disposition'] = attach(download);
  let start = 0, end = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    code = 206; h['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  h['Content-Length'] = st.size ? end - start + 1 : 0;
  res.writeHead(code, h);
  if (req.method === 'HEAD' || !st.size) return res.end();
  await pipeline(fs.createReadStream(file, { start, end }), res).catch(() => {}); // viewer seeking away is normal
}
route('GET', '/media/:id/:what', ({ user, p, req, res }) => {
  const x = one('SELECT * FROM versions WHERE id=?', Number(p[0])) || fail(404, 'Not found');
  const v = mine(user, x.video_id);
  need(x.submitted_at || v.assignee_id === user.id, 'Not found', 404);
  if (p[1] === 'play') return { file: x.play || fail(404, 'Not ready'), play: true };
  if (p[1] === 'thumb') return { file: x.thumb || fail(404, 'Not ready'), cache: 'private, max-age=86400' };
  if (p[1] === 'original' && user.role === 'head' && v.status === 'approved' && !v.got_at) {
    run('UPDATE videos SET got_at=? WHERE id=?', now(), v.id); log(v.id, user.id, 'Downloaded approved video'); changed();
  }
  if (p[1] === 'original') return { file: x.file || fail(404, 'Not found'), download: `${v.title.replace(/[\\/:*?"<>|]/g, '-')} V${x.n}${path.extname(x.file)}` };
  if (p[1] === 'script') {
    need(x.script_file, 'No script', 404);
    const inline = ['.txt', '.pdf'].includes(path.extname(x.script_file)) && !new URL(req.url, 'http://x').searchParams.has('dl');
    return { file: x.script_file, download: inline ? undefined : x.script_name };
  }
  fail(404, 'Not found');
});

/* ---------- server ---------- */
async function readJson(req) {
  let s = ''; req.setEncoding('utf8');
  for await (const c of req) { s += c; if (s.length > 1e6) fail(413, 'Too large'); }
  if (!s) return {};
  try { const b = JSON.parse(s); return b && typeof b === 'object' ? b : {}; } catch { fail(400, 'Bad request'); }
}
export default async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ${process.env.CTRL_GOOGLE || 'https://www.googleapis.com'}; object-src 'none'; frame-ancestors 'self'; base-uri 'none'`);
  try {
    if (/^\/(api|media)\//.test(url.pathname)) {
      const r = routes.map(r => r.method === req.method && [r, r.re.exec(url.pathname)]).find(x => x && x[1]);
      need(r, 'Not found', 404);
      const body = req.method === 'GET' || r[0].raw ? {} : await readJson(req);
      let user, mail = [];
      const work = () => {
        outbox = []; user = userOf(req);
        need(user || r[0].open, 'Login first', 401);
        // Other websites cannot send this header, so they cannot act as a signed-in user.
        if (req.method !== 'GET') need(req.headers['x-ctrl'] === '1', 'Bad request', 403);
        const go = () => r[0].fn({ req, res, url, user, body, p: r[1].slice(1) });
        if (r[0].free && CLOUD) return { later: go }; // talks to Drive, so it does not hold up the others
        const out = go(); mail = outbox; return out;
      };
      let out = CLOUD ? await cloud.run({ req, res, work, ...r[0] }) : await work();
      if (out?.later) out = await out.later();
      if (mail.length) { if (CLOUD) await cloud.later(sendOut(mail)); else sendOut(mail); }
      if (out?.goto) { res.writeHead(302, { Location: out.goto, 'Referrer-Policy': 'no-referrer' }); return res.end(); }
      if (out?.file) {
        if (!CLOUD) return await sendFile(req, res, filePath(out.file), out);
        return await cloud.sendDrive(req, res, out.file, { type: MIME[path.extname(out.file).toLowerCase()] || 'application/octet-stream', disposition: out.download && attach(out.download), cache: out.cache || 'private, no-cache', piece: 8 * 1024 ** 2 });
      }
      if (!res.headersSent && !res.writableEnded) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(out ?? {}));
      }
      return;
    }
    need(req.method === 'GET' || req.method === 'HEAD', 'Not found', 404);
    let rel; try { rel = decodeURIComponent(url.pathname); } catch { fail(400, 'Bad request'); }
    const f = path.join(PUBLIC, rel === '/' ? 'index.html' : rel);
    need(f.startsWith(PUBLIC + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile(), 'Not found', 404);
    await sendFile(req, res, f, { cache: rel.startsWith('/fonts/') ? 'max-age=31536000' : 'no-cache' });
  } catch (e) {
    if (!(e instanceof Fail) && e.code !== 'ERR_STREAM_PREMATURE_CLOSE' && e.code !== 'ECONNRESET') console.error(e);
    if (res.headersSent) return res.destroy();
    res.writeHead(e instanceof Fail ? e.code : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e instanceof Fail ? e.message : 'Something broke on the server' }));
  }
}
if (!process.env.VERCEL) {
  const server = http.createServer(handle);
  server.requestTimeout = 0; // big uploads on slow internet
  server.listen(PORT, () => console.log(`Ctrl is running on http://localhost:${PORT}`));
}
