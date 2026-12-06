import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.mjs';

async function boot(dataFile) {
  const app = createApp({ dataFile });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, p, body, session) => { const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(session ? { 'x-session': session } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j; try { j = await r.json(); } catch {} return { status: r.status, body: j }; };
  return { app, call };
}

test('staff session survives a restart and the raw token is not stored', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-')), 's.json');
  const a = await boot(f);
  const tok = (await a.call('POST', '/api/login', { role: 'reception', pin: '1234' })).body.session;
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!fs.readFileSync(f, 'utf8').includes(tok));
  a.app.close();
  const b = await boot(f);
  assert.equal((await b.call('GET', '/api/state', null, tok)).status, 200);
  b.app.close();
});

test('admin: reception edits clinic and doctor, PIN rules, doctors cannot', async () => {
  const a = await boot(null);
  const rec = (await a.call('POST', '/api/login', { role: 'reception', pin: '1234' })).body.session;
  const doc = (await a.call('POST', '/api/login', { role: 'doctor', pin: '1111', doctorId: 'a' })).body.session;
  assert.equal((await a.call('GET', '/api/admin', null, doc)).status, 403);
  assert.equal((await a.call('POST', '/api/admin', { reception_pin: '12' }, rec)).status, 400);
  assert.equal((await a.call('POST', '/api/admin', { clinic: { review_url: 'javascript:x' } }, rec)).status, 400);
  const r = await a.call('POST', '/api/admin', { clinic: { name: 'Test Clinic', phone: '+91 99999 11111' }, doctors: [{ id: 'a', name: 'Dr Z. Test', pin: '5555' }] }, rec);
  assert.equal(r.status, 200);
  const cfg = (await a.call('GET', '/api/config')).body;
  assert.equal(cfg.name, 'Test Clinic'); assert.equal(cfg.phone, '+91 99999 11111'); assert.equal(cfg.doctors[0].name, 'Dr Z. Test');
  assert.equal((await a.call('GET', '/api/state', null, doc)).status, 401); // old doctor session ended
  assert.equal((await a.call('POST', '/api/login', { role: 'doctor', pin: '5555', doctorId: 'a' })).status, 200);
  a.app.close();
});
