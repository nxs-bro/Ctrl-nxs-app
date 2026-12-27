// For tests only: a small stand-in for Google that runs the real Code.gs with a Sheet and a Drive kept in memory.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

class Range {
  constructor(s, r, c, n, m) { Object.assign(this, { s, r, c, n, m }); if (r < 1 || c < 1 || n < 1 || m < 1 || r + n - 1 > s.maxR || c + m - 1 > s.maxC) throw new Error(`Range outside the sheet: ${s.name} ${r},${c} ${n}x${m} of ${s.maxR}x${s.maxC}`); }
  setNumberFormat() { return this; } setFontWeight() { return this; }
  setValues(v) {
    if (v.length !== this.n || v.some(r => r.length !== this.m)) throw new Error('Wrong size');
    v.forEach((row, i) => row.forEach((x, j) => { if (/^=/.test(x)) throw new Error('A formula was written'); (this.s.d[this.r - 1 + i] ??= [])[this.c - 1 + j] = x === null || x === undefined ? '' : String(x); }));
    return this;
  }
  getDisplayValues() { return Array.from({ length: this.n }, (_, i) => Array.from({ length: this.m }, (_, j) => this.s.d[this.r - 1 + i]?.[this.c - 1 + j] ?? '')); }
  clearContent() { for (let i = 0; i < this.n; i++) for (let j = 0; j < this.m; j++) if (this.s.d[this.r - 1 + i]) this.s.d[this.r - 1 + i][this.c - 1 + j] = ''; return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.d = []; this.maxR = 1000; this.maxC = 26; }
  getName() { return this.name; }
  getLastRow() { for (let i = this.d.length; i--;) if (this.d[i]?.some(x => x)) return i + 1; return 0; }
  getLastColumn() { return Math.max(0, ...this.d.map(r => { for (let i = r?.length || 0; i--;) if (r[i]) return i + 1; return 0; })); }
  getMaxRows() { return this.maxR; } getMaxColumns() { return this.maxC; }
  insertRowsAfter(_, n) { this.maxR += n; } insertColumnsAfter(_, n) { this.maxC += n; }
  getRange(r, c, n = 1, m = 1) { return new Range(this, r, c, n, m); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  deleteRows(r, n) { if (n >= this.maxR - 1) throw new Error('Cannot delete all rows'); this.d.splice(r - 1, n); this.maxR -= n; }
  setFrozenRows() {} hideSheet() {} clearContents() { this.d = []; }
}

export function startFake(port, file = path.join(import.meta.dirname, 'Code.gs')) {
  const base = `http://127.0.0.1:${port}`, props = {}, sheets = [], nodes = new Map(), sessions = new Map(), answers = new Map(), log = [];
  const newId = () => `F${crypto.randomBytes(12).toString('base64url')}`;
  const iter = l => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const node = n => ({ getId: () => n.id, getName: () => n.name, setName(x) { n.name = x; }, isTrashed: () => !!n.trashed, setTrashed(x) { n.trashed = x; }, getDateCreated: () => new Date(n.at),
    getParents: () => iter([nodes.get(n.parent)].filter(Boolean).map(node)), moveTo(f) { n.parent = f.getId(); }, createFolder: x => node(add({ name: x, parent: n.id, folder: true })),
    getFiles: () => iter([...nodes.values()].filter(x => x.parent === n.id && !x.folder && !x.trashed).map(node)) });
  const add = n => { n.id = newId(); n.at = Date.now(); nodes.set(n.id, n); return n; };
  const byId = (id, folder) => { const n = nodes.get(id); if (!n || !!n.folder !== folder) throw new Error('Not found'); return node(n); };
  const ss = { getId: () => 'SHEET', getSheets: () => sheets, getSheetByName: n => sheets.find(s => s.name === n) || null, insertSheet(n, i) { const s = new Sheet(n); sheets.splice(i, 0, s); return s; } };
  const lock = { waitLock() {}, tryLock: () => true, releaseLock() {} }, trigger = new Proxy({}, { get: (_, k) => () => k === 'create' ? {} : trigger });
  const box = vm.createContext({ console: { log: x => log.push(x), error: (...a) => console.error('Apps Script:', ...a) }, JSON, Date,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty(k, v) { props[k] = String(v); }, deleteProperty(k) { delete props[k]; } }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, flush() {} }, LockService: { getScriptLock: () => lock, getUserLock: () => lock },
    DriveApp: { createFolder: n => node(add({ name: n, folder: true })), getFolderById: id => byId(id, true), getFileById: id => byId(id, false) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => trigger, getOAuthToken: () => 'TOKEN' }, Utilities: { getUuid: () => crypto.randomUUID() },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ t, setMimeType() { return this; } }) } });
  vm.runInContext(fs.readFileSync(file, 'utf8'), box);
  vm.runInContext('setup()', box);

  const read = async req => { const l = []; for await (const c of req) l.push(c); return Buffer.concat(l); };
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, base), body = await read(req), json = (c, o, h = {}) => { res.writeHead(c, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    if (url.pathname === '/exec' && req.method === 'POST') { // like Google: the answer waits at another address
      box.__e = { postData: { contents: body.toString() } }; const id = newId();
      answers.set(id, vm.runInContext('doPost(__e)', box).t); setTimeout(() => { res.writeHead(302, { Location: `${base}/answer/${id}` }); res.end(); }, api.delay); return;
    }
    if (url.pathname.startsWith('/answer/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(answers.get(url.pathname.slice(8))); }
    if (url.pathname.startsWith('/session/')) {
      const s = sessions.get(url.pathname.slice(9)), cors = { 'Access-Control-Allow-Origin': s?.origin || 'null', 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': 'content-range' };
      if (req.method === 'OPTIONS') { res.writeHead(200, cors); return res.end(); }
      if (!s) return json(404, {}, cors);
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(req.headers['content-range'] || '');
      if (m && Number(m[1]) === s.data.length) s.data = Buffer.concat([s.data, body]);
      if (s.data.length === s.size) { s.file ??= add({ name: s.name, parent: s.parent, data: s.data }); return json(200, { id: s.file.id, size: String(s.size) }, cors); }
      res.writeHead(308, { ...cors, ...(s.data.length ? { Range: `bytes=0-${s.data.length - 1}` } : {}) }); return res.end();
    }
    if (req.headers.authorization !== 'Bearer TOKEN') return json(401, {});
    if (url.pathname === '/upload/drive/v3/files') {
      if (url.searchParams.get('uploadType') === 'resumable') {
        const b = JSON.parse(body), id = newId(); sessions.set(id, { name: b.name, parent: b.parents[0], size: Number(req.headers['x-upload-content-length']), origin: req.headers.origin, data: Buffer.alloc(0) });
        res.writeHead(200, { Location: `${base}/session/${id}` }); return res.end();
      }
      const from = body.indexOf('image/jpeg\r\n\r\n') + 14; return json(200, { id: add({ name: 'picture.jpg', parent: JSON.parse(body.toString('latin1').split('\r\n')[3]).parents[0], data: body.subarray(from, body.lastIndexOf('\r\n--')) }).id });
    }
    const f = nodes.get(/^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1]); if (!f || f.trashed || !f.data) return json(404, {});
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''); let a = 0, z = f.data.length - 1;
    if (m) { a = Number(m[1]); if (m[2]) z = Math.min(z, Number(m[2])); if (a > z) return json(416, {}); }
    res.writeHead(m ? 206 : 200, { 'Content-Length': z - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${z}/${f.data.length}` } : {}) }); res.end(f.data.subarray(a, z + 1));
  });
  srv.listen(port);
  const api = { delay: 0, url: `${base}/exec`, base, secret: props.secret, sheets, nodes, props, tab: n => ss.getSheetByName(n), call: n => vm.runInContext(`${n}()`, box), stop: () => srv.close(),
    // a row typed in by hand
    type(tab, row) { const s = ss.getSheetByName(tab), h = s.d[0]; s.d[s.getLastRow()] = h.map(c => row[c] ?? ''); this.call('sheetEdited'); },
    tree: () => [...nodes.values()].filter(n => !n.folder && !n.trashed).map(n => `${nodes.get(n.parent)?.name}/${n.name}`).sort() };
  return api;
}
// npm run try:online : online mode on http://localhost:3102 with the example logins; everything is forgotten at the end
if (process.argv[1] === import.meta.filename) {
  const g = startFake(3103), root = path.join(import.meta.dirname, '..');
  for (const u of JSON.parse(fs.readFileSync(path.join(root, 'starter-users.example.json')))) g.type('users', u);
  setInterval(() => g.call('runJobs'), 5000);
  Object.assign(process.env, { CTRL_SHEET_URL: g.url, CTRL_SECRET: g.secret, CTRL_GOOGLE: g.base, PORT: '3102' });
  await import('../server.js');
}
