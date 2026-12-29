/* ---------- basics ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const STATUS = { raw: 'Not taken', editing: 'Editing', review: 'In review', changes: 'Changes', approved: 'Approved', posted: 'On Instagram' };
const TAG = { Music: '#7A5AE0', Vocal: '#E8743B', SFX: '#D6A400', Text: '#2F7FD6', Subtitle: '#1FA3B5', Cut: '#E23D63', 'B-roll': '#2E9C6A', Colour: '#C455B8', Logo: '#7A5C3E', Script: '#6B7382' };
const tagColour = tags => TAG[tags[0]] || '#FFB21A';
let me = null, cfg = {}, rev = 0, page = null, busy = false;

// What each page showed last time is kept on this device, so it opens at once and is then updated.
// Phone numbers are never kept, and everything is forgotten at logout.
const KEEP = /^\/api\/(me|videos|raw|tasks|saved|employees|managers|stats)\b/, STORE = 'ctrl-pages';
let kept = new Map(), fromKept = false, keepTimer;
try { kept = new Map(JSON.parse(localStorage.getItem(STORE) || '[]')); } catch {}
function forget() { clearTimeout(keepTimer); kept.clear(); try { localStorage.removeItem(STORE); } catch {} }
function remember(url, d) {
  if (d?.user) d = { ...d, user: { ...d.user, phone: '' } };
  const t = JSON.stringify(d); if (kept.get(url) === t || t.length > 3e5) return; kept.delete(url); kept.set(url, t);
  clearTimeout(keepTimer); keepTimer = setTimeout(() => {
    let size = [...kept].reduce((n, x) => n + x[1].length, 0);
    for (const [k, x] of kept) { if (kept.size <= 40 && size < 2e6) break; if (k !== '/api/me') { kept.delete(k); size -= x.length; } }
    try { localStorage.setItem(STORE, JSON.stringify([...kept])); } catch {}
  }, 800);
}
async function api(method, url, body) {
  let r; const keep = method === 'GET' && KEEP.test(url), at = page;
  if (fromKept && method === 'GET' && !/^\/api\/(me|ping|people|notifications|uploads)\b/.test(url)) { if (!kept.has(url)) throw new Error(''); return JSON.parse(kept.get(url)); }
  try { r = await fetch(url, { method, headers: { 'x-ctrl': '1' }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new Error('No connection'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && me) { me = null; forget(); render(); }
  if (!r.ok) throw new Error(d.error || 'Something broke');
  if (keep && (me || url === '/api/me')) remember(url, d);
  if (keep && url !== '/api/me' && at && page !== at) throw new Error(''); // the page was left, so it must not draw any more
  return d;
}
let toastTimer;
function toast(text, bad) {
  if (!text) return;
  const t = $('#toast'); t.textContent = text; t.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', bad ? 4500 : 2200);
}
// Runs an action, shows the result, and stops double clicks.
async function act(btn, fn, done) {
  if (btn) btn.disabled = true;
  try { await fn(); if (done) toast(done); return true; }
  catch (e) { toast(e.message, true); return false; }
  finally { if (btn?.isConnected) btn.disabled = false; }
}
const icon = {
  home: '<path d="M3 5h18v4H3zM3 11h11v4H3zM3 17h7v4H3z"/>', raw: '<path d="M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4"/>', review: '<path d="M4 5h16v11H11l-5 4v-4H4z"/>',
  work: '<circle cx="6" cy="6" r="2.6"/><circle cx="6" cy="18" r="2.6"/><path d="M8 7.6 20 18M8 16.4 20 6"/>', done: '<path d="m4 12 5 6L20 6"/>', users: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2.400.8 3.500 2.800 3.500 5.500"/>',
  task: '<path d="M3 6h6.500l2 2.500H21V19H3z"/>', gear: '<path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.800"/><circle cx="9" cy="17" r="2.800"/>', next: '<path d="m10 6 6 6-6 6"/>', more: '<path d="m8 10 4 4 4-4"/>', back: '<path d="m14 6-6 6 6 6"/>', send: '<path d="M12 20V5M5 11.500 12 4.500l7 7" stroke-width="2.600"/>', me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 4-7 8-7s8 2 8 7"/>', bell: '<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>', play: '<path d="M7 4v16l13-8z" fill="currentColor"/>', pause: '<path d="M7 4v16M17 4v16" stroke-width="4"/>', link: '<path d="M10 14a4 4 0 0 0 5.700 0l3.500-3.500a4 4 0 0 0-5.700-5.700L12 6.300M14 10a4 4 0 0 0-5.700 0l-3.500 3.500a4 4 0 0 0 5.700 5.700l1.500-1.500"/>', dots: '<g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></g>', burger: '<path d="M4 7h16M4 12h16M4 17h16"/>', power: '<path d="M12 4v8M7 6.500a7.500 7.500 0 1 0 10 0"/>', person: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20a7.500 7.500 0 0 1 15 0"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', pen: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>', bin: '<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5M14 11v5"/>', todo: '<circle cx="12" cy="12" r="8.500"/>', twice: '<path d="m2 13 4 4L15 7M11 16l1.500 1.500L22 7"/>', again: '<path d="M4 12a8 8 0 1 0 2.500-5.800M4 4v5h5"/>', down: '<path d="M12 4v11M7 10.500l5 5 5-5M4 20h16"/>', plus: '<path d="M12 5v14M5 12h14"/>', reply: '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/>', copy: '<path d="M9 9h11v11H9zM5 15H4V4h11v1"/>', pin: '<path d="M9 4h6l-1 6 3.500 3.500h-11L10 10zM12 13.500V20"/>', color: '<path d="M12 3.500c3.500 4 6 6.800 6 10a6 6 0 0 1-12 0c0-3.200 2.500-6 6-10z"/>', pick: '<path d="m13 6 5 5M15.500 3.500a2.500 2.500 0 0 1 5 5L10 19H5v-5z"/>', clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>', star: '<path d="m12 4 2.500 5.200 5.500.8-4 4 1 5.600-5-2.700-5 2.700 1-5.600-4-4 5.500-.8z"/>', save: '<path d="M6 4h12v16l-6-4.500L6 20z"/>', music: '<path d="M9 18V6l11-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="17.500" cy="16" r="2.500"/>', image: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4"/><circle cx="15.500" cy="9" r="1.200"/>', film: '<path d="M4 5h16v14H4zM10 9v6l5-3z"/>',
};
const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon[n]}</svg>`;

const clock = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = Math.floor((s - m * 60) * 10) / 10; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`; };
const span = n => n.t_in === null ? '' : clock(n.t_in) + (n.t_out !== null ? ` – ${clock(n.t_out)}` : '');
const bytes = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const dayText = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const ago = t => { const m = Math.floor((Date.now() - t) / 6e4); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : dayText(t); };
const today = () => new Date().toLocaleDateString('en-CA');
const isLate = v => v.deadline && v.deadline < today() && !['approved', 'posted'].includes(v.status);
const status = v => `<span class="pill ${v.status}">${STATUS[v.status]}${['review', 'changes', 'approved', 'posted'].includes(v.status) && v.version ? ` V${v.version}` : ''}</span>`;
// After a step, show the status tracker again.
const toTop = () => setTimeout(() => scrollTo({ top: 0, behavior: 'smooth' }), 400);
const many = (n, one) => `${n} ${one}${n > 1 ? 's' : ''}`;
const options = (list, sel, first) => (first !== undefined ? `<option value="">${esc(first)}</option>` : '') + list.map(x => { const [k, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(k)}" ${String(k) === String(sel ?? '') ? 'selected' : ''}>${esc(t)}</option>`; }).join('');

// Categories, grouped under their client.
const catOptions = (sel, first) => { const by = {}; for (const c of cfg.categories) (by[c.client || ''] ??= []).push(c); const names = l => l.map(c => c.name);
  return options(names(by[''] || []), sel, first) + Object.keys(by).filter(Boolean).map(k => `<optgroup label="${esc(k)}">${options(names(by[k]), sel)}</optgroup>`).join(''); };

// Up to 5 choices are shown as buttons (one tap, nothing hidden); more become a dropdown.
let pickId = 0;
function choose(label, name, list, sel, { first, required = false, disabled = false } = {}) {
  const all = [...(first !== undefined ? [['', first]] : []), ...list.map(x => Array.isArray(x) ? x : [x, x])], id = `pick${++pickId}`;
  if (all.length > 5) return `<label class="field">${label}<select name="${name}" ${required ? 'required' : ''} ${disabled ? 'disabled' : ''}>${options(list, sel, first ?? (required ? 'Choose' : undefined))}</select></label>`;
  return `<div class="field" role="radiogroup" aria-labelledby="${id}"><span id="${id}">${label}</span><div class="chips">${all.map(([k, t]) => `<label><input type="radio" name="${name}" value="${esc(k)}" ${String(k) === String(sel ?? '') ? 'checked' : ''} ${required ? 'required' : ''} ${disabled ? 'disabled' : ''}><span>${esc(t)}</span></label>`).join('')}</div></div>`;
}
const categoryNames = () => cfg.categories.map(c => c.name);
const pickCategory = (sel, opts) => cfg.categories.length > 4 ? `<label class="field">Category<select name="category" ${opts.required ? 'required' : ''}>${catOptions(sel, opts.first ?? 'Choose')}</select></label>` : choose('Category', 'category', categoryNames(), sel, opts);

function modal(html, onSubmit) {
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog">${html}</form>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
  d.addEventListener('click', e => { if (e.target.closest('[data-close]') && !busy) d.close(); });
  $('form', d).addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('[type=submit]', d), err = $('.err', d);
    if (b) b.disabled = true; if (err) err.textContent = '';
    try { await onSubmit(Object.fromEntries(new FormData(e.target)), d); d.close(); refresh(); }
    catch (x) { if (err) err.textContent = x.message; else toast(x.message, true); if (b) b.disabled = false; }
  });
  d.showModal(); return d;
}
const foot = (label, cls = '') => `<p class="err" role="alert"></p><div class="foot"><button type="button" class="btn light" data-close>Cancel</button><button type="submit" class="btn ${cls}">${label}</button></div>`;
// The 3-dot menu: a small list under the button on a computer, a sheet from the bottom on a phone.
const dots = (label, attr = '') => `<button type="button" class="dots" aria-haspopup="menu" aria-label="${esc(label)}" ${attr}>${svg('dots')}</button>`;
function menu(from, title, items, faces = []) {
  const d = document.createElement('dialog'); d.className = 'menu'; d.setAttribute('aria-label', title);
  items = [...items, ...faces]; const plain = items.slice(0, items.length - faces.length);
  d.innerHTML = `<h2>${esc(title)}</h2>${faces.length ? `<div class="faces">${faces.map((x, i) => `<button type="button" class="${x.cls}" data-i="${plain.length + i}" aria-pressed="${!!x.on}"><i>${x.emoji}</i>${x.text}</button>`).join('')}</div>` : ''}${plain.map((x, i) => `<button type="button" data-i="${i}" class="${x.bad ? 'bad' : ''}" ${x.on ? 'aria-current="page"' : ''}>${svg(x.icon)}${esc(x.text)}</button>`).join('')}`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { d.close(); items[b.dataset.i].go(); } else if (e.target === d) d.close(); });
  d.showModal();
  if (matchMedia('(min-width: 641px)').matches ) {
    const a = from.getBoundingClientRect?.() || { top: from.y, bottom: from.y - 6, right: from.x + d.offsetWidth }, up = a.bottom + 6 + d.offsetHeight > innerHeight;
    d.style.cssText = `inset:auto;margin:0;left:${Math.max(8, Math.min(document.documentElement.clientWidth - d.offsetWidth - 8, a.right - d.offsetWidth))}px;top:${up ? Math.max(8, a.top - 6 - d.offsetHeight) : a.bottom + 6}px`;
  }
}
const confirmBox = (title, label, fn, cls = 'warn') => modal(`<h2>${esc(title)}</h2>${foot(label, cls)}`, fn);

/* ---------- uploading: 8 MB pieces, continues after a lost connection ---------- */
const PIECE = 8 * 1024 * 1024;
async function upload(file, onProgress, media) {
  if (cfg.cloud) return uploadDrive(file, onProgress, media);
  const { id } = await api('POST', '/api/uploads', { name: file.name, size: file.size });
  let at = 0, tries = 0;
  while (at < file.size) {
    try {
      at = await new Promise((ok, no) => {
        const x = new XMLHttpRequest(), from = at;
        x.open('PUT', `/api/uploads/${id}?at=${from}`);
        x.setRequestHeader('x-ctrl', '1');
        x.upload.onprogress = e => onProgress?.((from + e.loaded) / file.size);
        x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {} x.status === 200 ? ok(d.at) : no(Object.assign(new Error(d.error || 'Upload failed'), { stop: x.status >= 400 && x.status < 500 && x.status !== 409 })); };
        x.onerror = () => no(new Error('No connection'));
        x.send(file.slice(from, from + PIECE));
      });
      tries = 0;
    } catch (e) {
      if (e.stop || ++tries > 8) throw e;
      await new Promise(r => setTimeout(r, Math.min(15000, 1000 * 2 ** tries)));
      try { at = (await api('GET', `/api/uploads/${id}`)).at; } catch {}
    }
  }
  onProgress?.(1);
  return id;
}
// Online: the file goes straight to Google Drive. The browser checks that it plays and takes a picture from it.
async function uploadDrive(file, onProgress, media) {
  const look = media ? await inspect(file) : undefined;
  const { id, url } = await api('POST', '/api/uploads', { name: file.name, size: file.size });
  let at = 0, tries = 0;
  while (at < file.size) {
    try {
      const end = Math.min(at + PIECE, file.size);
      const st = await new Promise((ok, no) => {
        const x = new XMLHttpRequest(), from = at;
        x.open('PUT', url); x.setRequestHeader('Content-Range', `bytes ${from}-${end - 1}/${file.size}`);
        x.upload.onprogress = e => onProgress?.((from + Math.min(e.loaded, end - from)) / file.size);
        x.onload = () => ok(x.status); x.onerror = () => no(new Error('No connection'));
        x.send(file.slice(from, end));
      });
      if (st === 200 || st === 201) { at = file.size; break; }
      if (st !== 308) throw new Error('Upload failed');
      at = end; tries = 0;
    } catch (e) {
      if (++tries > 8) throw e;
      await new Promise(r => setTimeout(r, Math.min(15000, 1000 * 2 ** tries)));
      try { at = (await api('POST', '/api/uploads/at', { id })).at; } catch {}
    }
  }
  onProgress?.(1);
  return (await api('POST', '/api/uploads/done', { id, look })).id;
}
const CANNOT_PLAY = 'This file cannot be played here. Export it as MP4 (H.264)';
async function inspect(file) {
  const audio = /\.(mp3|wav|m4a)$/i.test(file.name), m = document.createElement(audio ? 'audio' : 'video'), src = URL.createObjectURL(file);
  const until = (ev, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(CANNOT_PLAY)), ms); m.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true }); m.addEventListener('error', () => { clearTimeout(t); no(new Error(CANNOT_PLAY)); }, { once: true }); });
  try {
    if (!audio) { // HEVC plays on some phones only
      const ends = [file.slice(0, 2e6), file.slice(Math.max(0, file.size - 8e6))];
      for (const b of ends) if (/hvc1|hev1/.test(new TextDecoder('latin1').decode(await b.arrayBuffer()))) throw new Error(CANNOT_PLAY);
    }
    m.muted = true; m.playsInline = true; m.preload = 'auto'; m.src = src; await until('loadeddata', 30000).catch(e => { throw e; });
    const duration = Number.isFinite(m.duration) ? m.duration : 0, c = document.createElement('canvas'), g = c.getContext('2d'); let fps = 25;
    if (audio) { c.width = 640; c.height = 240; g.fillStyle = '#2A2C31'; g.fillRect(0, 0, 640, 240); g.fillStyle = '#F26A1B'; for (let i = 0; i < 80; i++) { const h = 20 + 150 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * .31)); g.fillRect(i * 8 + 2, 120 - h / 2, 4, h); } }
    else {
      if (!m.videoWidth) throw new Error(CANNOT_PLAY);
      if (m.requestVideoFrameCallback) fps = await rate(m);
      const seek = until('seeked', 15000); m.currentTime = Math.min(1, duration / 3); await seek;
      c.width = 480; c.height = Math.round(480 * m.videoHeight / m.videoWidth); g.drawImage(m, 0, 0, c.width, c.height);
    }
    return { kind: audio ? 'audio' : 'video', duration, fps, thumb: c.toDataURL('image/jpeg', .8) };
  } finally { m.removeAttribute('src'); m.load(); URL.revokeObjectURL(src); }
}
// Frames a second, from a few frames played silently.
const rate = m => new Promise(ok => {
  const seen = []; let end; const stop = () => { clearTimeout(end); m.pause(); const d = seen.slice(1).map((t, i) => t - seen[i]).filter(x => x > 0).sort((a, b) => a - b), f = d.length > 3 ? 1 / d[d.length >> 1] : 25; ok([23.976, 24, 25, 29.97, 30, 50, 59.94, 60].reduce((a, b) => Math.abs(b - f) < Math.abs(a - f) ? b : a)); };
  end = setTimeout(stop, 2500);
  const tick = (_, x) => { seen.push(x.mediaTime); seen.length < 14 ? m.requestVideoFrameCallback(tick) : stop(); };
  m.requestVideoFrameCallback(tick); m.playbackRate = .5; m.play().catch(stop);
});
// Online, big downloads come in pieces and are put together here.
let getting = false;
async function download(href) {
  if (getting) return toast('A download is running', true);
  getting = busy = true;
  try {
    const parts = []; let at = 0, total = Infinity, name = 'video', type = '', tries = 0;
    while (at < total) {
      try {
        const r = await fetch(href, { headers: { Range: `bytes=${at}-${at + PIECE - 1}` } });
        if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'Download failed'), { stop: r.status < 500 });
        const b = await r.blob(); parts.push(b); at += b.size; type = b.type; tries = 0;
        total = Number(/\/(\d+)$/.exec(r.headers.get('content-range') || '')?.[1] || at);
        const n = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') || '')?.[1]; if (n) name = decodeURIComponent(n);
        toast(`Downloading ${Math.round(at / total * 100)}%`);
      } catch (e) { if (e.stop || ++tries > 5) throw e; await new Promise(r => setTimeout(r, 1500 * tries)); }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type })); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('Downloaded');
  } catch (e) { toast(e.message, true); }
  getting = busy = false; refresh();
}
document.addEventListener('click', e => {
  const a = cfg.cloud && e.target.closest?.('a[href$="/original"], a[data-dl]:not([target])');
  if (a) { e.preventDefault(); download(a.getAttribute('href')); }
});
window.addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });

