// Shared API, session and live-update helpers.
const API = {
  sessionKey: 'clinic.session',
  lastOk: null,
  getSession() { try { return JSON.parse(localStorage.getItem(this.sessionKey) || 'null'); } catch { return null; } },
  setSession(s) { s ? localStorage.setItem(this.sessionKey, JSON.stringify(s)) : localStorage.removeItem(this.sessionKey); },
  async call(path, { method = 'GET', body = null, auth = true } = {}) {
    const headers = { 'content-type': 'application/json' };
    const s = this.getSession();
    if (auth && s) headers['x-session'] = s.token;
    const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : null });
    let data = null;
    try { data = await res.json(); } catch { /* csv etc. */ }
    if (!res.ok) { const e = new Error((data && data.message) || 'Request failed'); e.code = data && data.error; e.status = res.status; throw e; }
    return data;
  },
  // Re-run cb() when the server version changes. One poll timer, never stacked.
  // onOffline(isOffline, lastOkDate) fires when a network failure starts or ends.
  live(cb, onOffline) {
    let last = -1, timer = null, off = false;
    const setOff = (v) => { if (v !== off) { off = v; if (onOffline) onOffline(v, API.lastOk); } };
    const ping = async () => {
      try { await cb(); API.lastOk = new Date(); setOff(false); }
      catch (e) { if (!e || !e.status) setOff(true); else setOff(false); }
    };
    const poll = () => { if (!timer) timer = setInterval(ping, 5000); };
    ping();
    window.addEventListener('online', ping);
    window.addEventListener('offline', () => setOff(true));
    try {
      const es = new EventSource('/api/events');
      es.onmessage = (ev) => { const v = Number(ev.data); if (v !== last) { last = v; ping(); } };
      es.onerror = () => { poll(); }; // the browser reconnects on its own; polling covers the gap
    } catch { poll(); }
  },
  // Localized text for an API error; falls back to the server message, then a generic line.
  errText(e) { if (!e || !e.status) return t('err_offline'); const k = 'err_' + (e.code || 'server'); const s = t(k); return s === k ? (e.message || t('err_generic')) : s; },
  // Button busy state: CSS spinner, disables the button.
  btnLoading(b, on) { if (!b) return; b.classList.toggle('loading', !!on); b.disabled = !!on; },
  // Placeholder rows shown until the first live data arrives.
  skelRows(n) { let s = ''; for (let i = 0; i < n; i++) s += '<li class="skrow" aria-hidden="true"><span class="sk" style="width:34px;height:30px"></span><span class="sk" style="flex:1;height:16px"></span><span class="sk" style="width:64px;height:16px"></span></li>'; return s; },
  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
};

const initials = (n) => String(n).replace(/^Dr\.?\s*/i, '').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
function istHour() { const d = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000); return d.getHours() + d.getMinutes() / 60; }
function isOpen(cfg) { const h = istHour(); return (cfg.hours || []).some(([a, b]) => h >= a && h < b); }
function fill(tpl, vars) { return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : vars[k])); }
function hhmm(d) { return (d || new Date()).toLocaleTimeString((typeof LOCALE === 'function' ? LOCALE() : 'en-IN'), { hour: 'numeric', minute: '2-digit' }); }

// Fills the shared header and status line, returns the public config.
async function paintTheme() {
  let cfg = null;
  try { cfg = await API.call('/api/config', { auth: false }); } catch { return null; }
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('clinicName', cfg.name);
  set('logo', (cfg.name || 'C').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase());
  const sub = document.getElementById('clinicSub');
  if (sub && !sub.textContent) sub.textContent = [...new Set((cfg.doctors || []).map((d) => d.speciality).filter(Boolean))].join(' \u00b7 ');
  const st = document.getElementById('status');
  if (st) {
    const open = isOpen(cfg);
    st.classList.toggle('closed', !open);
    document.getElementById('statusTxt').innerHTML = `<b>${open ? t('open_now_s') : t('closed_now_s')}</b> \u00b7 ${API.esc((cfg.days ? cfg.days + ', ' : '') + (cfg.timings || ''))}`;
  }
  set('clinicTimings', cfg.timings || '');
  return cfg;
}

