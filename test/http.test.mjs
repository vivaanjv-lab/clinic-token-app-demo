import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.mjs';

const T0 = Date.UTC(2026, 11, 7, 4, 30);
async function boot() {
  const clock = { t: T0 };
  const app = createApp({ clock: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, path, body, session) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(session ? { 'x-session': session } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
    return { status: r.status, body: j };
  };
  const login = async (role, pin, doctorId) => (await call('POST', '/api/login', { role, pin, doctorId })).body.session;
  return { app, clock, call, login, close: () => app.close() };
}

test('2 two receptionists: 100 concurrent tokens from two sessions, zero duplicates', async () => {
  const h = await boot();
  const s1 = await h.login('reception', '1234'); const s2 = await h.login('reception', '1234');
  assert.ok(s1 && s2 && s1 !== s2);
  const jobs = Array.from({ length: 100 }, (_, i) => h.call('POST', '/api/token', { doctorId: 'a', name: `P${i}`, mobile: '9822012345' }, i % 2 ? s1 : s2));
  const out = await Promise.all(jobs);
  assert.ok(out.every((r) => r.status === 200), JSON.stringify(out.find((r) => r.status !== 200)));
  const nums = out.map((r) => r.body.token).sort((a, b) => a - b);
  assert.deepEqual(nums, Array.from({ length: 100 }, (_, i) => i + 1));
  assert.equal(new Set(out.map((r) => r.body.id)).size, 100);
  h.close();
});

test('auth: wrong PIN refused, lockout after 5 tries, sessions required', async () => {
  const h = await boot();
  assert.equal((await h.call('GET', '/api/state')).status, 401);
  assert.equal((await h.call('POST', '/api/token', { doctorId: 'a', name: 'X', mobile: '9822012345' })).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await h.call('POST', '/api/login', { role: 'reception', pin: '0000' })).status, 401);
  assert.equal((await h.call('POST', '/api/login', { role: 'reception', pin: '1234' })).status, 429);
  h.clock.t += 61000;
  assert.equal((await h.call('POST', '/api/login', { role: 'reception', pin: '1234' })).status, 200);
  h.close();
});

test('7 privacy: doctor sees only own queue; patient link and TV leak nothing', async () => {
  const h = await boot();
  const rec = await h.login('reception', '1234');
  const docA = await h.login('doctor', '1111', 'a'); const docB = await h.login('doctor', '2222', 'b');
  const a1 = (await h.call('POST', '/api/token', { doctorId: 'a', name: 'Anita', mobile: '9822012345' }, rec)).body;
  await h.call('POST', '/api/token', { doctorId: 'a', name: 'Sneha', mobile: '9822099999' }, rec);
  await h.call('POST', '/api/token', { doctorId: 'b', name: 'Imran', mobile: '9822011111' }, rec);
  const stA = JSON.stringify((await h.call('GET', '/api/state', null, docA)).body);
  assert.ok(stA.includes('Anita') && stA.includes('Sneha') && !stA.includes('Imran'));
  const stB = JSON.stringify((await h.call('GET', '/api/state', null, docB)).body);
  assert.ok(stB.includes('Imran') && !stB.includes('Anita') && !stB.includes('9822012345'));
  assert.equal((await h.call('POST', '/api/next', { doctorId: 'a' }, docB)).status, 403);
  assert.equal((await h.call('POST', '/api/token', { doctorId: 'a', name: 'X', mobile: '9822012345' }, docA)).status, 403);
  const pv = JSON.stringify((await h.call('GET', `/api/p/${a1.id}`)).body);
  assert.ok(!/Sneha|Imran|9822/.test(pv) && pv.includes('"token":1'));
  const tv = JSON.stringify((await h.call('GET', '/api/tv')).body);
  assert.ok(!/Anita|Sneha|Imran|9822/.test(tv));
  assert.equal((await h.call('GET', '/api/p/doesnotexist1')).status, 404);
  h.close();
});

test('flow: call next, patient sees turn, delay notice, skip, patient self-cancel, undo window', async () => {
  const h = await boot();
  const rec = await h.login('reception', '1234'); const doc = await h.login('doctor', '1111', 'a');
  const ids = [];
  for (const n of ['P1', 'P2', 'P3']) ids.push((await h.call('POST', '/api/token', { doctorId: 'a', name: n, mobile: '9822012345' }, rec)).body.id);
  assert.equal((await h.call('POST', '/api/next', {}, doc)).body.token, 1);
  assert.equal((await h.call('GET', `/api/p/${ids[0]}`)).body.state, 'your_turn');
  await h.call('POST', '/api/delay', { minutes: 15, text: 'Emergency case' }, doc);
  const p3 = (await h.call('GET', `/api/p/${ids[2]}`)).body;
  assert.equal(p3.notice.minutes_late, 15); assert.equal(p3.ahead, 1);
  await h.call('POST', `/api/p/${ids[1]}/cancel`);
  assert.equal((await h.call('GET', `/api/p/${ids[2]}`)).body.ahead, 0);
  assert.equal((await h.call('POST', '/api/skip', {}, doc)).status, 200);
  const undo = await h.call('POST', '/api/undo', {}, doc);
  assert.equal(undo.body.undone, 'skip');
  assert.equal((await h.call('GET', `/api/p/${ids[0]}`)).body.state, 'your_turn');
  h.clock.t += 6000;
  assert.equal((await h.call('POST', '/api/undo', {}, doc)).status, 400);
  assert.equal((await h.call('POST', '/api/token', { doctorId: 'a', name: '', mobile: '1' }, rec)).status, 400);
  const csv = await h.call('GET', '/api/export.csv', null, rec);
  assert.equal(csv.status, 200); assert.ok(csv.body.startsWith('day,doctor,token'));
  assert.equal((await h.call('GET', '/api/export.csv', null, doc)).status, 403);
  h.close();
});
