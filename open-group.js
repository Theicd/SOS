/*
 * פתיחת קהילה חדשה, בלי בקשה מראש: שם ולוגו, חיבור GitHub, מפתח, והקמה אוטומטית ב-GitHub של פותח הקהילה.
 * הקהילה עולה מיד. לאינדקס של SOS היא נכנסת אחרי שהמנהל שלה נכנס אליה והמנהל הראשי אישר (group-requests.js).
 * open-group.html?update=<חשבון>/<מאגר> — עדכון קבוצה קיימת לגרסה האחרונה, באותו חיבור. לכאן שולחת הכרטיסייה באתר הקבוצה.
 * open-group.html?newkey=<חשבון>/<מאגר> — החלפת מפתח המנהל (admin-key-change.js). מי שמחזיק ב-GitHub של הקהילה קובע מי מנהל אותה,
 * ולכן זה עובד גם כשהמפתח הישן אבד או נגנב.
 * מפתח המנהל נוצר בדפדפן ואינו נשמר ואינו נשלח. אסימון GitHub נשאר בזיכרון הדף בלבד ומבוטל בסוף.
 */
(function initOpenGroup() {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const NT = window.NostrTools;
  const HOSTING = window.SOS_GROUP_HOSTING || {};
  const TEST_ENDPOINT = './__sos-test-group';
  const GRANT_KEY = 'sos_group_grant_v1';
  const OPENED_KEY = 'sos_group_opened_v1';
  const FLOW_KEY = 'sos_group_flow_v1';
  const RESUME_KEY = 'sos_group_resume_v1';
  const RESUME_DAYS = 7;
  const API = 'https://api.github.com';
  const REQUEST_BUILD_MS = 45000;
  const SOURCE = HOSTING.sourceOwner + '/' + HOSTING.sourceRepo;
  const CONFIG_FILE = 'group-config.js';
  const LOGO_FILE = 'group-logo.png';
  const FALLBACK_REPO = 'sos-group';
  const POLL_MS = 4000;

  let testServer = false;
  let token = '';
  let login = '';
  let repo = '';
  let logo = '';
  let secretText = '';
  let config = null;
  let browserNeeded = false;
  let change = null; // replacing the admin key of an existing community

  const tr = (s) => (window.SosLang ? window.SosLang.t(s) : s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cleanName = (v) => String(v || '').replace(/[<>"'`\\]/g, '').trim().slice(0, 40);
  const cleanAbout = (v) => String(v || '').replace(/[<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  const say = (text, busy) => {
    $('status').textContent = text || '';
    $('status').className = busy ? 'busy' : '';
  };
  /** Which of the four opening stages each screen belongs to. */
  const STAGE = { stepName: 0, stepGithub: 1, stepResume: 1, stepKey: 2, stepRun: 3, stepDone: 4 };
  const show = (id) => {
    ['stepBlocked', 'stepResume', 'stepIntro', 'stepName', 'stepGithub', 'stepKey', 'stepUpdate', 'stepUpdateStart', 'stepUpdating', 'stepUpdated', 'stepRun', 'stepDone', 'stepKeyStart', 'stepKeyPin', 'stepKeyRun', 'stepKeyDone'].forEach((s) => { $(s).hidden = s !== id; });
    $('journey').hidden = !(id in STAGE) || !!change;
    if (id in STAGE) stage(STAGE[id]);
    $('inApp').hidden = !(browserNeeded && ['stepIntro', 'stepGithub', 'stepUpdateStart', 'stepResume', 'stepKeyStart'].indexOf(id) !== -1);
    document.body.classList.toggle('update', id.indexOf('stepUpdat') === 0);
    document.body.classList.toggle('open', id.indexOf('stepUpdat') !== 0);
    document.body.classList.toggle('busy', id === 'stepUpdating');
    window.scrollTo(0, 0);
  };
  function stage(at) {
    Array.from($('journey').children).forEach((li, i) => {
      li.className = i < at ? 'done' : i === at ? 'now' : '';
      if (i === at) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
  }
  const store = {
    get(area, key) { try { return JSON.parse(window[area].getItem(key) || 'null'); } catch (_e) { return null; } },
    set(area, key, value) { try { window[area].setItem(key, JSON.stringify(value)); return true; } catch (_e) { return false; } },
    del(area, key) { try { window[area].removeItem(key); } catch (_e) {} },
  };

  class Stop extends Error {}

  /** Keeps a phone screen on while the work runs; without it the page may be frozen in the middle. */
  let lock = null;
  let working = false;
  async function keepAwake(on) {
    working = on;
    try {
      if (on && navigator.wakeLock && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen');
      else if (!on && lock) { await lock.release(); lock = null; }
    } catch (_e) {}
  }
  document.addEventListener('visibilitychange', () => { if (working && document.visibilityState === 'visible') keepAwake(true); });

  /** Moves a progress bar. `[from, to]` is the part of the current step; a long step creeps towards its end. */
  function meter(prefix) {
    let timer = null;
    let shown = 0;
    const draw = (v) => {
      shown = Math.max(shown, v);
      const p = Math.round(shown);
      $(prefix + 'Meter').firstElementChild.style.width = p + '%';
      $(prefix + 'Meter').setAttribute('aria-valuenow', String(p));
      $(prefix + 'Pct').textContent = p + '%';
    };
    const stop = () => { clearInterval(timer); timer = null; };
    return {
      step(from, to, text, seconds) {
        stop();
        $(prefix + 'Label').textContent = text;
        draw(from);
        const started = Date.now();
        timer = setInterval(() => draw(from + (to - from) * (1 - Math.exp(-(Date.now() - started) / 1000 / seconds))), 1000);
      },
      done() { stop(); draw(100); },
      stop(text) { stop(); $(prefix + 'Label').textContent = text || ''; },
      reset() { stop(); shown = 0; draw(0); },
    };
  }
  const runMeter = meter('run');
  const upMeter = meter('up');
  const kcMeter = meter('kc');

  // ---------------------------------------------------------------- טלפון

  /** Google refuses sign-in inside other apps (their built-in browser), and GitHub offers "Continue with Google". */
  function insideApp() {
    const ua = navigator.userAgent;
    if (window.AndroidBridge || window.SosNativeShell || /; wv\)|FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|musical_ly|TikTok|Twitter/i.test(ua)) return true;
    return /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua) && navigator.standalone !== true;
  }

  /** The same stage in another browser: the approval travels in the address. */
  function linkHere() {
    const url = new URL(location.origin + location.pathname);
    const grant = store.get('localStorage', GRANT_KEY);
    const now = new URLSearchParams(location.search);
    const target = now.get('update');
    if (target) url.searchParams.set('update', target);
    else if (now.has('newkey')) url.searchParams.set('newkey', now.get('newkey'));
    else if (grant && grant.root) url.searchParams.set('go', 'root');
    else {
      if (grant && grant.requestId) url.searchParams.set('go', grant.requestId);
      const name = cleanName($('groupName').value) || (grant && grant.name) || '';
      if (name) url.searchParams.set('name', name);
    }
    return url;
  }

  function offerBrowser() {
    if (testServer || !insideApp()) return;
    browserNeeded = true;
    if (!$('stepIntro').hidden || !$('stepUpdateStart').hidden || !$('stepResume').hidden || !$('stepGithub').hidden || !$('stepKeyStart').hidden) $('inApp').hidden = false;
    if (/Android/i.test(navigator.userAgent)) {
      const u = linkHere();
      $('openChrome').href = 'intent://' + u.host + u.pathname + u.search + '#Intent;scheme=https;package=com.android.chrome;end';
      $('openChrome').hidden = false;
      $('copyLink').className = '';
    }
  }
  $('copyLink').addEventListener('click', () => {
    $('browserLink').value = linkHere().href;
    $('browserLink').hidden = false;
    copy(linkHere().href, $('browserLink'), 'הקישור הועתק. הדבק אותו ב-Chrome או ב-Safari');
  });

  /** Arrived from linkHere(). */
  function takeGrant(params) {
    const go = params.get('go');
    if (go === 'root') store.set('localStorage', GRANT_KEY, { root: true });
    else if (/^[0-9a-f]{32}$/.test(go || '')) store.set('localStorage', GRANT_KEY, { requestId: go, name: cleanName(params.get('name')) });
    history.replaceState(null, '', location.pathname);
  }

  // ---------------------------------------------------------------- שלב 1: שם ולוגו

  function readLogo(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.onload = () => {
        const scale = Math.min(1, 256 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/png'));
      };
      img.src = url;
    });
  }

  /** The name decides everything else, so a taken one is said right away. */
  function checkName() {
    const name = cleanName($('groupName').value);
    const taken = !!name && !$('groupName').readOnly && window.SosGroupNames.rememberedAsTaken(name);
    $('nameNote').textContent = taken ? 'השם הזה כבר תפוס. בחר שם אחר' : '';
    $('nameNote').hidden = !taken;
    $('toGithub').disabled = !name || taken || checkingLogo;
    return !!name && !taken;
  }
  let checkingLogo = false;
  $('groupName').addEventListener('input', checkName);
  $('groupCategory').append(...window.SosGroupNames.CATEGORIES.map((c) => new Option(c.label, c.id)));
  $('groupCategory').value = 'community';
  $('begin').addEventListener('click', askName);
  $('backToName').addEventListener('click', () => { say(''); show('stepName'); });
  $('toGithub').addEventListener('click', () => {
    if (!checkName()) return;
    say('');
    if (testServer) return askKey(cleanName($('groupName').value));
    offerBrowser();
    show('stepGithub');
  });
  $('logoFile').addEventListener('change', async () => {
    const file = $('logoFile').files[0];
    logo = '';
    $('logoPreview').hidden = true;
    say('');
    if (!file) return;
    const Check = window.SosNsfwCheck;
    checkingLogo = true;
    checkName();
    say(Check.CHECKING_MESSAGE);
    const verdict = await Check.checkMedia(file);
    checkingLogo = false;
    checkName();
    if (!verdict.ok) {
      $('logoFile').value = '';
      say(Check.messageFor(verdict));
      return;
    }
    say('');
    try {
      logo = await readLogo(file);
      $('logoPreview').src = logo;
      $('logoPreview').hidden = false;
    } catch (_e) {
      say('לא הצלחנו לקרוא את התמונה. נסה קובץ PNG או JPG אחר');
    }
  });

  $('connect').addEventListener('click', async () => {
    const name = cleanName($('groupName').value);
    if (!checkName()) return show('stepName');
    $('connect').disabled = true;
    if (!(await connectGitHub({ name, logo, about: cleanAbout($('groupAbout').value), category: $('groupCategory').value }))) $('connect').disabled = false;
  });

  /** Leaves to GitHub and comes back to this page; `extra` is what to continue with. */
  async function connectGitHub(extra, account) {
    const verifier = hex(32);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const flow = Object.assign({ state: hex(16), verifier, at: Date.now() }, extra);
    // localStorage: on a phone the way back from GitHub can open in another tab
    if (!store.set('localStorage', FLOW_KEY, flow)) {
      say('הדפדפן חוסם שמירה זמנית. פתח את הדף בחלון רגיל (לא פרטי) ונסה שוב');
      return false;
    }
    const q = new URLSearchParams({
      client_id: HOSTING.githubClientId,
      redirect_uri: location.origin + location.pathname,
      scope: 'repo',
      state: flow.state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      allow_signup: 'true',
    });
    if (account) q.set('login', account);
    location.assign('https://github.com/login/oauth/authorize?' + q);
    return true;
  }

  // ---------------------------------------------------------------- GitHub

  async function gh(method, path, body, okStatuses) {
    const send = () => fetch(API + path, {
      method,
      cache: 'no-store',
      headers: Object.assign(
        { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token },
        body ? { 'Content-Type': 'application/json' } : {}
      ),
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    let res = await send();
    // A phone drops the network when the screen turns off; reading again is harmless.
    for (let i = 0; !res && method === 'GET' && i < 6; i += 1) {
      await sleep(POLL_MS);
      res = await send();
    }
    if (!res) throw new Stop('אין חיבור ל-GitHub. בדוק את האינטרנט ונסה שוב');
    const data = await res.json().catch(() => null);
    if (res.ok || (okStatuses && okStatuses.indexOf(res.status) !== -1)) return { status: res.status, data };
    if (res.status === 401) throw new Stop('החיבור ל-GitHub פג. רענן את הדף והתחבר שוב');
    if (res.status === 403 || res.status === 429) throw new Stop('GitHub חסם את הפעולה זמנית. ודא שאישרת את כתובת המייל שלך ב-GitHub, חכה כמה דקות ונסה שוב');
    throw new Stop('GitHub החזיר שגיאה (' + res.status + '). נסה שוב');
  }

  const isFork = (r) => !!(r && r.fork && r.parent && String(r.parent.full_name).toLowerCase() === SOURCE.toLowerCase());
  const siteFor = (name) => {
    const host = 'https://' + login.toLowerCase() + '.github.io/';
    return name.toLowerCase() === login.toLowerCase() + '.github.io' ? host : host + encodeURIComponent(name) + '/';
  };

  async function readConfig(name) {
    const r = await gh('GET', '/repos/' + login + '/' + name + '/contents/' + CONFIG_FILE, null, [404]);
    if (r.status === 404 || !r.data || !r.data.content) return '';
    return new TextDecoder().decode(Uint8Array.from(atob(r.data.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  }

  /** Finds a copy of SOS that already exists in this account; picks a free name otherwise. */
  async function findRepo() {
    const main = login + '.github.io';
    let free = '';
    for (const name of [main, FALLBACK_REPO]) {
      const r = await gh('GET', '/repos/' + login + '/' + name, null, [404]);
      if (r.status === 404) free = free || name;
      else if (isFork(r.data)) return { name, exists: true };
    }
    if (!free) throw new Stop('בחשבון הזה כבר קיים מאגר בשם ' + FALLBACK_REPO + '. שנה את שמו ב-GitHub ונסה שוב');
    return { name: free, exists: false };
  }

  async function exchangeCode(code, verifier) {
    const res = await fetch(HOSTING.connectUrl.replace(/\/$/, '') + '/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier }),
    }).catch(() => null);
    const out = res && res.ok ? await res.json().catch(() => null) : null;
    if (!out || !out.access_token) throw new Stop('החיבור ל-GitHub לא הושלם. נסה שוב');
    token = out.access_token;
    if (String(out.scope).split(/[ ,]+/).indexOf('repo') === -1) throw new Stop('כדי להקים את האתר צריך לאשר ב-GitHub את הגישה שהתבקשה. נסה שוב');
  }

  function revokeToken() {
    if (!token) return;
    const body = JSON.stringify({ access_token: token });
    token = '';
    try { navigator.sendBeacon(HOSTING.connectUrl.replace(/\/$/, '') + '/revoke', body); } catch (_e) {}
  }
  window.addEventListener('pagehide', revokeToken);

  // ---------------------------------------------------------------- שלב 2: מפתח

  function askKey(name, extra) {
    const more = extra || { about: cleanAbout($('groupAbout').value), category: $('groupCategory').value };
    const sk = NT.generateSecretKey();
    config = { name, networkTag: 'sos-' + hex(8), adminPubkey: NT.getPublicKey(sk), admissionUrl: '' };
    if (logo) config.logo = './' + LOGO_FILE;
    config.category = window.SosGroupNames.category(more.category);
    if (cleanAbout(more.about)) config.about = cleanAbout(more.about);
    secretText = NT.nip19.nsecEncode(sk);
    sk.fill(0);
    $('keyGroupName').textContent = name;
    $('keyText').value = secretText;
    $('keySaved').checked = false;
    $('create').disabled = true;
    say('');
    show('stepKey');
  }

  $('keySaved').addEventListener('change', () => { $('create').disabled = !$('keySaved').checked; });
  $('saveKey').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tr('מפתח המנהל של הקהילה: ' + config.name + ' ').trim() + '\n' + secretText + '\n'], { type: 'text/plain;charset=utf-8' }));
    a.download = 'SOS-group-admin-key.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  if (typeof navigator.share === 'function') {
    $('shareKey').hidden = false;
    $('shareKey').addEventListener('click', () => {
      navigator.share({ title: 'מפתח המנהל', text: tr('מפתח המנהל של הקהילה ' + config.name + ' (סודי):') + '\n' + secretText }).catch(() => {});
    });
  }
  async function copy(text, field, done) {
    try {
      await navigator.clipboard.writeText(text);
      say(done || 'הועתק', true);
    } catch (_e) {
      if (field) field.select();
      say('ההעתקה נחסמה. סמן את הטקסט והעתק ידנית');
    }
  }
  $('copyKey').addEventListener('click', () => copy(secretText, $('keyText')));
  $('copyKeyAgain').addEventListener('click', () => copy(secretText, null, 'המפתח הועתק'));
  $('copyUrl').addEventListener('click', () => copy($('siteUrl').href));

  // ---------------------------------------------------------------- שלב 3: הקמה

  const mark = (id, cls) => { $(id).className = cls; };

  async function waitFor(check, minutes) {
    const until = Date.now() + minutes * 60000;
    for (;;) {
      const v = await check();
      if (v) return v;
      if (Date.now() > until) return null;
      await sleep(POLL_MS);
    }
  }

  const configFile = () => 'globalThis.SOS_GROUP = ' + JSON.stringify(config, null, 2) + ';\n';

  async function stepCopy() {
    const found = await findRepo();
    if (!found.exists) {
      const started = Date.now();
      const r = await gh('POST', '/repos/' + SOURCE + '/forks', { name: found.name, default_branch_only: true });
      // חשבון יכול להחזיק עותק אחד בלבד: GitHub מחזיר את העותק הקיים, גם אם השם שלו אחר.
      if (r.data && r.data.created_at && Date.parse(r.data.created_at) < started - 5 * 60000) {
        throw new Stop('בחשבון הזה כבר יש עותק של SOS בשם "' + r.data.name + '". מחק אותו ב-GitHub או השתמש בחשבון אחר');
      }
      repo = (r.data && r.data.name) || found.name;
    } else repo = found.name;
    const ready = await waitFor(async () => (await gh('GET', '/repos/' + login + '/' + repo + '/git/ref/heads/main', null, [404, 409])).status === 200, 6);
    if (!ready) throw new Stop('GitHub עדיין מעתיק את האתר. חכה דקה ולחץ "נסה שוב"');
  }

  async function stepConfig() {
    const base = '/repos/' + login + '/' + repo;
    const current = await readConfig(repo);
    if (current.indexOf(config.networkTag) !== -1) return; // ניסיון חוזר אחרי שההגדרה כבר נשמרה
    if (/networkTag/.test(current)) throw new Stop('בחשבון הזה כבר יש קהילה. רענן את הדף כדי לעדכן אותה');
    const head = (await gh('GET', base + '/git/ref/heads/main')).data.object.sha;
    const root = (await gh('GET', base + '/git/commits/' + head)).data.tree.sha;
    const names = (await gh('GET', base + '/git/trees/' + root)).data.tree.map((t) => t.path);
    config.repo = login + '/' + repo;
    const tree = [{ path: CONFIG_FILE, mode: '100644', type: 'blob', content: configFile() }];
    // הדומיין של SOS010 לא עובר לקבוצה
    if (names.indexOf('CNAME') !== -1) tree.push({ path: 'CNAME', mode: '100644', type: 'blob', sha: null });
    if (logo) {
      const blob = (await gh('POST', base + '/git/blobs', { content: logo.split(',')[1], encoding: 'base64' })).data.sha;
      tree.push({ path: LOGO_FILE, mode: '100644', type: 'blob', sha: blob });
    }
    const newTree = (await gh('POST', base + '/git/trees', { base_tree: root, tree })).data.sha;
    const commit = (await gh('POST', base + '/git/commits', { message: 'Open SOS group', tree: newTree, parents: [head] })).data.sha;
    await gh('PATCH', base + '/git/refs/heads/main', { sha: commit });
  }

  // ---------------------------------------------------------------- the community's Android app

  const APP_DIR = 'android-app';
  const KEY_REPO = 'sos-app-key';
  const APP_WAIT_MS = 5 * 60 * 1000;
  const fromBase64 = (s) => Uint8Array.from(atob(String(s).replace(/\s/g, '')), (c) => c.charCodeAt(0));

  async function readFile(name, path) {
    const r = await gh('GET', '/repos/' + login + '/' + name + '/contents/' + path, null, [404]);
    return r.status === 200 && r.data && r.data.content ? new TextDecoder().decode(fromBase64(r.data.content)) : '';
  }

  /**
   * The key that signs the app waits in a private repository of the community's owner: without it nobody, SOS included,
   * can publish an update for this app. A repository that is not private never receives a key.
   */
  async function appKey(tag) {
    const file = 'key-' + tag + '.json';
    const path = '/repos/' + login + '/' + KEY_REPO;
    const info = await gh('GET', path, null, [404]);
    if (info.status === 404) {
      const made = await gh('POST', '/user/repos', { name: KEY_REPO, private: true, description: 'Signing key of the community app. Keep this repository private and do not delete it.' });
      if (!made.data || made.data.private !== true) throw new Error('key repository');
      return { key: null, file, path };
    }
    if (info.data.private !== true) throw new Error('key repository is public');
    const text = await readFile(KEY_REPO, file);
    return { key: text ? JSON.parse(text) : null, file, path };
  }

  /** The newest SOS app, which every community's app is made of. */
  async function baseApp() {
    const get = async (url) => {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('base app');
      return res;
    };
    const info = await (await get('./apk-version.json')).json();
    if (!/^SOS-[\d.]+\.apk$/.test(info.file || '') || !(Number(info.versionCode) >= 151)) throw new Error('base app version');
    return {
      info,
      load: async () => {
        const data = await (await get('./downloads/' + info.file)).arrayBuffer();
        if ((await window.SosCommunityApp.sha256(data)) !== String(info.sha256).toLowerCase()) throw new Error('base app file');
        return data;
      },
    };
  }

  /** Puts the app of this community in its site, when there is a new version or the name, the logo or the address changed. */
  async function makeApp(site, branch, still) {
    const base = '/repos/' + login + '/' + repo;
    const text = await readConfig(repo);
    const group = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    const name = cleanName(group.name);
    const pic = group.logo ? (await gh('GET', base + '/contents/' + LOGO_FILE, null, [404])).data : null;
    const logoSha = (pic && pic.sha) || '';
    const { info, load } = await baseApp();
    const had = JSON.parse((await readFile(repo, APP_DIR + '/app.json')) || 'null');
    if (had && had.base === info.sha256 && had.name === name && had.site === site && had.logo === logoSha) return;
    if (!window.SosCommunityApp) {
      await new Promise((ok, no) => { const s = document.createElement('script'); s.src = './community-app.js?v=20270101i'; s.onload = ok; s.onerror = no; document.head.append(s); });
    }
    const saved = await appKey(group.networkTag);
    const made = await window.SosCommunityApp.make({
      base: await load(), name, tag: group.networkTag, url: site, logo: pic && pic.content ? 'data:image/png;base64,' + pic.content.replace(/\s/g, '') : '', key: saved.key,
    });
    const json = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o, null, 2) + '\n')));
    // First the key, so there is never an app whose key was lost.
    if (!saved.key) await gh('PUT', saved.path + '/contents/' + saved.file, { message: 'Signing key', content: json(made.key) });
    const file = (name.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'community') + '-' + info.version + '.apk';
    const app = {
      version: info.version, versionCode: info.versionCode, file, package: made.pkg, sha256: await window.SosCommunityApp.sha256(made.apk),
      name, site, logo: logoSha, base: info.sha256,
    };
    const blob = (await gh('POST', base + '/git/blobs', { content: window.SosCommunityApp.toB64(made.apk), encoding: 'base64' })).data.sha;
    const head = (await gh('GET', base + '/git/ref/heads/' + branch)).data.object.sha;
    const root = (await gh('GET', base + '/git/commits/' + head)).data.tree.sha;
    const list = (await gh('GET', base + '/git/trees/' + root)).data.tree;
    const dir = list.find((t) => t.path === APP_DIR && t.type === 'tree');
    const old = dir ? (await gh('GET', base + '/git/trees/' + dir.sha)).data.tree.filter((t) => /\.apk$/.test(t.path) && t.path !== file) : [];
    const tree = [
      { path: APP_DIR + '/' + file, mode: '100644', type: 'blob', sha: blob },
      { path: APP_DIR + '/app.json', mode: '100644', type: 'blob', content: JSON.stringify(app, null, 2) + '\n' },
      ...old.map((t) => ({ path: APP_DIR + '/' + t.path, mode: '100644', type: 'blob', sha: null })),
    ];
    const next = (await gh('POST', base + '/git/trees', { base_tree: root, tree })).data.sha;
    const commit = (await gh('POST', base + '/git/commits', { message: 'Android app ' + info.version, tree: next, parents: [head] })).data.sha;
    if (still()) await gh('PATCH', base + '/git/refs/heads/' + branch, { sha: commit });
  }

  /** The site must go up even when its app could not be made; the next update tries again. */
  async function stepApp(site, branch) {
    let waiting = true;
    try {
      await Promise.race([makeApp(site, branch, () => waiting), sleep(APP_WAIT_MS).then(() => { throw new Error('too slow'); })]);
    } catch (e) {
      console.warn('[COMMUNITY-APP] not made:', (e && e.message) || e);
    } finally {
      waiting = false;
    }
  }

  async function stepPages() {
    await gh('POST', '/repos/' + login + '/' + repo + '/pages', { source: { branch: 'main', path: '/' } }, [409]);
  }

  async function stepLive() {
    const state = await waitFor(async () => {
      const r = await gh('GET', '/repos/' + login + '/' + repo + '/pages/builds/latest', null, [404]);
      const s = r.data && r.data.status;
      return s === 'built' || s === 'errored' ? s : null;
    }, 12);
    if (state === 'errored') throw new Stop('GitHub לא הצליח להעלות את האתר. לחץ "נסה שוב"');
    return state === 'built';
  }

  function finish(url, ready) {
    $('doneTitle').textContent = ready ? 'הקהילה באוויר' : 'הקהילה הוקמה, והאתר יעלה בדקות הקרובות';
    $('siteUrl').textContent = url;
    $('siteUrl').href = url;
    // The new site opens on the sign-in window, in the language that was chosen here.
    const enter = new URL(url);
    enter.searchParams.set('owner', '1');
    $('siteOpen').href = window.SosLang ? window.SosLang.carry(enter.href) : enter.href;
    $('copyKeyAgain').hidden = !secretText;
    say('');
    show('stepDone');
  }

  async function run() {
    show('stepRun');
    $('retry').hidden = true;
    say('');
    runMeter.reset();
    keepAwake(true);
    // Without the key: enough to finish the same group if the page is closed in the middle.
    store.set('localStorage', RESUME_KEY, { config, logo, at: Date.now() });
    ['runCopy', 'runConfig', 'runPages', 'runLive'].forEach((id) => mark(id, ''));
    let now = '';
    try {
      now = 'runCopy'; mark(now, 'run'); runMeter.step(2, 35, 'שלב 1 מתוך 4', 20); await stepCopy(); mark(now, 'done');
      now = 'runConfig'; mark(now, 'run'); runMeter.step(35, 45, 'שלב 2 מתוך 4', 25); await stepConfig(); await stepApp(siteFor(repo), 'main'); mark(now, 'done');
      store.set('localStorage', RESUME_KEY, { config, logo, at: Date.now() });
      now = 'runPages'; mark(now, 'run'); runMeter.step(45, 50, 'שלב 3 מתוך 4', 3); await stepPages(); mark(now, 'done');
      now = 'runLive'; mark(now, 'run'); runMeter.step(50, 97, 'שלב 4 מתוך 4', 60); const ready = await stepLive(); mark(now, 'done');
      const url = siteFor(repo);
      const grant = store.get('localStorage', GRANT_KEY) || {};
      store.set('localStorage', OPENED_KEY, {
        requestId: grant.requestId || '', name: config.name, networkTag: config.networkTag, adminPubkey: config.adminPubkey, url, at: Date.now(),
      });
      store.del('localStorage', GRANT_KEY);
      store.del('localStorage', RESUME_KEY);
      revokeToken();
      runMeter.done();
      finish(url, ready);
    } catch (e) {
      mark(now, 'fail');
      runMeter.stop('נעצר');
      $('retry').hidden = false;
      say(e instanceof Stop ? e.message : 'משהו השתבש. לחץ "נסה שוב"');
    } finally {
      keepAwake(false);
    }
  }

  async function createOnTestServer() {
    const { logo: _unused, ...plain } = config;
    const res = await fetch(TEST_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(plain),
    }).catch(() => null);
    if (!res || !res.ok) {
      say('יצירת הקהילה נכשלה. ודא שחלון השרת פתוח ונסה שוב');
      $('create').disabled = false;
      return;
    }
    finish(new URL('./videos.html', location.href).href, true);
  }

  $('create').addEventListener('click', () => {
    $('create').disabled = true;
    if (change) keyWasSaved();
    else if (testServer) createOnTestServer();
    else run();
  });
  $('retry').addEventListener('click', run);

  // ---------------------------------------------------------------- עדכון קבוצה קיימת

  const UPDATE_TARGET = /^([\w-]{1,39})\/([\w.-]{1,100})$/;

  /** The first letter, when a group has no logo of its own. */
  function monogram(name) {
    const letter = (Array.from(name)[0] || '•').toUpperCase().replace(/[&<>]/g, '');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#2d88ff"/><text x="64" y="68" fill="#fff" font-family="Rubik,Assistant,Arial,sans-serif" font-size="70" font-weight="700" text-anchor="middle" dominant-baseline="middle">' + letter + '</text></svg>');
  }

  /** The update belongs to the group, so its screens carry the group's name and logo. */
  async function dressUpdate(owner, name) {
    const file = async (path) => {
      const res = await fetch(API + '/repos/' + owner + '/' + name + '/contents/' + path, { cache: 'no-store' }).catch(() => null);
      const data = res && res.ok ? await res.json().catch(() => null) : null;
      return data && data.content ? String(data.content).replace(/\s/g, '') : '';
    };
    const raw = await file(CONFIG_FILE);
    if (raw) {
      const text = new TextDecoder().decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)));
      let g = null;
      try { g = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (_e) {}
      const title = g ? cleanName(g.name) : '';
      if (title) {
        $('updateName').textContent = (/^[\u0590-\u05ff]/.test(title) || document.documentElement.lang !== 'he' ? '' : '-') + title;
        $('updatingName').textContent = title;
        $('brandLogo').src = monogram(title);
      }
      const pic = g && g.logo ? await file(LOGO_FILE) : '';
      if (pic) $('brandLogo').src = 'data:image/png;base64,' + pic;
    }
  }

  function askUpdate(target) {
    const m = UPDATE_TARGET.exec(target || '');
    $('pageTitle').textContent = 'עדכון גרסה';
    document.title = 'עדכון גרסה · SOS';
    if (!m) {
      $('blockedText').textContent = 'הקישור לעדכון לא תקין. פתח שוב את האתר של הקהילה ולחץ על "עדכן את הקהילה".';
      return show('stepBlocked');
    }
    login = m[1];
    $('updateSite').textContent = siteFor(m[2]).replace(/^https:\/\//, '').replace(/\/$/, '');
    $('updateOwner').textContent = m[1];
    $('updateStart').disabled = false;
    $('updateStart').onclick = async () => {
      $('updateStart').disabled = true;
      if (!(await connectGitHub({ update: target }, m[1]))) $('updateStart').disabled = false;
    };
    show('stepUpdateStart');
    offerBrowser();
    dressUpdate(m[1], m[2]).catch(() => {});
  }

  async function runUpdate() {
    show('stepUpdating');
    $('updateRetry').hidden = true;
    say('');
    upMeter.reset();
    keepAwake(true);
    ['upCheck', 'upMerge', 'upLive'].forEach((id) => mark(id, ''));
    const base = '/repos/' + login + '/' + repo;
    let now = '';
    try {
      now = 'upCheck'; mark(now, 'run'); upMeter.step(2, 12, 'שלב 1 מתוך 3', 3);
      const info = await gh('GET', base, null, [404]);
      if (info.status === 404 || !isFork(info.data)) throw new Stop('המאגר ' + login + '/' + repo + ' הוא לא עותק של SOS, ולכן אי אפשר לעדכן אותו מכאן');
      if (!/networkTag/.test(await readConfig(repo))) throw new Stop('לא מצאנו קהילה במאגר ' + login + '/' + repo);
      const branch = info.data.default_branch || 'main';
      const page = await gh('GET', base + '/pages', null, [404]);
      const site = page.data && /^https:\/\/[^\s"'<>]+$/.test(page.data.html_url || '') ? page.data.html_url : siteFor(repo);
      mark(now, 'done');

      now = 'upMerge'; mark(now, 'run'); upMeter.step(12, 30, 'שלב 2 מתוך 3', 25);
      const r = await gh('POST', base + '/merge-upstream', { branch }, [409, 422]);
      if (r.status !== 200) throw new Stop('באתר של הקהילה נעשו שינויים ידניים בקבצים, והם מתנגשים עם הגרסה החדשה. שום דבר לא השתנה, והקהילה ממשיכה לעבוד');
      const none = !!(r.data && r.data.merge_type === 'none');
      await stepApp(site.endsWith('/') ? site : site + '/', branch);
      mark(now, 'done');

      now = 'upLive'; mark(now, 'run'); upMeter.step(30, 97, 'שלב 3 מתוך 3', 60);
      const live = await waitForBuild(base, (await gh('GET', base + '/git/ref/heads/' + branch)).data.object.sha);
      mark(now, 'done');
      revokeToken();
      upMeter.done();
      const back = new URL(site);
      back.searchParams.set('updated', String(Date.now()));
      $('updatedBack').href = back.href;
      $('updatedTitle').textContent = none ? 'הקהילה כבר בגרסה האחרונה' : live ? 'הקהילה עודכנה' : 'העדכון נשמר, והאתר יעלה בדקות הקרובות';
      $('updatedText').textContent = live ? 'חוזרים לקהילה…' : '';
      show('stepUpdated');
      if (live) setTimeout(() => location.assign(back.href), 3000);
    } catch (e) {
      mark(now, 'fail');
      upMeter.stop('נעצר');
      document.body.classList.remove('busy');
      $('updateRetry').hidden = !token;
      say(e instanceof Stop ? e.message : 'משהו השתבש. לחץ "נסה שוב"');
    } finally {
      keepAwake(false);
    }
  }

  /** The site is live once GitHub built this exact commit. If no build started on its own, one is requested. */
  async function waitForBuild(base, sha) {
    const started = Date.now();
    let asked = false;
    const state = await waitFor(async () => {
      const r = await gh('GET', base + '/pages/builds/latest', null, [404]);
      const b = r.data || {};
      if (b.commit === sha && (b.status === 'built' || b.status === 'errored')) return b.status;
      if (!asked && b.commit !== sha && Date.now() - started > REQUEST_BUILD_MS) {
        asked = true;
        await gh('POST', base + '/pages/builds', null, [403, 404, 409, 422]);
      }
      return null;
    }, 12);
    if (state === 'errored') throw new Stop('GitHub לא הצליח להעלות את האתר. לחץ "נסה שוב"');
    return state === 'built';
  }

  $('update').addEventListener('click', () => {
    dressUpdate(login, repo).catch(() => {});
    runUpdate();
  });
  $('updateRetry').addEventListener('click', runUpdate);

  // ---------------------------------------------------------------- החלפת מפתח המנהל

  const PIN_SIGNER = '74c4bb0fb6b87b69cc2a95a80b4b5fa616cde3f917ef1894594606d30062edfa';
  const MAIN_TAG = 'israel-network';

  /** `target`: account/repository, or '' when the owner lost the key and came here without the dashboard. */
  function askNewKey(target) {
    const m = UPDATE_TARGET.exec(target || '');
    change = { target: m ? target : '' };
    $('pageTitle').textContent = 'מפתח המנהל';
    document.title = 'מפתח המנהל · SOS';
    $('pageSub').textContent = '';
    $('keyOwner').textContent = m ? m[1] : '';
    $('keyOwnerLine').hidden = !m;
    $('keyStart').disabled = false;
    $('keyStart').onclick = async () => {
      $('keyStart').disabled = true;
      if (!(await connectGitHub({ newkey: change.target, stolen: $('keyStolen').checked }, m ? m[1] : ''))) $('keyStart').disabled = false;
    };
    show('stepKeyStart');
    offerBrowser();
  }
  $('replaceKey').addEventListener('click', () => askNewKey(''));
  $('replaceKeyHere').addEventListener('click', () => askNewKey(login + '/' + repo));

  /** The public key that manages this copy now. The main community has no group file of its own. */
  async function currentAdmin() {
    if (change.main) {
      const text = new TextDecoder().decode(fromBase64((await gh('GET', '/repos/' + SOURCE + '/contents/config.js')).data.content));
      const keys = text.match(/'[0-9a-f]{64}'/g) || [];
      if (keys.length !== 1) throw new Stop('לא הצלחנו לקרוא את ההגדרות של האתר');
      return { adminPubkey: keys[0].slice(1, -1), networkTag: MAIN_TAG, name: 'SOS010' };
    }
    const text = await readConfig(repo);
    const g = /networkTag/.test(text) ? JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) : null;
    if (!g || !/^[0-9a-f]{64}$/.test(g.adminPubkey) || !/^sos-[a-z0-9-]{4,48}$/.test(g.networkTag)) throw new Stop('לא מצאנו קהילה במאגר ' + login + '/' + repo);
    return g;
  }

  async function backToKey(params, flow) {
    askNewKey(flow.newkey);
    $('keyStolen').checked = flow.stolen === true;
    if (!params.get('code')) return say('לא אישרת את החיבור ל-GitHub, ולכן המפתח לא הוחלף');
    $('keyStart').disabled = true;
    say('מתחבר ל-GitHub…', true);
    try {
      await exchangeCode(params.get('code'), flow.verifier);
      login = String((await gh('GET', '/user')).data.login || '');
      const m = UPDATE_TARGET.exec(flow.newkey);
      if (m && login.toLowerCase() !== m[1].toLowerCase()) {
        throw new Stop('התחברת ל-GitHub עם החשבון ' + login + ', אבל הקהילה שייכת לחשבון ' + m[1] + '. התנתק מ-GitHub, התחבר עם החשבון הנכון ונסה שוב');
      }
      change.main = login.toLowerCase() === String(HOSTING.sourceOwner).toLowerCase();
      if (change.main) repo = HOSTING.sourceRepo;
      else if (m) repo = m[2];
      else {
        const found = await findRepo();
        if (!found.exists) throw new Stop('לא מצאנו קהילה בחשבון ' + login);
        repo = found.name;
      }
      const g = await currentAdmin();
      const sk = NT.generateSecretKey();
      Object.assign(change, { stolen: flow.stolen === true, group: g, sk, admin: NT.getPublicKey(sk), memo: {} });
      secretText = NT.nip19.nsecEncode(sk);
      config = { name: cleanName(g.name) }; // for the file name and the text of the saved key
      $('keyGroupName').textContent = config.name;
      $('keyText').value = secretText;
      $('keySaved').checked = false;
      $('create').disabled = true;
      $('create').textContent = tr(change.main ? 'המשך' : 'החלפת המפתח');
      say('');
      show('stepKey');
    } catch (e) {
      revokeToken();
      say(e instanceof Stop ? e.message : 'החיבור ל-GitHub נכשל. נסה שוב');
      $('keyStart').disabled = false;
    }
  }

  function keyWasSaved() {
    if (!change.main) return runKeyChange();
    $('newRoot').value = change.admin;
    show('stepKeyPin');
    return waitForService();
  }

  const loadScript = (src) => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => no(new Error('script'));
    document.head.append(s);
  });
  let rules = null;
  /** The same files that check the signatures in every SOS site. */
  function loadRules() {
    if (!rules) {
      rules = (async () => {
        window.SOS_ACCESS_CONTROL_V2 = true;
        // This page belongs to no community, so every community is read as "another one".
        window.NostrApp.NETWORK_TAG = 'sos-key-change';
        for (const f of ['nostr-event-integrity.js', 'group-control-state.js', 'membership-state.js', 'admin-key-change.js']) await loadScript('./' + f + '?v=20270101i');
      })();
      rules.catch(() => { rules = null; });
    }
    return rules;
  }

  const pinProblem = () => {
    const a = $('newPin').value;
    if (!/^[0-9]{6}$/.test(a)) return a ? 'יש להזין 6 ספרות' : ' ';
    const step = Number(a[1]) - Number(a[0]);
    if (Array.from(a).every((c, i) => !i || Number(c) - Number(a[i - 1]) === step) && Math.abs(step) < 2) return 'הקוד פשוט מדי. בחרו קוד אחר';
    return $('newPin2').value && $('newPin2').value !== a ? 'הקודים אינם זהים' : $('newPin2').value ? '' : ' ';
  };
  function checkPin() {
    const bad = pinProblem();
    $('pinNote').textContent = bad.trim();
    $('pinNote').hidden = !bad.trim();
    $('pinGo').disabled = !!bad || !change.serviceReady;
  }
  ['newPin', 'newPin2'].forEach((id) => $(id).addEventListener('input', checkPin));
  $('copyRoot').addEventListener('click', () => copy(change.admin, $('newRoot')));
  $('pinGo').addEventListener('click', () => {
    change.pin = $('newPin').value;
    $('newPin').value = $('newPin2').value = '';
    runKeyChange();
  });

  /** The PIN service must know the new key before anything is signed with it. */
  async function waitForService() {
    say('מחכים לשינוי ב-Cloudflare…', true);
    await loadRules();
    while (!$('stepKeyPin').hidden && !change.serviceReady) {
      const h = await window.SosAdminKeyChange.health(window.NostrApp.FIRST_GROUP_ADMISSION_URL);
      if (h && String(h.rootPubkey).toLowerCase() === change.admin) {
        if (h.communityIndex !== 1) return say('צריך קודם לעדכן את הקוד של השירות ב-Cloudflare');
        change.serviceReady = true;
        say('Cloudflare מוכן', true);
        checkPin();
      } else await sleep(POLL_MS);
    }
    return undefined;
  }

  /** Writes the new public key in the site. `edit`: path -> new text, or null to leave the file as it is. */
  async function commitFiles(branch, message, paths, edit) {
    const base = '/repos/' + login + '/' + repo;
    const head = (await gh('GET', base + '/git/ref/heads/' + branch)).data.object.sha;
    const root = (await gh('GET', base + '/git/commits/' + head)).data.tree.sha;
    const tree = [];
    for (const path of paths((await gh('GET', base + '/git/trees/' + root)).data.tree.map((t) => t.path))) {
      const file = (await gh('GET', base + '/contents/' + path, null, [404])).data;
      let body = file && file.content;
      // A big file comes without its content.
      if (file && file.sha && !body) body = (await gh('GET', base + '/git/blobs/' + file.sha)).data.content;
      const text = body ? new TextDecoder().decode(fromBase64(body)) : '';
      const next = text && edit(path, text);
      if (next && next !== text) tree.push({ path, mode: '100644', type: 'blob', content: next });
    }
    if (!tree.length) return 0;
    const made = (await gh('POST', base + '/git/trees', { base_tree: root, tree })).data.sha;
    const commit = (await gh('POST', base + '/git/commits', { message, tree: made, parents: [head] })).data.sha;
    await gh('PATCH', base + '/git/refs/heads/' + branch, { sha: commit });
    return tree.length;
  }

  async function writeAdmin(branch) {
    const old = change.group.adminPubkey;
    if (!change.main) {
      const done = await commitFiles(branch, 'New admin key', () => [CONFIG_FILE], (_p, text) => text.split(old).join(change.admin));
      if (!done && (await readConfig(repo)).indexOf(change.admin) === -1) throw new Stop('לא הצלחנו לרשום את המפתח החדש באתר');
      return;
    }
    const v = 'k' + Date.now().toString(36);
    const stamp = new Date().toISOString();
    let version = '';
    await commitFiles(branch, 'New admin key', (all) => ['app-version.json', 'config.js', 'group-directory.js', 'admission-service/wrangler.toml'].concat(all.filter((p) => /\.html$/.test(p))), (path, text) => {
      if (path === 'app-version.json') {
        return text.replace(/("version": ")([\d.]*?)(\d+)(")/, (_m, a, b, c, d) => { version = b + (Number(c) + 1); return a + version + d; }).replace(/("buildTime": ")[^"]*/, (_m, a) => a + stamp);
      }
      if (!/\.html$/.test(path)) return text.split(old).join(change.admin);
      // A new address for the changed files, so no browser keeps the old key.
      const page = text.replace(/((?:\.\/|")(?:config|group-directory)\.js\?v=)[^&"]*/g, (_m, a) => a + v);
      return path === 'videos.html' && version ? page.replace(/(<meta name="sos-version" content=")[^"]*/, (_m, a) => a + version) : page;
    });
    if ((await currentAdmin()).adminPubkey !== change.admin) throw new Stop('לא הצלחנו לרשום את המפתח החדש באתר');
  }

  const KEY_ERRORS = {
    RELAYS: 'אין מספיק שרתים שעונים כרגע. שום דבר לא השתנה. נסה שוב בעוד כמה דקות',
    PUBLISH: 'השרתים לא קיבלו את כל הרשומות. לחץ "נסה שוב" וזה ימשיך מאותו מקום',
    CHECK: 'לא כל הרשומות הגיעו לשרתים. לחץ "נסה שוב" וזה ימשיך מאותו מקום',
    READ: 'לא הצלחנו לקרוא את הגדרות הקהילה מהשרתים. שום דבר לא השתנה. נסה שוב בעוד כמה דקות',
    PIN_WRONG: 'למפתח הזה כבר נקבע קוד אחר',
  };

  async function runKeyChange() {
    show('stepKeyRun');
    $('kcRetry').hidden = true;
    say('');
    kcMeter.reset();
    keepAwake(true);
    ['kcVersion', 'kcMove', 'kcSite', 'kcLive'].forEach((id) => mark(id, ''));
    const base = '/repos/' + login + '/' + repo;
    let now = '';
    try {
      now = 'kcVersion'; mark(now, 'run'); kcMeter.step(2, 10, 'שלב 1 מתוך 4', 10);
      const info = await gh('GET', base, null, [404]);
      if (info.status === 404 || (!change.main && !isFork(info.data))) throw new Stop('המאגר ' + login + '/' + repo + ' הוא לא עותק של SOS');
      const branch = info.data.default_branch || 'main';
      // The newest files know what to do with a key that was replaced.
      if (!change.main && (await gh('POST', base + '/merge-upstream', { branch }, [409, 422])).status !== 200) {
        throw new Stop('באתר של הקהילה נעשו שינויים ידניים בקבצים, והם מתנגשים עם הגרסה החדשה. שום דבר לא השתנה, והקהילה ממשיכה לעבוד');
      }
      const page = await gh('GET', base + '/pages', null, [404]);
      const url = page.data && /^https:\/\/[^\s"'<>]+$/.test(page.data.html_url || '') ? page.data.html_url : siteFor(repo);
      const site = url.endsWith('/') ? url : url + '/';
      let index;
      if (change.main && !change.index) {
        if (!(await window.SosCommunityIndex.load())) throw Object.assign(new Error('index'), { code: 'RELAYS' });
        change.index = window.NostrApp.GroupDirectory.parts();
      }
      if (change.main) index = change.index;
      mark(now, 'done');

      now = 'kcMove'; mark(now, 'run'); kcMeter.step(10, 12, 'שלב 2 מתוך 4', 30);
      await loadRules();
      const App = window.NostrApp;
      await window.SosAdminKeyChange.run({
        tag: change.group.networkTag, old: change.group.adminPubkey, stolen: change.stolen, sk: change.sk, relays: App.relayUrls.slice(), memo: change.memo, index,
        pin: change.main ? { url: App.FIRST_GROUP_ADMISSION_URL, signer: PIN_SIGNER, code: change.pin } : null,
        progress: (p) => kcMeter.step(10 + p * 50, 12 + p * 50, 'שלב 2 מתוך 4', 30),
      });
      mark(now, 'done');

      now = 'kcSite'; mark(now, 'run'); kcMeter.step(62, 70, 'שלב 3 מתוך 4', 10);
      await writeAdmin(branch);
      if (!change.main) await stepApp(site, branch);
      mark(now, 'done');

      now = 'kcLive'; mark(now, 'run'); kcMeter.step(70, 97, 'שלב 4 מתוך 4', 60);
      const live = await waitForBuild(base, (await gh('GET', base + '/git/ref/heads/' + branch)).data.object.sha);
      mark(now, 'done');
      revokeToken();
      kcMeter.done();
      change.sk.fill(0);
      $('kcTitle').textContent = live ? 'המפתח הוחלף' : 'המפתח הוחלף, והאתר יתעדכן בדקות הקרובות';
      $('kcServer').hidden = !change.memo.hasServer;
      const back = new URL(change.main ? 'https://' + location.host + '/videos.html' : site);
      back.searchParams.set('updated', String(Date.now()));
      $('kcOpen').href = back.href;
      show('stepKeyDone');
    } catch (e) {
      mark(now, 'fail');
      kcMeter.stop('נעצר');
      $('kcRetry').hidden = !token;
      console.warn('[KEY-CHANGE]', (e && (e.code || e.message)) || e);
      say(e instanceof Stop ? e.message : KEY_ERRORS[e && e.code] || 'משהו השתבש. לחץ "נסה שוב"');
    } finally {
      keepAwake(false);
    }
  }
  $('kcRetry').addEventListener('click', runKeyChange);
  $('kcCopy').addEventListener('click', () => copy(secretText, null, 'המפתח הועתק'));

  // ---------------------------------------------------------------- כניסה לדף

  async function backToUpdate(params, flow) {
    askUpdate(flow.update);
    const m = UPDATE_TARGET.exec(flow.update);
    if (!m) return;
    if (!params.get('code')) return say('לא אישרת את החיבור ל-GitHub, ולכן העדכון לא התחיל');
    $('updateStart').disabled = true;
    say('מתחבר ל-GitHub…', true);
    try {
      await exchangeCode(params.get('code'), flow.verifier);
      const who = String((await gh('GET', '/user')).data.login || '');
      if (who.toLowerCase() !== m[1].toLowerCase()) {
        throw new Stop('התחברת ל-GitHub עם החשבון ' + who + ', אבל הקהילה שייכת לחשבון ' + m[1] + '. התנתק מ-GitHub, התחבר עם החשבון הנכון ולחץ שוב "עדכן עכשיו"');
      }
      login = who;
      repo = m[2];
      await runUpdate();
    } catch (e) {
      revokeToken();
      say(e instanceof Stop ? e.message : 'החיבור ל-GitHub נכשל. נסה שוב');
      $('updateStart').disabled = false;
    }
  }

  async function backFromGitHub(params) {
    const flow = store.get('localStorage', FLOW_KEY);
    store.del('localStorage', FLOW_KEY);
    history.replaceState(null, '', location.pathname);
    if (!flow || !flow.state || params.get('state') !== flow.state || Date.now() - flow.at > 60 * 60000) {
      askName();
      return say('החיבור ל-GitHub לא הושלם. נסה שוב');
    }
    if (flow.update) return backToUpdate(params, flow);
    if ('newkey' in flow) return backToKey(params, flow);
    if (flow.resume) return backToResume(params, flow);
    $('groupName').value = flow.name;
    $('groupAbout').value = flow.about || '';
    if (flow.category) $('groupCategory').value = flow.category;
    $('connect').disabled = false;
    logo = flow.logo || '';
    if (logo) { $('logoPreview').src = logo; $('logoPreview').hidden = false; }
    if (!params.get('code')) {
      say('לא אישרת את החיבור ל-GitHub. בלי האישור אי אפשר להקים את האתר');
      return show('stepGithub');
    }
    show('stepGithub');
    $('connect').disabled = true;
    say('מתחבר ל-GitHub…', true);
    try {
      await exchangeCode(params.get('code'), flow.verifier);
      login = String((await gh('GET', '/user')).data.login || '');
      if (login.toLowerCase() === String(HOSTING.sourceOwner).toLowerCase()) {
        throw new Stop('החשבון ' + login + ' הוא החשבון הראשי של SOS. לקהילה חדשה צריך חשבון GitHub אחר. התנתק מ-GitHub, התחבר עם החשבון השני ונסה שוב');
      }
      const found = await findRepo();
      if (found.exists && /networkTag/.test(await readConfig(found.name))) {
        repo = found.name;
        $('existingSite').href = siteFor(repo);
        say('');
        return show('stepUpdate');
      }
      askKey(flow.name, flow);
    } catch (e) {
      revokeToken();
      show('stepGithub');
      $('connect').disabled = false;
      say(e instanceof Stop ? e.message : 'החיבור ל-GitHub נכשל. נסה שוב');
    }
  }

  // ---------------------------------------------------------------- המשך הקמה שנעצרה

  function unfinished() {
    const r = store.get('localStorage', RESUME_KEY);
    const c = r && r.config;
    if (!c || !/^[0-9a-f]{64}$/.test(c.adminPubkey) || !/^sos-[a-z0-9-]{4,48}$/.test(c.networkTag) || !cleanName(c.name) || Date.now() - r.at > RESUME_DAYS * 864e5) return null;
    return r;
  }

  function askResume(r) {
    $('resumeName').textContent = cleanName(r.config.name);
    show('stepResume');
  }

  $('resume').addEventListener('click', async () => {
    $('resume').disabled = true;
    if (!(await connectGitHub({ resume: true }))) $('resume').disabled = false;
  });
  $('restart').addEventListener('click', () => {
    store.del('localStorage', RESUME_KEY);
    askName();
  });

  async function backToResume(params, flow) {
    const r = unfinished();
    if (!r) return askName();
    askResume(r);
    if (!params.get('code')) return say('לא אישרת את החיבור ל-GitHub. בלי האישור אי אפשר להמשיך');
    $('resume').disabled = true;
    say('מתחבר ל-GitHub…', true);
    try {
      await exchangeCode(params.get('code'), flow.verifier);
      login = String((await gh('GET', '/user')).data.login || '');
      if (r.config.repo && r.config.repo.split('/')[0].toLowerCase() !== login.toLowerCase()) {
        throw new Stop('ההקמה התחילה בחשבון GitHub אחר: ' + r.config.repo.split('/')[0] + '. התחבר אליו ונסה שוב');
      }
      config = r.config;
      logo = r.logo || '';
      await run();
    } catch (e) {
      revokeToken();
      say(e instanceof Stop ? e.message : 'החיבור ל-GitHub נכשל. נסה שוב');
    } finally {
      $('resume').disabled = false;
    }
  }

  function start() {
    const params = new URLSearchParams(location.search);
    if (testServer) {
      return show('stepName');
    }
    if (!HOSTING.githubClientId || !/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(HOSTING.connectUrl || '')) {
      $('blockedText').textContent = 'פתיחת קהילות עדיין לא הופעלה. מנהל SOS צריך להשלים את החיבור החד-פעמי ל-GitHub.';
      return show('stepBlocked');
    }
    if (params.has('state')) return backFromGitHub(params);
    if (params.has('update')) return askUpdate(params.get('update'));
    if (params.has('newkey')) return askNewKey(params.get('newkey'));
    if (params.has('go')) takeGrant(params);
    const open = unfinished();
    if (open) {
      askResume(open);
      return offerBrowser();
    }
    const grant = store.get('localStorage', GRANT_KEY);
    if (params.get('name')) {
      $('groupName').value = cleanName(params.get('name'));
      history.replaceState(null, '', location.pathname);
    }
    offerBrowser();
    if (grant && grant.requestId) return askName();
    $('pageSub').textContent = 'ארבעה שלבים קצרים, ובסוף יש לך רשת עם קישור משלך.';
    show('stepIntro');
  }

  function askName() {
    const grant = store.get('localStorage', GRANT_KEY) || {};
    $('pageSub').textContent = '';
    if (grant.name) $('groupName').value = cleanName(grant.name);
    // The name was approved and is kept for this request.
    $('groupName').readOnly = !!(grant.requestId && grant.name);
    say('');
    show('stepName');
    checkName();
  }

  // Names that are in use, so a taken one is caught here and not after the site is up.
  if (window.SosCommunityIndex) window.SosCommunityIndex.load().then(() => { if (!$('stepName').hidden) checkName(); }).catch(() => {});

  fetch(TEST_ENDPOINT, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((info) => {
      if (info && info.test === true) {
        testServer = true;
        if (info.name) {
          $('existingName').textContent = info.name;
          $('existing').hidden = false;
        }
      }
      start();
    });

  // The name SOS010 in its brand colours, after the sentence was translated.
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.note, .wait').forEach((p) => {
      Array.from(p.childNodes).forEach((n) => {
        if (n.nodeType !== 3 || !n.data.includes('SOS010')) return;
        const at = n.splitText(n.data.indexOf('SOS010'));
        at.splitText(6);
        const name = document.createElement('span');
        name.className = 'sos010';
        name.dir = 'ltr';
        ['S', 'O', 'S', '010'].forEach((x, i) => { name.appendChild(document.createElement(i < 3 ? 'b' : 'i')).textContent = x; });
        at.replaceWith(name);
      });
    });
  });
})();
