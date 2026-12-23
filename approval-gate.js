/**
 * שער האישור: פרסום ותגובה רק למי שהמנהל אישר.
 * הכלל סגור כברירת מחדל: כל עוד לא הצלחנו לוודא מהרשת שהמשתמש אושר, לא מפרסמים.
 * check() עונה מיד; ensure() מרענן פעם אחת את נתוני הקבוצה לפני שהוא מסרב.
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
    REMOVED: 'החשבון הוסר מהקבוצה.',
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

  /** Public content that this device itself is about to publish into the group. */
  function needsApproval(ev) {
    if (!ev || String(ev.pubkey || '').toLowerCase() !== String(App.publicKey || '').toLowerCase()) return '';
    const tags = Array.isArray(ev.tags) ? ev.tags : [];
    if (ev.kind === 1) return tags.some((t) => Array.isArray(t) && t[0] === 'e') ? 'comment_reply' : 'post_create';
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
      }
      return send.apply(null, arguments);
    };
    pool.__sosApprovalGuard = true;
  }

  App.ApprovalGate = Object.freeze({ check, ensure, message, guardPool });
  guardPool();
  document.addEventListener('DOMContentLoaded', guardPool);
  const timer = setInterval(guardPool, 500);
  setTimeout(() => clearInterval(timer), 60000);
})(typeof window !== 'undefined' ? window : globalThis);
