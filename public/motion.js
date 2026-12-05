// Apple-style motion: scroll reveals, pointer-lit dot grid, haptic taps, page cross-fade.
(function () {
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  if (!calm) {
    addEventListener('pointermove', function (e) { root.style.setProperty('--mx', e.clientX + 'px'); root.style.setProperty('--my', e.clientY + 'px'); }, { passive: true });
    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
      es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } });
    }, { threshold: 0.08 }) : null;
    var n = 0;
    function scan() {
      document.querySelectorAll('.card,.hero .bd,.board,.tv-card').forEach(function (el) {
        if (el.dataset.rv) return; el.dataset.rv = 1;
        if (!io) return;
        el.style.setProperty('--i', (n++ % 6)); el.classList.add('reveal'); io.observe(el);
      });
    }
    scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href^="/"]');
      if (a && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && a.target !== '_blank') {
        e.preventDefault(); document.body.classList.add('leaving');
        setTimeout(function () { location.href = a.href; }, 200);
      }
    });
    addEventListener('pageshow', function () { document.body.classList.remove('leaving'); });
  }
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('button,.btn') && navigator.vibrate) navigator.vibrate(8); }, true);
  var h = document.querySelector('.hdr');
  if (h) addEventListener('scroll', function () { h.style.boxShadow = scrollY > 4 ? '0 8px 24px rgba(0,0,0,.08)' : 'none'; }, { passive: true });
})();
