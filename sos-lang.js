/**
 * שפת הממשק: שייכת למשתמש ולא לקהילה. נטען ראשון בכל דף, לפני כל טקסט.
 *
 * עברית היא שפת הקוד. כשהמשתמש בעברית הקובץ הזה לא נוגע בדף. בשפה אחרת הוא טוען מילון (lang/<שפה>.js),
 * מחליף כל טקסט ממשק ברגע שהוא נכנס לדף (לפני הציור על המסך). רק המילים מתחלפות: סידור המסך, מיקום
 * הכפתורים והעיצוב זהים לעברית. דף שכולו טקסט לקריאה (פתיחת קהילה) מבקש היפוך כיוון בעצמו עם data-flip.
 * טקסט שכתבו אנשים (פוסטים, תגובות, הודעות) לא מתורגם כאן: ראו content-lang.js. הודעות SO-CALL לא מתורגמות בכלל.
 *
 * הבחירה: ידנית (נשמרת ועוברת בקישור לקהילות אחרות עם ?lang=), אחרת לפי שפת הדפדפן ואזור הזמן. אין איתור מיקום.
 */
(function initSosLang(root) {
  'use strict';

  const KEY = 'sos-ui-lang';
  const UI = ['he', 'en'];
  const RTL = ['he', 'ar', 'fa', 'yi', 'ur'];
  const VERSION = '20270101i';
  const doc = root.document;
  const nav = root.navigator || {};
  const HE = /[\u0590-\u05FF]/;

  const two = (v) => String(v || '').toLowerCase().replace(/^iw/, 'he').slice(0, 2);
  const stored = () => { try { return two(root.localStorage.getItem(KEY)); } catch (_e) { return ''; } };
  function save(v) {
    try { root.localStorage.setItem(KEY, v); } catch (_e) {}
  }

  /** A choice that came with the link from another community or from the home page. */
  (function takeFromLink() {
    try {
      const url = new URL(root.location.href);
      const v = two(url.searchParams.get('lang'));
      if (!url.searchParams.has('lang')) return;
      if (UI.indexOf(v) !== -1) save(v);
      url.searchParams.delete('lang');
      root.history.replaceState(root.history.state, '', url.pathname + url.search + url.hash);
    } catch (_e) {}
  })();

  function automatic() {
    const all = (nav.languages && nav.languages.length ? Array.from(nav.languages) : [nav.language]).map(two);
    if (all.indexOf('he') !== -1) return 'he';
    let zone = '';
    try { zone = root.Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_e) {}
    return /^(Asia\/(Jerusalem|Tel_Aviv)|Israel)$/.test(zone || '') ? 'he' : 'en';
  }

  const chosen = UI.indexOf(stored()) !== -1 ? stored() : '';
  /** A page that is written in one language, such as the English policy pages, says so itself. */
  const page = (doc && doc.currentScript && doc.currentScript.getAttribute('data-page')) || '';
  const lang = page || chosen || automatic();
  const flip = !!(doc && doc.currentScript && doc.currentScript.hasAttribute('data-flip')) && RTL.indexOf(lang) === -1;
  /** The language people's posts and comments are shown in: the same choice, or the language of the browser. */
  const content = chosen || (lang === 'he' ? 'he' : two((nav.languages && nav.languages[0]) || nav.language) || 'en');

  let entries = null; // Map: Hebrew -> translation
  let patterns = []; // [{ rx, out, first }]
  const memo = new Map();

  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** "{0} ימים" → a rule with a hole. In the translation {0} is the value and {0#day|days} chooses by the number, {0~} starts with a small letter. */
  function prepare(dict) {
    entries = new Map();
    patterns = [];
    Object.keys(dict).forEach((he) => {
      if (!/\{\d+\}/.test(he)) return void entries.set(he, dict[he]);
      const order = [];
      const rx = esc(he).replace(/\\\{(\d+)\\\}/g, (_m, n) => { order.push(n); return '([\\s\\S]*?)'; });
      patterns.push({ rx: new RegExp('^' + rx + '$'), order, out: dict[he], weight: he.replace(/\{\d+\}/g, '').length });
    });
    patterns.sort((a, b) => b.weight - a.weight);
  }

  function fill(p, m) {
    const val = {};
    p.order.forEach((n, i) => { val[n] = m[i + 1]; });
    return p.out
      .replace(/\{(\d+)#([^|}]*)\|([^}]*)\}/g, (_x, n, one, many) => (norm(val[n] || '') === '1' ? one : many))
      .replace(/\{(\d+)(~?)\}/g, (_x, n, low) => {
        const v = val[n] == null ? '' : val[n];
        const known = HE.test(v) ? lookup(norm(v)) : null;
        if (known == null) return v;
        const out = /^\s/.test(v) ? ' ' + known : known;
        return low ? out.charAt(0).toLowerCase() + out.slice(1) : out;
      });
  }

  function lookup(key) {
    if (entries.has(key)) return entries.get(key);
    if (memo.has(key)) return memo.get(key);
    let out = null;
    for (const p of patterns) {
      const m = p.rx.exec(key);
      if (m) { out = fill(p, m); break; }
    }
    if (memo.size > 3000) memo.clear();
    memo.set(key, out);
    return out;
  }

  /** Translates one interface text; an unknown text comes back as it is. */
  function t(text) {
    const s = String(text == null ? '' : text);
    if (!entries || !HE.test(s)) return s;
    const key = norm(s);
    let out = lookup(key);
    if (out == null) {
      // A few messages are joined from complete sentences.
      const parts = key.split(/(?<=[.!?…]) (?=\S)| · | \| /);
      if (parts.length > 1 && parts.every((x) => !HE.test(x) || lookup(x) != null)) {
        out = key.replace(/[^·|]+/g, (chunk) => chunk.split(/(?<=[.!?…]) (?=\S)/).map((x) => (HE.test(x) ? x.replace(norm(x), lookup(norm(x)) || norm(x)) : x)).join(' '));
      }
    }
    if (out == null) {
      // Lists and counters: "ניהול מנהלים, חסימה", "אחר (3)".
      const known = (p) => p.length > 1 && p.every((x) => !HE.test(x) || lookup(x) != null);
      const whole = key.split(/( • )/);
      const parts = known(whole) ? whole : key.split(/( • |, | \(\d+\)$)/);
      if (parts.length > 1 && parts.every((x) => !HE.test(x) || lookup(x) != null)) out = parts.map((x) => (HE.test(x) ? lookup(x) : x)).join('');
    }
    if (out == null) {
      if (api.missing.size < 500) api.missing.add(key);
      return s;
    }
    const lead = /^\s*/.exec(s)[0];
    const tail = /\s*$/.exec(s.slice(lead.length))[0];
    return lead + out + tail;
  }

  /**
   * CSS that was written for a right-to-left page, for a left-to-right one: a mirror image.
   * Rules that already run from left to right (a player bar, a key field) keep their inner order.
   */
  const KEEP = /progress|seek|timeline|scrub|waveform|voice-wave|__wave|trim|slider|equalizer/i;
  const swapWord = (s) => s.replace(/\b(left|right)\b/gi, (w) => (w.toLowerCase() === 'left' ? 'right' : 'left'));
  function four(value) {
    const imp = /\s*!important\s*$/.exec(value);
    const v = value.replace(/\s*!important\s*$/, '').trim();
    const parts = v.match(/(?:[^\s(]+\([^()]*(?:\([^()]*\)[^()]*)*\)|[^\s(]+)+/g) || [];
    if (parts.length !== 4) return value;
    return ' ' + [parts[0], parts[3], parts[2], parts[1]].join(' ') + (imp ? ' !important' : '');
  }
  function corners(value) {
    if (value.indexOf('/') !== -1) return value;
    const imp = /\s*!important\s*$/.exec(value);
    const p = value.replace(/\s*!important\s*$/, '').trim().match(/(?:[^\s(]+\([^()]*(?:\([^()]*\)[^()]*)*\)|[^\s(]+)+/g) || [];
    const end = imp ? ' !important' : '';
    if (p.length === 4) return ' ' + [p[1], p[0], p[3], p[2]].join(' ') + end;
    if (p.length === 3) return ' ' + [p[1], p[0], p[1], p[2]].join(' ') + end;
    if (p.length === 2) return ' ' + [p[1], p[0]].join(' ') + end;
    return value;
  }
  const negate = (n) => { const x = n.trim(); return /^-?0+(\.0+)?(px|%)?$/.test(x) ? x : /^-/.test(x) ? x.slice(1) : /^[\d.]/.test(x) ? '-' + x : 'calc(-1 * ' + x.replace(/^calc/, '') + ')'; };
  function declaration(prop, value, ltrRule, keep) {
    const p = prop.toLowerCase();
    if (p === 'direction') return [prop, value.replace(/\brtl\b/i, 'ltr')];
    if (p.indexOf('--') === 0) return [prop, value];
    if (keep && /^(left|right|margin-(left|right)|transform|transform-origin|border-(left|right).*)$/.test(p)) return [prop, value];
    if (p === 'text-align') return [prop, ltrRule ? value : swapWord(value)];
    if (/^(float|clear|transition|transition-property|will-change)$/.test(p)) return [prop, swapWord(value)];
    if (/^padding-(left|right)$/.test(p) && ltrRule) return [prop, value];
    if (/(^|-)(left|right)(-|$)/.test(p)) return [swapWord(prop), value];
    if (/^(margin|padding|inset|border-width|border-style|border-color|scroll-margin|scroll-padding)$/.test(p)) return [prop, ltrRule && p === 'padding' ? value : four(value)];
    if (p === 'border-radius' || p === '-webkit-border-radius') return [prop, corners(value)];
    if (/^(transform-origin|-webkit-transform-origin|object-position|background-position|perspective-origin)$/.test(p) || p === 'background-position-x') {
      return [prop, swapWord(value).replace(/^(\s*)(\d+(?:\.\d+)?)%/, (_m, sp, n) => sp + (100 - Number(n)) + '%')];
    }
    if (p === 'background' && /\b(left|right)\b/.test(value) && value.indexOf('gradient') === -1) return [prop, swapWord(value)];
    if (/^(transform|-webkit-transform)$/.test(p)) {
      return [prop, value
        .replace(/translateX\(((?:[^()]|\([^()]*\))*)\)/g, (_m, n) => 'translateX(' + negate(n) + ')')
        .replace(/translate\(((?:[^(),]|\([^()]*\))*)(,|\))/g, (_m, n, e) => 'translate(' + negate(n) + e)
        .replace(/translate3d\(((?:[^(),]|\([^()]*\))*),/g, (_m, n) => 'translate3d(' + negate(n) + ',')];
    }
    return [prop, value];
  }
  function mirrorBlock(body, selector) {
    const ltrRule = /(^|[;\s{])direction\s*:\s*ltr/i.test(body);
    const keep = KEEP.test(selector || '') && !/(^|[;\s])right\s*:\s*0/i.test(body);
    // Both ways of placing in one rule: the physical one is mirrored, and the logical one would undo it.
    const src = /inset-inline/.test(body) && /(^|[;\s])left\s*:/.test(body) && /(^|[;\s])right\s*:/.test(body) ? body.replace(/inset-inline[-\w]*\s*:[^;}]*;?/g, '') : body;
    return src.replace(/(^|[;{\s]|\*\/)([-\w]+)(\s*:)((?:[^;"'(]|"[^"]*"|'[^']*'|\((?:[^()"']|"[^"]*"|'[^']*'|\([^()]*\))*\))+)/g, (m, pre, prop, colon, value) => {
      const r = declaration(prop, value, ltrRule, keep);
      return pre + r[0] + colon + r[1];
    });
  }
  function mirrorCss(css) {
    if (!/left|right|rtl|margin|padding|inset|radius|translate/i.test(css)) return css;
    return String(css).replace(/([^{}]*)\{([^{}]*)\}/g, (_m, sel, body) => sel + '{' + mirrorBlock(body, sel) + '}');
  }

  const api = {
    lang,
    content,
    chosen,
    rtl: RTL.indexOf(lang) !== -1,
    languages: UI,
    missing: new Set(),
    t,
    mirrorCss,
    /** Switches the interface. The page is loaded again so every text is drawn once, in one language. */
    set(next) {
      if (UI.indexOf(next) === -1) return;
      save(next);
      tellWorker(next);
      root.location.reload();
    },
    /** Adds the manual choice to a link that leaves to another SOS site, which has its own storage. */
    carry(href) {
      if (!chosen) return href;
      try {
        const url = new URL(href, root.location.href);
        url.searchParams.set('lang', chosen);
        return url.href;
      } catch (_e) {
        return href;
      }
    },
  };
  root.SosLang = api;
  if (!doc) return;

  /** Notifications arrive when no page is open, so the service worker keeps the language too. */
  function tellWorker(v) {
    try {
      if (root.caches && /^https:|^http:\/\/(localhost|127\.)/.test(root.location.href)) root.caches.open('sos-lang').then((c) => c.put('/__sos-lang', new Response(v))).catch(() => {});
    } catch (_e) {}
  }
  if (!page) tellWorker(lang);

  const html = doc.documentElement;
  html.lang = lang;

  // A link to another community takes the choice along.
  doc.addEventListener('click', (ev) => {
    const a = ev.target && ev.target.closest && ev.target.closest('a[href]');
    if (!a || !chosen || a.origin === root.location.origin || !/^https?:$/.test(a.protocol)) return;
    const D = root.NostrApp && root.NostrApp.GroupDirectory;
    const known = /(^|\.)sos010\.com$/.test(a.hostname) || (D && D.groups().some((g) => { try { return new URL(g.url).origin === a.origin; } catch (_e) { return false; } }));
    if (known && !a.pathname.match(/\.(js|png|jpg|apk)$/)) a.href = api.carry(a.href);
  }, true);

  const NAMES = { he: 'עברית', en: 'English' };
  /** Any element with data-lang-switch becomes the button that changes the language. */
  function wireSwitch(btn) {
    const next = UI[(UI.indexOf(lang) + 1) % UI.length];
    btn.lang = next;
    (btn.querySelector('span') || btn).textContent = NAMES[next];
    btn.addEventListener('click', (ev) => { ev.preventDefault(); api.set(next); });
  }
  doc.addEventListener('DOMContentLoaded', () => {
    const menu = doc.getElementById('topBarProfileMenu');
    const out = doc.getElementById('topBarProfileKey');
    if (menu && out && !menu.querySelector('[data-lang-switch]')) {
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'top-bar__dropdown-item';
      item.setAttribute('data-lang-switch', '');
      item.innerHTML = '<i class="fa-solid fa-globe"></i><span></span>';
      const line = out.previousElementSibling;
      menu.insertBefore(item, line && /sep/.test(line.className) ? line : out);
    }
    doc.querySelectorAll('[data-lang-switch]').forEach(wireSwitch);
  });

  if (lang === 'he') return;

  // ---------------------------------------------------------------- a language other than Hebrew

  if (flip) html.dir = 'ltr';
  html.classList.add('sos-lang-' + lang);
  root.SosLangDict = function (dict) { prepare(dict); };
  if (flip) {
    const turn = doc.createElement('style');
    turn.setAttribute('data-ltr', '1');
    turn.textContent = ['fa-arrow-right', 'fa-arrow-left', 'fa-arrow-right-long', 'fa-arrow-left-long', 'fa-chevron-right', 'fa-chevron-left', 'fa-angle-right', 'fa-angle-left'].map((c) => '.' + c).join(',') + '{transform:scaleX(-1)}';
    (doc.head || html).appendChild(turn);
  }
  // Written while the page is still being read, so the dictionary is ready before the first text.
  if (doc.readyState === 'loading') doc.write('<script src="./lang/' + lang + '.js?v=' + VERSION + '"><\/script>');

  /** Written by people: left alone here. */
  const PEOPLE = '.chat-message__text,.videos-comment-text,.feed-comment__text,.feed-post__content,.videos-feed__content,.videos-text-content,.videos-feed__caption-line,.live-studio__chat-body>span,.videos-p2p-live-chat-bubble>span,.chat-contact__last-message,.explore-card__text,[data-user-text],textarea,[contenteditable="true"]';
  /** A line that the program itself wrote into a chat, such as a missed call. */
  const SYSTEM_LINE = /^(\u{1F4DE}|\u{1F4F9}|\u{1F3A4}|\u{1F4F7}|\u{1F3A5}|\u{1F4CE}|\u{1F3B5})/u;
  /** Sent by the program in someone's name when a first contact is made. */
  const PROGRAM_LINES = ['רוצה לשלוח לך הודעה. אפשר לענות לי כאן.', 'אישרתי. אפשר לכתוב לי.'];
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'aria-description', 'data-tooltip', 'data-title', 'data-label', 'label'];
  const NUMBER_FIRST = /^\d[\d:.,/ ]*\s?[A-Za-z]/;

  // ---- the page keeps the direction of the Hebrew one, so a sentence has to say that it runs from left to right.
  const rtlPage = !flip && !api.rtl;
  const SENTENCE = /^(A|B|STRONG|EM|I|U|SMALL|CODE|BR|SPAN|BDI|LABEL|TIME)$/;
  const PLAIN = /^[A-Za-z][^\u0590-\u05FF]*[A-Za-z0-9]$/;
  let waiting = new Set();
  function order(node) { if (rtlPage) waiting.add(node); }
  /** Reads everything first and writes after it, so the browser calculates the page once. */
  function settle() {
    if (parsing || !waiting.size) return;
    const list = waiting;
    waiting = new Set();
    const plan = new Map();
    const isolate = [];
    list.forEach((node) => {
      let box = node.parentElement;
      if (!box || !box.isConnected || !box.style || box.nodeName === 'OPTION') return;
      let cs = root.getComputedStyle(box);
      while (/^(inline|contents)$/.test(cs.display) && box.parentElement) { box = box.parentElement; cs = root.getComputedStyle(box); }
      if (cs.direction !== 'rtl') return;
      if (!plan.has(box)) {
        const words = /^(block|inline-block|table-cell)$/.test(cs.display) && Array.from(box.children).every((c) => SENTENCE.test(c.nodeName) && c.textContent.trim() + (c.nodeName === 'BR' ? '1' : '') !== '' && root.getComputedStyle(c).display === 'inline');
        const even = cs.paddingLeft === cs.paddingRight && cs.marginLeft === cs.marginRight && cs.borderLeftWidth === cs.borderRightWidth && !/absolute|fixed/.test(cs.position);
        plan.set(box, words ? { mode: even ? 'ltr' : 'auto', right: /^(start|-webkit-auto|auto)$/.test(cs.textAlign) } : null);
      }
      if (!plan.get(box) && !PLAIN.test(node.data.trim())) isolate.push(node);
    });
    plan.forEach((p, box) => { if (p) box.setAttribute('data-words', p.mode + (p.right ? ' right' : '')); });
    isolate.forEach((node) => {
      const v = node.data;
      if (v.indexOf('\u2066') !== -1) return;
      const s = v.trim();
      node.data = v.replace(s, () => '\u2066' + s + '\u2069');
    });
  }
  if (rtlPage) {
    const css = doc.createElement('style');
    css.textContent = '[data-words^="ltr"]{direction:ltr!important}[data-words^="auto"]{unicode-bidi:plaintext}:where([data-words$="right"]){text-align:right}'
      + 'input::placeholder,textarea::placeholder{unicode-bidi:plaintext;text-align:right}'
      // What people wrote keeps its place, and an English sentence ends on its own side.
      + '.videos-feed__content,.videos-comment-text,.feed-comment__text,.feed-post__content,.explore-card__text,.chat-message__text{unicode-bidi:plaintext}:where(.videos-feed__content,.videos-comment-text,.feed-comment__text,.feed-post__content,.explore-card__text,.chat-message__text){text-align:right}'
      // The buttons of the bottom bar are as wide as with the Hebrew words, so each stays in its place.
      + '@media (max-width:768px){'
        + [['[data-nav="videos"]', 44], ['#notificationsToggle', 58.4], ['#messagesToggle', 49.8], ['[data-nav="profile"]', 73.5]].map((x) => 'body .primary-nav>.nav-item' + x[0] + '{width:' + x[1] + 'px!important;min-width:0!important;flex:none!important}').join('')
        + '.primary-nav>.nav-item>span:not(.nav-item__badge){white-space:nowrap}}'
      + ':root{--sos-t-cancel:"Cancel";--sos-t-attach:"Attach file";--sos-t-loading:"Loading...";--sos-t-checking:"Checking the content…"}';
    (doc.head || html).appendChild(css);
  }
  const BACK = { '→': '←', '←': '→' };
  let parsing = true;

  function text(node) {
    const v = node.data;
    if (!v || !entries) return;
    const p = node.parentElement;
    if (!p) return;
    const tag = p.nodeName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
    if (!HE.test(v)) {
      const k = v.trim();
      if (flip && BACK[k] && p.closest('button,a')) { if (!p.__sosArrow) { p.__sosArrow = 1; node.data = v.replace(k, BACK[k]); } }
      else if (NUMBER_FIRST.test(k) && !p.closest(PEOPLE)) order(node);
      return;
    }
    if (p.closest('[data-lang-switch]')) return;
    if (p.closest(PEOPLE) && !p.closest('button') && !SYSTEM_LINE.test(v.trim())) {
      // The last line of a chat in the list is either a message or a remark of the program ("no messages yet").
      const k = norm(v);
      if (PROGRAM_LINES.indexOf(k) === -1 && (!p.closest('.chat-contact__last-message,.videos-text-content') || k.split(' ').length < 3 || !entries.has(k))) return;
    }
    if (v.trim() === 'על' && /initials/.test(p.className)) { node.data = 'N'; return; }
    const out = t(v);
    if (out !== v) { node.data = out; order(node); }
  }

  function attributes(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && HE.test(v)) {
        const out = t(v);
        if (out !== v) el.setAttribute(a, out);
      }
    }
    if (flip && el.getAttribute('dir') === 'rtl' && !el.closest(PEOPLE)) el.setAttribute('dir', 'ltr');
    if ((el.type === 'button' || el.type === 'submit') && el.nodeName === 'INPUT' && HE.test(el.value)) el.value = t(el.value);
  }

  const LOCAL_CSS = /^(?:\.\/)?((?:[\w-]+\/)*[\w-]+)\.css(\?.*)?$/;
  function element(el) {
    const name = el.nodeName;
    if (name === 'LINK') {
      const href = el.getAttribute('href') || '';
      const m = el.rel === 'stylesheet' && LOCAL_CSS.exec(href);
      if (m && flip && m[1].indexOf('styles/ltr/') !== 0) el.setAttribute('href', './styles/ltr/' + m[1].replace(/\//g, '__') + '.css' + (m[2] || ''));
      return;
    }
    if (name === 'STYLE') {
      if (flip && !el.__sosLtr && el.textContent && !el.hasAttribute('data-ltr')) {
        el.__sosLtr = 1;
        const css = mirrorCss(el.textContent);
        if (css !== el.textContent) el.textContent = css;
      }
      return;
    }
    if (el.hasAttributes()) {
      attributes(el);
      const st = flip && el.getAttribute('style');
      if (st && !el.closest(PEOPLE)) {
        if (parsing) {
          const out = mirrorBlock(st, '');
          if (out !== st) el.setAttribute('style', out);
        } else if (/direction\s*:\s*rtl|text-align\s*:\s*right/i.test(st)) {
          el.setAttribute('style', st.replace(/(direction\s*:\s*)rtl/gi, '$1ltr').replace(/(text-align\s*:\s*)right/gi, '$1left'));
        }
      }
    }
  }

  function walk(node) {
    if (node.nodeType === 3) return text(node);
    if (node.nodeType !== 1) return undefined;
    element(node);
    const w = doc.createTreeWalker(node, 5);
    const list = [];
    while (w.nextNode()) list.push(w.currentNode);
    list.forEach((n) => (n.nodeType === 3 ? text(n) : element(n)));
    return undefined;
  }

  new MutationObserver((rows) => {
    for (const r of rows) {
      if (r.type === 'childList') {
        // Text that is added to an existing <style>.
        if (r.target.nodeName === 'STYLE') { element(r.target); continue; }
        r.addedNodes.forEach(walk);
      } else if (r.type === 'characterData') text(r.target);
      else if (HE.test(r.target.getAttribute(r.attributeName) || '') || r.attributeName === 'dir') attributes(r.target);
    }
    settle();
  }).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat('dir') });

  function sweep() {
    walk(html);
    doc.title = t(doc.title);
    parsing = false;
    settle();
  }
  doc.addEventListener('DOMContentLoaded', () => { sweep(); });

  // Browser dialogs, system notifications and dates do not pass through the page.
  ['alert', 'confirm', 'prompt'].forEach((k) => {
    const real = root[k];
    if (typeof real === 'function') root[k] = function (msg, def) { return arguments.length > 1 ? real.call(root, t(msg), def) : real.call(root, t(msg)); };
  });
  if (typeof nav.share === 'function') {
    const real = nav.share.bind(nav);
    try { nav.share = (d) => real(Object.assign({}, d, d && d.title ? { title: t(d.title) } : {}, d && d.text ? { text: t(d.text) } : {})); } catch (_e) {}
  }
  const forNotice = (o) => Object.assign({}, o, o && o.body ? { body: t(o.body) } : {}, { dir: api.rtl ? 'rtl' : 'ltr', lang }, o && o.actions ? { actions: o.actions.map((a) => Object.assign({}, a, { title: t(a.title) })) } : {});
  try {
    const proto = root.ServiceWorkerRegistration && root.ServiceWorkerRegistration.prototype;
    if (proto && proto.showNotification) {
      const real = proto.showNotification;
      proto.showNotification = function (title, o) { return real.call(this, t(title), forNotice(o)); };
    }
    if (root.Notification) {
      root.Notification = new Proxy(root.Notification, { construct: (N, args) => new N(t(args[0]), forNotice(args[1])) });
    }
  } catch (_e) {}
  const locale = two(nav.language) === lang ? nav.language : 'en-GB';
  const loc = (l) => (typeof l === 'string' && two(l) === 'he' ? locale : l);
  ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].forEach((k) => {
    const real = Date.prototype[k];
    Date.prototype[k] = function (l, o) { return real.call(this, loc(l), o); };
  });
  const realNum = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function (l, o) { return realNum.call(this, loc(l), o); };
  try {
    root.Intl.DateTimeFormat = new Proxy(root.Intl.DateTimeFormat, {
      construct: (D, a) => new D(loc(a[0]), a[1]),
      apply: (D, _t, a) => D(loc(a[0]), a[1]),
    });
    if (root.Intl.RelativeTimeFormat) root.Intl.RelativeTimeFormat = new Proxy(root.Intl.RelativeTimeFormat, { construct: (D, a) => new D(loc(a[0]), a[1]) });
  } catch (_e) {}
})(typeof window !== 'undefined' ? window : globalThis);