/* ---------- phone notifications ---------- */
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(cfg.push.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options.applicationServerKey && String(new Uint8Array(sub.options.applicationServerKey)) !== String(key)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('POST', '/api/push', { sub });
}
async function turnOnPush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked in this browser');
  await subscribe();
}
let installEvent = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });

/* ---------- shell ---------- */
const NAV = {
  head: [['', 'review', 'Projects'], ['tasks', 'task', 'Groups'], ['raw', 'raw', 'Raw videos'], ['dashboard', 'home', 'Dashboard'], ['users', 'users', 'Users'], ['saved', 'save', 'Saved']],
  bro: [['', 'review', 'Projects'], ['tasks', 'task', 'Groups'], ['raw', 'raw', 'Raw videos'], ['saved', 'save', 'Saved']],
};
const path = () => location.hash.replace(/^#\/?/, '').split('/');
function shell() {
  const mine = `<a class="mine" href="#/profile" data-p="profile">${face(me.name, me.id, me.role)}<span>Profile</span></a>`;
  const bell = `<button class="bell" aria-label="Notifications" data-bell>${svg('bell')}<b hidden></b></button>`;
  const people = '<button class="people" data-people aria-label="People"><i class="dot"></i><b></b></button>';
  app.innerHTML = `<div class="shell"><aside class="side"><a class="brand" href="#/"><img src="/logo.png" alt="">Ctrl</a><nav>${NAV[me.role].map(([p, i, t]) => `<a href="#/${p}" data-p="${p}">${svg(i)}<span>${t}</span></a>`).join('')}${me.role === 'head' ? `<a class="burger" href="#/settings" data-p="settings">${svg('gear')}<span>Settings</span></a>` : ''}${mine}</nav><div class="low">${mine}${people}${bell}</div></aside>
    <header class="appbar"><a class="brand" href="#/"><img src="/logo.png" alt="">Ctrl</a>${people}${bell}</header><main id="main"></main></div>`;
}
const top_ = (title, extra = '') => `<header class="top"><h1>${esc(title)}</h1>${extra}</header>`;
document.addEventListener('click', e => {
  if (e.target.closest('[data-bell]')) showNotifications();
  const who = e.target.closest('[data-person]'); if (who) { e.preventDefault(); location.hash = `#/users/${who.dataset.person}`; }
});
let unread = 0, pinged = false;
function badge() {
  $$('.bell b').forEach(b => { b.hidden = !unread; b.textContent = unread; });
  document.title = unread ? `(${unread}) Ctrl` : 'Ctrl';
  if (navigator.setAppBadge) (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(() => {});
}
function navCount(p, n) {
  const a = $(`.side [data-p="${p}"]`); if (!a) return;
  $('.n', a)?.remove(); if (n) a.insertAdjacentHTML('beforeend', `<span class="n">${n}</span>`);
}

async function render() {
  page?.leave?.(); page = null;
  $$('dialog').forEach(d => d.close());
  if (!me) return login();
  if (!$('.shell')) shell();
  const [p, id, sub] = path();
  const head = me.role === 'head';
  const make = p === 'v' ? (sub === 'chat' && !wide.matches ? chatPage(id) : videoPage(id, sub)) : p === 'saved' ? savedPage() : p === 'share' ? sharePage() : p === 'raw' ? rawPage() : p === 'tasks' ? (id ? taskPage(id) : tasksPage()) : p === 'profile' ? profilePage() : head && p === 'settings' ? settingsPage() : head && p === 'dashboard' ? dashboard() : head && p === 'users' ? (id ? userPage(Number(id)) : usersPage()) : projectsPage(p === 'p' ? id : '');
  const here = ['v', 'share'].includes(p) ? null : ['raw', 'tasks', 'settings', 'dashboard', 'users', 'profile', 'saved'].includes(p) ? p : '';
  $$('.side a[data-p]').forEach(a => a.dataset.p === here || (a.dataset.p === 'settings' && ['dashboard', 'users', 'saved'].includes(here)) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  page = make; scrollTo(0, 0);
  drawOnline(); await refresh();
}
let running = null;
const SKELETON = `<div class="sk" role="status" aria-label="Loading"><i class="a"></i><i class="b"></i>${'<i class="c"></i>'.repeat(4)}</div>`;
async function refresh() {
  const mine = page; if (!mine) return;
  while (running?.page === mine) await running.work.catch(() => {});
  if (page !== mine) return;
  // A newly opened page starts empty, shows grey shapes only if it is slow, and fades in.
  const main = $('#main'), fresh = main.owner !== mine; let slow;
  if (fresh) { main.owner = mine; main.innerHTML = ''; main.classList.remove('in'); slow = setTimeout(() => { if (page === mine && !main.children.length) main.innerHTML = SKELETON; }, 150); }
  const now = running = { page: mine, work: null };
  if (fresh) {
    now.work = (async () => { fromKept = true; try { await mine.load(); } catch {} finally { fromKept = false; } })(); await now.work;
    if (page !== mine) return;
    if (main.children.length && !$('.sk')) { clearTimeout(slow); main.classList.add('in'); scrollTo(0, 0); }
  }
  now.work = mine.load();
  try { await now.work; } catch (e) { if (page === mine && me) { if (!main.children.length || $('.sk')) { main.innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button class="btn" id="again">Try again</button></div>`; $('#again').onclick = () => { main.owner = null; refresh(); }; } else toast(e.message, true); } }
  if (running === now) running = null; clearTimeout(slow); if (fresh && page === mine) main.classList.add('in'); badge();
}
let lastPing = 0, pinging = false;
async function ping() {
  if (!me || document.hidden || pinging) return;
  lastPing = Date.now(); pinging = true;
  try {
    const d = await api('GET', '/api/ping');
    // Another tab switched to a different user: follow it, so this tab never shows the wrong person.
    if (d.uid !== me.id && !busy && !sending) { location.hash = '#/'; location.reload(); return; }
    if (pinged && d.unread > unread && !chat) toast('New notification');
    online = new Set(d.online); drawOnline(); unread = d.unread; pinged = true; badge(); navCount('', d.projects); navCount('raw', d.raw);
    if (d.rev !== rev && !busy && (chat || !$('dialog[open]'))) { rev = d.rev; await Promise.all([api('GET', '/api/me').then(c => { cfg.categories = c.categories; }), $('dialog[open]') ? chat.load() : refresh()]); }
  } catch {} finally { pinging = false; }
}
// Often while people are talking, less often when nothing happens.
let lastTalk = 0;
for (const k of ['pointerdown', 'keydown']) document.addEventListener(k, () => { lastTalk = Date.now(); }, { capture: true, passive: true });
setInterval(() => { if (Date.now() - lastPing > (chat ? Date.now() - lastTalk < 120e3 ? 1400 : 4500 : cfg.cloud ? 9500 : 4500)) ping(); }, 500);
document.addEventListener('visibilitychange', ping);
window.addEventListener('hashchange', render);

async function showNotifications() {
  const list = await api('GET', '/api/notifications').catch(() => []);
  const push = canPush && Notification.permission === 'default' && window.isSecureContext;
  const d = modal(`<div class="top" style="margin:0"><h2 style="flex:1">Notifications</h2><button type="button" class="plain" data-close>Close</button></div>
    ${push ? '<button type="button" class="btn" id="pushon">Turn on phone notifications</button>' : ''}
    <div class="nlist" style="margin-top:0">${list.map(n => `<a href="#/${n.task_id ? `tasks/${n.task_id}` : `v/${n.video_id}${n.chat ? '/chat' : ''}`}" class="${n.read ? '' : 'new'}"><b>${esc(n.title)}</b><time>${ago(n.at)}</time><span>${esc(n.text)}</span></a>`).join('') || '<p class="empty">Nothing yet</p>'}</div>`, () => {});
  $('#pushon', d)?.addEventListener('click', async e => { const b = e.target; if (await act(b, turnOnPush, 'Notifications are on')) b.remove(); });
  $$('.nlist a', d).forEach(a => a.addEventListener('click', () => d.close()));
  await api('POST', '/api/notifications/read', {}).catch(() => {}); unread = 0; badge();
}
const ROLE_NAME = { head: 'Manager', bro: 'Employee' };
const person = a => `<b>${esc(a.name)}</b>${a.name === ROLE_NAME[a.role] ? '' : `<span>${ROLE_NAME[a.role]}</span>`}`;
const accountRow = a => `<button type="button" class="acct ${a.role}" data-to="${a.id}" ${a.id === me?.id ? 'aria-current="true"' : ''}><i ${tint(a.id, a.role)}>${esc(a.name[0].toUpperCase())}</i><div>${person(a)}</div>${a.id === me?.id ? svg('done') : ''}</button>`;
async function switchTo(id) {
  if (busy || sending) return toast('Wait for the upload', true);
  if (await act(null, () => api('POST', '/api/switch', { id }))) { forget(); location.hash = '#/'; location.reload(); }
}
// On a phone, Users and Dashboard live under Settings. A computer shows both in the side bar.
const upTo = `<a class="up" href="#/settings">${svg('back')}<span>Settings</span></a>`;
function settingsPage() {
  const row = (p, i, t) => `<div class="vid user"><span class="ic">${svg(i)}</span><div><div class="t"><a class="open" href="#/${p}">${t}</a></div></div><div class="end">${svg('next')}</div></div>`;
  return { async load() { $('#main').innerHTML = top_('Settings') + `<section class="hold plainlist">${row('users', 'users', 'Users')}${row('dashboard', 'home', 'Dashboard')}${row('saved', 'save', 'Saved')}</section>`; } };
}
function profilePage() {
  return { async load() {
    if ($('#pname')) return; // nothing here changes by itself, and someone may be typing
    const push = canPush && window.isSecureContext, head = me.role === 'head';
    $('#main').innerHTML = top_('Profile') + `<div class="profile"><div class="id ${me.role}"><i ${tint(me.id, me.role)}>${esc(me.name[0].toUpperCase())}</i><div><b>${ROLE_NAME[me.role]}</b><span class="num">${esc(me.phone)}</span></div></div>
      <form id="pname"><label class="field">Name<input name="name" maxlength="40" value="${esc(me.name)}" autocomplete="name" required></label><button class="btn" disabled>Save name</button></form>
      ${head ? `<h2 class="sec">Switch user</h2><div class="accts">${cfg.accounts.map(accountRow).join('')}<button type="button" class="acct" id="other"><i>+</i><div><b>Login another user</b></div></button></div>` : ''}
      <div class="links">${push ? `<button class="btn light" id="pushon">${Notification.permission === 'granted' ? 'Notifications are on' : 'Turn on notifications'}</button>` : ''}${installEvent ? '<button class="btn light" id="install">Install app</button>' : ''}<button class="btn light" id="out">Logout</button></div></div>`;
    const f = $('#pname'), save = $('button', f), name = f.elements.name;
    f.oninput = () => { save.disabled = !name.value.trim() || name.value.trim() === me.name; };
    f.onsubmit = async e => { e.preventDefault(); if (await act(save, () => api('POST', '/api/profile', { name: name.value.trim() }))) location.reload(); };
    $$('[data-to]').forEach(b => b.onclick = () => { if (Number(b.dataset.to) !== me.id) switchTo(Number(b.dataset.to)); });
    $('#other')?.addEventListener('click', () => { if (busy) return toast('Wait for the upload', true); page?.leave?.(); page = null; login(true); });
    $('#pushon')?.addEventListener('click', e => { const b = e.currentTarget; act(b, turnOnPush, 'Notifications are on').then(ok => { if (ok) b.textContent = 'Notifications are on'; }); });
    $('#install')?.addEventListener('click', e => { installEvent.prompt(); installEvent = null; e.target.hidden = true; });
    $('#out').addEventListener('click', async () => {
      if (busy || sending) return toast('Wait for the upload', true);
      let endpoint; try { const x = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription(); endpoint = x?.endpoint; await x?.unsubscribe(); } catch {}
      await api('POST', '/api/logout', { endpoint }).catch(() => {}); forget(); location.hash = '#/'; location.reload();
    });
  } };
}

/* ---------- sign in ---------- */
function login(back) {
  app.innerHTML = `<div class="login"><form><div class="brand"><img src="/logo.png" alt=""></div><h1>Login</h1>
    <label class="field">Phone number<input name="phone" type="tel" inputmode="tel" autocomplete="username" required></label>
    <label class="field">PIN<input name="pin" class="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="current-password" required></label>
    <p class="err" role="alert"></p><button class="btn">Login</button>${back ? '<button type="button" class="plain" id="goback">Back</button>' : ''}</form></div>`;
  $('#goback')?.addEventListener('click', () => { app.innerHTML = ''; render(); });
  $('form').addEventListener('submit', async e => {
    e.preventDefault(); const b = $('.btn'); b.disabled = true;
    try { await api('POST', '/api/login', Object.fromEntries(new FormData(e.target))); forget(); if (path()[0] !== 'share') location.hash = '#/'; pinged = false; unread = 0; await start(); }
    catch (x) { $('.err').textContent = x.message; $('[name=pin]').value = ''; b.disabled = false; $('[name=pin]').focus(); }
  });
  $('[name=phone]').focus();
}

/* ---------- people ---------- */
// Every employee keeps one colour everywhere, so a face is known at a glance. Managers are orange.
const FACES = ['#2563B8', '#B3325F', '#12795A', '#7A3FC2', '#8A5A14', '#0E7490', '#4338A8', '#4B5563'];
const tint = (id, role = 'bro') => role === 'bro' ? `style="background:${FACES[id % FACES.length]};color:#fff;box-shadow:none"` : '';
const face = (name, id, role = 'bro') => `<i class="face ${role}" ${tint(id, role)} aria-hidden="true">${esc((name || '?')[0].toUpperCase())}</i>`;
const by = (name, id) => name ? `<span class="by" ${me.role === 'head' ? `data-person="${id}"` : ''}>${face(name, id)}${esc(name)}</span>` : '';

/* ---------- lists ---------- */
const thumb = v => v.version_id ? `<img class="thumb" src="/media/${v.version_id}/thumb" alt="" loading="lazy">` : `<span class="thumb">${svg('film')}</span>`;
const meta = (v, more = []) => `<div class="meta">${[
  ...more, v.category && esc(v.category),
  v.deadline && !['approved', 'posted'].includes(v.status) && `<span class="${isLate(v) ? 'late' : ''}">${isLate(v) ? 'Late, ' : 'Due '}${dayText(v.deadline)}</span>`,
].filter(Boolean).map(x => x.startsWith('<') ? x : `<span>${x}</span>`).join('')}</div>`;
const urgent = v => v.urgent && !['approved', 'posted'].includes(v.status) ? '<span class="flag">Urgent</span>' : '';
// Raw download: opened by clicking, sure only after the employee confirms it.
const taken = v => v.downloads.find(d => d.user_id === v.assignee_id);
const got = v => { const d = taken(v); return !v.has_raw || !v.assignee_id ? '' : d?.ok ? `<span class="got">Downloaded ${dayText(d.at)}</span>` : `<span class="got no">${d ? 'Download not confirmed' : 'Not downloaded'}</span>`; };
const rawButtons = v => { const d = taken(v); if (!v.has_raw) return '';
  return `<a class="btn small ${d ? 'light' : ''}" href="/api/videos/${v.id}/raw" ${v.raw_name ? '' : 'target="_blank" rel="noopener"'} data-dl>${v.raw_name ? 'Download' : 'Open link'}</a>${d && !d.ok ? `<button type="button" class="btn small" data-got="${v.id}">I downloaded it</button>` : ''}`; };
function wireRaw(root) {
  $$('[data-dl]', root).forEach(b => b.onclick = () => setTimeout(refresh, 900));
  $$('[data-got]', root).forEach(b => b.onclick = async () => { await act(b, () => api('POST', `/api/videos/${b.dataset.got}/downloaded`, {}), 'Download confirmed'); refresh(); });
}
// The one thing this person should do next with a project, or nothing if it is someone else's turn.
const nextStep = v => me.role === 'head'
  ? { review: `Review V${v.version}`, approved: !v.got_at ? 'Download' : !v.insta_at ? 'Upload on Instagram' : 'Add Instagram link' }[v.status]
  : { editing: v.own ? 'Upload V1' : '', changes: v.open_notes ? `Fix ${many(v.open_notes, 'change')}` : `Upload V${v.version + 1}` }[v.status];
const STAGES = ['review', 'changes', 'approved', 'posted'];
const track = (v, big) => { const at = STAGES.indexOf(v.status); return at < 0 ? '' : `<ol class="track ${big ? 'big' : ''}" aria-label="${STATUS[v.status]}">${STAGES.map((k, i) =>
  `<li class="${i < at ? 'past' : i === at ? `cur ${k}` : ''}" ${i === at ? 'aria-current="step"' : ''}>${big ? { review: 'Review', changes: 'Changes', approved: 'Approved', posted: 'Instagram' }[k] : ''}</li>`).join('')}</ol>`; };
// Every project carries its own menu; the lists remember what they showed.
const seen = new Map();
const vdots = v => { seen.set(v.id, v); return dots(`Options for ${v.title}`, `data-vm="${v.id}"`); };
const finished = v => ['approved', 'posted'].includes(v.status);
const alone = v => v.hidden ? '<span class="got no">No manager yet</span>' : '';
document.addEventListener('click', e => { const b = e.target.closest('[data-vm]'); if (b) projectMenu(b, seen.get(Number(b.dataset.vm))); });
function projectMenu(from, v) {
  const gone = async () => { await api('DELETE', `/api/videos/${v.id}`); toast('Deleted'); if (path()[0] === 'v') location.hash = '#/'; };
  const del = { icon: 'bin', text: 'Delete project', bad: true, go: () => confirmBox(`Delete "${v.title}" and all its files forever?`, 'Delete forever', gone) };
  menu(from, v.title, me.role === 'head' ? [{ icon: 'pen', text: 'Edit project', go: () => editProject(v) }, del]
    : [{ icon: 'pen', text: 'Rename', go: () => renameProject(v) }, ...v.own && !finished(v) ? [{ icon: 'person', text: v.hidden ? 'Add manager' : 'Change manager', go: () => managerForm(v) }, del] : []]);
}
const renameProject = v => modal(`<h2>Rename</h2><label class="field">File name<input name="title" maxlength="120" value="${esc(v.title)}" required></label>${foot('Save')}`, async f => { await api('PATCH', `/api/videos/${v.id}`, { title: f.title }); toast('Renamed'); });
const managers = async () => (await api('GET', '/api/managers')).map(u => [u.id, u.name]);
async function managerForm(v) {
  let list; try { list = await managers(); } catch (e) { return toast(e.message, true); }
  modal(`<h2>${v.hidden ? 'Add manager' : 'Change manager'}</h2>${choose('Manager', 'manager_id', list, v.manager_id ?? (list.length === 1 ? list[0][0] : ''), { required: true })}${foot(v.hidden ? 'Add' : 'Save')}`,
    async f => { await api('PUT', `/api/videos/${v.id}/manager`, f); toast(`${list.find(m => String(m[0]) === f.manager_id)[1]} can see it now`); });
}
function editProject(v) {
  api('GET', '/api/employees').then(us => {
    modal(`<h2>Edit project</h2><label class="field">File name<input name="title" maxlength="120" value="${esc(v.title)}" required></label>
      ${pickCategory(v.category, { first: 'Not set' })}<label class="field">Deadline<input type="date" name="deadline" value="${esc(v.deadline)}"></label>
      ${['raw', 'editing', 'changes'].includes(v.status) ? choose('Employee', 'assignee_id', us.map(u => [u.id, u.name]), v.assignee_id, { first: 'Nobody' }) : ''}
      <label class="check"><input type="checkbox" name="urgent" ${v.urgent ? 'checked' : ''}>Urgent</label>${foot('Save')}`,
    async f => { await api('PATCH', `/api/videos/${v.id}`, { ...f, urgent: !!f.urgent }); toast('Saved'); });
  }).catch(e => toast(e.message, true));
}
const videoRow = v => `<div class="item"><a class="row" href="#/v/${v.id}">${thumb(v)}<div><div class="t">${esc(v.title)}</div>${meta(v, [me.role === 'head' ? by(v.bro, v.assignee_id) : '', urgent(v), alone(v), newChat(v)])}</div><div class="end">${status(v)}</div></a>${vdots(v)}</div>`;
const card = v => `<div class="item"><a class="card" href="#/v/${v.id}">${thumb(v)}<div>${status(v)}<h3>${esc(v.title)}</h3>${meta(v, [me.role === 'head' ? by(v.bro, v.assignee_id) : '', urgent(v), alone(v), newChat(v)])}<span class="btn">${nextStep(v)}</span></div></a>${vdots(v)}</div>`;
const rows = (list, empty) => list.length ? `<div class="rows">${list.map(videoRow).join('')}</div>` : `<div class="empty">${empty}</div>`;

const clientOf = category => cfg.categories.find(c => c.name === category)?.client || '';
const clients = () => [...new Set(cfg.categories.map(c => c.client).filter(Boolean))].sort();
const find = { text: '', client: '' }; // stays while moving between tabs and videos
function projectsPage(tab) {
  const TABS = [['', 'All'], ['review', 'Review'], ['changes', 'Changes'], ['approved', 'Approved'], ['posted', 'Instagram']];
  const NONE = { review: 'Nothing to review', changes: 'No changes waiting', approved: 'Nothing approved and waiting', posted: 'Nothing on Instagram yet' };
  if (!TABS.some(t => t[0] === tab)) tab = '';
  let vs = [];
  const groups = list => {
    const mine = list.filter(nextStep), rest = list.filter(v => !nextStep(v));
    return (mine.length ? `<h2 class="sec">Your turn <b class="count">${mine.length}</b></h2><div class="cards">${mine.map(card).join('')}</div>` : '')
      + (rest.length ? `${mine.length || !tab ? `<h2 class="sec">${mine.length ? 'Others' : 'All done for now'}</h2>` : ''}${rows(rest)}` : '');
  };
  function draw() {
    const words = find.text.toLowerCase().split(/\s+/).filter(Boolean), on = words.length || find.client;
    const hits = vs.filter(v => (!find.client || clientOf(v.category) === find.client) && words.every(w => `${v.title} ${v.bro || ''} ${v.category || ''}`.toLowerCase().includes(w)));
    const list = hits.filter(v => !tab || v.status === tab).sort((a, b) => !!nextStep(b) - !!nextStep(a) || b.urgent - a.urgent || b.updated_at - a.updated_at);
    $('.seg').innerHTML = TABS.map(([k, t]) => { const n = k ? hits.filter(v => v.status === k).length : hits.length; return `<a href="#/p/${k}" class="${n ? '' : 'zero'}" ${k === tab ? 'aria-current="page"' : ''}><span>${t}</span><b>${n}</b></a>`; }).join('');
    $('#plist').innerHTML = list.length ? groups(list)
      : on ? '<div class="empty"><p>No match</p><button class="btn light" id="clear">Clear search</button></div>'
      : tab ? `<div class="empty"><p>${NONE[tab]}</p><a class="btn light" href="#/">All projects</a></div>`
      : `<div class="empty"><p>No projects yet</p>${me.role === 'head' ? '<button class="btn" id="first">Add raw video</button>' : '<a class="btn" href="#/raw">Raw videos</a>'}</div>`;
    $('#clear')?.addEventListener('click', () => { find.text = find.client = ''; $('#ptext').value = $('#pclient').value = ''; draw(); });
    $('#first')?.addEventListener('click', () => addRaw());
  }
  return { async load() {
    vs = (await api('GET', '/api/videos')).filter(v => v.version || v.own); // raw videos from the manager wait on their own page
    if (!$('#plist')) {
      $('#main').innerHTML = top_('Projects', me.role === 'bro' ? '<button class="btn" id="own">New edit</button>' : '')
        + `<div class="filters one"><input type="search" id="ptext" placeholder="Search" aria-label="Search projects" value="${esc(find.text)}"><select id="pclient" aria-label="Client"></select></div><nav class="seg"></nav><div id="plist"></div>`;
      $('#own')?.addEventListener('click', newEdit);
      $('#ptext').oninput = e => { find.text = e.target.value; draw(); }; $('#pclient').onchange = e => { find.client = e.target.value; draw(); };
    }
    const cs = clients(), sel = $('#pclient'); if (!cs.includes(find.client)) find.client = '';
    if (sel.dataset.k !== cs.join('|')) { sel.dataset.k = cs.join('|'); sel.innerHTML = options(cs, find.client, 'All clients'); }
    sel.hidden = !cs.length; $('.filters').hidden = !vs.length;
    draw();
  } };
}
async function newEdit() {
  let list; try { list = await managers(); } catch (e) { return toast(e.message, true); }
  modal(`<h2>New edit</h2><label class="field">File name<input name="title" maxlength="120" required></label>${pickCategory('', { required: true })}${choose('Manager', 'manager_id', list, '', { first: 'Add later' })}${foot('Next')}`,
    async f => { const { id } = await api('POST', '/api/own', f); location.hash = `#/v/${id}`; });
}

function dashboard() {
  let st = '', text = '', bro = '', category = '', vs = [], stats = [], drawn = false;
  const list = () => vs.filter(v => (!st || v.status === st) && (!bro || v.bro === bro) && (!category || v.category === category) && v.title.toLowerCase().includes(text.toLowerCase()));
  function draw() {
    $('.strip').innerHTML = Object.entries(STATUS).map(([k, t]) => `<button class="${k}${vs.some(v => v.status === k) ? '' : ' zero'}" data-s="${k}" ${st ? `aria-pressed="${st === k}"` : ''}><b>${vs.filter(v => v.status === k).length}</b><span>${t}</span></button>`).join('');
    $('#list').innerHTML = rows(list(), vs.length ? '<p>No match</p><button class="btn light" id="clear">Clear search</button>' : '<p>No videos yet</p><button class="btn" id="first">Add raw video</button>');
    $('.filters').hidden = !vs.length; $('#first')?.addEventListener('click', () => addRaw());
    $('#clear')?.addEventListener('click', () => { st = text = bro = category = ''; $('.filters input').value = $('#fb').value = $('#fc').value = ''; draw(); });
  }
  return { async load() {
    [vs, stats] = await Promise.all([api('GET', '/api/videos'), api('GET', '/api/stats')]);
    if (!drawn) {
      $('#main').innerHTML = upTo + top_('Dashboard') + `<div class="strip"></div>
        <div class="filters"><input type="search" placeholder="Search" aria-label="Search"><select id="fb" aria-label="Employee"></select><select id="fc" aria-label="Category">${catOptions( '', 'All categories')}</select></div><div id="list"></div><div id="prob"></div>`;
      $('.strip').onclick = e => { const b = e.target.closest('button'); if (b) { st = st === b.dataset.s ? '' : b.dataset.s; draw(); } };
      $('.filters input').oninput = e => { text = e.target.value; draw(); };
      $('#fb').onchange = e => { bro = e.target.value; draw(); }; $('#fc').onchange = e => { category = e.target.value; draw(); };
      drawn = true;
    }
    $('#fb').innerHTML = options([...new Set(vs.map(v => v.bro).filter(Boolean))].sort(), bro, 'All employees');
    draw();
    const names = [...new Set(stats.map(s => s.bro))], tags = cfg.tags.filter(t => stats.some(s => s.tag === t));
    $('#prob').innerHTML = names.length ? `<h2 class="sec">Repeat problems</h2><div class="scroll"><table class="stack"><tr><th>Employee</th>${tags.map(t => `<th class="num">${t}</th>`).join('')}</tr>
      ${names.map(n => { const g = t => stats.find(s => s.bro === n && s.tag === t)?.n || 0, mx = Math.max(...tags.map(g)); return `<tr><td><b>${esc(n)}</b></td>${tags.map(t => `<td data-l="${t}" class="num ${g(t) === mx && mx > 1 ? 'hot' : ''}">${g(t) || ''}</td>`).join('')}</tr>`; }).join('')}</table></div>` : '';
  } };
}
/* ---------- client tasks ---------- */
const monthName = m => new Date(`${m}-01T00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const monthStep = (m, by) => { const d = new Date(`${m}-01T00:00`); d.setMonth(d.getMonth() + by); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
// One block for each video of the month: black is approved, grey is being made.
const blocks = t => { const n = Math.max(t.qty, t.done.length), busy = t.work.filter(v => v.status !== 'raw').length;
  return `<div class="blocks" style="--n:${n}" role="img" aria-label="${t.done.length} of ${t.qty} approved">${Array.from({ length: n }, (_, i) => `<i class="${i < t.done.length ? 'on' : i < t.done.length + busy ? 'half' : ''}"></i>`).join('')}</div>`; };
// How far this month's work should be by now, if videos were spread evenly over the month.
const pace = t => { if (t.month !== t.now || t.done.length >= t.qty) return null; const d = new Date(), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return { late: Math.max(0, Math.floor(t.qty * (d.getDate() - 1) / days) - t.done.length), left: days - d.getDate() + 1 }; };
const mood = t => { const p = pace(t); return t.done.length >= t.qty ? '<em class="ok">Complete</em>' : !p ? `<em>${t.qty - t.done.length} not done</em>` : p.late ? `<em class="late">${p.late} behind</em>` : '<em class="ok">On track</em>'; };
const daysLeft = t => { const p = pace(t); return p ? `<span class="days">${p.left === 1 ? 'Last day' : `${p.left} days left`}</span>` : ''; };
const tally = t => `<div class="tally"><b>${t.done.length}</b><span>/ ${t.qty}</span>${mood(t)}</div>`;
function tasksPage() {
  return { async load() {
    const ts = await api('GET', '/api/tasks'), head = me.role === 'head';
    $('#main').innerHTML = top_('Groups', head && ts.length ? '<button class="btn" id="add">Add group</button>' : '') + (ts.length
      ? `<h2 class="sec">${monthName(ts[0].now)}${daysLeft({ ...ts[0], done: [], qty: 1 })}</h2><div class="cards tasks">${ts.map(t => `<a class="task" href="#/tasks/${t.id}"><h3>${esc(t.client)}</h3><div class="meta"><span>${esc(t.service)}</span></div>${tally(t)}${blocks(t)}<div class="meta">${t.members.map(m => by(m.name, m.id)).join('')}</div></a>`).join('')}</div>`
      : `<div class="empty"><p>No groups yet</p>${head ? '<button class="btn" id="add">Add group</button>' : '<a class="btn light" href="#/raw">Raw videos</a>'}</div>`);
    $('#add')?.addEventListener('click', () => taskForm());
  } };
}
function taskPage(id) {
  let month = '';
  const row = v => { const done = ['approved', 'posted'].includes(v.status);
    const inner = `${thumb(v)}<div><div class="t">${esc(v.title)}</div><div class="meta">${[v.category, done ? dayText(v.approved_at) : ''].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}${v.assignee_id !== me.id ? by(v.bro, v.assignee_id) : ''}</div></div><div class="end">${status(v)}</div>`;
    return v.open ? `<div class="item"><a class="row" href="#/v/${v.id}">${inner}</a>${vdots(v)}</div>` : `<div class="row">${inner}</div>`; };
  const part = (title, list) => list.length ? `<section><h2>${title} <span>${list.length}</span></h2><div class="rows">${list.map(row).join('')}</div></section>` : '';
  const split = (title, list) => `<section><h2>${title}</h2><dl>${list.map(([name, n, id]) => `<div class="${n ? '' : 'zero'}"><dt>${id ? by(name, id) : esc(name)}</dt><dd>${n}</dd></div>`).join('')}</dl></section>`;
  return { async load() {
    const t = await api('GET', `/api/tasks/${id}${month ? `?month=${month}` : ''}`), head = me.role === 'head';
    const making = t.work.filter(v => v.status !== 'raw').length, rest = Math.max(0, t.qty - t.done.length - making);
    const key = (cls, n, name) => `<li class="${n ? '' : 'zero'}"><i class="${cls}"></i><b>${n}</b>${name}</li>`;
    $('#main').innerHTML = `<a class="back" href="#/tasks">${svg('back')}<span>Groups</span></a>` + top_(t.client, head ? `<button class="btn small" id="addfor">Add video</button>${dots('Group options', 'id="more"')}` : '')
      + `<div class="meta"><span>${esc(t.service)}</span></div>`
      + `<section class="goal"><div class="month"><h2>${monthName(t.month)}${daysLeft(t)}</h2>${t.first < t.now ? `<button aria-label="Month before" data-m="-1" ${t.month <= t.first ? 'disabled' : ''}>${svg('back')}</button><button aria-label="Next month" data-m="1" ${t.month >= t.now ? 'disabled' : ''}>${svg('next')}</button>` : ''}</div>
        ${tally(t)}${blocks(t)}
        <ul>${key('on', t.done.length, 'Approved')}${key('half', making, 'In work')}${key('', rest, t.month === t.now ? 'To start' : 'Not done')}</ul></section>
      <div class="plan"><div>${part('In work', t.work.filter(v => v.status !== 'raw')) + part('Not taken', t.work.filter(v => v.status === 'raw')) + part('Approved', t.done) || `<div class="empty"><p>No videos ${t.month === t.now ? 'yet' : 'this month'}</p>${t.month !== t.now ? '' : head ? '<button class="btn" id="addfor2">Add raw video</button>' : '<a class="btn" href="#/raw">Raw videos</a>'}</div>`}</div>
        <aside>${split('Tags', t.tags.map(x => [x, t.done.filter(v => v.category === x).length]))}${split('Employees', t.members.map(m => [m.name, m.done, m.id]))}</aside></div>`;
    $$('[data-m]').forEach(b => b.onclick = () => { month = monthStep(t.month, Number(b.dataset.m)); refresh(); });
    $('#more')?.addEventListener('click', e => menu(e.currentTarget, t.client, [{ icon: 'pen', text: 'Edit group', go: () => taskForm(t) }, { icon: 'bin', text: 'Delete group', bad: true, go: () => deleteTask(t) }])); $$('#addfor, #addfor2').forEach(b => b.onclick = () => addRaw(t));
  } };
}
async function taskForm(t) {
  let team; try { team = await api('GET', '/api/employees'); cfg.categories = (await api('GET', '/api/me')).categories; } catch (e) { return toast(e.message, true); }
  const on = new Set(t?.tags || []), all = [...new Set([...on, ...cfg.categories.filter(c => !c.client).map(c => c.name)])];
  const d = modal(`<h2>${t ? 'Edit group' : 'Add group'}</h2>
    <label class="field">Client<input name="client" maxlength="60" value="${esc(t?.client)}" autocomplete="off" required></label>
    ${choose('Service', 'service', cfg.services, t?.service || cfg.services[0], { required: true })}<label class="field">Videos a month<input name="qty" type="number" inputmode="numeric" min="1" max="1000" value="${t?.qty || ''}" required></label>
    <div class="field"><span id="tl">Tags</span><div class="chips" id="tags" role="group" aria-labelledby="tl"></div><div class="addtag"><input id="newtag" maxlength="40" placeholder="New tag" aria-label="New tag" autocomplete="off"><button type="button" class="btn light" id="addtag">Add</button></div></div>
    <div class="field"><span id="el">Employees</span><div class="chips" role="group" aria-labelledby="el">${team.map(u => `<label><input type="checkbox" name="m" value="${u.id}" ${t?.members.some(m => m.id === u.id) ? 'checked' : ''}><span>${esc(u.name)}</span></label>`).join('')}</div></div>
    ${foot('Save')}`, async f => {
    addTag();
    await api(t ? 'PUT' : 'POST', t ? `/api/tasks/${t.id}` : '/api/tasks', { client: f.client, service: f.service, qty: f.qty, tags: $$('#tags input:checked', d).map(x => x.value), members: $$('[name=m]:checked', d).map(x => x.value) });
    cfg.categories = (await api('GET', '/api/me')).categories; toast('Saved');
  });
  const box = $('#tags', d), nt = $('#newtag', d);
  const chip = (x, yes) => box.insertAdjacentHTML('beforeend', `<label><input type="checkbox" value="${esc(x)}" ${yes ? 'checked' : ''}><span>${esc(x)}</span></label>`);
  all.forEach(x => chip(x, on.has(x)));
  function addTag() { const x = nt.value.trim(); if (!x) return; const old = $$('input', box).find(i => i.value.toLowerCase() === x.toLowerCase()); if (old) old.checked = true; else chip(x, true); nt.value = ''; }
  $('#addtag', d).onclick = () => { addTag(); nt.focus(); };
  nt.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } };
}
const deleteTask = t => confirmBox(`Delete the ${t.client} group? Videos stay.`, 'Delete group', async () => { await api('DELETE', `/api/tasks/${t.id}`); toast('Deleted'); location.hash = '#/tasks'; });

function rawPage() {
  const picked = new Set(); let to = '', view = '', raw = [], extra = [];
  const head = me.role === 'head';
  return { async load() {
    const got2 = await Promise.all([api('GET', '/api/raw'), api('GET', head ? '/api/employees' : '/api/videos')]);
    if (document.activeElement?.matches('[data-give], #to')) return; // someone is choosing right now
    [raw, extra] = got2; draw();
  }, leave() { $('#main')?.classList.remove('picking'); } };
  function draw() {
    // what kind of raw file it is, or whether the employee has it already
    const kind = v => v.raw_name ? ['film', bytes(v.raw_size)] : v.has_raw ? ['link', ''] : ['film', ''];
    const state = v => { const d = taken(v); return !v.has_raw ? ['', 'film', ''] : d?.ok ? ['ok', 'done', `Downloaded ${dayText(d.at)}`] : ['no', 'down', d ? 'Download not confirmed' : 'Not downloaded']; };
    const line = v => `<div class="t">${head || v.assignee_id === me.id ? `<a href="#/v/${v.id}">${esc(v.title)}</a>` : esc(v.title)}</div>`;
    const item = (v, end, { lead, first = '' } = {}) => `<div class="vid m ${end ? '' : 'noend'}">${lead || `<span class="ic">${svg(kind(v)[0])}</span>`}<div>${line(v)}${meta(v, [first, urgent(v), kind(v)[1]])}</div>${end ? `<div class="end">${end}</div>` : ''}${head || v.assignee_id === me.id ? vdots(v) : ''}</div>`;
    const given = v => { const [cls, ic, text] = state(v); return item(v, '', { lead: `<span class="ic ${cls}">${svg(ic)}</span>`, first: text && `<span class="got ${cls}">${text}</span>` }); };
    const free = raw.filter(v => v.status === 'raw'), out = raw.filter(v => v.status === 'editing'), team = extra.map?.(u => [u.id, u.name]);
    for (const id of picked) if (!free.some(v => v.id === id)) picked.delete(id);
    const box = (cls, title, n, list, side = '') => `<section class="hold ${cls}"><h2>${title}<b class="${n ? '' : 'zero'}">${n}</b>${side}</h2>${list.join('')}</section>`;
    let html = '';
    if (head) {
      if (view !== 'given' && free.length) html += box('free', 'Not given', free.length, free.map(v => item(v, `<select data-give="${v.id}" aria-label="Give ${esc(v.title)} to">${options(team, '', 'Give to')}</select>`,
        free.length > 1 ? { lead: `<label class="tick"><input type="checkbox" data-pick="${v.id}" aria-label="Select ${esc(v.title)}"></label>` } : {})), free.length > 1 ? '<button class="plain" id="allraw"></button>' : '');
      if (view !== 'free' && out.length) {
        const people = new Map(team.map(([id, name]) => [id, { id, name, list: [] }]));
        for (const v of out) { if (!people.has(v.assignee_id)) people.set(v.assignee_id, { id: v.assignee_id, name: v.bro, list: [] }); people.get(v.assignee_id).list.push(v); }
        html += [...people.values()].sort((x, y) => y.list.length - x.list.length).map(p => box(p.list.length ? '' : 'none', `<a class="whose" href="#/users/${p.id}">${face(p.name, p.id)}<span>${esc(p.name)}</span></a>`, p.list.length, p.list.map(given))).join('');
      }
      if (raw.length) html = `<nav class="seg three">${[['', 'All', raw.length], ['free', 'Not given', free.length], ['given', 'Given', out.length]].map(([k, t, n]) => `<a href="#/raw" data-view="${k}" class="${n ? '' : 'zero'}" ${k === view ? 'aria-current="page"' : ''}><span>${t}</span><b>${n}</b></a>`).join('')}</nav>`
        + (html || `<div class="empty"><p>${view === 'free' ? 'All given' : 'Nothing given yet'}</p></div>`);
    } else {
      const mine = extra.filter(v => v.status === 'editing' && !v.own), others = out.filter(v => v.assignee_id !== me.id);
      if (mine.length) html += box('', 'Yours', mine.length, mine.map(v => { const [cls, ic, text] = state(v);
        return item(v, `${rawButtons(v)}${!v.has_raw || taken(v)?.ok ? `<a class="btn small" href="#/v/${v.id}">Upload V1</a>` : ''}`, { lead: `<span class="ic ${cls}">${svg(ic)}</span>`, first: text && `<span class="got ${cls}">${text}</span>` }); }));
      if (free.length) html += box('free', 'Free to take', free.length, free.map(v => item(v, `<button class="btn small" data-take="${v.id}">Take</button>`)));
      if (others.length) html += box('', 'Taken by others', others.length, others.map(v => item(v, '', { lead: face(v.bro, v.assignee_id), first: `<b>${esc(v.bro)}</b>` })));
    }
    $('#main').innerHTML = top_('Raw videos', head && html ? '<button class="btn" data-add>Add</button>' : '')
      + (html || `<div class="empty"><p>No raw videos</p>${head ? '<button class="btn" data-add>Add raw video</button>' : '<button class="btn" id="own">New edit</button>'}</div>`)
      + (head && view !== 'given' && free.length > 1 ? `<div class="givebar" hidden><b></b><select id="to" aria-label="Give selected to">${options(team, to, 'Give to')}</select><button class="btn small" id="give">Give</button></div>` : '');
    $$('[data-view]').forEach(a => a.onclick = e => { e.preventDefault(); view = a.dataset.view; picked.clear(); $('#main').classList.remove('picking'); draw(); });
    $('[data-add]')?.addEventListener('click', () => addRaw()); $('#own')?.addEventListener('click', newEdit); wireRaw($('#main'));
    $$('[data-take]').forEach(b => b.onclick = async () => { await act(b, () => api('POST', `/api/videos/${b.dataset.take}/take`, {}), 'It is yours'); refresh(); });
    $$('[data-give]').forEach(b => b.onchange = async () => { const name = b.selectedOptions[0].textContent; b.blur(); await act(b, () => api('PATCH', `/api/videos/${b.dataset.give}`, { assignee_id: b.value }), `Given to ${name}`); refresh(); });
    if (!$('.givebar')) return;
    const bar = () => {
      const all = picked.size === free.length;
      $('.givebar').hidden = !picked.size; $('.givebar b').textContent = `${picked.size} selected`; $('#give').disabled = !to;
      $('#allraw').textContent = all ? 'Clear' : 'Select all'; $('#main').classList.toggle('picking', !!picked.size);
      $$('[data-pick]').forEach(c => c.checked = picked.has(Number(c.dataset.pick)));
    };
    $$('[data-pick]').forEach(c => c.onchange = () => { const id = Number(c.dataset.pick); c.checked ? picked.add(id) : picked.delete(id); bar(); });
    $('#allraw').onclick = () => { const all = picked.size === free.length; picked.clear(); if (!all) free.forEach(v => picked.add(v.id)); bar(); };
    $('#to').onchange = e => { to = e.target.value; e.target.blur(); bar(); };
    $('#give').onclick = async e => {
      const n = picked.size, name = $('#to').selectedOptions[0].textContent; let r;
      if (await act(e.target, async () => { r = await api('POST', '/api/give', { ids: [...picked], assignee_id: to }); })) { picked.clear(); to = ''; toast(r.given < n ? `${r.given} given, ${n - r.given} already taken` : `${many(n, 'video')} given to ${name}`); }
      refresh();
    };
    bar();
  }
}
// for a client task: only its tags and its employees, and the tag is needed so the video counts
async function addRaw(task) {
  let files = [], team = [];
  try { team = await api('GET', '/api/employees'); if (task) team = team.filter(u => task.members.some(m => m.id === u.id)); } catch (e) { return toast(e.message, true); }
  const d = modal(`<h2>${task ? `Add for ${esc(task.client)}` : 'Add raw videos'}</h2>
    <label class="field">Links, one per line<textarea name="links" placeholder="Name | https://..."></textarea></label>
    <label class="drop"><span>Or choose files</span><input type="file" multiple accept="${cfg.accept.join()},video/*,audio/*"></label>
    ${choose('Give to', 'assignee_id', team.map(u => [u.id, u.name]), '', { first: 'Anyone can take' })}
    ${task ? choose('Category', 'category', task.tags, task.tags.length === 1 ? task.tags[0] : '', { required: true }) : pickCategory('', { first: 'Not set' })}<label class="field">Deadline<input type="date" name="deadline" min="${today()}"></label>
    <label class="check"><input type="checkbox" name="urgent">Urgent</label><div class="bar" hidden><i></i></div>${foot('Add')}`, async f => {
    const items = f.links.split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
      const m = /^(.*?)[\s|,]*(https?:\/\/\S+)$/i.exec(l); if (!m) throw new Error(`Line ${i + 1} has no link`);
      return { title: m[1].trim() || `Raw video ${dayText(Date.now())}${i ? ` (${i + 1})` : ''}`, link: m[2] };
    });
    if (!items.length && !files.length) throw new Error('Add a link or a file');
    busy = true; $('.bar', d).hidden = !files.length;
    try {
      const total = files.reduce((a, x) => a + x.size, 0); let before = 0;
      for (const x of files) { items.push({ title: x.name.replace(/\.[^.]+$/, ''), uploadId: await upload(x, p => $('.bar i', d).style.width = `${(before + p * x.size) / total * 100}%`) }); before += x.size; }
      await api('POST', '/api/videos', { items, assignee_id: f.assignee_id, category: f.category, deadline: f.deadline, urgent: !!f.urgent });
    } finally { busy = false; }
    toast('Added');
  });
  dropZone($('.drop', d), fs => { files = fs; $('.drop span', d).textContent = fs.length === 1 ? fs[0].name : `${fs.length} files`; $('.drop', d).classList.add('has'); });
}
function dropZone(el, cb) {
  $('input', el).addEventListener('change', e => { if (e.target.files.length) cb([...e.target.files]); });
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); if (e.dataTransfer.files.length) cb([...e.dataTransfer.files]); });
}

function userForm(u) {
  const ROLE = [['bro', 'Employee'], ['head', 'Manager']];
  return modal(`<h2>${u ? esc(u.name) : 'Add user'}</h2>
    <label class="field">Name<input name="name" maxlength="40" value="${esc(u?.name)}" required></label>
    <label class="field">Phone number<input name="phone" type="tel" inputmode="tel" value="${esc(u?.phone)}" required autocomplete="off"></label>
    ${choose('Role', 'role', ROLE, u?.role || 'bro', { disabled: u?.id === me.id })}
    <label class="field">${u ? 'New PIN' : 'PIN'}<input name="pin" class="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" ${u ? '' : 'required'}></label>
    ${u && u.id !== me.id ? `<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}>Can login</label>` : ''}${foot('Save')}`, async f => {
    if (u && u.id !== me.id) f.active = !!f.active;
    await api(u ? 'PATCH' : 'POST', u ? `/api/users/${u.id}` : '/api/users', f); toast('Saved');
    if (u?.id === me.id) { me.name = f.name; $$('.mine i').forEach(b => b.textContent = f.name[0].toUpperCase()); }
  });
}
function userMenu(from, u, inside) {
  const login = on => confirmBox(on ? `Let ${u.name} login again?` : `Turn off login for ${u.name}?`, on ? 'Turn on' : 'Turn off', async () => { await api('PATCH', `/api/users/${u.id}`, { name: u.name, phone: u.phone, role: u.role, active: on }); toast('Saved'); }, on ? '' : 'warn');
  menu(from, u.name, [u.role === 'bro' && !inside && { icon: 'person', text: 'Open profile', go: () => { location.hash = `#/users/${u.id}`; } }, { icon: 'pen', text: 'Edit', go: () => userForm(u) },
    u.id !== me.id && { icon: 'power', text: u.active ? 'Turn login off' : 'Turn login on', bad: !!u.active, go: () => login(!u.active) }].filter(Boolean));
}
const inTasks = (tasks, u) => tasks.filter(t => t.members.some(m => m.id === u.id));
const nums = (working, approved) => `<div class="nums"><span><b>${working}</b>Working on</span><span><b>${approved}</b>Approved</span></div>`;
function usersPage() {
  return { async load() {
    const [us, tasks] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/tasks')]);
    const taskNames = u => { const l = [...new Set(inTasks(tasks, u).map(t => t.client))]; return `<span class="intask ${l.length ? '' : 'none'}">${svg('task')}${l.length ? esc(l.slice(0, 2).join(', ')) + (l.length > 2 ? ` +${l.length - 2}` : '') : 'No group'}</span>`; };
    const row = u => `<div class="vid user ${u.active ? '' : 'off'}">${face(u.name, u.id, u.role)}<div><div class="t">${u.role === 'bro' ? `<a class="open" href="#/users/${u.id}">${esc(u.name)}</a>` : esc(u.name)}</div><div class="meta"><span class="num">${esc(u.phone)}</span>${u.active ? u.role === 'bro' ? taskNames(u) : '' : '<span class="flag">Login off</span>'}</div></div>${u.role === 'bro' ? nums(u.working, u.approved) : ''}<div class="end">${dots(`Options for ${u.name}`, `data-u="${u.id}"`)}</div></div>`;
    const group = (title, role) => { const l = us.filter(u => u.role === role); return l.length ? `<section class="hold"><h2>${title}<b>${l.length}</b></h2>${l.map(row).join('')}</section>` : ''; };
    $('#main').innerHTML = upTo + top_('Users', '<button class="btn" id="add">Add user</button>') + group('Employees', 'bro') + group('Managers', 'head');
    $('#add').onclick = () => userForm(); $$('[data-u]').forEach(b => b.onclick = () => userMenu(b, us.find(u => u.id === Number(b.dataset.u))));
  } };
}
// one employee: the client tasks they are in, and what they are editing now
function userPage(id) {
  return { async load() {
    const [us, tasks, vs] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/tasks'), api('GET', '/api/videos')]);
    const u = us.find(x => x.id === id); if (!u) throw new Error('User not found');
    const busyNow = v => v.assignee_id === id && ['editing', 'changes'].includes(v.status);
    const mine = inTasks(tasks, u), work = vs.filter(busyNow);
    const task = t => `<div class="vid user"><span class="ic">${svg('task')}</span><div><div class="t"><a class="open" href="#/tasks/${t.id}">${esc(t.client)}</a></div><div class="meta"><span>${esc(t.service)}</span></div></div>${nums(t.work.filter(busyNow).length, t.members.find(m => m.id === id).done)}<div class="end">${svg('next')}</div></div>`;
    $('#main').innerHTML = `<a class="back" href="#/users">${svg('back')}<span>Users</span></a><header class="top person">${face(u.name, u.id, u.role)}<div><h1>${esc(u.name)}</h1><div class="meta"><span class="num">${esc(u.phone)}</span>${u.active ? '' : '<span class="flag">Login off</span>'}</div></div>${dots('User options', 'id="more"')}</header>`
      + (u.role === 'bro' ? `<section class="hold ${mine.length ? '' : 'none'}"><h2>Groups<b class="${mine.length ? '' : 'zero'}">${mine.length}</b>${mine.length ? `<span class="days">${monthName(mine[0].now)}</span>` : '<a class="btn small" href="#/tasks">Open groups</a>'}</h2>${mine.map(task).join('')}</section>` : '')
      + (work.length ? `<h2 class="sec">Working on <b class="count quiet">${work.length}</b></h2><div class="own">${rows(work)}</div>` : '');
    $('#more').onclick = e => userMenu(e.currentTarget, u, true);
  } };
}

// iPhone Safari ignores the no-zoom setting in the page head, so the pinch itself is stopped.
for (const e of ['gesturestart', 'gesturechange']) document.addEventListener(e, x => x.preventDefault(), { passive: false });

/* ---------- writing on a phone: video on top, text box right above the keyboard ---------- */
let stopTyping = () => {};
function typing(ta) {
  if (innerWidth > 640) return;
  stopTyping();
  const vv = window.visualViewport, root = document.documentElement, full = vv.height; let small = false;
  const fit = () => {
    if (vv.height < full * .8) small = true;
    else if (small && vv.height > full * .92) return ta.blur(); // keyboard was closed with the back button
    root.style.setProperty('--vh', `${vv.height}px`); root.style.setProperty('--vt', `${vv.offsetTop}px`);
    root.style.setProperty('--kb', `${Math.max(0, innerHeight - vv.offsetTop - vv.height)}px`);
  };
  stopTyping = () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); ta.removeEventListener('blur', stopTyping); document.body.classList.remove('typing'); stopTyping = () => {}; };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); ta.addEventListener('blur', stopTyping);
  document.body.classList.add('typing'); fit();
}

/* ---------- video page ---------- */
function videoPage(id, open) {
  const head = me.role === 'head', V = `/api/videos/${id}`;
  let v, ver = null, drawnVer, known = 0, tab = open === 'chat' && wide.matches ? 'chat' : 'notes', talk = null, raf, stopAt = null, poll;
  let mark = { in: null, out: null, off: false }, tags = new Set(), formState = {}, scriptFor, more = false, heads = [];
  const media = () => $('#media');
  const dur = () => ver?.duration || media()?.duration || 0;
  const latest = () => v.versions.at(-1);
  const at = () => media()?.currentTime || 0;
  const notesOf = () => v.notes.filter(n => n.version === ver?.n && n.t_in !== null);
  const closed = n => ['fixed', 'cancelled'].includes(n.state);

  function drawStage() {
    const key = ver ? `${canNote()}:${ver.id}:${ver.state}:${ver.name}:${ver.size}` : 'none';
    if (key !== drawnVer) {
      drawnVer = key; stopAt = null; mark = { in: null, out: null, off: false };
      $('#stage').innerHTML = !ver?.name ? `<div class="wait">No edit yet</div>` : ver.state !== 'ready' ? `<div class="wait">${ver.state === 'processing' ? 'Getting preview ready' : esc(ver.error)}</div>` : `
        <div class="screen"><video id="media" src="/media/${ver.id}/play?s=${ver.size}" ${ver.kind === 'audio' ? `poster="/media/${ver.id}/thumb"` : ''} playsinline preload="auto"></video><div class="vers"></div><div class="hop" hidden></div><div class="now"></div></div>
        <div class="lane"><div class="clips"></div><div class="range" hidden></div><div class="fill"><i></i></div><div class="head"></div></div>
        <div class="ctl"><button class="play" data-c="play" aria-label="Play">${svg('play')}</button><button class="fr" data-c="back" aria-label="Back one frame">−1</button><button class="fr" data-c="fwd" aria-label="Forward one frame">+1</button>
          <div class="time"><b id="tc">0:00.0</b> <span>/ ${clock(ver.duration)}</span></div><button data-c="speed" aria-label="Speed">1x</button>
          ${canNote() ? '<button data-c="in">Mark in</button><button data-c="out">Mark out</button>' : ''}</div>`;
      if (media()) wire();
    }
    const sent = v.versions.filter(x => x.name);
    if ($('.vers')) {
      const ok = x => finished(v) && x.n === v.version;
      $('.vers').innerHTML = sent.length > 1 || finished(v) ? sent.map(x => `<button data-v="${x.id}" class="${ok(x) ? 'ok' : ''}" aria-pressed="${x.id === ver.id}" ${ok(x) ? `aria-label="V${x.n}, approved"` : ''}>V${x.n}${ok(x) ? svg('done') : ''}</button>`).join('') : '';
      $$('.vers button').forEach(b => b.onclick = () => show(v.versions.find(x => x.id === Number(b.dataset.v))));
      // Put overlapping notes on separate tracks.
      const ends = [-1, -1], d = dur() || 1;
      $('.clips').innerHTML = [...notesOf()].sort((a, b) => a.t_in - b.t_in).map(n => {
        const x = n.t_in / d, w = n.t_out === null ? 0 : (n.t_out - n.t_in) / d; let r = ends.findIndex(e => e <= x); if (r < 0) r = ends[0] < ends[1] ? 0 : 1; ends[r] = x + Math.max(w, .015);
        return `<button class="clip ${closed(n) ? 'closed' : ''}" data-n="${n.id}" aria-label="${esc(span(n) + ' ' + n.text)}" style="--c:${tagColour(n.tags)};left:min(${x * 100}%, calc(100% - 9px));width:${w * 100}%;top:${r ? '48%' : '9%'}"></button>`;
      }).join('');
      $$('.clip').forEach(b => { b.onpointerdown = e => e.stopPropagation(); b.onclick = () => jump(v.notes.find(n => n.id === Number(b.dataset.n))); });
    }
    drawHop(); drawMark();
  }
  /* Step through the changes in time order. A new version also steps through the earlier changes that still need a check, without leaving it. */
  let last = null;
  const before = (a, b) => a.t_in - b.t_in || a.id - b.id;
  const hops = () => v.notes.filter(n => n.t_in !== null && (n.version === ver?.n ? n.state !== 'cancelled' : n.version < ver?.n && ['open', 'done', 'cant', 'notfixed'].includes(n.state))).sort(before);
  function drawHop() {
    const el = $('.hop'); if (!el) return;
    const list = hops(), i = list.findIndex(n => n.id === last?.id);
    el.hidden = !list.length; if (!list.length) return;
    if (!el.children.length) { el.innerHTML = `<button aria-label="Previous change" data-h="-1">${svg('back')}</button><span></span><button aria-label="Next change" data-h="1">${svg('next')}</button>`; $$('button', el).forEach(b => b.onclick = () => hop(Number(b.dataset.h))); }
    $('span', el).textContent = i < 0 ? many(list.length, 'change') : `${i + 1} / ${list.length}`;
  }
  function hop(by) {
    const list = hops(), from = last || { t_in: at(), id: by > 0 ? 0 : Infinity }; if (!list.length) return;
    const n = by > 0 ? list.find(x => before(x, from) > 0) || list[0] : list.findLast(x => before(x, from) < 0) || list.at(-1);
    jump(n, true);
    const c = $(`.note[data-n="${n.id}"]`);
    if (c && innerWidth <= 1000) { c.style.scrollMarginTop = `${$('.stage').offsetHeight + 72}px`; c.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }
  const canNote = () => head && (v.status === 'review' || (v.status === 'changes' && more)) && !!ver?.submitted_at;
  function wire() {
    const m = media(), lane = $('.lane');
    const seek = e => { const r = lane.getBoundingClientRect(); stopAt = null; last = null; drawHop(); m.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dur(); mark.off = false; tick(); drawMark(); };
    lane.onpointerdown = e => { lane.setPointerCapture(e.pointerId); m.pause(); seek(e); lane.onpointermove = seek; };
    lane.onpointerup = lane.onpointercancel = () => lane.onpointermove = null;
    m.onclick = () => ctl('play');
    m.onplay = m.onpause = () => { const p = $('[data-c=play]'); if (p) { p.innerHTML = svg(m.paused ? 'play' : 'pause'); p.setAttribute('aria-label', m.paused ? 'Play' : 'Pause'); } if (!m.paused) { mark.off = false; } drawMark(); };
    m.onseeked = () => { tick(); drawMark(); };
    m.onerror = () => toast('This video cannot play here', true);
    $('.ctl').onclick = e => { const b = e.target.closest('[data-c]'); if (b) ctl(b.dataset.c); };
    tick();
  }
  function tick() {
    const m = media(); if (!m) return;
    const t = at(), d = dur() || 1;
    if (stopAt !== null && t >= stopAt) { m.pause(); m.currentTime = stopAt; stopAt = null; }
    $('.lane .head').style.left = `${Math.min(1, t / d) * 100}%`; $('.fill i').style.transform = `scaleX(${Math.min(1, t / d)})`; $('#tc').textContent = clock(t);
    const held = v.notes.find(n => n.id === last?.id && n.version !== ver.n);
    const live = [...notesOf(), ...held ? [held] : []].filter(n => !closed(n) && t >= n.t_in - .05 && t <= (n.t_out ?? n.t_in + 1.5)).slice(0, 2);
    const html = live.map(n => `<div style="--c:${tagColour(n.tags)}">${esc(n.text || n.tags.join(', '))}</div>`).join('');
    if ($('.now').dataset.k !== live.map(n => n.id).join()) { $('.now').dataset.k = live.map(n => n.id).join(); $('.now').innerHTML = html; }
    if (!m.paused) { const p = $('#at'); if (p && mark.in === null) p.textContent = clock(t); }
  }
  const loop = () => { if (media() && !media().paused) tick(); raf = requestAnimationFrame(loop); };
  function ctl(c) {
    const m = media(); if (!m) return;
    if (c === 'play') { stopAt = null; m.paused ? m.play().catch(() => {}) : m.pause(); }
    if (c === 'back' || c === 'fwd') { m.pause(); m.currentTime = Math.min(dur(), Math.max(0, at() + (c === 'fwd' ? 1 : -1) / (ver.fps || 25))); }
    if (c === 'speed') { const s = [1, 1.5, 2, .5], n = s[(s.indexOf(m.playbackRate) + 1) % 4]; m.playbackRate = n; $('[data-c=speed]').textContent = `${n}x`; }
    if (c === 'in') { mark.in = at(); if (mark.out !== null && mark.out <= mark.in) mark.out = null; mark.off = false; drawMark(); }
    if (c === 'out') { m.pause(); mark.out = at(); if (mark.in === null || mark.in >= mark.out) mark.in = 0; if (mark.out <= mark.in) mark.out = null; mark.off = false; drawMark(); }
  }
  function drawMark() {
    const r = $('.range'), d = dur() || 1;
    if (r) { r.hidden = mark.in === null; if (mark.in !== null) { r.style.left = `${mark.in / d * 100}%`; r.style.width = `${((mark.out ?? mark.in) - mark.in) / d * 100}%`; } }
    $('[data-c=in]')?.classList.toggle('set', mark.in !== null); $('[data-c=out]')?.classList.toggle('set', mark.out !== null);
    const box = $('#atbox'); if (!box) return;
    box.className = 'at' + (mark.off ? ' none' : '');
    box.innerHTML = mark.off ? '<button type="button">Whole video</button>' : `<span id="at">${mark.in !== null ? clock(mark.in) + (mark.out !== null ? ` – ${clock(mark.out)}` : '') : clock(at())}</span><button type="button" aria-label="Remove time">×</button>`;
    $('button', box).onclick = () => { if (mark.off) mark.off = false; else if (mark.in !== null) mark = { in: null, out: null, off: false }; else mark.off = true; drawMark(); };
  }
  function show(x) { if (!x || x === ver) return; ver = x; last = null; drawStage(); drawCompose(); }
  function jump(n, stay) {
    if (!n) return;
    const x = v.versions.find(y => y.id === n.version_id);
    if (!stay && x && x.id !== ver?.id) show(x);
    last = { id: n.id, t_in: n.t_in }; drawHop();
    $$('.note.on, .clip.on').forEach(e => e.classList.remove('on')); $$(`[data-n="${n.id}"]`).forEach(e => e.classList.add('on'));
    if (tab !== 'notes') { tab = 'notes'; drawTab(); }
    if (innerWidth > 1000) $(`.note[data-n="${n.id}"]`)?.scrollIntoView({ block: 'nearest' });
    const m = media(); if (!m || n.t_in === null) return;
    const go = () => { stopAt = null; m.currentTime = Math.min(n.t_in, dur()); tick(); if (n.t_out !== null) { stopAt = n.t_out; m.play().catch(() => {}); } else { stopAt = null; m.pause(); } };
    m.readyState ? go() : m.addEventListener('loadedmetadata', go, { once: true });
  }
  const keys = e => {
    if (e.target.closest?.('input,textarea,select,dialog,button,a') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'n' || e.key === 'p') { hop(e.key === 'n' ? 1 : -1); return; }
    const c = { ' ': 'play', ArrowLeft: 'back', ArrowRight: 'fwd', i: 'in', o: 'out' }[e.key]; if (!c || (['in', 'out'].includes(c) && !canNote())) return;
    e.preventDefault(); ctl(c);
  };
  document.addEventListener('keydown', keys);

  // Tags used last come first, so the usual ones need one tap.
  function tagOrder() { let used = []; try { used = JSON.parse(localStorage.getItem('ctrl-tags')) || []; } catch {} return [...new Set([...used.filter(t => cfg.tags.includes(t)), ...cfg.tags])]; }
  /* head: write a note */
  function drawCompose() {
    const el = $('#compose'); if (!el) return;
    if (!canNote()) { el.innerHTML = ''; return; }
    if ($('form', el)) { drawMark(); return; }
    el.innerHTML = `<form class="panel composer"><div class="pickrow"><div class="tags"><span id="atbox" class="at"></span>${tagOrder().map(t => `<button type="button" data-t="${t}" aria-pressed="false" style="--c:${TAG[t]}">${t}</button>`).join('')}</div><button type="button" class="moretags" aria-expanded="false" aria-label="All tags">${svg('more')}</button></div>
      <div class="say"><textarea aria-label="Correction" placeholder="Write a correction" rows="1" maxlength="2000" enterkeyhint="send"></textarea><button class="send" aria-label="Add correction">${svg('send')}</button></div></form>`;
    const ta = $('textarea', el), form = $('form', el);
    ta.onfocus = () => { if (media() && !media().paused) media().pause(); typing(ta); };
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
    // Keep the keyboard open while choosing tags or sending.
    form.onmousedown = e => { if (e.target.closest('button')) e.preventDefault(); };
    $('.tags', el).onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; media()?.pause(); const t = b.dataset.t; tags.has(t) ? tags.delete(t) : tags.add(t); b.setAttribute('aria-pressed', tags.has(t));
      if (tags.has(t) && opened()) { $('#atbox').after(b); openTags(false); } }; // the chosen tag stays in sight
    const row = $('.pickrow', el), opened = () => row.classList.contains('open');
    const openTags = on => { row.classList.toggle('open', on); $('.moretags', el).setAttribute('aria-expanded', on); if (!on) $('.tags', el).scrollTop = 0; };
    $('.moretags', el).onclick = () => openTags(!opened());
    $('.tags', el).addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) openTags(true); });
    form.onsubmit = async e => {
      e.preventDefault();
      const time = mark.off ? {} : mark.in !== null ? { t_in: mark.in, t_out: mark.out } : { t_in: at() };
      if (await act($('.send', el), () => api('POST', `${V}/notes`, { version_id: ver.id, text: ta.value, tags: [...tags], ...time }))) {
        if (tags.size) localStorage.setItem('ctrl-tags', JSON.stringify([...new Set([...tags, ...tagOrder()])]));
        openTags(false); ta.value = ''; tags.clear(); $$('[data-t]', el).forEach(b => b.setAttribute('aria-pressed', false)); mark = { in: null, out: null, off: false }; ta.blur(); refresh();
      }
    };
    drawMark();
  }
  // Which version is the final one, said the same way to the manager and the employee.
  function final() {
    const h = v.history.find(x => /^Approved V/.test(x.text));
    return `<div class="final">${svg('done')}<div><b>V${v.version} approved</b><span>Final version${h ? `, ${esc(h.name)}, ${dayText(h.at)}` : ''}</span></div></div>`;
  }
  /* head: what to do with this video */
  function drawHeadActions() {
    const el = $('#actions'), c = (...x) => v.notes.filter(n => x.includes(n.state)).length;
    const send = c('draft', 'notfixed'), l = v.versions.at(-1), who = esc(v.bro || '');
    if (el.contains(document.activeElement) && document.activeElement.matches('input[type=url]')) return;
    const down = cls => `<a class="btn ${cls}" id="down" href="/media/${l?.id}/original">${svg('down')}Download original, ${bytes(l?.size || 0)}</a>`;
    const sendBtn = `<button class="btn" id="send">${svg('send')}Send ${many(send, 'change')} to ${who}</button>`;
    const tick = (on, n) => `<i class="${on ? 'on' : ''}">${on ? svg('done') : n}</i>`;
    const html = {
      raw: '<div class="locked">Not given to anyone</div>',
      editing: `<div class="locked">${who} is editing</div>${got(v) ? `<div>${got(v)}</div>` : ''}`,
      review: send ? sendBtn : `<button class="btn" data-a="approve">${svg('done')}Approve V${v.version}</button>`,
      changes: `<div class="locked">${who} is fixing ${many(v.sent_notes, 'change')}</div>${send ? sendBtn : more ? '' : '<button class="btn light" id="addmore">Add another change</button>'}`,
      approved: `${final()}<ol class="todo"><li>${tick(v.got_at, 1)}<div>${down(v.got_at ? 'light' : '')}</div></li>
        <li class="${v.got_at ? '' : 'off'}">${tick(v.insta_at, 2)}<label class="check"><input type="checkbox" id="insta" ${v.insta_at ? 'checked' : ''} ${v.got_at ? '' : 'disabled'}>Uploaded on Instagram</label></li>
        <li class="${v.insta_at ? '' : 'off'}">${tick(false, 3)}<form id="ig"><input type="url" name="link" placeholder="Instagram link" aria-label="Instagram link" ${v.insta_at ? '' : 'disabled'} required><button class="btn" ${v.insta_at ? '' : 'disabled'}>Save</button></form></li></ol><button class="plain" data-a="reopen">Open review again</button>`,
      posted: `${final()}<a class="btn" href="${esc(v.insta_link)}" target="_blank" rel="noopener">See on Instagram</a>${down('light')}`,
    }[v.status];
    el.innerHTML = `<div class="panel">${html}</div>`;
    const say = { approve: 'Approved', reopen: 'Review is open' };
    $$('[data-a]', el).forEach(b => b.onclick = async () => { await act(b, () => api('POST', `${V}/${b.dataset.a}`, {}), say[b.dataset.a]); refresh(); toTop(); });
    $('#addmore')?.addEventListener('click', () => { more = true; drawStage(); drawCompose(); drawHeadActions(); $('#compose textarea')?.focus(); });
    $('#send')?.addEventListener('click', async e => {
      const go = async () => { await api('POST', `${V}/send`, { rest: true }); more = false; toast(`Sent to ${v.bro}`); toTop(); };
      await act(e.target, go); refresh();
    });
    $('#down')?.addEventListener('click', () => setTimeout(refresh, 1200));
    $('#insta')?.addEventListener('change', async e => { await act(e.target, () => api('POST', `${V}/insta`, { done: e.target.checked })); refresh(); });
    $('#ig')?.addEventListener('submit', async e => { e.preventDefault(); const i = e.target.link; if (await act($('button', e.target), () => api('POST', `${V}/posted`, { link: i.value }), 'On Instagram')) { i.blur(); refresh(); toTop(); } });
  }
  /* bro: upload and send */
  function drawBroActions() {
    const el = $('#actions'), d = v.versions.find(x => !x.submitted_at), n = d?.n || (v.version || 0) + 1;
    // Rebuild only when something changed, so an open file picker is never pulled out from under the user.
    const sig = JSON.stringify([v.status, v.open_notes, v.downloads, v.versions, v.insta_link, v.hidden, v.version]);
    if (el.dataset.sig === sig) return;
    if (!['editing', 'changes'].includes(v.status)) {
      el.innerHTML = `<div class="panel">${finished(v) ? final() : '<div class="locked">Manager is reviewing</div>'}${v.status === 'posted' ? `<a class="btn" href="${esc(v.insta_link)}" target="_blank" rel="noopener">See on Instagram</a>` : ''}</div>`;
      el.dataset.sig = sig; return;
    }
    if (el.contains(document.activeElement) && document.activeElement.matches('input:not([type=file],[type=checkbox])')) return;
    el.dataset.sig = sig;
    // The script is asked for once. V1 can go without it; then V2 needs it.
    const script = d ? d.script_name : v.versions.at(-1)?.script_name, first = n === 1;
    const raw = v.has_raw && first ? `<div class="panel"><h2>Raw video</h2><div class="end">${got(v)}${rawButtons(v)}${!d ? '<button class="plain" id="back">Give back</button>' : ''}</div></div>` : '';
    formState.title ??= v.title; formState.category ??= v.category;
    el.innerHTML = `${raw}<form class="panel"><h2>Upload V${n}</h2>
      <label class="drop ${d?.name ? 'has' : ''}" data-k="media"><span>${d?.name ? `${esc(d.name)}, ${bytes(d.size)}` : 'Choose video or audio'}</span><input type="file" accept="${cfg.accept.join()},video/*,audio/*"></label>
      ${first || !script || script !== v.versions.filter(x => x.submitted_at).at(-1)?.script_name ? `<label class="drop thin ${script ? 'has' : ''}" data-k="script"><span>${script ? esc(script) : 'Choose script'}</span><input type="file"></label>` : ''}<div class="bar" hidden><i></i></div>
      ${first ? `<label class="field">File name<input name="title" maxlength="120" value="${esc(formState.title)}" required></label>
      ${pickCategory(formState.category, { required: true })}${v.hidden ? choose('Manager', 'manager_id', heads, formState.manager_id ?? (heads.length === 1 ? heads[0][0] : ''), { required: true }) : ''}`
      : !v.open_notes ? '' : `<label class="check all"><input type="checkbox" name="confirm" ${formState.confirm ? 'checked' : ''} required>${v.open_notes > 1 ? `All ${v.open_notes} changes are done` : 'All changes are done'}</label>`}
      <button class="btn" ${d?.state === 'ready' && (script || first) ? '' : 'disabled'}>${d?.state === 'processing' ? 'Getting preview ready' : `Send V${n} to manager`}</button>${d ? '<button type="button" class="plain" id="drop">Remove upload</button>' : ''}</form>`;
    bindRaw();
    const f = $('form', el);
    f.oninput = e => { if (e.target.name) formState[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; };
    $$('.drop', el).forEach(z => dropZone(z, async ([file]) => {
      if (busy) return toast('Wait for the first upload', true);
      const bar = $('.bar', el), label = $('span', z); bar.hidden = false; busy = true;
      try { const uploadId = await upload(file, p => { $('i', bar).style.width = `${p * 100}%`; label.textContent = `${file.name}, ${Math.round(p * 100)}%`; }, z.dataset.k === 'media'); await api('POST', `${V}/${z.dataset.k}`, { uploadId }); }
      catch (e) { toast(e.message, true); }
      busy = false; delete el.dataset.sig; document.activeElement?.blur(); refresh();
    }));
    f.onsubmit = e => { e.preventDefault(); if (busy) return toast('Wait for the upload', true);
      confirmBox(script ? `Send V${n} to manager?` : `Send V${n} without a script?`, 'Yes, send', async () => {
        await api('POST', `${V}/submit`, first ? { title: f.elements.title.value, category: f.elements.category.value, manager_id: f.elements.manager_id?.value } : { confirm: f.elements.confirm?.checked ?? true }); formState = {}; toast('Sent to manager'); toTop(); }, ''); };
    $('#drop')?.addEventListener('click', () => confirmBox('Remove this upload?', 'Remove', () => api('DELETE', `${V}/draft`)));
  }
  function bindRaw() {
    wireRaw($('#actions'));
    $('#back')?.addEventListener('click', () => confirmBox('Give this video back?', 'Give back', async () => { await api('POST', `${V}/release`, {}); location.hash = '#/raw'; }));
  }
  /* tabs */
  const ST = { draft: 'Not sent yet', open: 'To do', done: 'Done', cant: 'Cannot do', fixed: 'Done', notfixed: 'Not fixed', cancelled: 'Cancelled' };
  const ST_ICON = { draft: 'pen', open: 'todo', done: 'done', cant: 'x', fixed: 'done', notfixed: 'again', cancelled: 'x' };
  function noteCard(n) {
    const bro = !head && v.status === 'changes' && ['open', 'done', 'cant'].includes(n.state);
    // When a new version is in, earlier changes are only for reading; what is still wrong is written again on the new version.
    const del = head && (n.state === 'draft' || n.state === 'notfixed' || v.status === 'changes') && !closed(n);
    const again = n.rounds > 1 && n.state === 'open', pick = (val, cls, ic, text) => `<button class="btn small ${cls}" data-r="${val}">${svg(ic)}${text}</button>`;
    const st = n.state === 'fixed' && n.reply ? 'cant' : n.state, told = bro && n.state !== 'open'; // answered: only the answer stays, and it can be undone
    return `<article class="note ${closed(n) ? 'closed' : ''} ${told ? 'told' : ''} ${n.state}" data-n="${n.id}" style="--c:${tagColour(n.tags)}"><div class="h">${n.t_in !== null ? `<button class="jump" aria-label="Play ${span(n)}">${svg('play')}${span(n)}</button>` : '<b>Whole video</b>'}<span>${n.tags.map(esc).join(', ')}</span><span class="st ${again ? 'notfixed' : told && st === 'done' ? 'fixed' : st}">${svg(again ? 'again' : ST_ICON[st])}${again ? 'Still not fixed' : ST[st]}</span></div>
      ${n.text ? `<p>${esc(n.text)}</p>` : ''}${n.reply ? `<div class="why">${esc(n.reply)}</div>` : ''}
      ${bro || del ? `<div class="a">${told ? `<button class="plain undo" data-r="open">${svg('again')}Undo</button>` : bro ? pick('done', 'yes', 'done', 'Done') + pick('cant', 'no', 'x', 'Cannot do') : ''}${del ? `<button class="plain del">${svg('bin')}${n.state === 'draft' ? 'Delete' : 'Cancel'}</button>` : ''}</div>` : ''}</article>`;
  }
  async function drawTab() {
    const el = $('#tab');
    $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
    if (tab !== 'script') scriptFor = null;
    $('.vp').classList.toggle('chatting', tab === 'chat');
    if (tab === 'chat') { if (talk) return talk.load(); talk = chatView(id); el.innerHTML = '<div></div>'; talk.mount(el.firstChild); return talk.load(); }
    if (talk) { talk.leave(); talk = null; }
    if (tab === 'notes') {
      const groups = [...new Set([...finished(v) ? [v.version] : [], ...v.notes.map(n => n.version)])];
      const side = g => { const l = v.notes.filter(n => n.version === g), mine = !head && v.status === 'changes' ? l.filter(n => ['open', 'done', 'cant'].includes(n.state)) : [], left = mine.filter(n => n.state === 'open').length;
        return finished(v) && g === v.version ? `<em>${svg('done')}Approved</em>` : mine.length ? left ? `<span>${mine.length - left} of ${mine.length} done</span>` : `<em>${svg('done')}All answered</em>` : `<span>${many(l.length, 'change')}</span>`; };
      el.innerHTML = groups.map(g => `<h2 class="vh">V${g}${side(g)}</h2>${v.notes.filter(n => n.version === g).sort((a, b) => closed(a) - closed(b)).map(noteCard).join('')}`).join('') || '<div class="empty">No changes yet</div>';
      $$('.note', el).forEach(c => {
        const n = v.notes.find(x => x.id === Number(c.dataset.n));
        c.addEventListener('click', e => { if (n.t_in !== null && (e.target.closest('.jump') || !e.target.closest('button,a')) && !String(getSelection())) jump(n, n.version < ver?.n); });
        $$('[data-r]', c).forEach(b => b.onclick = async () => {
          const st = b.dataset.r;
          if (st === 'cant') return modal(`<h2>Cannot do</h2><label class="field">Reason<textarea name="reply" maxlength="500" required></textarea></label>${foot('Save')}`, f => api('POST', `/api/notes/${n.id}/reply`, { state: 'cant', reply: f.reply }));
          await act(b, () => api('POST', `/api/notes/${n.id}/reply`, { state: st })); refresh();
        });
        $('.del', c)?.addEventListener('click', async e => { await act(e.target, () => api('DELETE', `/api/notes/${n.id}`), n.state === 'draft' ? 'Deleted' : 'Cancelled'); refresh(); });
      });
    }
    if (tab === 'history') el.innerHTML = `<div class="hist">${v.history.map(h => `<div><span><b>${esc(h.name)}</b> ${esc(h.text)}</span><time>${new Date(h.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time></div>`).join('')}</div>`;
    if (tab === 'script') {
      const key = `${ver?.id}:${ver?.script_name}`; if (scriptFor === key) return; scriptFor = key;
      if (!ver?.script_name) { el.innerHTML = '<div class="empty">No script</div>'; return; }
      const src = `/media/${ver.id}/script`, ext = ver.script_name.split('.').pop().toLowerCase();
      const body = ext === 'pdf' ? `<iframe src="${src}" title="Script"></iframe>` : ext === 'txt' ? `<pre></pre>` : '';
      el.innerHTML = `<div class="script">${body}<div class="f"><span>${esc(ver.script_name)}</span><a class="btn small light" href="${src}?dl">Download</a></div></div>`;
      if (ext === 'txt') { const t = await fetch(src).then(r => r.text()).catch(() => 'Could not open the script'); if ($('pre', el)) $('pre', el).textContent = t; }
    }
  }
  return {
    async load() {
      v = await api('GET', V); if (v.hidden) heads = await managers();
      if (!$('#stage')) {
        $('#main').innerHTML = `<a class="back" id="back2" href="#/">${svg('back')}<span></span></a>` + top_('', dots('Project options', 'id="opts"')) + `<div id="track"></div><div class="talk"><a href="#/v/${id}/chat">${svg('review')}Chat<b hidden></b></a><a href="#/saved">${svg('save')}Saved</a></div><div class="vp"><section class="stage" id="stage"></section><div class="work"><div id="compose"></div><div id="actions"></div>
          <div class="tabs" role="tablist">${[['chat', 'Chat'], ['notes', 'Changes'], ['script', 'Script'], ['history', 'History']].map(([k, t]) => `<button role="tab" data-tab="${k}">${t}</button>`).join('')}</div><div id="tab"></div></div></div>`;
        $('#opts').addEventListener('click', e => projectMenu(e.currentTarget, v));
        $('.tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; drawTab()?.catch?.(x => toast(x.message, true)); } };
        raf = requestAnimationFrame(loop);
      }
      const raw = !v.version && !v.own; $('#back2').href = raw ? '#/raw' : '#/'; $('#back2 span').textContent = raw ? 'Raw videos' : 'Projects';
      $('.top h1').textContent = v.title;
      $('#track').innerHTML = meta(v, [status(v), head ? by(v.bro, v.assignee_id) : alone(v)]) + track(v, true);
      $('.vp').classList.toggle('fix', !head && v.status === 'changes');
      // Stay on the version being watched unless a newer one has arrived.
      const l = latest(), isNew = l && l.id !== known;
      ver = isNew ? l : v.versions.find(x => x.id === ver?.id) || l || null; known = l?.id || 0;
      $('.vp').classList.toggle('solo', !ver?.name); if (!ver?.name && wide.matches) tab = 'chat';
      const fresh = tab === 'chat' ? 0 : v.chat_new; $('.talk b').hidden = !fresh; $('.talk b').textContent = fresh; $('[data-tab=chat]').innerHTML = `Chat${fresh ? `<b>${fresh}</b>` : ''}`;
      drawStage(); if (head) { drawCompose(); drawHeadActions(); } else drawBroActions();
      await drawTab();
      clearTimeout(poll); if (l?.state === 'processing') poll = setTimeout(() => { if (!busy) refresh(); }, 1500);
    },
    leave() { talk?.leave(); cancelAnimationFrame(raf); clearTimeout(poll); document.removeEventListener('keydown', keys); stopTyping(); },
  };
}

/* ---------- chat: talk about one project, agree on music, colour and references ---------- */
const COLOUR = 'Colour code', KIND = { Music: '#7A5AE0', 'Colour grading': '#C455B8', Reference: '#1FA3B5', [COLOUR]: '#2E9C6A' };
const EMOJI = { yes: '👍', no: '👎' }, ANSWER = { wait: 'Waiting', approved: 'Approved', denied: 'Disapproved', chosen: 'Final' };
const SOUND = '.mp3,.wav,.m4a,.aac,.flac,.ogg', PICTURE = '.jpg,.jpeg,.png,.webp,.gif';
const wide = matchMedia('(min-width: 1001px)');
wide.addEventListener('change', () => { if (me && path()[0] === 'v' && !busy) render(); });
const chats = new Map(); // what is typed or still being sent, kept while moving around the app
let chat = null, sending = 0;
const memory = id => { id = String(id); if (!chats.has(id)) chats.set(id, { draft: '', to: null, pending: [] }); return chats.get(id); };
const newChat = v => v.chat_new ? `<span class="fresh">${many(v.chat_new, 'new message')}</span>` : '';

/* one player for the whole app, so drawing the page again never stops the music */
const player = new Audio(); let song = '';
const mmss = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
function drawPlayer() {
  $$('.tune').forEach(t => {
    const on = t.dataset.src === song, b = $('button', t), d = Number(t.dataset.d) || (on && player.duration) || 0, go = on && !player.paused;
    if (b.dataset.on !== String(go)) { b.dataset.on = go; b.innerHTML = svg(go ? 'pause' : 'play'); b.setAttribute('aria-label', `${go ? 'Pause' : 'Play'} ${t.dataset.name}`); }
    const part = on && d ? player.currentTime / d : 0, bars = $$('.wave i', t); bars.forEach((x, i) => x.classList.toggle('on', i < part * bars.length));
    $('span', t).textContent = mmss(on && player.currentTime ? player.currentTime : d);
  });
}
for (const e of ['play', 'pause', 'timeupdate', 'ended']) player.addEventListener(e, () => { if (e === 'ended') song = ''; drawPlayer(); });
player.addEventListener('error', () => { if (song) { song = ''; drawPlayer(); toast('This file cannot be played here', true); } });
const stopSong = () => { song = ''; player.pause(); player.removeAttribute('src'); };
const fileUrl = (what, x) => `/api/file/${what}/${x.id}?k=${x.k}`;
const tune = (src, x) => `<div class="tune" data-src="${src}" data-d="${x.duration || ''}" data-name="${esc(x.text)}"><button type="button" data-on="false" aria-label="Play ${esc(x.text)}">${svg('play')}</button><div class="wave">${(x.wave || '3'.repeat(36)).split('').map(n => `<i style="height:${14 + n * 9.5}%"></i>`).join('')}</div><span>${mmss(x.duration)}</span></div>`;
const darkText = hex => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .04 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b > .18; };
const shade = hex => `<button type="button" class="shade" data-hex="${esc(hex)}" style="background:${esc(hex)};color:${darkText(hex) ? '#111' : '#fff'}" aria-label="Copy ${esc(hex)}">${esc(hex)}${svg('copy')}</button>`;
document.addEventListener('click', e => { const b = e.target.closest('[data-hex]'); if (b) copy(b.dataset.hex); });
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };
const body = (what, x) => x.type === 'music' ? tune(fileUrl(what, x), x)
  : x.type === 'image' ? `<button type="button" class="pic" data-pic="${fileUrl(what, x)}" data-name="${esc(x.text)}" aria-label="Open ${esc(x.text)}"><img src="${fileUrl(what, x)}" alt="" loading="lazy"></button>`
  : x.type === 'color' ? shade(x.url)
  : `<a class="golink" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${svg('link')}<span>${esc(host(x.url))}</span></a>`;
document.addEventListener('click', e => {
  const t = e.target.closest('.tune');
  if (t && e.target.closest('button')) { if (song === t.dataset.src) player.paused ? player.play().catch(() => {}) : player.pause(); else { song = t.dataset.src; player.src = song; player.play().catch(() => {}); } drawPlayer(); }
  else if (t && t.dataset.src === song && e.target.closest('.wave')) { const r = $('.wave', t).getBoundingClientRect(); if (player.duration) player.currentTime = (e.clientX - r.left) / r.width * player.duration; }
  const p = e.target.closest('[data-pic]');
  if (p) { const d = document.createElement('dialog'); d.className = 'photo'; d.setAttribute('aria-label', p.dataset.name); d.innerHTML = `<img src="${p.dataset.pic}" alt="${esc(p.dataset.name)}"><button type="button" aria-label="Close">${svg('x')}</button>`; document.body.append(d); d.onclose = () => d.remove(); d.onclick = () => d.close(); d.showModal(); }
});
function getFile(what, x) { const a = document.createElement('a'); a.href = `${fileUrl(what, x)}&dl`; a.dataset.dl = ''; a.download = ''; document.body.append(a); a.click(); a.remove(); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement('textarea'); t.value = text; ($('dialog[open]') || document.body).append(t); t.select(); document.execCommand('copy'); t.remove(); }
  toast('Copied');
}
// Length and shape of a song, read on this device before it is sent.
async function listen(file) {
  const a = new Audio(), src = URL.createObjectURL(file), out = {};
  try {
    out.duration = await new Promise((ok, no) => { a.onloadedmetadata = () => ok(a.duration); a.onerror = () => no(new Error('This file cannot be played here. Use MP3, WAV or M4A')); setTimeout(() => ok(0), 15000); a.preload = 'metadata'; a.src = src; });
    if (!Number.isFinite(out.duration)) out.duration = 0;
    if (out.duration && out.duration < 900 && file.size < 6e7) {
      const s = (await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await file.arrayBuffer())).getChannelData(0), n = 36, step = Math.floor(s.length / n), peak = [];
      for (let i = 0; i < n; i++) { let sum = 0, c = 0; for (let j = i * step; j < (i + 1) * step; j += 40) { sum += s[j] * s[j]; c++; } peak.push(Math.sqrt(sum / c)); }
      const top = Math.max(...peak) || 1; out.wave = peak.map(x => Math.round(x / top * 9)).join('');
    }
  } catch (e) { if (out.duration === undefined) throw e; }
  finally { URL.revokeObjectURL(src); }
  return out;
}
const typeOf = f => { const x = `.${f.name.split('.').pop().toLowerCase()}`; return SOUND.split(',').includes(x) ? 'music' : PICTURE.split(',').includes(x) ? 'image' : null; };
async function draftFile(file) {
  const type = typeOf(file); if (!type) throw new Error('Choose a music file or an image');
  if (type === 'image') await createImageBitmap(file).then(b => b.close(), () => { throw new Error('This image cannot be opened. Use JPG or PNG'); });
  return { type, file, text: file.name.replace(/\.[^.]+$/, ''), ...type === 'music' ? await listen(file) : {} };
}
const LINK = /https?:\/\/\S+/i;
function draftLink(text) { const url = LINK.exec(text)[0], rest = text.replace(url, '').replace(/\s+/g, ' ').trim(); return { type: 'link', url, text: rest }; }

