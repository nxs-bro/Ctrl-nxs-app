// Online mode: the database lives in a Google Sheet and the files in Google Drive.
// The app works on an in-memory SQLite copy, and the changed rows are saved to the Sheet;
// if someone else saved first, the copy is read again and the request runs again.
import crypto from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const SHEET = process.env.CTRL_SHEET_URL, SECRET = process.env.CTRL_SECRET || '';
const GOOGLE = process.env.CTRL_GOOGLE || 'https://www.googleapis.com';
const FRESH = Number(process.env.CTRL_FRESH || 60000); // how old the copy may be when it answers; open pages check the Sheet much more often
const TABLES = ['users', 'sessions', 'clients', 'categories', 'videos', 'versions', 'downloads', 'notes', 'chat', 'chat_marks', 'chat_seen', 'chat_final', 'saved', 'tasks', 'task_members', 'task_qty', 'history', 'notifications', 'online', 'push', 'settings'];
export const CLOUD = !!SHEET;

export function connect({ db, Fail, seed, fixUser }) {
  const fail = (code, msg) => { throw new Fail(code, msg); };
  if (SECRET.length < 20) throw new Error('CTRL_SECRET is missing');

  async function call(op, data) {
    let r;
    try { r = await fetch(SHEET, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...data, op, secret: SECRET }), signal: AbortSignal.timeout(60000) }); }
    catch (e) { console.error('Sheet:', e.message); fail(503, 'Google Sheet did not answer. Try again'); }
    const t = await r.text(); let d;
    try { d = JSON.parse(t); } catch { console.error('Sheet:', r.status, t.slice(0, 200)); fail(503, 'Google Sheet did not answer. Try again'); }
    if (d.error) { console.error('Sheet:', d.error); fail(503, 'Google Sheet did not answer. Try again'); }
    return d;
  }

  /* ---------- the copy ---------- */
  const info = Object.fromEntries(TABLES.map(t => {
    const c = db.prepare(`SELECT name, type, "notnull" AS nn, pk FROM pragma_table_info('${t}')`).all();
    return [t, { cols: c.map(x => x.name), defs: c, pk: c.filter(x => x.pk).sort((a, b) => a.pk - b.pk).map(x => x.name) }];
  }));
  // Text that starts like a formula must stay text in the Sheet.
  const enc = v => v === null || v === undefined ? '' : /^[=+'\\]/.test(String(v)) ? `\\${v}` : String(v);
  const dec = s => s.startsWith('\\') ? s.slice(1) : s;
  const keyOf = (t, row) => info[t].pk.map(c => enc(row[c])).join('\u0001');
  const rowsOf = t => new Map(db.prepare(`SELECT * FROM ${t}`).all().map(r => [keyOf(t, r), info[t].cols.map(c => enc(r[c]))]));

  let rev = -1, at = 0, saved = {}, savedFiles = new Map(), savedFolders = new Map(), mark = 0;
  const writes = () => db.prepare('SELECT total_changes() AS n').get().n;

  function load(d) {
    db.exec('PRAGMA foreign_keys = OFF; BEGIN');
    const fixed = [];
    try {
      for (const t of TABLES) db.exec(`DELETE FROM ${t}`);
      for (const t of TABLES) {
        const src = d.tables[t]; if (!src) continue;
        const { cols, defs } = info[t], ins = db.prepare(`INSERT INTO ${t}(${cols.join()}) VALUES(${cols.map(() => '?').join()})`);
        let top = t === 'users' ? Math.max(0, ...src.rows.map(r => Number(r[src.cols.indexOf('id')]) || 0)) : 0;
        for (const r of src.rows) {
          const o = {};
          defs.forEach(c => { const i = src.cols.indexOf(c.name), s = i < 0 ? '' : dec(String(r[i] ?? '')); o[c.name] = s === '' && !(c.nn && c.type === 'TEXT') ? null : s; });
          // People can be added in the Sheet by hand: name, phone, 4-digit PIN and role are enough.
          if (t === 'users') { const was = enc(o.id); if (fixUser(o, () => ++top)) fixed.push([was, enc(o.id)]); }
          for (const c of defs) if (o[c.name] === null && c.nn && c.name !== 'id') o[c.name] = c.type === 'TEXT' ? '' : 0;
          // A row that cannot be read is skipped here and left alone in the Sheet.
          try { ins.run(...cols.map(c => o[c])); } catch (e) { console.error(`Sheet row skipped in ${t}: ${e.message}`); }
        }
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); rev = -1; throw e; }
    finally { db.exec('PRAGMA foreign_keys = ON'); }
    saved = Object.fromEntries(TABLES.map(t => [t, rowsOf(t)])); savedFiles = files(); savedFolders = folders();
    for (const [was, id] of fixed) { saved.users.delete(id); saved.users.set(was, null); }
    rev = d.rev; at = Date.now(); mark = fixed.length ? -1 : writes();
    seed();
  }

  /* ---------- where each file belongs in Drive ---------- */
  const clean = s => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim() || 'Untitled';
  const idOf = f => path.parse(f).name;
  function folders() { return new Map(db.prepare('SELECT id, name FROM clients').all().map(c => [`c${c.id}`, clean(c.name)])); }
  function files() {
    const m = new Map(), put = (f, folder, folderName, name) => { if (f && !m.has(idOf(f))) m.set(idOf(f), JSON.stringify({ folder, folderName, name: clean(name) + path.extname(f) })); };
    // Saved files have their own folder, because they outlive the project they came from.
    for (const x of db.prepare('SELECT file, text FROM saved WHERE file IS NOT NULL').all()) put(x.file, 'saved', 'Saved', x.text);
    for (const v of db.prepare(`SELECT v.id, v.title, v.raw_file, c.id AS cid, c.name AS client FROM videos v LEFT JOIN categories k ON k.name=v.category LEFT JOIN clients c ON c.id=k.client_id`).all()) {
      const to = v.cid ? [`c${v.cid}`, clean(v.client)] : ['none', 'No client'];
      put(v.raw_file, ...to, `${v.title} raw`);
      for (const x of db.prepare('SELECT * FROM versions WHERE video_id=? ORDER BY n').all(v.id)) {
        put(x.file, ...to, `${v.title} V${x.n}`); put(x.script_file, ...to, `${v.title} V${x.n} script`); put(x.thumb, 'pictures', 'Pictures', `${v.title} V${x.n}`);
      }
      for (const t of ['chat', 'chat_final']) for (const x of db.prepare(`SELECT file, text FROM ${t} WHERE video_id=? AND file IS NOT NULL`).all(v.id)) put(x.file, ...to, `${v.title} chat, ${x.text}`.slice(0, 150));
    }
    return m;
  }
  const STATUS = { raw: 'Not taken', editing: 'Editing', review: 'In review', changes: 'Changes', approved: 'Approved', posted: 'On Instagram' };
  const date = t => t ? new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  const overview = () => [['Video', 'Client', 'Category', 'Employee', 'Status', 'Version', 'Deadline', 'Approved on', 'Instagram link'],
    ...db.prepare(`SELECT v.*, u.name AS bro, c.name AS client, (SELECT MAX(n) FROM versions x WHERE x.video_id=v.id AND x.submitted_at IS NOT NULL) AS n
      FROM videos v LEFT JOIN users u ON u.id=v.assignee_id LEFT JOIN categories k ON k.name=v.category LEFT JOIN clients c ON c.id=k.client_id WHERE v.hidden=0 ORDER BY v.updated_at DESC`).all()
      .map(v => [v.title, v.client, v.category, v.bro, STATUS[v.status], v.n && `V${v.n}`, v.deadline, date(v.approved_at), v.insta_link].map(enc))];

  function changes() {
    if (writes() === mark) return null;
    const tables = [], next = {};
    for (const t of TABLES) {
      const old = saved[t], cur = next[t] = rowsOf(t), put = [], del = [];
      for (const [k, r] of cur) { const o = old.get(k); if (!o || o.some((x, i) => x !== r[i])) put.push(r); }
      for (const k of old.keys()) if (!cur.has(k)) del.push(k);
      if (put.length || del.length) tables.push({ name: t, cols: info[t].cols, pk: info[t].pk, put, del });
    }
    if (!tables.length) { mark = writes(); return null; }
    const f = files(), d = folders(), jobs = [];
    for (const [k, name] of d) if (savedFolders.get(k) !== name) jobs.push({ folder: k, folderName: name });
    for (const [id, x] of f) if (savedFiles.get(id) !== x) jobs.push({ id, ...JSON.parse(x) });
    for (const id of savedFiles.keys()) if (!f.has(id)) jobs.push({ id, trash: true });
    return { send: { tables, jobs, overview: tables.some(t => ['users', 'clients', 'categories', 'videos', 'versions'].includes(t.name)) ? overview() : undefined }, next, f, d };
  }

  /* ---------- requests ----------
     The Sheet needs seconds, so nobody waits for it without a reason:
     - reading is answered from the copy;
     - a change goes into the copy at once, and everything that came in meanwhile is saved in one trip.
       The person who made the change gets the answer when it is really in the Sheet. */
  let queue = [], broken = false, lazyAt = 0, beating = false;
  const dirty = () => broken || writes() !== mark;
  let line = Promise.resolve();
  const lock = fn => { const r = line.then(fn); line = r.catch(() => {}); return r; }; // one trip to the Sheet at a time

  function apply(e) {
    const n = writes(); e.err = null;
    try { e.out = e.work(); } catch (x) { e.err = x; if (!(x instanceof Fail)) { e.bad = true; if (writes() !== n) broken = true; } }
    e.wrote = writes() !== n;
  }
  // After reading new data, everything that is not saved yet is done again on top of it.
  function replay() { for (const e of queue) apply(e); const bad = queue.filter(e => e.bad); queue = queue.filter(e => !e.bad); bad.forEach(e => e.no?.(e.err)); }
  const drop = x => { rev = -1; broken = false; lazyAt = 0; queue.splice(0).forEach(e => e.no?.(x)); };
  async function reset() { const d = await call('load', { rev: -1 }); broken = false; load(d); replay(); }

  async function flush() {
    if (rev < 0) return;
    try {
      for (let clash = 0; ;) {
        if (broken) await reset();
        const c = changes(); if (!c) break;
        if (clash > 6) fail(503, 'Someone else is saving. Try again');
        const n = writes(), count = queue.length, t = Date.now(), r = await call('commit', { base: rev, ...c.send });
        if (r.conflict) { clash++; load(r); replay(); continue; }
        rev = r.rev; at = t; saved = c.next; savedFiles = c.f; savedFolders = c.d; mark = n; clash = 0;
        queue.splice(0, count).forEach(e => e.ok?.());
      }
      lazyAt = 0; queue.splice(0).forEach(e => e.ok?.());
    } catch (x) { if (!(x instanceof Fail)) console.error(x); drop(x); }
  }
  async function sync() {
    const t = Date.now();
    try {
      if (broken) await reset();
      else { const d = await call('load', { rev }); if (!d.same) { load(d); replay(); } }
      at = t;
    } catch (x) { if (rev < 0) drop(x); throw x; }
    if (dirty()) await flush(); // a PIN typed by hand is hidden at once
  }
  // Work that nobody waits for. Vercel keeps the server awake for it.
  function later(p) {
    p = p.catch(x => { if (!(x instanceof Fail)) console.error(x); });
    const keep = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil;
    if (keep) keep(p); else if (process.env.VERCEL) return p;
  }

  // soft: chat and the like; others may see it a moment before it is saved. lazy: saved together with the next change.
  async function run({ req, res, work, soft = false, lazy = false, beat = false }) {
    const read = req.method === 'GET', start = Date.now(), min = Number(/(?:^|;\s*)ctrl_rev=(\d+)/.exec(req.headers.cookie || '')?.[1] || 0), e = { work, soft };
    const old = () => rev < 0 || broken || (at < start && (at <= start - FRESH || rev < min));
    for (let i = 0; ; i++) {
      if (old()) await lock(() => old() && sync());
      else if (read && !soft && i < 4 && queue.some(x => !x.soft)) await lock(flush);
      else break;
      if (i > 6) fail(503, 'Google Sheet did not answer. Try again');
    }
    apply(e);
    // Before refusing a login, read the whole Sheet: Google does not always report an edit made by hand.
    if (e.err?.code === 401 && /^\/api\/login\b/.test(req.url)) { broken = true; await lock(() => broken && sync()); apply(e); }
    // Another server may have saved a moment ago, so look again before saying no.
    else if (e.err && !e.bad && !e.wrote && (!read || [401, 403, 404].includes(e.err.code))) { const was = rev; await lock(sync); if (rev !== was) apply(e); }
    const answer = () => {
      if (rev > min && !e.out?.file) res.setHeader('Set-Cookie', [...[res.getHeader('Set-Cookie') || []].flat(), `ctrl_rev=${rev}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`]);
      if (e.err) throw e.err;
      return e.out;
    };
    if (e.bad) throw e.err;
    if (lazy && FRESH) { if (e.wrote) { e.soft = true; queue.push(e); lazyAt ||= Date.now(); } }
    else if (read ? e.wrote : dirty()) await new Promise((ok, no) => { Object.assign(e, { ok, no }); queue.push(e); lock(flush); });
    if (beat && FRESH && !beating && (lazyAt ? Date.now() - lazyAt > 10000 : Date.now() - at > Math.min(6000, FRESH))) {
      beating = true; await later(lock(() => lazyAt ? flush() : sync()).finally(() => { beating = false; }));
    }
    return answer();
  }

  /* ---------- Drive ---------- */
  let key = null;
  async function token(again) { if (again || !key || Date.now() - key.at > 20 * 60e3) key = { ...await call('token'), at: Date.now() }; return key; }
  async function drive(url, opts = {}) {
    for (let i = 0; ; i++) {
      const k = await token(i > 0);
      const r = await fetch(url, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${k.token}` } });
      if (r.status === 401 && i === 0) { await r.body?.cancel(); continue; }
      return r;
    }
  }
  // An upload ticket is signed, so nobody can hand in a file that did not come through here.
  const sign = s => crypto.createHmac('sha256', SECRET).update(`upload.${s}`).digest('base64url');
  const seal = o => { const s = Buffer.from(JSON.stringify(o)).toString('base64url'); return `${s}.${sign(s)}`; };
  function open(id, user) {
    const [s, g] = String(id ?? '').split('.'), good = sign(s || '');
    if (!g || g.length !== good.length || !crypto.timingSafeEqual(Buffer.from(g), Buffer.from(good))) fail(400, 'Upload the file again');
    const o = JSON.parse(Buffer.from(s, 'base64url'));
    if (o.uid !== user.id || o.end < Date.now()) fail(400, 'Upload the file again');
    return o;
  }
  async function startUpload(user, { name, size, type, origin }) {
    const r = await drive(`${GOOGLE}/upload/drive/v3/files?uploadType=resumable&fields=id,size`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(size), Origin: origin },
      body: JSON.stringify({ name, parents: [(await token()).uploads] }) });
    const url = r.headers.get('location');
    if (!r.ok || !url) { console.error('Drive:', r.status, (await r.text()).slice(0, 300)); fail(503, r.status === 403 ? 'Google Drive refused the file. It may be full' : 'Google Drive did not answer. Try again'); }
    return { id: seal({ url, name, size, uid: user.id, end: Date.now() + 2 * 864e5 }), url };
  }
  async function uploadAt(o) {
    const r = await fetch(o.url, { method: 'PUT', headers: { 'Content-Range': `bytes */${o.size}` }, redirect: 'manual' });
    if (r.status === 308) { await r.body?.cancel(); return { at: Number(/-(\d+)$/.exec(r.headers.get('range') || '')?.[1] ?? -1) + 1 }; }
    if (!r.ok) { await r.body?.cancel(); fail(400, 'Upload the file again'); }
    return { at: o.size, file: await r.json() };
  }
  // Checks with Drive that the whole file arrived, and keeps the picture the browser made from the video.
  async function finishUpload(user, id, look) {
    const o = open(id, user), { file } = await uploadAt(o);
    if (!file?.id || (file.size !== undefined && Number(file.size) !== o.size)) fail(400, 'Upload is not finished');
    const done = { file: file.id, name: o.name, size: o.size, uid: o.uid, end: o.end };
    if (look) {
      const pic = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(look.thumb || '')?.[1];
      if (pic) {
        const line_ = 'ctrl-picture', body = Buffer.concat([Buffer.from(`--${line_}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'picture.jpg', parents: [(await token()).uploads] })}\r\n--${line_}\r\nContent-Type: image/jpeg\r\n\r\n`), Buffer.from(pic, 'base64'), Buffer.from(`\r\n--${line_}--`)]);
        const r = await drive(`${GOOGLE}/upload/drive/v3/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${line_}` }, body });
        if (r.ok) done.thumb = `${(await r.json()).id}.jpg`; else await r.body?.cancel();
      }
      Object.assign(done, { kind: look.kind === 'audio' ? 'audio' : 'video', duration: Math.max(0, Number(look.duration) || 0), fps: Math.min(240, Math.max(1, Number(look.fps) || 25)) });
    }
    return { id: seal(done) };
  }
  // Files stay private in Drive; every byte passes through the login check here.
  async function sendDrive(req, res, f, { type, disposition, cache, piece }) {
    let range = /^bytes=\d*-\d*$/.test(req.headers.range || '') ? req.headers.range : undefined;
    const m = /^bytes=(\d+)-(\d*)$/.exec(range || '');
    // Videos go in pieces, so no request runs longer than the host allows.
    if (piece && m) range = `bytes=${m[1]}-${Math.min(m[2] ? Number(m[2]) : Infinity, Number(m[1]) + piece - 1)}`;
    const r = await drive(`${GOOGLE}/drive/v3/files/${idOf(f)}?alt=media`, { headers: range ? { Range: range } : {} });
    if (![200, 206].includes(r.status)) {
      console.error('Drive:', r.status, (await r.text()).slice(0, 200));
      if (r.status === 416) { res.writeHead(416); return res.end(); }
      fail(r.status === 404 ? 404 : 503, r.status === 404 ? 'File not found' : 'Google Drive did not answer. Try again');
    }
    const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
    for (const k of ['content-length', 'content-range']) if (r.headers.get(k)) h[k] = r.headers.get(k);
    if (disposition) h['Content-Disposition'] = disposition;
    res.writeHead(r.status, h);
    await pipeline(Readable.fromWeb(r.body), res).catch(() => {});
  }
  return { run, later, get rev() { return dirty() ? `${rev}+${writes()}` : rev; }, open, startUpload, uploadAt, finishUpload, sendDrive, saveLater: () => lock(flush) };
}