// Short two-tone chime for the TV page.
function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const tone = (f, at, dur) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + dur + 0.05);
    };
    tone(880, 0, 0.5); tone(660, 0.18, 0.6);
  } catch { /* audio blocked until a tap */ }
}

// Pressing Enter in a PIN (or any single-field login) box clicks the sign-in button.
function enterSubmits(inputId, btnId) {
  const el = document.getElementById(inputId);
  if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById(btnId).click(); } });
}

// Accessible confirm dialog. Resolves true or false.
function confirmDialog(title, text, yes, no) {
  return new Promise((resolve) => {
    const w = document.createElement('div');
    w.className = 'scrim';
    w.innerHTML = `<div class="dlg t-modal" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT" style="font-size:17px;margin-bottom:6px">${API.esc(title)}</h2><p class="muted">${API.esc(text)}</p><div class="btn-row"><button class="b-line" data-v="0">${API.esc(no)}</button><button class="btn-danger" data-v="1">${API.esc(yes)}</button></div></div>`;
    w.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b || e.target === w) { w.remove(); resolve(!!b && b.dataset.v === '1'); } });
    document.body.appendChild(w);
    w.querySelector('button').focus();
  });
}

// Split-flap token display. flap(el, '16') builds tiles; changed digits flip.
function flap(el, val) {
  const v = String(val == null || val === '' ? '--' : val).padStart(2, '0');
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (el.dataset.v === v) return;
  const old = el.dataset.v; el.dataset.v = v;
  if (!old || el.children.length !== v.length) { el.innerHTML = [...v].map((c) => `<span class="fl${c === '-' ? ' nil' : ''}">${API.esc(c)}</span>`).join(''); return; }
  [...v].forEach((c, i) => {
    const tile = el.children[i];
    if (tile.textContent === c) return;
    if (calm) { tile.textContent = c; return; }
    tile.textContent = c; tile.classList.toggle('nil', c === '-');
    tile.classList.remove('flip'); void tile.offsetWidth; tile.classList.add('flip'); // transitions.dev number pop-in
    setTimeout(() => tile.classList.remove('flip'), 540);
  });
}

// Restore a flap's previous value after its container was re-rendered, so the next flap() animates.
function flapKeep(el, oldV) { if (!el || !oldV) return; el.dataset.v = oldV; el.innerHTML = [...oldV].map((c) => `<span class="fl${c === '-' ? ' nil' : ''}">${API.esc(c)}</span>`).join(''); }

// Keep the screen awake on the TV, reception and doctor pages (a sleeping TV or tablet hides the queue).
(function () {
  if (!/^\/(tv|desk|doctor)\/?$/.test(location.pathname) || !('wakeLock' in navigator)) return;
  var lock = null;
  function grab() { navigator.wakeLock.request('screen').then(function (l) { lock = l; window.__wakeLock = true; l.addEventListener('release', function () { window.__wakeLock = false; }); }).catch(function () {}); }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') grab(); });
  grab();
})();

// Wrong PIN / form error: shake the field as well as showing the message (reel rule: shake on error).
(function () {
  function watch(err) {
    new MutationObserver(function () {
      if (!err.textContent.trim()) return;
      var f = err.previousElementSibling && err.previousElementSibling.querySelector ? (err.previousElementSibling.querySelector('input') || err.previousElementSibling) : null;
      if (!f) return;
      f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
      var inp = f.tagName === 'INPUT' ? f : f.querySelector('input'); if (inp) inp.setAttribute('aria-invalid', 'true');
    }).observe(err, { childList: true, characterData: true, subtree: true });
  }
  document.addEventListener('DOMContentLoaded', function () { document.querySelectorAll('.err').forEach(watch); });
})();
