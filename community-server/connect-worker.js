/*
 * SOS: connecting a community to the Cloudflare account of its owner (Cloudflare Worker, apart from every other service).
 * The Cloudflare API does not answer to a page in the browser, so this passes on a few requests, and nothing but them:
 *   POST /token    exchanges the one-time code of the sign-in for a pass that is good for about an hour
 *   POST /revoke   cancels the pass when the work is done
 *   /api/...       finding the account, its workers.dev address, and putting the community server there
 * Nothing is kept and nothing is written to a log. Variables: CLOUDFLARE_CLIENT_ID, ALLOWED_ORIGIN (optional).
 */
const DEFAULT_ORIGIN = 'https://sos010.com';
const SIGN_IN = 'https://dash.cloudflare.com/oauth2';
const API = 'https://api.cloudflare.com/client/v4/';
const SCRIPT = 'accounts/[0-9a-f]{32}/workers/scripts/sos-community-[a-z0-9-]{4,48}';
const MAY = [
  ['GET', /^accounts\?per_page=50$/],
  ['GET', /^accounts\/[0-9a-f]{32}\/workers\/subdomain$/],
  ['PUT', /^accounts\/[0-9a-f]{32}\/workers\/subdomain$/],
  ['GET', new RegExp('^' + SCRIPT + '/settings$')],
  ['PUT', new RegExp('^' + SCRIPT + '$')],
  ['POST', new RegExp('^' + SCRIPT + '/subdomain$')],
];

export default {
  async fetch(request, env) {
    const allowed = env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;
    const headers = {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (request.headers.get('Origin') !== allowed) return reply(403, { error: 'origin' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (!env.CLOUDFLARE_CLIENT_ID) return reply(503, { error: 'not_configured' });
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5) + url.search;
      const pass = request.headers.get('Authorization') || '';
      if (!MAY.some(([method, rule]) => method === request.method && rule.test(path))) return reply(404, { error: 'path' });
      if (!/^Bearer [\x21-\x7e]{20,4000}$/.test(pass)) return reply(401, { error: 'token' });
      if (Number(request.headers.get('Content-Length')) > 3e6) return reply(413, { error: 'size' });
      const send = { method: request.method, headers: { Authorization: pass } };
      if (request.method !== 'GET') {
        send.headers['Content-Type'] = request.headers.get('Content-Type') || 'application/json';
        send.body = await request.arrayBuffer();
      }
      const res = await fetch(API + path, send);
      return new Response(res.body, { status: res.status, headers });
    }

    if (request.method !== 'POST') return reply(405, { error: 'method' });
    let body;
    try {
      const text = await request.text();
      if (text.length > 6000) return reply(413, { error: 'size' });
      body = JSON.parse(text);
    } catch (_e) {
      return reply(400, { error: 'json' });
    }
    const form = (path, fields) => fetch(SIGN_IN + path, { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(Object.assign({ client_id: env.CLOUDFLARE_CLIENT_ID }, fields)) });

    if (url.pathname === '/token') {
      const code = String(body.code || '');
      const verifier = String(body.code_verifier || '');
      if (!/^[\x21-\x7e]{10,2000}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return reply(400, { error: 'code' });
      const res = await form('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: allowed + '/connect-server.html' });
      const out = await res.json().catch(() => ({}));
      if (!out.access_token) return reply(400, { error: 'exchange', reason: String(out.error || res.status).slice(0, 60) });
      return reply(200, { access_token: out.access_token, scope: String(out.scope || '') });
    }
    if (url.pathname === '/revoke') {
      const token = String(body.access_token || '');
      if (!/^[\x21-\x7e]{20,4000}$/.test(token)) return reply(400, { error: 'token' });
      const res = await form('/revoke', { token, token_type_hint: 'access_token' });
      return reply(200, { ok: res.ok });
    }
    return reply(404, { error: 'path' });
  },
};
