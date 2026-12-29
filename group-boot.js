/*
 * SOS — הגדרות הקבוצה והמיתוג שלה. נטען מיד אחרי group-config.js ולפני כל קוד אחר.
 * הגדרה פגומה לא נופלת בשקט ל-SOS010: הקבוצה מקבלת תג חסום ומוצגת הודעה.
 *
 * המיתוג (שם ולוגו) מגיע משני מקורות: מה שנבחר בפתיחת הקבוצה, ומעליו מה שהמנהל שמר
 * בלוח הבקרה (הגדרות חתומות שמגיעות מהרשת).
 *
 * הכיכר (הקהילה הראשית) מקבלת כאן שם ולוגו לתצוגה בלבד: SOS_GROUP נשאר null, וכל קוד שמזהה
 * לפיו את הקהילה הראשית (כתובת, הרשאות, PIN, פתיחת קהילות) עובד בדיוק כמו קודם.
 */
(function initSosGroup(root) {
  'use strict';

  const raw = root.SOS_GROUP;
  const square = !raw;
  if (square) {
    root.SOS_GROUP = null;
    if (typeof root.document === 'undefined' || !/\/(videos|profile|profile-viewer)(\.html)?$/.test(root.location.pathname)) return;
  }

  const cleanName = (v) => String(v || '').replace(/[<>"'`\\]/g, '').trim().slice(0, 40);
  const given = raw || { name: 'הכיכר', networkTag: 'israel-network' };
  const tag = String(given.networkTag || '').trim();
  const admin = String(given.adminPubkey || '').trim().toLowerCase();
  const name = cleanName(given.name);
  const url = String(given.admissionUrl || '').trim();
  const logo = square ? './icons/square-logo.png' : /^\.\/group-logo\.(png|webp)$/.test(String(given.logo || '')) ? String(given.logo) : '';
  const about = String(given.about || '').replace(/[<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const category = /^[a-z]{2,20}$/.test(String(given.category || '')) ? String(given.category) : '';
  const repo = /^[\w-]{1,39}\/[\w.-]{1,100}$/.test(String(given.repo || '')) ? String(given.repo) : '';
  const valid =
    /^sos-[a-z0-9-]{4,48}$/.test(tag) &&
    /^[0-9a-f]{64}$/.test(admin) &&
    !!name &&
    (url === '' || /^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i.test(url));

  if (!square) root.SOS_GROUP = Object.freeze({
    valid,
    networkTag: valid ? tag : 'sos-invalid-group-config',
    name: valid ? name : 'הגדרת קהילה שגויה',
    adminPubkey: valid ? admin : '0'.repeat(64),
    admissionUrl: valid ? url : '',
    logo: valid ? logo : '',
    repo: valid ? repo : '',
    about: valid ? about : '',
    category: valid ? category : '',
  });

  if (typeof root.document === 'undefined') return;
  const doc = root.document;

  if (!square && !valid) {
    doc.addEventListener('DOMContentLoaded', () => {
      const box = doc.createElement('div');
      box.textContent = 'קובץ הגדרות הקהילה (group-config.js) שגוי. צרו אותו מחדש בעמוד open-group.html.';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;background:#111;color:#fff;font:18px system-ui;text-align:center;direction:rtl';
      doc.body.appendChild(box);
    });
    return;
  }

  // ---------------------------------------------------------------- brand
  const CACHE_KEY = 'sos_group_brand_v1_' + tag;
  const IMG = 'icons/sos-logo';
  /** SO CALL is one shared chat: its name and logo are the same in every group. */
  /** In הכיכר the installed app and its windows also stay SOS010: that is the platform's app. */
  const WIDE = './icons/square-logo-desktop.webp';
  const SOCALL = '.chat-panel' + (square ? ',[class*="pwa"],.ppm-logo' : '');

  function safeLogo(ref) {
    const s = String(ref || '');
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s)) return s;
    if (/^https:\/\/[^\s"'<>()\\`]{1,500}$/.test(s)) return s;
    return '';
  }

  /** What the admin saved in the dashboard wins; without it, what was chosen when the group was opened. */
  function resolve(saved) {
    const s = saved || {};
    const own = cleanName(s.name);
    return { name: own && own !== 'SOS' && own !== tag ? own : name, logo: safeLogo(s.logo) || logo };
  }

  let brand = resolve();
  if (!square) try {
    brand = resolve(JSON.parse(root.localStorage.getItem(CACHE_KEY) || 'null'));
  } catch (_e) {}

  /** A group without a logo gets its first letter, never the SOS logo. */
  function monogram() {
    const letter = (Array.from(brand.name)[0] || '•').toUpperCase().replace(/[&<>]/g, '');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#2d88ff"/><stop offset="1" stop-color="#7a4dff"/></linearGradient></defs>' +
      '<rect width="128" height="128" rx="30" fill="url(#g)"/><text x="64" y="67" fill="#fff" font-family="Rubik,Assistant,Arial,sans-serif" font-size="70" font-weight="700" text-anchor="middle" dominant-baseline="middle">' + letter + '</text></svg>'
    );
  }

  /** The name in the language of the user: only הכיכר has one, other names are never translated. */
  const shown = () => (square && root.SosLang ? root.SosLang.t(brand.name) : brand.name);

  function el(tagName, className, text) {
    const n = doc.createElement(tagName);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  /** "BY SOS": the group runs on the open SOS code. */
  function bySos(link) {
    const n = el(link ? 'a' : 'span', 'sgb-by');
    if (link) {
      n.href = 'https://sos010.com';
      n.target = '_blank';
      n.rel = 'noopener';
      n.title = 'הקהילה פועלת על הפלטפורמה של SOS';
    }
    n.setAttribute('aria-label', 'by SOS');
    n.appendChild(el('span', 'sgb-by__by', 'BY'));
    const mark = el('span', 'sgb-by__sos');
    ['s1', 'o', 's2'].forEach((c, i) => mark.appendChild(el('span', 'sgb-by__' + c, 'SOS'[i])));
    n.appendChild(mark);
    return n;
  }

  function logoImg(className) {
    const img = el('img', className);
    img.src = brand.logo || monogram();
    img.alt = '';
    img.dataset.sosBrand = 'logo';
    return img;
  }

  /** Logo, group name and "BY SOS", for the loading screen and the empty feed. */
  function lockup(withLogo) {
    const box = el('span', 'sgb-lockup');
    if (withLogo !== false) box.appendChild(logoImg('sgb-lockup__logo'));
    const len = Array.from(brand.name).length;
    const title = el('span', 'sgb-lockup__name sgb-lockup__name--' + (len <= 9 ? 'l' : len <= 18 ? 'm' : 's'), shown());
    title.dir = 'auto';
    box.appendChild(title);
    box.appendChild(bySos(false));
    return box;
  }

  function apply(scope) {
    const at = scope || doc;
    at.querySelectorAll('img[src*="' + IMG + '"], img[data-sos-brand="logo"]').forEach((img) => {
      if (img.closest(SOCALL)) return;
      const src = brand.logo || monogram();
      if (img.getAttribute('src') !== src) img.src = src;
      if (img.alt !== '') img.alt = brand.name;
      img.dataset.sosBrand = 'logo';
    });
    at.querySelectorAll('source[srcset*="' + IMG + '"], source[data-sos-brand="logo"]').forEach((s) => {
      s.srcset = brand.logo || monogram();
      s.dataset.sosBrand = 'logo';
    });
    at.querySelectorAll('.sos-loadnug__logo').forEach((n) => {
      n.textContent = '';
      n.dataset.sosBrand = 'lockup';
      n.setAttribute('aria-label', shown() + ' by SOS');
      n.appendChild(lockup());
    });
    at.querySelectorAll('.primary-nav__desktop-logo').forEach((n) => {
      n.textContent = '';
      n.dataset.sosBrand = 'nav';
      n.setAttribute('aria-label', shown() + ' by SOS');
      if (square) {
        const wide = el('img', 'sgb-nav__wide');
        wide.src = WIDE;
        wide.alt = '';
        n.appendChild(wide);
      } else if (brand.logo) n.appendChild(logoImg('sgb-nav__logo'));
      else {
        const t = el('span', 'sgb-nav__name', brand.name);
        t.dir = 'auto';
        n.appendChild(t);
      }
      n.appendChild(bySos(true));
    });
    if (square) at.querySelectorAll('h2').forEach((n) => {
      if (/^(התחברות ל־|Log ?in to |Sign in to )SOS010$/i.test(n.textContent.trim())) n.textContent = n.textContent.replace('SOS010', shown());
    });
    if (at === doc) {
      doc.title = shown() + ' · by SOS';
      doc.querySelectorAll('link[rel~="icon"]').forEach((l) => {
        l.removeAttribute('type');
        l.removeAttribute('sizes');
        l.href = brand.logo || monogram();
      });
    }
  }

  /** Takes the name and logo from the verified, signed group settings. */
  function sync() {
    if (square) return;
    const App = root.NostrApp || {};
    const store = App.GroupControlState || root.SosGroupControlState;
    if (!store || typeof store.getGroupSettings !== 'function') return;
    let s = null;
    try {
      s = store.getGroupSettings(tag);
    } catch (_e) {}
    if (!s) return;
    const saved = { name: s.displayName, logo: s.logoRef };
    const next = resolve(saved);
    try {
      root.localStorage.setItem(CACHE_KEY, JSON.stringify(saved));
    } catch (_e) {}
    if (next.name === brand.name && next.logo === brand.logo) return;
    brand = next;
    apply();
  }

  root.SosGroupBrand = Object.freeze({
    apply,
    sync,
    lockup,
    bySos,
    name: () => brand.name,
    logo: () => brand.logo || monogram(),
  });

  // The SOS name and logo must not flash before the group's own brand is in place.
  doc.documentElement.classList.add('sos-group');
  const css = el('style');
  css.id = 'sosGroupBrandCss';
  css.textContent = [
    SOCALL.split(',').map((s) => '.sos-group ' + s + ' img[src*="' + IMG + '"],.sos-group img' + s + '[src*="' + IMG + '"]').join(',') + '{visibility:inherit!important}',
    '.sos-group img[src*="' + IMG + '"],.sos-group .sos-loadnug__logo:not([data-sos-brand]),.sos-group .primary-nav__desktop-logo:not([data-sos-brand])>*{visibility:hidden}',
    '.sgb-by{display:inline-flex;align-items:center;gap:.5em;direction:ltr;font:700 13px/1 Orbitron,Assistant,Rubik,system-ui,sans-serif;letter-spacing:.16em;color:#aeb9cc;text-decoration:none;filter:none;text-shadow:none;white-space:nowrap}',
    '.sgb-by__sos{display:inline-flex;font-weight:900;font-size:1.25em;letter-spacing:.06em}',
    '.sgb-by__s1{color:#51a6ff}.sgb-by__o{color:#54f9c4}.sgb-by__s2{color:#ff4969}',
    'a.sgb-by:hover,a.sgb-by:focus-visible{color:#fff}',
    '.sos-group .sos-loadnug__logo{filter:none!important;letter-spacing:normal!important;display:block!important;width:100%;margin-bottom:clamp(8px,2.4vh,20px)}',
    '.sgb-lockup{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center;direction:ltr}',
    '.sgb-lockup__logo{width:clamp(84px,24vw,112px);height:clamp(84px,24vw,112px);object-fit:contain;border-radius:24px;filter:drop-shadow(0 10px 30px rgba(45,136,255,.35))}',
    '.sgb-lockup__name{max-width:min(92vw,620px);font-family:Assistant,Rubik,Heebo,system-ui,sans-serif;font-weight:800;line-height:1.08;letter-spacing:-.01em;color:#fff;text-shadow:0 4px 28px rgba(0,0,0,.6);text-wrap:balance;overflow-wrap:anywhere}',
    '.sgb-lockup__name--l{font-size:clamp(2.6rem,12vw,4.2rem)}.sgb-lockup__name--m{font-size:clamp(2rem,8.6vw,3rem)}.sgb-lockup__name--s{font-size:clamp(1.5rem,6.4vw,2.2rem)}',
    '.sgb-lockup .sgb-by{font-size:15px}',
    // Desktop side menu: the same area as the SOS010 logo (502x282, edge to edge), whatever shape the group's logo has.
    'body:has(.videos-feed) .primary-nav__desktop-logo[data-sos-brand="nav"]{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;aspect-ratio:502/282;box-sizing:border-box;padding:7px 10px;overflow:hidden;background:radial-gradient(120% 90% at 50% 20%,#101a30 0,#05070c 70%)}',
    '.sgb-nav__logo{flex:1 1 0;min-height:0;max-width:100%;object-fit:contain;border-radius:12px}',
    '.sgb-nav__name{display:flex;flex:1 1 0;min-height:0;align-items:center;font:800 24px/1.12 Assistant,Rubik,system-ui,sans-serif;color:#fff;text-align:center;text-wrap:balance;overflow-wrap:anywhere;overflow:hidden}',
    '.primary-nav__desktop-logo .sgb-by{flex:0 0 auto;font-size:11px}',
    '.sos-group .top-bar__logo-img{border-radius:10px}',
    // The wide logo of הכיכר fills the logo area of the side menu; BY SOS stands on its dark lower edge.
    '.sgb-nav__wide{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.sgb-nav__wide+.sgb-by{position:absolute;bottom:7px;left:0;right:0;justify-content:center}',
    square ? 'html.sos-group body:has(.videos-feed) .top-bar .app-logo img.top-bar__logo-img{object-fit:contain!important;border-radius:0!important}' : '',
    '@media (max-height:720px){.sgb-lockup{gap:8px}.sgb-lockup__logo{width:60px;height:60px;border-radius:16px}.sgb-lockup__name--l{font-size:2.2rem}.sgb-lockup__name--m{font-size:1.7rem}.sgb-lockup__name--s{font-size:1.35rem}}',
  ].join('\n');
  (doc.head || doc.documentElement).appendChild(css);

  doc.addEventListener('DOMContentLoaded', () => {
    apply();
    sync();
    // Cards and dialogs that open later (install, update) are added directly to the page.
    new MutationObserver((rows) => {
      rows.forEach((r) => r.addedNodes.forEach((n) => { if (n.nodeType === 1) apply(n); }));
    }).observe(doc.body, { childList: true });
  });
  root.addEventListener('load', () => {
    apply();
    sync();
  });
  root.addEventListener('sos-first-group-state-changed', sync);
  // The same admin may have the site open in another tab.
  root.addEventListener('storage', (e) => {
    if (square || e.key !== CACHE_KEY) return;
    try {
      brand = resolve(JSON.parse(e.newValue || 'null'));
      apply();
    } catch (_e) {}
  });
})(globalThis);
