# Patient token page in every status: what does the patient actually read?
import os, json, urllib.request
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://127.0.0.1:8100')
def api(path, body=None, s=None, method=None):
    r = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None, method=method or ('POST' if body is not None else 'GET'), headers={'content-type': 'application/json', **({'x-session': s} if s else {})})
    try: return json.loads(urllib.request.urlopen(r).read() or b'{}')
    except urllib.error.HTTPError as e: return json.loads(e.read() or b'{}')
rec = api('/api/login', {'role': 'reception', 'pin': '1234'})['session']; doc = api('/api/login', {'role': 'doctor', 'pin': '2222', 'doctorId': 'b'})['session']
while api('/api/state', s=doc)['doctors'][0]['waiting'] or api('/api/state', s=doc)['doctors'][0]['serving']: api('/api/next', {}, doc)
mk = lambda n, m, **k: api('/api/token', {'doctorId': 'b', 'name': n, 'mobile': m, **k}, rec)
ids = {k: mk(k, '98123400' + str(i).zfill(2)) for i, k in enumerate(['Held', 'Waiting', 'Senior', 'Called', 'Missed', 'Done', 'Cancelled'])}
api('/api/hold', {'visitId': ids['Held']['id'], 'reason': 'Gone for tests'}, rec); api('/api/cancel', {'visitId': ids['Cancelled']['id']}, rec)
# order: Senior was created as normal. call Done, then Called, then Missed
mk('Prio', '9812340099', priority='senior')
api('/api/next', {}, doc); api('/api/next', {}, doc)  # Done-ish
ids2 = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', headless=True)
    def view(label, vid, lang=None):
        c = b.new_context(viewport={'width': 360, 'height': 640}, is_mobile=True); pg = c.new_page(); pg.goto(f'{BASE}/p/{vid}'); pg.wait_for_timeout(900)
        t = ' | '.join(x for x in pg.inner_text('body').split('\n') if x.strip())
        print(f'--- {label}: {t[:260]}'); c.close()
    st = api('/api/state', s=doc)['doctors'][0]
    for k, v in ids.items(): view(k, v['id'])
    api('/api/skip', {}, doc)
    for k, v in ids.items(): 
        pass
    view('Called/after-skip ' + 'Called', ids['Called']['id']); view('Missed(Not here)', ids['Missed']['id'])
    b.close()
