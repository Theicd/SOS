/**
 * הודעות מהקבוצה עצמה בכפתור ההתראות: החשבון אושר, הבקשה לקבוצה אושרה או נדחתה, ולמנהל הראשי – בקשה חדשה.
 * כל הודעה נשמרת ברשימת ההתראות, קופצת פעם אחת ככרטיסייה, ולחיצה עליה ממשיכה לשלב הבא.
 */
(function initMemberNotices(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const TAG = (window.SOS_GROUP && window.SOS_GROUP.networkTag) || 'israel-network';
  const TOAST_ID = 'sosNoticeToast';
  const APPROVAL_EVERY_MS = 4000;
  const GROUPS_EVERY_MS = 45000;
  const RECENT_SEC = 3 * 24 * 3600;
  const DECLINED_SEC = 14 * 24 * 3600;
  const SEEN_MAX = 200;

  const me = () => (App.guestMode !== true && /^[0-9a-f]{64}$/i.test(String(App.publicKey || '')) ? App.publicKey.toLowerCase() : '');
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_e) {} };
  const now = () => Math.floor(Date.now() / 1000);
  const groupName = () => (window.SosGroupBrand ? window.SosGroupBrand.name() : 'SOS');
  const queue = [];

  // ---------------------------------------------------------------- showing a notice

  /** What a click does. The text before ":" also chooses the icon in the list. */
  function run(action) {
    closeToast();
    const what = String(action || '');
    if (what === 'approved:post' && typeof window.openCompose === 'function') return window.openCompose({});
    if (what.indexOf('approved') === 0) return App.ApprovalGate && App.ApprovalGate.prompt('APPROVED');
    if (what === 'group:continue') return App.GroupRequests && App.GroupRequests.openDialog({ go: true });
    if (what === 'group:review') return App.GroupAdminProductUi && App.GroupAdminProductUi.open('groups');
    if (what === 'group:activate') return App.GroupAdminProductUi && App.GroupAdminProductUi.open();
    if (what === 'group:listed') return undefined;
    return App.GroupRequests && App.GroupRequests.openDialog();
  }

  function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  function closeToast() {
    const t = document.getElementById(TOAST_ID);
    if (!t) return;
    t.removeAttribute('id');
    t.classList.remove('pwa-update-toast--visible');
    setTimeout(() => { t.remove(); nextToast(); }, 320);
  }

  function nextToast() {
    if (!queue.length || document.getElementById(TOAST_ID)) return;
    // One card at a time: an update card or the approval window goes first.
    if (document.querySelector('.pwa-update-toast, #sosApprovalDialog, #sosGroupRequest')) {
      setTimeout(nextToast, 5000);
      return;
    }
    const n = queue.shift();
    const toast = el('div', 'pwa-update-toast');
    toast.id = TOAST_ID;
    toast.dir = 'rtl';
    toast.setAttribute('role', 'status');
    const logo = el('img', 'pwa-update-toast__logo');
    logo.src = window.SosGroupBrand ? window.SosGroupBrand.logo() : './icons/sos-logo-mobile.png';
    logo.alt = '';
    const content = el('div', 'pwa-update-toast__content');
    content.append(el('span', 'pwa-update-toast__title', n.title), el('span', 'pwa-update-toast__subtitle', n.content));
    const actions = el('div', 'pwa-update-toast__actions');
    const no = el('button', 'pwa-update-toast__later', 'סגירה');
    const yes = el('button', 'pwa-update-toast__now', n.button);
    no.type = yes.type = 'button';
    no.addEventListener('click', closeToast);
    yes.addEventListener('click', () => run(n.toastAction || n.action));
    actions.append(no, yes);
    toast.append(logo, content, actions);
    toast.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('pwa-update-toast--visible'), 60);
  }

  /** The phone or computer shows it too, when the person allowed notifications and is on another screen. */
  async function systemNotification(n) {
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
    const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
    if (reg) await reg.showNotification(n.title, { body: n.content, icon: './icons/sos-app-icon-192.png', tag: n.id, dir: 'rtl', lang: 'he', data: { type: 'sos-notice', url: './videos.html' } }).catch(() => {});
  }

  function post(n) {
    const key = 'sos_notices_seen_v1:' + me();
    const seen = read(key) || [];
    if (!me() || seen.indexOf(n.id) !== -1 || typeof App.addSystemNotice !== 'function') return false;
    // The list is loaded a few seconds after login; writing before that would be overwritten.
    if (!App.notificationsRestored) return false;
    App.addSystemNotice(n);
    write(key, seen.concat(n.id).slice(-SEEN_MAX));
    // The requests screen itself is open, or one click away with its red number.
    const inPanel = n.action === 'group:review' && App.GroupAdminProductUi && App.GroupAdminProductUi.isOpen && App.GroupAdminProductUi.isOpen();
    if (n.button && !inPanel) {
      queue.push(n);
      nextToast();
    }
    systemNotification(n);
    return true;
  }

  // ---------------------------------------------------------------- the account was approved

  function watchApproval() {
    const pk = me();
    const gate = App.ApprovalGate;
    if (!pk || !gate || !App.REQUIRE_ADMIN_APPROVAL) return;
    const key = 'sos_member_status_v1:' + TAG + ':' + pk;
    const known = read(key);
    const r = gate.check('post_create');
    if (!r.ok) {
      const next = { PENDING_APPROVAL: 'pending', REMOVED: 'removed', BLOCKED: 'blocked' }[r.code];
      if (next && known !== next) write(key, next);
      return;
    }
    if (known === 'approved') return;
    const ms = App.MembershipState;
    const snap = !known && ms && ms.getMemberSnapshot ? ms.getMemberSnapshot(pk) : null;
    // On a new device there is no memory of waiting; an approval of the last days is still news.
    const fresh = known || (snap && snap.status === 'ACTIVE' && snap.record && now() - Number(snap.record.createdAt || 0) < RECENT_SEC);
    if (!fresh) return write(key, 'approved');
    // An open approval window already turns into "approved" by itself.
    const watching = !!document.getElementById('sosApprovalDialog');
    const done = post({
      id: 'sos-approved:' + TAG + ':' + ((snap && snap.record && snap.record.createdAt) || now()),
      title: 'החשבון שלך אושר',
      content: 'אפשר לפרסם פוסטים ולהגיב ב-' + groupName() + '.',
      action: 'approved',
      toastAction: 'approved:post',
      button: watching ? '' : 'פרסום פוסט',
    });
    if (done) write(key, 'approved');
  }

  // ---------------------------------------------------------------- opening a group

  let groupsBusy = false;
  let groupsAt = 0;
  let follow = false;

  async function watchGroups(force) {
    const G = App.GroupRequests;
    const pk = me();
    if (!G || !G.available() || !pk || groupsBusy || document.hidden || !App.notificationsRestored) return;
    if (!force && Date.now() - groupsAt < (follow ? GROUPS_EVERY_MS : GROUPS_EVERY_MS * 4)) return;
    groupsBusy = true;
    groupsAt = Date.now();
    try {
      const rows = await G.load();
      const admin = G.isMainAdmin();
      follow = admin || rows.some((r) => r.status === 'PENDING');
      // Someone who never asked for a group is looked up once per visit.
      if (!follow) groupsAt = Infinity;
      rows.forEach((r) => {
        if (admin) {
          if (r.status !== 'PENDING') return;
          post({ id: 'sos-group:' + r.requestId + ':ask', title: r.direct ? 'קהילה חדשה נפתחה' : 'בקשה חדשה לפתיחת קהילה', content: (r.direct ? 'מחכה לאישור שלך כדי להופיע בשאר הקהילות: "' : 'מחכה לאישור שלך: "') + r.name + '"', action: 'group:review', button: 'לבקשה', createdAt: r.createdAt });
          return;
        }
        if (r.status === 'APPROVED') {
          post({ id: 'sos-group:' + r.requestId + ':yes', title: 'הקהילה "' + r.name + '" אושרה', content: 'לחצו כדי להמשיך להקמת הקהילה.', action: 'group:continue', button: 'המשך להקמה', createdAt: r.decidedAt });
        }
        if (r.status === 'REJECTED' && now() - (r.decidedAt || 0) < DECLINED_SEC) {
          post({ id: 'sos-group:' + r.requestId + ':no', title: 'הבקשה לקהילה "' + r.name + '" לא אושרה', content: 'אפשר לשלוח בקשה חדשה.', action: 'declined:group', button: 'פרטים', createdAt: r.decidedAt });
        }
      });
    } catch (_e) {
      // the next round asks again
    } finally {
      groupsBusy = false;
    }
  }

  // ---------------------------------------------------------------- a new community and its place in the index

  /** For the main admin of a community: activate it first, then wait for the approval of SOS010. */
  let joinAt = 0;
  async function watchJoin() {
    if (Date.now() < joinAt) return;
    const G = App.GroupRequests;
    if (!window.SOS_GROUP || !G || !G.askToJoin || !me() || document.hidden || !App.notificationsRestored) return;
    const before = G.joinState();
    if (before === 'LISTED') return;
    const st = await G.askToJoin();
    // Waiting for an answer: once in three minutes is enough, and it costs the relays almost nothing.
    joinAt = st === 'SENT' || st === 'REJECTED' ? Date.now() + 180000 : 0;
    if (st === 'ACTIVATE' && needsActivation()) {
      post({ id: 'sos-community:' + TAG + ':activate', title: 'נשאר צעד אחד', content: 'הפעילו את ניהול הקהילה כדי לאשר חברים ולפרסם.', action: 'group:activate', button: 'הפעלה' });
    }
    if (st === 'LISTED' && read('sos_group_join_v1')) {
      post({ id: 'sos-community:' + TAG + ':listed', title: 'הקהילה אושרה', content: 'הפוסטים והשידורים של ' + groupName() + ' מופיעים עכשיו בכל הקהילות.', action: 'group:listed', button: 'מעולה' });
    }
  }

  /** The relays answered that there is no control chain yet; while it is still loading nothing is said. */
  function needsActivation() {
    const ui = App.GroupAdminProductUi;
    return !!(ui && ui.needsBootstrap && ui.needsBootstrap());
  }

  App.MemberNotices = Object.freeze({ run, checkGroups: () => watchGroups(true) });

  function boot() {
    setInterval(watchApproval, APPROVAL_EVERY_MS);
    setTimeout(() => {
      watchGroups(true);
      setInterval(() => watchGroups(false), 5000);
    }, 9000);
    if (window.SOS_GROUP) {
      setTimeout(watchJoin, 6000);
      setInterval(watchJoin, 15000);
      window.addEventListener('sos-first-group-state-changed', () => setTimeout(watchJoin, 500));
    }
    window.addEventListener('sos-identity-ready', () => { groupsAt = 0; });
    window.addEventListener('sos-group-request-sent', () => { follow = true; groupsAt = Date.now(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && follow) watchGroups(true); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