/* sending: the message shows at once and stays until the server has it */
function post(id, p) {
  const m = memory(id); p.cid ??= crypto.randomUUID?.() || String(Math.random()).slice(2); p.fail = false; p.part = 0;
  if (!m.pending.includes(p)) m.pending.push(p);
  const show = () => { if (chat?.id === String(id)) chat.draw(true); };
  show();
  const go = async () => { await api('POST', `/api/videos/${id}/chat`, { cid: p.cid, type: p.type, kind: p.kind, text: p.text, url: p.url, saved: p.saved, uploadId: p.uploadId, duration: p.duration, wave: p.wave, to: p.to }); };
  const work = async () => {
    sending++;
    try {
      if (p.file && !p.uploadId) p.uploadId = await upload(p.file, x => { p.part = x; const b = $(`.m[data-cid="${p.cid}"] .bar i`); if (b) b.style.width = `${x * 100}%`; });
      // Messages leave one after the other, but the next does not wait until this one is saved.
      const turn = m.line || Promise.resolve(); m.line = turn.then(() => new Promise(ok => setTimeout(ok, 150)));
      await turn; const sent = go(); setTimeout(ping, 400); await sent;
      if (chat?.id === String(id)) await chat.load().catch(() => {});
      m.pending = m.pending.filter(x => x !== p);
    } catch (e) { p.fail = true; p.uploadId = undefined; toast(e.message, true); }
    finally { sending--; show(); }
  };
  return work();
}
window.addEventListener('beforeunload', e => { if (sending) e.preventDefault(); });

