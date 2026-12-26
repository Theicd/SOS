/**
 * משתמשי הקבוצה בדפדפן של המנהל: שם, תמונה מוקטנת, הרשמה ופעילות אחרונה נשמרים מקומית,
 * ומהשרתים מגיעים רק משתמשים חדשים ושינויים (relay-sync.js). מי מאושר ומי לא – לא נקבע כאן אלא ברשומות החתומות.
 */
(function initGroupUsers(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const TAG = (globalThis.SOS_GROUP && globalThis.SOS_GROUP.networkTag) || 'israel-network';
  const REGISTRY_KIND = 37377;
  const REGISTRY_TAG = 'email-registry';
  const OVERLAP_SEC = 2 * 86400;
  const FULL_AGE_SEC = 7 * 86400;
  /** Opening the dashboard again within a minute does not ask the relays again. */
  const FRESH_MS = 60000;
  const PROFILE_AGE_MS = 86400000;
  const PICTURE_MAX = 1000;

  const RS = App.RelaySync;
  const db = RS.store('users:' + TAG);
  const thumbs = RS.store('thumbs');
  const users = new Map();
  let cursors = null;
  let syncedAt = 0;
  let running = null;

  const hexKey = (v) => (/^[0-9a-f]{64}$/.test(String(v || '').toLowerCase()) ? String(v).toLowerCase() : '');
  const tagsOf = (ev, name) => (ev.tags || []).filter((t) => Array.isArray(t) && t[0] === name).map((t) => t[1]);

  /** One stored user: reg = signed up here, tag = published a profile of this group, pat = time of the profile, act = last activity, big = picture too long to keep here. */
  function touch(pk) {
    if (!users.has(pk)) users.set(pk, { id: pk, reg: 0, tag: 0, pat: 0, name: '', pic: '', big: 0, act: 0, seen: 0 });
    return users.get(pk);
  }

  async function load() {
    if (cursors) return;
    const [rows, meta] = await Promise.all([db.rows(), db.meta('cursors')]);
    if (cursors) return;
    (rows || []).forEach((r) => hexKey(r && r.id) && !users.has(r.id) && users.set(r.id, r));
    cursors = RS.cursors(rows && rows.length ? meta : null);
  }

  function readProfile(ev) {
    try {
      const c = JSON.parse(ev.content || '{}');
      return { name: String(c.display_name || c.name || '').trim().slice(0, 80), picture: String(c.picture || '').trim() };
    } catch (_e) {
      return null;
    }
  }

  function applyProfile(row, ev) {
    if (tagsOf(ev, 't').indexOf(TAG) !== -1) row.tag = 1;
    const p = ev.created_at > row.pat && readProfile(ev);
    if (!p) return false;
    row.pat = ev.created_at;
    row.name = p.name;
    row.big = p.picture.length > PICTURE_MAX ? 1 : 0;
    row.pic = row.big ? '' : p.picture;
    if (row.big) bigPictures.set(row.id, p.picture);
    row.act = Math.max(row.act, ev.created_at);
    return true;
  }
  /** Pictures written into the profile itself; kept for this visit only, their small copy is saved. */
  const bigPictures = new Map();

  /** Only events that would change something are worth checking a signature for. */
  function useful(events) {
    const out = [];
    const newest = new Map();
    events.forEach((ev) => {
      const pk = hexKey(ev && ev.pubkey);
      if (!pk) return;
      const row = users.get(pk);
      if (ev.kind === REGISTRY_KIND) {
        const t = tagsOf(ev, 't');
        if (!(row && row.reg) && t.indexOf(REGISTRY_TAG) !== -1 && t.indexOf(TAG) !== -1) out.push(ev);
        return;
      }
      if (row && ev.created_at <= (ev.kind === 0 ? row.pat : row.act)) return;
      const k = ev.kind + pk;
      if (!newest.has(k) || newest.get(k).created_at < ev.created_at) newest.set(k, ev);
    });
    // People first, then their posts (a post alone does not make someone a user of the group).
    return out.concat(Array.from(newest.values()).sort((a, b) => a.kind - b.kind));
  }

  let version = 0;
  function apply(events) {
    if (events.length) version++;
    const changed = new Set();
    events.forEach((ev) => {
      const pk = hexKey(ev.pubkey);
      if (ev.kind === 1) {
        const row = users.get(pk);
        if (row && ev.created_at > row.act) {
          row.act = ev.created_at;
          changed.add(pk);
        }
        return;
      }
      const row = touch(pk);
      if (ev.kind === REGISTRY_KIND) {
        row.reg = row.reg || ev.created_at || 1;
        changed.add(pk);
      } else if (applyProfile(row, ev)) changed.add(pk);
    });
    return db.put(Array.from(changed).map((pk) => users.get(pk)));
  }

  async function doSync(onChange) {
    await load();
    const NA = App.FirstGroupNetworkAuthority;
    const sentAt = RS.nowSec();
    const full = cursors.isStale(FULL_AGE_SEC);
    const res = await RS.pull({
      relays: NA.relayList(),
      query: NA.queryRelay,
      filters: [
        { kinds: [REGISTRY_KIND], '#t': [TAG] },
        { kinds: [0], '#t': [TAG] },
        { kinds: [1], '#t': [TAG] },
      ],
      sinceOf: (url) => (full ? 0 : cursors.sinceOf(url, OVERLAP_SEC)),
      newestOnly: [1],
      timeoutMs: 8000,
    });
    if (!res.relaysOk) return { ok: false, code: 'RELAY_QUERY_FAILED' };
    const list = useful(res.events);
    for (let i = 0; i < list.length; i += 400) {
      await apply(await RS.verifyAll(list.slice(i, i + 400)));
      if (onChange) onChange();
    }
    if (!full || res.complete) {
      cursors.done(res.answered, sentAt, full);
      await db.setMeta('cursors', cursors.state);
    }
    syncedAt = Date.now();
    return { ok: true };
  }

  /** Brings the list up to date. Concurrent callers share one run. */
  function sync(o) {
    const opts = o || {};
    if (running) return running;
    if (!opts.force && syncedAt && Date.now() - syncedAt < FRESH_MS) return Promise.resolve({ ok: true });
    running = doSync(opts.onChange).finally(() => (running = null));
    return running;
  }

  /** The newest profile of the people on screen, one request for all of them, once a day per person. */
  async function refreshProfiles(pks) {
    await load();
    const due = pks.filter((pk) => {
      const r = users.get(pk);
      return !r || (r.big && !bigPictures.has(pk)) || Date.now() - (r.seen || 0) > PROFILE_AGE_MS;
    });
    if (!due.length) return [];
    const NA = App.FirstGroupNetworkAuthority;
    const answers = await Promise.all(NA.relayList().map((url) => NA.queryRelay(url, [{ kinds: [0], authors: due, limit: due.length * 2 }], 6000)));
    if (!answers.some((a) => a.ok)) return [];
    const newest = new Map();
    answers.forEach((a) =>
      a.events.forEach((ev) => {
        const pk = hexKey(ev && ev.pubkey);
        if (due.indexOf(pk) !== -1 && (!newest.has(pk) || newest.get(pk).created_at < ev.created_at)) newest.set(pk, ev);
      })
    );
    const good = await RS.verifyAll(Array.from(newest.values()));
    const changed = [];
    const known = [];
    good.forEach((ev) => {
      const row = touch(ev.pubkey);
      const p = row.big && readProfile(ev);
      if (p && ev.created_at === row.pat) {
        bigPictures.set(row.id, p.picture);
        changed.push(row.id);
      } else if (applyProfile(row, ev)) changed.push(row.id);
    });
    due.forEach((pk) => {
      const row = touch(pk);
      row.seen = Date.now();
      known.push(row);
    });
    await db.put(known);
    return changed;
  }

  // ---------------------------------------------------------------- small pictures

  const SIZE = 96;
  const THUMBS_MAX = 6000;
  const ready = new Map();
  const loading = new Map();
  let queue = Promise.resolve();
  let active = 0;
  const waiting = [];

  function limit(work) {
    return new Promise((resolve) => {
      const run = () => {
        active++;
        work().then(resolve, () => resolve('')).finally(() => {
          active--;
          if (waiting.length) waiting.shift()();
        });
      };
      if (active < 6) run();
      else waiting.push(run);
    });
  }

  /** Same picture → same key; a changed profile picture has another address (or another profile time). */
  function thumbKey(pk, src) {
    const r = users.get(pk);
    return /^data:/.test(src) || !src ? (r && r.big ? 'p:' + pk + ':' + r.pat : '') : src;
  }

  async function shrink(src) {
    const res = await fetch(src, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP');
    const bmp = await createImageBitmap(await res.blob());
    const side = Math.min(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
    bmp.close();
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('BLOB'))), 'image/webp', 0.82));
  }

  async function makeThumb(key, src) {
    const saved = await thumbs.get(key);
    if (saved && saved.blob) return URL.createObjectURL(saved.blob);
    if (!src) return '';
    try {
      const blob = await limitShrink(src);
      queue = queue.then(() => thumbs.put([{ id: key, blob, at: Date.now() }])).catch(() => {});
      return URL.createObjectURL(blob);
    } catch (_e) {
      // The picture's server does not allow copying: show it as it is, the browser keeps its own copy.
      return src;
    }
  }
  async function limitShrink(src) {
    const out = await limit(() => shrink(src));
    if (!out) throw new Error('SHRINK');
    return out;
  }

  /** Address to show right now, or '' when it still has to be prepared with `thumb`. */
  const thumbNow = (pk, src) => ready.get(thumbKey(pk, src)) || '';

  function thumb(pk, src) {
    const key = thumbKey(pk, src);
    if (!key) return Promise.resolve(src || '');
    if (ready.has(key)) return Promise.resolve(ready.get(key));
    if (!loading.has(key)) {
      loading.set(
        key,
        makeThumb(key, src).then((url) => {
          loading.delete(key);
          if (url) ready.set(key, url);
          return url;
        })
      );
    }
    return loading.get(key);
  }

  async function trimThumbs() {
    const n = await thumbs.count();
    if (n <= THUMBS_MAX) return;
    await thumbs.remove(await thumbs.keys(n - THUMBS_MAX + 500));
  }
  setTimeout(() => trimThumbs().catch(() => {}), 30000);

  const isKnown = (pk) => !!users.get(pk) && !!(users.get(pk).reg || users.get(pk).tag);

  App.GroupUsers = Object.freeze({
    load,
    sync,
    refreshProfiles,
    rows: () => Array.from(users.values()).filter((r) => r.reg || r.tag),
    get: (pk) => users.get(pk) || null,
    /** Signed up here, or has a profile of this group; both were verified when they arrived. */
    known: isKnown,
    version: () => version,
    picture: (pk) => bigPictures.get(pk) || (users.get(pk) || {}).pic || '',
    hasBigPicture: (pk) => !!(users.get(pk) || {}).big,
    thumb,
    thumbNow,
  });
})(window);
