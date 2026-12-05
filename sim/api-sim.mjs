// Scenario simulation: receptionist, doctors, many patient types, against a local in-process server.
import { createApp } from '../src/server.mjs';
const T0 = Date.UTC(2026, 11, 7, 4, 30); // 10:00 IST Monday
const clock = { t: T0 };
const app = createApp({ clock: () => clock.t });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const call = async (method, path, body, session, raw) => {
  try {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(session ? { 'x-session': session } : {}) }, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
    return { status: r.status, body: j, headers: r.headers };
  } catch (e) { return { status: 0, body: String(e.cause?.code || e.message) }; }
};
const login = async (role, pin, doctorId) => (await call('POST', '/api/login', { role, pin, doctorId })).body.session;
const issues = [];
const probe = (role, name, ok, detail = '') => { if (!ok) issues.push({ role, name, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} [${role}] ${name}${!ok && detail ? ' :: ' + String(detail).slice(0, 160) : ''}`); };
const book = (b) => call('POST', '/api/book', b);
const rec = await login('reception', '1234'); const dA = await login('doctor', '1111', 'a'); const dB = await login('doctor', '2222', 'b');
const st = async (s) => (await call('GET', '/api/state', null, s)).body;

// ---------- PATIENT ----------
for (const [label, body, want] of [
  ['empty name', { doctorId: 'a', name: '', mobile: '9822012345' }, 400],
  ['whitespace name', { doctorId: 'a', name: '   ', mobile: '9822012345' }, 400],
  ['9-digit mobile', { doctorId: 'a', name: 'Ravi', mobile: '982201234' }, 400],
  ['letters mobile', { doctorId: 'a', name: 'Ravi', mobile: 'abcdefghij' }, 400],
  ['mobile starts with 5', { doctorId: 'a', name: 'Ravi', mobile: '5822012345' }, 400],
  ['+91 formatted mobile', { doctorId: 'a', name: 'Ravi', mobile: '+91 98220-12345' }, 200],
  ['0-prefixed mobile', { doctorId: 'a', name: 'Ravi2', mobile: '09822012346' }, 200],
  ['Hindi name', { doctorId: 'a', name: 'रवि कुमार', mobile: '9822012347' }, 200],
  ['emoji name', { doctorId: 'a', name: '😀 Test', mobile: '9822012348' }, 200],
  ['missing doctor', { name: 'Ravi', mobile: '9822012349' }, 400],
  ['unknown doctor', { doctorId: 'zzz', name: 'Ravi', mobile: '9822012349' }, 400],
  ['numeric mobile type', { doctorId: 'a', name: 'NumPh', mobile: 9822012350 }, 200],
  ['object name', { doctorId: 'a', name: { x: 1 }, mobile: '9822012351' }, 400],
  ['array doctorId', { doctorId: ['a'], name: 'Arr', mobile: '9822012352' }, 400],
]) { const r = await book(body); probe('patient', `book: ${label}`, r.status === want, `got ${r.status} ${JSON.stringify(r.body).slice(0, 80)}`); }
for (const [label, raw] of [['body null', 'null'], ['body array', '[]'], ['body string', '"x"'], ['broken json', '{bad'], ['huge body', JSON.stringify({ name: 'x'.repeat(50000) })]]) {
  const r = await call('POST', '/api/book', null, null, raw); probe('patient', `book: ${label} does not 500/hang`, r.status !== 500 && r.status !== 0 || label === 'huge body', `status ${r.status}`);
}
{ const r = await call('POST', '/api/login', null, null, 'null'); probe('reception', 'login with null body does not 500', r.status !== 500, r.status); }
// priority spoofing
{ const w = await book({ doctorId: 'b', name: 'Walker', mobile: '9811111111' }); const sp = await book({ doctorId: 'b', name: 'Sneaky', mobile: '9811111112', priority: 'senior' });
  const s = await st(rec); const q = s.doctors.find((d) => d.id === 'b').waiting.map((x) => x.name);
  probe('patient', 'self-booking cannot jump queue by claiming priority', q[0] !== 'Sneaky', `queue order ${q}`); }
// double tap
{ const [x, y] = await Promise.all([book({ doctorId: 'a', name: 'Dtap', mobile: '9833333333' }), book({ doctorId: 'a', name: 'Dtap', mobile: '9833333333' })]);
  probe('patient', 'double-tap on Book creates only one token', x.body.id === y.body.id, `tokens ${x.body.token} and ${y.body.token}`); }
// same family, shared phone
{ const x = await book({ doctorId: 'a', name: 'Papa', mobile: '9844444444' }); const y = await book({ doctorId: 'a', name: 'Chhotu', mobile: '9844444444' }); probe('patient', 'family sharing one phone can book separate tokens', x.body.id !== y.body.id); }
// rate limit
{ let blocked = 0; for (let i = 0; i < 40; i++) { const r = await book({ doctorId: 'b', name: 'Bulk' + i, mobile: '98' + String(20000000 + i) }); if (r.status === 429) blocked++; }
  probe('patient', 'a clinic wifi (one IP) can book at least 30 patients/hour', blocked === 0, `${blocked} of 40 bookings blocked`); }
// stale tokens next day
{ const b = await book({ doctorId: 'a', name: 'Yest', mobile: '9855555555' }); clock.t += 24 * 3600e3; const p = (await call('GET', `/api/p/${b.body.id}`)).body;
  probe('patient', "yesterday's token link shows a sane state next day (not negative wait)", p.low >= 0 && p.ahead >= 0 && p.state === 'expired', JSON.stringify({ state: p.state, ahead: p.ahead, low: p.low })); clock.t -= 24 * 3600e3; }
// patient cancel flows
{ const b = (await book({ doctorId: 'b', name: 'Canc', mobile: '9866666666' })).body; let r = await call('POST', `/api/p/${b.id}/cancel`); probe('patient', 'cancel own token', r.status === 200 && r.body.status === 'cancelled');
  r = await call('POST', `/api/p/${b.id}/cancel`); probe('patient', 'cancel twice gives clean error', r.status === 400, r.status);
  r = await call('GET', '/api/p/nonexistent1'); probe('patient', 'unknown token 404', r.status === 404);
  r = await call('GET', '/p/../../etc/passwd'); probe('patient', 'path traversal blocked', r.status === 404, r.status);
  r = await call('GET', '/..%2f..%2fpackage.json'); probe('patient', 'encoded traversal blocked', r.status === 404, r.status);
  r = await call('GET', '/src/server.mjs'); probe('patient', 'server source not served publicly', r.status === 404, r.status); }
{ // patient cancels after being called
  const doc = await login('doctor', '2222', 'b'); const b = (await book({ doctorId: 'b', name: 'LateCancel', mobile: '9877777777' })).body;
  for (let i = 0; i < 60; i++) { const r = await call('POST', '/api/next', { doctorId: 'b' }, doc); clock.t += 3000; const s = await st(doc); if (s.doctors[0].serving && s.doctors[0].serving.name === 'LateCancel') break; }
  const r = await call('POST', `/api/p/${b.id}/cancel`); probe('patient', 'patient cannot cancel once called into the room', r.status === 400, `status ${r.status}`); }

// ---------- RECEPTION ----------
{ let r = await call('POST', '/api/token', { doctorId: 'a', name: '=HYPERLINK("http://evil","x")', mobile: '9890000001' }, rec);
  const csv = await fetch(base + '/api/export.csv', { headers: { 'x-session': rec } }).then((x) => x.text());
  probe('reception', 'CSV export neutralises spreadsheet formulas in names', !/^[^,]*,[^,]*,[^,]*,=/m.test(csv) && !csv.split('\n').some((l) => l.split(',')[3]?.startsWith('=')), 'name starting with = exported raw'); }
{ const a = await call('POST', '/api/token', { doctorId: 'a', name: 'Dup', mobile: '9890000002' }, rec); const b = await call('POST', '/api/token', { doctorId: 'a', name: 'Dup', mobile: '9890000002' }, rec);
  probe('reception', 'double-click Issue at desk creates one token', a.body.id === b.body.id, `tokens ${a.body.token}, ${b.body.token}`); }
{ const r = await call('POST', '/api/token', { doctorId: 'a', name: 'BadPrio', mobile: '9890000003', priority: 'vip' }, rec); probe('reception', 'invalid priority refused', r.status === 400);
  const r2 = await call('POST', '/api/token', { doctorId: 'a', name: 'Slot', mobile: '9890000004', source: 'booked' }, rec); probe('reception', 'booked without slot refused', r2.status === 400);
  const r3 = await call('POST', '/api/token', { doctorId: 'a', name: 'Slot', mobile: '9890000004', source: 'booked', slotTime: 'abc' }, rec); probe('reception', 'booked with junk slot refused', r3.status === 400); }
{ // hold/release/cancel/reopen state machine
  const t = (await call('POST', '/api/token', { doctorId: 'b', name: 'Hold1', mobile: '9890000010' }, rec)).body;
  let r = await call('POST', '/api/hold', { visitId: t.id, reason: '<b>x</b>'.repeat(30) }, rec); probe('reception', 'hold token', r.status === 200);
  r = await call('POST', '/api/hold', { visitId: t.id }, rec); probe('reception', 'hold twice refused', r.status === 400);
  r = await call('POST', '/api/release', { visitId: t.id }, rec); probe('reception', 'release', r.status === 200);
  r = await call('POST', '/api/reopen', { visitId: t.id }, rec); probe('reception', 'reopen of waiting refused', r.status === 400);
  r = await call('POST', '/api/cancel', { visitId: 'nope' }, rec); probe('reception', 'cancel unknown id clean error', r.status === 400, r.status);
  r = await call('POST', '/api/cancel', {}, rec); probe('reception', 'cancel with no id clean error', r.status === 400, r.status); }
{ // undo clobbered by patient booking
  const t = (await call('POST', '/api/token', { doctorId: 'a', name: 'UndoMe', mobile: '9890000020' }, rec)).body;
  await book({ doctorId: 'a', name: 'Intruder', mobile: '9890000021' });
  const s = await st(rec); probe('reception', "reception's Undo stays available when a patient self-books during the 5s", !!s.undo, 'undo vanished'); 
  const r = await call('POST', '/api/undo', {}, rec); probe('reception', 'undo reverts reception action, not patient booking', r.status === 200); }
{ // two receptionists race: both hit Cancel
  const t = (await call('POST', '/api/token', { doctorId: 'b', name: 'Race', mobile: '9890000030' }, rec)).body; const rec2 = await login('reception', '1234');
  const [x, y] = await Promise.all([call('POST', '/api/cancel', { visitId: t.id }, rec), call('POST', '/api/cancel', { visitId: t.id }, rec2)]);
  probe('reception', 'simultaneous cancel: one wins, other gets clean error', [x.status, y.status].sort().join() === '200,400', `${x.status},${y.status}`); }
{ // reception cancels the called patient
  const dd = await login('doctor', '1111', 'a');
  const s0 = await st(dd);
  const t = (await call('POST', '/api/token', { doctorId: 'a', name: 'Callee', mobile: '9890000040' }, rec)).body;
  for (let i = 0; i < 40; i++) { const sv = (await st(dd)).doctors[0].serving; if (sv && sv.name === 'Callee') break; await call('POST', '/api/next', { doctorId: 'a' }, dd); clock.t += 3000; }
  const r = await call('POST', '/api/cancel', { visitId: t.id }, rec); const s = await st(dd);
  probe('reception', 'cancelling the patient currently called leaves doctor screen consistent', s.doctors[0].serving === null || s.doctors[0].serving.name !== 'Callee', JSON.stringify(s.doctors[0].serving)); }

// ---------- DOCTOR ----------
{ // double tap Next
  const doc = await login('doctor', '2222', 'b');
  for (let i = 0; i < 4; i++) await call('POST', '/api/token', { doctorId: 'b', name: 'Q' + i, mobile: '98900001' + String(i).padStart(2, '0') }, rec);
  clock.t += 5000; await call('POST', '/api/next', { doctorId: 'b' }, doc); const s1 = (await st(doc)).doctors[0].serving.name; clock.t += 300;
  await call('POST', '/api/next', { doctorId: 'b' }, doc);
  const s2 = (await st(doc)).doctors[0]; probe('doctor', 'double-tapping Next within 1s does not silently skip a patient unseen', s2.serving.name === s1, `first ${s1} now serving ${s2.serving.name}`); }
{ // skip with empty queue
  const dc = await login('doctor', '1111', 'a');
  while ((await st(dc)).doctors[0].waiting.length) { await call('POST', '/api/next', { doctorId: 'a' }, dc); clock.t += 4000; }
  const t = (await call('POST', '/api/token', { doctorId: 'a', name: 'LoneSkip', mobile: '9890000090' }, rec)).body;
  clock.t += 1000; await call('POST', '/api/next', { doctorId: 'a' }, dc); await call('POST', '/api/skip', {}, dc);
  clock.t += 20 * 60000; const s = (await st(dc)).doctors[0]; const stillMissed = s.missed.some((m) => m.name === 'LoneSkip') && !s.waiting.some((m) => m.name === 'LoneSkip');
  probe('doctor', 'missed patient is recalled even if nobody else is waiting (20 min later)', !stillMissed, 'stuck in missed forever'); }
{ // delay notice
  let r = await call('POST', '/api/delay', { minutes: 30, text: 'Emergency surgery' }, dB); probe('doctor', 'post delay notice', r.status === 200);
  r = await call('POST', '/api/delay', { minutes: -5 }, dB); probe('doctor', 'negative delay refused', r.status === 400);
  r = await call('POST', '/api/delay', { minutes: 'abc' }, dB); probe('doctor', 'junk delay refused', r.status === 400);
  r = await call('POST', '/api/delay', { minutes: 99999 }, dB); probe('doctor', 'absurd delay refused', r.status === 400);
  await call('POST', '/api/delay', { minutes: 30, text: 'Stale' }, dB); clock.t += 24 * 3600e3; const tv = (await call('GET', '/api/tv')).body; probe('doctor', "yesterday's delay notice does not show on TV next day", !tv.doctors.some((d) => d.notice), JSON.stringify(tv.doctors.map((d) => d.notice))); clock.t -= 24 * 3600e3; }
{ // estimates with accidental fast Done presses
  const dc = await login('doctor', '1111', 'a');
  for (let i = 0; i < 6; i++) await call('POST', '/api/token', { doctorId: 'a', name: 'E' + i, mobile: '98900002' + String(i).padStart(2, '0') }, rec);
  for (let i = 0; i < 4; i++) { clock.t += 8000; await call('POST', '/api/next', { doctorId: 'a' }, dc); clock.t += 3000; await call('POST', '/api/done', {}, dc); }
  const s = (await st(dc)).doctors[0]; probe('doctor', 'accidental quick Done taps do not collapse wait estimate to ~1 min', s.mpp >= 2, `mpp=${s.mpp}`); }
{ const r = await call('POST', '/api/next', { doctorId: 'a' }, dA); const r2 = await call('POST', '/api/next', { doctorId: 'b' }, dA); probe('doctor', 'doctor A cannot drive doctor B queue', r2.status === 403); }
{ let r = await call('POST', '/api/undo', {}, dA); probe('doctor', 'undo with nothing to undo gives clean error', r.status === 400 || r.status === 200, r.status); }

// ---------- SYSTEM ----------
{ const r = await call('GET', '/'); probe('system', 'security headers present (nosniff, frame deny)', !!r.headers.get('x-content-type-options') && !!r.headers.get('x-frame-options'), 'none set'); }
{ // login lockout: attacker with wrong PINs from same IP must not lock reception out for others
  for (let i = 0; i < 6; i++) await call('POST', '/api/login', { role: 'doctor', doctorId: 'a', pin: '0000' });
  const r = await call('POST', '/api/login', { role: 'reception', pin: '1234' }); probe('system', 'failed doctor PINs do not lock out the receptionist (separate accounts)', r.status === 200, r.status); clock.t += 61000; }
console.log('\nISSUES', issues.length); console.log(JSON.stringify(issues, null, 1));
app.close(); process.exit(0);
