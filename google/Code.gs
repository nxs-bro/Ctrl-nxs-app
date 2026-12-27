// Ctrl: Google Sheet = database, Google Drive = files.
// Run setup() once, then deploy as a web app (Execute as: Me, Who has access: Anyone).
// Every request must carry the secret that setup() prints, so only the Ctrl server can use this.

const USER_COLS = ['id', 'name', 'phone', 'pin', 'role', 'active', 'fails', 'locked_until', 'created_at'];
const HIDDEN = ['sessions', 'push', 'settings', '_jobs'];

function setup() {
  const p = PropertiesService.getScriptProperties(), ss = SpreadsheetApp.getActiveSpreadsheet();
  p.setProperty('sheet', ss.getId());
  if (!p.getProperty('secret')) p.setProperty('secret', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  if (!p.getProperty('rev')) p.setProperty('rev', '1');
  folder_('uploads', 'Uploading');
  if (!ss.getSheetByName('users')) tab_(ss, 'users', USER_COLS);
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sheetEdited').forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger('runJobs').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('clearOldUploads').timeBased().everyDays(1).atHour(3).create();
  console.log('CTRL_SECRET = ' + p.getProperty('secret'));
}

function doPost(e) {
  let out;
  try {
    const b = JSON.parse(e.postData.contents), secret = PropertiesService.getScriptProperties().getProperty('secret');
    if (!secret || b.secret !== secret) out = { error: 'Wrong secret' };
    else if (b.op === 'load') out = load_(b);
    else if (b.op === 'commit') out = commit_(b);
    else if (b.op === 'token') out = { token: ScriptApp.getOAuthToken(), uploads: folder_('uploads', 'Uploading').getId() };
    else out = { error: 'Unknown request' };
  } catch (x) { console.error(x); out = { error: String(x && x.message || x) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('Ctrl is connected'); }

/* ---------- database ---------- */
const book_ = () => SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('sheet'));
const rev_ = () => Number(PropertiesService.getScriptProperties().getProperty('rev') || 1);
const setRev_ = n => PropertiesService.getScriptProperties().setProperty('rev', String(n));
function locked_(fn) {
  const l = LockService.getScriptLock(); l.waitLock(25000);
  try { return fn(); } finally { l.releaseLock(); }
}
// Someone changed the Sheet by hand: the app must read it again.
function sheetEdited() { locked_(() => setRev_(rev_() + 1)); }

function load_(b) {
  if (b.rev === rev_()) return { same: true, rev: b.rev };
  return locked_(() => ({ rev: rev_(), tables: readAll_(book_()) }));
}
function readAll_(ss) {
  const out = {};
  ss.getSheets().forEach(s => {
    const name = s.getName();
    if (name === 'Overview' || name.charAt(0) === '_' || !s.getLastRow() || !s.getLastColumn()) return;
    const v = s.getDataRange().getDisplayValues();
    out[name] = { cols: v[0], rows: v.slice(1).filter(r => r.some(c => c !== '')) };
  });
  return out;
}
// Saves only if nobody else saved since the app last read (base). Otherwise the app gets the new data and tries again.
function commit_(b) {
  return locked_(() => {
    const ss = book_(), rev = rev_();
    if (b.base !== rev) return { conflict: true, rev: rev, tables: readAll_(ss) };
    // The number moves first: if saving stops half way, every server reads the Sheet again.
    setRev_(rev + 1);
    b.tables.forEach(t => save_(ss, t));
    if (b.overview) overview_(ss, b.overview);
    if (b.jobs && b.jobs.length) {
      const s = tab_(ss, '_jobs', ['job']);
      s.getRange(s.getLastRow() + 1, 1, b.jobs.length, 1).setNumberFormat('@').setValues(b.jobs.map(j => [JSON.stringify(j)]));
      PropertiesService.getScriptProperties().setProperty('jobs', '1');
    }
    SpreadsheetApp.flush();
    return { rev: rev + 1 };
  });
}
function tab_(ss, name, cols) {
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name, ss.getSheets().length);
    s.getRange(1, 1, s.getMaxRows(), Math.max(cols.length, s.getMaxColumns())).setNumberFormat('@'); // plain text, so phone numbers and times stay as they are
    s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    s.setFrozenRows(1);
    if (HIDDEN.indexOf(name) >= 0) s.hideSheet();
  }
  return s;
}
function grow_(s, rows, cols) {
  if (rows > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), rows - s.getMaxRows());
  if (cols > s.getMaxColumns()) s.insertColumnsAfter(s.getMaxColumns(), cols - s.getMaxColumns());
}
// t: { name, cols, pk: [column names], put: [rows], del: [keys] }
function save_(ss, t) {
  const s = tab_(ss, t.name, t.cols), data = s.getDataRange().getDisplayValues(), head = data[0].slice();
  while (head.length && head[head.length - 1] === '') head.pop();
  const before = head.length;
  t.cols.forEach(c => { if (head.indexOf(c) < 0) head.push(c); });
  if (head.length > before) { grow_(s, 1, head.length); s.getRange(1, 1, 1, head.length).setValues([head]); }
  const rows = data.slice(1).map(r => head.map((h, i) => r[i] === undefined ? '' : r[i]));
  const pk = t.pk.map(c => head.indexOf(c)), keyOf = r => pk.map(i => r[i]).join('\u0001');
  const at = {}; rows.forEach((r, i) => { at[keyOf(r)] = i; });
  const gone = {}; (t.del || []).forEach(k => { gone[k] = true; });
  const touched = [];
  (t.put || []).forEach(p => {
    const byName = {}; t.cols.forEach((c, i) => { byName[c] = p[i]; });
    const key = t.pk.map(c => byName[c]).join('\u0001'), i = at[key];
    const row = head.map((h, x) => byName[h] === undefined ? (i === undefined ? '' : rows[i][x]) : byName[h]);
    if (i === undefined) { at[key] = rows.length; touched.push(rows.length); rows.push(row); } else { touched.push(i); rows[i] = row; }
  });
  const write = (from, list) => { if (!list.length) return; grow_(s, from + 1 + list.length, head.length); s.getRange(from + 2, 1, list.length, head.length).setNumberFormat('@').setValues(list); };
  if (t.del && t.del.length) {
    const keep = rows.filter(r => !gone[keyOf(r)]), old = data.length - 1;
    write(0, keep);
    if (old > keep.length) s.getRange(keep.length + 2, 1, old - keep.length, s.getMaxColumns()).clearContent();
  } else {
    // neighbouring rows are written together
    touched.sort((a, b) => a - b);
    for (let i = 0; i < touched.length;) { let j = i; while (j + 1 < touched.length && touched[j + 1] <= touched[j] + 1) j++; write(touched[i], rows.slice(touched[i], touched[j] + 1)); i = j + 1; }
  }
}
// An easy page to read. It is written by the app; changes made here are not used.
function overview_(ss, rows) {
  let s = ss.getSheetByName('Overview');
  if (!s) { s = ss.insertSheet('Overview', 0); s.setFrozenRows(1); }
  s.clearContents(); grow_(s, rows.length, rows[0].length);
  s.getRange(1, 1, rows.length, rows[0].length).setNumberFormat('@').setValues(rows);
  s.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
}

