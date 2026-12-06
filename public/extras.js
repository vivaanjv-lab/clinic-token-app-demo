// Shared helpers: QR codes, printed slips, voice calls, local alerts. No dependencies beyond qr.js.
const X = {
  qr(url, cell) {
    if (typeof qrcode === 'undefined') return '';
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    return q.createSvgTag({ cellSize: cell || 4, margin: 0, scalable: true });
  },
  // Print a small token slip (58mm thermal friendly, also fine on A4).
  printSlip(o) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentDocument;
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    d.open();
    d.write(`<!doctype html><meta charset="utf-8"><style>
      @page{size:58mm auto;margin:3mm}
      body{font:14px/1.35 -apple-system,Segoe UI,Arial,sans-serif;width:52mm;margin:0;text-align:center;color:#000}
      h1{font-size:13px;margin:0 0 2px}.lab{font-size:10px;letter-spacing:.12em;text-transform:uppercase;margin-top:6px}
      .no{font-size:64px;font-weight:800;line-height:1;margin:2px 0}.dr{font-weight:600}
      svg{width:34mm;height:34mm;margin:6px auto 2px;display:block}small{display:block;font-size:10px;margin-top:4px}hr{border:0;border-top:1px dashed #000;margin:6px 0}
    </style><h1>${esc(o.clinic)}</h1><div class="lab">${esc(t('your_slip_tok'))}</div><div class="no">${esc(o.token)}</div>
    <div class="dr">${esc(o.doctor)}${o.room ? ' \u00b7 ' + esc(t('room')) + ' ' + esc(o.room) : ''}</div><hr>
    ${X.qr(o.url, 3)}<small>${esc(t('scan_track'))}</small><hr><small>${esc(t('slip_foot'))}</small><small>${esc(t('slip_phone'))}</small>
    <small>${new Date().toLocaleString(LOCALE(), { dateStyle: 'medium', timeStyle: 'short' })}</small>`);
    d.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 250);
  },
  // Voice call for the waiting room TV (free: browser speech synthesis). Enabled after one tap (browser rule).
  voiceOn: false,
  speak(text) {
    if (!X.voiceOn || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const say = (lang) => { const u = new SpeechSynthesisUtterance(text); u.lang = lang; u.rate = 0.9; const vs = speechSynthesis.getVoices(); const find = (l) => vs.find((x) => x.lang.replace('_', '-').toLowerCase().startsWith(l.toLowerCase())); const v = find(lang) || (lang === 'mr-IN' ? find('hi-IN') : null); if (v) { u.voice = v; u.lang = v.lang; } speechSynthesis.speak(u); };
      say(LOCALE());
    } catch (e) {}
  },
  // Local alerts on the patient's phone while the page is open: notification, vibration, tab title.
  // Real push (works with the tab closed on Android/Chrome/Firefox, and iPhone when installed to the home screen). Silent no-op if unsupported.
  async subscribePush(visitId) {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return false;
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const { key } = await (await fetch('/api/push-key')).json();
      const pad = '='.repeat((4 - (key.length % 4)) % 4);
      const raw = atob((key + pad).replace(/-/g, '+').replace(/_/g, '/'));
      const app = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: app }));
      const r = await fetch('/api/p/' + encodeURIComponent(visitId) + '/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      return r.ok;
    } catch (e) { return false; }
  },
  async askAlerts() {
    if (!('Notification' in window)) return 'off';
    if (Notification.permission === 'default') await Notification.requestPermission();
    return Notification.permission === 'granted' ? 'on' : 'off';
  },
  alert(title, body) {
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]); } catch (e) {}
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: 'queue', renotify: true }); } catch (e) {}
  },
};
