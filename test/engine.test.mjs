import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.mjs';

const T0 = Date.UTC(2026, 11, 7, 4, 30); // Mon 7 Dec 2026 10:00 IST
const MIN = 60000;
const mk = () => E.newState({ name: 'Test Clinic' }, [{ id: 'a', name: 'Dr A', room: '1' }, { id: 'b', name: 'Dr B', room: '2' }]);
const tok = (s, doctorId, name, now, extra = {}) => E.issueToken(s, { doctorId, name, mobile: '9822012345', ...extra }, now);

test('1 numbering: 60 patients over a day, 2 doctors, numbers 1..N per doctor', () => {
  const s = mk(); let now = T0;
  const seen = { a: [], b: [] };
  for (let i = 0; i < 60; i++) { const d = i % 3 === 0 ? 'b' : 'a'; seen[d].push(tok(s, d, `P${i}`, now).token_no); now += 2 * MIN; if (i % 4 === 3) { E.callNext(s, 'a', now); E.callNext(s, 'b', now); } }
  for (const d of ['a', 'b']) assert.deepEqual(seen[d], Array.from({ length: seen[d].length }, (_, i) => i + 1));
  assert.equal(seen.a.length + seen.b.length, 60);
});

test('numbers restart next day and a cancelled number is not reused', () => {
  const s = mk();
  const v1 = tok(s, 'a', 'One', T0); E.cancel(s, v1.id, T0 + MIN);
  assert.equal(tok(s, 'a', 'Two', T0 + 2 * MIN).token_no, 2);
  assert.equal(tok(s, 'a', 'Three', T0 + 86400e3).token_no, 1);
});

test('3 merge rule: 10 booked + 10 walk-ins, two booked then one walk-in', () => {
  const s = mk(); const slot = T0 + 60 * MIN;
  for (let i = 0; i < 10; i++) tok(s, 'a', `W${i}`, T0 + i * MIN);
  for (let i = 0; i < 10; i++) tok(s, 'a', `B${i}`, slot - 5 * MIN + i * 1000, { source: 'booked', slotTime: slot + i * 10 * MIN });
  const names = E.order(s, 'a', slot).map((v) => v.patient_first_name);
  assert.deepEqual(names.slice(0, 9), ['B0', 'B1', 'W0', 'B2', 'B3', 'W1', 'B4', 'B5', 'W2']);
  assert.equal(names.length, 20);
  // when booked runs out, walk-ins continue in arrival order
  assert.deepEqual(names.slice(-3), ['W7', 'W8', 'W9']);
});

test('3b late booked patient (more than 15 min after slot) joins as walk-in by arrival', () => {
  const s = mk(); const slot = T0;
  tok(s, 'a', 'W0', T0 + 5 * MIN);
  tok(s, 'a', 'Late', T0 + 30 * MIN, { source: 'booked', slotTime: slot });
  tok(s, 'a', 'W1', T0 + 31 * MIN);
  assert.deepEqual(E.order(s, 'a', T0 + 40 * MIN).map((v) => v.patient_first_name), ['W0', 'Late', 'W1']);
});

test('priority lane goes first and is first come first served inside the lane', () => {
  const s = mk();
  tok(s, 'a', 'W0', T0); tok(s, 'a', 'S1', T0 + MIN, { priority: 'senior' }); tok(s, 'a', 'P1', T0 + 2 * MIN, { priority: 'pregnancy' }); tok(s, 'a', 'W1', T0 + 3 * MIN);
  assert.deepEqual(E.order(s, 'a', T0 + 5 * MIN).map((v) => v.patient_first_name), ['S1', 'P1', 'W0', 'W1']);
});

test('4 hold keeps position; skipped token is recalled after 3 patients, then closed', () => {
  const s = mk(); let now = T0;
  const ids = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5'].map((n, i) => tok(s, 'a', n, now + i * MIN));
  const held = ids[3]; E.hold(s, held.id, 'went for tea', now + 10 * MIN);
  assert.ok(!E.order(s, 'a', now + 11 * MIN).some((v) => v.id === held.id));
  E.release(s, held.id, now + 12 * MIN);
  assert.deepEqual(E.order(s, 'a', now + 13 * MIN).map((v) => v.token_no), [1, 2, 3, 4, 5, 6]);
  now += 20 * MIN;
  E.callNext(s, 'a', now); // P0 called
  E.skip(s, 'a', now + MIN); // P0 not here
  assert.equal(s.visits[ids[0].id].status, 'not_here');
  for (let i = 0; i < 3; i++) { now += 5 * MIN; E.callNext(s, 'a', now); } // P1, P2, P3 called; P1 and P2 done
  assert.equal(E.serving(s, 'a', now).patient_first_name, 'P3');
  assert.equal(s.visits[ids[0].id].status, 'not_here', 'only 2 others finished so far');
  now += 5 * MIN; E.callNext(s, 'a', now); // P3 done = 3 finished, so P0 is recalled ahead of P4
  assert.equal(E.serving(s, 'a', now).patient_first_name, 'P0');
  E.skip(s, 'a', now + MIN);
  assert.equal(s.visits[ids[0].id].status, 'closed');
});

