// Queue engine for the clinic token app. Pure functions over a plain state object.
// No I/O, no clock: every function that needs time takes `now` (ms since epoch).

export const IST_MS = 5.5 * 3600e3;
export const dayOf = (ms) => new Date(ms + IST_MS).toISOString().slice(0, 10);

export const RULES = {
  bookedWindowMin: 15, // booked patient who arrives later than slot + this joins as walk-in
  bookedPerCycle: 2, // after this many booked, one walk-in goes next
  maxOnlinePerDay: 60, // online self-bookings per doctor per day; after this patients are asked to see the front desk
  recallAfterDone: 3, // called patient who does not come is recalled after this many patients finish
  undoMs: 5000,
  nextDebounceMs: 1500, // ignore a second Next this soon after calling someone
  recallIdleMs: 10 * 60000, // missed patient returns after this if nobody else is waiting
  defaultMpp: 7, // minutes per patient before 3 consultations are done
  minSamples: 3,
  sampleSize: 10,
  lowMul: 0.8,
  highMul: 1.3,
  comeNowAhead: 3,
  startLeavingAhead: 10,
};

export class EngineError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}
const fail = (code, msg) => { throw new EngineError(code, msg); };

export function newState(clinic, doctors) {
  return {
    clinic: { keep_days: 30, language_default: 'en', theme_colour: '#0E7C7B', whatsapp_number: '', timings: '', ...clinic },
    doctors: doctors.map((d, i) => ({ id: d.id || `d${i + 1}`, name: d.name, room: d.room || '', mpp_default: d.mpp_default || RULES.defaultMpp, active: d.active !== false, pin_hash: d.pin_hash || null })),
    visits: {}, counters: {}, notices: [], log: [], undo: null, announce: {}, version: 0, seq: 0,
  };
}

const doctor = (s, id) => s.doctors.find((d) => d.id === id && d.active) || fail('no_doctor', 'Unknown or inactive doctor');
const visit = (s, id) => s.visits[id] || fail('no_visit', 'Unknown token');
const visitsOf = (s, doctorId, day) => Object.values(s.visits).filter((v) => v.doctor_id === doctorId && v.day === day);
const doneCount = (s, doctorId, day) => visitsOf(s, doctorId, day).filter((v) => v.status === 'done').length;

// ---- mutation wrapper: snapshot for undo, bump version, write log ----
function mutate(s, now, actor, action, fn, { undoable = true } = {}) {
  if (actor === 'patient') undoable = false; // a patient's self-booking must not wipe staff's Undo window
  const snapDay = dayOf(now);
  const snap = undoable ? structuredClone({ day: snapDay, visits: Object.fromEntries(Object.entries(s.visits).filter(([, v]) => v.day === snapDay)), counters: s.counters, notices: s.notices, announce: s.announce }) : null;
  const before = s.log.length;
  tick(s, now);
  const out = fn();
  s.version++;
  if (undoable) s.undo = { at: now, actor, action, snap };
  return out;
}
const log = (s, now, v, action, actor) => s.log.push({ visit_id: v && v.id, doctor_id: v && v.doctor_id, action, actor, at: now });

// Recalled patients return to the queue once enough others finished.
export function tick(s, now) {
  let changed = false;
  for (const v of Object.values(s.visits)) {
    const idle = v.status === 'not_here' && v.recall_round === 1 && v.skipped_at != null && now - v.skipped_at >= RULES.recallIdleMs && v.day === dayOf(now) && !Object.values(s.visits).some((o) => o.doctor_id === v.doctor_id && o.day === v.day && ['waiting', 'called', 'in_consult'].includes(o.status));
    if (v.status === 'not_here' && v.recall_round === 1 && (doneCount(s, v.doctor_id, v.day) >= v.recall_at_done || idle)) {
      v.status = 'waiting'; v.recalled = true; changed = true;
    }
  }
  if (changed) s.version++;
  return changed;
}

