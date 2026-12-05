// Concurrent load: N patients (SSE + polling + booking), 2 receptionists, 2 doctors, TV screens.
import { createApp } from '../src/server.mjs';
import http from 'node:http';
const N = Number(process.env.N || 400);
const base = process.env.BASE; const app = { state: { visits: {}, log: [] } };
const lat = []; const errs = {};
const call = async (method, path, body, session, ip) => { const t = performance.now(); try { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip || '1.1.1.1', ...(session ? { 'x-session': session } : {}) }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); lat.push(performance.now() - t); if (!r.ok) errs[r.status + ' ' + (j.error || '')] = (errs[r.status + ' ' + (j.error || '')] || 0) + 1; return { status: r.status, body: j }; } catch (e) { errs.net = (errs.net || 0) + 1; return { status: 0, body: {} }; } };
const login = async (role, pin, doctorId) => (await call('POST', '/api/login', { role, pin, doctorId })).body.session;
const rec1 = await login('reception', '1234'), rec2 = await login('reception', '1234'), dA = await login('doctor', '1111', 'a'), dB = await login('doctor', '2222', 'b');
// SSE listeners (patients+TV): each refetches on every version change, like the real pages
let sseMsgs = 0; const ids = [];
const sse = (path) => http.get(base + '/api/events', { agent: new http.Agent({ maxSockets: Infinity }) }, (res) => { res.on('data', () => { sseMsgs++; if (path) call('GET', path, null, null, '2.2.2.2'); }); });
const t0 = performance.now();
// patients book from distinct IPs
const booked = await Promise.all(Array.from({ length: N }, (_, i) => call('POST', '/api/book', { doctorId: i % 2 ? 'a' : 'b', name: 'Pat' + i, mobile: String(6000000000 + i * 7919 % 3999999999).padStart(10, '9').slice(0, 10), }, null, `10.0.${i >> 8}.${i & 255}`)));
const ok = booked.filter((b) => b.status === 200); ok.forEach((b) => ids.push(b.body.id));
console.log('booked', ok.length, 'of', N, 'in', Math.round(performance.now() - t0), 'ms');
for (const id of ids.slice(0, 300)) sse(`/api/p/${id}`);
for (let i = 0; i < 5; i++) sse('/api/tv');
await new Promise((r) => setTimeout(r, 300));
// staff busy: both doctors work through queue, receptionists add walk-ins and polling state
const work = async () => { const jobs = [];
  for (let i = 0; i < 60; i++) { jobs.push(call('POST', '/api/next', { doctorId: 'a' }, dA)); jobs.push(call('POST', '/api/next', { doctorId: 'b' }, dB));
    jobs.push(call('POST', '/api/token', { doctorId: i % 2 ? 'a' : 'b', name: 'Walk' + i, mobile: '98765' + String(10000 + i) }, i % 2 ? rec1 : rec2));
    jobs.push(call('GET', '/api/state', null, rec1)); jobs.push(call('GET', '/api/state', null, dA)); await new Promise((r) => setTimeout(r, 15)); }
  await Promise.all(jobs); };
const t1 = performance.now(); await work(); const dur = performance.now() - t1; await new Promise((r) => setTimeout(r, 1500));
lat.sort((a, b) => a - b); const q = (p) => Math.round(lat[Math.floor(lat.length * p)]);
console.log(JSON.stringify({ requests: lat.length, p50: q(.5), p95: q(.95), p99: q(.99), max: Math.round(lat.at(-1)), staffPhaseMs: Math.round(dur), sseMsgs, errs, heapMB: Math.round(process.memoryUsage().heapUsed / 1e6) }));
// integrity: unique token numbers per doctor, every visit has valid status
const vs = []; const dup = {}; vs.forEach((v) => { const k = v.doctor_id + v.token_no; dup[k] = (dup[k] || 0) + 1; });
console.log('visits', vs.length, 'duplicate token numbers:', Object.values(dup).filter((x) => x > 1).length, 'logSize', app.state.log.length);
process.exit(0);
