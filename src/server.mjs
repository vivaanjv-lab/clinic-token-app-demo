// HTTP server: JSON API + static pages + server-sent events. No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as E from './engine.mjs';
import * as P from './push.mjs';
import { remoteFromEnv } from './remote.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');

export const hashPin = (pin, salt = crypto.randomBytes(8).toString('hex')) => `${salt}:${crypto.scryptSync(String(pin), salt, 32).toString('hex')}`;
const checkPin = (pin, stored) => {
  if (!stored) return false;
  const [salt, h] = stored.split(':');
  const a = Buffer.from(h, 'hex'); const b = crypto.scryptSync(String(pin), salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export function demoState() {
  const env = process.env;
  const s = E.newState({ name: env.CLINIC_NAME || 'Sharma Family Clinic', whatsapp_number: env.CLINIC_WHATSAPP || '919876543210', timings: env.CLINIC_TIMINGS || '10 AM-1 PM, 5-8 PM', language_default: env.CLINIC_LANG || 'en', keep_days: 30, reception_pin_hash: hashPin(env.RECEPTION_PIN || '1234') }, [
    { id: 'a', name: env.DOCTOR_A_NAME || 'Dr A. Sharma', room: env.DOCTOR_A_ROOM || '1', pin_hash: hashPin(env.DOCTOR_A_PIN || '1111') },
    { id: 'b', name: env.DOCTOR_B_NAME || 'Dr R. Iyer', room: env.DOCTOR_B_ROOM || '2', pin_hash: hashPin(env.DOCTOR_B_PIN || '2222') },
  ]);
  return s;
}

// Public clinic details shown on the pages (demo clinic, fictional). Env vars override for a real clinic.
const CLINIC_INFO = {
  days: process.env.CLINIC_DAYS || 'Mon to Sat', hours: [[10, 13], [17, 20]],
  address: process.env.CLINIC_ADDRESS || 'Shop 4, Shivtirth Apartments, Karve Road, Kothrud, Pune 411038',
  phone: process.env.CLINIC_PHONE || '+91 98765 43210', review_url: 'https://www.google.com/search?q=Sharma+Family+Clinic+Kothrud+Pune+reviews', languages: process.env.CLINIC_LANGUAGES || 'English, Hindi, Marathi',
  doctors: { a: { initials: process.env.DOCTOR_A_INITIALS || 'AS', qual: process.env.DOCTOR_A_QUAL || 'MBBS, MD', speciality: process.env.DOCTOR_A_SPECIALITY || 'General Medicine' }, b: { initials: process.env.DOCTOR_B_INITIALS || 'RI', qual: process.env.DOCTOR_B_QUAL || 'MBBS, DCH', speciality: process.env.DOCTOR_B_SPECIALITY || 'Paediatrics' } },
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const PAGES = { '/': 'index.html', '/desk': 'desk.html', '/doctor': 'doctor.html', '/tv': 'tv.html', '/book': 'book.html', '/admin': 'admin.html' };

export function createApp({ clock = () => Date.now(), dataFile = null, seed = demoState, remote = null } = {}) {
  let state = dataFile && fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')) : seed();
  if (!state.vapid) state.vapid = P.genVapid();
  // Free Web Push: tell patients who allowed it when they are 2 ahead and when they are called.
  let sweeping = false;
  const pushSweep = async () => {
    if (sweeping) return; sweeping = true;
    try {
      const nowMs = Date.now();
      for (const v of Object.values(state.visits)) {
        if (!v.push || v.day !== E.dayOf(nowMs)) continue;
        let msg = null;
        if ((v.status === 'called' || v.status === 'in_consult') && !v.pc) { v.pc = 1; msg = { t: 'Your turn', b: `Token ${v.token_no}: please go in now.` }; }
        else if (v.status === 'waiting' && !v.pn) { const e = E.estimate(state, v.id, nowMs); if (e.ahead > 0 && e.ahead <= 2) { v.pn = 1; msg = { t: 'Almost your turn', b: `Token ${v.token_no}: ${e.ahead} ahead of you.` }; } }
        if (!msg) continue;
        const code = await P.send(v.push, JSON.stringify({ title: msg.t, body: msg.b, url: '/p/' + v.id }), state.vapid);
        if (code === 404 || code === 410) delete v.push;
      }
    } catch (e) {} finally { sweeping = false; }
  };
  state.sessions = state.sessions || {}; // sha256(token) -> {role, doctorId, at}; lives in the saved state so a redeploy keeps staff signed in
  const sh = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  const sessions = { get size() { return Object.keys(state.sessions).length; } };
  const clients = new Set();
  let saveTimer = null; let lastVersion = state.version;
  const save = () => { if (!dataFile) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => { fs.mkdirSync(path.dirname(dataFile), { recursive: true }); fs.writeFileSync(dataFile + '.tmp', JSON.stringify(state)); fs.renameSync(dataFile + '.tmp', dataFile); if (remote) remote.put(JSON.stringify(state)).catch((e) => console.error('remote save failed', e.message)); }, 200); };
  const afterWrite = () => { if (state.version !== lastVersion) { lastVersion = state.version; save(); pushSweep(); for (const c of clients) c.write(`data: ${state.version}\n\n`); } };
  const viewCache = { key: '', map: new Map() };
  const attempts = new Map(); // ip -> {n, until}
  const bookAttempts = new Map(); // ip -> [timestamps]

  const json = (res, code, body) => { const t = JSON.stringify(body); res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(t); };
  const readBody = (req) => new Promise((resolve, reject) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 20000) { reject(new E.EngineError('too_big')); req.destroy(); } }); req.on('end', () => { try { const j = b ? JSON.parse(b) : {}; if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('x'); resolve(j); } catch { reject(new E.EngineError('bad_json')); } }); });
  // Behind Render's proxy the socket IP is the proxy for everyone, so use the forwarded client IP.
  // The proxy appends the real client IP at the END of the list; the first entries can be forged by the caller, which would defeat the PIN lockout.
  const clientIp = (req) => { const l = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean); return l[l.length - 1] || req.socket.remoteAddress || 'x'; };
  const SESSION_MS = 12 * 3600e3;
  const authed = (req) => { const raw = req.headers['x-session'] || ''; if (!raw) return null; const k = sh(raw); const s = state.sessions[k]; if (!s) return null; if (Date.now() - s.at > SESSION_MS) { delete state.sessions[k]; return null; } return s; };
  const acctFails = new Map(); // role|doctor -> [timestamps]: caps guessing across ALL IPs
  const need = (sess, role, doctorId) => {
    if (!sess) throw new E.EngineError('auth', 'Sign in first');
    if (role === 'reception' && sess.role !== 'reception') throw new E.EngineError('forbidden', 'Reception only');
    if (role === 'staff' && sess.role === 'doctor' && doctorId && sess.doctorId !== doctorId) throw new E.EngineError('forbidden', 'That is another doctor');
  };

  async function api(req, res, url) {
    const now = clock();
    const p = url.pathname;
    const INFO = { ...CLINIC_INFO, ...(state.info || {}), doctors: CLINIC_INFO.doctors };
    const dinfo = (id) => ({ ...(CLINIC_INFO.doctors[id] || {}), ...((state.info && state.info.doctors && state.info.doctors[id]) || {}) });
    const m = req.method;
    E.tick(state, now);
    const sess = authed(req);

    if (m === 'GET' && p === '/api/config') return json(res, 200, { paused: !!state.paused_bookings, name: state.clinic.name, whatsapp_number: state.clinic.whatsapp_number, timings: state.clinic.timings, language_default: state.clinic.language_default, theme: state.clinic.theme_colour, days: INFO.days, hours: INFO.hours, address: INFO.address, phone: INFO.phone, review_url: process.env.CLINIC_REVIEW_URL || INFO.review_url || '', languages: INFO.languages, doctors: state.doctors.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name, room: d.room, ...dinfo(d.id) })) });

    if (m === 'POST' && p === '/api/login') {
      const b = await readBody(req);
      // lockout is per client IP and per account, so wrong doctor PINs never lock reception out
      const ip = `${clientIp(req)}|${b.role}|${b.doctorId || ''}`;
      const acct = `${b.role}|${b.doctorId || ''}`;
      const af = (acctFails.get(acct) || []).filter((t) => now - t < 60000);
      if (af.length >= 20) return json(res, 429, { error: 'too_many', message: 'Too many tries. Wait a minute.' });
      const a = attempts.get(ip) || { n: 0, until: 0 };
      if (a.until > now) return json(res, 429, { error: 'too_many', message: 'Too many tries. Wait a minute.' });
      let ok = false; let session = null;
      if (b.role === 'reception') { ok = checkPin(b.pin, state.clinic.reception_pin_hash); session = { role: 'reception' }; }
      else if (b.role === 'doctor') { const d = state.doctors.find((x) => x.id === b.doctorId && x.active); ok = !!d && checkPin(b.pin, d.pin_hash); session = { role: 'doctor', doctorId: b.doctorId }; }
      if (!ok) { af.push(now); acctFails.set(acct, af); a.n++; if (a.n >= 5) { a.until = now + 60000; a.n = 0; } attempts.set(ip, a); return json(res, 401, { error: 'bad_pin', message: 'Wrong PIN' }); }
      attempts.delete(ip);
      const token = crypto.randomBytes(18).toString('hex'); for (const [k, v] of Object.entries(state.sessions)) if (Date.now() - v.at > SESSION_MS) delete state.sessions[k]; state.sessions[sh(token)] = { ...session, at: Date.now() }; save();
      return json(res, 200, { session: token, role: session.role, doctorId: session.doctorId || null });
    }

    if (m === 'GET' && p === '/api/state') {
      need(sess, 'staff');
      const ids = sess.role === 'reception' ? state.doctors.filter((d) => d.active).map((d) => d.id) : [sess.doctorId];
      return json(res, 200, { now, clinic: { name: state.clinic.name, whatsapp_number: state.clinic.whatsapp_number, theme: state.clinic.theme_colour }, version: state.version, doctors: ids.map((id) => E.staffView(state, id, now)), undo: state.undo && now - state.undo.at <= E.RULES.undoMs && (sess.role === 'reception' ? state.undo.actor === 'receptionist' : state.undo.actor === `doctor:${sess.doctorId}`) ? { action: state.undo.action, left_ms: E.RULES.undoMs - (now - state.undo.at) } : null });
    }

    if (m === 'GET' && p === '/api/admin') {
      need(sess, 'reception');
      return json(res, 200, { clinic: { name: state.clinic.name, phone: INFO.phone, address: INFO.address, timings: state.clinic.timings, review_url: INFO.review_url || '', whatsapp_number: state.clinic.whatsapp_number }, doctors: state.doctors.map((d) => ({ id: d.id, name: d.name, room: d.room, active: d.active, ...dinfo(d.id) })) });
    }
    if (m === 'GET' && p === '/api/push-key') return json(res, 200, { key: state.vapid.pub });
    if (m === 'GET' && p === '/api/history') { need(sess, 'reception'); return json(res, 200, { days: E.history(state, now, 7) }); }
    if (m === 'GET' && p === '/api/export.csv') {
      need(sess, 'reception');
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="tokens-${E.dayOf(now)}.csv"` });
      return res.end(E.exportCsv(state, E.dayOf(now)));
    }

    if (m === 'GET' && p === '/api/tv') return json(res, 200, E.tvView(state, now));

    let mm = p.match(/^\/api\/p\/([A-Za-z0-9]{6,40})(\/cancel|\/rate|\/here|\/push)?$/);
    if (mm) {
      const v = state.visits[mm[1]];
      if (!v) return json(res, 404, { error: 'no_visit', message: 'Token not found' });
      if (m === 'GET' && !mm[2]) {
        // many phones refetch on every queue change: compute each view once per version
        const key = `${state.version}|${E.dayOf(now)}|${Math.floor(now / 60000)}`;
        if (viewCache.key !== key) { viewCache.key = key; viewCache.map.clear(); }
        let t = viewCache.map.get(v.id); if (!t) { t = JSON.stringify(E.patientView(state, v.id, now)); viewCache.map.set(v.id, t); }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(t);
      }
      if (m === 'POST' && mm[2] === '/push') { const b = await readBody(req); const sub = b && b.subscription; if (!sub || !P.okEndpoint(sub.endpoint) || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string' || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 60) return json(res, 400, { error: 'bad_subscription' }); v.push = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }; save(); return json(res, 200, { ok: true }); }
      if (m === 'POST' && mm[2] === '/here') { E.arrive(state, v.id, now); afterWrite(); return json(res, 200, E.patientView(state, v.id, now)); }
      if (m === 'POST' && mm[2] === '/rate') { const b = await readBody(req); E.rate(state, v.id, b.stars, now, b.comment); afterWrite(); return json(res, 200, E.patientView(state, v.id, now)); }
      if (m === 'POST' && mm[2]) { E.cancel(state, v.id, now, 'patient'); afterWrite(); return json(res, 200, E.patientView(state, v.id, now)); }
    }

    // Public self-booking: no login, rate-limited per IP. Books for today, now.
    if (m === 'POST' && p === '/api/book') {
      const ip = clientIp(req);
      const a = bookAttempts.get(ip) || [];
      const recent = a.filter((t) => now - t < 3600e3);
      if (recent.length >= 60) /* a clinic's waiting-room wifi is one IP */ return json(res, 429, { error: 'too_many', message: 'Too many bookings from this network. Try later or call the clinic.' });
      const b = await readBody(req);
      const slotTime = E.resolveSlot(b.where, b.slot, now);
      const out = E.issueToken(state, { doctorId: b.doctorId, name: b.name, mobile: b.mobile, source: 'booked', slotTime, home: b.where === 'home', priority: b.priority || 'none', actor: 'patient' }, now);
      recent.push(now); bookAttempts.set(ip, recent);
      afterWrite();
      return json(res, 200, { ok: true, id: out.id, token: out.token_no, doctorId: out.doctor_id, slot_time: slotTime > now ? slotTime : null });
    }

    if (m === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write(`retry: 3000\ndata: ${state.version}\n\n`); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }

    if (m === 'POST' && p.startsWith('/api/')) {
      const b = await readBody(req);
      const doctorId = sess && sess.role === 'doctor' ? sess.doctorId : b.doctorId;
      if (sess && sess.role === 'doctor' && b.doctorId && b.doctorId !== sess.doctorId) throw new E.EngineError('forbidden', 'That is another doctor');
      const actorOf = () => (sess.role === 'reception' ? 'receptionist' : `doctor:${sess.doctorId}`);
      let out;
      switch (p) {
        case '/api/token': need(sess, 'reception'); out = E.issueToken(state, { doctorId, name: b.name, mobile: b.mobile, source: b.source || 'walk_in', slotTime: b.slotTime ?? null, priority: b.priority || 'none' }, now); out = { id: out.id, token: out.token_no, doctorId: out.doctor_id }; break;
        case '/api/next': need(sess, 'staff', doctorId); out = E.callNext(state, doctorId, now, actorOf()); out = out && { token: out.token_no }; break;
        case '/api/done': need(sess, 'staff', doctorId); E.markDone(state, doctorId, now, actorOf()); out = {}; break;
        case '/api/begin': need(sess, 'staff', doctorId); E.beginConsult(state, doctorId, now, actorOf()); out = {}; break;
        case '/api/again': need(sess, 'staff', doctorId); E.callAgain(state, doctorId, now, actorOf()); out = {}; break;
        case '/api/skip': need(sess, 'staff', doctorId); E.skip(state, doctorId, now, actorOf()); out = {}; break;
        case '/api/delay': need(sess, 'staff', doctorId); E.postDelay(state, doctorId, b.minutes, b.text, now, actorOf()); out = {}; break;
        case '/api/hold': case '/api/release': case '/api/cancel': case '/api/reopen': {
          need(sess, 'reception');
          const fn = { '/api/hold': (id) => E.hold(state, id, b.reason, now), '/api/release': (id) => E.release(state, id, now), '/api/cancel': (id) => E.cancel(state, id, now), '/api/reopen': (id) => E.reopen(state, id, now) }[p];
          fn(b.visitId); out = {}; break;
        }
        case '/api/arrive': need(sess, 'reception'); E.arrive(state, b.visitId, now); out = {}; break;
        case '/api/move': need(sess, 'reception'); E.transfer(state, b.visitId, b.toDoctorId, now); out = {}; break;
        case '/api/fee': need(sess, 'reception'); E.setFee(state, b.visitId, b.amount, b.mode, now); out = {}; break;
        case '/api/admin': {
          need(sess, 'reception');
          const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
          const okPin = (v) => /^\d{4,8}$/.test(String(v));
          const c = b.clinic || {};
          state.info = state.info || {}; state.info.doctors = state.info.doctors || {};
          if (c.name !== undefined) { if (!str(c.name, 60)) throw new E.EngineError('bad_admin', 'Clinic name is required'); state.clinic.name = str(c.name, 60); }
          if (c.timings !== undefined) state.clinic.timings = str(c.timings, 80);
          if (c.phone !== undefined) state.info.phone = str(c.phone, 30);
          if (c.address !== undefined) state.info.address = str(c.address, 200);
          if (c.review_url !== undefined) { const u = str(c.review_url, 300); if (u && !/^https:\/\//.test(u)) throw new E.EngineError('bad_admin', 'Review link must start with https://'); state.info.review_url = u; }
          if (c.whatsapp_number !== undefined) { const w = str(c.whatsapp_number, 15).replace(/\D/g, ''); if (w && w.length < 10) throw new E.EngineError('bad_admin', 'WhatsApp number needs country code, digits only'); state.clinic.whatsapp_number = w || state.clinic.whatsapp_number; }
          if (b.reception_pin !== undefined && b.reception_pin !== '') { if (!okPin(b.reception_pin)) throw new E.EngineError('bad_admin', 'PIN must be 4 to 8 digits'); state.clinic.reception_pin_hash = hashPin(b.reception_pin); }
          for (const x of (b.doctors || [])) {
            const d = state.doctors.find((q) => q.id === x.id); if (!d) continue;
            if (x.name !== undefined) { if (!str(x.name, 60)) throw new E.EngineError('bad_admin', 'Doctor name is required'); d.name = str(x.name, 60); }
            if (x.room !== undefined) d.room = str(x.room, 10);
            const di = state.info.doctors[d.id] = state.info.doctors[d.id] || {};
            if (x.qual !== undefined) di.qual = str(x.qual, 60);
            if (x.speciality !== undefined) di.speciality = str(x.speciality, 60);
            if (x.name !== undefined) di.initials = d.name.replace(/^Dr\.?\s*/i, '').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
            if (x.pin !== undefined && x.pin !== '') { if (!okPin(x.pin)) throw new E.EngineError('bad_admin', 'PIN must be 4 to 8 digits'); d.pin_hash = hashPin(x.pin); for (const [k, v] of Object.entries(state.sessions)) if (v.role === 'doctor' && v.doctorId === d.id) delete state.sessions[k]; }
          }
          state.version++; out = {}; break;
        }
        case '/api/pause': need(sess, 'reception'); out = E.setPaused(state, !!b.paused, now); break;
        case '/api/admin-scrub-mobile': { // TEMP one-off demo cleanup; reverted after use
          need(sess, 'reception');
          const target = String(b.mobile || '').replace(/\D/g, '');
          if (!/^\d{10}$/.test(target)) throw new E.EngineError('bad_admin', '10 digit mobile required');
          let scrubbed = 0;
          for (const v of Object.values(state.visits)) { if (v.mobile === target) { v.mobile = ''; scrubbed++; } }
          state.version++; out = { scrubbed }; break;
        }
        case '/api/undo': need(sess, 'staff'); out = { undone: E.undo(state, now, actorOf()) }; break;
        default: return json(res, 404, { error: 'not_found' });
      }
      afterWrite();
      return json(res, 200, { ok: true, ...out });
    }
    return json(res, 404, { error: 'not_found' });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('x-frame-options', 'DENY'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('content-security-policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      let file = PAGES[url.pathname] || (/^\/p\/[A-Za-z0-9]{6,40}$/.test(url.pathname) ? 'patient.html' : url.pathname.slice(1));
      const full = path.normalize(path.join(PUBLIC, file));
      if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); return fs.createReadStream(path.join(PUBLIC, '404.html')).pipe(res); }
      res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      fs.createReadStream(full).pipe(res);
    } catch (e) {
      if (e instanceof E.EngineError) return json(res, e.code === 'auth' ? 401 : e.code === 'forbidden' ? 403 : 400, { error: e.code, message: e.message });
      console.error(e); json(res, 500, { error: 'server', message: 'Something went wrong' });
    }
  });
  const pushTimer = setInterval(pushSweep, 20000); pushTimer.unref();
  const beat = setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25000); beat.unref();
  return { server, get state() { return state; }, sessions, close: () => { clearTimeout(saveTimer); clearInterval(beat); for (const c of clients) c.end(); server.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const dataFile = process.env.DATA_FILE || path.join(here, '..', 'data', 'state.json');
  const remote = remoteFromEnv();
  if (remote) { try { const txt = await remote.get(); if (txt) { fs.mkdirSync(path.dirname(dataFile), { recursive: true }); fs.writeFileSync(dataFile, txt); console.log('state restored from remote store'); } } catch (e) { console.error('remote restore failed', e.message); } }
  const app = createApp({ dataFile, remote });
  setInterval(() => { E.purge(app.state, Date.now()); }, 6 * 3600e3);
  // Render stops the instance with SIGTERM: flush the latest state first so nothing from the last second is lost.
  process.on('SIGTERM', async () => { try { const t = JSON.stringify(app.state); fs.mkdirSync(path.dirname(dataFile), { recursive: true }); fs.writeFileSync(dataFile, t); if (remote) await remote.put(t); } catch (e) {} process.exit(0); });
  app.server.listen(port, '0.0.0.0', () => console.log(`Clinic token app on http://localhost:${port}  (demo PINs: reception 1234, Dr Sharma 1111, Dr Iyer 2222)`));
}
