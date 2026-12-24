/**
 * פנייה ראשונה, תשובה וחסימה ב-SO CALL.
 *
 * 1. פנייה ראשונה היא הודעת טקסט מוצפנת שעוברת בשרתים בלבד. אצל המקבל מופיע רק כרטיס "רוצה לשלוח לך הודעה".
 * 2. "הצגת ההודעה" פותחת אותה אצל המקבל בלבד: שום אישור, קריאה או "מחובר/ת" לא יוצאים מהמכשיר שלו.
 * 3. רק תשובה פותחת חיבור ישיר (שבו כל צד רואה את ה-IP של השני), שיחות וקבצים.
 *
 * ההחלטה נשמרת במכשיר. רשימת החסומים נשמרת גם מוצפנת ברשת, כדי שתחזור בכל התחברות.
 */
(function initChatConsent(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const STORE = 'sos_chat_consent_v1_';
  const LIST_KIND = 30078;
  const LIST_D = 'sos-chat-privacy-v1';
  const SW_CACHE = 'sos-chat-privacy';
  const HEX64 = /^[0-9a-f]{64}$/;
  const CONTROL = /^sos-consent-(request|accept|block|unblock)-/;
  const DECLINE_SEC = 7 * 86400; // אחרי דחייה אותו אדם לא יכול לבקש שוב שבוע
  const MAX_FIRST = 3; // הודעות עד שמגיעה תשובה
  const MAX_UNANSWERED = 10; // כמה הודעות מוצגות ממי שעוד לא עניתי לו
  const MAX_REQUESTS = 100;
  const MAX_HELD = 20;

  const norm = (pk) => String(pk || '').trim().toLowerCase();
  const nowSec = () => Math.floor(Date.now() / 1000);
  const self = () => (App.guestMode === true ? '' : norm(App.publicKey));

  let owner = '';
  let store = { m: false, p: {} };
  const deviceOwner = new Map(); // linked device -> account
  const held = new Map(); // peer -> events that wait for approval
  let readyFor = '';
  let readyPromise = null;

  function readStore(pk) {
    try {
      const s = JSON.parse(window.localStorage.getItem(STORE + pk) || 'null');
      if (s && s.p && typeof s.p === 'object') return s;
    } catch (_e) {}
    return { m: false, p: {} };
  }

  function sync() {
    const pk = self();
    if (pk === owner) return pk;
    owner = pk;
    store = pk ? readStore(pk) : { m: false, p: {} };
    held.clear();
    if (pk) tellServiceWorker();
    return pk;
  }

  function save() {
    if (!owner) return;
    try {
      window.localStorage.setItem(STORE + owner, JSON.stringify(store));
    } catch (_e) {}
  }

  /** Linked devices count as the account that owns them. */
  function account(pk) {
    const k = norm(pk);
    if (deviceOwner.has(k)) return deviceOwner.get(k);
    const owners = window.__sosVerifiedDeviceOwners;
    if (owners && HEX64.test(norm(owners[k]))) return norm(owners[k]);
    const S = window.SosAccountSession;
    const known = S && typeof S.verifiedAccountOf === 'function' ? norm(S.verifiedAccountOf(k)) : '';
    return HEX64.test(known) ? known : k;
  }

  const rec = (pk) => store.p[pk] || null;

  /** ok | none | in (wrote to me) | view (I read it, did not answer) | sent (I wrote, no answer yet) | no (I declined) | blocked */
  function status(pk) {
    const me = sync();
    const k = account(pk);
    if (!me || !HEX64.test(k)) return 'none';
    if (k === me) return 'ok';
    const r = rec(k);
    return r ? r.s : 'none';
  }

  const allows = (pk) => status(pk) === 'ok';
  const isBlocked = (pk) => status(pk) === 'blocked';
  const isStranger = (pk) => ['in', 'view', 'blocked', 'no'].indexOf(status(pk)) !== -1;
  const keep = (s) => (['ok', 'view', 'sent'].indexOf(s) !== -1 ? s : '');

  async function allowsAsync(pk) {
    await ready();
    if (allows(pk)) return true;
    if (isBlocked(pk)) return false;
    const S = window.SosAccountSession;
    const k = norm(pk);
    if (!HEX64.test(k) || !S || typeof S.canonicalPeer !== 'function') return false;
    const owns = norm(await Promise.resolve(S.canonicalPeer(k)).catch(() => ''));
    if (!HEX64.test(owns) || owns === k) return false;
    deviceOwner.set(k, owns);
    return allows(k);
  }

  function emit(peer) {
    try {
      window.dispatchEvent(new CustomEvent('sos-chat-consent', { detail: { peer, status: status(peer) } }));
    } catch (_e) {}
  }

  function set(peer, s, at, extra) {
    const prev = rec(peer) || {};
    store.p[peer] = Object.assign({ s, at: at || nowSec() }, prev.x ? { x: 1 } : {}, extra || {});
    save();
    emit(peer);
  }

  // ---------------------------------------------------------------- הפעלה ראשונה

  const realMessages = (peer) =>
    ((typeof App.getChatMessages === 'function' && App.getChatMessages(peer)) || []).filter(
      (m) => m && m.status !== 'waiting' && !(typeof App.isSystemChatMessage === 'function' && App.isSystemChatMessage(m))
    );

  function ready() {
    const me = sync();
    if (!me) return Promise.resolve();
    if (readyFor === me && readyPromise) return readyPromise;
    readyFor = me;
    readyPromise = (async () => {
      if (App.chatStateReady) await Promise.race([App.chatStateReady, new Promise((r) => setTimeout(r, 8000))]);
      if (sync() !== me) return;
      // הודעות שחיכו לאישור בגרסה הקודמת נשלחות עכשיו.
      Object.keys(store.p).forEach((pk) => { if (store.p[pk].s === 'out') Object.assign(store.p[pk], { s: 'sent', w: 1 }); });
      if (store.m) return save();
      // שיחות שכבר היו לפני העדכון ממשיכות כרגיל.
      const contacts = App.chatState && App.chatState.contacts;
      if (contacts) {
        Array.from(contacts.keys()).forEach((pk) => {
          const k = account(pk);
          if (k !== me && HEX64.test(k) && !rec(k) && realMessages(k).length) store.p[k] = { s: 'ok', at: 1 };
        });
      }
      store.m = true;
      save();
    })();
    return readyPromise;
  }

  // ---------------------------------------------------------------- פנייה יוצאת

  /**
   * Called before a message leaves. Returns null when it must not be sent,
   * otherwise { relayOnly } - a first contact never tries a direct connection.
   */
  async function beforeSend(peerPubkey, hasFile) {
    const peer = account(peerPubkey);
    await ready();
    const s = status(peer);
    if (s === 'blocked') return null;
    if (s === 'ok') return { relayOnly: false };
    if (hasFile) return null;
    if (s === 'none') set(peer, 'sent', nowSec());
    else if (s !== 'sent') open(peer, nowSec()); // תשובה למי שפנה אליי
    return { relayOnly: true };
  }

  /** True when the first messages were used up and only an answer opens the chat. */
  function mustWait(peerPubkey) {
    const peer = account(peerPubkey);
    return status(peer) === 'sent' && realMessages(peer).filter((m) => m.direction === 'outgoing' && m.status !== 'failed').length >= MAX_FIRST;
  }

  const releasing = new Set();
  async function release(peer) {
    if (releasing.has(peer) || !keep(status(peer))) return;
    releasing.add(peer);
    try {
      const waiting = ((App.getChatMessages && App.getChatMessages(peer)) || []).filter((m) => m && m.status === 'waiting');
      for (let i = 0; i < waiting.length; i += 1) {
        if (!keep(status(peer))) return;
        const m = waiting[i];
        const res = await App.publishChatMessage(peer, m.content, { clientTempId: m.id }).catch(() => null);
        if (!res || !res.ok) return; // נשארת ממתינה וננסה שוב
      }
      const r = rec(peer);
      if (r && r.w) {
        delete r.w;
        save();
      }
    } finally {
      releasing.delete(peer);
    }
  }

  // ---------------------------------------------------------------- החלטות

  function bring(peer) {
    const events = (held.get(peer) || []).sort((x, y) => x.created_at - y.created_at);
    held.delete(peer);
    if (typeof App.pullChatFromPeer !== 'function') return;
    // ציור מחדש בסוף, כדי שההודעות יופיעו לפי הסדר גם אם הגיעו מעורבבות
    Promise.resolve(App.pullChatFromPeer(peer, events)).catch(() => {}).then(() => emit(peer));
  }

  /** Both sides wrote: a full chat with a direct connection. */
  function open(peer, at) {
    const was = rec(peer) || {};
    if (was.s === 'ok') return;
    set(peer, 'ok', at, was.w ? { w: 1 } : {});
    const contact = App.chatState && App.chatState.contacts && App.chatState.contacts.get(peer);
    if (contact) contact.profileFetchedAt = 0;
    if (held.has(peer) || was.s === 'in' || was.s === 'view') bring(peer);
    if (was.s === 'in' || was.s === 'view') {
      // עד עכשיו לא נשלח "נקרא". התשובה כבר מגלה את זה, אז הווים נצבעים.
      setTimeout(() => {
        const c = App.chatState && App.chatState.contacts && App.chatState.contacts.get(peer);
        if (!c || !allows(peer) || typeof App.markChatConversationRead !== 'function') return;
        c.lastReadMessageId = '';
        App.markChatConversationRead(peer);
      }, 5000);
    }
    release(peer);
  }

  /** Shows what a stranger wrote. Nothing is sent to him. */
  async function accept(peerPubkey) {
    const peer = account(peerPubkey);
    await ready();
    const was = rec(peer) || {};
    if (was.s !== 'in') return { ok: keep(was.s) !== '' };
    set(peer, 'view', nowSec());
    bring(peer);
    // בגרסה הקודמת ההודעה חיכתה אצל השולח, ורק אישור משחרר אותה.
    if (was.q) App.publishChatControl(peer, 'accept').catch(() => {});
    return { ok: true };
  }

  function decline(peerPubkey) {
    const peer = account(peerPubkey);
    held.delete(peer);
    if (App.removeChatContact) App.removeChatContact(peer);
    set(peer, 'no', nowSec());
    publishList();
  }

  function block(peerPubkey) {
    const peer = account(peerPubkey);
    if (!HEX64.test(peer) || peer === self()) return;
    const was = rec(peer) || {};
    if (was.s === 'blocked') return;
    held.delete(peer);
    if (!realMessages(peer).length && App.removeChatContact) App.removeChatContact(peer);
    set(peer, 'blocked', nowSec(), { x: 1, prev: keep(was.s) });
    dropLinks(peer);
    if (App.publishChatControl) App.publishChatControl(peer, 'block').catch(() => {});
    tellServiceWorker();
    publishList();
  }

  function unblock(peerPubkey) {
    const peer = account(peerPubkey);
    const was = rec(peer);
    if (!was || was.s !== 'blocked') return;
    // מה שנשלח בזמן החסימה לא מגיע גם אחריה.
    set(peer, keep(was.prev) || 'none', nowSec(), { x: 1, since: nowSec() });
    if (App.publishChatControl) App.publishChatControl(peer, 'unblock').catch(() => {});
    tellServiceWorker();
    publishList();
  }

  function dropLinks(peer) {
    try {
      if (App.dataChannel && typeof App.dataChannel.drop === 'function') {
        App.dataChannel.drop(peer);
        deviceOwner.forEach((acc, dev) => { if (acc === peer) App.dataChannel.drop(dev); });
      }
    } catch (_e) {}
  }

  const blockedList = () => {
    sync();
    return Object.keys(store.p).filter((pk) => store.p[pk].s === 'blocked');
  };

  // ---------------------------------------------------------------- מה שנכנס

  function askMe(peer, at, asked) {
    const r = rec(peer);
    if (r && r.s === 'in') {
      if (asked) {
        r.q = 1;
        save();
      }
      return;
    }
    if (Object.keys(store.p).filter((k) => store.p[k].s === 'in').length >= MAX_REQUESTS) return;
    set(peer, 'in', at, asked ? { q: 1 } : {});
    const show = (p) => {
      if (status(peer) !== 'in' || typeof App.noteChatRequest !== 'function') return;
      App.noteChatRequest(peer, p, at);
      emit(peer);
    };
    const profile = typeof App.fetchProfile === 'function' ? Promise.resolve(App.fetchProfile(peer)).catch(() => null) : Promise.resolve(null);
    Promise.race([profile, new Promise((r2) => setTimeout(() => r2(null), 4000))]).then((p) => {
      show(p);
      if (!(p && p.name)) profile.then((late) => { if (late && late.name) show(late); });
      if (nowSec() - at < 120 && status(peer) === 'in' && typeof App.notifyChatRequest === 'function') App.notifyChatRequest(peer, at);
    });
  }

  function hold(peer, event, at) {
    const list = held.get(peer) || [];
    if (list.length < MAX_HELD && !list.some((e) => e.id === event.id)) list.push(event);
    held.set(peer, list);
    // בהתחברות ממכשיר חדש ההיסטוריה מגיעה מעורבבת: מחכים רגע לראות אם כבר עניתי לאדם הזה.
    const wait = nowSec() - at > 120 ? 9000 : 0;
    setTimeout(() => {
      if (!held.has(peer)) return;
      const s = status(peer);
      if (s === 'ok') bring(peer);
      else if (s === 'sent') open(peer, nowSec());
      else if (s === 'none') askMe(peer, at);
      else if (s === 'no' && at > rec(peer).at + DECLINE_SEC) askMe(peer, at);
    }, wait);
  }

  /**
   * Called for every authenticated private event before anything is shown or connected.
   * Returns true when the message may continue to the conversation.
   */
  function onEvent(o) {
    const peer = account(o.peer);
    if (!sync() || peer === self()) return true;
    const at = Number(o.createdAt) || nowSec();
    const m = CONTROL.exec(String(o.messageId || ''));
    const ctrl = m ? m[1] : '';
    const r = rec(peer) || { s: 'none', at: 0 };

    if (o.outgoing) {
      // הד של מה שאני עצמי שלחתי, גם ממכשיר אחר.
      if (ctrl === 'accept') {
        if (r.s === 'none' || r.s === 'in') {
          set(peer, 'view', at);
          bring(peer);
        }
      } else if (ctrl === 'block' || ctrl === 'unblock') {
        if (at >= r.at) applyRemote(peer, ctrl === 'block' ? 'blocked' : keep(r.prev) || 'none', at);
      }
      if (ctrl) return false;
      if (r.s === 'none' && !held.has(peer)) set(peer, 'sent', at);
      else if (r.s === 'none' || r.s === 'in' || r.s === 'view' || (r.s === 'no' && at > r.at)) open(peer, at);
      return true;
    }

    if (o.inboundSync) {
      // עותק מהמכשיר הראשי שלי: שם כבר בחרתי להציג.
      if (r.s === 'none' || r.s === 'in') set(peer, 'view', at);
      return keep(status(peer)) !== '';
    }
    if (r.s === 'blocked' || (r.since && at <= r.since)) return false;

    if (ctrl === 'request') {
      // בקשה מגרסה קודמת, שבה ההודעה חיכתה אצל השולח.
      if (r.s === 'ok' || r.s === 'view') {
        if (at > r.at && at > (r.ra || 0)) {
          rec(peer).ra = at;
          save();
          App.publishChatControl(peer, 'accept').catch(() => {});
        }
      } else if (r.s === 'sent') {
        open(peer, nowSec());
        App.publishChatControl(peer, 'accept').catch(() => {});
      } else if (r.s === 'none' || r.s === 'in' || (r.s === 'no' && at > r.at + DECLINE_SEC)) askMe(peer, at, true);
      return false;
    }
    if (ctrl) return false;

    if (r.s === 'ok') return true;
    if (r.s === 'sent') {
      open(peer, nowSec());
      return true;
    }
    if (r.s === 'view') {
      // קבצים והצפה מחכים לתשובה שלי. כשאענה הם יימשכו מהשרתים.
      return !o.hasFile && realMessages(peer).filter((x) => x.direction === 'incoming').length < MAX_UNANSWERED;
    }
    if (r.s === 'no' && at <= r.at + DECLINE_SEC) return false;
    hold(peer, o.event, at);
    return false;
  }

  // ---------------------------------------------------------------- רשימת החסומים בין מכשירים

  function applyRemote(peer, s, at) {
    const r = rec(peer);
    if (!HEX64.test(peer) || peer === self() || (r && r.at >= at && r.at !== 1) || (r && r.s === s)) return false;
    if (['blocked', 'no', 'none'].indexOf(s) === -1 && !keep(s)) return false;
    set(peer, s, at, Object.assign({ x: 1 }, s === 'blocked' ? { prev: keep(r && r.s) } : s === 'no' ? {} : { since: at }));
    if (s === 'blocked') {
      dropLinks(peer);
      if (!realMessages(peer).length && App.removeChatContact) App.removeChatContact(peer);
    }
    tellServiceWorker();
    return true;
  }

  let listAt = 0;
  let listLoaded = '';
  async function loadList() {
    const me = self();
    const sg = App.SosCryptoSigner;
    if (!me || !App.pool || !sg || typeof sg.nip04Decrypt !== 'function' || !sg.hasIdentityKey()) return false;
    const evs = await App.pool.querySync(App.relayUrls, { kinds: [LIST_KIND], authors: [me], '#d': [LIST_D], limit: 4 });
    const newest = (evs || []).filter((e) => e.pubkey === me).sort((a, b) => b.created_at - a.created_at)[0];
    if (self() !== me) return false;
    if (newest && newest.created_at > listAt) {
      const body = JSON.parse(await sg.nip04Decrypt(me, newest.content));
      listAt = newest.created_at;
      if (body && body.v === 1 && body.p) Object.keys(body.p).slice(0, 2000).forEach((pk) => applyRemote(pk, body.p[pk][0], Number(body.p[pk][1]) || 0));
    }
    listLoaded = me;
    return true;
  }

  let listTimer = 0;
  let listDirty = false;
  function publishList() {
    listDirty = true;
    clearTimeout(listTimer);
    listTimer = setTimeout(() => flushList().catch(() => {}), 1500);
  }

  async function flushList() {
    const me = self();
    const sg = App.SosCryptoSigner;
    if (!listDirty || !me || !sg || !sg.hasIdentityKey()) return;
    // קודם קוראים מה שמכשיר אחר שמר, כדי לא למחוק חסימה שנעשתה בו.
    if (!(await loadList())) return;
    const p = {};
    Object.keys(store.p).forEach((pk) => {
      const r = store.p[pk];
      if (r.s === 'blocked' || (r.s === 'no' && nowSec() - r.at < DECLINE_SEC) || (r.x && (keep(r.s) || r.s === 'none'))) p[pk] = [r.s, r.at];
    });
    const at = Math.max(nowSec(), listAt + 1);
    const content = await sg.nip04Encrypt(me, JSON.stringify({ v: 1, p }));
    const ev = await sg.signP2pFile({ kind: LIST_KIND, pubkey: me, created_at: at, tags: [['d', LIST_D]], content });
    const sent = await Promise.allSettled([].concat(App.pool.publish(App.relayUrls, ev)));
    if (sent.some((x) => x.status === 'fulfilled')) {
      listAt = at;
      listDirty = false;
    }
  }

  /** So that a blocked person does not make the phone ring or buzz while the site is closed. */
  function tellServiceWorker() {
    if (!window.caches) return;
    const body = JSON.stringify(Object.keys(store.p).filter((pk) => store.p[pk].s === 'blocked'));
    window.caches.open(SW_CACHE).then((c) => c.put('./__sos_blocked', new Response(body))).catch(() => {});
  }

  // ---------------------------------------------------------------- תחזוקה

  async function tick() {
    if (!sync() || !App.pool) return;
    await ready();
    if (listLoaded !== self()) await loadList().catch(() => {});
    if (listDirty) await flushList().catch(() => {});
    Object.keys(store.p).forEach((pk) => {
      const r = store.p[pk];
      if (r.w && keep(r.s)) release(pk);
    });
  }

  window.addEventListener('storage', (e) => {
    if (!owner || e.key !== STORE + owner) return;
    const before = store.p;
    store = readStore(owner);
    Object.keys(Object.assign({}, before, store.p)).forEach((pk) => {
      if ((before[pk] || {}).s !== (store.p[pk] || {}).s) {
        if (isBlocked(pk)) dropLinks(pk);
        emit(pk);
      }
    });
  });

  App.ChatConsent = Object.freeze({
    ready, status, allows, allowsAsync, isBlocked, beforeSend, mustWait, accept, decline, block, unblock, blockedList, onEvent,
    isStranger,
    /** A stranger's picture is loaded only from the shared media servers; another address would show him my IP. */
    safePicture: (pk, url) => (url && (!isStranger(pk) || (App.isSharedMediaUrl && App.isSharedMediaUrl(url))) ? url : ''),
    /** Text only until I answer: a preview would load an address that the stranger chose. */
    plainText: (pk) => status(pk) === 'view',
  });

  setTimeout(() => tick().catch(() => {}), 5000);
  setInterval(() => tick().catch(() => {}), 45000);
  window.addEventListener('online', () => tick().catch(() => {}));
})(window);
