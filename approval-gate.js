/**
 * שער האישור: פרסום ותגובה רק למי שהמנהל אישר.
 * הכלל סגור כברירת מחדל: כל עוד לא הצלחנו לוודא מהרשת שהמשתמש אושר, לא מפרסמים.
 * check() עונה מיד; ensure() מרענן פעם אחת את נתוני הקבוצה לפני שהוא מסרב.
 * require() עושה את זה מול המשתמש: אם אי אפשר לפרסם נפתח חלון שמסביר למה.
 * guardPool() הוא קו ההגנה האחרון: שום מסך לא יכול לשלוח פוסט, תגובה או שידור בלי אישור.
 */
(function initApprovalGate(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const LIVE_KIND = 25051;
  const TEXT = Object.freeze({
    PENDING_APPROVAL: 'החשבון ממתין לאישור מנהל. אחרי האישור אפשר לפרסם ולהגיב.',
    APPROVAL_UNVERIFIED: 'לא הצלחנו לוודא שהחשבון אושר. בדקו את החיבור לרשת ונסו שוב.',
    BLOCKED: 'החשבון חסום בקבוצה.',
    REMOVED: 'האישור של החשבון בוטל, ולכן אי אפשר לפרסם או להגיב.',
  });

  const MS = () => App.MembershipState || window.SosMembershipState || null;

  function check(action) {
    const ms = MS();
    if (!ms || typeof ms.canPerformMemberAction !== 'function') {
      return App.REQUIRE_ADMIN_APPROVAL ? { ok: false, code: 'APPROVAL_UNVERIFIED' } : { ok: true, code: 'NOT_LOADED' };
    }
    if (typeof ms.ensureCache === 'function') ms.ensureCache();
    return ms.canPerformMemberAction(App.publicKey, action || 'post_create');
  }

  async function ensure(action) {
    let r = check(action);
    if (r.ok || (r.code !== 'APPROVAL_UNVERIFIED' && r.code !== 'PENDING_APPROVAL')) return r;
    const net = App.FirstGroupNetworkAuthority || window.SosFirstGroupNetworkAuthority;
    if (net && typeof net.reconcile === 'function') {
      await Promise.resolve(net.reconcile('approval')).catch(() => null);
      r = check(action);
    }
    return r;
  }

  const message = (code) => TEXT[code] || 'אין הרשאה לפרסם בקבוצה (' + code + ')';

  // ---- the window the member sees ----
  const DIALOG_ID = 'sosApprovalDialog';
  const TITLE = Object.freeze({
    PENDING_APPROVAL: 'ממתין לאישור מנהל',
    APPROVAL_UNVERIFIED: 'לא הצלחנו לבדוק את האישור',
    BLOCKED: 'החשבון חסום',
    REMOVED: 'האישור בוטל',
    CHECKING: 'רק רגע…',
    APPROVED: 'החשבון אושר!',
  });
  const BODY = Object.freeze({
    PENDING_APPROVAL: 'החשבון שלך מחכה לאישור של מנהל הקבוצה. אחרי האישור אפשר לפרסם פוסטים ולהגיב.',
    BLOCKED: 'מנהל הקבוצה חסם את החשבון, ולכן אי אפשר לפרסם או להגיב.',
    REMOVED: 'מנהל הקבוצה ביטל את האישור של החשבון, ולכן אי אפשר לפרסם או להגיב.',
    CHECKING: 'בודקים אם מנהל הקבוצה כבר אישר את החשבון.',
    APPROVED: 'עכשיו אפשר לפרסם פוסטים ולהגיב.',
  });
  const RETRY = ['PENDING_APPROVAL', 'APPROVAL_UNVERIFIED'];
  let watch = null;

  function closeDialog() {
    clearInterval(watch);
    watch = null;
    const el = document.getElementById(DIALOG_ID);
    if (el) el.remove();
  }

  function render(code, action, text, title) {
    let el = document.getElementById(DIALOG_ID);
    if (!el) {
      if (!document.getElementById(DIALOG_ID + 'Css')) {
        const css = document.createElement('style');
        css.id = DIALOG_ID + 'Css';
        css.textContent =
          '#sosApprovalDialog{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.72);direction:rtl;font-family:inherit}' +
          '#sosApprovalDialog .sad-card{width:100%;max-width:360px;box-sizing:border-box;background:#14161d;color:#fff;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:0 22px 20px;text-align:center;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.6)}' +
          '#sosApprovalDialog .sad-bar{height:4px;margin:0 -22px 22px;background:linear-gradient(90deg,#2d88ff,#22c55e,#ff2d55)}' +
          '#sosApprovalDialog .sad-icon{width:60px;height:60px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;background:rgba(45,136,255,.16);color:#6db0ff}' +
          '#sosApprovalDialog[data-code="APPROVED"] .sad-icon{background:rgba(34,197,94,.18);color:#4ade80}' +
          '#sosApprovalDialog h2{margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:700;color:#fff}' +
          '#sosApprovalDialog p{margin:0 0 20px;font-size:15px;line-height:1.55;color:#c6cad3}' +
          '#sosApprovalDialog button{display:block;width:100%;min-height:46px;border:0;border-radius:12px;font:inherit;font-size:16px;font-weight:700;cursor:pointer;color:#fff;background:#2d88ff}' +
          '#sosApprovalDialog button+button{margin-top:10px;background:#2a2e3a}' +
          '#sosApprovalDialog button:focus-visible{outline:2px solid #fff;outline-offset:2px}';
        document.head.appendChild(css);
      }
      el = document.createElement('div');
      el.id = DIALOG_ID;
      el.setAttribute('role', 'alertdialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'sadTitle');
      el.setAttribute('aria-describedby', 'sadText');
      el.innerHTML =
        '<div class="sad-card"><div class="sad-bar"></div><div class="sad-icon" aria-hidden="true">' +
        '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path></path></svg></div>' +
        '<h2 id="sadTitle"></h2><p id="sadText"></p><button type="button" data-sad="ok">הבנתי</button><button type="button" data-sad="retry">בדיקה חוזרת</button></div>';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = e.target === el ? 'ok' : e.target.getAttribute && e.target.getAttribute('data-sad');
        if (act === 'ok') closeDialog();
        if (act === 'retry') recheck(el.dataset.action);
      });
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') closeDialog();
      });
      document.body.appendChild(el);
    }
    el.dataset.code = code;
    el.dataset.action = action || 'post_create';
    el.querySelector('path').setAttribute('d', code === 'APPROVED' ? 'M5 13l4 4L19 7' : 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z');
    el.querySelector('h2').textContent = title || TITLE[code] || 'הפרסום לא הושלם';
    el.querySelector('p').textContent = text || BODY[code] || message(code);
    el.querySelector('[data-sad="retry"]').hidden = RETRY.indexOf(code) === -1;
    el.querySelector('[data-sad="retry"]').style.display = RETRY.indexOf(code) === -1 ? 'none' : '';
    el.querySelector('[data-sad="ok"]').focus();
    clearInterval(watch);
    watch = null;
    // An approval that arrives while the window is open is shown right away.
    if (RETRY.indexOf(code) !== -1) {
      watch = setInterval(() => { if (check(el.dataset.action).ok) render('APPROVED', el.dataset.action); }, 1500);
    }
  }

  async function recheck(action) {
    render('CHECKING', action);
    const r = await ensure(action);
    if (document.getElementById(DIALOG_ID)) render(r.ok ? 'APPROVED' : r.code, action);
  }

  /** Shows why publishing is refused. A plain text shows any other failure. */
  function prompt(code, action, title) {
    render(TITLE[code] || TEXT[code] ? code : 'ERROR', action, TITLE[code] || TEXT[code] ? '' : code, title);
  }

  /** true when the member may publish; otherwise explains why in a window and returns false. */
  async function requireApproval(action) {
    if (check(action).ok) return true;
    // A known answer is shown at once; the network is asked in the background of the open window.
    const known = check(action).code;
    const slow = known === 'APPROVAL_UNVERIFIED' ? setTimeout(() => render('CHECKING', action), 250) : null;
    if (!slow) {
      prompt(known, action);
      if (known === 'PENDING_APPROVAL') ensure(action).catch(() => null);
      return false;
    }
    const r = await ensure(action).catch(() => ({ ok: false, code: 'APPROVAL_UNVERIFIED' }));
    clearTimeout(slow);
    if (r.ok) {
      closeDialog();
      return true;
    }
    prompt(r.code, action);
    return false;
  }

  // Touching a comment box explains the wait before anything is typed. Reading comments stays open to everyone.
  const COMMENT_BOX = '#videoCommentInput, #videoCommentSend, .feed-comments__form textarea, .feed-comments__form button, [data-live-chat-form] input, [data-live-chat-form] button';
  function onCommentTouch(e) {
    const box = e.target && e.target.closest && e.target.closest(COMMENT_BOX);
    if (!box || App.guestMode === true || !App.publicKey) return;
    const r = check('comment_reply');
    if (r.ok || r.code === 'APPROVAL_UNVERIFIED') return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof box.blur === 'function') box.blur();
    requireApproval('comment_reply');
  }
  document.addEventListener('click', onCommentTouch, true);

  /** Public content that this device itself is about to publish into the group. */
  function needsApproval(ev) {
    if (!ev || String(ev.pubkey || '').toLowerCase() !== String(App.publicKey || '').toLowerCase()) return '';
    const tags = Array.isArray(ev.tags) ? ev.tags : [];
    if (ev.kind === 1) return tags.some((t) => Array.isArray(t) && t[0] === 'e') ? 'comment_reply' : 'post_create';
    if (ev.kind === 6) return 'post_create';
    if (ev.kind === LIVE_KIND) {
      const type = (tags.find((t) => Array.isArray(t) && t[0] === 'type') || [])[1];
      if (type === 'live-chat') return 'comment_reply';
      if (type === 'live-post' || type === 'live-status') return 'group_media_publish';
    }
    return '';
  }

  function guardPool() {
    const pool = App.pool;
    if (!pool || typeof pool.publish !== 'function' || pool.__sosApprovalGuard) return;
    const send = pool.publish.bind(pool);
    pool.publish = function (relays, ev) {
      const action = App.REQUIRE_ADMIN_APPROVAL ? needsApproval(ev) : '';
      if (action) {
        const r = check(action);
        if (!r.ok) {
          console.warn('[APPROVAL] publish blocked', { kind: ev.kind, code: r.code });
          return [Promise.reject(Object.assign(new Error(message(r.code)), { code: r.code }))];
        }
        const full = action === 'post_create' && App.PostLimits ? App.PostLimits.refuse(ev) : null;
        if (full) return [Promise.reject(Object.assign(new Error(full.title + '. ' + full.text), { code: 'LIMIT' }))];
      }
      return send.apply(null, arguments);
    };
    pool.__sosApprovalGuard = true;
  }

  App.ApprovalGate = Object.freeze({ check, ensure, message, guardPool, prompt, require: requireApproval });
  guardPool();
  document.addEventListener('DOMContentLoaded', guardPool);
  const timer = setInterval(guardPool, 500);
  setTimeout(() => clearInterval(timer), 60000);
})(typeof window !== 'undefined' ? window : globalThis);
