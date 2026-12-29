/**
 * קהילה חדשה נפתחת לבד בדף open-group.html, בלי בקשה מראש. כשהמנהל שלה נכנס לאתר החדש ומפעיל את הניהול,
 * האתר עצמו שולח בקשת הצטרפות (JOIN) למנהל הראשי של SOS010. אחרי בדיקה ואישור הקהילה נכנסת לאינדקס.
 * המנהל הראשי רואה רק בקשות שהאתר שלהן קיים ושייך לשולח (group-config.js). קהילה שנדחתה ממשיכה לפעול לבד.
 * בקשות מהגרסה הקודמת (REQUEST, OPENED) ממשיכות להיקרא. הכול עובר מוצפן בערוץ של group-reports.js.
 */
(function initGroupRequests(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const SCHEMA = 'sos-group-request-v1';
  const GRANT_KEY = 'sos_group_grant_v1';
  const OPENED_KEY = 'sos_group_opened_v1';
  const HEX64 = /^[0-9a-f]{64}$/;
  const REQUEST_ID = /^[0-9a-f]{32}$/;
  const DESC_MAX = 200;
  const PAGE = './open-group.html';
  const STATUS = Object.freeze({ PENDING: 'ממתינה', APPROVED: 'אושרה', REJECTED: 'נדחתה', OPENED: 'הקהילה נפתחה' });

  const me = () => {
    const pk = String(App.publicKey || '').toLowerCase();
    return App.guestMode !== true && HEX64.test(pk) ? pk : '';
  };
  const root = () => {
    const pk = String((Array.isArray(App.adminSourceKeys) && App.adminSourceKeys[0]) || '').toLowerCase();
    return HEX64.test(pk) ? pk : '';
  };
  const clean = (v, n) => String(v == null ? '' : v).replace(/[<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const TAG = /^sos-[a-z0-9-]{4,48}$/;
  const JOIN_KEY = 'sos_group_join_v1';
  const JOIN_AGAIN_MS = 7 * 864e5;
  const VERIFY_MAX = 40;
  let all = [];
  const N = window.SosGroupNames;
  const channel = () => App.GroupReports || window.SosGroupReports || null;
  const isSos010 = () =>
    !globalThis.SOS_GROUP && /^(www\.)?sos010\.com$|^localhost$|^127\.0\.0\.1$/.test(String(window.location.hostname || ''));
  /** Only the SOS010 main key, only on SOS010 itself (or a local copy of it). */
  const isMainAdmin = () => isSos010() && !!me() && me() === root();
  const safeUrl = (u) => (/^https:\/\/[a-z0-9.-]+(\/[\w.%-]*)*\/?$/i.test(String(u || '')) ? String(u) : '');

  function randomId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function isApprovedMember() {
    const ms = App.MembershipState || window.SosMembershipState;
    return !!(ms && typeof ms.canPerformMemberAction === 'function' && ms.canPerformMemberAction(me(), 'post_create').ok);
  }

  async function send(body, to) {
    const c = channel();
    if (!c || typeof c.sendPrivate !== 'function' || !me()) return { ok: false, code: 'NO_IDENTITY' };
    // עותק נוסף לשולח עצמו, כדי שהמצב יישמר בכל מכשיר.
    const res = await c.sendPrivate(Object.assign({ schema: SCHEMA }, body), [to, me()]);
    return res.ok && res.deliveredTo.indexOf(to) === -1 ? { ok: false, code: 'PUBLISH_FAILED' } : res;
  }

  // ---------------------------------------------------------------- קהילה שנפתחה לבד

  /** One request per community: the id comes from its network tag. */
  function joinId(tag) {
    const NT = window.NostrTools;
    return String(NT.getEventHash({ kind: 1, pubkey: '0'.repeat(64), created_at: 0, tags: [], content: 'sos-join:' + tag })).slice(0, 32);
  }

  const verified = new Map(); // address -> { at, group }
  /** What the site itself says it is. null: not a community, or the site did not answer. */
  async function siteOf(url) {
    const have = verified.get(url);
    if (have && (have.group || Date.now() - have.at < 60000)) return have.group;
    const text = await fetch(url + 'group-config.js', { cache: 'no-store', credentials: 'omit' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    let g = null;
    try {
      g = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    } catch (_e) {}
    if (!g || !HEX64.test(String(g.adminPubkey)) || !TAG.test(String(g.networkTag)) || !clean(g.name, 40)) g = null;
    verified.set(url, { at: Date.now(), group: g });
    return g;
  }

  async function joinRows(items, rows) {
    const out = [];
    const known = new Set(Array.from(rows.values()).filter((x) => x.group).map((x) => x.group.networkTag));
    const asked = new Map();
    items.forEach(({ from, createdAt, body }) => {
      const g = body.group || {};
      if (body.type !== 'JOIN' || from !== g.adminPubkey || !safeUrl(g.url) || !TAG.test(String(g.networkTag)) || known.has(g.networkTag)) return;
      if (body.requestId !== joinId(g.networkTag)) return;
      // By sender too: someone who claims the address of another community never replaces its real request.
      const key = from + g.networkTag;
      asked.set(key, { from, createdAt: (asked.get(key) || { createdAt }).createdAt, body });
    });
    const list = Array.from(asked.values()).slice(-VERIFY_MAX);
    await Promise.all(list.map(async ({ from, createdAt, body }) => {
      const g = await siteOf(body.group.url);
      if (!g || g.adminPubkey !== from || g.networkTag !== body.group.networkTag) return;
      out.push({
        requestId: body.requestId, from, createdAt, direct: true, status: 'PENDING', name: clean(g.name, 40),
        description: clean(g.about, DESC_MAX), category: N.category(g.category),
        group: { name: clean(g.name, 40), url: body.group.url, adminPubkey: from, networkTag: g.networkTag },
      });
    }));
    return out;
  }

  /** Every request visible to this key, newest first. For a requester: only their own. */
  async function load() {
    const c = channel();
    const self = me();
    const admin = root();
    if (!c || typeof c.listPrivate !== 'function' || !self || !admin) return [];
    const items = (await c.listPrivate(SCHEMA)).sort((a, b) => a.createdAt - b.createdAt);
    const rows = new Map();
    items.forEach(({ from, createdAt, body }) => {
      if (body.type !== 'REQUEST' || !REQUEST_ID.test(body.requestId) || !clean(body.name, 40)) return;
      if (self !== admin && from !== self) return;
      if (!rows.has(body.requestId)) {
        rows.set(body.requestId, {
          requestId: body.requestId, from, createdAt, name: clean(body.name, 40), description: clean(body.description, DESC_MAX), category: N.category(body.category), status: 'PENDING', group: null,
        });
      }
    });
    if (self === admin) (await joinRows(items, rows)).forEach((row) => rows.set(row.requestId, row));
    items.forEach(({ from, createdAt, body }) => {
      const row = rows.get(body.requestId);
      if (!row) return;
      if (body.type === 'DECISION' && from === admin && (body.status === 'APPROVED' || body.status === 'REJECTED')) {
        row.status = body.status;
        row.decidedAt = createdAt;
      }
    });
    items.forEach(({ from, body }) => {
      const row = rows.get(body.requestId);
      const g = body.group || {};
      if (!row || body.type !== 'OPENED' || from !== row.from || row.status !== 'APPROVED') return;
      if (!safeUrl(g.url) || !HEX64.test(String(g.adminPubkey)) || !/^sos-[a-z0-9-]{4,48}$/.test(String(g.networkTag))) return;
      row.status = 'OPENED';
      row.group = { name: clean(g.name, 40), url: safeUrl(g.url), adminPubkey: g.adminPubkey, networkTag: g.networkTag };
    });
    const D = App.GroupDirectory;
    rows.forEach((row) => {
      if (row.direct && (row.status === 'APPROVED' || (D && D.all().some((g) => g.networkTag === row.group.networkTag)))) row.status = 'OPENED';
    });
    const list = Array.from(rows.values()).sort((a, b) => b.createdAt - a.createdAt);
    // שם שאושר נתפס, וקבוצה שהאתר שלה עלה נכנסת לאינדקס.
    all = list;
    if (isMainAdmin() && App.GroupDirectory) App.GroupDirectory.sync(list).catch(() => {});
    window.dispatchEvent(new CustomEvent('sos-group-requests', { detail: list }));
    return list;
  }

  /** Someone else already uses this name, or it is kept for an approved request. */
  function nameTaken(name, requestId) {
    const D = App.GroupDirectory;
    const row = requestId && all.find((r) => r.requestId === requestId);
    if (D && D.nameOwner(name, requestId ? ['req:' + requestId, (row && row.group && row.group.networkTag) || ''] : null)) return true;
    return all.some((r) => r.requestId !== requestId && (r.status === 'APPROVED' || r.status === 'OPENED') && N.key(r.name) === N.key(name));
  }

  async function decide(row, approve) {
    if (!isMainAdmin()) return { ok: false, code: 'UNAUTHORIZED' };
    if (!row || !REQUEST_ID.test(row.requestId) || !HEX64.test(row.from)) return { ok: false, code: 'BAD_TARGET' };
    if (approve) {
      await App.GroupDirectory.load(true);
      if (nameTaken(row.name, row.requestId)) return { ok: false, code: 'NAME_TAKEN' };
    }
    const body = { type: 'DECISION', requestId: row.requestId, status: approve ? 'APPROVED' : 'REJECTED' };
    const res = await send(body, row.from);
    if (!res.ok) return res;
    if (row.direct) {
      // The site of the community reads only messages of its own network.
      channel().sendPrivate(Object.assign({ schema: SCHEMA }, body, { groupId: row.group.networkTag }), [row.from]).catch(() => {});
      if (!approve) return res;
      const added = await App.GroupDirectory.sync([Object.assign({}, row, { status: 'OPENED' })]).catch(() => null);
      return added && added.ok ? res : { ok: false, code: (added && added.code) || 'PUBLISH_FAILED' };
    }
    await App.GroupDirectory.sync([Object.assign({}, row, { status: approve ? 'APPROVED' : 'REJECTED' })]).catch(() => {});
    return res;
  }

  function openPage(grant) {
    try {
      if (grant) localStorage.setItem(GRANT_KEY, JSON.stringify(grant));
      else localStorage.removeItem(GRANT_KEY);
    } catch (_e) {}
    window.location.assign(PAGE);
  }

  // ---------------------------------------------------------------- באתר של קהילה חדשה

  /**
   * Where a new community stands with the SOS index, for its main admin only.
   * '' (not relevant) | ACTIVATE | SENT | REJECTED | LISTED
   */
  let join = '';
  let joining = null;

  function askToJoin() {
    if (!joining) joining = askOnce().catch(() => '').then((v) => { joining = null; return v; });
    return joining;
  }

  async function askOnce() {
    const G = globalThis.SOS_GROUP;
    const D = App.GroupDirectory;
    if (!G || !G.valid || !D || !me() || me() !== G.adminPubkey) return setJoin('');
    // Without a fresh index there is no telling whether the community is already in it.
    if (!(await D.load())) return join;
    if (D.all().some((g) => g.networkTag === G.networkTag)) return setJoin('LISTED');
    const st = App.GroupControlState && App.GroupControlState.getVerifiedControlState(G.networkTag);
    if (!st || !st.verified) return setJoin('ACTIVATE');
    const url = 'https://' + window.location.host + window.location.pathname.replace(/[^/]*$/, '');
    const c = channel();
    if (!safeUrl(url) || !c) return setJoin('');
    const requestId = joinId(G.networkTag);
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(JOIN_KEY) || 'null');
    } catch (_e) {}
    if (!saved || saved.tag !== G.networkTag || saved.url !== url || Date.now() - saved.at > JOIN_AGAIN_MS) {
      const res = await c.sendPrivate({ schema: SCHEMA, groupId: D.HOME.networkTag, type: 'JOIN', requestId, group: { name: G.name, url, adminPubkey: G.adminPubkey, networkTag: G.networkTag } }, [D.HOME.admin]);
      if (!res.ok) return join;
      try {
        localStorage.setItem(JOIN_KEY, JSON.stringify({ tag: G.networkTag, url, at: Date.now() }));
      } catch (_e) {}
      return setJoin('SENT');
    }
    const answer = (await c.listPrivate(SCHEMA))
      .filter((m) => m.from === D.HOME.admin && m.body.type === 'DECISION' && m.body.requestId === requestId)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return setJoin(answer && answer.body.status === 'REJECTED' ? 'REJECTED' : 'SENT');
  }

  function setJoin(v) {
    if (v !== join) {
      join = v;
      window.dispatchEvent(new CustomEvent('sos-group-join', { detail: v }));
    }
    return v;
  }

  /** open-group.html runs without an identity; the finished group is reported to the main admin on the next visit here. */
  async function reportOpened() {
    if (!isSos010() || !me()) return;
    let g = null;
    try {
      g = JSON.parse(localStorage.getItem(OPENED_KEY) || 'null');
    } catch (_e) {}
    if (g && isMainAdmin() && App.GroupDirectory) {
      // קבוצה שהמנהל הראשי פתח בעצמו: אין בקשה, היא נכנסת ישר לרשימת הקבוצות.
      const res = await App.GroupDirectory.add(g);
      if (res.ok || res.code === 'NAME_TAKEN') localStorage.removeItem(OPENED_KEY);
      return;
    }
    if (!g || !REQUEST_ID.test(g.requestId)) return;
    const mine = (await load()).find((r) => r.requestId === g.requestId && r.from === me());
    if (!mine) return;
    const res =
      mine.status === 'OPENED'
        ? { ok: true }
        : await send({ type: 'OPENED', requestId: g.requestId, group: { name: g.name, url: g.url, adminPubkey: g.adminPubkey, networkTag: g.networkTag } }, root());
    if (res.ok) {
      try {
        localStorage.removeItem(OPENED_KEY);
      } catch (_e) {}
    }
  }

  // ---------------------------------------------------------------- כניסה לפתיחה

  function el(tag, props, children) {
    const n = Object.assign(document.createElement(tag), props || {});
    (children || []).forEach((c) => n.append(c));
    return n;
  }

  /** Straight to the opening page. A request that was approved in the previous version keeps its name. */
  async function openDialog() {
    if (isMainAdmin()) return openPage({ root: true });
    const row = me() ? (await load().catch(() => []))[0] : null;
    return openPage(row && row.status === 'APPROVED' ? { requestId: row.requestId, name: row.name } : null);
  }

  function syncMenu() {
    const menu = document.getElementById('topBarProfileMenu');
    if (!menu) return;
    let item = document.getElementById('sosOpenOwnGroup');
    if (!item) {
      item = el('button', { type: 'button', id: 'sosOpenOwnGroup', className: 'top-bar__dropdown-item' }, [
        el('i', { className: 'fa-solid fa-people-group' }),
        el('span', { textContent: 'פתיחת קהילה משלך' }),
      ]);
      item.addEventListener('click', () => {
        menu.hidden = true;
        openDialog();
      });
      const anchor = document.getElementById('topBarLinkedDevices');
      menu.insertBefore(item, anchor && anchor.parentNode === menu ? anchor.nextSibling : null);
    }
    item.hidden = !(isSos010() && me());
    item.style.display = item.hidden ? 'none' : '';
  }

  App.GroupRequests = Object.freeze({ STATUS, isMainAdmin, nameTaken, available: isSos010, load, decide, openDialog, openPage, reportOpened, askToJoin, joinState: () => join });

  function boot() {
    syncMenu();
    window.addEventListener('sos-identity-ready', syncMenu);
    setInterval(syncMenu, 5000);
    setTimeout(async () => {
      await reportOpened().catch(() => {});
      if (isMainAdmin()) await load().catch(() => {});
    }, 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
