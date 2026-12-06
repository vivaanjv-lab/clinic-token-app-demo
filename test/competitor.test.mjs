import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.mjs';

const T0 = Date.UTC(2026, 11, 7, 4, 30);
const MIN = 60000;
const mk = () => E.newState({ name: 'Test Clinic' }, [{ id: 'a', name: 'Dr A', room: '1' }, { id: 'b', name: 'Dr B', room: '2' }]);
const tok = (s, d, name, now, extra = {}) => E.issueToken(s, { doctorId: d, name, mobile: '9822012345', ...extra }, now);

test('online booking cap: patients stop at the cap, reception walk-ins still work, other doctor unaffected', () => {
  const s = mk();
  for (let i = 0; i < E.RULES.maxOnlinePerDay; i++) E.issueToken(s, { doctorId: 'a', name: `P${i}`, mobile: String(9000000000 + i), source: 'booked', slotTime: T0, actor: 'patient' }, T0 + i);
  assert.throws(() => E.issueToken(s, { doctorId: 'a', name: 'Late', mobile: '9111111111', source: 'booked', slotTime: T0, actor: 'patient' }, T0 + 99999), (e) => e.code === 'full');
  assert.ok(tok(s, 'a', 'Walk', T0 + 100000));
  assert.ok(E.issueToken(s, { doctorId: 'b', name: 'Other', mobile: '9111111112', source: 'booked', slotTime: T0, actor: 'patient' }, T0 + 100001));
});

test('transfer: moves to the other doctor with a new token, keeps id and priority, rejects bad states', () => {
  const s = mk();
  tok(s, 'b', 'First', T0);
  const v = tok(s, 'a', 'Mover', T0 + MIN, { priority: 'senior' });
  const moved = E.transfer(s, v.id, 'b', T0 + 2 * MIN);
  assert.equal(moved.id, v.id); assert.equal(moved.doctor_id, 'b'); assert.equal(moved.token_no, 2); assert.equal(moved.priority, 'senior');
  assert.throws(() => E.transfer(s, v.id, 'b', T0 + 3 * MIN), (e) => e.code === 'same_doctor');
  assert.throws(() => E.transfer(s, v.id, 'zz', T0 + 3 * MIN), (e) => e.code === 'no_doctor');
  E.callNext(s, 'b', T0 + 4 * MIN);
  const called = E.serving(s, 'b', T0 + 4 * MIN);
  assert.throws(() => E.transfer(s, called.id, 'a', T0 + 5 * MIN), (e) => e.code === 'cannot_move');
});

test('fee: records amount and mode, totals in summary and csv, validates input', () => {
  const s = mk();
  const v = tok(s, 'a', 'Payer', T0); const w = tok(s, 'a', 'Later', T0 + MIN);
  E.setFee(s, v.id, 300, 'upi', T0 + 2 * MIN); E.setFee(s, w.id, 200, 'later', T0 + 2 * MIN);
  const sm = E.summary(s, 'a', T0 + 3 * MIN);
  assert.equal(sm.fees, 300); assert.equal(sm.fees_later, 200);
  assert.match(E.exportCsv(s, E.dayOf(T0)), /300,upi/);
  assert.throws(() => E.setFee(s, v.id, -5, 'cash', T0), (e) => e.code === 'bad_fee');
  assert.throws(() => E.setFee(s, v.id, 50, 'gold', T0), (e) => e.code === 'bad_mode');
});
