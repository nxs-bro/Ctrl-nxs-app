// Full loop against a throwaway database: node test.js
// The same loop in online mode, with a stand-in for Google: node test.js online
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
import { startFake } from './google/fake.js';
const ON = process.argv[2] === 'online', PORT = ON ? 3197 : 3199;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctrl-')), B = `http://127.0.0.1:${PORT}`, G = ON ? startFake(3198) : null, B2 = 'http://127.0.0.1:3196';
const START = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'starter-users.example.json')));
const boot = (port, fresh = 0) => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: import.meta.dirname, stdio: 'inherit',
  env: { ...process.env, PORT: port, CTRL_DATA: path.join(dir, 'd'), CTRL_STARTER: path.join(import.meta.dirname, 'starter-users.example.json'), ...(ON ? { CTRL_SHEET_URL: G.url, CTRL_SECRET: G.secret, CTRL_GOOGLE: G.base, CTRL_FRESH: fresh } : {}) } });
if (ON) for (const u of START) G.type('users', { ...u, phone: '+91 ' + u.phone, role: u.role === 'head' ? 'Manager' : 'Employee' }); // typed into the Sheet by hand
const srv = boot(PORT), srv2 = ON ? boot(3196) : null;
const as = () => { const j = {}; let turn = 0; return async (m, u, b, want = 200) => {
  // online, requests go to two servers in turn, as they would on Vercel
  const c = Object.entries(j).map(e => e.join('=')).join('; '), r = await fetch((ON && turn++ % 2 ? B2 : B) + u, { method: m, redirect: 'manual', headers: { 'x-ctrl': '1', cookie: c }, body: b === undefined ? undefined : Buffer.isBuffer(b) ? b : JSON.stringify(b) });
  for (const x of r.headers.getSetCookie()) { const [k, ...v] = x.split(';')[0].split('='); j[k] = v.join('='); }
  const t = await r.text(); assert.equal(r.status, want, `${m} ${u} -> ${r.status} ${t.slice(0, 200)}`);
  try { return JSON.parse(t); } catch { return t; } }; };
const PIC = 'data:image/jpeg;base64,' + Buffer.from('picture').toString('base64');
const up = async (who, f) => { const d = fs.readFileSync(f);
  if (ON) { const { id, url } = await who('POST', '/api/uploads', { name: path.basename(f), size: d.length }), half = d.length >> 1;
    const put = (a, z) => fetch(url, { method: 'PUT', redirect: 'manual', headers: { 'Content-Range': `bytes ${a}-${z - 1}/${d.length}` }, body: d.subarray(a, z) });
    assert.equal((await put(0, half)).status, 308); assert.equal((await who('POST', '/api/uploads/at', { id })).at, half); await who('POST', '/api/uploads/done', { id }, 400);
    assert.equal((await put(half, d.length)).status, 200);
    return (await who('POST', '/api/uploads/done', { id, look: /\.(mp4|mov|aiff|m4a)$/.test(f) ? { kind: /aiff|m4a/.test(f) ? 'audio' : 'video', duration: 3, fps: 25, thumb: PIC } : undefined })).id; }
  const { id } = await who('POST', '/api/uploads', { name: path.basename(f), size: d.length });
  const half = d.length >> 1; await who('PUT', `/api/uploads/${id}?at=0`, d.subarray(0, half));
  assert.equal((await who('PUT', `/api/uploads/${id}?at=0`, d)).at, half); // wrong position is refused, not appended
  await who('PUT', `/api/uploads/${id}?at=${half}`, d.subarray(half)); return id; };
