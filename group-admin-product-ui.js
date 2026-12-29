/**
 * Group Admin Product UI — Package 897 first-group control center (Hebrew).
 * Visibility follows signed effective authority from FirstGroupAdmin; it is never authority itself.
 * Every action goes through the FirstGroupAdmin gateway (session + context + signed state + typed signer).
 * Layout: styles/group-admin.css. The sections sit in a side menu that replaces the site's own menu while this is open.
 */
(function initGroupAdminProductUi(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});

  /** User-centric management: search a user, open the user panel, edit role + permissions, save. */
  const TABS = Object.freeze([
    { id: 'members', label: 'כל המשתמשים', icon: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a4 4 0 0 0-3-3.8M15.5 4.2a3 3 0 0 1 0 5.6' },
    { id: 'admins', label: 'מנהלים', icon: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4' },
    { id: 'reports', label: 'דיווחים', icon: 'M5 21V4h11l-1.5 4L16 12H5' },
    { id: 'activity', label: 'פעילות ניהולית', icon: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z' },
    { id: 'groups', label: 'בקשות לקהילות', icon: 'M4 5h16v14H4zM4 13h4l1.5 3h5l1.5-3h4', group: 'קהילות' },
    { id: 'index', label: 'אינדקס קהילות', icon: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z' },
    { id: 'settings', label: 'הגדרות', icon: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5', group: '' },
  ]);
  // Older entry points (menu 'home', deep links) land on the matching section.
  const TAB_ALIASES = Object.freeze({ home: 'members', details: 'settings', roles: 'members', qr: 'members', invites: 'members', security: 'activity' });
  const EDITABLE_ROLES = Object.freeze(['MEMBER', 'MODERATOR', 'ADMIN', 'SENIOR_ADMIN']);
  /** User-facing grouping only; the canonical capability set and its rules are unchanged. */
  // ההזמנות בוטלו. ההרשאות נשארות בפורמט החתום של הקבוצה, ולא מוצגות ולא ניתנות להענקה מהממשק.
  const RETIRED_CAPS = Object.freeze(['INVITE_USERS', 'MANAGE_INVITES']);
  const liveCaps = (caps) => caps.filter((c) => RETIRED_CAPS.indexOf(c) === -1);
  const PRIMARY_CAPS = Object.freeze(['MODERATE_CONTENT', 'MANAGE_MEMBERS', 'MANAGE_BLOCKLIST']);
  const CAP_HELP = Object.freeze({
    MODERATE_CONTENT: 'מאפשר להסיר פוסטים ותגובות של משתמשים אחרים.',
    MANAGE_MEMBERS: 'מאפשר לאשר משתמשים ולבטל אישור. לא מאפשר לשנות הרשאות.',
    MANAGE_BLOCKLIST: 'מאפשר לחסום ולשחרר חסימה של משתמשים בקהילה.',
    MANAGE_ADMINS: 'מינוי והסרה של מנהלים.',
    MANAGE_PERMISSIONS: 'שינוי הרשאות של משתמשים.',
    MANAGE_GROUP_SETTINGS: 'שינוי שם, תיאור ולוגו של הקהילה.',
    VIEW_AUDIT_LOG: 'צפייה ביומן הפעולות הניהוליות.',
  });
  const INACTIVE_STATUS_TEXT = 'מערכת הניהול עדיין לא הופעלה. ניתן לצפות ולהכין הרשאות, אך לא לשמור שינויים.';
  const SAVE_AFTER_ACTIVATION_TEXT = 'ניתן לשמור לאחר הפעלת מערכת הניהול';
  const ACTIVE_WRITES_OFF_TEXT = 'מערכת הניהול הופעלה. שמירת שינויים תיפתח בשלב הבא.';
  const NO_DATA_TEXT = 'עדיין אין נתונים';

  const LABELS = Object.freeze({
    ADD_ADMIN: 'הוספת מנהל',
    REMOVE_ADMIN: 'הסרת מנהל',
    REMOVE_MEMBER: 'ביטול האישור',
    SAVE_PERMISSIONS: 'שמירת הרשאות',
    SAVE_DETAILS: 'שמירת פרטים',
    CONFIRM: 'כן',
    CANCEL: 'לא',
  });

  const STATUS_LABELS = Object.freeze({
    ACTIVE: 'פעיל',
    REMOVED: 'הוסר',
    BLOCKED: 'חסום',
    CONFLICT: 'במחלוקת',
    UNKNOWN: 'לא ידוע',
    ROOT: 'פעיל',
  });

  let shellEl = null;
  let activeTab = 'members';
  /** The section the admin chose; restored when a short permission re-check hid it for a moment. */
  let wantedTab = '';
  /** Sections that are one list and always fit the screen. */
  const FIT_TABS = ['members', 'admins', 'activity', 'index'];
  let selectedMember = '';
  let draftCaps = null;
  let advancedCapsOpen = false;
  let busy = false;
  let searchSeq = 0;
  let searchTimer = null;
  let controlProbe = null;
  let probeBusy = false;
  let userContent = [];
  const profiles = new Map();

  function isV2() {
    return window.SOS_ACCESS_CONTROL_V2 === true;
  }
  function FGA() {
    return App.FirstGroupAdmin || window.SosFirstGroupAdmin || null;
  }
  function GCS() {
    return App.GroupControlState || window.SosGroupControlState || null;
  }
  function MS() {
    return App.MembershipState || window.SosMembershipState || null;
  }
  function actor() {
    return typeof App.publicKey === 'string' ? App.publicKey.trim().toLowerCase() : '';
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeLogoSrc(ref) {
    const s = String(ref || '');
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s)) return s;
    if (/^https:\/\/[^\s"'<>()\\`]{1,500}$/.test(s)) return s;
    return '';
  }

  /** V2 off: read-only relay probe of the control chain for the root, used by the status line and Gate 1.5. */
  function refreshControlProbe() {
    const f = FGA();
    if (isV2() || probeBusy || !f || typeof f.probeNetworkControl !== 'function' || !f.isConfiguredRoot(actor())) return;
    probeBusy = true;
    const who = actor();
    f.probeNetworkControl()
      .then((r) => {
        if (actor() === who) controlProbe = r;
      })
      .catch(() => {})
      .then(() => {
        probeBusy = false;
        if (isOpen() && actor() === who) renderTab(activeTab);
      });
  }

  function controlActiveWritesOff() {
    return !isV2() && !!controlProbe && controlProbe.status === 'VERIFIED';
  }

  function canActivateControl() {
    const f = FGA();
    const p = controlProbe;
    return !isV2() && !!p && p.ok === true && p.controlEvents === 0 && p.relaysOk >= 2 && !!f && f.isConfiguredRoot(actor());
  }

  function admissionServiceActive() {
    const p = controlProbe;
    return !!p && p.status === 'VERIFIED' && Array.isArray(p.admissionServiceCaps) && p.admissionServiceCaps.indexOf('FINALIZE_MEMBERSHIP_ADMISSION') !== -1;
  }

  function needsBootstrap() {
    const f = FGA();
    if (!f || !isV2() || !actor() || App.guestMode) return false;
    // Only after relays confirmed there is no control chain yet (never while authority is still loading).
    const n = App.FirstGroupNetworkAuthority;
    const s = n ? n.status() : null;
    if (!s || s.relaysOk === 0 || s.lastError !== 'NO_VERIFIED_CONTROL') return false;
    const a = f.myAuthority();
    return !a.verified && f.isConfiguredRoot(actor()) && f.contextCheck().ok;
  }

  function canSeeGroupAdminMenu() {
    const f = FGA();
    if (!f || !isV2() || App.guestMode) return false;
    return f.canSeeAdminMenu() || needsBootstrap();
  }

  function canSeeModerationOnly() {
    const f = FGA();
    return !!f && typeof f.canSeeModeration === 'function' && f.canSeeModeration() === true;
  }

  /** MODERATE_CONTENT holders without a management capability: "ניהול קבוצה" opens moderation-only mode. */
  function canSeeReportsEntry() {
    if (!isV2() || App.guestMode || !actor()) return false;
    return !canSeeGroupAdminMenu() && canSeeModerationOnly();
  }

  /** Single "ניהול קבוצה" entry: management caps (scoped sections) or MODERATE_CONTENT (reports-only). */
  function canSeeControlMenu() {
    return canSeeGroupControl() || canSeeReportsEntry();
  }

  let reportsOnly = false;

  /** Moderation-only mode exposes only report handling; blocking needs MANAGE_BLOCKLIST itself. */
  function modeSections() {
    const s = sections();
    if (!reportsOnly) return s;
    const f = FGA();
    const caps = f ? f.myAuthority().caps : [];
    return { reports: !!s.reports, moderation: !!s.moderation, blockMembers: caps.indexOf('MANAGE_BLOCKLIST') !== -1 };
  }

  function PIN() {
    return App.AdminPinLock || window.SosAdminPinLock || null;
  }

  function pinUnlocked() {
    const p = PIN();
    return !!(p && p.isUnlocked(actor()));
  }

  /** V2 on: signed authority (existing rule). V2 off: only the configured first-group root sees the read-only panel. */
  function canSeeGroupControl() {
    const f = FGA();
    if (!f || !actor() || App.guestMode) return false;
    if (isV2()) return canSeeGroupAdminMenu();
    return f.isConfiguredRoot(actor()) === true;
  }

  function controlStatus() {
    return isV2() ? 'ACTIVE_PATH' : 'CONTROL_PLANE_NOT_ACTIVE';
  }

  /** Every panel open and privileged action needs a server admin session (Admin 2FA / PIN). */
  function adminSession() {
    const p = PIN();
    return p ? p.requestUnlock() : Promise.resolve({ ok: false });
  }

  function isActiveMember() {
    const ms = MS();
    const pk = actor();
    if (!pk || !ms) return false;
    if (typeof ms.membershipAccessAllowed === 'function') return ms.membershipAccessAllowed(pk) === true;
    return false;
  }

  function sections() {
    const f = FGA();
    return f ? f.visibleSections() : {};
  }

  /** V2 off: every tab is read-only navigation for the root. V2 on: tabs follow signed authority. */
  function tabAllowed(tabId, s) {
    const id = TAB_ALIASES[tabId] || tabId;
    if (id === 'groups' || id === 'index') return !reportsOnly && canOpenNewGroup();
    if (!isV2()) return id !== 'reports' && TABS.some((t) => t.id === id);
    const v = s || sections();
    const f = FGA();
    if (reportsOnly) return id === 'reports' && !!v.reports;
    if (id === 'members') return !!v.members || (!!f && needsBootstrap());
    if (id === 'admins') return !!v.admins;
    if (id === 'reports') return !!v.reports;
    if (id === 'activity') return !!v.security;
    if (id === 'settings') return !!(v.members || v.admins || v.security || v.editDetails) || needsBootstrap();
    return false;
  }

  function firstAllowedTab(s) {
    const t = TABS.find((x) => tabAllowed(x.id, s));
    return t ? t.id : 'members';
  }

  // ---------------------------------------------------------------- styles

  /** The style sheet is part of videos.html; this keeps the screen usable if the page is older than the script. */
  function ensureStyles() {
    if (document.querySelector('link[href*="group-admin.css"]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = './styles/group-admin.css?v=4';
    document.head.appendChild(link);
  }

  function setMsg(text, cls) {
    const el = document.getElementById('sosGapMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'gap-msg' + (cls ? ' ' + cls : '');
    clearTimeout(setMsg.timer);
    if (text && cls === 'ok') setMsg.timer = setTimeout(() => setMsg('', ''), 6000);
  }

  const ERROR_TEXT = {
    UNAUTHORIZED: 'אין הרשאה לפעולה זו',
    ALREADY_BOOTSTRAPPED: 'מערכת הניהול כבר הופעלה',
    DELEGATION_EXISTS: 'השירות כבר הופעל',
    DELEGATION_NOT_ACTIVE: 'השירות אינו פעיל',
    DELEGATE_HAS_OTHER_CAPABILITIES: 'למפתח השירות יש כבר הרשאות אחרות. הפעולה נעצרה.',
    ADMISSION_SERVICE_NOT_CONFIGURED: 'שירות הקבלה אינו מוגדר',
    ADMISSION_SERVICE_CONTROL_MISMATCH: 'שירות הקבלה עדיין לא רואה את מצב הניהול העדכני. נסו שוב בעוד דקה.',
    ADMISSION_SERVICE_KEY_MISMATCH: 'מפתח שירות הקבלה אינו תואם. הפעולה נעצרה.',
    NETWORK_AUTHORITY_UNVERIFIED: 'אין חיבור מספיק לשרתי הרשת. נסו שוב בעוד רגע.',
    SESSION_REVOKED: 'ההתחברות אינה בתוקף. התחברו מחדש.',
    SESSION_ACCOUNT_MISMATCH: 'החשבון השתנה. רעננו את הדף.',
    STALE_BASE: 'המצב התעדכן בלשונית אחרת. נסו שוב.',
    SELF_GRANT_FORBIDDEN: 'אי אפשר להעניק הרשאות לעצמכם',
    DELEGATION_ESCALATION: 'אין הרשאה להעניק הרשאה זו',
    ROOT_IMMUTABLE: 'המנהל הראשי מוגן',
    ROOT_PROTECTED: 'המנהל הראשי מוגן',
    ROOT_TARGET_FORBIDDEN: 'המנהל הראשי מוגן',
    TARGET_NOT_ACTIVE_MEMBER: 'המשתמש עדיין לא אושר',
    TARGET_NOT_REMOVABLE: 'לא ניתן להסיר משתמש זה',
    FIRST_GROUP_CONTEXT_MISMATCH: 'הניהול זמין לקהילה הראשית בלבד',
    NO_VERIFIED_CONTROL: 'הנתונים לא נטענו. נסו שוב.',
    CONTROL_CONFLICT: 'קיימת מחלוקת במצב הניהול',
    LOGO_TOO_LARGE: 'הלוגו גדול מדי',
    BAD_LOGO_REF: 'קובץ לוגו לא נתמך',
    NO_CHANGES: 'אין שינויים לשמירה',
    CONTROL_PLANE_NOT_ACTIVE: SAVE_AFTER_ACTIVATION_TEXT,
    V2_REQUIRED: SAVE_AFTER_ACTIVATION_TEXT,
    TARGET_NOT_MEMBER: 'המשתמש עדיין לא אושר',
    ADMIN_PIN_REQUIRED: 'נדרש קוד מנהל',
    ADMIN_2FA_SERVICE_UNAVAILABLE: 'שירות אימות המנהל אינו זמין כרגע',
    ADMIN_SESSION_EXPIRED: 'פג תוקף אימות המנהל. הזינו שוב את קוד המנהל',
    ADMIN_STEP_UP_CANCELLED: 'פעולה רגישה דורשת הזנה חוזרת של קוד המנהל',
    ADMIN_STEP_UP_REQUIRED: 'פעולה רגישה דורשת הזנה חוזרת של קוד המנהל',
    ADMIN_2FA_DENIED: 'שרת אימות המנהל לא אישר את הפעולה',
    ALREADY_BLOCKED: 'המשתמש כבר חסום',
    ALREADY_MEMBER: 'המשתמש כבר מאושר',
    TARGET_BLOCKED: 'המשתמש חסום. הסירו קודם את החסימה',
    TARGET_NOT_ADDABLE: 'אי אפשר לאשר את המשתמש כרגע',
    NOT_DEFAULT_COMMUNITY: 'פעולה זו זמינה בקהילה הראשית בלבד',
    NOTHING_TO_RECONCILE: 'אין משתמשים שמחכים לאישור',
    RECONCILE_PARTIAL: 'חלק מהמשתמשים אושרו. נסו שוב כדי להשלים',
    NOT_KNOWN_SOS_ACCOUNT: 'המשתמש לא נרשם לקהילה',
    TARGET_REMOVED: 'האישור של המשתמש בוטל',
    MEMBERSHIP_PENDING_READBACK: 'האישור נשלח. נסו לשמור את ההרשאות שוב בעוד רגע.',
    RELAY_QUERY_FAILED: 'אין חיבור לשרתי הרשת. נסו שוב בעוד רגע.',
    NO_MEMBER_OPS: 'ניהול המשתמשים לא נטען. רעננו את הדף.',
    NOT_BLOCKED: 'המשתמש אינו חסום',
    TARGET_NOT_BLOCKED: 'המשתמש אינו חסום',
    SELF_TARGET_FORBIDDEN: 'אי אפשר לבצע פעולה זו על עצמכם',
    SELF_UNBLOCK: 'אי אפשר לבצע פעולה זו על עצמכם',
    PARTIAL_BLOCK: 'החסימה הושלמה חלקית. נסו שוב כדי להשלים',
    PARTIAL_UNBLOCK: 'הסרת החסימה הושלמה חלקית. נסו שוב כדי להשלים',
    NO_MODERATORS: 'אין מנהלי תוכן זמינים',
    PIN_WRONG: 'קוד שגוי',
    PIN_LOCKED: 'יותר מדי ניסיונות. נסו שוב מאוחר יותר',
    NAME_TAKEN: 'השם הזה כבר תפוס',
    PUBLISH_FAILED: 'השמירה נכשלה. נסו שוב.',
  };

  /** Short status line when the panel itself is not open (e.g. the admin service is unavailable). */
  function notice(text) {
    try {
      let el = document.getElementById('sosGapNotice');
      if (!el) {
        el = document.createElement('div');
        el.id = 'sosGapNotice';
        el.setAttribute('role', 'status');
        el.style.cssText =
          'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:12300;background:#2a1d1d;color:#ffd7d7;padding:10px 14px;border-radius:10px;direction:rtl;font-size:.95rem;';
        document.body.appendChild(el);
      }
      el.textContent = text;
      clearTimeout(notice.timer);
      notice.timer = setTimeout(() => el.remove(), 9000);
    } catch (_e) {}
  }

  function errText(res) {
    const code = (res && res.code) || 'ERROR';
    if (code === 'ADMIN_2FA_SERVICE_UNAVAILABLE' && App.Admin2faClient) return App.Admin2faClient.unavailableText() + '. שום שינוי לא נשמר.';
    return ERROR_TEXT[code] || 'הפעולה נכשלה (' + code + ')';
  }

  // ---------------------------------------------------------------- confirm

  function confirmAction(text) {
    return new Promise((resolve) => {
      const box = document.getElementById('sosGapConfirm');
      if (!box) {
        resolve(false);
        return;
      }
      box.querySelector('#sosGapConfirmText').textContent = text;
      box.classList.add('is-open');
      const ok = box.querySelector('#sosGapConfirmOk');
      const cancel = box.querySelector('#sosGapConfirmCancel');
      const finish = (v) => {
        box.classList.remove('is-open');
        ok.onclick = null;
        cancel.onclick = null;
        resolve(v);
      };
      ok.onclick = () => finish(true);
      cancel.onclick = () => finish(false);
    });
  }

  async function run(label, fn, confirmText) {
    if (busy) return { ok: false, code: 'BUSY' };
    const unlocked = await adminSession();
    if (!unlocked.ok) {
      const code = unlocked.code === 'ADMIN_2FA_SERVICE_UNAVAILABLE' ? unlocked.code : 'ADMIN_PIN_REQUIRED';
      setMsg(errText({ code }), 'err');
      return { ok: false, code };
    }
    if (!isV2()) {
      setMsg(errText({ code: 'CONTROL_PLANE_NOT_ACTIVE' }), 'err');
      return { ok: false, code: 'CONTROL_PLANE_NOT_ACTIVE' };
    }
    if (confirmText) {
      const yes = await confirmAction(confirmText);
      if (!yes) {
        setMsg('הפעולה בוטלה', '');
        return { ok: false, code: 'CANCELLED' };
      }
    }
    busy = true;
    setMsg(label + '…', '');
    let res;
    try {
      res = await fn();
    } catch (e) {
      res = { ok: false, code: (e && e.code) || 'ERROR', error: String((e && e.message) || e) };
    }
    busy = false;
    const p = PIN();
    if (res && res.ok && p) p.touch();
    if (res && res.ok) setMsg(label + ' — בוצע', 'ok');
    else setMsg(errText(res), 'err');
    refreshChrome();
    renderTab(activeTab);
    return res;
  }

  // ---------------------------------------------------------------- render

  function groupInfo() {
    const g = GCS();
    const s = g && typeof g.getGroupSettings === 'function' ? g.getGroupSettings(((globalThis.SOS_GROUP && globalThis.SOS_GROUP.networkTag) || 'israel-network')) : null;
    const st = g && g.getVerifiedControlState ? g.getVerifiedControlState(((globalThis.SOS_GROUP && globalThis.SOS_GROUP.networkTag) || 'israel-network')) : null;
    return {
      displayName: (s && s.displayName) || 'SOS',
      description: (s && s.description) || '',
      logoRef: (s && s.logoRef) || '',
      invitePolicy: st && st.verified ? st.invitePolicy : '',
      epoch: st && st.verified ? st.controlEpoch : null,
      root: st && st.verified ? st.rootAdminPubkey : '',
    };
  }

  function unresolvedReports() {
    const R = App.GroupReports || window.SosGroupReports;
    if (!R || !R.canModerateReports()) return 0;
    const snap = R.snapshot();
    return snap && snap.ok ? snap.unresolved : 0;
  }

  /** Unresolved-report count on the "ניהול קבוצה" menu item (existing in-app surface, no push). */
  function refreshReportBadge() {
    const item = document.getElementById('sosGroupControlMenuItem');
    if (!item) return;
    if (item.hidden) {
      const stale = item.querySelector('.sos-report-badge');
      if (stale) stale.remove();
      return;
    }
    const n = unresolvedReports();
    let badge = item.querySelector('.sos-report-badge');
    if (!n) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'sos-report-badge';
      badge.setAttribute('aria-label', 'דיווחים פתוחים');
      badge.style.cssText = 'margin-inline-start:auto;background:#d93838;color:#fff;border-radius:999px;padding:1px 7px;font-size:.75rem;font-weight:700;';
      item.appendChild(badge);
    }
    badge.textContent = String(n);
  }

  function refreshChrome() {
    if (!shellEl) return;
    const f = FGA();
    const tab = TABS.find((t) => t.id === activeTab) || TABS[0];
    shellEl.querySelector('#sosGapPageTitle').textContent = tab.label;
    const s = isV2() ? sections() : null;
    const counts = {
      reports: unresolvedReports(),
      members: isV2() && knownUsers ? dirModel().counts.LEGACY : 0,
      groups: groupRequests ? groupRequests.filter((r) => r.status === 'PENDING').length : 0,
    };
    shellEl.querySelectorAll('#sosGapTabs [data-tab]').forEach((b) => {
      const id = b.dataset.tab;
      const allowed = tabAllowed(id, s);
      b.hidden = !allowed;
      b.classList.toggle('active', id === activeTab);
      b.setAttribute('aria-selected', id === activeTab ? 'true' : 'false');
      const badge = b.querySelector('.gap-nav__badge');
      badge.textContent = counts[id] ? String(counts[id]) : '';
      badge.hidden = !counts[id];
    });
    shellEl.querySelectorAll('#sosGapTabs .gap-nav__section').forEach((n) => {
      n.hidden = !tabAllowed(n.dataset.first, s);
    });
    if (App.GroupUpdate && !reportsOnly) App.GroupUpdate.decorate(shellEl.querySelector('#sosGapTop'));
  }

  // ---------------------------------------------------------------- users (profiles come from the shared profile cache)

  const USER_STATUS = Object.freeze({
    ROOT: 'בעלים של הקהילה',
    ACTIVE: 'מאושר',
    LEGACY: 'ממתין לאישור',
    REMOVED: 'האישור בוטל',
    BLOCKED: 'חסום',
    CONFLICT: 'בבדיקה',
  });

  const DIR_FILTERS = Object.freeze([
    { id: 'LEGACY', label: 'ממתינים לאישור' },
    { id: 'ACTIVE', label: 'מאושרים' },
    { id: 'BLOCKED', label: 'חסומים' },
    { id: 'REMOVED', label: 'אישור בוטל' },
    { id: 'ALL', label: 'הכול' },
  ]);
  // ---------------------------------------------------------------- one screen at a time

  /** A list never makes the screen scroll: up to 8 rows, fewer when the screen is too low for them, and pages for the rest. */
  const PAGE_ROWS = 8;
  const ROW_MIN = 46;
  const ROW_MAX = 76;
  /** First shown item of every list, so a redraw, another section or a resized window keeps the place. */
  const pageStart = Object.create(null);

  const pagedHtml = (listId) =>
    '<div class="gap-page"><div class="gap-list"' + (listId ? ' id="' + listId + '"' : '') + '></div></div><nav class="gap-pager" aria-label="עמודים"></nav>';

  /**
   * o: { root: element holding pagedHtml, key, row(item) → html, rowMin?, after?(page, pages) }
   * Returns draw(items, emptyHtml).
   */
  function makePager(o) {
    const area = o.root.querySelector('.gap-page');
    const list = area.querySelector('.gap-list');
    const nav = o.root.querySelector('.gap-pager');
    let items = [];
    let empty = '';
    let fit = '';
    const min = () => (o.rowMin ? o.rowMin() : ROW_MIN);
    const measure = () => {
      const room = area.clientHeight - 2;
      const n = Math.max(1, Math.min(PAGE_ROWS, Math.floor(room / min())));
      return { n, height: Math.max(min(), Math.min(Math.max(ROW_MAX, min()), Math.floor(room / n))) };
    };
    function paint() {
      const m = measure();
      fit = m.n + ':' + m.height;
      const pages = Math.max(1, Math.ceil(items.length / m.n));
      const at = Math.min(Math.floor((pageStart[o.key] || 0) / m.n), pages - 1);
      const page = items.slice(at * m.n, (at + 1) * m.n);
      area.style.setProperty('--gap-row', m.height + 'px');
      list.innerHTML = page.map(o.row).join('') || empty;
      const btn = (to, label, off) => '<button type="button" class="gap-btn sm" data-page-start="' + to * m.n + '"' + (off ? ' disabled' : '') + '>' + label + '</button>';
      nav.innerHTML =
        pages < 2 ? '' : btn(at - 1, 'הקודם', at === 0) + '<span>עמוד ' + (at + 1) + ' מתוך ' + pages + '</span>' + btn(at + 1, 'הבא', at === pages - 1);
      if (o.after) o.after(page, pages);
      hydrateAvatars(list);
    }
    nav.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-page-start]');
      if (!b || b.disabled) return;
      pageStart[o.key] = Number(b.getAttribute('data-page-start')) || 0;
      paint();
    });
    if (typeof ResizeObserver === 'function') {
      const watch = new ResizeObserver(() => {
        if (!area.isConnected) return watch.disconnect();
        const m = measure();
        if (area.clientHeight && fit && m.n + ':' + m.height !== fit) requestAnimationFrame(paint);
      });
      watch.observe(area);
    }
    return (next, emptyHtml) => {
      items = next;
      empty = emptyHtml || '';
      paint();
    };
  }

  let knownUsers = null;
  let knownUsersLoading = false;
  let knownUsersError = '';
  const DEFAULT_DIR_FILTER = 'LEGACY';
  let dirFilter = DEFAULT_DIR_FILTER;
  let dirQuery = '';
  let knownUsersGen = 0;
  const knownExtra = new Set();

  const ACTION_LABELS = Object.freeze({
    BOOTSTRAP: 'הפעלת ניהול',
    GRANT_CAPABILITY: 'הענקת הרשאה',
    REVOKE_CAPABILITY: 'הסרת הרשאה',
    SET_INVITE_POLICY: 'שינוי מדיניות הזמנות',
    SET_GROUP_METADATA: 'עריכת פרטי הקהילה',
    BLOCKLIST_CHANGED: 'שינוי רשימת חסימה',
    MEMBER_ACTIVE: 'משתמש אושר',
    MEMBER_REMOVED: 'אישור בוטל',
    MEMBER_BLOCKED: 'משתמש נחסם',
    MEMBER_UNBLOCKED: 'חסימה הוסרה',
    CONTENT_REMOVED: 'הסרת תוכן של משתמש אחר',
    REPORT_RESOLVED: 'דיווח טופל',
    REPORT_REJECTED: 'דיווח נדחה',
  });
  const BLOCKLIST_DETAIL = Object.freeze({ ADDED: 'חסימה', REMOVED: 'הסרת חסימה' });

  function configuredRoot() {
    const g = GCS();
    const roots = g && typeof g.configuredRootPubkeys === 'function' ? g.configuredRootPubkeys() : [];
    const r = String(roots[0] || '').toLowerCase();
    return /^[0-9a-f]{64}$/.test(r) ? r : '';
  }

  /** A pasted hex public key or npub selects that user directly. */
  function queryPubkey(q) {
    const t = String(q || '').trim();
    if (/^[0-9a-f]{64}$/i.test(t)) return t.toLowerCase();
    if (/^npub1[02-9ac-hj-np-z]{20,}$/i.test(t)) {
      try {
        const nip19 = window.NostrTools && window.NostrTools.nip19;
        const d = nip19 ? nip19.decode(t) : null;
        if (d && d.type === 'npub' && /^[0-9a-f]{64}$/.test(String(d.data))) return String(d.data);
      } catch (_e) {}
    }
    return '';
  }

  function avatarSrc(v) {
    const s = typeof App.safeProfilePictureUrl === 'function' ? App.safeProfilePictureUrl(String(v || '')) : String(v || '');
    return safeLogoSrc(s);
  }

  /** Name + picture from the shared profile resolver (App.fetchProfile / App.profileCache, newest kind 0 wins). */
  function profileOf(pk, row) {
    const r = row || {};
    const p = profiles.get(pk) || {};
    const c = App.profileCache instanceof Map ? App.profileCache.get(pk) : null;
    const saved = GU() && GU().get(pk);
    // follow-service caches a placeholder name ("משתמש <8 hex>") until the real kind-0 profile arrives.
    const real = (n) => {
      const s = String(n || '').trim();
      return s && s !== 'משתמש ' + String(pk).slice(0, 8) && s !== 'משתמש אנונימי' ? s : '';
    };
    return {
      name: real(p.name) || real(c && (c.name || c.display_name)) || real(r.displayName) || real(saved && saved.name),
      picture: avatarSrc(p.picture) || avatarSrc(c && c.picture) || avatarSrc(r.avatar) || avatarSrc(saved ? GU().picture(pk) : ''),
    };
  }

  const PROFILE_RECHECK_MS = 60000;
  /** One person on screen (a card, a report). Lists of people go through refreshPage, one request for all. */
  function ensureProfile(pk) {
    if (!/^[0-9a-f]{64}$/.test(pk) || typeof App.fetchProfile !== 'function') return;
    const prev = profiles.get(pk);
    if (prev && Date.now() - (prev.at || 0) < PROFILE_RECHECK_MS) return;
    const saved = GU() && GU().get(pk);
    if (saved && saved.name && Date.now() - (saved.seen || 0) < 86400000) return;
    profiles.set(pk, Object.assign({}, prev, { at: Date.now() }));
    Promise.resolve()
      .then(() => App.fetchProfile(pk))
      .then((p) => {
        if (!p) return;
        profiles.set(pk, { name: String(p.name || p.display_name || ''), picture: String(p.picture || ''), at: Date.now() });
        refreshProfileNodes(pk);
      })
      .catch(() => {});
  }

  /** An approval counts only while whoever signed it may approve, so these people go back to waiting. */
  function approvedByNote(pk) {
    const ms = MS();
    if (!ms || !ms.getMemberSnapshot || pk === configuredRoot()) return '';
    const n = ms.getKnownMemberPubkeys().filter((x) => {
      const s = x !== pk && ms.getMemberSnapshot(x);
      return !!s && s.status === 'ACTIVE' && !!s.record && s.record.issuerPubkey === pk;
    }).length;
    return n ? ' ' + (n === 1 ? 'משתמש אחד שהוא אישר יחזור' : n + ' משתמשים שהוא אישר יחזרו') + ' ל"ממתינים לאישור".' : '';
  }

  function displayName(pk, prof) {
    // "משתמש 5cc47531" is an automatic name made of the key, not a name someone chose.
    if (prof && prof.name && prof.name !== 'משתמש ' + String(pk).slice(0, 8)) return prof.name;
    return pk && pk === configuredRoot() ? 'המנהל הראשי' : 'משתמש ללא שם';
  }

  function avatarHtml(pk, prof, large) {
    const initial = escapeHtml(((prof && prof.name) || '').trim().charAt(0) || '?');
    return (
      '<span class="gap-avatar' + (large ? ' lg' : '') + '" data-avatar-pk="' + escapeHtml(pk) + '" data-initial="' + initial + '" aria-hidden="true">' +
      avatarInner(pk, prof, initial) +
      '</span>'
    );
  }

  /** The small copy kept in the browser when there is one; otherwise the initial, until hydrateAvatars prepares it. */
  function avatarInner(pk, prof, initial) {
    const src = (prof && prof.picture) || '';
    const now = GU() ? GU().thumbNow(pk, src) : src;
    return now ? '<img alt="" referrerpolicy="no-referrer" src="' + escapeHtml(now) + '">' : initial;
  }

  /** Only the people on screen: a picture is taken from the browser, and downloaded once if it is not there. */
  function hydrateAvatars(root) {
    if (!root || !GU()) return;
    root.querySelectorAll('[data-avatar-pk]').forEach((el) => {
      if (el.querySelector('img') || el.hasAttribute('data-avatar-fallback')) return;
      const pk = el.getAttribute('data-avatar-pk');
      const src = profileOf(pk).picture;
      if (!src && !GU().hasBigPicture(pk)) return;
      GU().thumb(pk, src).then((url) => {
        if (!url || !el.isConnected || el.querySelector('img')) return;
        const img = document.createElement('img');
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.src = url;
        el.replaceChildren(img);
      });
    });
  }

  /** A picture that fails to load falls back to the initial (display only; the profile itself is never changed). */
  function onAvatarError(e) {
    const img = e && e.target;
    if (!img || img.tagName !== 'IMG') return;
    const span = img.parentElement;
    if (!span || !span.classList || !span.classList.contains('gap-avatar')) return;
    span.setAttribute('data-avatar-fallback', '1');
    span.textContent = span.getAttribute('data-initial') || '?';
  }

  function refreshProfileNodes(pk) {
    if (!shellEl || !/^[0-9a-f]{64}$/.test(pk)) return;
    const prof = profileOf(pk);
    shellEl.querySelectorAll('[data-name-pk="' + pk + '"]').forEach((el) => {
      el.textContent = displayName(pk, prof);
    });
    shellEl.querySelectorAll('[data-avatar-pk="' + pk + '"]').forEach((el) => {
      el.outerHTML = avatarHtml(pk, prof, el.classList.contains('lg'));
    });
    hydrateAvatars(shellEl);
  }

  /** Role + status of any user from signed state (V2 on) or the configured root only (V2 off). */
  function GU() {
    return App.GroupUsers || null;
  }

  function knownRow(pk) {
    return knownUsers ? knownUsers.byPk.get(pk) || null : null;
  }

  /** Status in the selected community: signed membership first, then blocklist, then "known SOS account". */
  function userView(pk, rowIn) {
    const f = FGA();
    const isRoot = !!pk && pk === configuredRoot();
    const canon = rowIn || null;
    const known = knownRow(pk);
    const a = f.authorityFor(pk);
    const canonStatus = canon ? canon.status : a.membership;
    let status = isRoot ? 'ROOT' : canonStatus;
    if (!isRoot && isV2() && status !== 'ACTIVE' && status !== 'REMOVED' && typeof f.blockStateOf === 'function' && f.blockStateOf(pk) !== 'NONE') {
      status = 'BLOCKED';
    } else if (!isRoot && isV2() && status === 'UNKNOWN' && (known || knownExtra.has(pk))) {
      status = 'LEGACY';
    }
    const row = {
      displayName: (canon && canon.displayName) || (known && known.displayName) || '',
      avatar: (canon && canon.avatar) || (known && known.avatar) || '',
    };
    const role = isRoot ? 'ROOT' : a.role === 'INVITER' ? 'MEMBER' : a.role;
    return {
      pubkey: pk,
      isRoot,
      role,
      roleLabel: f.roleLabel(role),
      assigned: isRoot ? [] : liveCaps(a.assigned),
      status,
      canonStatus,
      statusLabel: USER_STATUS[status] || (isV2() ? 'לא נרשם לקהילה' : NO_DATA_TEXT),
      member: isRoot || status === 'ACTIVE',
      profile: profileOf(pk, row),
      lastActiveAt: (known && known.lastActiveAt) || 0,
    };
  }

  function byName(a, b) {
    return displayName(a.pubkey, a.profile).localeCompare(displayName(b.pubkey, b.profile), 'he');
  }

  function userRowHtml(u, opts) {
    const o = opts || {};
    ensureProfile(u.pubkey);
    const role = u.isRoot || u.member ? u.roleLabel : u.statusLabel;
    return (
      '<div class="gap-item gap-user' + (u.pubkey === selectedMember ? ' sel' : '') + '"' +
      (o.rootCard ? ' id="sosGapRootCard" data-root="1"' : '') +
      (o.admin ? ' data-admin="' + escapeHtml(u.pubkey) + '"' : '') +
      ' data-act="select-member" data-pk="' + escapeHtml(u.pubkey) + '" role="button" tabindex="0">' +
      avatarHtml(u.pubkey, u.profile) +
      '<div class="gap-user-main"><div class="gap-user-name" data-name-pk="' + escapeHtml(u.pubkey) + '">' +
      escapeHtml(displayName(u.pubkey, u.profile)) + '</div>' +
      '<div class="gap-meta"><span class="gap-state" data-status="' + escapeHtml(u.status) + '">' + escapeHtml(role) + '</span></div></div>' +
      (o.extra || '') +
      '<button type="button" class="gap-btn sm" tabindex="-1">ניהול</button></div>'
    );
  }

  // ---------------------------------------------------------------- top: only what needs an action

  function renderTop() {
    const top = document.getElementById('sosGapTop');
    if (!top) return;
    let st = document.getElementById('sosGapControlStatus');
    if (!st) {
      st = document.createElement('div');
      st.id = 'sosGapControlStatus';
      st.setAttribute('role', 'status');
      top.appendChild(st);
    }
    const activeWritesOff = controlActiveWritesOff();
    const boot = needsBootstrap();
    st.setAttribute('data-status', activeWritesOff ? 'CONTROL_ACTIVE_WRITES_OFF' : controlStatus());
    st.className = 'gap-status';
    const join = !reportsOnly && isV2() && !boot && REQ() && REQ().joinState ? JOIN_TEXT[REQ().joinState()] || '' : '';
    st.hidden = isV2() && !boot && !join;
    if (!isV2()) st.textContent = activeWritesOff ? ACTIVE_WRITES_OFF_TEXT : INACTIVE_STATUS_TEXT;
    else if (boot) {
      st.innerHTML =
        '<span>ניהול הקהילה עדיין לא הופעל.</span>' +
        '<button type="button" class="gap-btn primary" data-act="bootstrap" data-mutation="1">הפעלת ניהול הקהילה</button>';
    } else st.textContent = join;
    if (App.GroupUpdate && !reportsOnly) App.GroupUpdate.decorate(top);
  }

  /** People who match the search but are not in the list: a pasted key, or a profile that never registered here. */
  async function searchBeyondList(listed) {
    const seq = ++searchSeq;
    const box0 = document.getElementById('sosGapSearchResults');
    if (!box0) return;
    box0.innerHTML = '';
    const q = dirQuery;
    if (q.length < 2) return;
    const found = new Map();
    const direct = queryPubkey(q);
    if (direct && !listed.has(direct)) found.set(direct, userView(direct));
    if (!direct && typeof App.searchProfilesByName === 'function') {
      const remote = (await App.searchProfilesByName(q, { limit: 20 }).catch(() => [])) || [];
      remote.forEach((p) => {
        const pk = String((p && p.pubkey) || '').toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(pk) || listed.has(pk)) return;
        if (!(profiles.get(pk) || {}).name) profiles.set(pk, { name: String(p.name || ''), picture: String(p.picture || '') });
        found.set(pk, userView(pk));
      });
    }
    const box = document.getElementById('sosGapSearchResults');
    if (seq !== searchSeq || !box) return;
    box.innerHTML = Array.from(found.values()).map((u) => userRowHtml(u)).join('');
  }

  // ---------------------------------------------------------------- tabs

  function renderMembers(body) {
    const f = FGA();
    const root = configuredRoot();
    if (!isV2()) {
      body.innerHTML =
        '<div class="gap-list" id="sosGapMemberList">' + (root ? userRowHtml(userView(root), { rootCard: true }) : '') + '</div>' +
        '<p class="gap-note">רשימת המשתמשים תוצג אחרי הפעלת מערכת הניהול.</p>';
      return;
    }
    loadKnownUsers();
    body.innerHTML =
      '<div class="gap-toolbar"><div class="gap-search">' + iconSvg('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4') +
      '<input id="sosGapUserSearch" type="search" autocomplete="off" maxlength="120" placeholder="חיפוש משתמש" aria-label="חיפוש משתמש"></div>' +
      '<button type="button" class="gap-btn" id="sosGapDirRefresh" data-act="dir-refresh">רענון</button></div>' +
      '<div class="gap-filters" id="sosGapDirFilters" role="group" aria-label="סינון משתמשים">' +
      DIR_FILTERS.map((x) =>
        '<button type="button" class="gap-filter' + (x.id === dirFilter ? ' on' : '') + '" data-act="dir-filter" data-filter="' + x.id + '" aria-pressed="' + (x.id === dirFilter) + '">' + escapeHtml(x.label) + ' <b data-count="' + x.id + '"></b></button>'
      ).join('') +
      '</div>' +
      '<div class="gap-listhead"><span class="gap-sub" id="sosGapDirCount" aria-live="polite"></span><span id="sosGapBulk"></span></div>' +
      pagedHtml('sosGapMemberList');
    const results = document.createElement('div');
    results.className = 'gap-list';
    results.id = 'sosGapSearchResults';
    body.querySelector('.gap-page').appendChild(results);
    drawDirPage = makePager({ root: body, key: 'members', row: (u) => dirRowHtml(userView(u.pubkey)), after: afterDirPage });
    const input = document.getElementById('sosGapUserSearch');
    input.value = dirQuery;
    input.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        dirQuery = String(input.value || '').trim().slice(0, 120);
        pageStart.members = 0;
        renderDirList();
      }, 200);
    });
    renderDirList();
  }

  const registrationLookups = new Set();
  const knownChecked = new Set();

  function formatActivity(ts) {
    if (!ts) return '';
    try {
      return 'פעיל ב-' + new Date(ts * 1000).toLocaleDateString('he-IL');
    } catch (_e) {
      return '';
    }
  }

  function dirRowHtml(u) {
    const canApprove = !u.isRoot && u.pubkey !== actor() && sections().removeMembers;
    const rowBtn = (act, label, cls) => '<button type="button" class="gap-btn sm' + cls + '" data-act="' + act + '" data-mutation="1" data-pk="' + escapeHtml(u.pubkey) + '">' + label + '</button>';
    const approval = !canApprove ? ''
      : u.status === 'LEGACY' ? rowBtn('confirm-member', 'אישור', ' primary')
      : u.status === 'REMOVED' ? rowBtn('add-member', 'אישור', ' primary')
      : u.status === 'ACTIVE' ? rowBtn('remove-member', 'ביטול אישור', ' quiet')
      : '';
    const roleText = u.member && !u.isRoot && u.role !== 'MEMBER' ? ' · ' + escapeHtml(u.roleLabel) : '';
    const act = formatActivity(u.lastActiveAt);
    return (
      '<div class="gap-item gap-user' + (u.pubkey === selectedMember ? ' sel' : '') + '"' +
      (u.isRoot ? ' id="sosGapRootCard" data-root="1"' : '') +
      ' data-dir-pk="' + escapeHtml(u.pubkey) + '" data-dir-status="' + escapeHtml(u.status) + '"' +
      ' data-act="select-member" data-pk="' + escapeHtml(u.pubkey) + '" role="button" tabindex="0">' +
      avatarHtml(u.pubkey, u.profile) +
      '<div class="gap-user-main"><div class="gap-user-name" data-name-pk="' + escapeHtml(u.pubkey) + '">' +
      escapeHtml(displayName(u.pubkey, u.profile)) + '</div>' +
      '<div class="gap-meta"><span class="gap-state" data-status="' + escapeHtml(u.status) + '">' + escapeHtml(u.statusLabel) + roleText + '</span>' +
      (act ? '<span class="gap-dir-activity">' + escapeHtml(act) + '</span>' : '') + '</div>' +
      '</div>' + approval +
      '<button type="button" class="gap-btn sm" tabindex="-1">ניהול</button></div>'
    );
  }

  function dirFilterMatch(u, filter) {
    if (filter === 'ALL') return true;
    if (filter === 'ACTIVE') return u.member;
    return u.status === filter;
  }

  function dirQueryMatch(u) {
    if (!dirQuery) return true;
    const direct = queryPubkey(dirQuery);
    if (direct) return u.pubkey === direct;
    const q = dirQuery.toLowerCase();
    return u.pubkey.indexOf(q) !== -1 || displayName(u.pubkey, u.profile).toLowerCase().indexOf(q) !== -1;
  }

  /**
   * Everyone in the list with only what sorting, counting and searching need; the full row is built for one page.
   * Kept until the signed state or the saved users change, because it is asked for again after every action.
   */
  let model = null;
  function dirModel() {
    const key = stateFingerprint() + '|' + knownVersion + '|' + knownExtra.size;
    if (model && model.key === key) return model;
    const f = FGA();
    const root = configuredRoot();
    const ms = MS();
    const c = f.verifiedControl ? f.verifiedControl() : null;
    const blocked = new Set((c && c.blockedPubkeys) || []);
    const pks = new Set(isV2() && ms ? ms.getKnownMemberPubkeys() : []);
    blocked.forEach((pk) => pks.add(pk));
    if (knownUsers) knownUsers.byPk.forEach((_r, pk) => pks.add(pk));
    if (root) pks.add(root);
    const counts = { ALL: 0, LEGACY: 0, ACTIVE: 0, BLOCKED: 0, REMOVED: 0, CONFLICT: 0 };
    const rows = [];
    pks.forEach((pk) => {
      const signed = ms ? ms.getMemberState(pk) : 'UNKNOWN';
      const known = knownRow(pk);
      let status = signed;
      if (pk === root) status = 'ROOT';
      else if (signed !== 'ACTIVE' && signed !== 'REMOVED' && (signed === 'BLOCKED' || blocked.has(pk))) status = 'BLOCKED';
      else if (signed === 'UNKNOWN') status = 'LEGACY';
      counts.ALL++;
      counts[status === 'ROOT' ? 'ACTIVE' : status]++;
      rows.push({ pubkey: pk, status, isRoot: pk === root, member: status === 'ROOT' || status === 'ACTIVE', lastActiveAt: (known && known.lastActiveAt) || 0 });
    });
    rows.sort((a, b) => (b.isRoot ? 1 : 0) - (a.isRoot ? 1 : 0) || b.lastActiveAt - a.lastActiveAt || (a.pubkey < b.pubkey ? -1 : 1));
    model = { key, rows, counts };
    return model;
  }

  let drawDirPage = null;

  /** What belongs to the page on screen: fresh names, and approving exactly the people that are seen. */
  function afterDirPage(page, pages) {
    refreshPage(page.map((u) => u.pubkey));
    const pending = page.filter((u) => u.status === 'LEGACY').map((u) => u.pubkey);
    const bulk = document.getElementById('sosGapBulk');
    if (!bulk) return;
    bulk.innerHTML =
      pending.length > 1 && sections().removeMembers
        ? '<button type="button" class="gap-btn sm" data-act="confirm-all" data-mutation="1">' + (pages > 1 ? 'אישור כל העמוד' : 'אישור כולם') + ' (' + pending.length + ')</button>'
        : '';
    bulk.dataset.pks = pending.join(',');
  }

  /** One page of users. The rest stays a list of keys, so the size of the group does not matter to the screen. */
  function renderDirList() {
    const list = document.getElementById('sosGapMemberList');
    const count = document.getElementById('sosGapDirCount');
    if (!list || !drawDirPage) return;
    const all = dirModel();
    // a search looks at everyone, whatever filter is chosen
    const shown = all.rows.filter((u) => (dirQuery ? dirQueryMatch({ pubkey: u.pubkey, profile: profileOf(u.pubkey) }) : dirFilterMatch(u, dirFilter)));
    drawDirPage(shown, '<p class="gap-empty">' + (knownUsersLoading ? 'טוען…' : dirQuery ? 'לא נמצאו משתמשים' : 'אין משתמשים ברשימה הזו') + '</p>');
    DIR_FILTERS.forEach((x) => {
      const n = document.querySelector('#sosGapDirFilters [data-count="' + x.id + '"]');
      if (n) n.textContent = knownUsers ? String(all.counts[x.id]) : '';
    });
    // Asking the relays is for people who are not in the list at all.
    if (!shown.length || !dirQuery) searchBeyondList(new Set());
    else {
      searchSeq++;
      document.getElementById('sosGapSearchResults').innerHTML = '';
    }
    if (count) {
      let txt = shown.length === 1 ? 'משתמש אחד' : shown.length.toLocaleString('he-IL') + ' משתמשים';
      if (knownUsersLoading) txt += ' · מתעדכן…';
      else if (knownUsersError) txt += ' · ' + errText({ code: knownUsersError });
      count.textContent = txt;
      count.setAttribute('data-total', String(all.counts.ALL));
      count.setAttribute('data-shown', String(shown.length));
      count.setAttribute('data-loaded', knownUsers && !knownUsersLoading ? '1' : '0');
    }
  }

  /** Names and pictures of the people on this page, checked once a day, all of them in one request. */
  function refreshPage(pks) {
    if (!GU() || !knownUsers || !pks.length) return;
    GU().refreshProfiles(pks)
      .then((changed) => changed.forEach(refreshProfileNodes))
      .catch(() => {});
  }

  let knownVersion = 0;
  function setKnownUsers(res) {
    const rows = res.rows;
    if (knownUsers && knownUsers.version === res.version && knownUsers.byPk.size === rows.length) return;
    knownUsers = { version: res.version, byPk: new Map(rows.map((r) => [r.pubkey, r])) };
    knownVersion++;
  }

  function drawKnownUsers() {
    if (activeTab === 'members') renderDirList();
    refreshChrome();
  }

  /** First what this browser already has, then only what is new from the relays. */
  async function loadKnownUsers(force) {
    if (knownUsersLoading) return null;
    const gen = knownUsersGen;
    const f = FGA();
    const alive = () => gen === knownUsersGen;
    knownUsersLoading = true;
    knownUsersError = '';
    let res;
    try {
      if (!knownUsers) {
        const saved = await f.listKnownUsers({ savedOnly: true });
        if (!alive()) return { ok: false, code: 'STALE' };
        if (saved.ok && saved.rows.length) setKnownUsers(saved);
      }
      drawKnownUsers();
      let drawnAt = Date.now();
      res = await f.listKnownUsers({
        force: force === true,
        onChange: () => {
          if (!alive() || Date.now() - drawnAt < 1500) return;
          drawnAt = Date.now();
          f.listKnownUsers({ savedOnly: true }).then((r) => {
            if (!r.ok || !alive() || !knownUsersLoading) return;
            setKnownUsers(r);
            drawKnownUsers();
          });
        },
      });
    } catch (_e) {
      res = { ok: false, code: 'RELAY_QUERY_FAILED' };
    }
    if (!alive()) return { ok: false, code: 'STALE' };
    knownUsersLoading = false;
    if (res && res.ok) setKnownUsers(res);
    else knownUsersError = (res && res.code) || 'RELAY_QUERY_FAILED';
    drawKnownUsers();
    if (selectedMember) renderDrawer();
    return res;
  }

  function renderAdmins(body) {
    const f = FGA();
    const root = configuredRoot();
    const s = isV2() ? sections() : {};
    const me = actor();
    const list = isV2() ? f.admins().map((r) => userView(r.pubkey, r)) : [];
    if (root && !list.some((u) => u.isRoot)) list.unshift(userView(root));
    list.sort((a, b) => (b.isRoot ? 1 : 0) - (a.isRoot ? 1 : 0) || byName(a, b));
    body.innerHTML = pagedHtml('sosGapAdminList') + '<p class="gap-note">כדי למנות מנהל, פתחו את המשתמש ב"כל המשתמשים" ובחרו תפקיד.</p>';
    makePager({
      root: body,
      key: 'admins',
      row: (u) =>
        userRowHtml(u, {
          admin: true,
          extra:
            s.manageAdmins && !u.isRoot && u.pubkey !== me
              ? '<button type="button" class="gap-btn sm quiet" data-act="demote" data-mutation="1" data-pk="' + escapeHtml(u.pubkey) + '">' + LABELS.REMOVE_ADMIN + '</button>'
              : '',
        }),
    })(list);
  }

  function GR() {
    return App.GroupReports || window.SosGroupReports || null;
  }

  function reasonLabel(id) {
    const r = GR() && GR().REASONS.find((x) => x.id === id);
    return r ? r.label : 'אחר';
  }

  function addMemberButtonHtml(u) {
    return (
      '<div class="gap-actions"><button type="button" class="gap-btn primary" id="sosGapAddMember" data-act="add-member" data-pk="' +
      escapeHtml(u.pubkey) + '" data-mutation="1">אישור המשתמש</button></div>'
    );
  }

  /** Never render raw Blossom/media URLs as the report summary. */
  function mediaPreviewKind(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    if (!/^https?:\/\//i.test(t) && !/blossom|files\.sovbit|nostr\.build|primal\.net/i.test(t)) return '';
    if (/\.(mp4|webm|mov|m4v|mkv)(\?|#|$)/i.test(t)) return 'video';
    if (/\.(jpe?g|png|gif|webp|avif)(\?|#|$)/i.test(t)) return 'image';
    if (/^https?:\/\/\S+$/i.test(t) || /\/[0-9a-f]{64}(\.[a-z0-9]+)?(\?|#|$)/i.test(t) || /blossom|files\.sovbit|nostr\.build|primal\.net/i.test(t)) {
      return 'media';
    }
    return '';
  }

  function reportContentSummary(r) {
    if (r && r.removed) return { media: false, label: 'התוכן הוסר', italic: true };
    const raw = String((r && r.event && r.event.content) || (r && r.preview) || '').trim();
    const kind = mediaPreviewKind(raw);
    if (kind === 'video') return { media: true, label: 'סרטון' };
    if (kind === 'image') return { media: true, label: 'תמונה' };
    if (kind === 'media') return { media: true, label: 'פוסט מדיה' };
    if (!raw) return { media: true, label: 'תוכן מדווח' };
    return { media: false, label: raw.length > 160 ? raw.slice(0, 160) + '…' : raw, italic: false };
  }

  function reportRowHtml(r, s) {
    const R = GR();
    const pk = r.reportedPubkey;
    const prof = profileOf(pk);
    ensureProfile(pk);
    const when = r.lastAt ? new Date(r.lastAt * 1000).toLocaleString('he-IL') : '';
    const reasons = r.reasons.map((x) => reasonLabel(x.id) + (x.count > 1 ? ' ×' + x.count : '')).join(', ');
    const closed = r.status === 'RESOLVED' || r.status === 'REJECTED';
    const summary = reportContentSummary(r);
    const canStatus = !!s.moderation;
    const btn = (act, label, cls, extra) =>
      '<button type="button" class="gap-btn' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-target="' + escapeHtml(r.targetId) + '" data-pk="' + escapeHtml(pk) + '"' + (extra || '') + '>' + label + '</button>';
    const secondary =
      canStatus && !closed
        ? '<details class="gap-more"><summary>עוד פעולות דיווח</summary><div class="gap-actions">' +
          (r.status === 'NEW' ? btn('report-status', 'סמן כטופל', '', ' data-status="IN_PROGRESS"') : '') +
          btn('report-status', 'סגור דיווח', '', ' data-status="RESOLVED"') +
          btn('report-status', 'דחה דיווח', '', ' data-status="REJECTED"') +
          '</div></details>'
        : '';
    return (
      '<div class="gap-item gap-report" data-report-target="' + escapeHtml(r.targetId) + '" data-report-status="' + escapeHtml(r.status) + '">' +
      '<div class="gap-user-main" style="flex-basis:100%">' +
      '<div><span class="gap-chip">' + escapeHtml(R.STATUSES[r.status] || r.status) + '</span> ' +
      '<span class="gap-sub">' + escapeHtml(when) + ' · ' + r.reportCount + ' דיווחים</span></div>' +
      '<div class="gap-sub">סיבה: ' + escapeHtml(reasons || '—') + '</div>' +
      (r.notes.length ? '<div class="gap-sub">פרטים: ' + escapeHtml(r.notes.join(' | ')) + '</div>' : '') +
      '<div class="gap-sub">משתמש מדווח: <button type="button" class="gap-link" data-act="select-member" data-pk="' + escapeHtml(pk) + '" data-name-pk="' + escapeHtml(pk) + '">' +
      escapeHtml(displayName(pk, prof)) + '</button></div>' +
      '<div class="gap-report-summary">' +
      (summary.media
        ? '<span class="gap-report-media">' + escapeHtml(summary.label) + '</span>'
        : summary.italic
          ? '<i>' + escapeHtml(summary.label) + '</i>'
          : escapeHtml(summary.label)) +
      '</div></div>' +
      '<div class="gap-actions gap-actions--primary" style="margin-top:6px">' +
      btn('report-show', 'הצג פוסט', 'primary') +
      (s.moderation && !r.removed && r.event ? btn('report-remove', 'הסר תוכן', 'danger', ' data-mutation="1"') : '') +
      (s.blockMembers ? btn('report-block', 'חסום משתמש', 'danger', ' data-mutation="1"') : '') +
      '</div>' +
      secondary +
      '</div>'
    );
  }

  function renderReports(body) {
    const R = GR();
    const s = isV2() ? modeSections() : {};
    if (!R) {
      body.innerHTML = '<p class="gap-note">מודול הדיווחים לא נטען.</p>';
      return;
    }
    const snap = R.snapshot();
    const head =
      '<div class="gap-listhead"><span class="gap-sub">דיווחים פתוחים: <b id="sosGapReportUnresolved">' + (snap.ok ? snap.unresolved : '—') + '</b></span>' +
      '<button type="button" class="gap-btn sm" data-act="reports-refresh">רענון</button></div>';
    const rows = snap.ok ? snap.rows : [];
    body.innerHTML =
      head +
      '<div class="gap-list" id="sosGapReportList">' +
      (snap.ok ? rows.map((r) => reportRowHtml(r, s)).join('') || '<p class="gap-empty">אין דיווחים</p>' : '<div class="gap-sub">טוען…</div>') +
      '</div>';
    if (!snap.ok || Date.now() - snap.loadedAt > 30000) {
      R.loadInbox()
        .then(() => {
          if (isOpen() && activeTab === 'reports' && !busy) renderTab('reports');
        })
        .catch(() => {});
    }
  }

  /** Recent posts/comments of one user from the group relays, for moderators. */
  async function loadUserContent(pk) {
    const box = document.getElementById('sosGapUserContent');
    if (!box || !/^[0-9a-f]{64}$/.test(pk)) return;
    box.innerHTML = '<div class="gap-sub">טוען…</div>';
    const relays = Array.isArray(App.relayUrls) ? App.relayUrls : [];
    let events = [];
    try {
      const filter = { kinds: [1], authors: [pk], limit: 30 };
      if (App.pool && typeof App.pool.querySync === 'function') events = (await App.pool.querySync(relays, filter, { maxWait: 6000 })) || [];
      else if (App.pool && typeof App.pool.list === 'function') events = (await App.pool.list(relays, [filter])) || [];
    } catch (_e) {
      events = [];
    }
    if (selectedMember !== pk || !document.getElementById('sosGapUserContent')) return;
    const deleted = App.deletedEventIds instanceof Set ? App.deletedEventIds : new Set();
    const seen = new Set();
    userContent = events
      .filter((e) => e && e.id && e.pubkey === pk && !seen.has(e.id) && seen.add(e.id) && !deleted.has(e.id))
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, 30);
    const s = isV2() ? modeSections() : {};
    box.innerHTML =
      userContent
        .map((e) => {
          const isReply = (e.tags || []).some((t) => Array.isArray(t) && t[0] === 'e');
          return (
            '<div class="gap-item" data-content-id="' + escapeHtml(e.id) + '"><div class="gap-user-main">' +
            '<div class="gap-sub">' + (isReply ? 'תגובה' : 'פוסט') + ' · ' + escapeHtml(new Date(e.created_at * 1000).toLocaleString('he-IL')) + '</div>' +
            '<div>' + escapeHtml(String(e.content || '').slice(0, 200) || '—') + '</div></div>' +
            (s.moderation ? '<button type="button" class="gap-btn danger" data-act="remove-content" data-mutation="1" data-target="' + escapeHtml(e.id) + '">הסר תוכן</button>' : '') +
            '</div>'
          );
        })
        .join('') || '<div class="gap-sub">לא נמצא תוכן של המשתמש.</div>';
  }

  /** Moderator removal of another user's content (canonical moderation event + Admin 2FA). */
  async function removeContent(ev) {
    if (!ev || typeof App.moderateRemoveEvent !== 'function') return { ok: false, code: 'NO_TARGET' };
    return run('הסרת תוכן', () => App.moderateRemoveEvent(ev), 'להסיר את התוכן? הוא יוסתר לכל המשתמשים ב-SOS.');
  }

  /**
   * Open the reported post/video in the normal SOS feed surface (not a raw Blossom URL).
   * Comments with a known parent open the parent for context.
   */
  async function showReportedPost(targetId) {
    const R = GR();
    const tid = String(targetId || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(tid)) {
      setMsg('התוכן אינו זמין כרגע', 'err');
      return { ok: false, code: 'NO_TARGET' };
    }
    const row = R && typeof R.snapshot === 'function' ? R.snapshot().rows.find((r) => r.targetId === tid) : null;
    let openId = tid;
    const parent = row && row.parentId ? String(row.parentId).toLowerCase() : '';
    if (/^[0-9a-f]{64}$/.test(parent)) openId = parent;
    else if (row && row.event && Array.isArray(row.event.tags)) {
      const eTag = row.event.tags.find((t) => Array.isArray(t) && t[0] === 'e' && /^[0-9a-f]{64}$/i.test(t[1] || ''));
      if (eTag) openId = String(eTag[1]).toLowerCase();
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('post', openId);
      const next = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash;
      history.replaceState({}, '', next);
    } catch (_e) {}
    close();
    let ok = false;
    if (typeof App.handlePostDeepLink === 'function') {
      try {
        ok = !!(await App.handlePostDeepLink({ force: true }));
      } catch (_e) {
        ok = false;
      }
    }
    if (!ok) {
      notice('התוכן אינו זמין כרגע');
      return { ok: false, code: 'NOT_FOUND' };
    }
    return { ok: true, code: 'OK', openedId: openId, targetId: tid };
  }

  function renderActivity(body) {
    const f = FGA();
    const extra = [];
    if (isV2()) {
      const tomb = App.deletionTombstones instanceof Map ? App.deletionTombstones : new Map();
      tomb.forEach((m, id) => {
        if (!m || m.source !== 'moderation') return;
        const author = m.author || (App.eventAuthorById instanceof Map ? App.eventAuthorById.get(id) : '');
        extra.push({ action: 'CONTENT_REMOVED', actor: m.deleter || '', target: author || '', createdAt: m.createdAt || 0, detail: '' });
      });
      const R = GR();
      if (R && typeof R.resolutionAudit === 'function') R.resolutionAudit().forEach((r) => extra.push(r));
    }
    const rows = isV2()
      ? f.auditLog().concat(extra).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).reverse()
      : [];
    if (!rows.length) {
      body.innerHTML = '<p class="gap-empty">עדיין אין פעילות</p>';
      return;
    }
    const who = (pk) => (pk ? displayName(pk, profileOf(pk)) : '');
    body.innerHTML = pagedHtml('sosGapAudit');
    makePager({
      root: body,
      key: 'activity',
      row: (r) => {
          const detail = f.CAP_LABELS[r.detail] || BLOCKLIST_DETAIL[r.detail] || '';
          const action = r.action === 'MEMBER_ACTIVE' && /UNBLOCK/.test(String(r.detail || '')) ? 'MEMBER_UNBLOCKED' : r.action;
          return (
            '<div class="gap-item" data-audit-action="' + escapeHtml(action) + '"><div class="gap-user-main"><div class="gap-line">' + escapeHtml(ACTION_LABELS[action] || 'פעולת ניהול') + (detail ? ' · ' + escapeHtml(detail) : '') + '</div>' +
            '<div class="gap-sub gap-line">' + escapeHtml(who(r.actor)) + (r.target ? ' ← ' + escapeHtml(who(r.target)) : '') + '</div></div>' +
            '<div class="gap-sub">' + escapeHtml(r.createdAt ? new Date(r.createdAt * 1000).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '') + '</div></div>'
          );
      },
    })(rows);
  }

  // ---------------------------------------------------------------- settings

  /** The name of a group is approved by SOS010 and kept for it, so it is not edited in the group's own site. */
  function nameIsFixed() {
    return !!globalThis.SOS_GROUP;
  }

  function settingsHtml() {
    const f = FGA();
    const g = GCS();
    const info = groupInfo();
    const s = isV2() ? sections() : {};
    const src = safeLogoSrc(info.logoRef);
    const n = App.FirstGroupNetworkAuthority;
    const card = (title, inner) => '<section class="gap-section"><h3>' + title + '</h3>' + inner + '</section>';
    const shownLogo = src || (window.SosGroupBrand ? window.SosGroupBrand.logo() : '');
    const logo = shownLogo ? '<img id="sosGapViewLogo" class="gap-logo" alt="לוגו הקהילה" src="' + escapeHtml(shownLogo) + '">' : '<span class="gap-sub">אין לוגו</span>';
    let html = '';
    const fixedName = '<div class="gap-row"><span class="gap-label">שם הקהילה</span><b id="sosGapViewName"><bdi>' + escapeHtml(window.SosGroupBrand && nameIsFixed() ? window.SosGroupBrand.name() : info.displayName) + '</bdi></b></div>';
    if (!s.editDetails) {
      html += card('פרטי הקהילה', fixedName +
        '<div class="gap-row"><span class="gap-label">תיאור</span><div id="sosGapViewDesc">' + escapeHtml(info.description || 'אין תיאור') + '</div></div>' +
        '<div class="gap-row"><span class="gap-label">לוגו</span><div>' + logo + '</div></div>');
    }
    if (s.editDetails) {
      html += card('פרטי הקהילה',
        (nameIsFixed() ? fixedName : '<div class="gap-row"><label for="sosGapName">שם הקהילה</label><input id="sosGapName" maxlength="80" value="' + escapeHtml(info.displayName) + '"></div>') +
        '<div class="gap-row"><label for="sosGapDesc">תיאור</label><textarea id="sosGapDesc" rows="3" maxlength="280">' + escapeHtml(info.description) + '</textarea></div>' +
        '<div class="gap-row"><label for="sosGapLogoFile">לוגו</label><div class="gap-logo-row"><span id="sosGapLogoPreview">' + logo + '</span>' +
        '<input id="sosGapLogoFile" type="file" accept="image/png,image/jpeg,image/webp"></div></div>' +
        '<div class="gap-actions"><button type="button" class="gap-btn primary" data-act="save-details" data-mutation="1">' + LABELS.SAVE_DETAILS + '</button>' +
        (src ? '<button type="button" class="gap-btn" data-act="remove-logo" data-mutation="1">הסרת לוגו</button>' : '') +
        '</div>');
    }
    if (canActivateControl()) {
      html += card('הפעלת מערכת הניהול',
        '<div class="gap-actions"><button type="button" class="gap-btn primary" id="sosGapActivateControl" data-act="activate-control" data-gate15="1">הפעלת מערכת הניהול</button></div>');
    }
    if (!isV2() && admissionServiceActive() && f.isConfiguredRoot(actor())) {
      html += card('שירות ישן שכבר לא בשימוש',
        '<p class="gap-note" id="sosGapAdmissionActive">לשירות הצירוף מתקופת ההזמנות עדיין יש הרשאה.</p>' +
        '<div class="gap-actions"><button type="button" class="gap-btn danger" id="sosGapDeactivateAdmission" data-act="deactivate-admission" data-gate2="1">ביטול ההרשאה</button></div>');
    }
    if (App.GroupUpdate && App.GroupUpdate.enabled() && f.isConfiguredRoot(actor())) {
      html += card('גרסת האתר', '<p class="gap-note" id="sosGapVersion">' + escapeHtml(App.GroupUpdate.statusText()) + '</p>' +
        '<div class="gap-actions"><button type="button" class="gap-btn" data-act="check-update">בדיקת עדכון</button></div>');
    }
    const signerPk = controlProbe && controlProbe.admin2faSignerPubkey;
    html +=
      '<details class="gap-section" id="sosGapAdvanced"><summary>מידע טכני</summary><ul class="gap-ref">' +
      (signerPk ? '<li>חותם אימות מנהל: <span class="gap-mono" id="sosGapAdmin2faSigner">' + escapeHtml(signerPk) + '</span></li>' : '') +
      '<li>מזהה קהילה: <span class="gap-mono">' + escapeHtml(f.FIRST_GROUP_ID) + '</span></li>' +
      '<li>מצב מערכת הניהול: <span class="gap-mono" id="sosGapControlCode">' + escapeHtml(controlStatus()) + '</span></li>' +
      '<li>מצב שרשרת הבקרה: <span class="gap-mono">' + escapeHtml(g && typeof g.getStatus === 'function' ? String(g.getStatus(f.FIRST_GROUP_ID) || '') : '') + '</span></li>' +
      '<li>גרסת בקרה: ' + escapeHtml(info.epoch != null ? String(info.epoch) : NO_DATA_TEXT) + '</li>' +
      '<li>סנכרון רשת: ' + (n && typeof n.isSynced === 'function' && n.isSynced() ? 'מסונכרן' : 'לא מסונכרן') + '</li>' +
      '<li>מפתח ציבורי של המנהל הראשי: <span class="gap-mono">' + escapeHtml(configuredRoot()) + '</span></li></ul>' +
      '<h3>תפקידים</h3><table><thead><tr><th>תפקיד</th><th>הרשאות</th></tr></thead><tbody>' +
      f.ROLES.filter((r) => r.id !== 'INVITER').map(
        (r) =>
          '<tr><td>' + escapeHtml(r.label) + '</td><td>' +
          escapeHtml(r.id === 'ROOT' ? 'כל ההרשאות (לא ניתן להעברה)' : r.preset ? liveCaps(r.preset).map((c) => f.CAP_LABELS[c]).join(', ') : r.id === 'MEMBER' ? 'פרסום ותגובות' : 'שילוב הרשאות') +
          '</td></tr>'
      ).join('') +
      '</tbody></table>' +
      '<h3>הרשאות</h3><ul class="gap-ref" id="sosGapCapsCatalog">' +
      liveCaps(Object.keys(f.CAP_LABELS))
        .map((c) => '<li data-cap="' + c + '">' + escapeHtml(f.CAP_LABELS[c]) + ' <span class="gap-mono gap-sub">' + c + '</span></li>')
        .join('') +
      '</ul></details>';
    return html;
  }

  function renderSettings(body) {
    body.innerHTML = settingsHtml();
    const file = document.getElementById('sosGapLogoFile');
    if (file) {
      file.addEventListener('change', () => {
        const job = pickLogo().catch(() => false).then((ok) => {
          if (logoJob === job) logoJob = null;
          return ok;
        });
        logoJob = job;
      });
      /** true: nothing is in the way of saving. */
      const pickLogo = async () => {
        const f = file.files && file.files[0];
        const prev = document.getElementById('sosGapLogoPreview');
        window.__SOS_GAP_LOGO_DATA__ = '';
        if (!f) return true;
        const Check = window.SosNsfwCheck;
        setMsg(Check ? Check.CHECKING_MESSAGE : '', '');
        const verdict = Check ? await Check.checkMedia(f) : { ok: false, error: true };
        if (file.files[0] !== f) return logoJob || true;
        if (!verdict.ok) {
          file.value = '';
          setMsg(Check ? Check.messageFor(verdict) : 'לא הצלחנו לבדוק את התמונה. נסו שוב.', 'err');
          return false;
        }
        setMsg('', '');
        const data = await compressLogo(f).catch(() => '');
        if (!data) {
          setMsg(ERROR_TEXT.BAD_LOGO_REF, 'err');
          return false;
        }
        window.__SOS_GAP_LOGO_DATA__ = data;
        if (prev) prev.innerHTML = '<img alt="תצוגה מקדימה" class="gap-logo" src="' + escapeHtml(data) + '">';
        return true;
      };
    }
  }

  let logoJob = null;

  function compressLogo(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type || '')) {
        reject(new Error('type'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('decode'));
        img.onload = () => {
          const P = App.AdminSigningPolicy || window.SosAdminSigningPolicy;
          const limit = (P && P.LOGO_REF_MAX) || 24576;
          // The largest size that fits in the signed settings, so the logo stays sharp in the side menu.
          for (const max of [256, 192, 128]) {
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.width * scale));
            c.height = Math.max(1, Math.round(img.height * scale));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            for (const q of max > 128 ? [0.9, 0.8, 0.7] : [0.85, 0.7, 0.5, 0.35]) {
              let d = c.toDataURL('image/webp', q);
              if (!/^data:image\/webp/.test(d)) d = c.toDataURL('image/jpeg', q);
              if (d.length <= limit) {
                resolve(d);
                return;
              }
            }
          }
          reject(new Error('too_large'));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------------------------------------------------------------- user panel (role + permissions of one user)

  /** Same derivation as FirstGroupAdmin roles: a role is a view of the canonical capability set. */
  function roleForCaps(caps) {
    const c = liveCaps(caps || []);
    if (c.indexOf('MANAGE_ADMINS') !== -1 || c.indexOf('MANAGE_PERMISSIONS') !== -1) return 'SENIOR_ADMIN';
    if (c.indexOf('MANAGE_MEMBERS') !== -1) return 'ADMIN';
    if (c.indexOf('MODERATE_CONTENT') !== -1) return 'MODERATOR';
    if (c.length) return 'DELEGATE';
    return 'MEMBER';
  }

  function rolePreset(id) {
    const r = FGA().ROLES.find((x) => x.id === id);
    return r && r.preset ? liveCaps(r.preset) : [];
  }

  /** V2 off: preparation only (all toggles usable, save disabled). V2 on: what the signed policy lets me grant. */
  function grantableFor(pk) {
    const f = FGA();
    if (!isV2()) return Object.keys(f.CAP_LABELS);
    return f.grantableCapsFor(f.myAuthority(), pk);
  }

  function roleAllowed(id, current, grantable) {
    const next = rolePreset(id);
    const changed = next.filter((c) => current.indexOf(c) === -1).concat(current.filter((c) => next.indexOf(c) === -1));
    return changed.every((c) => grantable.indexOf(c) !== -1);
  }

  function updateRoleHighlight() {
    const role = roleForCaps(draftCaps || []);
    document.querySelectorAll('#sosGapRoleOptions [data-role]').forEach((b) => {
      const on = b.getAttribute('data-role') === role;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  /** Primary permissions first; the rest inside a collapsed "advanced" section. All inputs stay in #sosGapCaps. */
  function capsEditorHtml(caps, isChecked, isEnabled, withIds) {
    const f = FGA();
    const item = (c) =>
      '<label class="gap-cap"><input type="checkbox"' + (withIds ? ' data-cap="' + c + '"' : '') +
      (isChecked(c) ? ' checked' : '') + (isEnabled(c) ? '' : ' disabled') + '> <span><b>' + escapeHtml(f.CAP_LABELS[c]) + '</b>' +
      (CAP_HELP[c] ? '<span class="gap-sub gap-cap-help">' + escapeHtml(CAP_HELP[c]) + '</span>' : '') + '</span></label>';
    const primary = PRIMARY_CAPS.filter((c) => caps.indexOf(c) !== -1);
    const advanced = liveCaps(caps).filter((c) => PRIMARY_CAPS.indexOf(c) === -1);
    return (
      '<div class="gap-caps"' + (withIds ? ' id="sosGapCaps"' : '') + '>' +
      primary.map(item).join('') +
      (advanced.length
        ? '<details class="gap-caps-advanced" id="sosGapAdvancedCaps"' + (advancedCapsOpen ? ' open' : '') + '><summary>הרשאות ניהול מתקדמות</summary>' +
          advanced.map(item).join('') + '</details>'
        : '') +
      '</div>'
    );
  }

  /** Remove / block / unblock / user content. ROOT and self never get these actions. */
  function userActionsHtml(u, s, me) {
    if (!isV2() || u.isRoot || u.pubkey === me) return '';
    const f = FGA();
    const blockState = typeof f.blockStateOf === 'function' ? f.blockStateOf(u.pubkey) : 'NONE';
    const pk = escapeHtml(u.pubkey);
    const btn = (act, label, cls) =>
      '<button type="button" class="gap-btn' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-pk="' + pk + '"' + (cls === 'danger' || act === 'unblock-user' ? ' data-mutation="1"' : '') + '>' + label + '</button>';
    const btns = [];
    if (s.removeMembers && (u.canonStatus === 'ACTIVE' || u.canonStatus === 'BLOCKED')) btns.push(btn('remove-member', 'ביטול האישור', 'danger'));
    if (s.blockMembers && (blockState === 'NONE' || (blockState === 'LISTED' && u.status === 'ACTIVE'))) btns.push(btn('block-user', 'חסום משתמש', 'danger'));
    if (s.blockMembers && blockState !== 'NONE') btns.push(btn('unblock-user', 'הסר חסימה', ''));
    if (s.moderation || s.reports) btns.push(btn('user-content', 'תוכן המשתמש', ''));
    if (!btns.length) return '';
    return (
      '<h3>פעולות</h3><div class="gap-actions" id="sosGapUserActions" data-block-state="' + escapeHtml(blockState) + '">' + btns.join('') + '</div>' +
      '<div class="gap-list" id="sosGapUserContent"></div>'
    );
  }

  function renderDrawer() {
    if (!shellEl) return;
    let el = document.getElementById('sosGapMemberDetail');
    if (!selectedMember) {
      if (el) el.remove();
      return;
    }
    const f = FGA();
    const u = userView(selectedMember);
    const s = isV2() ? modeSections() : {};
    const me = actor();
    if (!el) {
      el = document.createElement('div');
      el.id = 'sosGapMemberDetail';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'sosGapUserTitle');
      shellEl.querySelector('.gap-panel').appendChild(el);
    }
    el.setAttribute('data-pk', u.pubkey);
    ensureProfile(u.pubkey);
    const caps = Object.keys(f.CAP_LABELS);
    let body =
      '<div class="gap-who">' + avatarHtml(u.pubkey, u.profile, true) +
      '<div class="gap-user-main"><div class="gap-user-name" data-name-pk="' + escapeHtml(u.pubkey) + '">' + escapeHtml(displayName(u.pubkey, u.profile)) + '</div>' +
      '<div class="gap-sub">' +
      (u.isRoot ? '<span class="gap-chip root">' + escapeHtml(u.roleLabel) + '</span>' : '<span class="gap-chip" data-status="' + escapeHtml(u.status) + '">' + escapeHtml(u.statusLabel) + '</span>' + (u.member && u.role !== 'MEMBER' ? ' <span class="gap-chip">' + escapeHtml(u.roleLabel) + '</span>' : '')) + '</div></div></div>';
    let foot = '';
    if (reportsOnly) {
      // moderation-only mode: no role/permission editor, no membership actions
    } else if (u.isRoot) {
      body +=
        '<p class="gap-note" id="sosGapRootLocked">אי אפשר לשנות או להסיר את המנהל הראשי.</p>' +
        '<h3>הרשאות</h3>' + capsEditorHtml(caps, () => true, () => false, false);
    } else if (isV2() && (u.status === 'BLOCKED' || u.status === 'REMOVED')) {
      body +=
        '<p class="gap-note" id="sosGapUserStateNote">' +
        (u.status === 'BLOCKED'
          ? 'המשתמש חסום. הוא לא יכול לפרסם, להגיב או לנהל, והתוכן שלו מוסתר ב-SOS.'
          : 'האישור בוטל. המשתמש לא יכול לפרסם פוסטים או להגיב.') +
        '</p>';
      if (u.status === 'REMOVED' && s.removeMembers) foot = addMemberButtonHtml(u);
    } else if (isV2() && u.status === 'UNKNOWN' && f.defaultMembershipApplies()) {
      const checking = !knownChecked.has(u.pubkey);
      if (checking && !registrationLookups.has(u.pubkey)) {
        registrationLookups.add(u.pubkey);
        Promise.resolve(typeof f.isKnownSosAccount === 'function' ? f.isKnownSosAccount(u.pubkey) : false)
          .catch(() => false)
          .then((known) => {
            if (known === true) knownExtra.add(u.pubkey);
            knownChecked.add(u.pubkey);
            if (selectedMember === u.pubkey) renderDrawer();
          });
      }
      body +=
        '<p class="gap-note" id="sosGapLegacyNote" data-known="' + (checking ? 'checking' : '0') + '">' +
        (checking ? 'בודק…' : 'המשתמש לא נרשם לקהילה.') +
        '</p>';
    } else if (isV2() && u.status === 'LEGACY') {
      body += '<p class="gap-note" id="sosGapLegacyNote" data-known="1">המשתמש מחכה לאישור. עד האישור הוא לא יכול לפרסם או להגיב.</p>';
      if (s.removeMembers) {
        foot = '<div class="gap-actions"><button type="button" class="gap-btn primary" id="sosGapConfirmMember" data-act="confirm-member" data-mutation="1" data-pk="' + escapeHtml(u.pubkey) + '">אישור המשתמש</button></div>';
      }
    } else if (isV2() && !u.member) {
      body += '<p class="gap-note">אי אפשר לשנות את המשתמש כרגע.</p>';
    } else {
      const current = u.assigned;
      const draft = draftCaps || current;
      const grantable = grantableFor(u.pubkey);
      const draftRole = roleForCaps(draft);
      body +=
        '<h3>תפקיד</h3><div id="sosGapRoleOptions" role="radiogroup" aria-label="תפקיד">' +
        EDITABLE_ROLES.map((id) => {
          const on = draftRole === id;
          return (
            '<button type="button" role="radio" data-act="pick-role" data-role="' + id + '" aria-checked="' + (on ? 'true' : 'false') + '"' +
            (on ? ' class="active"' : '') + (roleAllowed(id, current, grantable) ? '' : ' disabled') + '>' + escapeHtml(f.roleLabel(id)) + '</button>'
          );
        }).join('') +
        '</div>' +
        '<h3>ניהול הרשאות</h3>' +
        capsEditorHtml(caps, (c) => draft.indexOf(c) !== -1, (c) => grantable.indexOf(c) !== -1, true);
      const canSave = isV2() && u.member;
      foot =
        (isV2() ? '' : '<p class="gap-note" id="sosGapSaveNote">' + SAVE_AFTER_ACTIVATION_TEXT + '</p>') +
        '<div class="gap-actions">' +
        '<button type="button" class="gap-btn primary" id="sosGapSaveUser" data-act="save-user" data-mutation="1"' + (canSave ? '' : ' disabled') + '>שמור שינויים</button></div>';
    }
    body += userActionsHtml(u, s, me);
    el.innerHTML =
      '<div class="gap-drawer"><div class="gap-head"><h2 id="sosGapUserTitle">ניהול משתמש</h2>' +
      '<button type="button" class="gap-btn" data-act="close-user">סגור</button></div>' +
      '<div class="gap-drawer-body">' + body + '</div>' +
      (foot ? '<div class="gap-drawer-foot">' + foot + '</div>' : '') +
      '</div>';
    const adv = document.getElementById('sosGapAdvancedCaps');
    if (adv) adv.addEventListener('toggle', () => (advancedCapsOpen = adv.open));
    hydrateAvatars(el);
  }

  function closeDrawer() {
    selectedMember = '';
    draftCaps = null;
    advancedCapsOpen = false;
    renderDrawer();
  }

  function REQ() {
    return App.GroupRequests || null;
  }

  function canOpenNewGroup() {
    return !!REQ() && REQ().isMainAdmin();
  }

  /** A new community, until SOS010 adds it to the index. */
  const JOIN_TEXT = Object.freeze({
    SENT: 'הקהילה פועלת. בשאר הקהילות היא תופיע אחרי אישור של SOS010.',
    REJECTED: 'הקהילה פועלת, אבל לא אושרה להופיע בשאר הקהילות.',
  });

  let groupRequests = null;
  let groupRequestsAt = 0;

  function groupRequestHtml(r) {
    const prof = profileOf(r.from);
    ensureProfile(r.from);
    return (
      '<div class="gap-item" data-request-id="' + escapeHtml(r.requestId) + '">' + avatarHtml(r.from, prof) +
      '<div class="gap-user-main"><div><b>' + escapeHtml(r.name) + '</b> <span class="gap-chip">' + escapeHtml(r.direct && r.status === 'OPENED' ? 'באינדקס' : REQ().STATUS[r.status] || '') + '</span></div>' +
      '<div class="gap-sub">מבקש: <span data-name-pk="' + escapeHtml(r.from) + '">' + escapeHtml(displayName(r.from, prof)) + '</span> · ' +
      escapeHtml(new Date(r.createdAt * 1000).toLocaleDateString('he-IL')) + ' · ' + escapeHtml(window.SosGroupNames.categoryLabel(r.category)) + '</div>' +
      (r.description ? '<div class="gap-sub">' + escapeHtml(r.description) + '</div>' : '') +
      (r.group ? '<a href="' + escapeHtml(r.group.url) + '" target="_blank" rel="noopener">' + escapeHtml(r.group.url) + '</a>' : '') +
      '</div>' +
      groupRequestActions(r) +
      '</div>'
    );
  }

  function groupRequestActions(r) {
    const btn = (act, label, cls) => '<button type="button" class="gap-btn sm' + cls + '" data-act="' + act + '" data-mutation="1" data-request="' + escapeHtml(r.requestId) + '">' + label + '</button>';
    if (r.status === 'APPROVED') return btn('group-reject', 'ביטול האישור', '');
    if (r.status !== 'PENDING' && !(r.direct && r.status === 'REJECTED')) return '';
    const taken = REQ().nameTaken(r.name, r.requestId);
    return (taken ? '<span class="gap-chip warn">השם תפוס</span>' : btn('group-approve', 'אישור', ' primary')) + (r.status === 'REJECTED' ? '' : btn('group-reject', 'דחייה', ' danger'));
  }

  function renderGroups(body) {
    const rows = (groupRequests || []).slice().sort((a, b) => (b.status === 'PENDING' ? 1 : 0) - (a.status === 'PENDING' ? 1 : 0) || b.createdAt - a.createdAt);
    body.innerHTML =
      '<div class="gap-listhead"><button type="button" class="gap-btn sm" data-act="groups-refresh">רענון</button>' +
      '<button type="button" class="gap-btn sm primary" id="sosGapOpenGroup" data-act="open-group">פתיחת קהילה חדשה</button></div>' +
      '<div class="gap-list" id="sosGapGroupRequests">' +
      (groupRequests ? rows.map(groupRequestHtml).join('') || '<p class="gap-empty">אין בקשות</p>' : '<p class="gap-empty">טוען…</p>') +
      '</div>';
    if (!groupRequests || Date.now() - groupRequestsAt > 5000) loadGroupRequests();
  }

  async function loadGroupRequests() {
    groupRequestsAt = Date.now();
    const rows = await REQ().load().catch(() => null);
    showGroupRequests(rows || groupRequests || []);
  }

  /** Also called when the notifications find a new request, so an open list and its red number stay current. */
  function showGroupRequests(rows) {
    if (!canOpenNewGroup()) return;
    groupRequests = rows;
    groupRequestsAt = Date.now();
    if (isOpen()) refreshChrome();
    if (isOpen() && activeTab === 'groups') renderGroups(document.getElementById('sosGapBodyMain'));
  }

  function renderTab(tabId) {
    if (!shellEl) return;
    const body = document.getElementById('sosGapBody');
    if (!pinUnlocked()) {
      if (body) body.innerHTML = '';
      close();
      return;
    }
    const s = isV2() ? sections() : null;
    let tab = TAB_ALIASES[tabId] || tabId;
    if (tab !== activeTab || !wantedTab) wantedTab = tab;
    tab = tabAllowed(wantedTab, s) ? wantedTab : firstAllowedTab(s);
    // After an action the same list is drawn again; the admin stays where they were in it.
    const scroll = body && tab === activeTab ? body.scrollTop : 0;
    if (body) body.classList.toggle('fit', FIT_TABS.indexOf(tab) !== -1);
    activeTab = tab;
    renderedFingerprint = stateFingerprint();
    refreshChrome();
    if (reportsOnly) {
      const top = document.getElementById('sosGapTop');
      if (top) top.innerHTML = '';
      if (!body) return;
      if (!canSeeReportsEntry() || tab !== 'reports') {
        body.innerHTML = '<p class="gap-empty">אין לכם הרשאה לצפות בדיווחים.</p>';
        closeDrawer();
        return;
      }
      renderReports(body);
      renderDrawer();
      return;
    }
    renderTop();
    if (!body) return;
    if (isV2() && !canSeeGroupAdminMenu() && !needsBootstrap()) {
      body.innerHTML = '<p class="gap-empty">אין לכם הרשאות ניהול בקהילה.</p>';
      closeDrawer();
      return;
    }
    if (tab === 'groups') {
      body.innerHTML = '<div id="sosGapBodyMain"></div>';
      renderGroups(body.firstElementChild);
    } else if (tab === 'index') App.GroupIndexUi.render(body, { run, escapeHtml, iconSvg, pagedHtml, makePager, toFirstPage: (key) => (pageStart[key] = 0) });
    else if (tab === 'settings') renderSettings(body);
    else if (tab === 'admins') renderAdmins(body);
    else if (tab === 'reports') renderReports(body);
    else if (tab === 'activity') renderActivity(body);
    else if (tabAllowed('members', s)) renderMembers(body);
    else body.innerHTML = '<p class="gap-empty">אין מה להציג כאן</p>';
    body.scrollTop = scroll;
    hydrateAvatars(body);
    renderDrawer();
  }

  // ---------------------------------------------------------------- actions

  /** Gate 1.5: the root publishes the attested genesis. Needs a server admin session; nothing else is written. */
  async function activateControl() {
    const f = FGA();
    if (busy || !canActivateControl() || typeof f.activateGroupControl !== 'function') return null;
    const unlocked = await adminSession();
    if (!unlocked.ok) {
      setMsg(errText({ code: unlocked.code === 'ADMIN_2FA_SERVICE_UNAVAILABLE' ? unlocked.code : 'ADMIN_PIN_REQUIRED' }), 'err');
      return unlocked;
    }
    const yes = await confirmAction('להפעיל את מערכת הניהול של הקהילה? זו פעולה חד־פעמית: נוצרת שרשרת בקרה חתומה עם המנהל הראשי בלבד.');
    if (!yes) {
      setMsg('הפעולה בוטלה', '');
      return { ok: false, code: 'CANCELLED' };
    }
    busy = true;
    setMsg('הפעלת מערכת הניהול…', '');
    let res;
    try {
      res = await f.activateGroupControl();
    } catch (e) {
      res = { ok: false, code: (e && e.code) || 'ERROR' };
    }
    busy = false;
    if (res && res.ok) {
      const p = PIN();
      if (p) p.touch();
      setMsg('מערכת הניהול הופעלה', 'ok');
    } else setMsg(errText(res), 'err');
    controlProbe = null;
    renderTab(activeTab);
    refreshControlProbe();
    return res;
  }

  /** Owner-only: withdraws the capability of the old invitation service (step-up PIN through the Admin 2FA dialog). */
  async function retireAdmission() {
    const f = FGA();
    if (busy || !admissionServiceActive() || !f || typeof f.deactivateAdmissionService !== 'function') return null;
    const unlocked = await adminSession();
    if (!unlocked.ok) {
      setMsg(errText({ code: unlocked.code === 'ADMIN_2FA_SERVICE_UNAVAILABLE' ? unlocked.code : 'ADMIN_PIN_REQUIRED' }), 'err');
      return unlocked;
    }
    const yes = await confirmAction('לבטל את ההרשאה של שירות הצירוף הישן?');
    if (!yes) {
      setMsg('הפעולה בוטלה', '');
      return { ok: false, code: 'CANCELLED' };
    }
    busy = true;
    setMsg('מבטל את ההרשאה…', '');
    let res;
    try {
      res = await f.deactivateAdmissionService();
    } catch (e) {
      res = { ok: false, code: (e && e.code) || 'ERROR' };
    }
    busy = false;
    if (res && res.ok) {
      const p = PIN();
      if (p) p.touch();
      setMsg('ההרשאה בוטלה', 'ok');
    } else setMsg(errText(res), 'err');
    controlProbe = null;
    renderTab(activeTab);
    refreshControlProbe();
    return res;
  }

  async function onAction(act, el) {
    const f = FGA();
    const pk = el.getAttribute('data-pk') || '';
    if (act === 'select-member') {
      if (!/^[0-9a-f]{64}$/.test(pk)) return null;
      if (pk !== selectedMember) draftCaps = null;
      selectedMember = pk;
      renderDrawer();
      return { ok: true };
    }
    if (act === 'close-user') return closeDrawer();
    if (act === 'close-panel') return close();
    if (act === 'pick-role') {
      const role = el.getAttribute('data-role');
      draftCaps = rolePreset(role);
      renderDrawer();
      const again = document.querySelector('#sosGapRoleOptions [data-role="' + role + '"]');
      if (again) again.focus();
      return null;
    }
    if (act === 'bootstrap') return run('הפעלת ניהול', () => f.bootstrapFirstGroup({}));
    if (act === 'activate-control') return activateControl();
    if (act === 'deactivate-admission') return retireAdmission();
    if (act === 'save-user') {
      const target = selectedMember;
      if (!target) return null;
      const before = f.authorityFor(target).assigned;
      // הרשאות הזמנה ישנות אינן מוצגות, ולכן השמירה לא נוגעת בהן.
      const caps = draftCaps ? draftCaps.concat(before.filter((c) => RETIRED_CAPS.indexOf(c) !== -1)) : before.slice();
      const removing = before.some((c) => caps.indexOf(c) === -1);
      const res = await run('שמירת שינויים', () => f.setPermissions(target, caps), removing ? 'לשמור את השינויים? חלק מההרשאות יוסרו.' + (before.indexOf('MANAGE_MEMBERS') !== -1 && caps.indexOf('MANAGE_MEMBERS') === -1 ? approvedByNote(target) : '') : null);
      if (res && res.ok) draftCaps = null;
      renderDrawer();
      return res;
    }
    if (act === 'add-member') {
      const res = await run('אישור המשתמש', () => f.addMember(pk));
      draftCaps = null;
      if (selectedMember) renderDrawer();
      return res;
    }
    if (act === 'save-details') {
      // Saving waits for a logo that is still being checked; a refused one stops it.
      if (logoJob && !(await logoJob)) return { ok: false, code: 'BAD_LOGO_REF' };
      const name = (document.getElementById('sosGapName') || {}).value;
      const desc = (document.getElementById('sosGapDesc') || {}).value;
      const logo = String(window.__SOS_GAP_LOGO_DATA__ || '');
      const info = groupInfo();
      const fields = {};
      if (name != null && name.trim() !== info.displayName) {
        const D = App.GroupDirectory;
        if (D && D.nameOwner(name, null) && D.nameOwner(name, null).networkTag !== App.NETWORK_TAG) {
          setMsg(errText({ code: 'NAME_TAKEN' }), 'err');
          return { ok: false, code: 'NAME_TAKEN' };
        }
        fields.displayName = name;
      }
      if (desc != null && desc.trim() !== info.description) fields.description = desc;
      if (logo) fields.logoRef = logo;
      const res = await run(LABELS.SAVE_DETAILS, () => f.updateMetadata(fields));
      if (res.ok) window.__SOS_GAP_LOGO_DATA__ = '';
      return res;
    }
    if (act === 'remove-logo') return run('הסרת לוגו', () => f.updateMetadata({ logoRef: '' }), 'להסיר את לוגו הקהילה?');
    if (act === 'remove-member') {
      const u = userView(pk);
      const res = await run(LABELS.REMOVE_MEMBER, () => f.removeMember(pk),
        'לבטל את האישור של "' + displayName(pk, u.profile) + '"? הוא לא יוכל לפרסם פוסטים ולהגיב.' + (u.assigned.length ? ' גם הרשאות הניהול שלו יבוטלו.' : '') + approvedByNote(pk));
      if (res && res.ok) closeDrawer();
      return res;
    }
    if (act === 'block-user' || act === 'report-block') {
      return run(
        'חסימת משתמש',
        () => f.blockMember(pk),
        'לחסום את המשתמש? הוא לא יוכל לפרסם, להגיב או לנהל, וכל התוכן שלו יוסתר ב-SOS.'
      );
    }
    if (act === 'unblock-user') {
      return run('הסרת חסימה', () => f.unblockMember(pk), 'להסיר את החסימה? אישור והרשאות שבוטלו לא יחזרו.');
    }
    if (act === 'user-content') return loadUserContent(pk);
    if (act === 'remove-content') {
      const id = el.getAttribute('data-target') || '';
      const ev = userContent.find((e) => e.id === id);
      const res = await removeContent(ev);
      if (res && res.ok && selectedMember) loadUserContent(selectedMember);
      return res;
    }
    if (act === 'reports-refresh') {
      const R = GR();
      if (R) await R.loadInbox();
      renderTab('reports');
      return { ok: true };
    }
    if (act === 'report-show') {
      return showReportedPost(el.getAttribute('data-target') || '');
    }
    if (act === 'report-remove') {
      const R = GR();
      const row = R && R.snapshot().rows.find((r) => r.targetId === el.getAttribute('data-target'));
      const res = await removeContent(row && row.event);
      if (res && res.ok && R) await R.setStatus(row.targetId, 'RESOLVED');
      renderTab('reports');
      return res;
    }
    if (act === 'report-status') {
      const R = GR();
      const s = isV2() ? modeSections() : {};
      if (!s.moderation) {
        setMsg('אין הרשאה לעדכן סטטוס דיווח', 'err');
        return { ok: false, code: 'UNAUTHORIZED' };
      }
      if (!R || busy) return null;
      busy = true;
      setMsg('מעדכן דיווח…', '');
      let res;
      try {
        res = await R.setStatus(el.getAttribute('data-target'), el.getAttribute('data-status'));
      } catch (_e) {
        res = { ok: false, code: 'ERROR' };
      }
      busy = false;
      setMsg(res && res.ok ? 'הדיווח עודכן' : errText(res), res && res.ok ? 'ok' : 'err');
      renderTab('reports');
      return res;
    }
    if (act === 'dir-filter') {
      const want = String(el.getAttribute('data-filter') || 'ALL');
      dirFilter = DIR_FILTERS.some((x) => x.id === want) ? want : 'ALL';
      dirQuery = '';
      pageStart.members = 0;
      const field = document.getElementById('sosGapUserSearch');
      if (field) field.value = '';
      document.querySelectorAll('#sosGapDirFilters [data-filter]').forEach((b) => {
        const on = b.getAttribute('data-filter') === dirFilter;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderDirList();
      return null;
    }
    if (act === 'dir-refresh') {
      return loadKnownUsers(true);
    }
    if (act === 'confirm-member') {
      const res = await run(
        'אישור המשתמש',
        () => f.confirmLegacyMember(pk),
        'לאשר את ' + displayName(pk, profileOf(pk)) + '?'
      );
      draftCaps = null;
      if (selectedMember) renderDrawer();
      return res;
    }
    if (act === 'open-group') return REQ().openPage({ root: true });
    if (act === 'check-update') {
      setMsg('בודקים…', 'info');
      await App.GroupUpdate.check(true);
      setMsg(App.GroupUpdate.statusText(), App.GroupUpdate.state().status === 'unknown' ? 'err' : 'ok');
      const line = document.getElementById('sosGapVersion');
      if (line) line.textContent = App.GroupUpdate.statusText();
      return;
    }
    if (act === 'groups-refresh') return loadGroupRequests();
    if (act === 'group-approve' || act === 'group-reject') {
      const row = (groupRequests || []).find((r) => r.requestId === el.getAttribute('data-request'));
      if (!row) return null;
      const yes = act === 'group-approve';
      const res = await run(
        yes ? 'אישור הבקשה' : row.status === 'APPROVED' ? 'ביטול האישור' : 'דחיית הבקשה',
        () => REQ().decide(row, yes),
        yes && row.direct ? 'לצרף את הקהילה "' + row.name + '"? היא תופיע ברשימת הקהילות, והפוסטים שלה יופיעו בכל הקהילות.' : yes ? 'לאשר לפתוח את הקהילה "' + row.name + '"?' : row.status === 'APPROVED' ? 'לבטל את האישור לקהילה "' + row.name + '"? השם יהיה פנוי שוב.' : 'לדחות את הבקשה לקהילה "' + row.name + '"?'
      );
      if (res && res.ok) {
        row.status = !yes ? 'REJECTED' : row.direct ? 'OPENED' : 'APPROVED';
        renderTab('groups');
      }
      return res;
    }
    if (act === 'confirm-all') {
      const box = document.getElementById('sosGapBulk');
      const pks = String((box && box.dataset.pks) || '').split(',').filter((x) => /^[0-9a-f]{64}$/.test(x));
      if (!pks.length) return null;
      const res = await run(
        'אישור כל הממתינים',
        () => f.reconcileRegisteredMembers(pks, (n, total) => setMsg('מאשר משתמשים… ' + n + ' מתוך ' + total, '')),
        'לאשר ' + pks.length + ' משתמשים? הם יוכלו לפרסם ולהגיב.'
      );
      if (res && res.granted) setMsg('אושרו ' + res.granted + ' משתמשים' + (res.failed ? ', ' + res.failed + ' נכשלו – אפשר לנסות שוב' : ''), res.failed ? 'err' : 'ok');
      renderDirList();
      return res;
    }
    if (act === 'demote') {
      return run(LABELS.REMOVE_ADMIN, () => f.demoteAdmin(pk), 'להסיר את כל הרשאות הניהול של "' + displayName(pk, profileOf(pk)) + '"?' + approvedByNote(pk));
    }
    return null;
  }

  function iconSvg(d) {
    return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  /** Phones: the same side menu slides in from the right. */
  function toggleSide(on) {
    shellEl.classList.toggle('side-open', on);
    shellEl.querySelector('#sosGapMenu').setAttribute('aria-expanded', on ? 'true' : 'false');
  }

  /** The logo of the site's own menu (SOS, or the group's). */
  function refreshLogo() {
    const own = document.querySelector('.primary-nav__desktop-logo');
    const box = shellEl.querySelector('#sosGapLogo');
    if (own) box.replaceChildren(own.cloneNode(true));
  }

  /** What the menu shows as numbers has to be known before the section is opened. */
  function loadCounts() {
    if (isV2() && !reportsOnly && tabAllowed('members')) loadKnownUsers();
    if (canOpenNewGroup() && Date.now() - groupRequestsAt > 30000) loadGroupRequests();
  }

  function ensureShell() {
    if (shellEl) return;
    ensureStyles();
    shellEl = document.createElement('div');
    shellEl.id = 'sosGroupAdminShell';
    shellEl.innerHTML =
      '<div class="gap-panel" role="dialog" aria-modal="true" aria-labelledby="sosGapTitle">' +
      '<aside class="gap-side" id="sosGapSide">' +
      '<div class="gap-side__logo" id="sosGapLogo"></div>' +
      '<div class="gap-side__title"><h2 id="sosGapTitle">לוח הבקרה</h2></div>' +
      '<div class="gap-nav-list" id="sosGapTabs" role="tablist" aria-orientation="vertical"></div>' +
      '<button type="button" class="gap-nav gap-nav--exit" id="sosGapClose">' + iconSvg(document.documentElement.dir === 'ltr' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6') + '<span>חזרה לאתר</span></button>' +
      '</aside>' +
      '<button type="button" class="gap-side-shade" id="sosGapShade" aria-label="סגירת התפריט" tabindex="-1"></button>' +
      '<div class="gap-main">' +
      '<header class="gap-head"><button type="button" class="gap-icon-btn gap-menu-btn" id="sosGapMenu" aria-label="תפריט" aria-expanded="false">' + iconSvg('M4 7h16M4 12h16M4 17h16') + '</button>' +
      '<h1 id="sosGapPageTitle"></h1>' +
      '<button type="button" class="gap-icon-btn gap-menu-btn" data-act="close-panel" aria-label="סגירה">' + iconSvg('M6 6l12 12M18 6L6 18') + '</button></header>' +
      '<div class="gap-top" id="sosGapTop"></div>' +
      '<div class="gap-body" id="sosGapBody" role="tabpanel"></div>' +
      '<div class="gap-msg" id="sosGapMsg" role="status"></div></div>' +
      '<div id="sosGapConfirm" role="alertdialog" aria-modal="true" aria-labelledby="sosGapConfirmText"><div class="gap-confirm-box"><p id="sosGapConfirmText"></p>' +
      '<div class="gap-actions"><button type="button" class="gap-btn primary" id="sosGapConfirmOk">' + LABELS.CONFIRM + '</button>' +
      '<button type="button" class="gap-btn" id="sosGapConfirmCancel">' + LABELS.CANCEL + '</button></div></div></div>' +
      '</div>';
    document.body.appendChild(shellEl);
    const tabs = shellEl.querySelector('#sosGapTabs');
    TABS.forEach((t) => {
      if ('group' in t) {
        const h = document.createElement('div');
        h.className = 'gap-nav__section';
        h.dataset.first = t.id;
        h.textContent = t.group;
        tabs.appendChild(h);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gap-nav';
      b.dataset.tab = t.id;
      b.setAttribute('role', 'tab');
      b.innerHTML = iconSvg(t.icon) + '<span>' + escapeHtml(t.label) + '</span><b class="gap-nav__badge" hidden></b>';
      b.addEventListener('click', () => {
        toggleSide(false);
        setMsg('', '');
        wantedTab = '';
        renderTab(t.id);
      });
      tabs.appendChild(b);
    });
    shellEl.querySelector('#sosGapMenu').addEventListener('click', () => toggleSide(true));
    shellEl.querySelector('#sosGapShade').addEventListener('click', () => toggleSide(false));
    shellEl.querySelector('#sosGapClose').addEventListener('click', close);
    shellEl.addEventListener('error', onAvatarError, true);
    shellEl.addEventListener('click', (ev) => {
      const p = PIN();
      if (p) p.touch();
      if (ev.target instanceof HTMLElement && ev.target.id === 'sosGapMemberDetail') {
        closeDrawer();
        return;
      }
      const t = ev.target instanceof HTMLElement ? ev.target.closest('[data-act]') : null;
      if (!t || t.hasAttribute('disabled')) return;
      onAction(t.getAttribute('data-act'), t);
    });
    shellEl.addEventListener('change', (ev) => {
      const t = ev.target;
      if (!(t instanceof HTMLInputElement) || !t.closest('#sosGapCaps')) return;
      draftCaps = Array.from(document.querySelectorAll('#sosGapCaps input[data-cap]'))
        .filter((c) => c.checked)
        .map((c) => c.getAttribute('data-cap'));
      updateRoleHighlight();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !isOpen()) return;
      if (selectedMember) closeDrawer();
      else toggleSide(false);
    });
    shellEl.addEventListener('keydown', (ev) => {
      const t = ev.target;
      if ((ev.key === 'Enter' || ev.key === ' ') && t instanceof HTMLElement && t.classList.contains('gap-user')) {
        ev.preventDefault();
        t.click();
      }
    });
  }

  /**
   * Every open requires an unlocked admin PIN session for the current identity.
   * Full panel: ROOT or delegated management capabilities (sections remain capability-scoped).
   * MODERATE_CONTENT-only holders get the moderation-only mode; everyone else is denied.
   */
  async function open(tab) {
    ensureMenuEntry();
    if (!canSeeGroupControl()) return canSeeReportsEntry() ? openReports() : { ok: false, code: 'UNAUTHORIZED' };
    const p = PIN();
    if (!p) return { ok: false, code: 'ADMIN_PIN_REQUIRED' };
    const who = actor();
    const u = await adminSession();
    if (!u.ok && u.code === 'ADMIN_2FA_SERVICE_UNAVAILABLE') {
      notice(errText({ code: 'ADMIN_2FA_SERVICE_UNAVAILABLE' }));
      return { ok: false, code: u.code };
    }
    if (!u.ok || actor() !== who || !canSeeGroupControl()) return { ok: false, code: u.ok ? 'UNAUTHORIZED' : 'ADMIN_PIN_REQUIRED' };
    reportsOnly = false;
    ensureShell();
    shellEl.classList.add('is-open');
    document.documentElement.classList.add('gap-open');
    refreshLogo();
    renderTab(tab || 'home');
    loadCounts();
    refreshControlProbe();
    return { ok: true, code: controlStatus() };
  }

  async function openReports() {
    ensureMenuEntry();
    if (!canSeeReportsEntry()) return { ok: false, code: 'UNAUTHORIZED' };
    const p = PIN();
    if (!p) return { ok: false, code: 'ADMIN_PIN_REQUIRED' };
    const who = actor();
    const u = await adminSession();
    if (!u.ok && u.code === 'ADMIN_2FA_SERVICE_UNAVAILABLE') {
      notice(errText({ code: 'ADMIN_2FA_SERVICE_UNAVAILABLE' }));
      return { ok: false, code: u.code };
    }
    if (!u.ok || actor() !== who || !canSeeReportsEntry()) return { ok: false, code: u.ok ? 'UNAUTHORIZED' : 'ADMIN_PIN_REQUIRED' };
    reportsOnly = true;
    ensureShell();
    shellEl.classList.add('is-open');
    document.documentElement.classList.add('gap-open');
    refreshLogo();
    renderTab('reports');
    return { ok: true, code: 'REPORTS_ONLY' };
  }

  /** New-group creation is deferred to the multi-community phase. */
  function openCreate() {
    return { ok: false, code: 'MULTI_COMMUNITY_DEFERRED' };
  }

  async function createGroupFromForm() {
    return { ok: false, code: 'MULTI_COMMUNITY_DEFERRED' };
  }

  function close() {
    if (!shellEl) return;
    shellEl.classList.remove('is-open');
    document.documentElement.classList.remove('gap-open');
    toggleSide(false);
    closeDrawer();
  }

  function isOpen() {
    return !!(shellEl && shellEl.classList.contains('is-open'));
  }

  function stateFingerprint() {
    const f = FGA();
    const gid = f && f.FIRST_GROUP ? f.FIRST_GROUP.groupId : 'israel-network';
    const g = GCS();
    const c = f && f.verifiedControl ? f.verifiedControl() : null;
    const m = MS();
    const members = m && m.membershipStamp ? m.membershipStamp() : '';
    const n = App.FirstGroupNetworkAuthority;
    return [
      actor(),
      g && g.getStatus ? g.getStatus(gid) : '',
      c ? c.controlEpoch : '',
      members,
      n && n.isSynced() ? 'net' : 'nonet',
    ].join('|');
  }

  let chromeOwner = '';
  let renderedFingerprint = '';
  function ensureMenuEntry() {
    ensureStyles();
    if (chromeOwner !== actor()) {
      chromeOwner = actor();
      selectedMember = '';
      draftCaps = null;
      controlProbe = null;
      knownUsers = null;
      knownUsersLoading = false;
      knownUsersError = '';
      knownUsersGen++;
      groupRequests = null;
      dirQuery = '';
      dirFilter = DEFAULT_DIR_FILTER;
      knownExtra.clear();
      knownChecked.clear();
      registrationLookups.clear();
      const top = document.getElementById('sosGapTop');
      if (top) top.innerHTML = '';
      window.__SOS_GAP_LOGO_DATA__ = '';
      if (isOpen()) close();
    }
    // The only management entry is the profile-menu item "ניהול קבוצה".
    ['sosGroupAdminMenuEntry', 'sosGroupAdminMoreItem', 'sosGroupReportsMenuItem'].forEach((id) => {
      const stale = document.getElementById(id);
      if (stale) stale.remove();
    });
    const showControl = canSeeControlMenu();
    let item = document.getElementById('sosGroupControlMenuItem');
    const menu = document.getElementById('topBarProfileMenu');
    if (!item && menu) {
      item = document.createElement('button');
      item.type = 'button';
      item.id = 'sosGroupControlMenuItem';
      item.className = 'top-bar__dropdown-item';
      item.setAttribute('aria-label', 'ניהול קהילה');
      item.title = 'ניהול קהילה';
      item.innerHTML = '<i class="fa-solid fa-shield-halved"></i><span>ניהול קהילה</span>';
      item.addEventListener('click', () => {
        menu.hidden = true;
        const pb = document.getElementById('topBarProfileButton');
        if (pb) pb.setAttribute('aria-expanded', 'false');
        open('home');
      });
      const anchor = document.getElementById('topBarLinkedDevices');
      menu.insertBefore(item, anchor && anchor.parentNode === menu ? anchor.nextSibling : null);
    }
    if (item) {
      const span = item.querySelector('span');
      if (span) span.textContent = 'ניהול קהילה';
      item.setAttribute('aria-label', 'ניהול קהילה');
      item.title = 'ניהול קהילה';
      item.hidden = !showControl;
      item.style.display = showControl ? '' : 'none';
    }
    refreshReportBadge();
    const createBtn = document.getElementById('sosGroupCreateMenuEntry');
    if (createBtn) createBtn.remove();
    const legacy = document.getElementById('sosAdminSettingsEntry');
    if (legacy) legacy.style.display = 'none';
    const allowedNow = reportsOnly ? canSeeReportsEntry() : canSeeGroupControl();
    if ((!allowedNow || !pinUnlocked()) && isOpen()) close();
    else if (isOpen()) {
      const fp = stateFingerprint();
      if (fp === renderedFingerprint) return;
      const focused = document.activeElement;
      const editing = focused && shellEl.contains(focused) && /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName);
      if (!editing && !busy) renderTab(activeTab);
      else refreshChrome();
    }
  }

  let booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    ensureMenuEntry();
    window.addEventListener('sos-admin-pin-locked', () => {
      const body = document.getElementById('sosGapBody');
      if (body) body.innerHTML = '';
      close();
    });
    window.addEventListener('sos-identity-ready', ensureMenuEntry);
    window.addEventListener('sos-group-requests', (ev) => showGroupRequests(ev.detail));
    window.addEventListener('sos-group-join', () => { if (isOpen()) renderTop(); });
    window.addEventListener('sos-access-control-v2-local', ensureMenuEntry);
    window.addEventListener('sos-first-group-state-changed', ensureMenuEntry);
    window.addEventListener('sos-group-update-state', () => { if (shellEl) refreshChrome(); });
    window.addEventListener('sos-group-reports-updated', () => {
      refreshReportBadge();
      refreshChrome();
    });
    // A tab coming back to the foreground re-reads authority, so grants/revokes made meanwhile show up.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      ensureMenuEntry();
      const n = App.FirstGroupNetworkAuthority;
      if (isV2() && n && typeof n.reconcile === 'function') {
        Promise.resolve(n.reconcile('visible')).then(ensureMenuEntry, () => {});
      }
    });
    setTimeout(ensureMenuEntry, 1200);
    setInterval(ensureMenuEntry, 15000);
  }

  const api = Object.freeze({
    TABS,
    LABELS,
    canSeeGroupAdminMenu,
    canSeeGroupControl,
    canSeeReportsEntry,
    canSeeControlMenu,
    openReports,
    controlStatus,
    isActiveMember,
    tabAllowed,
    open,
    openCreate,
    close,
    isOpen,
    needsBootstrap,
    createGroupFromForm,
    ensureMenuEntry,
    renderTab,
    GROUP_ADMIN_MENU_LABEL: 'ניהול קהילה',
    GROUP_CONTROL_MENU_LABEL: 'ניהול קהילה',
    NEW_GROUP_CREATION: 'DEFERRED_TO_MULTI_COMMUNITY_PHASE',
  });

  App.GroupAdminProductUi = api;
  window.SosGroupAdminProductUi = api;

  window.addEventListener('sos-feature-flags-ready', boot);
  window.addEventListener('sos-access-control-v2-local', boot);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
