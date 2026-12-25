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
  let latest = null;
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
    const list = Array.from(rows.values()).sort((a, b) => b.createdAt - a.createdAt);
    // שם שאושר נתפס, וקבוצה שהאתר שלה עלה נכנסת לאינדקס.
    all = list;
    if (isMainAdmin() && App.GroupDirectory) App.GroupDirectory.sync(list).catch(() => {});
    latest = list[0] || null;
    syncMenu();
    window.dispatchEvent(new CustomEvent('sos-group-requests', { detail: list }));
    return list;
  }

  /** Someone else already uses this name, or it is kept for an approved request. */
  function nameTaken(name, requestId) {
    const D = App.GroupDirectory;
    if (D && D.nameOwner(name, requestId ? ['req:' + requestId] : null)) return true;
    return all.some((r) => r.requestId !== requestId && (r.status === 'APPROVED' || r.status === 'OPENED') && N.key(r.name) === N.key(name));
  }

  async function submit(name, description, category) {
    const n = clean(name, 40);
    if (!isSos010()) return { ok: false, code: 'NOT_SOS010' };
    if (!me()) return { ok: false, code: 'NO_IDENTITY' };
    if (!isApprovedMember()) return { ok: false, code: 'PENDING_APPROVAL' };
    if (!n) return { ok: false, code: 'NO_NAME' };
    if (!N.key(n)) return { ok: false, code: 'NO_NAME' };
    await App.GroupDirectory.load(true);
    if (nameTaken(n)) return { ok: false, code: 'NAME_TAKEN' };
    const res = await send({ type: 'REQUEST', requestId: randomId(), name: n, description: clean(description, DESC_MAX), category: N.category(category) }, root());
    if (res.ok) window.dispatchEvent(new CustomEvent('sos-group-request-sent'));
    return res;
  }

  async function decide(row, approve) {
    if (!isMainAdmin()) return { ok: false, code: 'UNAUTHORIZED' };
    if (!row || !REQUEST_ID.test(row.requestId) || !HEX64.test(row.from)) return { ok: false, code: 'BAD_TARGET' };
    if (approve) {
      await App.GroupDirectory.load(true);
      if (nameTaken(row.name, row.requestId)) return { ok: false, code: 'NAME_TAKEN' };
    }
    const res = await send({ type: 'DECISION', requestId: row.requestId, status: approve ? 'APPROVED' : 'REJECTED' }, row.from);
    if (res.ok) await App.GroupDirectory.sync([Object.assign({}, row, { status: approve ? 'APPROVED' : 'REJECTED' })]).catch(() => {});
    return res;
  }

  function openPage(grant) {
    try {
      localStorage.setItem(GRANT_KEY, JSON.stringify(grant));
    } catch (_e) {}
    window.location.assign(PAGE);
  }

  /**
   * A group that was finished in another browser (a phone app cannot always sign in to GitHub, so the page may move to
   * Chrome or Safari) is not known here. Its address is enough: the site itself says which group it is.
   */
  async function claimOpened(row, address) {
    let url;
    try {
      url = new URL(/^https?:/i.test(address) ? address.trim() : 'https://' + address.trim());
    } catch (_e) {
      return { ok: false, code: 'BAD_ADDRESS' };
    }
    const base = 'https://' + url.host + url.pathname.replace(/[^/]*\.html$/, '').replace(/\/*$/, '/');
    if (!safeUrl(base) || url.host === window.location.host) return { ok: false, code: 'BAD_ADDRESS' };
    const text = await fetch(base + 'group-config.js', { cache: 'no-store', credentials: 'omit' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    let g = null;
    try {
      g = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    } catch (_e) {}
    if (!g || !HEX64.test(String(g.adminPubkey)) || !/^sos-[a-z0-9-]{4,48}$/.test(String(g.networkTag))) return { ok: false, code: 'NOT_A_GROUP' };
    const group = { name: clean(g.name, 40) || row.name, url: base, adminPubkey: g.adminPubkey, networkTag: g.networkTag };
    const res = await send({ type: 'OPENED', requestId: row.requestId, group }, root());
    return res.ok ? { ok: true, group } : res;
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

  // ---------------------------------------------------------------- חלון המשתמש

  const ERRORS = {
    NO_IDENTITY: 'צריך להתחבר כדי לשלוח בקשה.',
    PENDING_APPROVAL: 'החשבון שלך עדיין ממתין לאישור מנהל. אחרי האישור אפשר לבקש קבוצה.',
    NO_NAME: 'כתבו שם לקבוצה.',
    NAME_TAKEN: 'השם הזה כבר תפוס. בחרו שם אחר.',
    BAD_ADDRESS: 'הכתובת לא תקינה. העתיקו אותה מהאתר של הקבוצה.',
    NOT_A_GROUP: 'לא מצאנו קבוצה בכתובת הזו. אם האתר רק הוקם, נסו שוב בעוד כמה דקות.',
  };

  function el(tag, props, children) {
    const n = Object.assign(document.createElement(tag), props || {});
    (children || []).forEach((c) => n.append(c));
    return n;
  }

  const CSS =
    '#sosGroupRequest{position:fixed;inset:0;z-index:12300;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(3,6,14,.78);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);direction:rtl;font-family:Assistant,Rubik,Heebo,system-ui,sans-serif}' +
    '#sosGroupRequest .box{position:relative;background:linear-gradient(165deg,#111624,#0a0d16);color:#fff;border:1px solid rgba(35,116,225,.35);border-radius:20px;padding:22px 20px 18px;width:min(420px,100%);max-height:90vh;max-height:90dvh;overflow:auto;box-sizing:border-box;box-shadow:0 24px 60px rgba(0,0,0,.6)}' +
    '#sosGroupRequest .box::before{content:"";position:absolute;inset:0 0 auto;height:2px;background:linear-gradient(90deg,#0a3d6b,#1ee3ff,#0a3d6b)}' +
    '#sosGroupRequest h3{margin:0 0 4px;font-size:1.25rem;font-weight:800}' +
    '#sosGroupRequest p{margin:0 0 12px;line-height:1.55;color:#c3cad8}' +
    '#sosGroupRequest select option{background:#111624;color:#fff}#sosGroupRequest input,#sosGroupRequest select,#sosGroupRequest textarea{width:100%;box-sizing:border-box;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px;font:inherit;font-size:16px;margin-top:8px}' +
    '#sosGroupRequest select{appearance:none;padding-left:38px;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2714%27 height=%2714%27 fill=%27none%27 stroke=%27%23b4bccb%27 stroke-width=%272%27%3E%3Cpath d=%27M3 5l4 4 4-4%27/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:left 14px center}' +
    '#sosGroupRequest button{display:block;width:100%;min-height:46px;border:0;border-radius:14px;padding:10px 16px;background:rgba(255,255,255,.1);color:#fff;font:inherit;font-weight:700;cursor:pointer;margin:10px 0 0}' +
    '#sosGroupRequest button.primary{background:#2d88ff}#sosGroupRequest button:disabled{opacity:.5}' +
    '#sosGroupRequest button.link{min-height:0;background:none;color:#8eb6ff;font-weight:600;font-size:.9rem;padding:6px}' +
    '#sosGroupRequest .msg{min-height:1.3em;margin-top:8px;font-size:.92rem;color:#ffb4b4}#sosGroupRequest .msg.busy{color:#c3cad8}#sosGroupRequest a{color:#8eb6ff;word-break:break-all}' +
    '#sosGroupRequest ol{list-style:none;margin:14px 0 6px;padding:0}' +
    '#sosGroupRequest li{position:relative;padding:0 42px 16px 0;min-height:28px;color:#8b94a8}' +
    '#sosGroupRequest li::before{content:attr(data-n);position:absolute;right:0;top:0;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:.85rem;font-weight:800;background:#1a2030;border:1px solid rgba(255,255,255,.14);box-sizing:border-box}' +
    '#sosGroupRequest li:not(:last-child)::after{content:"";position:absolute;right:13px;top:30px;bottom:2px;width:2px;background:rgba(255,255,255,.12)}' +
    '#sosGroupRequest li b{display:block;line-height:28px;font-weight:700}#sosGroupRequest li span{display:block;font-size:.9rem;line-height:1.45}' +
    '#sosGroupRequest li.done{color:#c3cad8}#sosGroupRequest li.done::before{content:"✓";background:#0f5fc4;border-color:#2d88ff;color:#fff}#sosGroupRequest li.done::after{background:#2d88ff!important}' +
    '#sosGroupRequest li.now{color:#fff}#sosGroupRequest li.now::before{background:#2d88ff;border-color:#8cc4ff;color:#fff;box-shadow:0 0 0 5px rgba(45,136,255,.22)}';

  const STAGES = [
    ['שליחת בקשה', 'שם הקבוצה ועל מה היא'],
    ['אישור של מנהל SOS', 'תקבלו הודעה בהתראות ברגע שיאושר'],
    ['חיבור חשבון GitHub', 'שם נשמר האתר של הקבוצה, בחינם. אפשר להיכנס עם Google'],
    ['שמירת מפתח המנהל', 'המפתח שאיתו מנהלים את הקבוצה'],
    ['האתר עולה לאוויר', 'אוטומטי, לוקח כמה דקות'],
  ];

  /** Where the opening stands: everything before `at` is finished. */
  function stages(at) {
    return el('ol', {}, STAGES.map(([title, note], i) => {
      const li = el('li', { className: i < at ? 'done' : i === at ? 'now' : '' }, [el('b', { textContent: title })]);
      if (i >= at) li.append(el('span', { textContent: note }));
      li.dataset.n = String(i + 1);
      if (i === at) li.setAttribute('aria-current', 'step');
      return li;
    }));
  }

  function ensureStyles() {
    if (document.getElementById('sosGroupRequestStyle')) return;
    document.head.appendChild(el('style', { id: 'sosGroupRequestStyle', textContent: CSS }));
  }

  /** `go`: came from the approval notice, so an approved request moves straight to the next stage. */
  async function openDialog(opts) {
    if (isMainAdmin()) return openPage({ root: true });
    ensureStyles();
    const old = document.getElementById('sosGroupRequest');
    if (old) old.remove();
    const body = el('div', {}, [el('p', { textContent: 'טוען…' })]);
    const msg = el('div', { className: 'msg' });
    msg.setAttribute('role', 'status');
    const wrap = el('div', { id: 'sosGroupRequest' });
    const close = () => wrap.remove();
    const cancel = el('button', { type: 'button', textContent: 'סגירה', onclick: close });
    wrap.append(el('div', { className: 'box' }, [el('h3', { textContent: 'פתיחת קבוצה משלך' }), body, msg, cancel]));
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'פתיחת קבוצה משלך');
    wrap.addEventListener('click', (ev) => { if (ev.target === wrap) close(); });
    wrap.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
    document.body.append(wrap);
    const say = (text, busy) => { msg.textContent = text || ''; msg.className = busy ? 'msg busy' : 'msg'; };
    const row = (await load().catch(() => []))[0] || null;
    if (!wrap.isConnected) return;

    const goOn = (r) => openPage({ requestId: r.requestId, name: r.name });

    function showWaiting(name) {
      body.replaceChildren(el('p', { textContent: 'הבקשה לקבוצה "' + name + '" נשלחה ומחכה לאישור. אפשר לסגור את החלון ולהמשיך כרגיל.' }), stages(1));
      const timer = setInterval(async () => {
        if (!wrap.isConnected) return clearInterval(timer);
        if (document.hidden) return;
        const r = (await load().catch(() => []))[0];
        if (!r || r.status === 'PENDING' || !wrap.isConnected) return;
        clearInterval(timer);
        openDialog();
      }, 12000);
    }

    if (row && row.status === 'PENDING') return showWaiting(row.name);
    if (row && row.status === 'APPROVED') {
      if (opts && opts.go) {
        body.replaceChildren(el('p', { textContent: 'הקבוצה "' + row.name + '" אושרה. עוברים לשלב הבא…' }), stages(2));
        setTimeout(() => goOn(row), 1200);
        return;
      }
      const claim = el('button', { type: 'button', className: 'link', textContent: 'כבר הקמתי את האתר בדפדפן אחר' });
      claim.addEventListener('click', () => {
        const input = el('input', { id: 'sosGroupRequestUrl', inputMode: 'url', dir: 'ltr', placeholder: 'https://name.github.io/', autocomplete: 'off' });
        const check = el('button', { type: 'button', textContent: 'שמירת הכתובת' });
        check.addEventListener('click', async () => {
          check.disabled = true;
          say('בודק…', true);
          const res = await claimOpened(row, input.value).catch(() => ({ ok: false }));
          check.disabled = false;
          if (!res.ok) return say(ERRORS[res.code] || 'הבדיקה נכשלה. נסו שוב.');
          say('');
          showOpened(res.group);
        });
        claim.replaceWith(input, check);
        input.focus();
      });
      body.replaceChildren(
        el('p', { textContent: 'הקבוצה "' + row.name + '" אושרה. נשארו שלושה שלבים קצרים.' }),
        stages(2),
        el('button', { type: 'button', className: 'primary', id: 'sosGroupRequestGo', textContent: 'המשך להקמת הקבוצה', onclick: () => goOn(row) }),
        claim
      );
      return;
    }
    function showOpened(group) {
      body.replaceChildren(el('p', {}, ['הקבוצה שלך באוויר: ', el('a', { href: group.url, target: '_blank', rel: 'noopener', textContent: group.name })]), stages(STAGES.length));
    }
    if (row && row.status === 'OPENED') return showOpened(row.group);

    const name = el('input', { id: 'sosGroupRequestName', maxLength: 40, placeholder: 'שם הקבוצה', autocomplete: 'off' });
    const cat = el('select', { id: 'sosGroupRequestCategory' }, [el('option', { value: '', textContent: 'קטגוריה', disabled: true, selected: true })].concat(N.CATEGORIES.map((c) => el('option', { value: c.id, textContent: c.label }))));
    cat.setAttribute('aria-label', 'קטגוריה');
    name.addEventListener('input', () => say(nameTaken(name.value) ? ERRORS.NAME_TAKEN : ''));
    const desc = el('textarea', { id: 'sosGroupRequestDesc', rows: 2, maxLength: DESC_MAX, placeholder: 'על מה הקבוצה ולמי היא מיועדת? (לא חובה)' });
    const go = el('button', { type: 'button', className: 'primary', id: 'sosGroupRequestSend', textContent: 'שליחת בקשה' });
    go.addEventListener('click', async () => {
      if (!cat.value) return say('בחרו קטגוריה.');
      go.disabled = true;
      say('שולח…', true);
      const res = await submit(name.value, desc.value, cat.value).catch(() => ({ ok: false }));
      if (res.ok) {
        say('');
        return showWaiting(clean(name.value, 40));
      }
      say(ERRORS[res.code] || 'השליחה נכשלה. נסו שוב.');
      go.disabled = false;
    });
    body.replaceChildren(
      el('p', { textContent: row ? 'הבקשה הקודמת ("' + row.name + '") לא אושרה. אפשר לשלוח בקשה חדשה.' : 'קבוצה עם שם, לוגו וכתובת משלך.' }),
      name, cat, desc, msg, go, stages(0)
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
    const mark = !isMainAdmin() && latest && latest.from === me() ? { PENDING: 'ממתינה', APPROVED: 'אושרה' }[latest.status] || '' : '';
    let chip = item.querySelector('.sos-group-state');
    if (!mark) return chip && chip.remove();
    if (!chip) {
      chip = el('span', { className: 'sos-group-state' });
      chip.style.cssText = 'margin-inline-start:auto;border-radius:999px;padding:1px 8px;font-size:.75rem;font-weight:700;color:#fff';
      item.append(chip);
    }
    chip.textContent = mark;
    chip.style.background = latest.status === 'APPROVED' ? '#2d88ff' : 'rgba(255,255,255,.18)';
  }

  App.GroupRequests = Object.freeze({ STATUS, isMainAdmin, nameTaken, available: isSos010, load, submit, decide, openDialog, openPage, reportOpened });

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
