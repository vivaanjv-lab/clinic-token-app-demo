// Screenshot harness: boots the server, seeds a demo queue, drives headless
// Chrome over CDP (Node 22 native WebSocket), saves page screenshots.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = Number(process.env.SHOTPORT||8091);
const B = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', [path.join(root, 'src', 'server.mjs')], {
  env: { ...process.env, PORT: String(PORT), DATA_FILE: '/tmp/e2e-state.json' },
  stdio: 'ignore',
});
await sleep(1200);

async function api(p, { method = 'GET', body, sess } = {}) {
  const res = await fetch(B + p, {
    method,
    headers: { 'content-type': 'application/json', ...(sess ? { 'x-session': sess } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// Seed a realistic queue.
const { session: SESS } = await api('/api/login', { method: 'POST', body: { role: 'reception', pin: '1234' } });
const { session: DSESS } = await api('/api/login', { method: 'POST', body: { role: 'doctor', doctorId: 'a', pin: '1111' } });
const booked = await api('/api/book', { method: 'POST', body: { doctorId: 'a', name: 'Ramesh Kumar', mobile: '9812345678' } });
const VID = booked.id;
for (const body of [
  { doctorId: 'a', name: 'Sita Devi', mobile: '9898989801', source: 'walk_in' },
  { doctorId: 'a', name: 'Mohan Lal', mobile: '9898989802', source: 'walk_in', priority: 'senior' },
  { doctorId: 'a', name: 'Geeta Bai', mobile: '9898989803', source: 'walk_in' },
  { doctorId: 'b', name: 'Arjun Singh', mobile: '9898989804', source: 'walk_in' },
  { doctorId: 'b', name: 'Fatima Khan', mobile: '9898989805', source: 'walk_in' },
]) await api('/api/token', { method: 'POST', body, sess: SESS });
await api('/api/next', { method: 'POST', body: { doctorId: 'a' }, sess: SESS });
await api('/api/next', { method: 'POST', body: { doctorId: 'b' }, sess: SESS });

const b2 = await api('/api/book', { method: 'POST', body: { doctorId: 'a', name: 'Anil Rao', mobile: '9812340099' } });
const VID2 = b2.id;
const chrome = spawn('/usr/bin/google-chrome-stable', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--remote-debugging-port=9334', 'about:blank',
], { stdio: 'ignore' });
await sleep(6000);

const list = await (await fetch('http://127.0.0.1:9334/json/list')).json();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));

let mid = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++mid;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});

