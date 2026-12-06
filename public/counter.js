/* Counter Window: puts the counter-hatch mark on the token ticket so the header logo carries into it (cross-page view transition). */
(function () {
  if (!/^\/p\//.test(location.pathname)) return;
  document.body.classList.add('cw-patient');
  function mount() {
    var t = document.getElementById('ticket');
    if (!t || t.querySelector('.cw-mark')) return;
    var m = document.createElement('img'); m.className = 'cw-mark'; m.src = '/counter-logo.svg'; m.alt = ''; m.setAttribute('aria-hidden', 'true');
    t.appendChild(m);
    var w = document.createElement('div'); w.className = 'cw-pass'; t.parentNode.insertBefore(w, t); w.appendChild(t);
    var s = document.createElement('div'); s.className = 'cw-slot'; s.setAttribute('aria-hidden', 'true');
    w.parentNode.insertBefore(s, w);
  }
  mount(); setTimeout(mount, 400); setTimeout(mount, 1500);
})();