test('4b waiting token cannot be skipped; nobody serving is an error', () => {
  const s = mk(); tok(s, 'a', 'P', T0);
  assert.throws(() => E.skip(s, 'a', T0), { code: 'nobody_serving' });
  assert.throws(() => E.markDone(s, 'a', T0), { code: 'nobody_serving' });
});

test('5 undo within 5 seconds restores state; after 5 seconds it is refused', () => {
  const s = mk();
  const v = tok(s, 'a', 'One', T0);
  E.undo(s, T0 + 4999, 'receptionist');
  assert.equal(Object.keys(s.visits).length, 0);
  assert.equal(E.issueToken(s, { doctorId: 'a', name: 'Two', mobile: '9822012345' }, T0 + 6000).token_no, 1, 'counter restored too');
  E.callNext(s, 'a', T0 + 7000);
  assert.throws(() => E.undo(s, T0 + 7000 + 5001, 'receptionist'), { code: 'undo_expired' });
  assert.throws(() => E.undo(s, T0 + 7100, 'doctor'), { code: 'undo_not_yours' });
  assert.equal(E.undo(s, T0 + 7200, 'receptionist'), 'next');
  assert.equal(s.visits[Object.keys(s.visits)[0]].status, 'waiting');
  assert.throws(() => E.undo(s, T0 + 7300, 'receptionist'), { code: 'nothing_to_undo' });
});

test('6 wait range: hand-computed examples incl. a 30 minute delay', () => {
  const s = mk(); let now = T0;
  const vs = Array.from({ length: 6 }, (_, i) => tok(s, 'a', `P${i}`, now + i * MIN));
  // default 7 min, ahead 5: low 5*7*0.8=28, high 5*7*1.3=45.5 -> 46
  let e = E.estimate(s, vs[5].id, now + 10 * MIN);
  assert.deepEqual([e.ahead, e.low, e.high, e.state], [5, 28, 46, 'start_leaving']);
  E.postDelay(s, 'a', 30, 'Emergency', now + 10 * MIN);
  e = E.estimate(s, vs[5].id, now + 10 * MIN);
  assert.deepEqual([e.low, e.high], [58, 76]);
  E.postDelay(s, 'a', 0, '', now + 11 * MIN);
  // 3 completed consultations of 10 minutes each -> median 10
  let t = now + 20 * MIN;
  for (let i = 0; i < 3; i++) { E.callNext(s, 'a', t); E.beginConsult(s, 'a', t); t += 10 * MIN; E.markDone(s, 'a', t); }
  assert.equal(E.minutesPerPatient(s, 'a', t), 10);
  e = E.estimate(s, vs[5].id, t); // ahead 2 (P3, P4)
  assert.deepEqual([e.ahead, e.low, e.high, e.state], [2, 16, 26, 'come_now']);
  E.callNext(s, 'a', t); assert.equal(E.estimate(s, vs[3].id, t).state, 'your_turn');
});

test('7 privacy: patient view and TV view never carry other names or mobiles', () => {
  const s = mk();
  const a = tok(s, 'a', 'Anita', T0); tok(s, 'a', 'Sneha', T0 + MIN); tok(s, 'a', 'Imran', T0 + 2 * MIN);
  const pv = JSON.stringify(E.patientView(s, a.id, T0 + 3 * MIN));
  assert.ok(!/Sneha|Imran|9822012345/.test(pv));
  const tv = JSON.stringify(E.tvView(s, T0 + 3 * MIN));
  assert.ok(!/Anita|Sneha|Imran|9822012345|mobile/.test(tv));
});

