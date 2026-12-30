/**
 * השרת של הקהילה: שרת הודעות וקבצים שרץ בחשבון Cloudflare של בעל הקהילה, לצד השרתים הציבוריים.
 * הכתובת שלו היא רשומה חתומה במפתח של המנהל הראשי. בלי רשומה כזאת שום דבר כאן לא פועל.
 * הוא תמיד נוסף לשרתים הציבוריים ולא מחליף אותם: אם הוא נופל, הקהילה ממשיכה כרגיל.
 */
(function initCommunityServer(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const KIND = 30078;
  const tag = () => String(App.NETWORK_TAG || '');
  const D_TAG = 'sos-server-v1:' + tag();
  const CACHE_KEY = 'sos_community_server_v1:' + tag();
  const admin = () => String((App.adminSourceKeys || [])[0] || '').toLowerCase();

  let current = { at: 0, url: '' };

  /** Only a plain https address, without a path. */
  function cleanUrl(v) {
    try {
      const u = new URL(String(v || ''));
      return u.protocol === 'https:' && !u.port && !u.username && !u.password && /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname) ? u.origin : '';
    } catch (_e) {
      return '';
    }
  }
  const relayOf = (url) => (url ? url.replace(/^https/, 'wss') : '');

  /** Adds the server beside the public ones for this visit. The saved list of public servers is not touched. */
  function use(url) {
    if (!Array.isArray(App.relayUrls)) return;
    const old = relayOf(current.url);
    const next = relayOf(url);
    if (old && old !== next) App.relayUrls = App.relayUrls.filter((u) => u !== old);
    if (next && App.relayUrls.indexOf(next) === -1) App.relayUrls.push(next);
  }

  /** `trusted`: the copy this browser checked and saved. */
  function accept(ev, trusted) {
    if (!ev || ev.kind !== KIND || !admin() || ev.pubkey !== admin() || !(ev.created_at > current.at)) return false;
    if (!(ev.tags || []).some((t) => t[0] === 'd' && t[1] === D_TAG)) return false;
    if (!trusted && !App.strictVerifyNostrEvent(ev)) return false;
    let url = '';
    try {
      url = cleanUrl(JSON.parse(ev.content).url);
    } catch (_e) {}
    use(url);
    const isNew = !!url && url !== current.url;
    current = { at: ev.created_at, url };
    // Posts whose file was not found before may be found on the new server.
    if (isNew && !trusted) window.dispatchEvent(new CustomEvent('sos-community-server'));
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(ev));
    } catch (_e) {}
    return true;
  }

  /** `url`: the server to connect, or '' to disconnect. Only the main admin of the community can sign this. */
  async function set(url) {
    const clean = cleanUrl(url);
    if ((url && !clean) || App.publicKey !== admin()) return { ok: false, code: 'UNAUTHORIZED' };
    const ev = await App.SosCryptoSigner.signP2pFile({
      kind: KIND,
      pubkey: App.publicKey,
      created_at: Math.max(Math.floor(Date.now() / 1000), current.at + 1),
      tags: [['d', D_TAG], ['t', 'sos-server']],
      content: JSON.stringify({ url: clean }),
    });
    const sent = await Promise.allSettled([].concat(App.pool.publish(App.relayUrls, ev)));
    if (!sent.some((r) => r.status === 'fulfilled')) return { ok: false, code: 'PUBLISH_FAILED' };
    return accept(ev) ? { ok: true } : { ok: false, code: 'PUBLISH_FAILED' };
  }

  const hashOf = (v) => (/^[0-9a-f]{64}$/i.test(String(v || '')) ? String(v).toLowerCase() : ((String(v || '').match(/^https:\/\/[^\s?#]+\/([0-9a-f]{64})(?:\.[a-z0-9]+)?(?:[?#]|$)/i) || [])[1] || '').toLowerCase());

  /** Where this file is on the community's server; `v` is its hash or any address that carries it. */
  function fileUrl(v) {
    const h = current.url ? hashOf(v) : '';
    return h ? current.url + '/' + h : '';
  }

  /** A post says that its files are also here, so other communities can find them as well. */
  function tagsFor(media) {
    const urls = media ? [media.url].concat(Array.isArray(media.album) ? media.album : []) : [];
    const seen = new Set();
    return urls.filter((u) => typeof u === 'string' && /^https:/.test(u)).map((u) => [hashOf(u), u]).filter(([h, u]) => {
      if (!h || seen.has(h) || !fileUrl(h) || u.indexOf(current.url) === 0) return false;
      seen.add(h);
      return true;
    }).slice(0, 12).map(([h, u]) => ['mirror', fileUrl(h), h, u]);
  }

  try {
    accept(JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null'), true);
  } catch (_e) {}

  App.CommunityServer = Object.freeze({ url: () => current.url, relay: () => relayOf(current.url), dTag: D_TAG, cleanUrl, accept, set, fileUrl, tagsFor });
})(window);
