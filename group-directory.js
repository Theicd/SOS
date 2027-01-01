/**
 * רשימת הקבוצות של SOS: מי הן, מה הכתובת שלהן ומה תג הרשת שלהן.
 * בזכותה SO CALL מחפש ומתכתב עם משתמשים מכל הקבוצות, בלי שרת ובלי שמישהו יעדכן קבצים.
 *
 * הרשימה חתומה במפתח הראשי של SOS010. שם של קבוצה נתפס כשהבקשה מאושרת, והקבוצה נכנסת לרשימה כשהאתר עולה.
 * קבוצה שהמנהל הראשי הוציא מהאינדקס לא מוצגת בקבוצות האחרות, והשם שלה נשאר תפוס. כל אתר מאמת את החתימה לפני שימוש. ההרשאות, החברים והפיד של כל קבוצה נשארים שלה בלבד.
 */
(function initGroupDirectory(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const ROOT = 'ede1e7fabb758aca75ae548680a206a234c6d6b257834b111d284c3692e67601';
  const KIND = 30078;
  const D_TAG = 'sos-groups-v1';
  const D_PART = 'sos-groups-v2:';
  /** The PIN service of the main community. Its signature says that the admin key and the PIN were both used. */
  const SIGNER = '74c4bb0fb6b87b69cc2a95a80b4b5fa616cde3f917ef1894594606d30062edfa';
  const D_PIN = 'sos-groups-v3:';
  const PARTS = '0123456789abcdef';
  const CACHE_KEY = 'sos_groups_v2';
  const PEERS_KEY = 'sos_peer_groups_v1';
  const MAX_OLD_LIST = 200;
  const MAX_PEERS = 500;
  const FRESH_MS = 10 * 60 * 1000;
  const HEX64 = /^[0-9a-f]{64}$/;
  const GROUP_TAG = /^sos-[a-z0-9-]{4,48}$/;
  const REQUEST_ID = /^[0-9a-f]{32}$/;
  const N = window.SosGroupNames;

  const HOME = { networkTag: 'israel-network', name: 'הכיכר', url: 'https://sos010.com/videos.html', admin: ROOT };
  const RESERVED = [HOME.name, 'כיכר', 'The Square', 'Square', 'SOS', 'SOS 010', 'SO CALL', 'SOCALL', 'SO CALL 010'];
  /** Groups that were opened before the signed list existed. */
  const SEED = [{ networkTag: 'sos-fc2da1f5cf81b481', name: 'The Loop', url: 'https://hypercoretech2019-lgtm.github.io/', admin: '23a700fbb59dfdbd554c776b33215f69d95d545731c40112452ad4c811292598' }];

  const clean = (v) => String(v == null ? '' : v).replace(/[<>"'`\\\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const safeUrl = (u) => (/^https:\/\/[a-z0-9.-]+(\/[\w.%-]*)*\/?$/i.test(String(u || '')) ? String(u) : '');
  const ownTag = () => String(App.NETWORK_TAG || HOME.networkTag);

  /**
   * One row of the list: an open group, or a name that is kept for an approved request until its site is up.
   * `on: false` means the community is not connected: other groups do not show it, the name stays taken.
   * Every new community starts like that (`isNew` until the main admin decides about it for the first time).
   */
  function validEntry(g) {
    if (!g || typeof g !== 'object') return null;
    const requestId = REQUEST_ID.test(String(g.requestId || '')) ? String(g.requestId) : '';
    const e = {
      networkTag: GROUP_TAG.test(String(g.networkTag || '')) ? String(g.networkTag) : '',
      name: clean(g.name),
      url: safeUrl(g.url),
      category: N.category(g.category),
      on: g.on !== false,
      isNew: g.on === false && g.isNew === true,
      requestId,
      admin: '', // the key of the group's main admin: whom the group approved is checked by it
    };
    if (e.networkTag) e.admin = HEX64.test(String(g.admin || '')) ? String(g.admin) : (SEED.find((s) => s.networkTag === e.networkTag) || {}).admin || '';
    if (!e.name || (e.networkTag ? !e.url : !requestId)) return null;
    e.id = e.networkTag || 'req:' + requestId;
    return Object.freeze(e);
  }

  /** The list is split into 16 signed parts, so thousands of groups fit and a change rewrites one small part. */
  function partOf(id) {
    let h = 0;
    for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return PARTS[h % 16];
  }

  const rows = new Map(); // id -> entry
  const signed = new Map(); // d tag -> { at, ev, entries }
  const partNow = (c) => signed.get(D_PIN + c) || signed.get(D_PART + c);
  let loadedAt = 0;
  let loading = null;

  function rebuild() {
    rows.clear();
    const old = signed.get(D_TAG);
    SEED.map(validEntry).concat(old ? old.entries : []).forEach((e) => {
      if (!partNow(partOf(e.id))) rows.set(e.id, e);
    });
    PARTS.split('').forEach((c) => {
      const part = partNow(c);
      if (part) part.entries.forEach((e) => { if (partOf(e.id) === c) rows.set(e.id, e); });
    });
    // Who manages the main community, for the other communities: it also changes when its admin key is replaced.
    const home = Array.from(signed.values()).filter((x) => x.home).sort((a, b) => b.at - a.at)[0];
    HOME.admin = (home && home.home) || ROOT;
    N.remember(RESERVED.concat(Array.from(rows.values(), (e) => e.name)));
  }

  function accept(ev) {
    const d = ((ev && ev.tags) || []).find((t) => t[0] === 'd');
    if (!d || ev.kind !== KIND) return false;
    const byPin = ev.pubkey === SIGNER;
    const prefix = byPin ? D_PIN : D_PART;
    if (!byPin && ev.pubkey !== ROOT) return false;
    if ((byPin || d[1] !== D_TAG) && !(d[1].length === prefix.length + 1 && d[1].startsWith(prefix) && PARTS.includes(d[1].slice(-1)))) return false;
    const have = signed.get(d[1]);
    if (have && ev.created_at <= have.at) return false;
    try {
      if (!window.NostrTools.verifyEvent(ev)) return false;
      const body = JSON.parse(ev.content);
      if (!body || !Array.isArray(body.groups)) return false;
      signed.set(d[1], { at: ev.created_at, ev, entries: body.groups.map(validEntry).filter(Boolean), home: byPin && HEX64.test(String(body.home)) ? body.home : '' });
      return true;
    } catch (_e) {
      return false;
    }
  }

  function saveCache() {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(Array.from(signed.values(), (x) => x.ev)));
    } catch (_e) {}
  }
  function readCache() {
    try {
      JSON.parse(window.localStorage.getItem(CACHE_KEY) || '[]').forEach(accept);
      window.localStorage.removeItem('sos_groups_v1');
    } catch (_e) {}
    rebuild();
  }

  const open = () => Array.from(rows.values()).filter((e) => e.networkTag);

  /** Every group in the index, this one first. A group that was taken out is not here. */
  function groups() {
    const own = ownTag();
    const all = [HOME].concat(open().filter((g) => g.on));
    const mine = all.find((g) => g.networkTag === own) || rows.get(own) || {
      networkTag: own, name: clean(window.SOS_GROUP && window.SOS_GROUP.name) || own, url: window.location.origin + '/',
    };
    return [mine].concat(all.filter((g) => g.networkTag !== own));
  }

  const find = (tag) => (tag === HOME.networkTag ? HOME : rows.get(tag) || null);

  /** Whether the name is used or kept. `except` is the id of the row that owns it. */
  function nameOwner(name, except) {
    const k = N.key(name);
    if (!k) return null;
    if (RESERVED.some((r) => N.key(r) === k)) return HOME;
    return Array.from(rows.values()).find((e) => (!except || except.indexOf(e.id) === -1) && N.key(e.name) === k) || null;
  }

  async function fetchLatest() {
    if (!App.pool || !Array.isArray(App.relayUrls) || !App.relayUrls.length) return false;
    const filter = { kinds: [KIND], authors: [ROOT, SIGNER], '#d': [D_TAG].concat(PARTS.split('').map((c) => D_PART + c), PARTS.split('').map((c) => D_PIN + c)), limit: 100 };
    const evs = await Promise.race([
      Promise.resolve(App.pool.querySync(App.relayUrls, filter)).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), 6000)),
    ]);
    if (!evs) return false;
    if (evs.map(accept).some(Boolean)) {
      rebuild();
      saveCache();
      window.dispatchEvent(new CustomEvent('sos-groups-read'));
    }
    if (evs.length) return true;
    // An empty answer means "no list yet" only when the relays do know this key.
    const alive = signed.size ? [] : await Promise.resolve(App.pool.querySync(App.relayUrls, { authors: [ROOT], limit: 1 })).catch(() => []);
    return alive.length > 0;
  }

  function load(force) {
    if (!force && Date.now() - loadedAt < FRESH_MS) return Promise.resolve(true);
    if (!loading) {
      loading = fetchLatest()
        .then((ok) => { if (ok) loadedAt = Date.now(); return ok; })
        .catch(() => false)
        .then((ok) => { loading = null; return ok; });
    }
    return loading;
  }

  // ---------------------------------------------------------------- המנהל הראשי

  const isRoot = () => !!(App.GroupRequests && App.GroupRequests.isMainAdmin() && App.publicKey === ROOT);
  const wire = (e) => ({ networkTag: e.networkTag || undefined, name: e.name, url: e.url || undefined, category: e.category, on: e.on, isNew: e.isNew || undefined, requestId: e.requestId || undefined, admin: e.admin || undefined });

  async function sign(d, groupsOut) {
    const have = signed.get(d);
    const ev = await App.SosCryptoSigner.signP2pFile({
      kind: KIND,
      pubkey: ROOT,
      created_at: Math.max(Math.floor(Date.now() / 1000), (have ? have.at : 0) + 1),
      tags: [['d', d], ['t', 'sos-groups']],
      content: JSON.stringify({ v: d === D_TAG ? 1 : 2, groups: groupsOut }),
    });
    const sent = await Promise.allSettled([].concat(App.pool.publish(App.relayUrls, ev)));
    return sent.some((r) => r.status === 'fulfilled') && accept(ev);
  }

  /** The same part, signed by the PIN service. 'OLD_SERVICE': the service does not know the list yet. */
  async function signWithPin(c, groupsOut) {
    const C = App.Admin2faClient;
    if (!C || !C.required()) return 'OLD_SERVICE';
    const r = await C.signIndex(c, groupsOut);
    if (!r.ok) return r.code;
    const ev = r.event;
    if (ev.pubkey !== SIGNER || !(ev.tags || []).some((t) => t[0] === 'd' && t[1] === D_PIN + c)) return 'ADMIN_2FA_DENIED';
    const sent = await Promise.allSettled([].concat(App.pool.publish(App.relayUrls, ev)));
    return sent.some((x) => x.status === 'fulfilled') && accept(ev) ? '' : 'PUBLISH_FAILED';
  }

  let queue = Promise.resolve();
  /** `edit(next)` changes a copy of the rows; only the parts that changed are signed and sent. */
  function change(edit) {
    const job = queue.then(async () => {
      if (!isRoot()) return { ok: false, code: 'UNAUTHORIZED' };
      // Never write over a list that could not be read.
      if (!(await load(true))) return { ok: false, code: 'RELAY_QUERY_FAILED' };
      const next = new Map(rows);
      const code = edit(next);
      if (code) return { ok: false, code };
      const parts = new Set();
      new Set([...rows.keys(), ...next.keys()]).forEach((id) => {
        if (JSON.stringify(rows.get(id)) !== JSON.stringify(next.get(id))) parts.add(partOf(id));
      });
      const list16 = (c) => Array.from(next.values()).filter((e) => partOf(e.id) === c).map(wire);
      const byPin = new Set([...parts, ...PARTS.split('').filter((c) => !signed.has(D_PIN + c))]);
      for (const c of byPin) {
        const bad = await signWithPin(c, list16(c));
        if (bad === 'OLD_SERVICE') break;
        if (!bad) continue;
        rebuild();
        saveCache();
        return { ok: false, code: bad };
      }
      if (!parts.size) return { ok: true, code: 'NOTHING_NEW' };
      // Sites of communities that were not updated yet read only what the admin key itself signed.
      for (const c of parts) {
        const list = list16(c);
        if (!(await sign(D_PART + c, list))) {
          rebuild();
          saveCache();
          return { ok: false, code: 'PUBLISH_FAILED' };
        }
      }
      rebuild();
      await sign(D_TAG, open().filter((e) => e.on).slice(0, MAX_OLD_LIST).map(wire)).catch(() => false);
      saveCache();
      window.dispatchEvent(new CustomEvent('sos-group-index-changed'));
      return { ok: true, code: 'PUBLISHED' };
    });
    queue = job.catch(() => {});
    return job;
  }

  /** Another community that is connected already uses this name, so this row cannot be connected. */
  function nameConflict(e, list) {
    const k = N.key(e.name);
    return RESERVED.some((r) => N.key(r) === k) || Array.from((list || rows).values()).some((x) => x.id !== e.id && N.key(x.name) === k && (x.on || !x.networkTag));
  }

  /** Brings the list in line with the requests: a new community enters disconnected, names approved in the previous version are kept. */
  function sync(requests) {
    return change((next) => {
      (requests || []).forEach((r) => {
        if (r.direct) {
          const e = validEntry({ networkTag: r.group.networkTag, url: r.group.url, name: r.name, category: r.category, requestId: r.requestId, admin: r.group.adminPubkey, on: false, isNew: true });
          if (e && !next.has(e.id)) next.set(e.id, e);
          return;
        }
        const held = 'req:' + r.requestId;
        if (r.status === 'APPROVED') {
          const e = validEntry({ requestId: r.requestId, name: r.name, category: r.category });
          if (e && !next.has(held)) next.set(held, e);
        } else if (r.status === 'REJECTED') next.delete(held);
        if (r.status !== 'OPENED' || !r.group) return;
        // The approved name is the one in the list, whatever the site calls itself.
        const e = validEntry({ networkTag: r.group.networkTag, url: r.group.url, name: r.name, category: (next.get(held) || r).category, requestId: r.requestId, admin: r.group.adminPubkey, on: false, isNew: true });
        next.delete(held);
        const have = e && next.get(e.id);
        // One request cannot take over the row of another group.
        if (e && (!have || (have.requestId === e.requestId && (have.url !== e.url || have.admin !== e.admin)))) next.set(e.id, have ? validEntry(Object.assign({}, have, { url: e.url, admin: e.admin })) : e);
      });
    });
  }

  /** A group that the main admin opened himself. It starts disconnected like any other. */
  function add(group) {
    return change((next) => {
      const e = validEntry(Object.assign({ admin: group && group.adminPubkey }, group, { on: false }));
      if (!e || !e.networkTag) return 'BAD_TARGET';
      if (next.has(e.id)) return '';
      if (nameOwner(e.name)) return 'NAME_TAKEN';
      next.set(e.id, e);
      return '';
    });
  }

  /** Category, or connected / disconnected. */
  function update(id, patch) {
    return change((next) => {
      const e = next.get(id);
      if (!e) return 'BAD_TARGET';
      if (patch.on === true && nameConflict(e, next)) return 'NAME_TAKEN';
      next.set(id, validEntry(Object.assign({}, e, 'on' in patch ? { on: patch.on === true, isNew: false } : {}, 'category' in patch ? { category: patch.category } : {}, HEX64.test(String(patch.admin || '')) ? { admin: patch.admin } : {})));
      return '';
    });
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
    if (tags.some((t) => t === HOME.networkTag || /^sos-[0-9a-f]{16}$/.test(t) || rows.has(t))) return true;
    // A post with no group at all cannot be placed; comments and likes are placed by the post they answer.
    return ev.kind === 1 && !(ev.tags || []).some((t) => t[0] === 'e');
  }

  /** Something that was done in a community that is not connected to the index: it stays inside that community. */
  function isCutOff(ev) {
    const tags = tTags(ev);
    if (tags.some((t) => t === ownTag() || t === HOME.networkTag || (rows.get(t) || {}).on)) return false;
    return tags.some((t) => GROUP_TAG.test(t) && (rows.has(t) || /^sos-[0-9a-f]{16}$/.test(t)));
  }

  /** The whole list as it is signed, part by part (for the page that replaces the main admin key). */
  const parts = () => Object.fromEntries(PARTS.split('').map((c) => [c, Array.from(rows.values()).filter((e) => partOf(e.id) === c).map(wire)]));

  App.GroupDirectory = Object.freeze({ HOME, parts, groups, all: open, load, sync, add, update, nameConflict, isCutOff, nameOwner, noteProfile, otherGroupOf, chip, isForeignEvent });

  readCache();
  function boot(n) {
    if (App.pool && Array.isArray(App.relayUrls) && App.relayUrls.length) load();
    else if (n < 30) setTimeout(() => boot(n + 1), 1000);
  }
  setTimeout(() => boot(0), 4000);
})(window);