const shots = [
  { name: 'patient-wait', url: `/p/${VID2}`, w: 390, h: 1100 },
  { name: 'patient-wait-big', url: `/p/${VID2}`, w: 390, h: 1300, big: true },
  { name: 'index-big', url: '/', w: 390, h: 1100, big: true },
  { name: 'patient-big', url: `/p/${VID}`, w: 390, h: 1000, big: true },
  { name: 'book-big', url: '/book', w: 390, h: 1100, click: '#doctorPick label', big: true },
  { name: 'patient-small', url: `/p/${VID}`, w: 320, h: 700 },
  { name: 'patient-hi', url: `/p/${VID}`, w: 390, h: 844, lang: 'hi' },
  { name: 'athome', url: '/book', w: 390, h: 900, click: '#doctorPick label', js: "document.querySelectorAll('.where label')[1].click()" },
  { name: 'index', url: '/', w: 390, h: 844 },
  { name: 'index-hi', url: '/', w: 390, h: 844, lang: 'hi' },
  { name: 'book', url: '/book', w: 390, h: 844 },
  { name: 'book2', url: '/book', w: 390, h: 844, click: '#doctorPick label' },
  { name: 'patient', url: `/p/${VID}`, w: 390, h: 844 },
  { name: 'indexw', url: '/', w: 1280, h: 800 },
  { name: 'deskw', url: '/desk', w: 1280, h: 800, session: { token: SESS, role: 'reception' } },
  { name: 'doctorw', url: '/doctor', w: 1280, h: 800, session: { token: DSESS, role: 'doctor', doctorId: 'a' } },
  { name: 'tvhd', url: '/tv', w: 1920, h: 1080 },
  { name: 'tv', url: '/tv', w: 1280, h: 760 },
  { name: 'deskissue', url: '/desk', w: 390, h: 1700, session: { token: SESS, role: 'reception' }, js: "document.getElementById('issuedBox').classList.remove('hidden');document.getElementById('issuedTok').textContent='12';document.getElementById('issuedQr').innerHTML=X.qr(location.origin+'/p/abcdef123456',4);document.getElementById('issuedBox').scrollIntoView()" },
  { name: 'slip', url: '/desk', w: 390, h: 700, session: { token: SESS, role: 'reception' }, js: "X.printSlip({clinic:'Sharma Family Clinic',token:'12',doctor:'Dr A. Sharma',room:'1',url:location.origin+'/p/abcdef123456'});setTimeout(()=>{const f=document.querySelector('iframe');f.contentWindow.print=()=>{};f.style.cssText='position:fixed;left:20px;top:10px;width:220px;height:640px;border:1px solid #999;background:#fff;z-index:9999'},100)" },
  { name: 'hist', url: '/desk', w: 390, h: 600, session: { token: SESS, role: 'reception' }, js: "document.getElementById('histBox').scrollIntoView()" },
  { name: 'desk', url: '/desk', w: 390, h: 1700, session: { token: SESS, role: 'reception' } },
  { name: 'doctor', url: '/doctor', w: 390, h: 1400, session: { token: DSESS, role: 'doctor', doctorId: 'a' } },
  { name: 'nf404', url: '/no-such-page', w: 390, h: 700 },
  { name: 'bookerr', url: '/book', w: 390, h: 844, click: '#doctorPick label', js: "document.getElementById('name').value='Test';document.getElementById('mobile').value='123';document.getElementById('go').click()" },
  { name: 'bookdone', url: '/book', w: 390, h: 844, click: '#doctorPick label', js: "document.getElementById('name').value='Kavya Nair';document.getElementById('mobile').value='9812345000';document.getElementById('go').click()", wait: 2500 },
  { name: 'skeleton', url: '/desk', w: 390, h: 1000, session: { token: SESS, role: 'reception' }, js: "document.getElementById('queueList').innerHTML=API.skelRows(3);document.getElementById('queueList').scrollIntoView({block:'center'})" },
  { name: 'empty', url: '/desk', w: 390, h: 1100, session: { token: SESS, role: 'reception' }, js: "document.getElementById('qSearch').value='zzz';refresh();document.getElementById('queueList').scrollIntoView({block:'center'})" },
  { name: 'dockw', url: '/doctor', w: 1280, h: 800, session: { token: DSESS, role: 'doctor', doctorId: 'a' }, js: "document.getElementById('skipBtn').click();setTimeout(function(){document.getElementById('stats').scrollIntoView()},900)", wait: 3000 },
  { name: 'dockw-big', url: '/doctor', w: 1280, h: 800, big: true, session: { token: DSESS, role: 'doctor', doctorId: 'a' }, js: "document.getElementById('skipBtn').click();setTimeout(function(){document.getElementById('stats').scrollIntoView()},900)", wait: 3000 },
  { name: 'dockp', url: '/doctor', w: 390, h: 844, session: { token: DSESS, role: 'doctor', doctorId: 'a' }, js: "document.getElementById('skipBtn').click();setTimeout(function(){document.getElementById('stats').scrollIntoView()},900)", wait: 3000 },
  { name: 'dockundo', url: '/doctor', w: 1280, h: 800, session: { token: DSESS, role: 'doctor', doctorId: 'a' }, js: "document.getElementById('skipBtn').click();setTimeout(function(){var b=document.querySelector('#undoBar button');if(b)b.click()},1000)", wait: 3000 },
  { name: 'deskw-scroll', url: '/desk', w: 1280, h: 800, session: { token: SESS, role: 'reception' }, js: "document.getElementById('histBox').scrollIntoView()" },
];

const KEEP=(process.env.KEEP||'').split(',').filter(Boolean);
for (const s of shots.filter(x=>!KEEP.length||KEEP.includes(x.name))) {
  await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: s.w < 500 });
  if (s.session || s.lang || s.big) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      ${s.session ? `localStorage.setItem('clinic.session', ${JSON.stringify(JSON.stringify(s.session))});` : ''}
      ${s.lang ? `localStorage.setItem('clinic.lang', '${s.lang}');` : ''}
      ${s.big ? `localStorage.setItem('clinic.big', '1');` : ''}
    ` });
  } else {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'localStorage.clear();' });
  }
  await send('Page.enable');
  if (s.pre) await s.pre();
  await send('Page.navigate', { url: B + s.url });
  await sleep(s.wait || 3500); // let fetches + first SSE render settle
  if (s.click) { await send('Runtime.evaluate', { expression: `document.querySelector('${s.click}').click()` }); await sleep(1200); }
  if (s.js) { await send('Runtime.evaluate', { expression: s.js }); await sleep(s.wait ? 2000 : 800); }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`/downloads/${process.env.PFX||'shot-'}${s.name}.png`, Buffer.from(shot.result.data, 'base64'));
  console.log('shot-' + s.name + '.png');
}

ws.close();
chrome.kill();
server.kill();
process.exit(0);
