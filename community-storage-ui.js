/**
 * לשונית "אחסון" בלוח הבקרה, רק לבעל הקהילה: איפה האתר שמור, אילו שרתים משמשים את הקהילה ומי מהם עונה,
 * והשרת של הקהילה עצמה ב-Cloudflare (community-server.js). החיבור עצמו נעשה ב-connect-server.html.
 */
(function initCommunityStorageUi(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const HOSTING = window.SOS_GROUP_HOSTING || {};
  const GROUP = globalThis.SOS_GROUP;
  const NONCE_KEY = 'sos_connect_server_nonce_v1';
  const NONCE_AGE = 60 * 60 * 1000;
  const FILE_SERVERS = ['https://blossom.band', 'https://blossom.nostr.build', 'https://blossom.primal.net'];
  const CS = () => App.CommunityServer;
  const owner = () => String((App.adminSourceKeys || [])[0] || '').toLowerCase();

  let tools = null;
  let root = null;
  let shown = 0;
  let info = null; // what the community's server says about itself; false = it does not answer
  const alive = new Map(); // file server -> does it answer

  const enabled = () => !!CS() && App.guestMode !== true && !!App.publicKey && App.publicKey === owner();
  const canConnect = () => !!(HOSTING.cloudflareClientId && HOSTING.cloudflareUrl && HOSTING.connectPage);
  const host = (u) => String(u).replace(/^\w+:\/\//, '').replace(/\/$/, '');
  const read = (k) => { try { return JSON.parse(window.localStorage.getItem(k) || 'null'); } catch (_e) { return null; } };
  const size = (b) => (b >= 1e9 ? (b / 1073741824).toFixed(1) + 'GB' : Math.max(b ? 1 : 0, Math.round(b / 1048576)) + 'MB');

  /** What came back from the installation page: {url, s}. It is used once and only if this browser asked for it. */
  let pending = null;
  (function takeAnswer() {
    const m = /^#sos-server=([^&]+)&s=([0-9a-f]{32})$/.exec(window.location.hash);
    if (!m) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const asked = read(NONCE_KEY);
    let url = '';
    try { url = decodeURIComponent(m[1]); } catch (_e) {}
    if (!asked || asked.s !== m[2] || Date.now() - asked.at > NONCE_AGE || !CS() || !CS().cleanUrl(url)) return;
    pending = CS().cleanUrl(url);
    // The dashboard opens by itself when the admin is recognised.
    let tries = 0;
    const timer = setInterval(() => {
      const ui = App.GroupAdminProductUi;
      if (enabled() && ui && App.FirstGroupAdmin && App.pool) {
        clearInterval(timer);
        setTimeout(() => { if (pending) ui.open('storage'); }, 1500);
      } else if ((tries += 1) > 120) clearInterval(timer);
    }, 1000);
  })();

  function goConnect() {
    const s = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    try { window.localStorage.setItem(NONCE_KEY, JSON.stringify({ s, at: Date.now() })); } catch (_e) {}
    const FF = App.FeatureFlags;
    const signer = FF && FF.isAdmin2faEnforced && FF.isAdmin2faEnforced() ? String(FF.admin2faSignerPubkey() || '') : '';
    const brand = window.SosGroupBrand && window.SosGroupBrand.name;
    const q = new URLSearchParams({ for: App.NETWORK_TAG, admin: owner(), name: String((typeof brand === 'function' ? brand() : brand) || (GROUP && GROUP.name) || ''), back: window.location.origin + window.location.pathname, s });
    if (signer) q.set('signer', signer);
    window.location.assign(HOSTING.connectPage + '?' + q);
  }

  async function ask(url) {
    try {
      const res = await fetch(url + '/info', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
      const i = res.ok ? await res.json() : null;
      return i && i.sos === 1 && i.tag === App.NETWORK_TAG && i.admin === owner() ? i : false;
    } catch (_e) {
      return false;
    }
  }

  async function confirmPending() {
    const url = pending;
    pending = null;
    try { window.localStorage.removeItem(NONCE_KEY); } catch (_e) {}
    if (url === CS().url()) return; // only the code of the same server was updated
    await tools.run('חיבור השרת', async () => ((await ask(url)) ? CS().set(url) : { ok: false, code: 'SERVER_NO_ANSWER' }), 'השרת מוכן. לחבר אותו לקהילה?');
  }

  // ---------------------------------------------------------------- the page

  const chip = (ok) => (ok === true ? '<span class="gap-chip" data-status="ACTIVE">עונה</span>' : ok === false ? '<span class="gap-chip" data-status="BLOCKED">לא עונה</span>' : '<span class="gap-chip">בודקים…</span>');
  const row = (name, end, href) => {
    const e = tools.escapeHtml;
    return '<div class="gap-item"><div class="gap-user-main"><span class="gap-host" dir="ltr">' + (href ? '<a href="' + e(href) + '" target="_blank" rel="noopener">' + e(name) + '</a>' : e(name)) + '</span></div>' + (end || '') + '</div>';
  };
  const list = (title, rows) => '<h3 class="gap-cat">' + title + '</h3><div class="gap-list">' + rows.join('') + '</div>';
  const meter = (label, x) => {
    const part = Math.min(100, Math.round((x.bytes / x.room) * 100));
    return '<div class="gap-use"><span>' + label + '</span><span dir="ltr">' + size(x.bytes) + ' / ' + size(x.room) + '</span><i role="img" aria-label="' + part + '%"><b style="width:' + part + '%"></b></i></div>';
  };

  function ownHtml() {
    const url = CS().url();
    if (!url) {
      if (!canConnect()) return '';
      return '<section class="gap-section" id="sosGapServer"><h3>שרת משלכם</h3><p class="gap-note">5GB להודעות ולקבצים של הקהילה, בחשבון Cloudflare חינמי שלכם. השרתים הציבוריים ממשיכים לעבוד לצידו.</p>' +
        '<div class="gap-actions"><button type="button" class="gap-btn primary" data-act-storage="connect">חבר ל-Cloudflare</button></div></section>';
    }
    const newer = info && canConnect() && String(info.v) !== String(HOSTING.communityServerVersion);
    return '<section class="gap-section" id="sosGapServer"><h3>שרת משלכם</h3><div class="gap-line-row"><span class="gap-host" dir="ltr">' + tools.escapeHtml(host(url)) + '</span>' + chip(info === null ? null : !!info) + '</div>' +
      (info ? meter('הודעות', info.records) + meter('קבצים', info.files) + (info.ready ? '' : '<p class="gap-note">מעתיק את מה שכבר פורסם בקהילה…</p>') : '') +
      '<div class="gap-actions">' + (newer ? '<button type="button" class="gap-btn primary" data-act-storage="connect">עדכון השרת</button>' : '') +
      '<button type="button" class="gap-btn quiet" data-act-storage="disconnect">ניתוק</button></div></section>';
  }

  const repoOf = () => (GROUP ? (App.GroupUpdate ? App.GroupUpdate.target() : GROUP.repo) : HOSTING.sourceOwner + '/' + HOSTING.sourceRepo);

  function draw() {
    if (!root || !root.isConnected) return;
    const repo = repoOf();
    const own = CS().relay();
    const open = App.connectedRelays ? App.connectedRelays(App.relayUrls) : [];
    const settled = Date.now() - shown > 6000;
    root.innerHTML =
      list('האתר', [row(host(window.location.origin)), ...(repo ? [row('github.com/' + repo, '', 'https://github.com/' + repo)] : [])]) +
      (repo ? '<section class="gap-section" id="sosGapKey"><h3>מפתח המנהל</h3><div class="gap-actions"><button type="button" class="gap-btn quiet" data-act-storage="key">החלפת מפתח המנהל</button></div></section>' : '') +
      list('שרתי הודעות', (App.relayUrls || []).filter((u) => u !== own).map((u) => row(host(u), chip(open.indexOf(u) !== -1 ? true : settled ? false : null)))) +
      list('שרתי קבצים', FILE_SERVERS.map((u) => row(host(u), chip(alive.has(u) ? alive.get(u) : null)))) +
      ownHtml();
  }

  async function onClick(ev) {
    const b = ev.target.closest('[data-act-storage]');
    if (!b) return undefined;
    if (b.dataset.actStorage === 'connect') return goConnect();
    if (b.dataset.actStorage === 'key') {
      const url = new URL('./open-group.html', HOSTING.connectPage);
      url.searchParams.set('newkey', repoOf());
      return window.location.assign(window.SosLang ? window.SosLang.carry(url.href) : url.href);
    }
    return tools.run('ניתוק השרת', () => CS().set(''), 'לנתק את השרת? הקהילה תמשיך לעבוד עם השרתים הציבוריים. השרת עצמו יישאר בחשבון Cloudflare שלכם.');
  }

  function render(body, helpers) {
    tools = helpers;
    body.innerHTML = '<div id="sosGapStorage"></div>';
    root = body.firstElementChild;
    root.addEventListener('click', onClick);
    shown = Date.now();
    draw();
    FILE_SERVERS.forEach((u) => fetch(u, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(10000) }).then(() => true, () => false).then((ok) => { alive.set(u, ok); draw(); }));
    if (CS().url()) ask(CS().url()).then((i) => { info = i; draw(); });
    else info = null;
    if (App.reconnectRelays) App.reconnectRelays(App.relayUrls);
    setTimeout(draw, 2500);
    setTimeout(draw, 7000);
    if (pending) confirmPending();
  }

  App.CommunityStorageUi = Object.freeze({ enabled, render });
})(window);
