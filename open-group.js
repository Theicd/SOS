/*
 * פתיחת קבוצה חדשה בשלושה שלבים: שם, מפתח, והקמה אוטומטית ב-GitHub של פותח הקבוצה.
 * open-group.html?update=<חשבון>/<מאגר> — עדכון קבוצה קיימת לגרסה האחרונה, באותו חיבור. לכאן שולחת הכרטיסייה באתר הקבוצה.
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

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cleanName = (v) => String(v || '').replace(/[<>"'`\\]/g, '').trim().slice(0, 40);
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  const say = (text) => { $('status').textContent = text || ''; };
  const show = (id) => {
    ['stepBlocked', 'stepName', 'stepKey', 'stepUpdate', 'stepUpdateStart', 'stepUpdating', 'stepUpdated', 'stepRun', 'stepDone'].forEach((s) => { $(s).hidden = s !== id; });
  };
  const store = {
    get(area, key) { try { return JSON.parse(window[area].getItem(key) || 'null'); } catch (_e) { return null; } },
    set(area, key, value) { try { window[area].setItem(key, JSON.stringify(value)); return true; } catch (_e) { return false; } },
    del(area, key) { try { window[area].removeItem(key); } catch (_e) {} },
  };

  class Stop extends Error {}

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

  $('groupName').addEventListener('input', () => { $('connect').disabled = !cleanName($('groupName').value); });
  $('logoFile').addEventListener('change', async () => {
    const file = $('logoFile').files[0];
    logo = '';
    $('logoPreview').hidden = true;
    say('');
    if (!file) return;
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
    if (!name) return;
    if (testServer) return askKey(name);
    $('connect').disabled = true;
    if (!(await connectGitHub({ name, logo }))) $('connect').disabled = false;
  });

  /** Leaves to GitHub and comes back to this page; `extra` is what to continue with. */
  async function connectGitHub(extra, account) {
    const verifier = hex(32);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const flow = Object.assign({ state: hex(16), verifier, at: Date.now() }, extra);
    if (!store.set('sessionStorage', FLOW_KEY, flow)) {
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
    const res = await fetch(API + path, {
      method,
      cache: 'no-store',
      headers: Object.assign(
        { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token },
        body ? { 'Content-Type': 'application/json' } : {}
      ),
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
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

  function askKey(name) {
    const sk = NT.generateSecretKey();
    config = { name, networkTag: 'sos-' + hex(8), adminPubkey: NT.getPublicKey(sk), admissionUrl: '' };
    if (logo) config.logo = './' + LOGO_FILE;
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
    a.href = URL.createObjectURL(new Blob(['מפתח המנהל של הקבוצה: ' + config.name + '\n' + secretText + '\n'], { type: 'text/plain;charset=utf-8' }));
    a.download = 'SOS-group-admin-key.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  async function copy(text, field) {
    try {
      await navigator.clipboard.writeText(text);
      say('הועתק');
    } catch (_e) {
      if (field) field.select();
      say('ההעתקה נחסמה. סמן את הטקסט והעתק ידנית');
    }
  }
  $('copyKey').addEventListener('click', () => copy(secretText, $('keyText')));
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
    if (/networkTag/.test(current)) throw new Stop('בחשבון הזה כבר יש קבוצה. רענן את הדף כדי לעדכן אותה');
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
    $('doneTitle').textContent = ready ? 'הקבוצה מוכנה 🎉' : 'הקבוצה הוקמה, והאתר יעלה בדקות הקרובות';
    $('siteUrl').textContent = url;
    $('siteUrl').href = url;
    $('siteOpen').href = url;
    say('');
    show('stepDone');
  }

  async function run() {
    show('stepRun');
    $('retry').hidden = true;
    say('');
    ['runCopy', 'runConfig', 'runPages', 'runLive'].forEach((id) => mark(id, ''));
    let now = '';
    try {
      now = 'runCopy'; mark(now, 'run'); await stepCopy(); mark(now, 'done');
      now = 'runConfig'; mark(now, 'run'); await stepConfig(); mark(now, 'done');
      now = 'runPages'; mark(now, 'run'); await stepPages(); mark(now, 'done');
      now = 'runLive'; mark(now, 'run'); const ready = await stepLive(); mark(now, 'done');
      const url = siteFor(repo);
      const grant = store.get('localStorage', GRANT_KEY) || {};
      store.set('localStorage', OPENED_KEY, {
        requestId: grant.requestId || '', name: config.name, networkTag: config.networkTag, adminPubkey: config.adminPubkey, url, at: Date.now(),
      });
      store.del('localStorage', GRANT_KEY);
      revokeToken();
      finish(url, ready);
    } catch (e) {
      mark(now, 'fail');
      $('retry').hidden = false;
      say(e instanceof Stop ? e.message : 'משהו השתבש. לחץ "נסה שוב"');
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
      say('יצירת הקבוצה נכשלה. ודא שחלון השרת פתוח ונסה שוב');
      $('create').disabled = false;
      return;
    }
    finish(new URL('./videos.html', location.href).href, true);
  }

  $('create').addEventListener('click', () => {
    $('create').disabled = true;
    if (testServer) createOnTestServer();
    else run();
  });
  $('retry').addEventListener('click', run);

  // ---------------------------------------------------------------- עדכון קבוצה קיימת

  const UPDATE_TARGET = /^([\w-]{1,39})\/([\w.-]{1,100})$/;

  function askUpdate(target) {
    const m = UPDATE_TARGET.exec(target || '');
    $('pageTitle').textContent = 'עדכון גרסה';
    document.title = 'עדכון גרסה · SOS';
    if (!m) {
      $('blockedText').textContent = 'הקישור לעדכון לא תקין. פתח שוב את האתר של הקבוצה ולחץ על "עדכן את הקבוצה".';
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
  }

  async function runUpdate() {
    show('stepUpdating');
    $('updateRetry').hidden = true;
    say('');
    ['upCheck', 'upMerge', 'upLive'].forEach((id) => mark(id, ''));
    const base = '/repos/' + login + '/' + repo;
    let now = '';
    try {
      now = 'upCheck'; mark(now, 'run');
      const info = await gh('GET', base, null, [404]);
      if (info.status === 404 || !isFork(info.data)) throw new Stop('המאגר ' + login + '/' + repo + ' הוא לא עותק של SOS, ולכן אי אפשר לעדכן אותו מכאן');
      if (!/networkTag/.test(await readConfig(repo))) throw new Stop('לא מצאנו קבוצה במאגר ' + login + '/' + repo);
      const branch = info.data.default_branch || 'main';
      const page = await gh('GET', base + '/pages', null, [404]);
      const site = page.data && /^https:\/\/[^\s"'<>]+$/.test(page.data.html_url || '') ? page.data.html_url : siteFor(repo);
      mark(now, 'done');

      now = 'upMerge'; mark(now, 'run');
      const r = await gh('POST', base + '/merge-upstream', { branch }, [409, 422]);
      if (r.status !== 200) throw new Stop('באתר של הקבוצה נעשו שינויים ידניים בקבצים, והם מתנגשים עם הגרסה החדשה. שום דבר לא השתנה, והקבוצה ממשיכה לעבוד');
      const none = !!(r.data && r.data.merge_type === 'none');
      mark(now, 'done');

      now = 'upLive'; mark(now, 'run');
      const live = await waitForBuild(base, (await gh('GET', base + '/git/ref/heads/' + branch)).data.object.sha);
      mark(now, 'done');
      revokeToken();
      const back = new URL(site);
      back.searchParams.set('updated', String(Date.now()));
      $('updatedBack').href = back.href;
      $('updatedTitle').textContent = none ? 'הקבוצה כבר בגרסה האחרונה' : live ? 'הקבוצה עודכנה 🎉' : 'העדכון נשמר, והאתר יעלה בדקות הקרובות';
      $('updatedText').textContent = live ? 'חוזרים לקבוצה…' : '';
      show('stepUpdated');
      if (live) setTimeout(() => location.assign(back.href), 3000);
    } catch (e) {
      mark(now, 'fail');
      $('updateRetry').hidden = !token;
      say(e instanceof Stop ? e.message : 'משהו השתבש. לחץ "נסה שוב"');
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

  $('update').addEventListener('click', runUpdate);
  $('updateRetry').addEventListener('click', runUpdate);

  // ---------------------------------------------------------------- כניסה לדף

  async function backToUpdate(params, flow) {
    askUpdate(flow.update);
    const m = UPDATE_TARGET.exec(flow.update);
    if (!m) return;
    if (!params.get('code')) return say('לא אישרת את החיבור ל-GitHub, ולכן העדכון לא התחיל');
    $('updateStart').disabled = true;
    say('מתחבר ל-GitHub…');
    try {
      await exchangeCode(params.get('code'), flow.verifier);
      const who = String((await gh('GET', '/user')).data.login || '');
      if (who.toLowerCase() !== m[1].toLowerCase()) {
        throw new Stop('התחברת ל-GitHub עם החשבון ' + who + ', אבל הקבוצה שייכת לחשבון ' + m[1] + '. התנתק מ-GitHub, התחבר עם החשבון הנכון ולחץ שוב "עדכן עכשיו"');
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
    const flow = store.get('sessionStorage', FLOW_KEY);
    store.del('sessionStorage', FLOW_KEY);
    history.replaceState(null, '', location.pathname);
    if (!flow || !flow.state || params.get('state') !== flow.state || Date.now() - flow.at > 60 * 60000) {
      say('החיבור ל-GitHub לא הושלם. נסה שוב');
      return show('stepName');
    }
    if (flow.update) return backToUpdate(params, flow);
    $('groupName').value = flow.name;
    $('connect').disabled = false;
    logo = flow.logo || '';
    if (logo) { $('logoPreview').src = logo; $('logoPreview').hidden = false; }
    if (!params.get('code')) {
      say('לא אישרת את החיבור ל-GitHub. בלי האישור אי אפשר להקים את האתר');
      return show('stepName');
    }
    say('מתחבר ל-GitHub…');
    try {
      await exchangeCode(params.get('code'), flow.verifier);
      login = String((await gh('GET', '/user')).data.login || '');
      if (login.toLowerCase() === String(HOSTING.sourceOwner).toLowerCase()) {
        throw new Stop('החשבון ' + login + ' הוא החשבון הראשי של SOS. לקבוצה חדשה צריך חשבון GitHub אחר. התנתק מ-GitHub, התחבר עם החשבון השני ונסה שוב');
      }
      const found = await findRepo();
      if (found.exists && /networkTag/.test(await readConfig(found.name))) {
        repo = found.name;
        $('existingSite').href = siteFor(repo);
        say('');
        return show('stepUpdate');
      }
      askKey(flow.name);
    } catch (e) {
      revokeToken();
      say(e instanceof Stop ? e.message : 'החיבור ל-GitHub נכשל. נסה שוב');
      show('stepName');
    }
  }

  function start() {
    const params = new URLSearchParams(location.search);
    if (testServer) {
      $('githubIntro').hidden = true;
      return show('stepName');
    }
    if (!HOSTING.githubClientId || !/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(HOSTING.connectUrl || '')) {
      $('blockedText').textContent = 'פתיחת קבוצות עדיין לא הופעלה. מנהל SOS צריך להשלים את החיבור החד-פעמי ל-GitHub.';
      return show('stepBlocked');
    }
    if (params.has('state')) return backFromGitHub(params);
    if (params.has('update')) return askUpdate(params.get('update'));
    if (!store.get('localStorage', GRANT_KEY)) {
      $('blockedText').textContent = 'קודם שולחים בקשה: היכנס ל-SOS, לחץ על תמונת הפרופיל ובחר "פתיחת קבוצה משלך". אחרי שמנהל SOS יאשר, תוכל להמשיך לכאן.';
      return show('stepBlocked');
    }
    $('connect').textContent = 'המשך עם GitHub';
    const grant = store.get('localStorage', GRANT_KEY);
    if (grant.name) { $('groupName').value = cleanName(grant.name); $('connect').disabled = false; }
    show('stepName');
  }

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
})();
