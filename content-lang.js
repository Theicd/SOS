/**
 * פוסטים ותגובות בשפה של מי שקורא: כל אחד כותב בשפה שלו, והאחרים קוראים בשלהם.
 * מתרגם רק טקסט ציבורי שנמצא על המסך, פעם אחת, ושומר אצל המשתמש. הודעות SO-CALL לא עוברות כאן אף פעם.
 * התרגום נעשה בשירות התרגום שכבר משמש לכתוביות. אם הוא לא עונה, נשאר הטקסט המקורי.
 */
(function initContentLang(window) {
  'use strict';

  const doc = window.document;
  const target = (window.SosLang && window.SosLang.content) || 'he';
  const TEXTS = '.videos-feed__content,.videos-comment-text,.feed-comment__text,.feed-post__content,.videos-text-content,.notifications-item__snippet,.live-studio__chat-body>span,.videos-p2p-live-chat-bubble>span,.explore-card__text,[data-user-text]';
  const STORE = 'sos_text_lang_v1:' + target;
  const KEEP = 400;
  const MAX = 1800;
  const AT_ONCE = 3;
  const REST_MS = 5 * 60000;
  const RTL = /^(he|ar|fa|yi|ur)$/;

  const SCRIPTS = [
    ['hebrew', /[\u05D0-\u05EA]/g], ['arabic', /[\u0620-\u064A\u0671-\u06D3]/g], ['cyrillic', /[\u0400-\u04FF]/g], ['greek', /[\u0370-\u03FF]/g],
    ['deva', /[\u0900-\u097F]/g], ['thai', /[\u0E00-\u0E7F]/g], ['kana', /[\u3040-\u30FF]/g], ['hangul', /[\uAC00-\uD7AF]/g], ['han', /[\u4E00-\u9FFF]/g], ['latin', /[A-Za-z\u00C0-\u024F]/g],
  ];
  const OWN = { he: 'hebrew', yi: 'hebrew', ar: 'arabic', fa: 'arabic', ur: 'arabic', ru: 'cyrillic', uk: 'cyrillic', el: 'greek', hi: 'deva', th: 'thai', ja: 'kana', ko: 'hangul', zh: 'han' }[target] || 'latin';
  /** Everyday words, to tell apart languages that share the Latin letters. */
  const COMMON = {
    en: 'the and you for are is this that with was have not your what so just it to of in on my we be great love nice',
    de: 'der die das und ist nicht ich du wir ein eine mit auf für sehr auch von zu den', fr: 'le la les et est je tu nous un une avec pour pas très que des du dans sur',
    es: 'el la los las y es que un una con para muy no por en de se lo mi', pt: 'o a os as e é que um uma com para muito não por em de se do da', it: 'il la le e è che un una con per molto non di in si ho',
    nl: 'de het een en is niet ik je wij met voor heel ook van dat', pl: 'i jest nie to na się z w że jak bardzo ale', tr: 've bir bu çok için ile da de ne ben sen',
  };

  /** Links, tags and names are not a reason to translate. */
  const plain = (s) => String(s || '').replace(/https?:\/\/\S+/g, ' ').replace(/[#@][^\s#@]+/g, ' ').replace(/\s+/g, ' ').trim();

  function needed(text) {
    const s = plain(text);
    if (s.length < 2) return false;
    let best = '';
    let most = 0;
    SCRIPTS.forEach(([name, rx]) => {
      const n = (s.match(rx) || []).length;
      if (n > most) { most = n; best = name; }
    });
    if (most < 2) return false;
    if (best === 'han' && OWN === 'kana') return false;
    if (best !== OWN) return best !== 'latin' || s.split(' ').length > 1 || s.length > 7;
    if (OWN !== 'latin') return false;
    const words = s.toLowerCase().match(/[a-z\u00c0-\u024f’']+/g) || [];
    if (words.length < 2) return false;
    const score = (l) => { const set = new Set(COMMON[l].split(' ')); return words.filter((w) => set.has(w)).length; };
    const mine = COMMON[target] ? score(target) : 0;
    return Object.keys(COMMON).some((l) => l !== target && score(l) > mine);
  }

  let memory = new Map();
  try { memory = new Map(JSON.parse(window.localStorage.getItem(STORE) || '[]')); } catch (_e) {}
  let timer = 0;
  function remember(k, v) {
    memory.delete(k);
    memory.set(k, v);
    while (memory.size > KEEP) memory.delete(memory.keys().next().value);
    clearTimeout(timer);
    timer = setTimeout(() => { try { window.localStorage.setItem(STORE, JSON.stringify(Array.from(memory))); } catch (_e) {} }, 1500);
  }

  const waiting = new Map(); // text -> promise
  const line = [];
  let running = 0;
  let failures = 0;
  let restUntil = 0;

  async function ask(text) {
    const res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + (target === 'he' ? 'iw' : target === 'zh' ? 'zh-CN' : target) + '&dt=t&q=' + encodeURIComponent(text), { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const from = String(data[2] || '').replace('iw', 'he').slice(0, 2);
    const out = (data[0] || []).map((x) => (x && x[0]) || '').join('').trim();
    if (!out) throw new Error('empty');
    return from === target ? '' : out;
  }

  function next() {
    while (running < AT_ONCE && line.length) {
      const job = line.shift();
      running += 1;
      ask(job.text)
        .then((out) => { failures = 0; remember(job.text, out); job.done(out); })
        .catch(() => {
          failures += 1;
          if (failures >= 3) { restUntil = Date.now() + REST_MS; failures = 0; line.splice(0).forEach((x) => x.done('')); }
          job.done('');
        })
        .finally(() => { running -= 1; waiting.delete(job.text); next(); });
    }
  }

  /** '' : nothing to show instead of the original. */
  function translate(text) {
    const s = String(text || '').trim().slice(0, MAX);
    if (memory.has(s)) return Promise.resolve(memory.get(s));
    if (Date.now() < restUntil || window.navigator.onLine === false) return Promise.resolve('');
    if (!waiting.has(s)) {
      waiting.set(s, new Promise((done) => line.push({ text: s, done })));
      next();
    }
    return waiting.get(s);
  }

  // ---------------------------------------------------------------- on the page

  const state = new WeakMap(); // element -> { original, shown }
  const label = (he) => (window.SosLang ? window.SosLang.t(he) : he);

  /** The element's own text, without buttons that were added into it. */
  function textOf(el) {
    let s = '';
    (function walk(n) {
      n.childNodes.forEach((c) => {
        if (c.nodeType === 3) s += c.data;
        else if (c.nodeName === 'BR') s += '\n';
        else if (c.nodeName !== 'BUTTON') { walk(c); if (/^(P|DIV|LI)$/.test(c.nodeName)) s += '\n'; }
      });
    })(el);
    return s.trim();
  }

  function draw(el, text, translated) {
    const buttons = Array.from(el.children).filter((c) => c.nodeName === 'BUTTON' && !c.classList.contains('sos-original'));
    const nodes = [];
    text.split('\n').forEach((part, i) => {
      if (i) nodes.push(doc.createElement('br'));
      nodes.push(doc.createTextNode(part));
    });
    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'sos-original';
    toggle.title = label(translated ? 'הצגת המקור' : 'הצגת התרגום');
    toggle.setAttribute('aria-label', toggle.title);
    toggle.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/></svg>';
    toggle.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const st = state.get(el);
      if (st) draw(el, translated ? st.original : st.translated, !translated);
    });
    const st = state.get(el);
    st.shown = true;
    const box = doc.createElement('span');
    box.append(...nodes, doc.createTextNode(' '), toggle);
    el.replaceChildren(box, ...buttons);
    st.now = textOf(el);
    box.dir = translated ? (RTL.test(target) ? 'rtl' : 'ltr') : 'auto';
  }

  async function handle(el) {
    if (el.closest('.chat-panel')) return;
    const original = textOf(el);
    const st = state.get(el);
    if (st && (st.now === original || st.original === original)) return;
    if (!original || !needed(original)) return;
    state.set(el, { original, now: original });
    const out = await translate(original);
    const cur = state.get(el);
    if (!out || out === original || !cur || cur.original !== original || !el.isConnected || textOf(el) !== original) return;
    cur.translated = out;
    draw(el, out, true);
  }

  const seen = 'IntersectionObserver' in window
    ? new IntersectionObserver((rows) => rows.forEach((r) => { if (r.isIntersecting) { seen.unobserve(r.target); handle(r.target); } }), { rootMargin: '200px' })
    : null;
  function watch(el) {
    if (el.closest('.sos-original')) return;
    if (seen) seen.observe(el);
    else handle(el);
  }

  function start() {
    const css = doc.createElement('style');
    css.textContent = '.sos-original{display:inline-flex;vertical-align:-2px;align-items:center;justify-content:center;width:24px;height:24px;margin:-5px 0;padding:0;border:0;background:none;color:inherit;opacity:.6;cursor:pointer}.sos-original:hover,.sos-original:focus-visible{opacity:1}';
    doc.head.appendChild(css);
    doc.querySelectorAll(TEXTS).forEach(watch);
    new MutationObserver((rows) => rows.forEach((r) => {
      r.addedNodes.forEach((n) => {
        if (n.nodeType === 3) { const box = n.parentElement && n.parentElement.closest(TEXTS); if (box) watch(box); return; }
        if (n.nodeType !== 1 || n.classList.contains('sos-original')) return;
        if (n.matches(TEXTS)) watch(n);
        n.querySelectorAll(TEXTS).forEach(watch);
      });
    })).observe(doc.body, { childList: true, subtree: true });
  }

  window.SosContentLang = Object.freeze({ target, needed, translate });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
