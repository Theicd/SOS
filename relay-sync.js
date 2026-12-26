/**
 * סנכרון חסכוני מול שרתי הרשת: מה שכבר ירד נשמר בדפדפן (IndexedDB), ומהשרתים מבקשים רק מה שהתחדש.
 *
 * Public relays return at most a few hundred events per request, so a full list is read page by page, and only the
 * first time (or when the saved copy is old). After that every relay is asked only for what is newer than its own
 * last answer, with an overlap for late events and wrong clocks.
 * The saved copy is never authority: whoever uses it verifies the events again.
 */
(function initRelaySync(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const PAGE = 500;
  /** Fewer events than this in an answer means the relay had no more to give (no public relay caps lower). */
  const SHORT_PAGE = 50;
  const MAX_PAGES = 120;

  // ---------------------------------------------------------------- browser storage

  /** One small database per list: `rows` (by id) and `meta`. Without IndexedDB everything still works, only not saved. */
  function store(name) {
    let opening = null;
    function open() {
      if (opening) return opening;
      opening = new Promise((resolve) => {
        try {
          const rq = window.indexedDB.open('sos-sync:' + name, 1);
          rq.onupgradeneeded = () => {
            rq.result.createObjectStore('rows', { keyPath: 'id' });
            rq.result.createObjectStore('meta');
          };
          rq.onsuccess = () => {
            rq.result.onversionchange = () => rq.result.close();
            resolve(rq.result);
          };
          rq.onerror = rq.onblocked = () => resolve(null);
        } catch (_e) {
          resolve(null);
        }
      });
      return opening;
    }
    async function tx(mode, work, fallback) {
      const db = await open();
      if (!db) return fallback;
      return new Promise((resolve) => {
        try {
          const t = db.transaction(['rows', 'meta'], mode);
          const out = work(t.objectStore('rows'), t.objectStore('meta'));
          t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
          t.onerror = t.onabort = () => resolve(fallback);
        } catch (_e) {
          resolve(fallback);
        }
      });
    }
    return Object.freeze({
      rows: () => tx('readonly', (rows) => rows.getAll(), []),
      get: (id) => tx('readonly', (rows) => rows.get(id), undefined),
      count: () => tx('readonly', (rows) => rows.count(), 0),
      keys: (n) => tx('readonly', (rows) => rows.getAllKeys(null, n), []),
      put: (list) => (list.length ? tx('readwrite', (rows) => void list.forEach((r) => rows.put(r)), null) : Promise.resolve()),
      remove: (ids) => tx('readwrite', (rows) => void ids.forEach((id) => rows.delete(id)), null),
      meta: async (key) => (await tx('readonly', (_r, meta) => meta.get(key), undefined)) || null,
      setMeta: (key, value) => tx('readwrite', (_r, meta) => void meta.put(value, key), null),
    });
  }

  // ---------------------------------------------------------------- relays

  const nowSec = () => Math.floor(Date.now() / 1000);

  /** Continues below what one relay already returned, until it has nothing older. */
  async function readOlder(o, url, filter, first) {
    const seen = new Set(first.map((ev) => ev.id));
    const out = [];
    let until = first.reduce((m, ev) => Math.min(m, ev.created_at), Infinity);
    let empty = 0;
    for (let i = 0; i < MAX_PAGES; i++) {
      const r = await o.query(url, [Object.assign({}, filter, { limit: PAGE, until })], o.timeoutMs);
      if (!r.ok) return { complete: false, events: out };
      const fresh = r.events.filter((ev) => ev && ev.id && !seen.has(ev.id));
      fresh.forEach((ev) => {
        seen.add(ev.id);
        out.push(ev);
      });
      const oldest = r.events.reduce((m, ev) => Math.min(m, ev.created_at), Infinity);
      empty = fresh.length ? 0 : empty + 1;
      if (empty && (empty > 1 || r.events.length < SHORT_PAGE)) return { complete: true, events: out };
      // A whole page inside one second would repeat for ever; step below it.
      until = fresh.length && oldest < until ? oldest : until - 1;
    }
    return { complete: false, events: out };
  }

  /**
   * Asks every relay once (newest first), then reads the older pages from the relays that hold the most, `deep` of them.
   * filters: each with its own kinds. sinceOf(url) → 0 for everything. newestOnly: kinds whose older pages are not needed.
   * Returns { relaysOk, relaysTotal, codes, answered: [urls], events, complete }.
   */
  async function pull(o) {
    const answers = await Promise.all(
      o.relays.map(async (url) => {
        const since = o.sinceOf(url);
        const filters = o.filters.map((f) => Object.assign({ limit: PAGE }, f, since ? { since } : {}));
        const r = await o.query(url, filters, o.timeoutMs);
        return { url, filters, ok: r.ok, code: r.code, events: r.events || [] };
      })
    );
    const byId = new Map();
    const add = (ev) => {
      if (ev && ev.id && !byId.has(ev.id)) byId.set(ev.id, ev);
    };
    answers.forEach((a) => a.events.forEach(add));
    const good = answers.filter((a) => a.ok);
    let complete = good.length > 0;
    await Promise.all(
      o.filters.map(async (f, i) => {
        const mine = (a) => a.events.filter((ev) => f.kinds.indexOf(ev.kind) !== -1);
        const rich = good.map((a) => ({ a, got: mine(a) })).sort((x, y) => y.got.length - x.got.length);
        if (!rich.length || rich[0].got.length < SHORT_PAGE) return;
        if (o.newestOnly && f.kinds.every((k) => o.newestOnly.indexOf(k) !== -1)) return;
        let done = 0;
        let next = 0;
        const worker = async () => {
          while (done < (o.deep || 2) && next < rich.length) {
            const r = rich[next++];
            if (r.got.length < SHORT_PAGE) return;
            const older = await readOlder(o, r.a.url, r.a.filters[i], r.got);
            older.events.forEach(add);
            if (older.complete) done++;
          }
        };
        await Promise.all(Array.from({ length: o.deep || 2 }, worker));
        if (!done) complete = false;
      })
    );
    return {
      relaysOk: good.length,
      relaysTotal: o.relays.length,
      codes: answers.map((a) => a.code),
      answered: good.map((a) => a.url),
      events: Array.from(byId.values()),
      complete,
    };
  }

  /** Remembers per relay until when it was read; `plan` says what to ask next time. */
  function cursors(saved) {
    const s = Object.assign({ fullAt: 0, relays: {} }, saved || {});
    return {
      state: s,
      isStale: (maxAgeSec) => !s.fullAt || nowSec() - s.fullAt > maxAgeSec,
      sinceOf: (url, overlapSec) => (s.fullAt ? Math.max(1, (s.relays[url] || s.fullAt) - overlapSec) : 0),
      done(answered, startedAt, full) {
        if (full) s.fullAt = startedAt;
        if (s.fullAt) answered.forEach((url) => (s.relays[url] = startedAt));
        return s;
      },
    };
  }

  /** Signatures are checked in the verification worker, a portion at a time, so the page stays responsive. */
  async function verifyAll(events, onProgress) {
    const good = [];
    for (let i = 0; i < events.length; i += 200) {
      const part = events.slice(i, i + 200);
      const results =
        typeof App.enqueueStrictVerifyBatch === 'function'
          ? await App.enqueueStrictVerifyBatch(part, { priority: 'normal' })
          : part.map((ev) => ({ ok: App.strictVerifyNostrEvent(ev) === true }));
      part.forEach((ev, n) => {
        // The queue may drop work when it is full; ask directly before calling a signature bad.
        const r = results[n];
        if ((r && r.ok) || (r && /DROP|FULL|QUEUE|WORKER|TIMEOUT|REJECTED/i.test(String(r.reason)) && App.strictVerifyNostrEvent(ev) === true)) good.push(ev);
      });
      if (onProgress) onProgress(Math.min(i + 200, events.length), events.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    return good;
  }

  App.RelaySync = Object.freeze({ store, pull, cursors, verifyAll, nowSec, PAGE });
})(window);
