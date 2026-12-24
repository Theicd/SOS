/**
 * בקשות לפתיחת קבוצה: משתמש מאושר ב-SOS010 מבקש, המנהל הראשי מאשר, והמשתמש ממשיך ל-open-group.html.
 * הכול עובר מוצפן בערוץ הפרטי של group-reports.js. אישור תקף רק אם נחתם במפתח הראשי.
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
  const STATUS = Object.freeze({ PENDING: 'ממתינה', APPROVED: 'אושרה', REJECTED: 'נדחתה', OPENED: 'הקבוצה נפתחה' });

  const me = () => {
    const pk = String(App.publicKey || '').toLowerCase();
    return App.guestMode !== true && HEX64.test(pk) ? pk : '';
  };
  const root = () => {
    const pk = String((Array.isArray(App.adminSourceKeys) && App.adminSourceKeys[0]) || '').toLowerCase();
    return HEX64.test(pk) ? pk : '';
  };
  const clean = (v, n) => String(v == null ? '' : v).replace(/[<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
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
          requestId: body.requestId, from, createdAt, name: clean(body.name, 40), description: clean(body.description, DESC_MAX), status: 'PENDING', group: null,
        });
      }
    });
    items.forEach(({ from, body }) => {
      const row = rows.get(body.requestId);
      if (!row) return;
      if (body.type === 'DECISION' && from === admin && (body.status === 'APPROVED' || body.status === 'REJECTED')) row.status = body.status;
    });
    items.forEach(({ from, body }) => {
      const row = rows.get(body.requestId);
      const g = body.group || {};
      if (!row || body.type !== 'OPENED' || from !== row.from || row.status !== 'APPROVED') return;
      if (!safeUrl(g.url) || !HEX64.test(String(g.adminPubkey)) || !/^sos-[a-z0-9-]{4,48}$/.test(String(g.networkTag))) return;
      row.status = 'OPENED';
      row.group = { name: clean(g.name, 40), url: safeUrl(g.url), adminPubkey: g.adminPubkey, networkTag: g.networkTag };
    });
    const list = Array.from(rows.values()).sort((a, b) => b.createdAt - a.createdAt);
    // קבוצה שנפתחה נכנסת לבד לרשימת הקבוצות החתומה, וכך החברים שלה מופיעים בחיפוש של כולם.
    if (isMainAdmin() && App.GroupDirectory) App.GroupDirectory.publish(list.filter((r) => r.group).map((r) => r.group)).catch(() => {});
    return list;
  }

  async function submit(name, description) {
    const n = clean(name, 40);
    if (!isSos010()) return { ok: false, code: 'NOT_SOS010' };
    if (!me()) return { ok: false, code: 'NO_IDENTITY' };
    if (!isApprovedMember()) return { ok: false, code: 'PENDING_APPROVAL' };
    if (!n) return { ok: false, code: 'NO_NAME' };
    return send({ type: 'REQUEST', requestId: randomId(), name: n, description: clean(description, DESC_MAX) }, root());
  }

  async function decide(row, approve) {
    if (!isMainAdmin()) return { ok: false, code: 'UNAUTHORIZED' };
    if (!row || !REQUEST_ID.test(row.requestId) || !HEX64.test(row.from)) return { ok: false, code: 'BAD_TARGET' };
    return send({ type: 'DECISION', requestId: row.requestId, status: approve ? 'APPROVED' : 'REJECTED' }, row.from);
  }

  function openPage(grant) {
    try {
      localStorage.setItem(GRANT_KEY, JSON.stringify(grant));
    } catch (_e) {}
    window.location.assign(PAGE);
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
      const res = await App.GroupDirectory.publish([g]);
      if (res.ok) localStorage.removeItem(OPENED_KEY);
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

  // ---------------------------------------------------------------- חלון המשתמש

  const ERRORS = {
    NO_IDENTITY: 'צריך להתחבר כדי לשלוח בקשה.',
    PENDING_APPROVAL: 'החשבון שלך עדיין ממתין לאישור מנהל. אחרי האישור אפשר לבקש קבוצה.',
    NO_NAME: 'כתבו שם לקבוצה.',
  };

  function el(tag, props, children) {
    const n = Object.assign(document.createElement(tag), props || {});
    (children || []).forEach((c) => n.append(c));
    return n;
  }

  function ensureStyles() {
    if (document.getElementById('sosGroupRequestStyle')) return;
    document.head.appendChild(el('style', { id: 'sosGroupRequestStyle', textContent:
      '#sosGroupRequest{position:fixed;inset:0;z-index:12300;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);direction:rtl}' +
      '#sosGroupRequest .box{background:#161a23;color:#f2f2f2;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:18px;width:min(400px,92vw);max-height:90dvh;overflow:auto;box-sizing:border-box}' +
      '#sosGroupRequest h3{margin:0 0 10px;font-size:1.1rem}' +
      '#sosGroupRequest input,#sosGroupRequest textarea{width:100%;box-sizing:border-box;background:#1b1e27;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:10px;font:inherit;margin-top:8px}' +
      '#sosGroupRequest button{border:0;border-radius:8px;padding:10px 16px;background:#2a3142;color:#fff;font:inherit;cursor:pointer;margin:12px 0 0 8px}' +
      '#sosGroupRequest button.primary{background:#3d7eff}#sosGroupRequest button:disabled{opacity:.5}' +
      '#sosGroupRequest .msg{min-height:1.3em;margin-top:8px;font-size:.9rem}#sosGroupRequest a{color:#8eb6ff;word-break:break-all}' }));
  }

  async function openDialog() {
    if (isMainAdmin()) return openPage({ root: true });
    ensureStyles();
    const old = document.getElementById('sosGroupRequest');
    if (old) old.remove();
    const body = el('div', {}, ['טוען…']);
    const msg = el('div', { className: 'msg' });
    msg.setAttribute('role', 'status');
    const wrap = el('div', { id: 'sosGroupRequest' });
    const close = () => wrap.remove();
    const cancel = el('button', { type: 'button', textContent: 'סגירה', onclick: close });
    wrap.append(el('div', { className: 'box' }, [el('h3', { textContent: 'פתיחת קבוצה משלך' }), body, msg, cancel]));
    wrap.addEventListener('click', (ev) => { if (ev.target === wrap) close(); });
    document.body.append(wrap);

    const row = (await load().catch(() => []))[0] || null;
    if (row && row.status === 'PENDING') {
      body.replaceChildren('הבקשה לקבוצה "' + row.name + '" ממתינה לאישור של מנהל SOS. חזרו לכאן אחרי האישור.');
      return;
    }
    if (row && row.status === 'APPROVED') {
      body.replaceChildren(
        el('p', { textContent: 'הבקשה לקבוצה "' + row.name + '" אושרה. נשאר להקים אותה, וזה אוטומטי.' }),
        el('button', { type: 'button', className: 'primary', id: 'sosGroupRequestGo', textContent: 'הקמת הקבוצה', onclick: () => openPage({ requestId: row.requestId, name: row.name }) })
      );
      return;
    }
    if (row && row.status === 'OPENED') {
      body.replaceChildren('הקבוצה שלך: ', el('a', { href: row.group.url, target: '_blank', rel: 'noopener', textContent: row.group.name }));
      return;
    }
    const name = el('input', { id: 'sosGroupRequestName', maxLength: 40, placeholder: 'שם הקבוצה', autocomplete: 'off' });
    const desc = el('textarea', { id: 'sosGroupRequestDesc', rows: 3, maxLength: DESC_MAX, placeholder: 'על מה הקבוצה ולמי היא מיועדת? (לא חובה)' });
    const go = el('button', { type: 'button', className: 'primary', id: 'sosGroupRequestSend', textContent: 'שליחת בקשה' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      msg.textContent = 'שולח…';
      const res = await submit(name.value, desc.value).catch(() => ({ ok: false }));
      if (res.ok) {
        msg.textContent = '';
        body.replaceChildren('הבקשה נשלחה למנהל SOS. חזרו לכאן אחרי האישור כדי להקים את הקבוצה.');
        return;
      }
      msg.textContent = ERRORS[res.code] || 'השליחה נכשלה. נסו שוב.';
      go.disabled = false;
    });
    body.replaceChildren(
      el('p', { textContent: row ? 'הבקשה הקודמת ("' + row.name + '") לא אושרה. אפשר לשלוח בקשה חדשה.' : 'קבוצה משלך עם שם, לוגו וכתובת משלה. שולחים בקשה למנהל SOS, ואחרי האישור ההקמה אוטומטית.' }),
      name, desc, go
    );
  }

  function syncMenu() {
    const menu = document.getElementById('topBarProfileMenu');
    if (!menu) return;
    let item = document.getElementById('sosOpenOwnGroup');
    if (!item) {
      item = el('button', { type: 'button', id: 'sosOpenOwnGroup', className: 'top-bar__dropdown-item' }, [
        el('i', { className: 'fa-solid fa-people-group' }),
        el('span', { textContent: 'פתיחת קבוצה משלך' }),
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

  App.GroupRequests = Object.freeze({ STATUS, isMainAdmin, load, submit, decide, openDialog, openPage, reportOpened });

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
