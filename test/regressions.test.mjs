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