/* ---------- Drive ---------- */
// Ctrl / <client> / files. A folder is remembered by its key, so renaming a client renames its folder.
function folder_(key, name) {
  const p = PropertiesService.getScriptProperties(), get = k => { const id = p.getProperty(k); if (!id) return null; try { const f = DriveApp.getFolderById(id); return f.isTrashed() ? null : f; } catch (x) { return null; } };
  let root = get('folder_root');
  if (!root) { root = DriveApp.createFolder('Ctrl'); p.setProperty('folder_root', root.getId()); }
  let f = get('folder_' + key);
  if (!f) { f = root.createFolder(name); p.setProperty('folder_' + key, f.getId()); }
  else if (f.getName() !== name) f.setName(name);
  return f;
}
// Moving, renaming and deleting files, a minute later at most.
function runJobs() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('jobs') !== '1') return;
  const l = LockService.getUserLock(); if (!l.tryLock(1000)) return;
  try {
    const s = book_().getSheetByName('_jobs'), n = s ? Math.min(60, s.getLastRow() - 1) : 0, again = [];
    if (n > 0) s.getRange(2, 1, n, 1).getDisplayValues().forEach(r => {
      let j; try { j = JSON.parse(r[0]); } catch (x) { return; }
      try { job_(j); } catch (x) {
        console.error(r[0], x); j.tries = (j.tries || 0) + 1;
        if (j.tries < 5) again.push([JSON.stringify(j)]);
      }
    });
    locked_(() => {
      if (n > 0) {
        if (again.length) { const at = s.getLastRow() + 1; grow_(s, at + again.length, 1); s.getRange(at, 1, again.length, 1).setNumberFormat('@').setValues(again); }
        if (s.getMaxRows() <= n + 1) s.insertRowsAfter(s.getMaxRows(), 1);
        s.deleteRows(2, n); SpreadsheetApp.flush();
      }
      if (!s || s.getLastRow() < 2) p.deleteProperty('jobs');
    });
  } finally { l.releaseLock(); }
}
function job_(j) {
  if (j.folder && !j.id) { folder_(j.folder, j.folderName); return; }
  let f; try { f = DriveApp.getFileById(j.id); } catch (x) { if (j.trash) return; throw x; }
  if (j.trash) { f.setTrashed(true); return; } // stays 30 days in the Drive bin
  if (f.getName() !== j.name) f.setName(j.name);
  const to = folder_(j.folder, j.folderName), ps = f.getParents();
  if (!(ps.hasNext() && ps.next().getId() === to.getId())) f.moveTo(to);
}
// Files that were uploaded but never used.
function clearOldUploads() {
  const it = folder_('uploads', 'Uploading').getFiles(), old = Date.now() - 2 * 864e5;
  while (it.hasNext()) { const f = it.next(); if (f.getDateCreated().getTime() < old) f.setTrashed(true); }
}
