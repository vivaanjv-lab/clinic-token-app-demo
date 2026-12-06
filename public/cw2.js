/* Counter Window v2: restructures every screen (scene, hanging logo sign, bottom sheet, boarding pass, staff rail) and drives parallax. Logic scripts are untouched; only existing nodes are moved. */
(function () {
  var d = document, b = d.body, p = location.pathname;
  var page = b.classList.contains('tv') ? 'tv' : /^\/p\//.test(p) ? 'patient' : /^\/book/.test(p) ? 'book' : /^\/desk/.test(p) ? 'desk' : /^\/doctor/.test(p) ? 'doctor' : /^\/admin/.test(p) ? 'admin' : p === '/' ? 'home' : 'other';
  b.classList.add('cw2', 'cw-' + page);
  var $ = function (s, r) { return (r || d).querySelector(s); };
  var el = function (t, c, h) { var e = d.createElement(t); if (c) e.className = c; if (h) e.innerHTML = h; return e; };

  /* ---------- drawn scene: 4 layers, flat colour only ---------- */
  var cloud = function (x, y, s, c) { return '<g class="cw-cloud c' + c + '" transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><rect x="0" y="14" width="84" height="22" rx="11" fill="#fff"/><circle cx="26" cy="16" r="16" fill="#fff"/><circle cx="52" cy="12" r="19" fill="#fff"/></g>'; };
  var bld = function (x, w, h) { var s = '<rect x="' + x + '" y="' + (322 - h) + '" width="' + w + '" height="' + h + '" fill="#A9CBC6"/>'; for (var yy = 322 - h + 10; yy < 308; yy += 18) for (var xx = x + 8; xx < x + w - 8; xx += 16) s += '<rect x="' + xx + '" y="' + yy + '" width="7" height="9" fill="#C9E2DD"/>'; return s; };
  var W = 'M370 330V170A130 130 0 0 1 630 170V330Z', G = 'M386 322V172A114 114 0 0 1 614 172V322Z';
  var L0 = '<rect width="1000" height="800" fill="#E3EEE9"/>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return '<rect x="' + (i * 100 + 50) + '" y="0" width="50" height="556" fill="#DEEBE5"/>'; }).join('') +
    '<path d="M400 340H600L790 800H210Z" fill="#EEF6F2"/><path d="M630 330H690L930 800H800Z" fill="#E9F2EE"/>' +
    '<rect y="556" width="1000" height="244" fill="#CFE0D8"/><rect y="550" width="1000" height="12" fill="#F4EFE4"/>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (i) { return '<rect x="' + (i * 100 - 2) + '" y="562" width="4" height="238" fill="#C4D8D0"/>'; }).join('');
  var L1 = '<clipPath id="cwg"><path d="' + G + '"/></clipPath><path d="' + W + '" fill="#F4EFE4"/><g clip-path="url(#cwg)"><rect x="380" y="40" width="240" height="290" fill="#BFE0EA"/><g class="cw-far">' + cloud(396, 96, 1, 1) + cloud(540, 150, .8, 2) + cloud(430, 214, .6, 3) + '</g>' + bld(386, 46, 60) + bld(440, 34, 92) + bld(560, 40, 70) + bld(606, 30, 50) +
    '<circle cx="520" cy="248" r="44" fill="#4F9470"/><circle cx="486" cy="268" r="32" fill="#5FA57C"/><circle cx="552" cy="272" r="30" fill="#5FA57C"/><rect x="514" y="270" width="12" height="52" fill="#7A5A3A"/><rect x="380" y="298" width="240" height="30" fill="#8DBF8A"/></g>' +
    '<rect x="497" y="62" width="6" height="262" fill="#F4EFE4"/><rect x="386" y="198" width="228" height="6" fill="#F4EFE4"/><path d="' + G + '" fill="none" stroke="#DCD3BE" stroke-width="3"/>' +
    '<rect x="350" y="326" width="300" height="16" rx="3" fill="#E8DFCB"/><rect x="350" y="342" width="300" height="6" fill="#B9CFC6"/>';
  var plant = function (x, y, s) { return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><path d="M-22 0h44l-8 42h-28z" fill="#B66A3F"/><ellipse cx="-20" cy="-18" rx="12" ry="30" transform="rotate(-28 -20 -18)" fill="#3F8A63"/><ellipse cx="0" cy="-30" rx="12" ry="36" fill="#4F9F76"/><ellipse cx="20" cy="-18" rx="12" ry="30" transform="rotate(28 20 -18)" fill="#3F8A63"/></g>'; };
  var lamp = function (x, h) { return '<rect x="' + (x - 1) + '" y="0" width="3" height="' + h + '" fill="#17302D"/><path d="M' + (x - 38) + ' ' + (h + 34) + 'A38 38 0 0 1 ' + (x + 38) + ' ' + (h + 34) + 'Z" fill="#0B6B63"/><rect x="' + (x - 10) + '" y="' + (h + 34) + '" width="20" height="8" rx="3" fill="#F6E3A6"/>'; };
  var L2 = lamp(335, 20) + lamp(665, 34) + '<g transform="translate(820 150)"><circle r="46" fill="#F4EFE4"/><circle r="38" fill="#FFFEFB" stroke="#17302D" stroke-width="3"/><path d="M0 0V-26M0 0L18 10" stroke="#17302D" stroke-width="4" stroke-linecap="round"/><circle r="4" fill="#C58B57"/></g>' +
    '<g transform="translate(150 120)"><rect width="120" height="160" rx="6" fill="#F4EFE4"/><rect x="10" y="10" width="100" height="140" fill="#FFFEFB"/><path d="M50 40h20v20h20v20H70v20H50V80H30V60h20z" fill="#0B6B63"/><rect x="26" y="116" width="68" height="6" fill="#C58B57"/><rect x="26" y="128" width="46" height="6" fill="#CFE0D8"/></g>' +
    '<rect x="760" y="330" width="190" height="14" rx="3" fill="#C58B57"/>' + plant(800, 330, .8) + plant(900, 330, .6) + '<g transform="translate(120 560)"><rect width="150" height="12" fill="#C58B57"/><rect x="10" y="12" width="8" height="40" fill="#8A5A2D"/><rect x="132" y="12" width="8" height="40" fill="#8A5A2D"/></g>';
  var L3 = '<rect x="-600" y="708" width="2200" height="20" fill="#D9A06A"/><rect x="-600" y="728" width="2200" height="80" fill="#A8703F"/>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map(function (i) { return '<rect x="' + (i * 100 - 600) + '" y="728" width="4" height="80" fill="#8A5A2D"/>'; }).join('') +
    '<g transform="translate(330 708)"><path d="M-30 0a30 26 0 0 1 60 0z" fill="#E1B95F"/><rect x="-36" y="-2" width="72" height="8" rx="4" fill="#B98F3A"/><rect x="-3" y="-34" width="6" height="8" fill="#B98F3A"/></g>' +
    '<g transform="translate(610 708)"><rect x="-44" y="-8" width="88" height="10" rx="3" fill="#17302D"/><rect x="-34" y="-56" width="30" height="50" rx="4" fill="#FFFEFB"/><rect x="2" y="-48" width="30" height="42" rx="4" fill="#F4EFE4"/><text x="-19" y="-24" font-family="ui-monospace,monospace" font-weight="800" font-size="20" text-anchor="middle" fill="#17302D">07</text><text x="17" y="-18" font-family="ui-monospace,monospace" font-weight="800" font-size="18" text-anchor="middle" fill="#0B6B63">08</text></g>' + plant(150, 708, 1.1);
  var svg = function (c, inner) { return '<div class="cw-layer ' + c + '"><svg viewBox="0 0 1000 800" preserveAspectRatio="xMidYMax meet" aria-hidden="true">' + inner + '</svg></div>'; };
  if (page !== 'tv') {
    var sc = el('div', 'cw-scene'); sc.setAttribute('aria-hidden', 'true');
    sc.innerHTML = '<div class="cw-wallfill"></div><div class="cw-floorfill"></div>' + svg('l0', L0) + svg('l1', L1) + svg('l2', L2) + svg('l3', L3);
    b.prepend(sc);
    var px = 0, sy = 0, tick = false;
    var apply = function () { tick = false; sc.style.setProperty('--px', px.toFixed(3)); sc.style.setProperty('--sy', Math.min(sy, 600)); };
    var sched = function () { if (!tick) { tick = true; requestAnimationFrame(apply); } };
    addEventListener('scroll', function () { sy = scrollY; sched(); }, { passive: true });
    addEventListener('pointermove', function (e) { px = (e.clientX / innerWidth - .5) * 2; sched(); }, { passive: true });
    addEventListener('deviceorientation', function (e) { if (e.gamma != null) { px = Math.max(-1, Math.min(1, e.gamma / 30)); sched(); } }, { passive: true });
    apply();
  }

  /* ---------- passenger pages: hanging sign + bottom sheet ---------- */
  var hdr = $('.hdr'), logo = $('#logo');
  if (/^(home|book|patient|other)$/.test(page) && hdr) {
    var top = el('div', 'cw-top'), bar = el('div', 'cw-bar'), sign = el('div', 'cw-sign');
    var st = $('#status'), tools = $('.hdr .tools'), nm = $('.hdr .nm');
    if (st) bar.appendChild(st); if (tools) bar.appendChild(tools);
    sign.appendChild(logo); top.appendChild(bar); top.appendChild(sign); if (nm) top.appendChild(nm);
    hdr.style.display = 'none'; hdr.after(top);
    var first = $('.hero') || $('.wrap');
    if (first) {
      var sheet = el('div', 'cw-sheet'); first.before(sheet);
      ['.hero', '.wrap'].forEach(function (s) { var n = $(s); if (n) sheet.appendChild(n); });
      sheet.prepend(el('i', 'cw-grab'));
      var wrapEl = $('.wrap', sheet); if (wrapEl) wrapEl.removeAttribute('role');
      sheet.setAttribute('role', 'main'); sheet.id = 'cwmain';
    }
  }
  /* patient: whole ticket becomes one boarding pass, perforation measured for the notches */
  if (page === 'patient') {
    var ticket = $('#ticket'), steps = $('#steps'), stats = $('#statsCard');
    if (ticket && steps && stats) {
      var wrap = el('div', 'cw-passwrap'), pass = el('div', 'cw-pass2'), slot = el('div', 'cw-slot');
      ticket.before(slot); slot.after(wrap); wrap.appendChild(pass);
      var sc2 = steps.closest('.card'); pass.appendChild(ticket); pass.appendChild(sc2); pass.appendChild(stats);
      var cap = el('div', 'cw-cap'); cap.innerHTML = '<span data-i18n="your_token">Your token</span>'; ticket.prepend(cap);
      var measure = function () { pass.style.setProperty('--stub', (sc2.offsetTop + sc2.offsetHeight) + 'px'); };
      new ResizeObserver(measure).observe(pass); setTimeout(measure, 300);
    }
  }
  /* book: done card is the same pass, dropped out of the slot */
  if (page === 'book') { var dc = $('#doneCard'); if (dc) dc.before(el('div', 'cw-slot')); }

  /* ---------- staff pages: left rail ---------- */
  if (/^(desk|doctor|admin)$/.test(page) && hdr) {
    hdr.classList.add('cw-rail');
  }
  /* doctor: the action dock is fixed; measure it so page content and the undo bar always clear it */
  if (page === 'doctor') {
    var app = $('#app'), dock = app && app.querySelector(':scope > div:nth-child(3)');
    var setDockH = function () { if (dock) b.style.setProperty('--dockH', dock.offsetHeight + 'px'); };
    setDockH();
    if (dock && 'ResizeObserver' in window) new ResizeObserver(setDockH).observe(dock);
    addEventListener('resize', setDockH);
    if (app && 'MutationObserver' in window) new MutationObserver(setDockH).observe(app, { attributes: true });
    if (d.fonts && d.fonts.ready) d.fonts.ready.then(setDockH);
  }
  /* TV: nothing to move; styled by CSS */
})();