// What is it for? Asked once for every file and link.
function askKind(p, send, title = 'What is it for?') {
  const src = p.file && p.type === 'image' ? URL.createObjectURL(p.file) : '';
  const d = modal(`<h2>${title}</h2>${src ? `<img class="look" src="${src}" alt="">` : ''}${p.type === 'link' && !p.url ? '<label class="field">Link<input type="url" name="url" placeholder="https://" required></label>' : ''}
    <label class="field">Name<input name="text" maxlength="300" value="${esc(p.text)}" ${p.type === 'link' ? `placeholder="${esc(p.url ? `Link from ${host(p.url)}` : '')}"` : 'required'}></label>${choose('For', 'kind', Object.keys(KIND).filter(k => k !== COLOUR), p.kind || { image: 'Colour grading' }[p.type] || 'Music', { required: true })}${foot('Send')}`,
    async f => { send({ ...p, ...f, text: f.text.trim() || `Link from ${host(f.url || p.url)}` }); });
  d.addEventListener('close', () => { if (src) URL.revokeObjectURL(src); });
}
// A colour for one element: from the picker, a typed hex code or, on a computer, anywhere on the screen.
let lastHex = '#F26A1B';
function askColour(send) {
  const d = modal(`<h2>Colour</h2><div class="picker"><input type="color" value="${lastHex}" aria-label="Choose a colour"><input class="num" name="url" value="${lastHex}" maxlength="7" pattern="#?[0-9A-Fa-f]{6}" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Hex code" required></div>
    ${window.EyeDropper ? `<button type="button" class="btn light" id="drop1">${svg('pick')}Pick from screen</button>` : ''}<label class="field">Note<input name="text" maxlength="300" placeholder="Headline text"></label>${foot('Send')}`,
    async f => { lastHex = `#${f.url.replace('#', '')}`.toUpperCase(); send({ type: 'color', kind: COLOUR, url: lastHex, text: f.text.trim() || lastHex }); });
  const [box, hex] = $$('.picker input', d), set = v => { box.value = v; hex.value = v.toUpperCase(); };
  box.oninput = () => set(box.value); hex.oninput = () => { const v = `#${hex.value.replace('#', '')}`; if (/^#[0-9a-f]{6}$/i.test(v)) box.value = v; };
  $('#drop1', d)?.addEventListener('click', async () => {
    d.classList.add('away'); // out of the way, so the video behind it can be picked
    try { set((await new EyeDropper().open()).sRGBHex); } catch {} d.classList.remove('away');
  });
}
function pickFile(accept, cb) { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.hidden = true; document.body.append(i); i.onchange = () => { if (i.files[0]) cb(i.files[0]); i.remove(); }; i.oncancel = () => i.remove(); i.click(); }

function chatView(id) {
  id = String(id);
  const V = `/api/videos/${id}/chat`, mem = memory(id), head = me.role === 'head';
  let el, d = { msgs: [], finals: [], with: [], seen: 0 }, sig = '', late = false, pinAt = 0, opened = false;
  const get = x => d.msgs.find(m => m.id === Number(x));
  const isFinal = m => d.finals.some(f => f.chat_id === m.id);
  const short = m => m.kind ? `${m.kind}: ${m.text}${m.type === 'color' && m.text !== m.url ? ` ${m.url}` : ''}` : m.text;
  // Links open; a hex code in a message gets its colour beside it.
  const words = t => esc(t).replace(/https?:\/\/[^\s<]+|(?<![\w&/])#[0-9a-f]{6}(?!\w)/gi, x => x[0] === '#' ? `<button type="button" class="hex" data-hex="${x.toUpperCase()}"><i style="background:${x}"></i>${x}</button>` : `<a href="${x}" target="_blank" rel="noopener noreferrer">${x}</a>`);
  const tag = k => `<span class="kind" style="--c:${KIND[k]}">${k}</span>`;
  const quote = (to, el = 'button') => { if (to === null || to === undefined) return ''; const m = get(to); return m ? `<${el} class="quote" ${el === 'button' ? `type="button" data-find="${m.id}"` : ''}><b>${esc(m.user_id === me.id ? 'You' : m.name)}</b><span>${esc(short(m))}</span></${el}>` : '<div class="quote"><span>Deleted message</span></div>'; };
  const time = t => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const dayOf = t => { const x = new Date(t).toLocaleDateString('en-CA'); return x === today() ? 'Today' : x === new Date(Date.now() - 864e5).toLocaleDateString('en-CA') ? 'Yesterday' : dayText(t); };

  function message(m, many) {
    const mine = m.user_id === me.id, emo = m.marks.map(k => EMOJI[k]).join(''), st = isFinal(m) ? 'chosen' : m.state;
    const more = `<button type="button" class="dots" data-more aria-label="Options for ${esc(m.text.slice(0, 60))}">${svg('dots')}</button>`;
    const act = !head || !m.kind ? '' : st === 'wait' ? '<div class="answer"><button type="button" class="yes" data-mark="yes">👍 Approve</button><button type="button" class="no" data-mark="no">👎 Disapprove</button></div>' : st === 'approved' ? '<div class="answer"><button type="button" class="fin" data-final>Make final</button></div>' : '';
    return `<div class="m ${mine ? 'me' : ''} ${emo ? 'has' : ''}" data-id="${m.id}">${many && !mine ? `<b class="who2">${esc(m.name)}</b>` : ''}${m.kind
      ? `<div class="file s-${st}">${quote(m.reply_to)}<div class="fh">${tag(m.kind)}<span class="ans s-${st}">${ANSWER[st]}</span>${more}</div>${body('chat', m)}${m.text === m.url ? '' : `<div class="name">${esc(m.text)}</div>`}${act}</div>`
      : `<div class="bub">${quote(m.reply_to)}${words(m.text)}</div>${more}`}
      <time>${m.pin ? svg('pin') : ''}${time(m.at)}</time>${emo ? `<button type="button" class="emo" data-more aria-label="Change emoji">${emo}</button>` : ''}</div>`;
  }
  const waiting = p => `<div class="m me sent" data-cid="${p.cid}">${p.type === 'text' ? `<div class="bub">${quote(p.to)}${esc(p.text)}</div>` : `<div class="file">${quote(p.to)}<div class="fh">${tag(p.kind)}</div>${p.type === 'color' ? shade(p.url) : ''}<div class="name">${esc(p.text)}</div>${p.file && !p.fail ? `<div class="bar"><i style="width:${p.part * 100}%"></i></div>` : ''}</div>`}
    <time>${p.fail ? 'Not sent' : `${svg('clock')}${time(p.at ??= Date.now())}`}</time>${p.fail ? '<div class="answer"><button type="button" data-again>Try again</button><button type="button" data-drop>Remove</button></div>' : ''}</div>`;

  function draw(down) {
    if (!el?.isConnected) return;
    if (gesture?.on || touching()) { late = true; return; } late = false; // never swap a button under a finger
    const log = $('.log', el), low = log.scrollHeight - log.scrollTop - log.clientHeight < 90, was = log.scrollTop, many = new Set(d.msgs.filter(m => m.user_id !== me.id).map(m => m.user_id)).size > 1;
    let day = ''; const rows = [], mids = new Set(d.msgs.map(m => m.cid));
    for (const m of d.msgs) { const x = dayOf(m.at); if (x !== day) rows.push([`day ${x}`, `<span class="day">${x}</span>`]); day = x; rows.push([`m ${m.id}`, message(m, many)]); }
    for (const p of mem.pending) if (!mids.has(p.cid)) rows.push([`p ${p.cid}`, waiting(p)]);
    if (!rows.length) rows.push(['none', '<p class="none">No messages yet</p>']);
    // Only what is new or different is drawn, so pictures do not blink and the chat stays smooth.
    const had = new Map([...log.children].map(n => [n.key, n])); let next = log.firstChild;
    for (const [key, html] of rows) {
      let n = had.get(key);
      if (!n || n.html !== html) { const t = document.createElement('template'); t.innerHTML = html; const x = t.content.firstElementChild; x.key = key; x.html = html; if (n) { if (n === next) next = n.nextSibling; n.replaceWith(x); } else log.insertBefore(x, next); had.delete(key); n = x; }
      else { had.delete(key); if (n === next) next = n.nextSibling; else log.insertBefore(n, next); }
    }
    had.forEach(n => n.remove());
    const pins = d.msgs.filter(m => m.pin), p = $('.pins', el); p.hidden = !pins.length;
    if (pins.length) { const i = pinAt % pins.length; p.innerHTML = `${svg('pin')}<span>${esc(short(pins[i]))}</span>${pins.length > 1 ? `<em>${i + 1} / ${pins.length}</em>` : ''}`; }
    drawReply(); drawWho(); drawPlayer();
    log.scrollTop = down || low || !opened ? log.scrollHeight : was; if (d.msgs.length) opened = true; // last, when everything above has its size
  }
  function drawReply() { const r = $('.replying', el), m = mem.to && get(mem.to); if (!m) mem.to = null; r.hidden = !m; r.innerHTML = m ? `${quote(m.id, 'div')}<button type="button" class="dots" data-noreply aria-label="Cancel reply">${svg('x')}</button>` : ''; }
  function drawWho() {
    if (!el?.isConnected) return;
    const on = d.with.filter(u => online.has(u.id)), last = Math.max(0, ...d.with.map(u => u.at || 0));
    $('.bar2 b', el).textContent = wide.matches ? d.with.map(u => u.name).join(', ') || 'Chat' : d.title || '';
    $('.bar2 .t span', el).innerHTML = !d.with.length ? '' : on.length ? `<i class="dot"></i>${wide.matches ? 'Online' : `${esc(on.map(u => u.name).join(', '))} online`}` : wide.matches ? last ? `Last seen ${ago(last)}` : 'Not online' : esc(d.with.map(u => u.name).join(', '));
  }
  const edits = new Set(); let asked = 0, got = 0; // changes that are shown but not saved yet stay on top of what the server says
  async function load() {
    const turn = ++asked, x = await api('GET', V); if (turn < got) return; got = turn; d = x; edits.forEach(f => f());
    const s = JSON.stringify([x.msgs, x.finals]); if (s !== sig) { sig = s; draw(); } else drawWho();
    const last = d.msgs.at(-1)?.at || 0;
    if ((last > d.seen || d.told) && el?.isConnected && !document.hidden) { d.seen = last; api('POST', `${V}/seen`, { at: last }).then(ping, () => {}); }
  }
  // Shows the change at once, then tells the server.
  async function change(now, call) { edits.add(now); now(); sig = ''; draw(); try { await call(); } catch (e) { toast(e.message, true); } edits.delete(now); sig = ''; await load().catch(() => {}); }
  const mark = (m, k) => {
    const on = m.mine === k ? undefined : k;
    return change(() => {
      const x = get(m.id); if (!x) return; x.marks = [...new Set([...x.marks.filter(y => y !== x.mine), ...on ? [on] : []])]; x.mine = on;
      if (head && x.kind) { x.state = { yes: 'approved', no: 'denied' }[on] || 'wait'; if (on !== 'yes') d.finals = d.finals.filter(f => f.chat_id !== x.id); }
    }, () => api('POST', `/api/chat/${m.id}/mark`, { mark: on || null }));
  };
  const final = m => { toast(`${m.kind} is final`); return change(() => { d.finals = [...d.finals.filter(f => f.chat_id !== m.id && (f.kind !== m.kind || m.kind === COLOUR)), { ...m, chat_id: m.id }]; }, () => api('POST', `/api/chat/${m.id}/final`, {})); };
  const pin = m => { const on = m.pin ? 0 : 1; return change(() => { const x = get(m.id); if (x) x.pin = on; }, () => api('POST', `/api/chat/${m.id}/pin`, { pin: !!on })); };
  const reply = m => { mem.to = m.id; drawReply(); $('textarea', el).focus(); };
  const save = m => modal(`<h2>Save for other videos</h2><b class="name">${esc(m.text)}</b><label class="field">Note<input name="note" maxlength="300" placeholder="Good for calm videos" value="${esc(m.saved)}"></label>${foot('Save')}`, async f => { toast('Saved'); change(() => { const x = get(m.id); if (x) x.saved = f.note.trim(); }, () => api('POST', `/api/chat/${m.id}/save`, f)); });
  function options(m, at) {
    if (!m) return;
    const file = ['music', 'image'].includes(m.type);
    menu(at, m.text, [
      { icon: 'reply', text: 'Reply', go: () => reply(m) },
      ...file ? [{ icon: 'down', text: 'Download', go: () => getFile('chat', m) }] : [{ icon: 'copy', text: m.type === 'color' ? 'Copy hex code' : m.kind ? 'Copy link' : 'Copy text', go: () => copy(m.kind ? m.url : m.text) }],
      { icon: 'pin', text: m.pin ? 'Unpin' : 'Pin', go: () => pin(m) },
      ...head && m.state === 'approved' && !isFinal(m) ? [{ icon: 'star', text: 'Make final', go: () => final(m) }] : [],
      ...m.kind ? [{ icon: 'save', text: m.saved === undefined ? 'Save for other videos' : 'Change saved note', go: () => save(m) }] : [],
      ...head || m.user_id === me.id ? [{ icon: 'bin', text: 'Delete permanently', bad: true, go: () => confirmBox('Delete permanently?', 'Delete', async () => { if (song.startsWith(`/api/file/chat/${m.id}?`)) stopSong(); toast('Deleted'); change(() => { d.msgs = d.msgs.filter(x => x.id !== m.id); }, () => api('DELETE', `/api/chat/${m.id}`)); }) }] : [],
    ], [['yes', 'Approved'], ['no', 'Disapproved']].map(([k, t]) => ({ emoji: EMOJI[k], text: m.mine === k ? 'Remove' : t, on: m.mine === k, cls: k, go: () => mark(m, k) })));
  }
  function board() {
    const slot = k => {
      const fs = d.finals.filter(x => x.kind === k), l = d.msgs.filter(m => m.kind === k && !isFinal(m)), n = s => l.filter(m => m.state === s).length;
      const also = [[n('approved'), 'approved'], [n('wait'), 'waiting'], [n('denied'), 'disapproved']].filter(x => x[0]).map(x => x.join(' ')).join(', ');
      const one = f => `<div class="pickd"><div class="choice">${esc(f.text)}</div>${['music', 'image'].includes(f.type) ? `<button type="button" class="dots" data-get="${f.id}" aria-label="Download ${esc(f.text)}">${svg('down')}</button>` : ''}${head ? `<button type="button" class="dots" data-off="${f.id}" aria-label="Remove final ${esc(f.text)}">${svg('x')}</button>` : ''}</div>${body('final', f)}`;
      return `<div class="slot ${fs.length ? 'done' : ''}"><div class="fh">${tag(k)}${fs.length ? '<span class="ans s-chosen">Final</span>' : ''}</div>${fs.map(one).join('') || '<div class="choice no">Not decided</div>'}${also ? `<div class="also">${also}</div>` : ''}</div>`;
    };
    const b = modal(`<div class="top"><h2 style="flex:1">Dashboard</h2><button type="button" class="dots" data-close aria-label="Close">${svg('x')}</button></div><div class="board">${Object.keys(KIND).map(slot).join('')}</div>`, () => {});
    drawPlayer();
    b.addEventListener('click', e => {
      const g = e.target.closest('[data-get]'), o = e.target.closest('[data-off]');
      if (g) getFile('final', d.finals.find(f => f.id === Number(g.dataset.get)));
      if (o) { const f = Number(o.dataset.off); change(() => { d.finals = d.finals.filter(x => x.id !== f); }, () => api('DELETE', `/api/final/${f}`)); b.close(); board(); }
    });
  }
  const send = p => { p.to = mem.to; mem.to = null; post(id, p); };
  const add = file => draftFile(file).then(p => askKind(p, send), e => toast(e.message, true));
  async function fromSaved() {
    const list = await api('GET', '/api/saved').catch(e => { toast(e.message, true); }); if (!list) return;
    if (!list.length) return toast('Nothing saved yet');
    const b = modal(`<div class="top"><h2 style="flex:1">From saved</h2><button type="button" class="dots" data-close aria-label="Close">${svg('x')}</button></div><div class="fromsaved">${list.map((s, i) => `<button type="button" data-i="${i}">${svg(s.type)}<span><b>${esc(s.text)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</span></button>`).join('')}</div>`, () => {});
    b.addEventListener('click', e => { const x = e.target.closest('[data-i]'); if (x) { const s = list[x.dataset.i]; b.close(); send({ type: s.type, kind: s.kind, text: s.text, url: s.url, saved: s.id }); } });
  }
  const addMenu = from => menu(from, 'Add', [
    { icon: 'music', text: 'Music file', go: () => pickFile(`audio/*,${SOUND}`, add) }, { icon: 'image', text: 'Image', go: () => pickFile('image/jpeg,image/png,image/webp,image/gif', add) },
    { icon: 'link', text: 'Link', go: () => askKind({ type: 'link', text: '' }, send, 'Add a link') }, { icon: 'color', text: 'Colour', go: () => askColour(send) }, { icon: 'save', text: 'From saved', go: fromSaved }]);
  const chatMenu = from => menu(from, 'Chat', [{ icon: 'save', text: 'Saved', go: () => { location.hash = '#/saved'; } },
    ...head ? [{ icon: 'bin', text: 'Delete chat', bad: true, go: () => confirmBox('Delete this chat forever? Final choices and saved items stay.', 'Delete chat', async () => { await api('DELETE', V); mem.to = null; stopSong(); toast('Chat deleted'); }) }] : []]);

  function mount(into) {
    el = into; el.classList.add('chat'); chat = view; sig = ''; opened = false;
    el.innerHTML = `<header class="bar2"><a class="dots up2" href="#/v/${id}" aria-label="Back to the project">${svg('back')}</a><div class="t"><b></b><span></span></div><button type="button" class="btn light" data-board>Dashboard</button><button type="button" class="dots" data-chat aria-label="Chat options">${svg('dots')}</button></header>
      <button type="button" class="pins" hidden></button><div class="log" aria-live="polite"></div><div class="replying" hidden></div>
      <form class="write"><button type="button" class="plus" aria-label="Add a file or link">${svg('plus')}</button><textarea rows="1" maxlength="4000" placeholder="Message" aria-label="Message" enterkeyhint="send"></textarea><button class="go" aria-label="Send">${svg('send')}</button></form>`;
    const ta = $('textarea', el), form = $('form', el); ta.value = mem.draft;
    ta.oninput = () => { mem.draft = ta.value; };
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
    ta.onpaste = e => { const f = e.clipboardData.files[0]; if (f) { e.preventDefault(); add(f); } };
    $('.go', el).onmousedown = e => e.preventDefault(); // keeps the keyboard open
    form.onsubmit = e => {
      e.preventDefault(); const text = ta.value.trim(); if (!text) return;
      ta.value = mem.draft = ''; LINK.test(text) ? askKind(draftLink(text), send) : send({ type: 'text', text });
    };
    $('.plus', el).onclick = e => addMenu(e.currentTarget);
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return; const box = b.closest('.m'), m = box && get(box.dataset.id), p = box && mem.pending.find(x => x.cid === box.dataset.cid);
      if (b.matches('[data-board]')) board(); else if (b.matches('[data-chat]')) chatMenu(b); else if (b.matches('[data-noreply]')) { mem.to = null; drawReply(); }
      else if (b.matches('.pins')) { const l = d.msgs.filter(x => x.pin), x = l[pinAt % l.length]; pinAt = (pinAt + 1) % l.length; draw(); find(x.id); }
      else if (b.dataset.find) find(b.dataset.find); else if (b.matches('[data-more]')) options(m, b); else if (b.dataset.mark) mark(m, b.dataset.mark); else if (b.matches('[data-final]')) final(m);
      else if (b.matches('[data-again]')) post(id, p); else if (b.matches('[data-drop]')) { mem.pending = mem.pending.filter(x => x !== p); draw(); }
    };
    draw();
  }
  function find(x) { const m = $(`.m[data-id="${x}"]`, el), log = $('.log', el); if (!m) return; log.scrollTop = m.offsetTop - log.offsetTop - 50; m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash'); }
  const view = { id, mount, load, draw, drawWho, settle() { if (late) draw(); }, menuFor: (box, at) => options(get(box.dataset.id), at), replyTo: box => { const m = get(box.dataset.id); if (m) reply(m); }, leave() { if (chat === view) chat = null; stopSong(); el = null; } };
  return view;
}
/* a finger: swipe right to reply, hold for the menu. A mouse: right click for the menu */
let gesture = null, held = false, pressed = 0; // held: the finger that is still down has already done its job
const touching = () => Date.now() - pressed < 1200;
document.addEventListener('pointerdown', e => { held = false; pressed = e.button ? 0 : Date.now(); }, true);
for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, () => { pressed = 0; setTimeout(() => chat?.settle(), 50); }, true);
document.addEventListener('pointerdown', e => {
  const box = e.target.closest?.('.m[data-id]'); if (!box || !chat || e.button || e.pointerType === 'mouse') return;
  const g = gesture = { box, x: e.clientX, y: e.clientY, id: e.pointerId, d: 0 };
  g.t = setTimeout(() => { if (gesture !== g) return; gesture = null; held = true; pressed = 0; navigator.vibrate?.(12); chat?.menuFor(box, { x: g.x, y: g.y }); }, 450);
});
document.addEventListener('pointermove', e => {
  const g = gesture; if (!g || e.pointerId !== g.id) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.on) { if (Math.hypot(dx, dy) < 9) return; clearTimeout(g.t); if (dx < Math.abs(dy)) { gesture = null; return; } g.on = true; g.box.classList.add('drag'); }
  g.d = Math.max(0, Math.min(80, dx)); g.box.style.transform = `translateX(${g.d}px)`; g.box.style.setProperty('--s', Math.min(1, g.d / 56));
});
for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, () => {
  const g = gesture; if (!g) return; gesture = null; clearTimeout(g.t); if (!g.on) return;
  held = true; g.box.classList.remove('drag'); g.box.style.transform = ''; g.box.style.removeProperty('--s');
  if (k === 'pointerup' && g.d >= 56) chat?.replyTo(g.box); chat?.settle();
});
document.addEventListener('contextmenu', e => {
  const box = e.target.closest?.('.m[data-id]'); if (!box || !chat) return; e.preventDefault();
  if ($('dialog[open]')) return; if (gesture) { clearTimeout(gesture.t); gesture = null; held = true; } pressed = 0; chat.menuFor(box, { x: e.clientX, y: e.clientY });
});
// Lifting the finger after a hold or a swipe is not a tap.
document.addEventListener('click', e => { if (held && e.isTrusted && e.detail) { held = false; e.stopPropagation(); e.preventDefault(); } }, true);

function chatPage(id) { // phones: the chat fills the screen
  const view = chatView(id), vv = window.visualViewport, root = document.documentElement;
  const fit = () => { root.style.setProperty('--vh', `${vv.height}px`); root.style.setProperty('--vt', `${vv.offsetTop}px`); };
  return {
    id, async load() {
      if (!$('#chatpage')) { $('#main').innerHTML = '<div id="chatpage"></div>'; document.body.classList.add('inchat'); fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); view.mount($('#chatpage')); }
      await view.load();
    },
    leave() { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); document.body.classList.remove('inchat'); view.leave(); },
  };
}

