/**
 * עדכון גרסה לקבוצות: האתר של קבוצה הוא עותק של SOS. כשב-SOS יש גרסה חדשה, המנהל הראשי של הקבוצה
 * מקבל כרטיסיית עדכון, והעדכון עצמו רץ לבד בדף open-group.html של SOS010 (חיבור GitHub, מיזוג, המתנה שהאתר יעלה).
 * ב-SOS010 עצמו הקובץ הזה לא עושה כלום.
 */
(function initGroupUpdate(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const GROUP = window.SOS_GROUP;
  const SOURCE = 'Theicd/SOS';
  const UPDATER = 'https://sos010.com/open-group.html';
  const CHECK_EVERY_MS = 30 * 60 * 1000;
  const LATER_MS = 24 * 60 * 60 * 1000;
  const CACHE_KEY = 'sos_group_update_v1';
  const LATER_KEY = 'sos_group_update_later_v1';
  const TOAST_ID = 'sosGroupUpdateToast';

  let state = { status: 'unknown', behind: 0, at: 0, news: [] };
  let checking = null;

  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_e) {} };

  /** The GitHub copy behind this site: saved when the group was opened, otherwise read from the github.io address. */
  function target() {
    if (!GROUP || !GROUP.valid) return '';
    if (GROUP.repo) return GROUP.repo;
    const host = /^([a-z0-9-]+)\.github\.io$/i.exec(window.location.hostname);
    if (!host) return '';
    const first = window.location.pathname.split('/').filter(Boolean)[0] || '';
    return host[1] + '/' + (first && first.indexOf('.') === -1 ? first : host[1] + '.github.io');
  }

  function isOwner() {
    const f = App.FirstGroupAdmin;
    return !!(App.guestMode !== true && f && typeof f.isConfiguredRoot === 'function' && f.isConfiguredRoot(App.publicKey));
  }

  async function json(url) {
    const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
    return res && res.ok ? res.json().catch(() => null) : null;
  }

  /** How many SOS updates this group's copy does not have yet. null = could not find out. */
  async function countBehind(owner) {
    // The second page carries the counters without the (large) list of changed files.
    const path = 'https://api.github.com/repos/' + SOURCE + '/compare/' + encodeURIComponent(owner) + ':main...main';
    const r = (await json(path + '?per_page=1&page=2')) || (await json(path));
    if (r && Number.isInteger(r.ahead_by)) return r.ahead_by;
    // GitHub did not answer (for example its hourly limit): compare the published version numbers.
    const [mine, theirs] = await Promise.all([json('./app-version.json'), json('https://raw.githubusercontent.com/' + SOURCE + '/main/app-version.json')]);
    if (!mine || !theirs || !theirs.version) return null;
    return mine.version !== theirs.version && Date.parse(theirs.buildTime) > Date.parse(mine.buildTime) ? 1 : 0;
  }

  function check(force) {
    const repo = target();
    if (!repo || !isOwner()) return Promise.resolve(state);
    if (checking) return checking;
    const saved = read(CACHE_KEY);
    if (!force && saved && saved.repo === repo && Date.now() - saved.at < CHECK_EVERY_MS && saved.at <= Date.now()) {
      set({ status: saved.behind ? 'behind' : 'latest', behind: saved.behind, at: saved.at, news: saved.news || [] });
      return Promise.resolve(state);
    }
    checking = (async () => {
      const behind = await countBehind(repo.split('/')[0]);
      if (behind == null) set(Object.assign({}, state, { status: 'unknown', at: Date.now() }));
      else {
        let news = [];
        if (behind) {
          const [mine, theirs] = await Promise.all([json('./app-version.json'), json('https://raw.githubusercontent.com/' + SOURCE + '/main/app-version.json')]);
          // The list belongs to a version number; the same number means this group already has these news.
          const fresh = theirs && Array.isArray(theirs.whatsNew) && (!mine || mine.version !== theirs.version);
          news = (fresh ? theirs.whatsNew : []).map((x) => String(x).slice(0, 120)).slice(0, 6);
        }
        write(CACHE_KEY, { repo, behind, at: Date.now(), news });
        set({ status: behind ? 'behind' : 'latest', behind, at: Date.now(), news });
      }
      return state;
    })().finally(() => { checking = null; });
    return checking;
  }

  function set(next) {
    state = Object.freeze(next);
    renderToast();
    renderBadge();
    window.dispatchEvent(new CustomEvent('sos-group-update-state'));
  }

  function start() {
    const repo = target();
    if (!repo) return;
    // The next visit asks GitHub again instead of showing an old answer.
    try { localStorage.removeItem(CACHE_KEY); } catch (_e) {}
    window.location.assign(UPDATER + '?update=' + encodeURIComponent(repo));
  }

  // ---------------------------------------------------------------- the card (same design as the existing update card)

  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  };
  const groupName = () => (window.SosGroupBrand ? window.SosGroupBrand.name() : (GROUP && GROUP.name) || 'הקבוצה');

  function closeToast() {
    const t = document.getElementById(TOAST_ID);
    if (!t) return;
    t.classList.remove('pwa-update-toast--visible');
    setTimeout(() => t.remove(), 300);
  }

  function renderToast() {
    if (state.status !== 'behind' || !isOwner()) return closeToast();
    const later = read(LATER_KEY);
    if (later && later.behind === state.behind && Date.now() - later.at < LATER_MS) return;
    if (document.getElementById(TOAST_ID)) return;
    if (document.getElementById('pwa-update-toast') || document.getElementById('apk-update-toast')) {
      setTimeout(renderToast, 15000);
      return;
    }
    const toast = el('div', 'pwa-update-toast');
    toast.id = TOAST_ID;
    toast.dir = 'rtl';
    toast.setAttribute('role', 'dialog');
    toast.setAttribute('aria-label', 'עדכון גרסה לקבוצה');
    const logo = el('img', 'pwa-update-toast__logo');
    logo.src = window.SosGroupBrand ? window.SosGroupBrand.logo() : './icons/sos-logo-mobile.png';
    logo.alt = '';
    const content = el('div', 'pwa-update-toast__content');
    content.append(el('span', 'pwa-update-toast__title', 'גרסה חדשה של SOS'), el('span', 'pwa-update-toast__subtitle', 'אפשר לעדכן את ' + groupName() + '. זה אוטומטי ולוקח כמה דקות'));
    const actions = el('div', 'pwa-update-toast__actions');
    const no = el('button', 'pwa-update-toast__later', 'אח״כ');
    const yes = el('button', 'pwa-update-toast__now', 'עדכן את הקבוצה');
    no.type = yes.type = 'button';
    no.addEventListener('click', () => {
      write(LATER_KEY, { behind: state.behind, at: Date.now() });
      closeToast();
    });
    yes.addEventListener('click', start);
    actions.append(no, yes);
    toast.append(logo, content, actions);
    toast.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('pwa-update-toast--visible'), 100);
  }

  /** A small mark on "ניהול קבוצה", for whoever pressed "later". */
  function renderBadge() {
    const item = document.getElementById('sosGroupControlMenuItem');
    if (!item) return;
    let badge = item.querySelector('.sos-update-badge');
    if (state.status !== 'behind' || !isOwner()) {
      if (badge) badge.remove();
      return;
    }
    if (badge) return;
    badge = el('span', 'sos-update-badge', 'עדכון');
    badge.style.cssText = 'margin-inline-start:auto;background:#2d88ff;color:#fff;border-radius:999px;padding:1px 8px;font-size:.75rem;font-weight:700';
    item.appendChild(badge);
  }

  // ---------------------------------------------------------------- the dashboard

  /** Strip at the top of the dashboard while an update is waiting. */
  function decorate(host) {
    if (!host) return;
    let box = host.querySelector('#sosGapUpdate');
    if (state.status !== 'behind' || !isOwner()) {
      if (box) box.remove();
      return;
    }
    if (box) return;
    box = el('div');
    box.id = 'sosGapUpdate';
    box.style.cssText = 'background:#13233f;border:1px solid #2d5fa8;border-radius:12px;padding:12px 14px;margin:0 0 10px';
    box.appendChild(el('strong', '', 'יש גרסה חדשה של SOS'));
    if (state.news.length) {
      const list = el('ul');
      list.style.cssText = 'margin:8px 0;padding-inline-start:18px;line-height:1.5';
      state.news.forEach((x) => list.appendChild(el('li', '', x)));
      box.appendChild(list);
    }
    const note = el('p', '', 'השם, הלוגו, החברים והפוסטים של הקבוצה לא משתנים.');
    note.style.cssText = 'margin:6px 0 10px;opacity:.85';
    const go = el('button', 'gap-btn primary', 'עדכן את הקבוצה');
    go.type = 'button';
    go.addEventListener('click', start);
    box.append(note, go);
    host.prepend(box);
  }

  function statusText() {
    if (!GROUP || !GROUP.valid) return '';
    if (!target()) return 'אי אפשר לבדוק עדכונים מהכתובת הזו.';
    if (state.status === 'latest') return 'הקבוצה בגרסה האחרונה.';
    if (state.status === 'behind') return 'יש גרסה חדשה שמחכה לעדכון.';
    return state.at ? 'לא הצלחנו לבדוק כרגע. נסו שוב בעוד כמה דקות.' : 'עדיין לא נבדק.';
  }

  App.GroupUpdate = Object.freeze({
    check,
    start,
    decorate,
    statusText,
    state: () => state,
    target,
    enabled: () => !!(GROUP && GROUP.valid),
  });

  if (!GROUP || !GROUP.valid) return;

  /** Back from the updater: make sure this browser shows the new files, then clean the address. */
  function afterUpdate() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('updated')) return false;
    url.searchParams.delete('updated');
    try { localStorage.removeItem(LATER_KEY); localStorage.removeItem(CACHE_KEY); } catch (_e) {}
    const done = () => window.location.replace(url.pathname + url.search + url.hash);
    if (typeof App.refreshAppFiles === 'function') App.refreshAppFiles().then(done, done);
    else done();
    return true;
  }

  function tick() {
    if (document.visibilityState === 'visible') check().catch(() => null);
  }
  window.addEventListener('load', () => {
    if (afterUpdate()) return;
    setTimeout(tick, 8000);
    setInterval(tick, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', tick);
    // The menu item is created after login.
    setInterval(renderBadge, 5000);
  });
})(window);
