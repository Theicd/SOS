/**
 * רשימת הקבוצות של SOS: מי הן, מה הכתובת שלהן ומה תג הרשת שלהן.
 * בזכותה SO CALL מחפש ומתכתב עם משתמשים מכל הקבוצות, בלי שרת ובלי שמישהו יעדכן קבצים.
 *
 * הרשימה חתומה במפתח הראשי של SOS010 ומתפרסמת לבד כשקבוצה שאושרה נפתחת. כל אתר מאמת את החתימה
 * לפני שימוש. ההרשאות, החברים והפיד של כל קבוצה נשארים שלה בלבד.
 */
(function initGroupDirectory(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const ROOT = 'ede1e7fabb758aca75ae548680a206a234c6d6b257834b111d284c3692e67601';
  const KIND = 30078;
  const D_TAG = 'sos-groups-v1';
  const CACHE_KEY = 'sos_groups_v1';
  const PEERS_KEY = 'sos_peer_groups_v1';
  const MAX_GROUPS = 200;
  const MAX_PEERS = 500;
  const FRESH_MS = 10 * 60 * 1000;
  const HEX64 = /^[0-9a-f]{64}$/;
  const GROUP_TAG = /^sos-[a-z0-9-]{4,48}$/;

  const HOME = { networkTag: 'israel-network', name: 'SOS010', url: 'https://sos010.com/' };
  /** Groups that were opened before the signed list existed. */
  const SEED = [{ networkTag: 'sos-fc2da1f5cf81b481', name: 'The Loop', url: 'https://hypercoretech2019-lgtm.github.io/' }];

  const clean = (v) => String(v == null ? '' : v).replace(/[<>"'`\\\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const safeUrl = (u) => (/^https:\/\/[a-z0-9.-]+(\/[\w.%-]*)*\/?$/i.test(String(u || '')) ? String(u) : '');
  const ownTag = () => String(App.NETWORK_TAG || HOME.networkTag);

  function validEntry(g) {
    const e = { networkTag: String((g && g.networkTag) || ''), name: clean(g && g.name), url: safeUrl(g && g.url) };
    return GROUP_TAG.test(e.networkTag) && e.name && e.url ? e : null;
  }

  const byTag = new Map();
  let listAt = 0; // created_at of the signed list in use
  let loadedAt = 0;
  let loading = null;

  function use(entries) {
    entries.map(validEntry).filter(Boolean).slice(0, MAX_GROUPS).forEach((e) => byTag.set(e.networkTag, e));
  }

  function parse(ev) {
    if (!ev || ev.kind !== KIND || ev.pubkey !== ROOT || !(ev.tags || []).some((t) => t[0] === 'd' && t[1] === D_TAG)) return null;
    try {
      if (!window.NostrTools.verifyEvent(ev)) return null;
      const body = JSON.parse(ev.content);
      return body && body.v === 1 && Array.isArray(body.groups) ? body.groups : null;
    } catch (_e) {
      return null;
    }
  }

  function accept(ev) {
    const groups = parse(ev);
    if (!groups || ev.created_at < listAt) return false;
    listAt = ev.created_at;
    use(groups);
    return true;
  }

  use(SEED);
  function readCache() {
    try {
      const ev = JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null');
      if (ev) accept(ev);
    } catch (_e) {}
  }

  /** Every group, this one first. */
  function groups() {
    const own = ownTag();
    const rows = [HOME].concat(Array.from(byTag.values()));
    const mine = rows.find((g) => g.networkTag === own) || {
      networkTag: own, name: clean(window.SOS_GROUP && window.SOS_GROUP.name) || own, url: window.location.origin + '/',
    };
    return [mine].concat(rows.filter((g) => g.networkTag !== own));
  }

  const find = (tag) => groups().find((g) => g.networkTag === tag) || null;

  async function fetchLatest() {
    if (!App.pool || !Array.isArray(App.relayUrls) || !App.relayUrls.length) return false;
    const filter = { kinds: [KIND], authors: [ROOT], '#d': [D_TAG], limit: 4 };
    const evs = await Promise.race([
      Promise.resolve(App.pool.querySync(App.relayUrls, filter)).catch(() => []),
      new Promise((r) => setTimeout(() => r([]), 6000)),
    ]);
    (evs || []).slice().sort((a, b) => a.created_at - b.created_at).forEach((ev) => {
      if (!accept(ev)) return;
      try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(ev));
      } catch (_e) {}
    });
    return true;
  }

  function load(force) {
    if (!force && Date.now() - loadedAt < FRESH_MS) return Promise.resolve();
    if (!loading) {
      loading = fetchLatest()
        .then((ok) => { if (ok) loadedAt = Date.now(); })
        .catch(() => {})
        .then(() => { loading = null; });
    }
    return loading;
  }

  /** Main admin only: adds newly opened groups to the signed list. Nothing is sent when nothing is new. */
  async function publish(opened) {
    const req = App.GroupRequests;
    if (!req || !req.isMainAdmin() || App.publicKey !== ROOT) return { ok: false, code: 'UNAUTHORIZED' };
    await load(true);
    const rows = (opened || []).map(validEntry).filter(Boolean);
    const known = listAt ? Array.from(byTag.values()) : [];
    const fresh = rows.filter((e) => !known.some((k) => k.networkTag === e.networkTag && k.name === e.name && k.url === e.url));
    if (!fresh.length) return { ok: true, code: 'NOTHING_NEW' };
    use(fresh);
    const ev = await App.SosCryptoSigner.signP2pFile({
      kind: KIND,
      pubkey: ROOT,
      created_at: Math.max(Math.floor(Date.now() / 1000), listAt + 1),
      tags: [['d', D_TAG], ['t', 'sos-groups']],
      content: JSON.stringify({ v: 1, groups: Array.from(byTag.values()) }),
    });
    const sent = await Promise.allSettled([].concat(App.pool.publish(App.relayUrls, ev)));
    if (!sent.some((r) => r.status === 'fulfilled')) return { ok: false, code: 'PUBLISH_FAILED' };
    accept(ev);
    return { ok: true, code: 'PUBLISHED' };
  }

  // ---------------------------------------------------------------- לאיזו קבוצה שייך משתמש

  let peers = new Map(); // pubkey -> networkTag, only people from other groups
  try {
    peers = new Map(JSON.parse(window.localStorage.getItem(PEERS_KEY) || '[]').filter((r) => HEX64.test(r[0]) && typeof r[1] === 'string'));
  } catch (_e) {}
  const notedAt = new Map(); // relays may also return an older profile
  let saveTimer = 0;

  function savePeers() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        window.localStorage.setItem(PEERS_KEY, JSON.stringify(Array.from(peers).slice(-MAX_PEERS)));
      } catch (_e) {}
    }, 500);
  }

  const tTags = (ev) => ((ev && ev.tags) || []).filter((t) => Array.isArray(t) && t[0] === 't').map((t) => String(t[1] || ''));

  /** Remembers which group a profile (kind 0) was published in. */
  function noteProfile(ev) {
    const pk = String((ev && ev.pubkey) || '').toLowerCase();
    if (!HEX64.test(pk) || ev.kind !== 0 || ev.created_at < (notedAt.get(pk) || 0)) return;
    notedAt.set(pk, ev.created_at);
    const tags = tTags(ev);
    const other = tags.indexOf(ownTag()) === -1 && tags.find((t) => find(t));
    if (other ? peers.get(pk) === other : !peers.has(pk)) return;
    peers.delete(pk);
    if (other) peers.set(pk, other);
    savePeers();
  }

  /** The other group this person belongs to, or null for this group (or when it is not known). */
  function otherGroupOf(pubkey) {
    const tag = peers.get(String(pubkey || '').toLowerCase());
    return tag && tag !== ownTag() ? find(tag) : null;
  }

  /** Small label with the group's name, next to people from other groups. */
  function chip(pubkey) {
    const g = otherGroupOf(pubkey);
    return g ? '<span class="sos-group-chip" dir="auto" title="' + g.name + '">' + g.name + '</span>' : '';
  }

  /** Public content (post, comment, like, deletion) that belongs to another group and must not enter this feed. */
  function isForeignEvent(ev) {
    if (!ev || [1, 5, 6, 7].indexOf(ev.kind) === -1) return false;
    const tags = tTags(ev);
    if (tags.indexOf(ownTag()) !== -1) return false;
    if (tags.some((t) => t === HOME.networkTag || /^sos-[0-9a-f]{16}$/.test(t) || byTag.has(t))) return true;
    // A post with no group at all cannot be placed; comments and likes are placed by the post they answer.
    return ev.kind === 1 && !(ev.tags || []).some((t) => t[0] === 'e');
  }

  App.GroupDirectory = Object.freeze({ groups, load, publish, noteProfile, otherGroupOf, chip, isForeignEvent });

  readCache();
  function boot(n) {
    if (App.pool && Array.isArray(App.relayUrls) && App.relayUrls.length) load();
    else if (n < 30) setTimeout(() => boot(n + 1), 1000);
  }
  setTimeout(() => boot(0), 4000);
})(window);