/* ---------- saved: files and links that can help another video ---------- */
function savedPage() {
  let list = [], kind = '';
  const card = s => `<article class="keep"><div class="fh"><span class="kind" style="--c:${KIND[s.kind]}">${s.kind}</span>${dots(`Options for ${s.text}`, `data-sm="${s.id}"`)}</div>${s.note ? `<p>${esc(s.note)}</p>` : ''}${body('saved', s)}<div class="name">${esc(s.text)}</div><div class="from">${esc(s.name)}, from ${esc(s.project)}</div></article>`;
  const draw = () => { $('#keeps').innerHTML = list.filter(s => !kind || s.kind === kind).map(card).join('') || `<div class="empty">${kind ? `No ${kind.toLowerCase()} saved` : 'Nothing saved yet'}</div>`; drawPlayer(); };
  let sig = '';
  return { async load() {
    list = await api('GET', '/api/saved');
    if (!$('#keeps')) {
      $('#main').innerHTML = (me.role === 'head' ? upTo : '') + top_('Saved') + `<div id="kinds">${choose('', 'kind', Object.keys(KIND), kind, { first: 'All' })}</div><div id="keeps"></div>`;
      $('#kinds').onchange = e => { kind = e.target.value; draw(); }; sig = '';
      $('#keeps').onclick = e => { const b = e.target.closest('[data-sm]'), s = b && list.find(x => x.id === Number(b.dataset.sm)); if (!s) return;
        menu(b, s.text, [{ icon: 'pen', text: 'Change note', go: () => modal(`<h2>Change note</h2><label class="field">Note<input name="note" maxlength="300" value="${esc(s.note)}"></label>${foot('Save')}`, async f => { await api('PATCH', `/api/saved/${s.id}`, f); toast('Saved'); }) },
          ['link', 'color'].includes(s.type) ? { icon: 'copy', text: s.type === 'link' ? 'Copy link' : 'Copy hex code', go: () => copy(s.url) } : { icon: 'down', text: 'Download', go: () => getFile('saved', s) },
          ...me.role === 'head' || s.user_id === me.id ? [{ icon: 'bin', text: 'Remove', bad: true, go: () => confirmBox(`Remove "${s.text}" from Saved?`, 'Remove', async () => { await api('DELETE', `/api/saved/${s.id}`); toast('Removed'); }) }] : []]); };
    }
    const s = JSON.stringify(list); if (s !== sig) { sig = s; draw(); }
  }, leave: stopSong };
}

