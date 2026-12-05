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
