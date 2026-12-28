/**
 * Package 898 — First group (israel-network) network-backed authority.
 *
 * Signed kind-39001 control events and kind-39003 membership events are fetched from the configured
 * relay pool and fed through the canonical stores (GroupControlState / MembershipState), which re-verify
 * every event (id, signature, kind, group binding, schema, issuer authority, chain / revision order).
 * localStorage stays a cache of signed events; it is never trusted on its own.
 *
 * Privileged first-group actions call reconcile() first and fail closed when no relay confirms the
 * current state (EOSE), when control is not VERIFIED, or on control conflict.
 *
 * Join admission is not decided here: single-use invites are consumed only by the canonical first-group
 * admission service (first-group-admission-client.js), which atomically claims the invite and signs the
 * membership proof with its ROOT-delegated key. No client-side / relay-order approval fallback exists.
 */
(function initFirstGroupNetworkAuthority(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});

  const GROUP_ID = ((globalThis.SOS_GROUP && globalThis.SOS_GROUP.networkTag) || 'israel-network');
  const KIND_CONTROL = 39001;
  const KIND_MEMBERSHIP = 39003;
  const KIND_ATTESTATION = 39004;
  const MAX_ATTESTATIONS = 60000;
  const QUERY_TIMEOUT_MS = 6000;
  const CONNECT_TIMEOUT_MS = 4000;
  /** New approvals arrive through the live subscription; this only repairs a subscription that died silently. */
  const POLL_INTERVAL_MS = 60000;
  /** While the live subscription is open on every connected relay. */
  const LIVE_POLL_INTERVAL_MS = 5 * 60000;
  /** Until the first good answer, and after a failed one, it is tried again sooner. */
  const RETRY_INTERVAL_MS = 15000;
  /** Re-asked on every answer / on the first answer of a visit: covers late events and devices with a wrong clock. */
  const OVERLAP_SEC = 3600;
  const FIRST_OVERLAP_SEC = 2 * 86400;
  /** The whole list is read again this often, in case a relay missed something. The main admin also repairs the relays. */
  const FULL_AGE_SEC = 3 * 86400;
  const FULL_AGE_ROOT_SEC = 86400;
  const FULL_RETRY_MS = 120000;
  const LIVE_DEBOUNCE_MS = 150;

  const NETWORK_AUTHORITY_MODEL =
    'Relays are transport. Authority = deterministic reconstruction of every valid signed 39001/39003 event ' +
    'fetched from the relay pool (plus locally held signed events), re-verified by the canonical stores.';
  const DOUBLE_REDEEM_MODEL =
    'Single-use invite redemption is serialized by the canonical admission service: one Durable Object per ' +
    'invite performs an atomic UNUSED -> CLAIMED compare-and-set; relays and clients never pick a winner.';

  const state = {
    status: 'IDLE',
    everSynced: false,
    lastOkAt: 0,
    lastError: null,
    relaysOk: 0,
    relaysTotal: 0,
    lastCodes: [],
    lastLatencyMs: null,
    controlEvents: 0,
    membershipEvents: 0,
    fingerprint: '',
  };
  const networkEvents = new Map();
  const attestations = new Map();
  /** Not yet handed to the canonical stores. */
  let freshMembership = [];
  let freshAttestations = [];
  /** Refused membership events; tried again when a new co-signature arrives. */
  let refused = new Map();
  let appliedControl = '';
  let sync = null;
  let sessionSynced = false;
  let fullTriedAt = 0;
  let inflight = null;
  let started = false;
  let pollTimer = null;
  let liveSub = null;
  let liveTimer = null;

  function isV2() {
    return window.SOS_ACCESS_CONTROL_V2 === true;
  }
  function GCS() {
    return App.GroupControlState || window.SosGroupControlState || null;
  }
  function MS() {
    return App.MembershipState || window.SosMembershipState || null;
  }
  function relayList() {
    const list = typeof App.getWritableRelays === 'function' ? App.getWritableRelays() : App.relayUrls;
    return Array.isArray(list) ? list.filter((u) => typeof u === 'string' && u) : [];
  }

  function notify(reason) {
    try {
      window.dispatchEvent(new CustomEvent('sos-first-group-state-changed', { detail: { reason } }));
    } catch (_e) {}
  }

  /** nostr-tools 2.7.2 keeps a relay whose first connect failed with a permanently rejected promise; evict it so a later attempt reconnects. */
  function dropDeadRelay(pool, url) {
    try {
      const map = pool.relays;
      if (!map || typeof map.forEach !== 'function') return;
      const base = String(url).replace(/\/+$/, '');
      map.forEach((r, key) => {
        if (String(key).replace(/\/+$/, '') === base && !(r && r.connected === true)) map.delete(key);
      });
    } catch (_e) {}
  }

  /**
   * A relay that went silent may hold a dead socket after a network drop; evict it so the next query reconnects.
   * Only a dead one: closing the shared connection also ends every other subscription of the page (chat, live broadcasts…).
   */
  function evictRelay(pool, url, relay) {
    try {
      if (relay && typeof relay.close === 'function') relay.close();
    } catch (_e) {}
    try {
      const base = String(url).replace(/\/+$/, '');
      pool.relays.forEach((r, key) => {
        if (String(key).replace(/\/+$/, '') === base && r === relay) pool.relays.delete(key);
      });
    } catch (_e) {}
  }

  /** One relay: resolves { ok } only after EOSE, so a silent or failed relay never counts as confirmation. */
  async function queryRelay(url, filters, timeoutMs) {
    const pool = App.pool;
    if (!pool || typeof pool.ensureRelay !== 'function') return { ok: false, events: [], code: 'NO_POOL' };
    let relay;
    try {
      relay = await pool.ensureRelay(url, { connectionTimeout: CONNECT_TIMEOUT_MS });
    } catch (_e) {
      dropDeadRelay(pool, url);
      return { ok: false, events: [], code: 'CONNECT_FAILED' };
    }
    return new Promise((resolve) => {
      const events = [];
      let settled = false;
      let sub = null;
      let heard = false;
      const socket = relay.ws;
      const hear = () => { heard = true; };
      try { if (socket) socket.addEventListener('message', hear); } catch (_e) {}
      const finish = (ok, code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          if (sub) sub.close();
        } catch (_e) {}
        try { if (socket) socket.removeEventListener('message', hear); } catch (_e) {}
        // A connected server that refused the question has answered it.
        const alive = relay.connected === true && (heard || String(code).indexOf('CLOSED') === 0);
        if (!ok && !alive) evictRelay(pool, url, relay);
        resolve({ ok, events, code });
      };
      // Silence is what fails a relay; a long answer over a slow connection may take longer than that.
      const hardStop = Date.now() + 60000;
      let timer = setTimeout(() => finish(false, 'TIMEOUT'), timeoutMs);
      try {
        sub = relay.subscribe(filters, {
          // nostr-tools fires oneose on its own timer (4.4s default); keep it past ours so silence never counts as EOSE.
          eoseTimeout: timeoutMs + 60000,
          onevent(ev) {
            events.push(ev);
            if (settled || Date.now() > hardStop) return;
            clearTimeout(timer);
            timer = setTimeout(() => finish(false, 'TIMEOUT'), timeoutMs);
          },
          oneose() {
            finish(true, 'EOSE');
          },
          onclose(reason) {
            finish(false, 'CLOSED:' + String(reason || '').slice(0, 60));
          },
        });
      } catch (_e2) {
        finish(false, 'SUBSCRIBE_FAILED');
      }
    });
  }

  async function fetchFromRelays(filters, timeoutMs) {
    const relays = relayList();
    const results = await Promise.all(relays.map((u) => queryRelay(u, filters, timeoutMs || QUERY_TIMEOUT_MS)));
    const byId = new Map();
    let ok = 0;
    results.forEach((r) => {
      if (r.ok) ok++;
      r.events.forEach((ev) => {
        if (ev && ev.id && !byId.has(ev.id)) byId.set(ev.id, ev);
      });
    });
    return { relaysOk: ok, relaysTotal: relays.length, events: Array.from(byId.values()), codes: results.map((r) => r.code) };
  }

  /** Admin 2FA attestations are fetched only when enforcement is on or the deployment requires attestations. */
  function admin2faActive() {
    const A = App.Admin2faProtocol;
    const C = App.Admin2faClient;
    return !!((A && A.isEnforced()) || (C && typeof C.required === 'function' && C.required()));
  }

  /** Control records come first and on their own: without them nothing else can be verified. */
  function authorityFilters() {
    const f = [
      { kinds: [KIND_CONTROL], '#t': [GROUP_ID] },
      { kinds: [KIND_MEMBERSHIP], '#t': [GROUP_ID] },
    ];
    if (admin2faActive()) f.push({ kinds: [KIND_ATTESTATION], '#t': [GROUP_ID] });
    return f;
  }

  // ---------------------------------------------------------------- saved copy (signed events, verified again on use)

  const RS = () => App.RelaySync;
  const eventStore = () => (sync = sync || (RS() ? { store: RS().store('group:' + GROUP_ID), cursors: null } : null));

  async function loadSaved() {
    const s = eventStore();
    if (!s || s.cursors) return;
    const [rows, meta] = await Promise.all([s.store.rows(), s.store.meta('cursors')]);
    const list = (rows || []).map((r) => r && r.ev).filter((ev) => ev && ev.id && ev.sig);
    // Only events whose signature this browser verified were saved; the content hash is still recomputed on every use.
    list.forEach((ev) => {
      if (typeof App.rememberVerifiedSignature === 'function') App.rememberVerifiedSignature(ev.id, ev.sig);
      take(ev);
    });
    // Without the events themselves, "already read until…" would leave a hole.
    s.cursors = RS().cursors(list.length ? meta : null);
    if (list.length) {
      const applied = applyEventSet();
      if (applied.ok && applied.changed) notify('saved');
    }
  }

  /** Strangers can publish anything under the group's tag; only what an authority of the group signed is worth keeping. */
  function worthSaving(ev, authorities) {
    const A = App.Admin2faProtocol;
    if (ev.kind === KIND_ATTESTATION) return !!A && ev.pubkey === A.activeSignerPubkey();
    return authorities.has(ev.pubkey) || (ev.kind === KIND_MEMBERSHIP && !refused.has(ev.id));
  }

  /** The main admin and everyone who ever held a permission: if one is given back, their old decisions count again. */
  function everAuthorized(st) {
    const out = new Set([String(st.rootAdminPubkey)]);
    const g = GCS();
    const chain = typeof g.getVerifiedControlChain === 'function' ? g.getVerifiedControlChain(GROUP_ID) || [] : [];
    chain.map((c) => c && c.record).concat([st]).forEach((r) => Object.keys((r && r.capabilities) || {}).forEach((pk) => out.add(pk)));
    return out;
  }

  async function saveNew(events) {
    const s = eventStore();
    const st = verifiedControl();
    if (!s || !st) return;
    const authorities = everAuthorized(st);
    const rows = events.filter((ev) => worthSaving(ev, authorities) && App.strictVerifyNostrEvent(ev) === true).map((ev) => ({ id: ev.id, ev }));
    await s.store.put(rows);
    if (s.cursors) await s.store.setMeta('cursors', s.cursors.state);
  }

  /** Adds an event to the working set. Returns true when it was not known yet. */
  function take(ev) {
    if (!ev || !ev.id) return false;
    if (ev.kind === KIND_ATTESTATION) {
      if (!keepAttestation(ev)) return false;
      freshAttestations.push(ev);
      return true;
    }
    if ((ev.kind !== KIND_CONTROL && ev.kind !== KIND_MEMBERSHIP) || networkEvents.has(ev.id)) return false;
    networkEvents.set(ev.id, ev);
    if (ev.kind === KIND_MEMBERSHIP) freshMembership.push(ev);
    return true;
  }

  function keepAttestation(ev) {
    if (!ev || ev.kind !== KIND_ATTESTATION || !ev.id || attestations.has(ev.id)) return false;
    if (attestations.size >= MAX_ATTESTATIONS) attestations.delete(attestations.keys().next().value);
    attestations.set(ev.id, ev);
    return true;
  }

  const LOCAL_ATTESTATIONS_KEY = 'sos_group_attestations_v1_' + GROUP_ID;
  const MAX_LOCAL_ATTESTATIONS = 500;
  let localAttestationsLoaded = false;
  /** Untrusted input like any relay event: the protocol store verifies every co-signature. */
  function loadLocalAttestations() {
    if (localAttestationsLoaded) return;
    localAttestationsLoaded = true;
    try {
      const rows = JSON.parse(window.localStorage.getItem(LOCAL_ATTESTATIONS_KEY) || '[]');
      if (Array.isArray(rows)) rows.slice(0, MAX_LOCAL_ATTESTATIONS).forEach(take);
    } catch (_e) {}
  }

  function localControlEvents() {
    try {
      const raw = window.localStorage.getItem('sos_group_control_v1_' + GROUP_ID);
      const parsed = raw ? JSON.parse(raw) : null;
      return (parsed && Array.isArray(parsed.rows) ? parsed.rows : []).map((r) => r && r.event).filter(Boolean);
    } catch (_e) {
      return [];
    }
  }

  function verifiedControl() {
    const g = GCS();
    if (!g || g.getStatus(GROUP_ID) !== 'VERIFIED') return null;
    const st = g.getVerifiedControlState(GROUP_ID);
    return st && st.verified === true && st.groupId === GROUP_ID ? st : null;
  }

  /**
   * Deterministic apply of the accumulated signed event set (network + locally held). While the control state is the same,
   * only new events are handed over: every event is judged against the current control alone, so the result equals a full
   * rebuild. A changed control state always rebuilds everything.
   */
  function applyEventSet() {
    const g = GCS();
    const m = MS();
    if (!g || !m) return { ok: false, code: 'STORES_MISSING' };
    const A = App.Admin2faProtocol;
    let attested = 0;
    if (A && freshAttestations.length && A.activeSignerPubkey()) {
      A.ingestAttestations(freshAttestations);
      // Counted even when the feed stored them first: what waited for them has not been judged again yet.
      attested = freshAttestations.length;
      freshAttestations = [];
    }
    const control = [];
    networkEvents.forEach((ev) => {
      if (ev.kind === KIND_CONTROL) control.push(ev);
    });
    const seenControl = new Set(control.map((e) => e.id));
    localControlEvents().forEach((ev) => {
      if (!seenControl.has(ev.id)) control.push(ev);
    });
    control.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const controlKey = control.map((e) => e.id).join(',');
    if (control.length && (controlKey !== state.controlKey || attested || g.getStatus(GROUP_ID) !== 'VERIFIED')) {
      g.ingestControlEvents(control, { groupId: GROUP_ID });
      state.controlKey = controlKey;
    }
    const status = g.getStatus(GROUP_ID);
    if (status === 'CONTROL_CONFLICT') return { ok: false, code: 'CONTROL_CONFLICT' };
    const st = verifiedControl();
    if (!st) return { ok: false, code: 'NO_VERIFIED_CONTROL' };
    let changed = attested > 0;
    let outcomes;
    if (appliedControl !== st.eventId) {
      const membership = new Map();
      networkEvents.forEach((ev) => {
        if (ev.kind === KIND_MEMBERSHIP) membership.set(ev.id, ev);
      });
      (m.exportMembershipEvents(GROUP_ID) || []).forEach((ev) => {
        if (!membership.has(ev.id)) membership.set(ev.id, ev);
        take(ev);
      });
      const r = m.rebuildFromEvents(Array.from(membership.values()), st);
      if (!r.ok) return { ok: false, code: r.code };
      outcomes = r.outcomes;
      refused = new Map();
      appliedControl = st.eventId;
      changed = true;
    } else {
      const list = freshMembership.concat(attested ? Array.from(refused.values()) : []);
      outcomes = list.length ? m.ingestMembershipEvents(list, st) : [];
      if (outcomes.some((o) => o.ok)) changed = true;
    }
    freshMembership = [];
    outcomes.forEach((o) => {
      if (o.ok) refused.delete(o.eventId);
      else if (networkEvents.has(o.eventId)) refused.set(o.eventId, networkEvents.get(o.eventId));
    });
    state.controlEvents = control.length;
    state.membershipEvents = networkEvents.size - (seenControl.size || 0);
    return { ok: true, changed, controlEpoch: st.controlEpoch };
  }

  function isRootDevice() {
    const f = App.FirstGroupAdmin || window.SosFirstGroupAdmin;
    return !!f && App.guestMode !== true && f.isConfiguredRoot(App.publicKey);
  }

  /** Everything the first time (and every few days); otherwise only what is newer than each relay's last answer. */
  async function fetchAuthority() {
    const s = eventStore();
    const sentAt = RS().nowSec();
    const root = isRootDevice();
    const stale = s.cursors.isStale(root ? FULL_AGE_ROOT_SEC : FULL_AGE_SEC);
    const saved = s.cursors.state;
    const needed = stale || (admin2faActive() && !saved.attested);
    const full = needed && (!sessionSynced || Date.now() - fullTriedAt > FULL_RETRY_MS);
    if (full) fullTriedAt = Date.now();
    const overlap = sessionSynced && saved.fullAt ? OVERLAP_SEC : FIRST_OVERLAP_SEC;
    const res = await RS().pull({
      relays: relayList(),
      query: queryRelay,
      filters: authorityFilters(),
      sinceOf: (url) => (full ? 0 : s.cursors.sinceOf(url, overlap) || sentAt - overlap),
      deep: full && root ? 99 : 2,
      timeoutMs: QUERY_TIMEOUT_MS,
    });
    res.full = full;
    res.sentAt = sentAt;
    res.since = full ? 0 : sentAt - overlap;
    return res;
  }

  async function doReconcile(reason) {
    if (!isV2()) return { ok: false, code: 'V2_OFF' };
    if (!RS()) return { ok: false, code: 'NETWORK_AUTHORITY_UNVERIFIED', detail: 'RELAY_SYNC_MISSING' };
    const t0 = Date.now();
    if (!state.everSynced) state.status = 'LOADING';
    loadLocalAttestations();
    await loadSaved();
    let res = await fetchAuthority();
    if (res.relaysOk === 0 && res.codes.some((c) => /^(TIMEOUT|CLOSED|SUBSCRIBE_FAILED|CONNECT_FAILED)/.test(String(c)))) {
      // Dead relays were evicted above; one fresh attempt covers sockets lost in a network drop. Still fails closed.
      fullTriedAt = 0;
      await new Promise((r) => setTimeout(r, 300));
      res = await fetchAuthority();
    }
    state.lastCodes = res.codes.slice(0, 8);
    state.relaysOk = res.relaysOk;
    state.relaysTotal = res.relaysTotal;
    if (res.relaysOk === 0) {
      state.status = 'FAILED';
      state.lastError = 'RELAY_UNAVAILABLE';
      notify('network-failed');
      return { ok: false, code: 'NETWORK_AUTHORITY_UNVERIFIED', detail: 'RELAY_UNAVAILABLE', codes: res.codes };
    }
    const unseen = res.events.filter((ev) => !networkEvents.has(ev.id) && !attestations.has(ev.id));
    if (unseen.length > 50) await RS().verifyAll(unseen);
    unseen.forEach(take);
    const applied = applyEventSet();
    state.lastLatencyMs = Date.now() - t0;
    if (!applied.ok) {
      state.status = 'FAILED';
      state.lastError = applied.code;
      notify('network-failed');
      return { ok: false, code: 'NETWORK_AUTHORITY_UNVERIFIED', detail: applied.code };
    }
    const first = !state.everSynced;
    state.status = 'SYNCED';
    state.everSynced = true;
    state.lastOkAt = Date.now();
    state.lastError = null;
    sessionSynced = true;
    if (!res.full || res.complete) sync.cursors.done(res.answered, res.sentAt, res.full);
    if (res.full && res.complete) sync.cursors.state.attested = admin2faActive();
    if (unseen.length || res.full) saveNew(unseen).catch(() => {});
    if (applied.changed || first) notify('network');
    if (started) startLive();
    pushControlToAdmission();
    if (res.complete) republishMissing(res.events, res.since);
    return { ok: true, code: 'SYNCED', controlEpoch: applied.controlEpoch, relaysOk: res.relaysOk, latencyMs: state.lastLatencyMs };
  }

  /**
   * Public relays may drop old events, and then new visitors cannot verify the group at all. The main admin's device
   * holds the full signed set, so it re-sends (each event once per session) what no relay returned: already signed, unchanged.
   * `since` is what the relays were asked for; older events were not asked for, so they are not missing.
   */
  const resent = new Set();
  function republishMissing(fetched, since) {
    const m = MS();
    if (!m || !isRootDevice() || !App.pool) return;
    const onRelays = new Set((fetched || []).map((ev) => ev.id));
    const mine = new Map();
    const A = App.Admin2faProtocol;
    localControlEvents()
      .concat(m.exportMembershipEvents(GROUP_ID) || [])
      .forEach((ev) => {
        if (!ev || !ev.id) return;
        mine.set(ev.id, ev);
        if (A && typeof A.attestationsFor === 'function') A.attestationsFor(ev.id).forEach((a) => mine.set(a.id, a));
      });
    try {
      // The co-signatures are needed to verify the group and are kept nowhere else on this device.
      const atts = Array.from(mine.values()).filter((ev) => ev.kind === KIND_ATTESTATION).slice(-MAX_LOCAL_ATTESTATIONS);
      window.localStorage.setItem(LOCAL_ATTESTATIONS_KEY, JSON.stringify(atts));
    } catch (_e) {}
    const missing = Array.from(mine.values()).filter((ev) => ev.created_at > (since || 0) && !onRelays.has(ev.id) && !resent.has(ev.id)).slice(0, 300);
    if (!missing.length) return;
    console.log('[GROUP] re-sending group state missing from relays', { count: missing.length });
    missing.forEach((ev) => {
      resent.add(ev.id);
      try {
        const r = App.pool.publish(relayList(), ev);
        (Array.isArray(r) ? r : [r]).forEach((p) => Promise.resolve(p).catch(() => {}));
      } catch (_e) {}
    });
  }

  /** Concurrent callers share one fetch; every call after it finishes fetches again. */
  function reconcile(reason) {
    if (inflight) return inflight;
    inflight = doReconcile(reason || 'manual').finally(() => {
      inflight = null;
    });
    return inflight;
  }

  let lastPollAt = 0;
  const liveUnsaved = [];
  function onLiveEvent(ev) {
    if (!take(ev)) return;
    liveUnsaved.push(ev);
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      const applied = applyEventSet();
      saveNew(liveUnsaved.splice(0)).catch(() => {});
      if (applied.ok) {
        state.status = 'SYNCED';
        state.lastOkAt = Date.now();
        // The first record of a new group arrived here before any full answer: read the group properly right away.
        if (!state.everSynced) reconcile('first-record');
        if (applied.changed) notify('network-live');
        pushControlToAdmission();
      }
    }, LIVE_DEBOUNCE_MS);
  }

  let liveFilters = null;
  /** New rules and approvals arrive by themselves on every connected relay. */
  const liveServed = () => !!liveSub && typeof App.relaysServe === 'function' && App.relaysServe(liveFilters, relayList());

  function startLive() {
    if (liveSub || !App.pool || typeof App.pool.subscribeMany !== 'function') return;
    try {
      const filters = (liveFilters = [
        {
          kinds: admin2faActive() ? [KIND_CONTROL, KIND_MEMBERSHIP, KIND_ATTESTATION] : [KIND_CONTROL, KIND_MEMBERSHIP],
          '#t': [GROUP_ID],
          since: Math.floor(Date.now() / 1000) - 5,
        },
      ]);
      liveSub = App.pool.subscribeMany(relayList(), filters, {
        onevent(ev) {
          onLiveEvent(ev);
        },
        onclose() {
          if (filters === liveFilters) liveSub = null;
        },
      });
    } catch (_e) {
      liveSub = null;
    }
  }

  function stopLive() {
    try {
      if (liveSub) liveSub.close();
    } catch (_e) {}
    liveSub = null;
  }

  // ---------------------------------------------------------------- admission service feed

  /** Keeps the admission service's control view current (signed events only; it re-verifies everything). */
  let pushedTip = '';
  function pushControlToAdmission() {
    const adm = App.FirstGroupAdmission || window.SosFirstGroupAdmission;
    const st = verifiedControl();
    if (!adm || !adm.configured() || !st || st.eventId === pushedTip) return Promise.resolve(null);
    const events = [];
    const seen = new Set();
    networkEvents.forEach((ev) => {
      if (ev.kind === KIND_CONTROL && !seen.has(ev.id)) {
        seen.add(ev.id);
        events.push(ev);
      }
    });
    localControlEvents().forEach((ev) => {
      if (!seen.has(ev.id)) {
        seen.add(ev.id);
        events.push(ev);
      }
    });
    const tip = st.eventId;
    const A = App.Admin2faProtocol;
    const atts = [];
    if (A && typeof A.attestationsFor === 'function') {
      events.forEach((ev) => A.attestationsFor(ev.id).forEach((a) => atts.push(a)));
    }
    return adm
      .syncControl(events, atts)
      .then((r) => {
        if (r && r.result === 'OK') pushedTip = tip;
        return r;
      })
      .catch(() => null);
  }

  /** Kept for API compatibility: client-side / relay-order join approval no longer exists. */
  async function maybeApproveJoins() {
    return { ok: false, code: 'UNSERIALIZED_FALLBACK_DISABLED' };
  }

  // ---------------------------------------------------------------- lifecycle

  function start() {
    if (!isV2()) return;
    if (!started) {
      started = true;
      window.addEventListener('online', () => reconcile('online'));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && isV2()) reconcile('visible');
      });
      pollTimer = setInterval(() => {
        const waiting = !state.everSynced || state.status === 'FAILED';
        if (!waiting && Date.now() - lastPollAt < (liveServed() ? LIVE_POLL_INTERVAL_MS : POLL_INTERVAL_MS)) return;
        if (!isV2() || document.visibilityState === 'hidden') return;
        lastPollAt = Date.now();
        if (liveSub && !liveServed()) {
          stopLive();
          startLive();
        }
        reconcile('poll');
      }, RETRY_INTERVAL_MS);
    }
    startLive();
    reconcile('start');
  }

  function stop() {
    clearInterval(pollTimer);
    pollTimer = null;
    started = false;
    stopLive();
  }

  function status() {
    return Object.freeze(Object.assign({}, state));
  }

  function isSynced() {
    return state.everSynced === true && state.status === 'SYNCED';
  }

  const api = Object.freeze({
    GROUP_ID,
    NETWORK_AUTHORITY_MODEL,
    DOUBLE_REDEEM_MODEL,
    LOCAL_CACHE_IS_AUTHORITY: false,
    NETWORK_STATE_AUTHORITATIVE: true,
    UNSERIALIZED_FALLBACK_ENABLED: false,
    reconcile,
    fetchFromRelays,
    queryRelay,
    relayList,
    maybeApproveJoins,
    pushControlToAdmission,
    start,
    stop,
    status,
    isSynced,
  });

  App.FirstGroupNetworkAuthority = api;
  window.SosFirstGroupNetworkAuthority = api;

  const boot = () => {
    if (isV2()) start();
  };
  window.addEventListener('sos-feature-flags-ready', boot);
  window.addEventListener('sos-access-control-v2-local', boot);
  window.addEventListener('sos-identity-ready', () => {
    if (isV2()) reconcile('identity');
  });
})(typeof window !== 'undefined' ? window : globalThis);