/* ---------- shared from another app on the phone (sw.js keeps it until it is sent) ---------- */
async function takeShared() {
  if (!window.caches) return null;
  const c = await caches.open('shared'), info = await c.match('/shared/info'); if (!info) return null;
  const { title, text, url, name, type } = await info.json();
  if (name) { const f = await c.match('/shared/file'); if (f) return { file: new File([await f.blob()], name, { type }) }; }
  const all = [url, text, title].filter(Boolean).join(' '), link = LINK.exec(all)?.[0];
  return link ? { type: 'link', url: link, text: (title || text || '').replace(link, '').trim() } : all.trim() ? { type: 'text', text: [...new Set([title, text])].filter(Boolean).join(' ') } : null;
}
function sharePage() {
  let list = [], p = null, words = '';
  const draw = () => { $('#to').innerHTML = `<div class="rows">${list.filter(v => v.title.toLowerCase().includes(words)).map(v => `<button type="button" class="row" data-to="${v.id}">${thumb(v)}<div><div class="t">${esc(v.title)}</div>${meta(v)}</div><span class="end">${svg('next')}</span></button>`).join('')}</div>`; };
  return { async load() {
    if ($('#to')) return;
    p = await takeShared(); list = (await api('GET', '/api/videos')).sort((a, b) => finished(a) - finished(b) || b.updated_at - a.updated_at);
    if (!p || !list.length) { $('#main').innerHTML = `<div class="empty"><p>${p ? 'No projects yet' : 'Nothing was shared'}</p><a class="btn" href="#/">Projects</a></div>`; return; }
    $('#main').innerHTML = top_('Send to') + `<div class="shared">${svg(p.file ? typeOf(p.file) || 'film' : p.type === 'link' ? 'link' : 'review')}<span>${esc(p.file?.name || p.text || host(p.url))}</span></div><div class="filters one"><input type="search" placeholder="Search" aria-label="Search projects"></div><div id="to"></div>`;
    $('.filters input').oninput = e => { words = e.target.value.trim().toLowerCase(); draw(); }; draw();
    $('#to').onclick = async e => {
      const b = e.target.closest('[data-to]'); if (!b) return; const id = b.dataset.to;
      const send = async x => { caches.delete('shared'); post(id, x); location.hash = `#/v/${id}/chat`; };
      if (p.type === 'text') return send(p);
      try { askKind(p.file ? await draftFile(p.file) : p, send); } catch (x) { toast(x.message, true); }
    };
  } };
}

