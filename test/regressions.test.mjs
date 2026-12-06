import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.mjs';
import { demoState } from '../src/server.mjs';
const T = Date.UTC(2026, 11, 7, 4, 30);
const mk = (id, extra = {}) => ({ doctorId: 'a', name: id, mobile: '98220' + String(10000 + [...id].reduce((a, c) => a + c.charCodeAt(0), 0)), ...extra });

test('double-tap issue returns the same token; family with different names does not', () => {
  const s = demoState();
  const a = E.issueToken(s, mk('Ravi'), T); const b = E.issueToken(s, mk('Ravi'), T + 100);
  assert.equal(a.id, b.id);
  const c = E.issueToken(s, { ...mk('Ravi'), name: 'Chhotu' }, T + 200);
  assert.notEqual(a.id, c.id);
});
test('patient self-booking ignores claimed priority and does not take the undo slot', () => {
  const s = demoState();
  E.issueToken(s, mk('Desk'), T); const u = s.undo;
  const p = E.issueToken(s, mk('Claim', { priority: 'senior', actor: 'patient', source: 'booked', slotTime: T }), T + 10);
  assert.equal(p.priority, 'none'); assert.equal(s.undo, u);
});
test('double Next within 1.5s does not skip the patient just called', () => {
  const s = demoState();
  E.issueToken(s, mk('One'), T); E.issueToken(s, mk('Two'), T + 1);
  const x = E.callNext(s, 'a', T + 5000); const y = E.callNext(s, 'a', T + 5300);
  assert.equal(x.id, y.id); assert.equal(E.serving(s, 'a', T + 5300).patient_first_name, 'One');
});
test('missed patient returns after idle period when nobody else waits', () => {
  const s = demoState(); E.issueToken(s, mk('Solo'), T);
  E.callNext(s, 'a', T + 2000); E.skip(s, 'a', T + 3000, 'doctor:a');
  E.tick(s, T + 3000 + 11 * 60000);
  assert.equal(E.order(s, 'a', T + 3000 + 11 * 60000).length, 1);
});
test('yesterday token expires and old delay notice is not shown', () => {
  const s = demoState(); const v = E.issueToken(s, mk('Old'), T); E.postDelay(s, 'a', 30, 'Late', T, 'doctor:a');
  const next = T + 86400e3;
  assert.equal(E.patientView(s, v.id, next).state, 'expired'); assert.equal(E.tvView(s, next).doctors[0].notice, null);
});
test('CSV neutralises formula names', () => {
  const s = demoState(); E.issueToken(s, mk('x', { name: '=cmd' }), T);
  assert.ok(E.exportCsv(s, E.dayOf(T)).includes(",'=cmd,"));
});
test('accidental fast Done taps do not drag estimate below 2 minutes', () => {
  const s = demoState(); let t = T;
  for (let i = 0; i < 5; i++) { E.issueToken(s, mk('F' + i), t); t += 8000; E.callNext(s, 'a', t); t += 3000; E.markDone(s, 'a', t); }
  assert.ok(E.minutesPerPatient(s, 'a', t) >= 2);
});

test('walk-in without a phone is allowed for reception, never for self-booking; two phoneless walk-ins are distinct', () => {
  const s = demoState();
  const a = E.issueToken(s, { doctorId: 'a', name: 'Dadi', mobile: '', source: 'walk_in' }, T);
  const b = E.issueToken(s, { doctorId: 'a', name: 'Dadi', mobile: '', source: 'walk_in' }, T + 50);
  assert.notEqual(a.id, b.id);
  assert.throws(() => E.issueToken(s, { doctorId: 'a', name: 'X', mobile: '', source: 'booked', slotTime: T, actor: 'patient' }, T), /mobile/i);
  assert.throws(() => E.issueToken(s, { doctorId: 'a', name: 'X', mobile: '123' }, T), /mobile/i);
});
test('rating only after done, 1-5, shows in summary', () => {
  const s = demoState();
  const v = E.issueToken(s, mk('Rate'), T);
  assert.throws(() => E.rate(s, v.id, 5, T + 1), /after your visit/);
  E.callNext(s, 'a', T + 2); E.markDone(s, 'a', T + 60000 * 5);
  assert.throws(() => E.rate(s, v.id, 9, T + 400000), /1 to 5/);
  E.rate(s, v.id, 4, T + 400000);
  assert.equal(E.patientView(s, v.id, T + 400000).stars, 4);
  assert.deepEqual(E.summary(s, 'a', T + 400000).rating, { avg: 4, n: 1 });
});

