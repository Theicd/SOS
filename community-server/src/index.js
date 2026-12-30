/**
 * The server of one SOS community: its messages and its files. It runs in the Cloudflare account of the community's
 * owner, on the free plan, and was put there by the storage page of the community. The code is a part of SOS and open.
 */
import { Hub } from './hub.js';
import { Files, MAX_FILE, typeOf } from './files.js';
import { isHash, SHARDS } from './rules.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range, X-SHA-256',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, X-Reason',
  'Access-Control-Max-Age': '86400',
};
const answer = (status, body, headers) => new Response(body ? JSON.stringify(body) : null, { status, headers: Object.assign({ 'Content-Type': 'application/json' }, CORS, headers) });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hub = () => env.HUB.get(env.HUB.idFromName('community'));
    if (request.headers.get('Upgrade') === 'websocket') return hub().fetch(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (url.pathname === '/info' && request.method === 'GET') return answer(200, await hub().info(), { 'Cache-Control': 'no-store' });
      if (url.pathname === '/' && request.method === 'GET') {
        return answer(200, { name: 'SOS community ' + env.GROUP_TAG, software: 'https://github.com/Theicd/SOS', version: String(env.VERSION), supported_nips: [1, 9, 11, 40], limitation: { max_message_length: 262144, max_subscriptions: 80, max_limit: 500, restricted_writes: true } });
      }
      const shard = (hash) => env.FILES.get(env.FILES.idFromName('files-' + (parseInt(hash.slice(0, 4), 16) % SHARDS)));
      if (url.pathname === '/upload' && request.method === 'PUT') {
        const auth = request.headers.get('Authorization') || '';
        let hash = String(request.headers.get('X-SHA-256') || '').toLowerCase();
        if (!isHash(hash)) {
          try { hash = String((JSON.parse(atob(auth.replace(/^Nostr\s+/i, ''))).tags.find((t) => t[0] === 'x') || [])[1] || ''); } catch (_e) {}
        }
        const size = Number(request.headers.get('Content-Length')) || 0;
        if (!isHash(hash) || !request.body) return answer(400, { message: 'missing file' });
        if (size > MAX_FILE) return answer(413, { message: 'the file is too large' });
        const may = await hub().mayStore(auth, hash);
        if (!may.ok) return answer(may.status, { message: 'not allowed' });
        const type = typeOf(request.headers.get('Content-Type'));
        const res = await (await shard(hash).fetch('https://files/' + hash, { method: 'PUT', body: request.body, headers: { 'Content-Type': type, 'Content-Length': String(size) } })).json();
        if (!res.ok) return answer(res.code === 'TOO_LARGE' ? 413 : 400, { message: res.code });
        return answer(200, { url: url.origin + '/' + hash + extension(type), sha256: hash, size, type, uploaded: Math.floor(Date.now() / 1000) });
      }
      const m = /^\/([0-9a-f]{64})(\.[a-z0-9]{1,5})?$/.exec(url.pathname);
      if (m && (request.method === 'GET' || request.method === 'HEAD')) {
        const range = request.headers.get('Range');
        const res = await shard(m[1]).fetch('https://files/' + m[1], { method: request.method, headers: range ? { Range: range } : {} });
        const headers = new Headers(res.headers);
        Object.entries(CORS).forEach(([k, v]) => headers.set(k, v));
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
        if (res.ok) headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        else headers.set('Cache-Control', 'no-store');
        return new Response(res.body, { status: res.status, headers });
      }
      return answer(404, { message: 'not found' });
    } catch (e) {
      console.warn('request', e && e.message);
      return answer(503, { message: 'temporarily unavailable' }, { 'Retry-After': '60' });
    }
  },
};
const extension = (type) => ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' })[type] || '';
export { Hub, Files };