const ready = async (who, id) => { for (;;) { const x = (await who('GET', `/api/videos/${id}`)).versions.at(-1); if (x.state !== 'processing') return x; await new Promise(r => setTimeout(r, 200)); } };
// only online: Drive folders, hand edits in the Sheet, two servers saving at once, pieces of a video
async function online(H, E, V, x, F) {
  const M = { client: 'Ac=me', service: 'Short-form video', qty: 5, tags: ['Oral oncology'], members: [2] }, t = (await H('POST', '/api/tasks', M)).id;
  G.call('runJobs'); let tree = G.tree();
  for (const n of ['Ac=me/Lips final raw.mp4', 'Ac=me/Lips final V1.mov', 'Ac=me/Lips final V2 script.txt', 'Ac=me/Lips final V3.m4a']) assert.ok(tree.includes(n), `${n} in ${tree}`);
  await H('PUT', `/api/tasks/${t}`, { ...M, client: 'Acme' }); G.call('runJobs'); assert.ok(G.tree().includes('Acme/Lips final V3.m4a'));
  assert.equal(G.tab('Overview').d[1].length, 9); assert.ok(G.tab('Overview').d.some(r => r[1] === 'Acme'));
  // both servers save at the same moment, and nothing is lost
  G.delay = 30;
  await Promise.all(Array.from({ length: 12 }, (_, i) => H('POST', '/api/videos', { items: [{ title: `same ${i}`, link: 'https://example.com/m' }] })));
  G.delay = 0; const same = (await H('GET', '/api/raw')).filter(v => v.title.startsWith('same ')); assert.equal(same.length, 12); assert.equal(new Set(same.map(v => v.id)).size, 12);
  for (const v of same) await H('DELETE', `/api/videos/${v.id}`);
  // text that looks like a formula stays text
  const f = (await E('POST', '/api/own', { title: '=HYPERLINK("x")', category: 'Oral oncology', manager_id: 1 })).id; await new Promise(r => setTimeout(r, 50));
  G.call('sheetEdited'); assert.equal((await H('GET', `/api/videos/${f}`)).title, '=HYPERLINK("x")'); await H('DELETE', `/api/videos/${f}`);
  // someone typed into the Sheet can log in, and the typed PIN is replaced
  G.type('users', { name: 'Typed', phone: '09000000009', pin: '0472' }); 
  await as()('POST', '/api/login', { phone: '9000000009', pin: '0472' }); const row = G.tab('users').d.filter(r => r[1] === 'Typed'); assert.equal(row.length, 1); assert.equal(row[0][2], '9000000009'); assert.ok(row[0][3].length > 60); assert.ok(row[0][0]);
  // small typing mistakes in the Sheet do not lock anyone out, even when Google does not report the edit
  const u = G.tab('users'), silent = r => { u.d[u.getLastRow()] = u.d[0].map(c => r[c] ?? ''); };
  silent({ id: 'A1', phone: ' 9000000011', pin: '472 ', role: 'Manager ' }); const T2 = as(); await T2('POST', '/api/login', { phone: '9000000011', pin: '0472' }); assert.equal((await T2('GET', '/api/me')).user.role, 'head');
  for (let i = 0; i < 5; i++) await as()('POST', '/api/login', { phone: '9000000011', pin: '9999' }, 401);
  await as()('POST', '/api/login', { phone: '9000000011', pin: '0472' }, 429);
  u.d.find(r => r[2] === '9000000011')[3] = '5821'; G.call('sheetEdited'); await as()('POST', '/api/login', { phone: '9000000011', pin: '5821' });
  assert.equal(u.d.filter(r => r[2] === '9000000011').length, 1);
  // a server with an old copy looks again before it says no, and does not overwrite newer data
  const old = boot(3195, 1e9); try {
    const o = async (m, u, b) => { const r = await fetch('http://127.0.0.1:3195' + u, { method: m, headers: { 'x-ctrl': '1', cookie: o.c || '' }, body: b && JSON.stringify(b) }); o.c ||= r.headers.getSetCookie().map(x => x.split(';')[0]).join('; '); return { s: r.status, d: await r.json() }; };
    for (let i = 0; ; i++) try { await o('POST', '/api/login', { phone: START[0].phone, pin: START[0].pin }); break; } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 100)); }
    const n = (await E('POST', '/api/own', { title: 'New one', category: 'Oral oncology', manager_id: 1 })).id; assert.equal((await o('PATCH', `/api/videos/${n}`, { title: 'Renamed' })).s, 200);
    await H('PATCH', `/api/videos/${n}`, { urgent: true }); assert.equal((await o('PATCH', `/api/videos/${n}`, { deadline: '2027-01-01' })).s, 200);
    const z = await H('GET', `/api/videos/${n}`); assert.deepEqual([z.title, z.urgent, z.deadline], ['Renamed', 1, '2027-01-01']); await H('DELETE', `/api/videos/${n}`);
  } finally { old.kill(); }
  // a slow Sheet: others see a message at once, many messages are saved in one trip, and nothing is lost when another server saves too
  const quick = boot(3194, 60000); try {
    const w = () => { const f = async (m, u, b) => { const r = await fetch('http://127.0.0.1:3194' + u, { method: m, headers: { 'x-ctrl': '1', cookie: f.c || '' }, body: b && JSON.stringify(b) }); const k = r.headers.getSetCookie().map(x => x.split(';')[0]); if (/login/.test(u)) f.c = k.join('; '); assert.equal(r.status, 200, `${m} ${u}`); return r.json(); }; return f; }, h = w(), e = w();
    for (let i = 0; ; i++) try { await h('POST', '/api/login', { phone: START[0].phone, pin: START[0].pin }); break; } catch (x) { if (i > 50) throw x; await new Promise(r => setTimeout(r, 100)); }
    await e('POST', '/api/login', { phone: START[1].phone, pin: START[1].pin });
    const q = (await E('POST', '/api/own', { title: 'Quick', category: 'Oral oncology', manager_id: 1 })).id, C = `/api/videos/${q}/chat`; await h('POST', C, { type: 'text', text: 'm0' });
    G.delay = 700; let t = Date.now(); const all = ['m1', 'm2', 'm3', 'm4', 'm5'].map(x => h('POST', C, { type: 'text', text: x, cid: x })); await new Promise(r => setTimeout(r, 100));
    t = Date.now(); const seen = (await e('GET', C)).msgs; assert.equal(seen.length, 6); assert.ok(Date.now() - t < 300, `reading took ${Date.now() - t}`);
    await e('POST', `/api/chat/${seen[1].id}/mark`, { mark: 'yes' }); await Promise.all(all); assert.ok(Date.now() - t < 2800, `saving took ${Date.now() - t}`); assert.equal(G.tab('chat').d.filter(r => r.includes('m5')).length, 1);
    t = Date.now(); await e('POST', `${C}/seen`, { at: seen.at(-1).at }); assert.ok(Date.now() - t < 300); // read marks do not wait
    G.delay = 60; await Promise.all([...['x1', 'x2', 'x3'].map(x => h('POST', C, { type: 'text', text: x })), ...['y1', 'y2', 'y3'].map(x => E('POST', C, { type: 'text', text: x }))]); G.delay = 0;
    const end = (await H('GET', C)).msgs; assert.equal(end.length, 12); assert.equal(new Set(end.map(m => m.id)).size, 12); assert.equal(end.find(m => m.text === 'm1').id, seen[1].id); assert.deepEqual(end.find(m => m.text === 'm1').marks, ['yes']);
    // the Sheet does not answer: the sender is told, and nothing half-saved stays
    const ok = G.props.secret; G.props.secret = 'other'; const bad = await fetch('http://127.0.0.1:3194' + C, { method: 'POST', headers: { 'x-ctrl': '1', cookie: h.c }, body: JSON.stringify({ type: 'text', text: 'lost' }) }); assert.equal(bad.status, 503); G.props.secret = ok;
    assert.ok(!(await h('GET', C)).msgs.some(m => m.text === 'lost')); await h('POST', C, { type: 'text', text: 'again' }); await H('DELETE', `/api/videos/${q}`);
  } finally { G.delay = 0; quick.kill(); }
  // tickets cannot be faked or used by someone else, and the script needs its secret
  await E('POST', `${V}/script`, { uploadId: 'abc.def' }, 400); const id = await up(E, F('s.txt')); await H('POST', '/api/uploads/at', { id }, 400);
  assert.equal((await (await fetch(G.url, { method: 'POST', body: JSON.stringify({ op: 'load', secret: 'no' }) })).json()).error, 'Wrong secret');
}
try {
  for (let i = 0; ; i++) try { await fetch(B + '/api/me'); if (ON) await fetch(B2 + '/api/me'); break; } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 100)); }
  const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]), F = n => path.join(dir, n);
  ff('-f', 'lavfi', '-i', 'testsrc2=s=720x1280:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-c:v', 'prores_ks', '-c:a', 'pcm_s16le', F('v1.mov'));
  ff('-f', 'lavfi', '-i', 'testsrc2=s=721x405:d=2', '-pix_fmt', 'yuv444p', F('v2.mp4')); ff('-f', 'lavfi', '-i', 'sine=d=2', F(ON ? 'a.m4a' : 'a.aiff'));
  fs.writeFileSync(F('s.txt'), 'hello'); fs.writeFileSync(F('bad.mp4'), 'nope');
  await new Promise(r => setTimeout(r, 300)); // let connections that went idle during ffmpeg close
  const [h, b] = START, H = as(), E = as(), E2 = as();
  await H('POST', '/api/login', { phone: '+91 ' + h.phone, pin: h.pin }); await E('POST', '/api/login', { phone: b.phone, pin: b.pin });
  await H('POST', '/api/users', { name: 'Two', phone: '9000000003', pin: '4821', role: 'bro' });
  await H('POST', '/api/users', { name: 'X', phone: '09000000003', pin: '4821', role: 'bro' }, 400);
  await E('GET', '/api/users', undefined, 403); await as()('GET', '/api/videos', undefined, 401);
  await H('POST', '/api/videos', { items: [{ title: 'bad', link: 'javascript:alert(1)' }] }, 400);
  await H('POST', '/api/videos', { items: [{ title: 'Lips', uploadId: await up(H, F('v2.mp4')) }, { title: 'Jaw', link: 'https://example.com/x' }], category: 'Oral oncology' });
  const id = (await E('GET', '/api/raw')).find(v => v.title === 'Lips').id, V = `/api/videos/${id}`;
  await E('GET', `${V}/raw`, undefined, 403);
  await E2('POST', '/api/login', { phone: '9000000003', pin: '4821' });
  await E('POST', `${V}/take`); await E2('POST', `${V}/take`, {}, 409); await E2('GET', V, undefined, 403);
  await E('GET', `${V}/raw`); assert.equal((await H('GET', V)).downloads[0].ok, false);
  await E2('POST', `${V}/downloaded`, {}, 403); await E('POST', `${V}/downloaded`, {}); assert.equal((await H('GET', V)).downloads[0].ok, true);
  // given straight to one employee: nobody else can take it
  const [two] = (await H('GET', '/api/employees')).filter(x => x.name === 'Two');
  await H('POST', '/api/videos', { items: [{ title: 'Given', link: 'https://example.com/g' }], assignee_id: two.id });
  const g = (await E('GET', '/api/raw')).find(x => x.title === 'Given'); assert.equal(g.status, 'editing'); await E('POST', `/api/videos/${g.id}/take`, {}, 409);
  assert.ok((await E2('GET', '/api/notifications')).some(n => n.text === 'New raw video for you')); assert.ok(!(await E('GET', '/api/notifications')).some(n => n.text.includes('for you')));
  await E('POST', `${V}/media`, { uploadId: await up(E, F('s.txt')) }, 400);
  if (!ON) { await E('POST', `${V}/media`, { uploadId: await up(E, F('bad.mp4')) }); assert.equal((await ready(E, id)).state, 'failed'); }
  await E('POST', `${V}/submit`, { title: 'x', category: 'Oral oncology' }, 400);
  await E('POST', `${V}/media`, { uploadId: await up(E, F('v1.mov')) }); let x = await ready(E, id); assert.equal(x.state, 'ready', x.error);
  await H('GET', `/media/${x.id}/play`, undefined, 404); // head cannot see it before it is sent
  await E('POST', `${V}/submit`, { title: 'Lips final', category: 'Oral oncology' });
  await H('POST', `${V}/send`, {}, 400);
  for (const n of [{ t_in: 2, t_out: 1, text: 'Lower', tags: ['Music', 'zzz'] }, { t_in: 1, text: 'Typo', tags: ['Text'] }, { text: 'gone', tags: [] }]) await H('POST', `${V}/notes`, { version_id: x.id, ...n });
  let N = (await H('GET', V)).notes; const by = t => N.find(n => n.text === t); assert.equal(by('Lower').t_in, 1); assert.deepEqual(by('Lower').tags, ['Music']);
  assert.equal((await E('GET', V)).notes.length, 0); // drafts are hidden
  await H('DELETE', `/api/notes/${by('gone').id}`); await H('POST', `${V}/approve`, {}, 400); await H('POST', `${V}/send`);
  await E('POST', `/api/notes/${by('Typo').id}/reply`, { state: 'cant' }, 400);
  await E('POST', `/api/notes/${by('Typo').id}/reply`, { state: 'cant', reply: 'In raw' });
  await E('POST', `${V}/media`, { uploadId: await up(E, F('v2.mp4')) }); x = await ready(E, id); assert.equal(x.state, 'ready', x.error); 
  await E('POST', `${V}/submit`, { confirm: true }, 400); // V1 had no script, so V2 needs it
  await E('POST', `${V}/script`, { uploadId: await up(E, F('s.txt')) });
  await E('POST', `${V}/submit`, {}, 400); await E('POST', `${V}/submit`, { confirm: true });
  assert.deepEqual((await H('GET', V)).notes.map(n => n.state).sort(), ['cant', 'done']); // the open one was ticked for all
  await H('POST', `/api/notes/${by('Lower').id}/verdict`, { fixed: false });
  assert.equal((await E('GET', V)).notes.find(n => n.text === 'Lower').state, 'done');
  await H('POST', `${V}/send`, {}, 400); await H('POST', `${V}/send`, { rest: true });
  assert.equal((await H('GET', V)).notes.find(n => n.text === 'Typo').state, 'fixed');
  await E('POST', `${V}/media`, { uploadId: await up(E, F(ON ? 'a.m4a' : 'a.aiff')) }); x = await ready(E, id); assert.equal(x.kind, 'audio', x.error); assert.equal(x.script_name, 's.txt'); await E('POST', `${V}/submit`, { confirm: true });
  await H('POST', `${V}/approve`); const o = await fetch(`${B}/media/${x.id}/original`); assert.equal(o.status, 401);
  assert.equal((await H('GET', V)).status, 'approved');
  await H('POST', `${V}/insta`, { done: true }, 400); await H('GET', `/media/${x.id}/original`); await H('POST', `${V}/posted`, { link: 'https://www.instagram.com/reel/abc/' }, 400);
  await H('POST', `${V}/insta`, { done: true }); await H('POST', `${V}/posted`, { link: 'https://evil.com/instagram.com' }, 400); await H('POST', `${V}/posted`, { link: 'https://www.instagram.com/reel/abc/' });
  // several raw videos to one employee: taken ones are skipped, one notification
  await H('POST', '/api/videos', { items: ['m1', 'm2', 'm3'].map(t => ({ title: t, link: 'https://example.com/m' })) });
  const ms = (await H('GET', '/api/raw')).filter(v => /^m\d$/.test(v.title)).map(v => v.id); await E('POST', `/api/videos/${ms[0]}/take`);
  await E('POST', '/api/give', { ids: ms, assignee_id: two.id }, 403); await H('POST', '/api/give', { ids: ms, assignee_id: 1 }, 400); await H('POST', '/api/give', { ids: [], assignee_id: two.id }, 400);
  assert.equal((await H('POST', '/api/give', { ids: [...ms, 'x'], assignee_id: two.id })).given, 2); await H('POST', '/api/give', { ids: ms, assignee_id: two.id }, 409);
  assert.equal((await E2('GET', '/api/notifications')).filter(n => n.text === '2 new videos for you').length, 1); assert.equal((await H('GET', `/api/videos/${ms[0]}`)).assignee_id, 2);
  for (const m of ms) await H('DELETE', `/api/videos/${m}`);
  // an employee's own project: only they see it until a manager is added
  const O = { title: 'My idea', category: 'Oral oncology' }, o1 = (await E('POST', '/api/own', O)).id, Q = `/api/videos/${o1}`, told = async () => (await H('GET', '/api/notifications')).filter(n => n.video_id === o1).map(n => n.text);
  assert.ok((await E('GET', '/api/videos')).some(v => v.id === o1 && v.own && v.hidden)); assert.ok(!(await H('GET', '/api/videos')).some(v => v.id === o1));
  await H('GET', Q, undefined, 403); await H('PATCH', Q, { title: 'x' }, 403); await H('DELETE', Q, undefined, 403); await E2('PATCH', Q, { title: 'x' }, 403); await E2('DELETE', Q, undefined, 403);
  await E('PATCH', Q, { title: 'My reel', urgent: true, assignee_id: 3 }); let ow = await E('GET', Q); assert.deepEqual([ow.title, ow.urgent, ow.assignee_id], ['My reel', 0, 2]); await E('PATCH', Q, { title: ' ' }, 400);
  await E('PUT', `${Q}/manager`, { manager_id: 2 }, 400); await E2('PUT', `${Q}/manager`, { manager_id: 1 }, 403); assert.deepEqual(await told(), []);
  await E('PUT', `${Q}/manager`, { manager_id: 1 }); await E('PUT', `${Q}/manager`, { manager_id: 1 }); assert.equal((await told()).length, 1); assert.equal((await H('GET', Q)).manager, h.name);
  await E('DELETE', Q); await E('GET', Q, undefined, 404);
  // forgotten until V1 is sent: then it is asked for
  const o2 = (await E('POST', '/api/own', O)).id, Q2 = `/api/videos/${o2}`; await E('POST', `${Q2}/media`, { uploadId: await up(E, F('v1.mov')) }); await ready(E, o2);
  await E('POST', `${Q2}/submit`, {}, 400); await E('POST', `${Q2}/submit`, { manager_id: 1 }); assert.equal((await H('GET', Q2)).status, 'review');
  await H('POST', `${Q2}/approve`); await E('DELETE', Q2, undefined, 403); await H('DELETE', Q2);
  // given by the manager: the employee can rename it, not delete it
  await E('PATCH', V, { title: 'Lips final' }); await E('DELETE', V, undefined, 403); await E('PUT', `${V}/manager`, { manager_id: 1 }, 400);
  // client task: approved videos in the client's tags count by themselves
  const T = { client: 'Acme', service: 'Short-form video', qty: 5, tags: ['Facial aesthetic', 'oral oncology'], members: [2] };
  await E('POST', '/api/tasks', T, 403); await H('POST', '/api/tasks', { ...T, qty: 0 }, 400); await H('POST', '/api/tasks', { ...T, tags: [] }, 400); await H('POST', '/api/tasks', { ...T, members: [1] }, 400);
  const tid = (await H('POST', '/api/tasks', T)).id; await H('POST', '/api/tasks', { ...T, client: 'acme' }, 400);
  await H('POST', '/api/tasks', { ...T, client: 'Other' }, 400); assert.equal((await H('GET', '/api/tasks')).length, 1); // a tag has one client, and nothing is half saved
  let k = (await E('GET', '/api/tasks'))[0]; assert.equal(k.done.length, 1); assert.equal(k.qty, 5); assert.equal(k.work.length, 1); assert.deepEqual(k.tags, ['Facial aesthetic', 'Oral oncology']); assert.equal(k.members[0].done, 1);
  assert.equal((await E2('GET', '/api/tasks')).length, 0); await E2('GET', `/api/tasks/${tid}`, undefined, 403); assert.ok((await E2('GET', '/api/me')).categories.every(c => !c.client));
  assert.ok((await E('GET', '/api/notifications')).some(n => n.task_id === tid && n.title === 'Acme'));
  assert.equal((await H('GET', `/api/tasks/${tid}?month=2020-01`)).done.length, 0); await H('GET', `/api/tasks/${tid}?month=x`, undefined, 400);
  await H('POST', `${V}/reopen`); assert.equal((await H('GET', `/api/tasks/${tid}`)).done.length, 0); await H('POST', `${V}/approve`); assert.equal((await H('GET', `/api/tasks/${tid}`)).done.length, 1);
  await H('PUT', `/api/tasks/${tid}`, { ...T, qty: 6, tags: ['Oral oncology', 'Dental'], members: [2, 3] }); k = await E2('GET', `/api/tasks/${tid}`); assert.equal(k.qty, 6); assert.deepEqual(k.tags, ['Dental', 'Oral oncology']); assert.ok(!k.done[0].id); // others' videos are listed but not opened
  await H('DELETE', `/api/tasks/${tid}`); assert.equal((await H('GET', '/api/tasks')).length, 0); assert.ok((await H('GET', '/api/me')).categories.every(c => !c.client));
  await H('GET', `/media/${x.id}/original`); await H('POST', `${V}/insta`, { done: true }); await H('POST', `${V}/posted`, { link: 'https://www.instagram.com/reel/abc/' });
  assert.equal((await E('GET', V)).insta_link, 'https://www.instagram.com/reel/abc/'); await E('POST', `${V}/media`, { uploadId: 'x' }, 400);
  assert.equal((await H('GET', '/api/stats')).length, 2); assert.ok((await E('GET', '/api/notifications')).some(n => n.text === 'Live on Instagram'));
  for (let i = 0; i < 5; i++) await as()('POST', '/api/login', { phone: '9000000003', pin: '0000' }, 401);
  await as()('POST', '/api/login', { phone: '9000000003', pin: '4821' }, 429);
  await E('POST', '/api/profile', { name: 'Rahul', role: 'head', pin: '9999' }); const p = (await E('GET', '/api/me')).user; assert.equal(p.name, 'Rahul'); assert.equal(p.role, 'bro');
  await E('POST', '/api/pin', { old: b.pin, pin: '9999' }, 404); await E('POST', '/api/profile', { name: ' ' }, 400);
  // two people on one device: switch without a PIN, and only to someone who logged in here
  const jar = {}, dev = async (u, b) => { const r = await fetch(B + u, { method: b ? 'POST' : 'GET', headers: { 'x-ctrl': '1', cookie: Object.entries(jar).map(e => e.join('=')).join('; ') }, body: b && JSON.stringify(b) });
    for (const c of r.headers.getSetCookie()) { const [k, ...x] = c.split(';')[0].split('='); jar[k] = x.join('='); } return { s: r.status, d: await r.json() }; };
  await dev('/api/login', { phone: b.phone, pin: b.pin }); await dev('/api/login', { phone: h.phone, pin: h.pin });
  let who = (await dev('/api/me')).d; assert.equal(who.accounts.length, 2); const headCookie = jar.ctrl;
  assert.equal((await dev('/api/switch', { id: 3 })).s, 400);
  await dev('/api/switch', { id: who.accounts.find(a => a.role === 'bro').id }); who = (await dev('/api/me')).d;
  assert.equal(who.user.role, 'bro'); assert.equal(who.accounts.length, 0);
  assert.equal((await dev('/api/switch', { id: 1 })).s, 403); // an employee cannot become the manager
  assert.ok(!jar.ctrl_all.includes(headCookie)); jar.ctrl = headCookie; assert.equal((await dev('/api/me')).d.user, null); // the old manager login is dead
  if (ON) await online(H, E, V, x, F);
  /* chat */
  const cv = (await E('POST', '/api/own', { title: 'Chat reel', category: 'Oral oncology', manager_id: 1 })).id, C = `/api/videos/${cv}/chat`, C1 = async (w = H) => w('GET', C), msg = async t => (await C1()).msgs.find(m => m.text === t);
  const left = () => { if (!ON) return fs.readdirSync(path.join(dir, 'd/files')).filter(f => /(?<!\.play)\.(mp3|png)$/.test(f)).length; G.call('runJobs'); return G.tree().filter(f => /\.(mp3|png)$/.test(f) && !f.startsWith('Uploading/')).length; }, wait = () => new Promise(r => setTimeout(r, 300));
  ff('-f', 'lavfi', '-i', 'sine=d=2', F('song.mp3')); ff('-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', F('look.png')); fs.writeFileSync(F('x.svg'), '<svg/>');
  await E('POST', C, { type: 'text', text: 'Which music?', cid: 'a1' }); await E('POST', C, { type: 'text', text: 'Which music?', cid: 'a1' }); assert.equal((await C1()).msgs.length, 1); // sent twice, kept once
  await E('POST', C, { type: 'text', text: ' ' }, 400); await E2('GET', C, undefined, 403); await E2('POST', C, { type: 'text', text: 'x' }, 403); await as()('GET', C, undefined, 401);
  await E('POST', C, { type: 'link', url: 'javascript:alert(1)', kind: 'Music' }, 400); await E('POST', C, { type: 'link', url: 'https://youtu.be/x', kind: 'zzz' }, 400);
  await E('POST', C, { type: 'image', kind: 'Reference', uploadId: await up(E, F('x.svg')) }, 400);
  await E('POST', C, { type: 'music', kind: 'Music', text: 'Piano', uploadId: await up(E, F('song.mp3')), duration: 2, wave: '0123456789' }); await E('POST', C, { type: 'image', kind: 'Colour grading', uploadId: await up(E, F('look.png')) });
  await E('POST', C, { type: 'link', url: 'https://www.youtube.com/watch?v=1', kind: 'Music' });
  let pi = await msg('Piano'), li = await msg('Link from youtube.com'), im = await msg('look'); assert.deepEqual([pi.state, pi.wave, pi.duration, im.state], ['wait', '0123456789', 2, 'wait']); assert.ok(pi.k && !('file' in pi));
  assert.equal((await H('GET', '/api/videos')).find(z => z.id === cv).chat_new, 4); const nt = async () => (await H('GET', '/api/notifications')).filter(n => n.chat && n.video_id === cv);
  assert.equal((await nt()).length, 1); await H('POST', `${C}/seen`, { at: li.at }); assert.equal((await H('GET', `/api/videos/${cv}`)).chat_new, 0); assert.equal((await nt())[0].read, 1);
  // the employee's emoji is an opinion, the manager's emoji is the answer, and both can be taken back
  const M = (i, k) => `/api/chat/${i}/${k}`; await E('POST', M(pi.id, 'mark'), { mark: 'no' }); assert.equal((await msg('Piano')).state, 'wait'); await H('POST', M(pi.id, 'final'), {}, 400);
  await H('POST', M(pi.id, 'mark'), { mark: 'yes' }); pi = await msg('Piano'); assert.equal(pi.state, 'approved'); assert.deepEqual([...pi.marks].sort(), ['no', 'yes']); await E('POST', M(pi.id, 'final'), {}, 403); await H('POST', M(pi.id, 'final'), {});
  await H('POST', M(pi.id, 'mark'), { mark: null }); assert.equal((await msg('Piano')).state, 'wait'); assert.equal((await C1()).finals.length, 0);
  await H('POST', M(li.id, 'mark'), { mark: 'yes' }); await H('POST', M(li.id, 'final'), {}); await H('POST', M(pi.id, 'mark'), { mark: 'yes' }); await H('POST', M(pi.id, 'final'), {}); assert.deepEqual((await C1(E)).finals.map(z => z.text), ['Piano']); // one final per kind
  await H('POST', M(im.id, 'mark'), { mark: 'no' }); assert.equal((await msg('look')).state, 'denied');
  await H('POST', C, { type: 'text', text: 'Too loud', to: pi.id }); assert.equal((await msg('Too loud')).reply_to, pi.id); await E('POST', M(pi.id, 'pin'), { pin: true }); assert.equal((await msg('Piano')).pin, 1);
  await E('DELETE', `/api/chat/${(await msg('Too loud')).id}`, undefined, 403); await E2('POST', M(pi.id, 'mark'), { mark: 'yes' }, 403); await E2('GET', `/api/file/chat/${pi.id}`, undefined, 403); await E('GET', `/api/file/chat/${pi.id}`); await H('GET', `/api/file/final/${(await C1()).finals[0].id}?dl`);
  // colours: a hex code, and one final colour for each element
  await E('POST', C, { type: 'color', url: 'red;x', text: 'x' }, 400); await E('POST', C, { type: 'link', url: 'https://a.co', kind: 'Colour code' }, 400);
  for (const [url, text] of [['#f26a1b', 'Headline'], ['#111111', 'Background']]) await E('POST', C, { type: 'color', url, text }); const hl = await msg('Headline'), bg = await msg('Background'); assert.deepEqual([hl.url, hl.kind, hl.state], ['#F26A1B', 'Colour code', 'wait']);
  for (const z of [hl, bg]) { await H('POST', M(z.id, 'mark'), { mark: 'yes' }); await H('POST', M(z.id, 'final'), {}); await H('POST', M(z.id, 'final'), {}); } assert.deepEqual((await C1()).finals.filter(z => z.kind === 'Colour code').map(z => z.url).sort(), ['#111111', '#F26A1B']);
  await E('POST', M(hl.id, 'save'), { note: 'Acme orange' }); let cs = (await H('GET', '/api/saved'))[0]; assert.equal(cs.url, '#F26A1B'); await E('POST', C, { type: 'color', saved: cs.id }); await E('DELETE', `/api/saved/${cs.id}`); for (const z of (await C1()).finals.filter(z => z.kind === 'Colour code')) await H('DELETE', `/api/final/${z.id}`);
  // saved for the whole team, and used in another project without a second copy
  await E('POST', M(im.id, 'save'), { note: 'Warm skin' }); await H('POST', M(im.id, 'save'), { note: 'Warm skin tones' }); let sv = await E2('GET', '/api/saved'); assert.equal(sv.length, 1); assert.deepEqual([sv[0].note, sv[0].project], ['Warm skin tones', 'Chat reel']);
  await E2('DELETE', `/api/saved/${sv[0].id}`, undefined, 403); await E2('GET', `/api/file/saved/${sv[0].id}`); await H('POST', C, { type: 'image', kind: 'Reference', saved: sv[0].id }); assert.equal((await C1()).msgs.at(-1).state, 'approved'); await wait(); assert.equal(left(), 2);
  // deleting one message: the final choice stays, the reply shows that it is gone
  await E('DELETE', `/api/chat/${pi.id}`); assert.equal((await msg('Too loud')).reply_to, 0); assert.equal((await C1()).finals[0].chat_id, null); await wait(); assert.equal(left(), 2);
  // deleting the chat: only the manager, final choices and saved items stay
  await E('DELETE', C, undefined, 403); await H('DELETE', C); const cx = await C1(); assert.equal(cx.msgs.length, 0); assert.equal(cx.finals.length, 1); assert.equal((await nt()).length, 0); await wait(); assert.equal(left(), 2); await H('GET', `/api/file/final/${cx.finals[0].id}`);
  if (ON) { assert.ok(G.tree().includes('Saved/look.png'), G.tree().join()); assert.ok(!JSON.stringify(G.tab('chat').d).includes('Too loud')); }
  await H('DELETE', `/api/videos/${cv}`); await wait(); assert.equal(left(), 1); assert.equal((await H('GET', '/api/saved')).length, 1); await E('GET', `/api/file/saved/${sv[0].id}`); await E('DELETE', `/api/saved/${sv[0].id}`); await wait(); assert.equal(left(), 0);
  // who is online
  await H('GET', '/api/ping'); await E('GET', '/api/ping'); let pe = await E('GET', '/api/people'); assert.deepEqual(pe.filter(z => z.on).map(z => z.id).sort(), [1, 2]); assert.ok(!('phone' in pe[0])); await H('POST', '/api/away', {}); assert.deepEqual((await E('GET', '/api/ping')).online, [2]);
  await H('DELETE', V);
  if (ON) { G.call('runJobs'); assert.deepEqual(G.tree().filter(x => !x.startsWith('Uploading/')), []); for (const t of ['versions', 'notes', 'downloads']) assert.equal(G.tab(t).getLastRow(), 1, t); assert.ok(!JSON.stringify(G.tab('videos').d).includes('Lips final')); }
  else { await new Promise(r => setTimeout(r, 800)); assert.equal(fs.readdirSync(path.join(dir, 'd/files')).filter(f => !f.endsWith('.part')).length, 0); }
  console.log('ALL PASSED');
} catch (e) { console.error(e); process.exitCode = 1; }
finally { G?.stop(); for (const s of [srv, srv2]) if (s) { s.kill(); await new Promise(r => s.on('exit', r)); } fs.rmSync(dir, { recursive: true, force: true }); }
