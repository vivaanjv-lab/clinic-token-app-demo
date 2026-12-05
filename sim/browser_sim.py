# Real-browser simulation: patients (several kinds), receptionist, doctor, TV, against BASE.
import os, sys, json, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://127.0.0.1:8100')
OUT = os.environ.get('OUT', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
issues = []; logs = []
def probe(role, name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + f'[{role}] {name}' + ('' if ok else f' :: {str(detail)[:200]}'))
    if not ok: issues.append((role, name, str(detail)[:300]))
def watch(page, tag):
    page.on('pageerror', lambda e: logs.append((tag, 'pageerror', str(e)[:200])))
    page.on('console', lambda m: logs.append((tag, 'console.' + m.type, m.text[:200])) if m.type in ('error',) else None)
    page.on('requestfailed', lambda r: logs.append((tag, 'reqfailed', r.url[-60:])) if 'events' not in r.url else None)
def U(h): return h if h.startswith('http') else BASE + h
def overflow(page): return page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', headless=True)
    phone = dict(viewport={'width': 360, 'height': 640}, device_scale_factor=2, is_mobile=True, has_touch=True)
    def newctx(**kw):
        c = b.new_context(**kw); c.set_default_timeout(6000); return c
    # ---- reception & doctor first (to look at their view) ----
    b.new_context  # noqa
    rc = newctx(viewport={'width': 1280, 'height': 800}); rp = rc.new_page(); watch(rp, 'desk')
    rp.goto(BASE + '/desk')
    rp.fill('#pin', '0000'); rp.click('#loginBtn'); rp.wait_for_timeout(500)
    probe('reception', 'wrong PIN shows an error', rp.inner_text('#loginErr').strip() != '', rp.inner_text('#loginErr'))
    rp.fill('#pin', '1234'); rp.press('#pin', 'Enter'); rp.wait_for_timeout(800)
    enter_ok = rp.is_visible('#app')
    probe('reception', 'Enter key in PIN field logs in', enter_ok, 'app not visible after Enter')
    if not enter_ok: rp.click('#loginBtn'); rp.wait_for_timeout(800)
    # bad mobile
    rp.fill('#name', 'Test'); rp.fill('#mobile', '123'); rp.click('#issueBtn'); rp.wait_for_timeout(500)
    probe('reception', 'invalid mobile shows readable error', 'mobile' in rp.inner_text('#issueErr').lower() or '10' in rp.inner_text('#issueErr'), rp.inner_text('#issueErr'))
    # xss and long names via desk
    rp.fill('#name', '<img/src=x/onerror=window.__xss=1>'); rp.fill('#mobile', '9811100001'); rp.click('#issueBtn'); rp.wait_for_timeout(700)
    rp.fill('#name', 'A' * 200); rp.fill('#mobile', '9811100002'); rp.click('#issueBtn'); rp.wait_for_timeout(700)
    rp.fill('#name', 'अत्यंतदीर्घनामवालेमरीज़'); rp.fill('#mobile', '9811100003'); rp.click('#issueBtn'); rp.wait_for_timeout(700)
    # double click issue
    rp.fill('#name', 'Dbl'); rp.fill('#mobile', '9811100004'); rp.dblclick('#issueBtn'); rp.wait_for_timeout(900)
    probe('reception', 'XSS name not executed on desk', rp.evaluate('window.__xss') is None)
    probe('reception', 'no horizontal overflow on desk (1280)', overflow(rp) <= 0, overflow(rp))
    qtxt = rp.inner_text('#queueList')
    probe('reception', 'double-click Issue created one "Dbl" row', qtxt.count('Dbl') == 1, qtxt.count('Dbl'))
    rp.screenshot(path=f'{OUT}/desk.png')
    # tablet / narrow reception
    rp.set_viewport_size({'width': 768, 'height': 900}); rp.wait_for_timeout(300)
    probe('reception', 'no horizontal overflow on desk (tablet 768)', overflow(rp) <= 0, overflow(rp))
    rp.set_viewport_size({'width': 1280, 'height': 800})
    # ---- doctor ----
    dc = newctx(viewport={'width': 414, 'height': 800}, has_touch=True); dp = dc.new_page(); watch(dp, 'doctor')
    dp.goto(BASE + '/doctor'); dp.wait_for_timeout(500)
    dp.select_option('#doctorSel', 'a'); dp.fill('#pin', '1111'); dp.press('#pin','Enter'); dp.wait_for_timeout(500)
    if not dp.is_visible('#app'): probe('doctor', 'Enter key in PIN field logs in', False, 'needs button'); dp.click('#loginBtn'); dp.wait_for_timeout(900)
    probe('doctor', 'doctor logs in and sees queue', dp.is_visible('#app'))
    dp.click('#nextBtn'); dp.wait_for_timeout(200); dp.click('#nextBtn'); dp.wait_for_timeout(800)
    srv = dp.inner_text('#servingName'); probe('doctor', 'double-tap Next still shows first called patient (not skipped)', 'img' in srv.lower() or '<' in srv or srv.strip() != '', srv)
    probe('doctor', 'XSS name not executed on doctor screen', dp.evaluate('window.__xss') is None)
    probe('doctor', 'no horizontal overflow on doctor screen', overflow(dp) <= 0, overflow(dp))
    dp.screenshot(path=f'{OUT}/doctor.png')
    dp.click('#beginBtn'); dp.wait_for_timeout(300)
    dp.fill('#delayText', 'Emergency surgery, ' + 'long text ' * 12); dp.fill('#delayMin', '30'); dp.click('#delayBtn'); dp.wait_for_timeout(800)
    probe('doctor', 'delay notice appears on doctor screen', dp.inner_text('#noticeBox').strip() != '', dp.inner_text('#noticeBox'))
    dp.click('#doneBtn'); dp.wait_for_timeout(500)
    # undo available after done
    probe('doctor', 'Undo bar shows after Done', dp.is_visible('#undoBar'), 'undo hidden')
    dp.click('#undoBtn'); dp.wait_for_timeout(600)
    probe('doctor', 'Undo brings the patient back as serving', dp.inner_text('#servingName').strip() != '', dp.inner_text('#servingName'))
    # fake expired session: other doctor's page after server forgets session -> simulate with bogus session
    dp.evaluate("localStorage.setItem('clinic.session', JSON.stringify({token:'bogus', role:'doctor', doctorId:'a'}))"); dp.reload(); dp.wait_for_timeout(1200)
    probe('doctor', 'expired/invalid session returns to login screen (not blank/stuck)', dp.is_visible('#loginCard'), 'login hidden; app visible=' + str(dp.is_visible('#app')))
    # ---- patients ----
    def patient(kind, name, mobile, lang='en', width=360, doctor=0, throttle=False, **kw):
        ctx = newctx(viewport={'width': width, 'height': 640}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='hi-IN' if lang == 'hi' else 'en-IN', **kw)
        pg = ctx.new_page(); watch(pg, 'patient:' + kind)
        if lang == 'hi': pg.add_init_script("localStorage.setItem('lang','hi');localStorage.setItem('clinic.lang','hi')")
        pg.goto(BASE + '/book'); pg.wait_for_timeout(600)
        cards = pg.query_selector_all('#doctorPick label')
        if cards: cards[doctor % len(cards)].click()
        pg.fill('#name', name); pg.fill('#mobile', mobile)
        pg.click('#go'); pg.wait_for_timeout(1200)
        return ctx, pg
    # 1 normal first-time patient
    c1, p1 = patient('normal', 'Anita', '9822000001')
    probe('patient', 'normal booking shows ticket number', p1.inner_text('#tokNo').strip() != '', p1.inner_text('#doneCard')[:100])
    probe('patient', 'booking page no horizontal overflow at 360', overflow(p1) <= 0, overflow(p1))
    p1.screenshot(path=f'{OUT}/book_done.png')
    href = p1.get_attribute('#watchLink', 'href'); probe('patient', 'booking gives a link to live token page', bool(href), href)
    p1.goto(U(href)); p1.wait_for_timeout(900)
    probe('patient', 'token page shows ticket, no overflow at 360', overflow(p1) <= 0 and p1.inner_text('#tokNo').strip() != '', overflow(p1))
    p1.screenshot(path=f'{OUT}/patient.png')
    # tiny phone 320
    c2, p2 = patient('small-phone', 'Ravi', '9822000002', width=320)
    probe('patient', 'booking flow ok on 320px phone (no overflow)', overflow(p2) <= 0, overflow(p2))
    # hindi
    c3, p3 = patient('hindi', 'सुनीता', '9822000003', lang='hi')
    txt = p3.inner_text('body'); probe('patient', 'Hindi UI actually Hindi on booking result', any('\u0900' <= ch <= '\u097f' for ch in txt[:300]), txt[:100])
    # elderly: double tap submit, big text
    c4, p4 = patient('elderly-bigtext', 'Dadaji', '9822000004')
    c4b = newctx(viewport={'width': 360, 'height': 640}, is_mobile=True, has_touch=True); pb = c4b.new_page(); watch(pb, 'patient:dbltap')
    pb.goto(BASE + '/book'); pb.wait_for_timeout(500); pb.query_selector_all('#doctorPick label')[0].click(); pb.fill('#name', 'Dbltap'); pb.fill('#mobile', '9822000005'); pb.dblclick('#go'); pb.wait_for_timeout(1500)
    n = json.loads(__import__('urllib.request').request.urlopen(BASE + '/api/tv').read())
    # validation: empty submit and bad mobile messages
    c5 = newctx(viewport={'width': 360, 'height': 640}, is_mobile=True); p5 = c5.new_page(); watch(p5, 'patient:invalid')
    p5.goto(BASE + '/book'); p5.wait_for_timeout(500); p5.click('#go'); p5.wait_for_timeout(500)
    probe('patient', 'submitting empty form shows a message', p5.inner_text('#err').strip() != '', 'no message')
    p5.fill('#name', 'Z'); p5.fill('#mobile', '12345'); p5.click('#go'); p5.wait_for_timeout(500)
    probe('patient', 'bad mobile shows a message', p5.inner_text('#err').strip() != '', 'no message')
    # no doctor selected
    p5.fill('#mobile', '9822000009'); p5.click('#go'); p5.wait_for_timeout(500)
    # patient with xss + long names
    c6, p6 = patient('xss', '<svg/onload=window.__xss=1>', '9822000006')
    probe('patient', 'XSS name not executed on booking/token', p6.evaluate('window.__xss') is None)
    c7, p7 = patient('longname', 'B' * 150, '9822000007')
    probe('patient', 'very long single-word name does not break layout', overflow(p7) <= 0, overflow(p7))
    h7 = p7.get_attribute('#watchLink', 'href')
    if h7: p7.goto(U(h7)); p7.wait_for_timeout(800); probe('patient', 'long name no overflow on token page', overflow(p7) <= 0, overflow(p7))
    # unknown token
    p8 = c7.new_page(); watch(p8, 'patient:unknown'); p8.goto(BASE + '/p/doesnotexist1'); p8.wait_for_timeout(900)
    t8 = p8.inner_text('body'); probe('patient', 'unknown/old token link shows friendly message', 'not found' in t8.lower() or 'invalid' in t8.lower() or 'expired' in t8.lower() or 'नहीं' in t8, t8[:150])
    # offline on token page
    p1.context.set_offline(True); p1.wait_for_timeout(7000)
    t1 = p1.inner_text('body'); probe('patient', 'token page tells patient when connection is lost / data stale', any(k in t1.lower() for k in ('offline', 'connection', 'reconnect', 'no internet', 'internet')), 'silent while offline')
    p1.context.set_offline(False)
    # cancel flow via UI
    c9, p9 = patient('canceller', 'Cancelle', '9822000010'); h9 = p9.get_attribute('#watchLink', 'href'); p9.goto(U(h9)); p9.wait_for_timeout(800)
    dlg = []; p9.on('dialog', lambda d: (dlg.append(d.message), d.accept()))
    p9.click('#cancelBtn'); p9.wait_for_timeout(900)
    probe('patient', 'cancel asks for confirmation (no accidental cancel)', bool(dlg) or p9.query_selector('dialog,[role=dialog],.modal') is not None, 'cancelled with one tap, no confirm')
    probe('patient', 'after cancelling the page clearly says cancelled', 'cancel' in p9.inner_text('body').lower() or 'रद्द' in p9.inner_text('body'), p9.inner_text('body')[:150])
    # slow 3G page load of token page
    c10 = newctx(viewport={'width': 360, 'height': 640}, is_mobile=True); p10 = c10.new_page(); cdp = c10.new_cdp_session(p10)
    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 400, 'downloadThroughput': 50 * 1024, 'uploadThroughput': 20 * 1024})
    t = time.time(); p10.goto(BASE + '/book', wait_until='load'); probe('patient', 'booking page loads in <6s on slow 3G (50KB/s)', time.time() - t < 6, f'{time.time()-t:.1f}s')
    # ---- queue interplay: reception sees patient bookings live ----
    rp.wait_for_timeout(1500); q = rp.inner_text('#queueList')
    probe('reception', 'self-booked patients appear live on desk without refresh', 'Anita' in q and 'Ravi' in q, q[:200])
    # patient page reflects when called
    dp.reload(); dp.wait_for_timeout(500)
    # ---- TV ----
    tc = newctx(viewport={'width': 1920, 'height': 1080}); tp = tc.new_page(); watch(tp, 'tv'); tp.goto(BASE + '/tv'); tp.wait_for_timeout(1500)
    probe('tv', 'no overflow at 1080p', overflow(tp) <= 0, overflow(tp)); tp.screenshot(path=f'{OUT}/tv.png')
    tp.set_viewport_size({'width': 1366, 'height': 768}); tp.wait_for_timeout(300); probe('tv', 'no overflow at 1366x768 (old TV/laptop)', overflow(tp) <= 0, overflow(tp))
    tp.set_viewport_size({'width': 1280, 'height': 720}); tp.wait_for_timeout(300); probe('tv', 'no overflow at 720p', overflow(tp) <= 0, overflow(tp))
    tvtext = tp.inner_text('body'); probe('tv', 'TV shows no patient names or mobiles', 'Anita' not in tvtext and '9822' not in tvtext and 'Dbl' not in tvtext, tvtext[:200])
    probe('tv', 'TV shows doctor delay notice', 'Emergency' in tvtext or 'late' in tvtext.lower() or 'delay' in tvtext.lower(), tvtext[:200])
    # reduced motion & no-JS fallback skip
    # SSE drop: kill and ensure TV keeps updating via polling -> check clock ticking
    # ---- pages quick audit ----
    for path in ['/', '/book', '/desk', '/doctor', '/tv']:
        for w in (320, 360, 768):
            ctx = newctx(viewport={'width': w, 'height': 700}); pg = ctx.new_page(); pg.goto(BASE + path); pg.wait_for_timeout(500)
            if overflow(pg) > 0: probe('layout', f'{path} no horizontal overflow at {w}px', False, overflow(pg))
            ctx.close()
    probe('system', 'no JS errors/failed requests during whole run', not logs, logs[:8])
    b.close()
print('\nISSUES', len(issues))
for i in issues: print(i)