export function normaliseMobile(raw) {
  let d = String(raw || '').replace(/[^0-9]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9][0-9]{9}$/.test(d) ? d : null;
}

// Patient says where they are. At the clinic: token for now. At home: a slot time today (IST "HH:MM"), 10 min to 6 h from now.
export function resolveSlot(where, slot, now) {
  if (where !== 'home') return now;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(slot || ''));
  if (!m) fail('bad_slot', 'Pick the time you will reach the clinic');
  const t = Date.parse(`${dayOf(now)}T${m[1]}:${m[2]}:00+05:30`);
  if (!(t >= now + 10 * 60000)) fail('bad_slot', 'Pick a time at least 10 minutes from now');
  if (t > now + 6 * 3600e3 || dayOf(t) !== dayOf(now)) fail('bad_slot', 'Pick a time within the next 6 hours, today');
  return t;
}

export function issueToken(s, { doctorId, name, mobile, source = 'walk_in', slotTime = null, priority = 'none', actor = 'receptionist', home = false }, now) {
  doctor(s, doctorId);
  if (actor === 'patient' && s.paused_bookings) fail('paused', 'Online booking is paused. Please see the front desk.');
  if (name != null && typeof name !== 'string') fail('bad_name', 'Name is required');
  if (typeof doctorId !== 'string') fail('no_doctor', 'Unknown or inactive doctor');
  const first = String(name || '').trim().split(/\s+/)[0].slice(0, 40);
  if (!first) fail('bad_name', 'Name is required');
  const hasMobile = String(mobile || '').trim() !== '';
  // Walk-ins without a phone are real (elderly, children's relatives): reception may issue a token with no mobile. Self-booking always needs one.
  const m = hasMobile ? normaliseMobile(mobile) : '';
  if (hasMobile ? !m : actor === 'patient') fail('bad_mobile', 'Enter a 10 digit mobile number');
  if (!['walk_in', 'whatsapp', 'booked'].includes(source)) fail('bad_source');
  if (!['none', 'emergency', 'senior', 'pregnancy', 'disability'].includes(priority)) fail('bad_priority');
  if (actor === 'patient') priority = 'none'; // unverified self-claims never jump the queue; reception can re-issue with priority
  if (source === 'booked' && !Number.isFinite(slotTime)) fail('bad_slot', 'Booked tokens need a slot time');
  const dayNow = dayOf(now);
  const dup = m && Object.values(s.visits).find((v) => v.day === dayNow && v.doctor_id === doctorId && v.mobile === m && v.patient_first_name.toLowerCase() === first.toLowerCase() && ['waiting', 'held', 'called', 'in_consult', 'not_here'].includes(v.status));
  if (dup) return dup; // double-tap or same person booking twice: hand back the existing token
  if (actor === 'patient' && Object.values(s.visits).filter((v) => v.day === dayNow && v.doctor_id === doctorId && v.source === 'booked').length >= RULES.maxOnlinePerDay) fail('full', 'Online booking for this doctor is full today. Please see the front desk.');
  return mutate(s, now, actor, 'issue', () => {
    const day = dayOf(now);
    const key = `${doctorId}|${day}`;
    const n = (s.counters[key] || 0) + 1;
    s.counters[key] = n;
    s.seq++;
    const id = `v${s.seq.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const v = { id, clinic: s.clinic.name, doctor_id: doctorId, day, token_no: n, patient_first_name: first, mobile: m, source, slot_time: source === 'booked' ? slotTime : null, home: !!(home && source === 'booked' && slotTime > now), priority, status: 'waiting', recalled: false, recall_round: 0, recall_at_done: null, created_at: now, called_at: null, began_at: null, done_at: null, hold_reason: null };
    s.visits[id] = v;
    log(s, now, v, 'issue', actor);
    return v;
  });
}

// A booked patient whose slot is still in the future and who has not arrived holds a place, but is not in the live queue yet.
export const isReserved = (v, now) => v.status === 'waiting' && v.home && v.source === 'booked' && !v.recalled && v.priority === 'none' && Number.isFinite(v.slot_time) && v.slot_time > now && !v.arrived_at;
export const reservedOf = (s, doctorId, now) => visitsOf(s, doctorId, dayOf(now)).filter((v) => isReserved(v, now)).sort((a, b) => a.slot_time - b.slot_time || a.token_no - b.token_no);

// Live queue plus reserved slots, in the order the doctor will see them. A reserved patient goes in front of
// the first waiting patient who would start at or after the reserved slot time (one patient per mpp minutes).
export function projected(s, doctorId, now, mpp = minutesPerPatient(s, doctorId, now)) {
  const q = order(s, doctorId, now);
  const R = reservedOf(s, doctorId, now);
  const out = [];
  let qi = 0, ri = 0;
  while (qi < q.length || ri < R.length) {
    const startAt = now + out.length * mpp * 60000;
    if (ri < R.length && (qi >= q.length || R[ri].slot_time <= startAt)) out.push(R[ri++]);
    else out.push(q[qi++]);
  }
  return out;
}

// Waiting patients in the order the doctor will see them.
export function order(s, doctorId, now) {
  const day = dayOf(now);
  const w = visitsOf(s, doctorId, day).filter((v) => v.status === 'waiting');
  const byTok = (a, b) => a.token_no - b.token_no;
  const recalled = w.filter((v) => v.recalled).sort(byTok);
  const rest = w.filter((v) => !v.recalled && !isReserved(v, now));
  const rank = (v) => (v.priority === 'emergency' ? 0 : 1);
  const prio = rest.filter((v) => v.priority !== 'none').sort((a, b) => rank(a) - rank(b) || a.created_at - b.created_at || byTok(a, b));
  const norm = rest.filter((v) => v.priority === 'none');
  const win = RULES.bookedWindowMin * 60000;
  const booked = norm.filter((v) => v.source === 'booked' && v.slot_time != null && v.created_at <= v.slot_time + win).sort((a, b) => a.slot_time - b.slot_time || byTok(a, b));
  const walk = norm.filter((v) => !booked.includes(v)).sort((a, b) => a.created_at - b.created_at || byTok(a, b));
  const merged = [];
  let b = 0, k = 0, run = 0;
  while (b < booked.length || k < walk.length) {
    if (b < booked.length && (run < RULES.bookedPerCycle || k >= walk.length)) { merged.push(booked[b++]); run++; }
    else { merged.push(walk[k++]); run = 0; }
  }
  return [...recalled, ...prio, ...merged];
}

export const serving = (s, doctorId, now) => visitsOf(s, doctorId, dayOf(now)).find((v) => v.status === 'called' || v.status === 'in_consult') || null;

export function callNext(s, doctorId, now, actor = 'receptionist') {
  doctor(s, doctorId);
  const justCalled = serving(s, doctorId, now);
  if (justCalled && justCalled.status === 'called' && justCalled.called_at != null && now - justCalled.called_at < RULES.nextDebounceMs) return justCalled; // double-tap guard
  return mutate(s, now, actor, 'next', () => {
    const cur = serving(s, doctorId, now);
    if (cur) { cur.status = 'done'; cur.done_at = now; log(s, now, cur, 'done', actor); }
    tick(s, now);
    const head = order(s, doctorId, now)[0];
    if (!head) return null;
    head.status = 'called'; head.called_at = now; head.recalled = false;
    s.announce[doctorId] = (s.announce[doctorId] || 0) + 1;
    log(s, now, head, 'called', actor);
    return head;
  });
}

export function markDone(s, doctorId, now, actor = 'doctor') {
  doctor(s, doctorId);
  return mutate(s, now, actor, 'done', () => {
    const cur = serving(s, doctorId, now) || fail('nobody_serving', 'Nobody is being served');
    cur.status = 'done'; cur.done_at = now; log(s, now, cur, 'done', actor);
    tick(s, now);
    return cur;
  });
}

export function beginConsult(s, doctorId, now, actor = 'doctor') {
  return mutate(s, now, actor, 'begin', () => {
    const cur = serving(s, doctorId, now) || fail('nobody_serving', 'Nobody is being served');
    if (cur.status === 'called') { cur.status = 'in_consult'; cur.began_at = now; log(s, now, cur, 'begin', actor); }
    return cur;
  });
}

export function callAgain(s, doctorId, now, actor = 'doctor') {
  return mutate(s, now, actor, 'call_again', () => {
    const cur = serving(s, doctorId, now) || fail('nobody_serving', 'Nobody is being served');
    s.announce[doctorId] = (s.announce[doctorId] || 0) + 1;
    log(s, now, cur, 'call_again', actor);
    return cur;
  }, { undoable: false });
}

// Called patient did not come. First time: recall after N others finish. Second time: close.
export function skip(s, doctorId, now, actor = 'doctor') {
  return mutate(s, now, actor, 'skip', () => {
    const cur = serving(s, doctorId, now) || fail('nobody_serving', 'Nobody is being served');
    if (cur.status !== 'called') fail('already_started', 'Patient is already with the doctor');
    if (cur.recall_round === 0 && !cur.was_recalled) {
      cur.status = 'not_here'; cur.skipped_at = now; cur.recall_round = 1; cur.was_recalled = true;
      cur.recall_at_done = doneCount(s, cur.doctor_id, cur.day) + RULES.recallAfterDone;
    } else { cur.status = 'closed'; cur.hold_reason = 'not_here'; }
    log(s, now, cur, 'skip', actor);
    return cur;
  });
}

// Patient rates the visit once it is done (1-5). Feeds the doctor's rating stat; no free text, so nothing personal is stored.
export function rate(s, visitId, stars, now, comment) {
  const n = Math.round(Number(stars));
  if (!(n >= 1 && n <= 5)) fail('bad_rating', 'Rating must be 1 to 5');
  return mutate(s, now, 'patient', 'rate', () => {
    const v = visit(s, visitId);
    if (v.status !== 'done') fail('cannot_rate', 'You can rate after your visit');
    v.stars = n;
    if (typeof comment === 'string' && n <= 3) v.comment = comment.trim().slice(0, 200);
    return v;
  }, { undoable: false });
}

// Patient taps "I'm here" so the desk knows they have arrived (fixes forgotten arrivals).
export function arrive(s, visitId, now) {
  return mutate(s, now, 'patient', 'arrive', () => {
    const v = visit(s, visitId);
    if (v.status !== 'waiting') fail('cannot_arrive', 'Only a waiting token can check in');
    if (!v.arrived_at) v.arrived_at = now; return v;
  }, { undoable: false });
}

// Reception can pause patient self-booking instantly (busy day, doctor leaving early). Walk-ins at the desk still work.
export function setPaused(s, paused, now) {
  return mutate(s, now, 'receptionist', 'pause', () => { s.paused_bookings = !!paused; return { paused: s.paused_bookings }; }, { undoable: false });
}

export function hold(s, visitId, reason, now, actor = 'receptionist') {
  return mutate(s, now, actor, 'hold', () => {
    const v = visit(s, visitId);
    if (v.status !== 'waiting') fail('cannot_hold', 'Only waiting tokens can be held');
    v.status = 'held'; v.hold_reason = String(reason || '').slice(0, 80) || null; log(s, now, v, 'hold', actor); return v;
  });
}
export function release(s, visitId, now, actor = 'receptionist') {
  return mutate(s, now, actor, 'release', () => {
    const v = visit(s, visitId);
    if (v.status !== 'held') fail('cannot_release', 'Token is not held');
    v.status = 'waiting'; v.hold_reason = null; log(s, now, v, 'release', actor); return v;
  });
}
export function cancel(s, visitId, now, actor = 'receptionist') {
  return mutate(s, now, actor, 'cancel', () => {
    const v = visit(s, visitId);
    if (['done', 'cancelled', 'closed'].includes(v.status)) fail('cannot_cancel', 'Token is already finished');
    if (v.status === 'in_consult') fail('cannot_cancel', 'Patient is with the doctor');
    if (actor === 'patient' && v.status === 'called') fail('cannot_cancel', 'You have been called. Please go to the room or tell the front desk.');
    v.status = 'cancelled'; log(s, now, v, 'cancel', actor); return v;
  });
}
// Reception moves a waiting, held or missed patient to another doctor. They keep their link and priority and get the next token number of the new doctor.
export function transfer(s, visitId, toDoctorId, now, actor = 'receptionist') {
  if (typeof toDoctorId !== 'string') fail('no_doctor', 'Unknown or inactive doctor');
  doctor(s, toDoctorId);
  return mutate(s, now, actor, 'move', () => {
    const v = visit(s, visitId);
    if (!['waiting', 'held', 'not_here'].includes(v.status)) fail('cannot_move', 'Only a waiting, held or missed token can be moved');
    if (v.doctor_id === toDoctorId) fail('same_doctor', 'Already with this doctor');
    const key = `${toDoctorId}|${v.day}`;
    const n = (s.counters[key] || 0) + 1; s.counters[key] = n;
    v.transferred_from = v.doctor_id; v.doctor_id = toDoctorId; v.token_no = n;
    if (v.status === 'not_here') { v.status = 'waiting'; v.recalled = true; }
    log(s, now, v, 'move', actor); return v;
  });
}

// Reception records the fee taken for a visit. Record only: no payment is processed here.
export function setFee(s, visitId, amount, mode, now, actor = 'receptionist') {
  const a = Math.round(Number(amount));
  if (!Number.isFinite(a) || a < 0 || a > 100000) fail('bad_fee', 'Enter a valid fee');
  if (!['cash', 'upi', 'card', 'later'].includes(mode)) fail('bad_mode', 'Pick how it was paid');
  return mutate(s, now, actor, 'fee', () => {
    const v = visit(s, visitId);
    if (v.status === 'cancelled') fail('cannot_fee', 'This token was cancelled');
    v.fee = { amount: a, mode }; log(s, now, v, 'fee', actor); return v;
  }, { undoable: false });
}

export function reopen(s, visitId, now, actor = 'receptionist') {
  return mutate(s, now, actor, 'reopen', () => {
    const v = visit(s, visitId);
    if (!['not_here', 'closed'].includes(v.status)) fail('cannot_reopen', 'Only a missed token can be reopened');
    v.status = 'waiting'; v.recalled = true; v.hold_reason = null; log(s, now, v, 'reopen', actor); return v;
  });
}

export function postDelay(s, doctorId, minutes, text, now, actor = 'doctor') {
  doctor(s, doctorId);
  const m = Number(minutes);
  if (![0, 15, 30, 60].includes(m) && !(Number.isInteger(m) && m > 0 && m <= 240)) fail('bad_minutes');
  return mutate(s, now, actor, 'delay', () => {
    for (const n of s.notices) if (n.doctor_id === doctorId && !n.cleared_at) n.cleared_at = now;
    if (m === 0 && !text) return null;
    const n = { id: `n${++s.seq}`, doctor_id: doctorId, text: String(text || '').slice(0, 140), minutes_late: m, created_at: now, cleared_at: null };
    s.notices.push(n); return n;
  }, { undoable: false });
}
export const activeNotice = (s, doctorId, now = Date.now()) => s.notices.find((n) => n.doctor_id === doctorId && !n.cleared_at && dayOf(n.created_at) === dayOf(now)) || null;

export function undo(s, now, actor) {
  const u = s.undo;
  if (!u) fail('nothing_to_undo', 'Nothing to undo');
  if (now - u.at > RULES.undoMs) fail('undo_expired', 'Undo is only possible for 5 seconds');
  if (actor && u.actor !== actor) fail('undo_not_yours', 'Only the person who did it can undo');
  for (const [id, v] of Object.entries(s.visits)) if (v.day === u.snap.day) delete s.visits[id];
  Object.assign(s.visits, u.snap.visits); s.counters = u.snap.counters; s.notices = u.snap.notices; s.announce = u.snap.announce;
  s.undo = null; s.version++;
  s.log.push({ action: `undo:${u.action}`, actor: actor || u.actor, at: now });
  return u.action;
}

// ---- estimates ----
export function minutesPerPatient(s, doctorId, now) {
  const d = doctor(s, doctorId);
  const done = visitsOf(s, doctorId, dayOf(now)).filter((v) => v.status === 'done' && v.done_at).sort((a, b) => a.done_at - b.done_at).slice(-RULES.sampleSize);
  if (done.length < RULES.minSamples) return d.mpp_default;
  const mins = done.map((v) => (v.done_at - (v.began_at || v.called_at || v.created_at)) / 60000).sort((a, b) => a - b);
  const real = mins.filter((m) => m >= 1);
  if (real.length < RULES.minSamples) return d.mpp_default;
  mins.length = 0; mins.push(...real);
  const mid = Math.floor(mins.length / 2);
  const med = mins.length % 2 ? mins[mid] : (mins[mid - 1] + mins[mid]) / 2;
  return Math.max(2, med);
}

export function estimate(s, visitId, now) {
  const v = visit(s, visitId);
  if (v.day !== dayOf(now) && ['waiting', 'held', 'not_here', 'called', 'in_consult'].includes(v.status)) return { state: 'expired', ahead: 0, low: 0, high: 0 };
  if (v.status === 'called' || v.status === 'in_consult') return { state: 'your_turn', ahead: 0, low: 0, high: 0 };
  if (v.status === 'done') return { state: 'done', ahead: 0, low: 0, high: 0 };
  if (['cancelled', 'closed'].includes(v.status)) return { state: v.status, ahead: 0, low: 0, high: 0 };
  if (v.status === 'not_here') return { state: 'not_here', ahead: 0, low: 0, high: 0 };
  if (v.status === 'held') return { state: 'held', ahead: 0, low: 0, high: 0 };
  const mpp = minutesPerPatient(s, v.doctor_id, now);
  return estimateIn(s, v, projected(s, v.doctor_id, now, mpp), mpp, now);
}
function estimateIn(s, v, q, mpp, now) {
  const ahead = q.findIndex((x) => x.id === v.id);
  const n = activeNotice(s, v.doctor_id, now);
  const delay = n ? n.minutes_late : 0;
  let low = Math.round(ahead * mpp * RULES.lowMul + delay);
  let high = Math.round(ahead * mpp * RULES.highMul + delay);
  const resAhead = q.slice(0, Math.max(0, ahead)).filter((x) => isReserved(x, now));
  if (isReserved(v, now)) { const toSlot = Math.max(0, Math.round((v.slot_time - now) / 60000)); low = Math.max(low, toSlot); high = Math.max(high, toSlot); }
  const res = resAhead.length ? { reserved_ahead: resAhead.length, reserved_slot: resAhead[resAhead.length - 1].slot_time } : {};
  const state = ahead <= RULES.comeNowAhead ? 'come_now' : ahead <= RULES.startLeavingAhead ? 'start_leaving' : 'waiting';
  return { state, ahead, low, high, mpp, delay, ...res, ...(isReserved(v, now) ? { reserved: true, slot_time: v.slot_time } : {}) };
}

// What a patient is allowed to see: only their own place. No other names or mobiles.
export function patientView(s, visitId, now) {
  const v = s.visits[visitId];
  if (!v) return null;
  const d = s.doctors.find((x) => x.id === v.doctor_id);
  const e = estimate(s, v.id, now);
  const n = activeNotice(s, v.doctor_id, now);
  const cur = serving(s, v.doctor_id, now);
  return { clinic: s.clinic.name, theme: s.clinic.theme_colour, doctor: d.name, room: d.room, token: v.token_no, first_name: v.patient_first_name, status: v.status, hold_reason: v.status === 'held' ? v.hold_reason : null, ...e, notice: n ? { text: n.text, minutes_late: n.minutes_late } : null, now_serving: cur ? cur.token_no : null, announce: s.announce[v.doctor_id] || 0, stars: v.stars || null, here: !!v.arrived_at };
}

// TV view: token numbers only.
export function tvView(s, now) {
  return {
    clinic: s.clinic.name, theme: s.clinic.theme_colour,
    doctors: s.doctors.filter((d) => d.active).map((d) => {
      const cur = serving(s, d.id, now);
      const n = activeNotice(s, d.id, now);
      return { id: d.id, name: d.name, room: d.room, serving: cur ? cur.token_no : null, next: order(s, d.id, now).slice(0, 3).map((v) => ({ token: v.token_no, lane: v.priority !== 'none' ? v.priority : null })), notice: n ? { text: n.text, minutes_late: n.minutes_late } : null, announce: s.announce[d.id] || 0, waiting: order(s, d.id, now).length, wait: Math.round(order(s, d.id, now).length * minutesPerPatient(s, d.id, now)) };
    }),
  };
}

export function summary(s, doctorId, now) {
  const day = dayOf(now);
  const vs = visitsOf(s, doctorId, day);
  const done = vs.filter((v) => v.status === 'done');
  const waits = vs.filter((v) => v.called_at).map((v) => (v.called_at - v.created_at) / 60000);
  return {
    waiting: vs.filter((v) => v.status === 'waiting').length, seen: done.length,
    avg_minutes: done.length ? Math.round((done.reduce((a, v) => a + (v.done_at - (v.began_at || v.called_at || v.created_at)) / 60000, 0) / done.length) * 10) / 10 : null,
    longest_wait_min: waits.length ? Math.round(Math.max(...waits)) : null,
    not_here: vs.filter((v) => v.status === 'not_here' || v.status === 'closed').length,
    cancelled: vs.filter((v) => v.status === 'cancelled').length,
    fees: vs.reduce((a, v) => a + (v.fee && v.fee.mode !== 'later' ? v.fee.amount : 0), 0), fees_later: vs.reduce((a, v) => a + (v.fee && v.fee.mode === 'later' ? v.fee.amount : 0), 0),
    rating: (() => { const r = done.filter((v) => v.stars).map((v) => v.stars); return r.length ? { avg: Math.round((r.reduce((a, b) => a + b, 0) / r.length) * 10) / 10, n: r.length } : null; })(),
  };
}

// Last N days for the reception report: volume, no-shows, waits, consult time, rating, busiest hour. Data older than keep_days is purged anyway.
export function history(s, now, days = 7) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = dayOf(now - i * 86400000);
    const vs = Object.values(s.visits).filter((v) => v.day === day);
    const done = vs.filter((v) => v.status === 'done');
    const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
    const hours = {};
    vs.forEach((v) => { const h = new Date(v.created_at + IST_MS).getUTCHours(); hours[h] = (hours[h] || 0) + 1; });
    const peak = Object.entries(hours).sort((a, b) => b[1] - a[1])[0];
    const stars = done.filter((v) => v.stars).map((v) => v.stars);
    out.push({
      day, issued: vs.length, seen: done.length,
      no_show: vs.filter((v) => v.status === 'not_here' || v.status === 'closed').length,
      cancelled: vs.filter((v) => v.status === 'cancelled').length,
      walk_in: vs.filter((v) => v.source === 'walk_in').length,
      avg_wait: avg(vs.filter((v) => v.called_at).map((v) => (v.called_at - v.created_at) / 60000)),
      avg_consult: avg(done.filter((v) => v.done_at).map((v) => (v.done_at - (v.began_at || v.called_at || v.created_at)) / 60000)),
      fees: vs.reduce((a, v) => a + (v.fee && v.fee.mode !== 'later' ? v.fee.amount : 0), 0),
      rating: avg(stars), peak_hour: peak ? +peak[0] : null,
      feedback: done.filter((v) => v.stars && v.stars <= 3).map((v) => ({ token: v.token_no, stars: v.stars, comment: v.comment || '' })),
    });
  }
  return out;
}

const csvCell = (x) => { let t = x == null ? '' : String(x); if (/^[=+\-@\t\r]/.test(t) && !/^[0-9]+$/.test(t)) t = "'" + t; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export function exportCsv(s, day) {
  const hhmm = (ms) => (ms ? new Date(ms + IST_MS).toISOString().slice(11, 16) : '');
  const rows = [['day', 'doctor', 'token', 'name', 'mobile', 'source', 'priority', 'status', 'arrived', 'called', 'done', 'fee', 'fee_mode']];
  Object.values(s.visits).filter((v) => v.day === day).sort((a, b) => a.doctor_id.localeCompare(b.doctor_id) || a.token_no - b.token_no).forEach((v) => {
    const d = s.doctors.find((x) => x.id === v.doctor_id);
    rows.push([v.day, d ? d.name : v.doctor_id, v.token_no, v.patient_first_name, v.mobile, v.source, v.priority, v.status, hhmm(v.created_at), hhmm(v.called_at), hhmm(v.done_at), v.fee ? v.fee.amount : '', v.fee ? v.fee.mode : '']);
  });
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// Delete visits older than keep_days. Counters for old days go too.
export function purge(s, now) {
  const cutoff = dayOf(now - s.clinic.keep_days * 86400e3);
  let n = 0;
  for (const [id, v] of Object.entries(s.visits)) if (v.day < cutoff) { delete s.visits[id]; n++; }
  for (const k of Object.keys(s.counters)) if (k.split('|')[1] < cutoff) delete s.counters[k];
  s.log = s.log.filter((l) => !l.visit_id || s.visits[l.visit_id]);
  if (n) s.version++;
  return n;
}

// Reception/doctor list rows (staff only, includes names and mobiles).
export function staffView(s, doctorId, now) {
  const day = dayOf(now);
  const mins = (ms) => Math.max(0, Math.round((now - ms) / 60000));
  const row = (v) => ({ here: !!v.arrived_at, id: v.id, token: v.token_no, name: v.patient_first_name, mobile: v.mobile, source: v.source, priority: v.priority, status: v.status, recalled: v.recalled, hold_reason: v.hold_reason, waited_min: mins(v.created_at), slot_time: v.slot_time, fee: v.fee || null });
  const d = s.doctors.find((x) => x.id === doctorId);
  const cur = serving(s, doctorId, now);
  const vs = visitsOf(s, doctorId, day);
  const q = projected(s, doctorId, now);
  const mppNow = minutesPerPatient(s, doctorId, now);
  return {
    id: d.id, name: d.name, room: d.room, mpp: Math.round(minutesPerPatient(s, doctorId, now) * 10) / 10,
    suggest: (() => { const h = q[0]; const alt = q.find((v) => v.arrived_at); return h && !h.arrived_at && alt && alt.id !== h.id ? { token: alt.token_no, name: alt.patient_first_name, next: h.token_no } : null; })(),
    serving: cur ? row(cur) : null, serving_status: cur ? cur.status : null,
    waiting: q.map((v, i) => ({ ...row(v), ahead: i, reserved: isReserved(v, now), ...(() => { const e = estimateIn(s, v, q, mppNow, now); return { low: e.low, high: e.high }; })() })),
    seen_list: vs.filter((v) => v.status === 'done').sort((a, b) => (b.done_at || 0) - (a.done_at || 0)).slice(0, 30).map(row),
    held: vs.filter((v) => v.status === 'held').map(row), missed: vs.filter((v) => v.status === 'not_here' || v.status === 'closed').map(row),
    notice: activeNotice(s, doctorId, now), summary: summary(s, doctorId, now),
  };
}
