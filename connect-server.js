/*
 * חיבור קהילה ל-Cloudflare: בעל הקהילה מאשר ב-Cloudflare, והדף הזה מתקין בחשבון שלו את השרת של הקהילה (community-server/server.js).
 * האישור של Cloudflare נשאר בזיכרון הדף בלבד ומבוטל בסוף. בסיום חוזרים ללוח הבקרה, ושם המנהל חותם על הכתובת.
 * connect-server.html?for=<תג הקהילה>&admin=<מפתח ציבורי>&name=<שם>&back=<כתובת האתר>&s=<קוד חד-פעמי>&signer=<מפתח ציבורי של שירות ה-PIN>
 */
(function initConnectServer() {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const HOSTING = window.SOS_GROUP_HOSTING || {};
  const App = window.NostrApp || {};
  const FLOW_KEY = 'sos_connect_server_v1';
  const FLOW_AGE = 30 * 60 * 1000;
  const SCOPES = 'account-settings.read workers-scripts.admin';
  const HELPER = String(HOSTING.cloudflareUrl || '').replace(/\/$/, '');
  const VERSION = String(HOSTING.communityServerVersion || '1');
  const STEPS = ['runAccount', 'runInstall', 'runLive'];

  let token = '';
  let flow = null;

  const tr = (s) => (window.SosLang ? window.SosLang.t(s) : s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(FLOW_KEY) || 'null'); } catch (_e) { return null; } },
    set(v) { try { localStorage.setItem(FLOW_KEY, JSON.stringify(v)); return true; } catch (_e) { return false; } },
    del() { try { localStorage.removeItem(FLOW_KEY); } catch (_e) {} },
  };
  class Stop extends Error {}

  const say = (text, busy) => {
    $('status').textContent = text ? tr(text) : '';
    $('status').className = busy ? 'busy' : '';
  };
  const show = (id) => ['stepBlocked', 'stepStart', 'stepAccount', 'stepRun', 'stepDone'].forEach((s) => { $(s).hidden = s !== id; });
  function mark(id, state) {
    STEPS.forEach((s) => { if (s === id) $(s).className = state; });
  }

  /** Who this is for, exactly as the dashboard of the community sent it. */
  function read(params) {
    let back = null;
    try { back = new URL(params.get('back') || ''); } catch (_e) {}
    const local = back && /^(127\.0\.0\.1|localhost)$/.test(back.hostname) && location.hostname === back.hostname;
    const f = {
      tag: params.get('for') || '',
      admin: (params.get('admin') || '').toLowerCase(),
      signer: (params.get('signer') || '').toLowerCase(),
      name: String(params.get('name') || '').replace(/[<>"'`\\]/g, '').trim().slice(0, 40),
      nonce: params.get('s') || '',
      back: back && (back.protocol === 'https:' || local) && !back.username ? back.origin + back.pathname : '',
    };
    const ok = /^(israel-network|sos-[a-z0-9-]{4,44})$/.test(f.tag) && /^[0-9a-f]{64}$/.test(f.admin) && (!f.signer || /^[0-9a-f]{64}$/.test(f.signer)) && /^[0-9a-f]{32}$/.test(f.nonce) && f.back;
    return ok ? f : null;
  }
  const scriptName = () => 'sos-community-' + flow.tag.replace(/^sos-/, '').slice(0, 44);

  // ---------------------------------------------------------------- Cloudflare

  async function signIn() {
    const verifier = hex(32);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    Object.assign(flow, { state: hex(16), verifier, at: Date.now() });
    if (!store.set(flow)) return say('הדפדפן חוסם שמירה זמנית. פתח את הדף בחלון רגיל (לא פרטי) ונסה שוב');
    location.assign('https://dash.cloudflare.com/oauth2/auth?' + new URLSearchParams({
      client_id: HOSTING.cloudflareClientId,
      response_type: 'code',
      redirect_uri: location.origin + location.pathname,
      scope: SCOPES,
      state: flow.state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }));
    return undefined;
  }

  const post = (path, body) => fetch(HELPER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  function forgetToken() {
    if (token) post('/revoke', { access_token: token });
    token = '';
  }

  /** One request to the Cloudflare API. `missing`: a 404 is an answer, not a failure. */
  async function cf(method, path, body, missing) {
    const headers = { Authorization: 'Bearer ' + token };
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    let res = null;
    for (let i = 0; !res && i < 4; i += 1) {
      if (i) await sleep(2500);
      res = await fetch(HELPER + '/api/' + path, { method, cache: 'no-store', headers, body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined }).catch(() => null);
    }
    if (!res) throw new Stop('אין חיבור ל-Cloudflare. בדוק את האינטרנט ונסה שוב');
    const out = await res.json().catch(() => null);
    if (res.ok && out && out.success !== false) return out.result || {};
    if (missing && res.status === 404) return null;
    const first = ((out && out.errors) || [])[0] || {};
    console.warn('[connect-server]', method, path.replace(/[0-9a-f]{32}/, '…'), res.status, first.code, first.message);
    if (/verif\w* .*e-?mail|e-?mail .*verif/i.test(first.message || '')) throw new Stop('צריך לאשר קודם את כתובת המייל שלך ב-Cloudflare. פתח את המייל ששלחו לך, אשר, ונסה שוב');
    if (res.status === 401) throw new Stop('האישור של Cloudflare פג. נסה שוב');
    if (res.status === 403) throw new Stop('אין הרשאה להתקין בחשבון הזה. נסה שוב ובחר ב-Cloudflare את החשבון שלך');
    const e = new Stop('Cloudflare לא השלים את הפעולה. נסה שוב בעוד כמה דקות');
    e.code = first.code;
    e.status = res.status;
    throw e;
  }

  /** Every account has one address, <name>.workers.dev; a new account has to choose it. */
  async function address(account) {
    const has = await cf('GET', 'accounts/' + account + '/workers/subdomain', null, true).catch((e) => { if (e.status && e.status !== 401 && e.status !== 403) return null; throw e; });
    if (has && has.subdomain) return has.subdomain;
    for (let i = 0; ; i += 1) {
      const name = 'sos-' + hex(5);
      try {
        return (await cf('PUT', 'accounts/' + account + '/workers/subdomain', { subdomain: name })).subdomain || name;
      } catch (e) {
        if (i >= 2 || !e.status || e.status === 401 || e.status === 403) throw e;
      }
    }
  }

  async function install(account) {
    const path = 'accounts/' + account + '/workers/scripts/' + scriptName();
    const code = await fetch('./community-server/server.js?v=' + encodeURIComponent(VERSION), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    if (code.length < 20000) throw new Stop('לא הצלחנו לקרוא את קובץ השרת. נסה שוב');
    const before = await cf('GET', path + '/settings', null, true);
    const text = (name, value) => ({ type: 'plain_text', name, text: String(value) });
    const store_ = (name, cls) => ({ type: 'durable_object_namespace', name, class_name: cls });
    const about = {
      main_module: 'server.js',
      compatibility_date: '2025-09-01',
      bindings: [
        store_('HUB', 'Hub'),
        store_('FILES', 'Files'),
        text('GROUP_TAG', flow.tag),
        text('ADMIN', flow.admin),
        text('SIGNER', flow.signer),
        text('VERSION', VERSION),
        text('RELAYS', (App.relayUrls || []).slice(0, 5).join(',')),
      ],
    };
    const put = (firstTime) => {
      const form = new FormData();
      const meta = firstTime ? Object.assign({ migrations: { new_tag: 'v1', new_sqlite_classes: ['Hub', 'Files'] } }, about) : about;
      form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
      form.append('server.js', new Blob([code], { type: 'application/javascript+module' }), 'server.js');
      return cf('PUT', path, form);
    };
    // The storage is created once; an update of the code must not ask for it again. Cloudflare does not always say
    // whether it is there, and refuses the wrong choice without changing anything, so then the other one is right.
    const firstTime = !before;
    try {
      await put(firstTime);
    } catch (e) {
      if (e.status !== 400 && e.status !== 412) throw e;
      await put(!firstTime);
    }
    await cf('POST', path + '/subdomain', { enabled: true, previews_enabled: false });
  }

  /** A new address takes a minute or more until it answers everywhere. */
  async function waitFor(url) {
    const until = Date.now() + 6 * 60 * 1000;
    while (Date.now() < until) {
      const i = await fetch(url + '/info', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (i && i.sos === 1 && i.tag === flow.tag && i.admin === flow.admin && String(i.v) === VERSION) return;
      await sleep(4000);
    }
    throw new Stop('השרת הותקן, אבל עוד לא עונה. חכה כמה דקות ונסה שוב');
  }

  // ---------------------------------------------------------------- the steps

  function chooseAccount(list) {
    if (list.length === 1) return Promise.resolve(list[0].id);
    return new Promise((resolve) => {
      $('accounts').replaceChildren(...list.map((a) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dir = 'auto';
        b.textContent = a.name;
        b.onclick = () => resolve(a.id);
        return b;
      }));
      say('');
      show('stepAccount');
    });
  }

  async function run(code) {
    show('stepRun');
    say('');
    STEPS.forEach((s) => { $(s).className = ''; });
    $('retry').hidden = true;
    let step = 'runAccount';
    try {
      mark(step, 'run');
      const res = await post('/token', { code, code_verifier: flow.verifier });
      const out = res && res.ok ? await res.json().catch(() => null) : null;
      if (!out || !out.access_token) throw new Stop('החיבור ל-Cloudflare לא הושלם. נסה שוב');
      token = out.access_token;
      const list = await cf('GET', 'accounts?per_page=50');
      if (!Array.isArray(list) || !list.length) throw new Stop('לא נמצא חשבון Cloudflare. נסה שוב');
      const account = await chooseAccount(list);
      show('stepRun');
      const sub = await address(account);
      mark(step, 'done');
      step = 'runInstall';
      mark(step, 'run');
      await install(account);
      mark(step, 'done');
      step = 'runLive';
      mark(step, 'run');
      const url = 'https://' + scriptName() + '.' + sub + '.workers.dev';
      await waitFor(url);
      mark(step, 'done');
      forgetToken();
      store.del();
      const back = flow.back + '#sos-server=' + encodeURIComponent(url) + '&s=' + flow.nonce;
      $('goBack').href = back;
      show('stepDone');
      setTimeout(() => location.assign(back), 1500);
    } catch (e) {
      forgetToken();
      mark(step, 'fail');
      if (!(e instanceof Stop)) console.warn('[connect-server]', e);
      say(e instanceof Stop ? e.message : 'משהו השתבש. נסה שוב');
      $('retry').hidden = false;
    }
  }

  function start() {
    const params = new URLSearchParams(location.search);
    const blocked = (text) => {
      $('blockedText').textContent = tr(text);
      show('stepBlocked');
    };
    if (!HOSTING.cloudflareClientId || !/^https:\/\/[a-z0-9.-]+$/i.test(HELPER)) return blocked('החיבור ל-Cloudflare עדיין לא הופעל.');
    if (params.has('state') || params.has('error')) {
      history.replaceState(null, '', location.pathname);
      flow = store.get();
      if (!flow || Date.now() - flow.at > FLOW_AGE || params.get('state') !== flow.state) return blocked('הבקשה הזאת כבר לא בתוקף. חזור ללוח הבקרה של הקהילה ולחץ שוב על "חבר ל-Cloudflare".');
    } else {
      flow = read(params);
      if (!flow) return blocked('נכנסים לכאן מלוח הבקרה של הקהילה, בלשונית "אחסון".');
    }
    $('groupName').textContent = [flow.name, new URL(flow.back).host].filter(Boolean).join(' · ');
    $('go').onclick = $('retry').onclick = () => signIn();
    if (params.get('code')) return run(params.get('code'));
    show('stepStart');
    if (params.has('error')) say('לא אישרת את החיבור ב-Cloudflare. בלי האישור אי אפשר להמשיך');
    return undefined;
  }
  start();
})();