test('I am here flag shows to staff, does not take the undo slot', () => {
  const s = demoState();
  const v = E.issueToken(s, mk('Here'), T); const u = s.undo;
  E.arrive(s, v.id, T + 5);
  assert.equal(s.undo, u);
  assert.equal(E.staffView(s, 'a', T + 6).waiting.find((w) => w.id === v.id).here, true);
  E.callNext(s, 'a', T + 7);
  assert.throws(() => E.arrive(s, v.id, T + 8), /waiting/);
});

test('pausing online booking blocks patients but not reception', () => {
  const s = demoState();
  E.setPaused(s, true, T);
  assert.throws(() => E.issueToken(s, mk('Net', { actor: 'patient', source: 'booked', slotTime: T }), T), /paused/i);
  assert.ok(E.issueToken(s, mk('Desk2'), T + 1));
  E.setPaused(s, false, T + 2);
  assert.ok(E.issueToken(s, mk('Net2', { actor: 'patient', source: 'booked', slotTime: T }), T + 3));
});

test('history rolls up days; late hint suggests an arrived patient when the head has not checked in', () => {
  const s = demoState();
  const a = E.issueToken(s, mk('First'), T); const b = E.issueToken(s, mk('Second'), T + 10);
  E.arrive(s, b.id, T + 20);
  const sv = E.staffView(s, 'a', T + 30);
  assert.ok(sv.suggest && sv.suggest.name === 'Second');
  const h = E.history(s, T + 40, 3);
  assert.equal(h.length, 3); assert.ok(h[0].issued >= 2);
});

import crypto from 'node:crypto';
import * as P from '../src/push.mjs';
test('web push payload round-trips (RFC 8291) and VAPID header is well formed; only real push hosts allowed', () => {
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto.randomBytes(16).toString('base64url');
  const body = P.encrypt('Token 12: your turn', ua.getPublicKey().toString('base64url'), auth);
  assert.equal(P.decrypt(body, ua, auth), 'Token 12: your turn');
  const v = P.genVapid(); const h = P.vapidAuth('https://fcm.googleapis.com/fcm/send/abc', v);
  assert.match(h, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  const [hd, cl, sg] = h.slice(8).split(',')[0].split('.');
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: Buffer.from(v.pub, 'base64url').subarray(1, 33).toString('base64url'), y: Buffer.from(v.pub, 'base64url').subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(hd + '.' + cl), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')));
  assert.ok(P.okEndpoint('https://fcm.googleapis.com/x')); assert.ok(!P.okEndpoint('http://fcm.googleapis.com/x')); assert.ok(!P.okEndpoint('https://169.254.169.254/x')); assert.ok(!P.okEndpoint('https://evil.example/x'));
});

test('emergency goes before senior and normal, reception only', () => {
  const s = demoState();
  E.issueToken(s, mk('Norm'), T); E.issueToken(s, mk('Old', { priority: 'senior' }), T + 1); const e = E.issueToken(s, mk('Emerg', { priority: 'emergency' }), T + 2);
  assert.equal(E.order(s, 'a', T + 3)[0].id, e.id);
  const p = E.issueToken(s, mk('Fake', { priority: 'emergency', actor: 'patient', source: 'booked', slotTime: T }), T + 4);
  assert.equal(p.priority, 'none');
});
