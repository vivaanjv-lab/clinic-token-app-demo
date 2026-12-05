// Shared API + session + live-update helpers.
const API = {
  sessionKey: 'clinic.session',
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
  // Re-run cb() whenever the server version changes. Falls back to 5s polling.
  live(cb) {
    let last = -1;
    const ping = async () => { try { await cb(); } catch { /* transient */ } };
    ping();
    try {
      const es = new EventSource('/api/events');
      es.onmessage = (ev) => { const v = Number(ev.data); if (v !== last) { last = v; ping(); } };
      es.onerror = () => { es.close(); setInterval(ping, 5000); };
    } catch { setInterval(ping, 5000); }
  },
  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
};

async function paintTheme() {
  try {
    const cfg = await API.call('/api/config', { auth: false });
    if (cfg.theme) document.documentElement.style.setProperty('--theme', cfg.theme);
    const sb = document.getElementById('clinicTimings'); if (sb && !sb.textContent && cfg.timings) sb.textContent = cfg.timings;
    return cfg;
  } catch { return null; }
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

// ---- shared header + helpers ----
const initials = (n) => String(n).replace(/^Dr\.?\s*/i, '').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
function istHour() { const d = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000); return d.getHours() + d.getMinutes() / 60; }
function isOpen(cfg) { const h = istHour(); return (cfg.hours || []).some(([a, b]) => h >= a && h < b); }
function fill(tpl, vars) { return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : vars[k])); }
const _paintTheme = paintTheme;
paintTheme = async function () {
  const cfg = await _paintTheme();
  if (!cfg) return cfg;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('clinicName', cfg.name);
  set('logo', (cfg.name || 'C')[0].toUpperCase());
  const sub = document.getElementById('clinicSub');
  if (sub && !sub.textContent) sub.textContent = [...new Set(cfg.doctors.map((d) => d.speciality).filter(Boolean))].join(' & ');
  const open = isOpen(cfg);
  const chip = document.getElementById('chipOpen');
  if (chip) { chip.classList.toggle('closed', !open); chip.lastElementChild.textContent = open ? t('open_chip') : t('closed_chip'); }
  set('chipHours', cfg.timings || '');
  return cfg;
};
