// Dot-sphere orb (OpenAI voice style): ~500 dots on a rotating sphere that breathes.
// Modes: wait (slow), soon (faster, brighter), now (expands, green, ripples), idle (calm).
(function () {
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var orbs = [];
  var N = 520, G = Math.PI * (3 - Math.sqrt(5)), P = [];
  for (var i = 0; i < N; i++) { var y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = G * i; P.push([Math.cos(th) * r, y, Math.sin(th) * r]); }
  var MODES = { idle: { s: .25, a: .02, k: .9, c: '142,142,147' }, wait: { s: .6, a: .05, k: 1, c: '0,122,255' }, soon: { s: 1.5, a: .09, k: 1.05, c: '90,200,250' }, now: { s: 2.6, a: .14, k: 1.18, c: '52,199,89' } };
  function mount(cv) {
    var o = { cv: cv, ctx: cv.getContext('2d'), mode: 'wait', cur: Object.assign({}, MODES.wait), ang: 0, t: 0 };
    function size() { var d = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * d; cv.height = h * d; o.d = d; o.w = w; o.h = h; }
    size(); addEventListener('resize', size); orbs.push(o); return o;
  }
  function draw(o, dt) {
    var m = MODES[o.mode], c = o.cur, e = 1 - Math.pow(.001, dt);
    c.s += (m.s - c.s) * e; c.a += (m.a - c.a) * e; c.k += (m.k - c.k) * e;
    var rgb = m.c; o.t += dt * c.s; o.ang += dt * c.s * .5;
    if (o.cv.clientWidth !== o.w || o.cv.clientHeight !== o.h) { o.d = Math.min(devicePixelRatio || 1, 2); o.w = o.cv.clientWidth; o.h = o.cv.clientHeight; o.cv.width = o.w * o.d; o.cv.height = o.h * o.d; }
    var ctx = o.ctx, w = o.w, h = o.h, R = Math.min(w, h) * .4 * c.k;
    ctx.setTransform(o.d, 0, 0, o.d, 0, 0); ctx.clearRect(0, 0, w, h);
    var ca = Math.cos(o.ang), sa = Math.sin(o.ang), breathe = 1 + Math.sin(o.t * 2) * c.a;
    var step = R < 60 ? 4 : R < 90 ? 2 : 1, sz = Math.max(.5, Math.min(1, R / 110));
    for (var i = 0; i < N; i += step) {
      var p = P[i], x = p[0] * ca + p[2] * sa, z = -p[0] * sa + p[2] * ca, y = p[1];
      var wob = 1 + Math.sin(o.t * 3 + i * .7) * c.a * .6 + (o.mode === 'now' ? Math.sin(o.t * 2 - y * 4) * .05 : 0);
      var k = R * breathe * wob, depth = (z + 1) / 2;
      ctx.fillStyle = 'rgba(' + rgb + ',' + (.12 + depth * .8).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(w / 2 + x * k, h / 2 + y * k, (.6 + depth * 1.7) * sz * (step > 1 ? 1.5 : 1), 0, 6.283); ctx.fill();
    }
  }
  var last = 0;
  function loop(ts) { var dt = Math.min((ts - last) / 1000 || .016, .05); last = ts; orbs.forEach(function (o) { draw(o, calm ? 0 : dt); }); requestAnimationFrame(loop); }
  function init() { document.querySelectorAll('canvas.orb').forEach(mount); if (orbs.length) requestAnimationFrame(loop); }
  window.setOrb = function (mode) { if (!MODES[mode]) return; orbs.forEach(function (o) { o.mode = mode; }); };
  if (document.readyState !== 'loading') init(); else document.addEventListener('DOMContentLoaded', init);
})();
