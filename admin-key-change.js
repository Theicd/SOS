/**
 * החלפת מפתח המנהל של קהילה. נטען רק בדף open-group.html, כשהבעלים ביקש להחליף מפתח.
 *
 * מי שקובע מי המנהל הוא האתר ב-GitHub, ולא המפתח הישן. הקובץ הזה קורא מה המפתח הישן חתם (מנהלים, חברים, חסומים,
 * מחיקות, שם ולוגו, פוסט נעוץ, פרופיל), בודק כל רשומה כמו בכל אתר של SOS, וחותם את אותו מצב במפתח החדש.
 * המפתח הישן עצמו נרשם כמי שהוסר, והפוסטים שלו עד לרגע ההחלפה נשארים.
 * המפתח החדש לא נשמר ולא נשלח.
 */
(function initAdminKeyChange(window) {
  'use strict';

  const NT = window.NostrTools;
  const App = window.NostrApp || (window.NostrApp = {});
  const KIND = { PROFILE: 0, DELETE: 5, RECORD: 30078, CONTROL: 39001, REMOVAL: 39002, MEMBER: 39003, APPROVED: 39004 };
  const HEX64 = /^[0-9a-f]{64}$/;
  const SERVICE_CAPS = ['FINALIZE_MEMBERSHIP_ADMISSION', 'FINALIZE_MEMBERSHIP_ADMISSION_RETIRED'];
  const PAGE = 500;
  const MAX_PAGES = 40;
  const ANSWER_MS = 12000;
  const AT_ONCE = 4;
  const TRIES = 3;

  const now = () => Math.floor(Date.now() / 1000);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tagsOf = (ev, name) => ((ev && ev.tags) || []).filter((t) => Array.isArray(t) && t[0] === name).map((t) => String(t[1] || ''));
  const error = (code) => Object.assign(new Error(code), { code });

  // ---------------------------------------------------------------- relays

  /** One connection to one relay. Unlike a pool it says whether the relay really answered. */
  function connect(url) {
    return new Promise((resolve, reject) => {
      const waiting = new Map();
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { ws.close(); reject(error('RELAY')); }, ANSWER_MS);
      let n = 0;
      const ask = (id, message, each) => new Promise((ok, no) => {
        const t = setTimeout(() => { waiting.delete(id); no(error('RELAY')); }, ANSWER_MS);
        waiting.set(id, { each, done: (v) => { clearTimeout(t); waiting.delete(id); ok(v); }, fail: () => { clearTimeout(t); waiting.delete(id); no(error('RELAY')); } });
        try { ws.send(JSON.stringify(message)); } catch (_e) { clearTimeout(t); waiting.delete(id); no(error('RELAY')); }
      });
      ws.onopen = () => {
        clearTimeout(timer);
        resolve({
          url,
          async read(filter) {
            const id = 'k' + (n += 1);
            const out = [];
            await ask(id, ['REQ', id, filter], (ev) => out.push(ev));
            try { ws.send(JSON.stringify(['CLOSE', id])); } catch (_e) {}
            return out;
          },
          send: (ev) => ask(ev.id, ['EVENT', ev]),
          close: () => { try { ws.close(); } catch (_e) {} },
        });
      };
      ws.onerror = ws.onclose = () => { clearTimeout(timer); reject(error('RELAY')); Array.from(waiting.values()).forEach((w) => w.fail()); };
      ws.onmessage = (m) => {
        let d = null;
        try { d = JSON.parse(m.data); } catch (_e) { return; }
        const w = waiting.get(d[1]);
        if (!w) return;
        if (d[0] === 'EVENT' && w.each) w.each(d[2]);
        else if (d[0] === 'EOSE') w.done(true);
        else if (d[0] === 'CLOSED') w.fail();
        else if (d[0] === 'OK') w.done(d[2] === true || /^duplicate/.test(String(d[3] || '')));
      };
    });
  }

  async function openRelays(urls) {
    const got = await Promise.allSettled(urls.map(connect));
    const relays = got.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    // What only one server remembers is not enough to copy a whole community.
    if (relays.length < Math.min(2, urls.length)) {
      relays.forEach((r) => r.close());
      throw error('RELAYS');
    }
    return relays;
  }

  /** Everything the relays hold for a filter, page after page. */
  async function readAll(relays, filter) {
    const found = new Map();
    const answers = await Promise.all(relays.map(async (relay) => {
      let until = 0;
      const mine = new Set();
      try {
        for (let i = 0; i < MAX_PAGES; i += 1) {
          const list = await relay.read(Object.assign({}, filter, { limit: PAGE }, until ? { until } : {}));
          const fresh = list.filter((ev) => ev && ev.id && !mine.has(ev.id));
          fresh.forEach((ev) => { mine.add(ev.id); found.set(ev.id, ev); });
          if (!fresh.length) return true;
          until = Math.min(...list.map((ev) => ev.created_at));
        }
        return true;
      } catch (_e) {
        return false;
      }
    }));
    if (answers.filter(Boolean).length < Math.min(2, relays.length)) throw error('RELAYS');
    return Array.from(found.values()).filter((ev) => App.strictVerifyNostrEvent(ev) === true);
  }

  async function publish(relays, ev) {
    for (let i = 0; i < TRIES; i += 1) {
      const sent = await Promise.allSettled(relays.map((r) => r.send(ev)));
      if (sent.filter((r) => r.status === 'fulfilled' && r.value === true).length >= Math.min(2, relays.length)) return;
      await sleep(1500 * (i + 1));
    }
    throw error('PUBLISH');
  }

  // ---------------------------------------------------------------- what the old key signed

  const readers = () => ({ G: App.GroupControlState, M: App.MembershipState });

  /**
   * `signer`: the PIN service of a community that has one. There a signature of the admin key alone is worth nothing,
   * so only what the service approved is read.
   */
  async function read(relays, { tag, admin, signer }) {
    const { G, M } = readers();
    const approved = new Set(signer ? (await readAll(relays, { kinds: [KIND.APPROVED], authors: [signer], '#t': [tag] })).flatMap((ev) => tagsOf(ev, 'e')) : []);
    let service = '';
    const real = (ev) => !signer || approved.has(ev.id) || (!!service && ev.pubkey === service);
    const byAdmin = (await readAll(relays, { kinds: [KIND.CONTROL], authors: [admin], '#t': [tag] })).filter(real);
    let state = G.readOtherGroup(byAdmin, tag, admin);
    // There are records and they cannot be read: stopping is better than opening the community again empty.
    if (byAdmin.length && !state) throw error('READ');
    const own = await readAll(relays, { kinds: [KIND.PROFILE], authors: [admin] });
    const profile = own.sort((a, b) => b.created_at - a.created_at)[0] || null;
    const pin = (await readAll(relays, { kinds: [KIND.RECORD], authors: [admin], '#d': ['sos-pin:' + tag] })).sort((a, b) => b.created_at - a.created_at)[0] || null;
    const hasServer = (await readAll(relays, { kinds: [KIND.RECORD], authors: [admin], '#d': ['sos-server-v1:' + tag] })).sort((a, b) => b.created_at - a.created_at).slice(0, 1).some((ev) => /https:/.test(ev.content));
    if (!state) return { state: null, members: new Map(), removals: [], profile, pin, hasServer };
    const helpers = Object.keys(state.capabilities);
    if (helpers.length) {
      const more = (await readAll(relays, { kinds: [KIND.CONTROL], authors: helpers, '#t': [tag] })).filter(real);
      state = G.readOtherGroup(byAdmin.concat(more), tag, admin) || state;
    }
    service = Object.keys(state.capabilities).find((pk) => state.capabilities[pk].some((c) => SERVICE_CAPS.includes(c))) || '';
    const by = [admin].concat(Object.keys(state.capabilities));
    const memberEvents = (await readAll(relays, { kinds: [KIND.MEMBER], authors: by, '#t': [tag] })).filter(real);
    const kept = new Map();
    const status = M.readOtherGroup(memberEvents, state, kept);
    const members = new Map();
    status.forEach((s, pk) => {
      if (pk === admin || ['ACTIVE', 'BLOCKED', 'REMOVED'].indexOf(s) === -1) return;
      members.set(pk, { status: s, until: kept.get(pk) || 0 });
    });
    // The newest number of each member, so that nothing older can come after what the new key signs.
    const revision = new Map();
    memberEvents.forEach((ev) => {
      try {
        const b = JSON.parse(ev.content);
        const pk = String(b.memberPubkey || '');
        if (Number.isInteger(b.memberRevision)) revision.set(pk, Math.max(revision.get(pk) || 0, Math.min(b.memberRevision, 1e6)));
      } catch (_e) {}
    });
    const may = (pk) => pk === admin || (state.capabilities[pk] || []).includes('MODERATE_CONTENT');
    const removals = new Map();
    (await readAll(relays, { kinds: [KIND.REMOVAL], authors: by, '#t': [tag] })).forEach((ev) => {
      if (!may(ev.pubkey) || !real(ev)) return;
      try {
        const b = JSON.parse(ev.content);
        const id = tagsOf(ev, 'd')[0];
        // The owner's own posts are not removed by others.
        if (HEX64.test(id) && b.groupId === tag && b.targetEventId === id && HEX64.test(String(b.targetAuthorPubkey)) && (ev.pubkey === admin || b.targetAuthorPubkey !== admin)) removals.set(id, b);
      } catch (_e) {}
    });
    // The first version of the PIN service approved removals as plain deletions.
    if (signer) {
      (await readAll(relays, { kinds: [KIND.DELETE], authors: [admin], '#t': [tag] })).filter((ev) => approved.has(ev.id)).forEach((ev) => tagsOf(ev, 'e').forEach((id) => {
        if (HEX64.test(id) && !removals.has(id)) removals.set(id, { targetEventId: id });
      }));
    }
    return { state, members, revision, removals: Array.from(removals.values()), profile, pin, hasServer };
  }

  // ---------------------------------------------------------------- the same state, signed by the new key

  /** `sign(draft, extra)`: signs a draft and, where there is a PIN service, gets its approval too; gives the events to send. */
  async function write(relays, { tag, admin, old, stolen, signer }, from, sign, progress, memo) {
    const { M } = readers();
    // Trying again sends the very same records, so there are never two versions of one decision.
    const send = async (draft, extra) => {
      const key = draft.kind + ':' + tagsOf(draft, 'd')[0];
      if (!memo.has(key)) memo.set(key, await sign(draft, extra));
      for (const ev of memo.get(key)) await publish(relays, ev);
    };
    const before = from.state;
    const base = before && {
      schema: before.schema, version: before.version, groupId: tag, controlEpoch: 1, rootAdminPubkey: admin, capabilities: {},
      invitePolicy: before.invitePolicy, blockedPubkeys: [], membershipEpoch: before.membershipEpoch, groupSettings: before.groupSettings,
    };
    if (base && signer) base.admin2faSignerPubkey = signer;
    const controls = [];
    const control = (record) => {
      const created = now();
      controls.push(record);
      return { kind: KIND.CONTROL, created_at: created, tags: [['d', tag + ':' + record.controlEpoch], ['t', tag], ['sos-control', 'v1']], content: JSON.stringify(Object.assign({}, record, { createdAt: created })) };
    };
    const member = (pk, status, epoch, until) => {
      const created = now();
      const rev = ((from.revision && from.revision.get(pk)) || 0) + 1;
      const body = {
        schema: M.SCHEMA_NAME, version: M.SCHEMA_VERSION, groupId: tag, memberPubkey: pk, status, memberRevision: rev, controlEpochAtIssue: epoch,
        membershipEpoch: base.membershipEpoch, issuerPubkey: admin, transition: 'ROOT_SET_STATE', createdAt: created,
      };
      if (until) body.contentUntil = until;
      return {
        kind: KIND.MEMBER, created_at: created, content: JSON.stringify(body),
        tags: [['d', tag + ':' + pk + ':' + rev], ['p', pk], ['t', tag], ['t', 'sos-group-member'], ['status', status], ['member-revision', String(rev)],
          ['membership-epoch', String(base.membershipEpoch)], ['control-epoch', String(epoch)]],
      };
    };
    const jobs = [];
    const members = Array.from(from.members);
    const total = 4 + members.length + from.removals.length;
    let done = 0;
    const step = () => progress((done += 1) / total);

    if (before) {
      await send(control(base));
      step();
      // After a theft nobody keeps permissions that the thief may have given.
      const capabilities = {};
      Object.keys(before.capabilities).forEach((pk) => {
        const caps = before.capabilities[pk].filter((c) => !stolen || SERVICE_CAPS.includes(c));
        if (caps.length && pk !== admin && pk !== old) capabilities[pk] = caps;
      });
      const blockedPubkeys = before.blockedPubkeys.filter((pk) => pk !== admin && pk !== old);
      if (Object.keys(capabilities).length || blockedPubkeys.length) await send(control(Object.assign({}, base, { controlEpoch: 2, capabilities, blockedPubkeys })));
      step();
      const epoch = controls.length;
      await send(member(old, 'REMOVED', epoch, now()));
      step();
      members.forEach(([pk, m]) => { if (pk !== admin) jobs.push(() => send(member(pk, m.status, epoch, m.until))); });
      from.removals.forEach((b) => jobs.push(() => send({
        kind: KIND.REMOVAL, created_at: now(),
        tags: [['d', b.targetEventId], ['e', b.targetEventId], ['p', b.targetAuthorPubkey], ['k', String(Number(b.targetEventKind))], ['t', tag], ['t', 'sos-group-moderation'], ['control-epoch', String(epoch)]],
        content: JSON.stringify(Object.assign({}, b, { moderatorPubkey: admin, controlEpoch: epoch })),
      }, { target: b.targetEventId })));
    }
    const plain = async (draft) => publish(relays, await sign.plain(draft));
    if (from.profile) jobs.push(() => plain({ kind: KIND.PROFILE, created_at: now(), tags: (from.profile.tags || []).filter((t) => t[0] === 't'), content: from.profile.content }));
    if (from.pin) jobs.push(() => plain({ kind: KIND.RECORD, created_at: now(), tags: [['d', 'sos-pin:' + tag], ['t', 'sos-pin']], content: from.pin.content }));
    let at = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (at < jobs.length) {
        const job = jobs[at];
        at += 1;
        await job();
        step();
      }
    }));
  }

  /** Reads back what the other sites will read. Throws when something that should have moved is missing. */
  async function check(relays, { tag, admin, old, signer }, from) {
    if (!from.state) return;
    for (let i = 0; i < 5; i += 1) {
      if (i) await sleep(2500);
      const got = await read(relays, { tag, admin, signer }).catch(() => null);
      if (!got || !got.state || got.state.controlEpoch < 1) continue;
      const same = Array.from(from.members).every(([pk, m]) => pk === admin || (got.members.get(pk) || {}).status === m.status);
      const gone = (got.members.get(old) || {}).status === 'REMOVED';
      const removed = new Set(got.removals.map((b) => b.targetEventId));
      const blocked = from.state.blockedPubkeys.every((pk) => pk === admin || pk === old || got.state.blockedPubkeys.includes(pk));
      if (same && gone && blocked && from.removals.every((b) => removed.has(b.targetEventId))) return;
    }
    throw error('CHECK');
  }

  // ---------------------------------------------------------------- the PIN service of the main community

  const hexOf = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const bytesOf = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));

  function pinService(url, tag, sk) {
    let session = '';
    let derived = '';
    const post = async (path, body) => {
      for (let i = 0; ; i += 1) {
        const res = await fetch(url.replace(/\/$/, '') + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) }).catch(() => null);
        const out = res ? await res.json().catch(() => null) : null;
        if (out && out.result !== 'TEMPORARILY_UNAVAILABLE') return out;
        if (i >= TRIES) throw error('SERVICE');
        await sleep(2000 * (i + 1));
      }
    };
    const call = async (action, params) => {
      const text = JSON.stringify(params);
      const payload = hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
      // A new signature for every try: the service accepts each one once.
      return post('/v1/admin-pin/' + action, () => ({
        groupId: tag, params: text,
        auth: NT.finalizeEvent({
          kind: 27235, created_at: now(), content: '',
          tags: [['u', 'sos-admin-pin:v1:' + action], ['method', 'POST'], ['payload', payload], ['t', tag], ['nonce', hexOf(crypto.getRandomValues(new Uint8Array(16)))], ['sos-admin-pin', 'v1']],
        }, sk),
      }));
    };
    return {
      async health() {
        const res = await fetch(url.replace(/\/$/, '') + '/v1/health', { cache: 'no-store' }).catch(() => null);
        return res && res.ok ? res.json().catch(() => null) : null;
      },
      /** Sets the PIN of the new key, or opens a session with it when the page tries again. */
      async open(pin) {
        const p = await call('params', {});
        if (p.result !== 'OK') throw error('PIN_SERVICE');
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
        derived = hexOf(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytesOf(p.salt), iterations: Number(p.iterations) }, key, 256));
        const r = await call(p.enrolled ? 'verify' : 'enroll', p.enrolled ? { derived } : { derived, salt: p.salt });
        if (r.result !== 'OK' || !r.sessionId) throw error(r.code === 'WRONG_PIN' ? 'PIN_WRONG' : 'PIN_SERVICE');
        session = r.sessionId;
      },
      async approve(ev, target) {
        const params = Object.assign({ sessionId: session, event: ev }, target ? { target } : {});
        let r = await call('cosign', params);
        if (r.result === 'STEP_UP_REQUIRED') r = await call('cosign', Object.assign({ stepUp: derived }, params));
        if (r.result !== 'COSIGNED') throw error('APPROVE:' + (r.reason || r.code));
        if (ev.kind === KIND.CONTROL) {
          const i = await post('/v1/control/ingest', () => ({ groupId: tag, events: [ev], attestations: [r.attestation] }));
          if (i.result !== 'OK') throw error('APPROVE:' + i.status);
        }
        return r.attestation;
      },
      async index(part, groups) {
        const r = await call('cosign', { sessionId: session, index: { part, groups } });
        if (r.result !== 'COSIGNED' || !r.event) throw error('INDEX:' + r.code);
        return r.event;
      },
    };
  }

  // ----------------------------------------------------------------

  /**
   * opts: { tag, old, stolen, sk, relays, progress(0..1), memo: {}, pin?: { url, signer, code }, index?: parts }
   * `memo` is kept by the caller between tries.
   * Nothing changes for the community until its site says that the new key is the admin.
   */
  async function run(opts) {
    const admin = NT.getPublicKey(opts.sk);
    const signer = opts.pin ? opts.pin.signer : '';
    const who = { tag: opts.tag, admin, old: opts.old, stolen: opts.stolen === true, signer };
    const relays = await openRelays(opts.relays);
    try {
      const memo = opts.memo;
      const from = memo.from || (memo.from = await read(relays, { tag: opts.tag, admin: opts.old, signer }));
      memo.events = memo.events || new Map();
      memo.hasServer = from.hasServer;
      opts.progress(0.1);
      const service = opts.pin ? pinService(opts.pin.url, opts.tag, opts.sk) : null;
      if (service) await service.open(opts.pin.code);
      const posts = new Map();
      if (service && from.removals.length) {
        const ids = from.removals.map((b) => b.targetEventId);
        for (let i = 0; i < ids.length; i += 100) (await readAll(relays, { ids: ids.slice(i, i + 100) })).forEach((ev) => posts.set(ev.id, ev));
        // What was deleted from the servers needs no removal any more.
        from.removals = from.removals.filter((b) => posts.has(b.targetEventId) && posts.get(b.targetEventId).pubkey !== admin).map((b) => {
          const post = posts.get(b.targetEventId);
          return b.schema ? b : { schema: 'sos-group-moderation', version: 1, groupId: opts.tag, targetEventId: post.id, targetEventKind: post.kind, targetAuthorPubkey: post.pubkey, action: 'hide' };
        });
      }
      const sign = async (draft, extra) => {
        const ev = NT.finalizeEvent(draft, opts.sk);
        return service ? [ev, await service.approve(ev, extra && extra.target ? posts.get(extra.target) : null)] : [ev];
      };
      sign.plain = async (draft) => NT.finalizeEvent(draft, opts.sk);
      await write(relays, who, from, sign, (p) => opts.progress(0.1 + p * 0.8), memo.events);
      if (service && opts.index) for (const part of Object.keys(opts.index)) await publish(relays, await service.index(part, opts.index[part]));
      await check(relays, who, from);
      opts.progress(1);
      return { admin, members: from.members.size, managed: !!from.state };
    } finally {
      relays.forEach((r) => r.close());
    }
  }

  window.SosAdminKeyChange = Object.freeze({ run, read, openRelays, health: (url) => pinService(url, '', null).health() });
})(window);
