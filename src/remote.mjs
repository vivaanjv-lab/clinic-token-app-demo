// Optional free remote persistence (Upstash Redis REST, free tier). Render's free disk is wiped on every
// restart, so the queue state is also copied here. Compressed to stay inside the 1 MB request limit.
import zlib from 'node:zlib';
const KEY = 'clinic:state';
export function remoteFromEnv(env = process.env) {
  const base = (env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, ''); const token = env.UPSTASH_REDIS_REST_TOKEN || '';
  if (!base || !token) return null;
  const h = { authorization: `Bearer ${token}` };
  return {
    async get() {
      const r = await fetch(`${base}/get/${KEY}`, { headers: h, signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (!j || !j.result) return null;
      return zlib.gunzipSync(Buffer.from(j.result, 'base64')).toString('utf8');
    },
    async put(text) {
      const body = zlib.gzipSync(Buffer.from(text, 'utf8')).toString('base64');
      const r = await fetch(`${base}/set/${KEY}`, { method: 'POST', headers: h, body, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('remote ' + r.status);
    },
  };
}