test('validation: names, mobiles, booked needs slot', () => {
  const s = mk();
  assert.throws(() => E.issueToken(s, { doctorId: 'a', name: ' ', mobile: '9822012345' }, T0), { code: 'bad_name' });
  assert.throws(() => E.issueToken(s, { doctorId: 'a', name: 'X', mobile: '12345' }, T0), { code: 'bad_mobile' });
  assert.throws(() => E.issueToken(s, { doctorId: 'zz', name: 'X', mobile: '9822012345' }, T0), { code: 'no_doctor' });
  assert.throws(() => E.issueToken(s, { doctorId: 'a', name: 'X', mobile: '9822012345', source: 'booked' }, T0), { code: 'bad_slot' });
  assert.equal(E.normaliseMobile('+91 98220 12345'), '9822012345');
  assert.equal(E.normaliseMobile('098220-12345'), '9822012345');
});

test('8 export: today as CSV with names and times; purge removes old days only', () => {
  const s = mk();
  tok(s, 'a', 'Anita', T0); const v = tok(s, 'b', 'O"Brien, Jr', T0 + MIN); E.callNext(s, 'b', T0 + 5 * MIN);
  const csv = E.exportCsv(s, E.dayOf(T0));
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('day,doctor,token,name,mobile'));
  assert.ok(csv.includes('"O""Brien,'));
  s.clinic.keep_days = 30;
  assert.equal(E.purge(s, T0 + 29 * 86400e3), 0);
  assert.equal(E.purge(s, T0 + 40 * 86400e3), 2);
  assert.equal(Object.keys(s.visits).length, 0);
});

test('summary: seen, average minutes, longest wait', () => {
  const s = mk();
  tok(s, 'a', 'P0', T0); tok(s, 'a', 'P1', T0 + MIN);
  E.callNext(s, 'a', T0 + 10 * MIN); E.callNext(s, 'a', T0 + 20 * MIN); E.markDone(s, 'a', T0 + 26 * MIN);
  const m = E.summary(s, 'a', T0 + 30 * MIN);
  assert.equal(m.seen, 2); assert.equal(m.longest_wait_min, 19); assert.equal(m.avg_minutes, 8);
});

test('hold reasons and reopen of a closed token', () => {
  const s = mk(); const v = tok(s, 'a', 'P', T0);
  E.callNext(s, 'a', T0); E.skip(s, 'a', T0); E.reopen(s, v.id, T0 + MIN);
  assert.equal(E.order(s, 'a', T0 + MIN)[0].id, v.id);
  assert.throws(() => E.reopen(s, v.id, T0 + MIN), { code: 'cannot_reopen' });
});

// ---- walk-in vs booked slot (reserved) ----
import * as EE from '../src/engine.mjs';
import test2 from 'node:test';
import assert2 from 'node:assert/strict';
test2('walk-in behind a reserved slot counts it ahead and ETA reflects it', () => {
  const s = EE.newState({ name: 'T' }, [{ name: 'Dr', id: 'd1' }]);
  const t0 = Date.parse('2026-12-07T11:30:00+05:30');
  const first = EE.issueToken(s, { doctorId: 'd1', name: 'A', mobile: '9876543210' }, t0 - 600000);
  const res = EE.issueToken(s, { doctorId: 'd1', name: 'R', mobile: '9876543211', source: 'booked', slotTime: t0 + 5 * 60000, home: true, actor: 'patient' }, t0 - 3600000);
  const walk = EE.issueToken(s, { doctorId: 'd1', name: 'W', mobile: '9876543212' }, t0);
  assert2.equal(EE.estimate(s, first.id, t0).ahead, 0);
  const e = EE.estimate(s, walk.id, t0);
  assert2.equal(e.ahead, 2); assert2.equal(e.reserved_ahead, 1);
  assert2.equal(EE.estimate(s, res.id, t0).ahead, 1);
  // reserved patient is not called before slot: Next calls A, then W (R not arrived, slot not reached)
  assert2.equal(EE.callNext(s, 'd1', t0).id, first.id);
  assert2.equal(EE.callNext(s, 'd1', t0 + 60000).id, walk.id);
  // once slot time passes R joins the live queue
  assert2.equal(EE.order(s, 'd1', t0 + 6 * 60000)[0].id, res.id);
});
test2('resolveSlot rules', () => {
  const now = Date.parse('2026-12-07T11:00:00+05:30');
  assert2.equal(EE.resolveSlot('clinic', null, now), now);
  assert2.equal(EE.resolveSlot('home', '11:35', now), Date.parse('2026-12-07T11:35:00+05:30'));
  assert2.throws(() => EE.resolveSlot('home', '11:05', now));
  assert2.throws(() => EE.resolveSlot('home', '18:00', now));
  assert2.throws(() => EE.resolveSlot('home', null, now));
});