/* ---------- who has the app open ---------- */
let online = new Set();
function drawOnline() {
  $$('.people b').forEach(b => { b.textContent = online.size; }); $$('.people').forEach(b => b.setAttribute('aria-label', `${online.size} online`));
  chat?.drawWho();
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-people]')) return;
  const list = await api('GET', '/api/people').catch(x => { toast(x.message, true); }); if (!list) return;
  modal(`<div class="top"><h2 style="flex:1">People</h2><button type="button" class="dots" data-close aria-label="Close">${svg('x')}</button></div><div class="team">${list.map(u => `<div><span class="ava">${face(u.name, u.id, u.role)}${u.on ? '<i class="dot"></i>' : ''}</span><div><b>${esc(u.name)}${u.id === me.id ? ' (you)' : ''}</b><span>${ROLE_NAME[u.role]}</span></div><em class="${u.on ? 'on' : ''}">${u.on ? 'Online' : u.at ? `Last seen ${ago(u.at)}` : ''}</em></div>`).join('')}</div>`, () => {});
});
document.addEventListener('visibilitychange', () => { if (document.hidden && me && !cfg.cloud) fetch('/api/away', { method: 'POST', headers: { 'x-ctrl': '1' }, body: '{}', keepalive: true }).catch(() => {}); });

/* ---------- start ---------- */
async function start() {
  // The last seen page first, then the real answer.
  try { const old = JSON.parse(kept.get('/api/me') || 'null'); if (old?.user && !me) { cfg = old; me = old.user; app.innerHTML = ''; render(); } } catch { forget(); }
  const same = u => JSON.stringify([u?.id, u?.name, u?.role]), was = me && same(me);
  try { cfg = await api('GET', '/api/me'); }
  catch (e) { if (was) return toast(e.message, true); app.innerHTML = `<div class="login"><button class="btn" onclick="location.reload()">Try again</button></div>`; return; }
  if (!cfg.user || (was && me && cfg.user.id !== me.id)) { forget(); if (cfg.user) remember('/api/me', cfg); }
  if (me && same(cfg.user) === was) { me = cfg.user; if (path()[0] === 'profile') refresh(); }
  else { me = cfg.user; app.innerHTML = ''; page?.leave?.(); page = null; await render(); }
  if (me) { ping(); if (canPush && window.isSecureContext && Notification.permission === 'granted') subscribe().catch(() => {}); }
}
start();
