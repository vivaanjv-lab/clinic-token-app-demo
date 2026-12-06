import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { remoteFromEnv } from '../src/remote.mjs';
test('remote store round-trips state through a REST server', async () => {
  let stored = null;
  const srv = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer tok') { res.writeHead(401); return res.end('{}'); }
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      if (req.method === 'POST') { stored = b; res.end('{"result":"OK"}'); } else res.end(JSON.stringify({ result: stored }));
    });
  });
  await new Promise((r) => srv.listen(0, r));
  const r = remoteFromEnv({ UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${srv.address().port}`, UPSTASH_REDIS_REST_TOKEN: 'tok' });
  assert.equal(await r.get(), null);
  const s = JSON.stringify({ visits: { a: { x: 'é'.repeat(5000) } } });
  await r.put(s);
  assert.equal(await r.get(), s);
  assert.equal(remoteFromEnv({}), null);
  srv.close();
});
