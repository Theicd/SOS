/**
 * דף הבית של SOS010 (/he/ ו-/en/). רק למבקר חדש: index.html מחליט מי מגיע לכאן.
 * רשימת הקהילות היא אותו אינדקס חתום של כל האתר; שתי הראשונות כתובות בדף עצמו כדי שיופיעו מיד.
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const t = JSON.parse($('#texts').textContent);
  const lang = document.documentElement.lang;
  const V = '20261230b';
  const PER_PAGE = 8;

  // The language of this page is the choice for everything that is opened from it.
  const other = lang === 'he' ? 'en' : 'he';
  $$('.lang').forEach((a) => a.addEventListener('click', () => { try { localStorage.setItem('sos-ui-lang', other); } catch (_e) {} }));
  const keepChoice = () => { try { localStorage.setItem('sos-ui-lang', lang); } catch (_e) {} };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || a.classList.contains('lang') || a.getAttribute('href').startsWith('#')) return;
    keepChoice();
    if (a.classList.contains('community') && a.origin !== location.origin) {
      const u = new URL(a.href);
      u.searchParams.set('lang', lang);
      a.href = u.href;
    }
  }, true);

  // ---------------------------------------------------------------- menu and phone
  const menu = $('#menu');
  const menuButton = $('#menuButton');
  const closeMenu = () => { menu.classList.remove('open'); menuButton.setAttribute('aria-expanded', 'false'); };
  menuButton.addEventListener('click', () => menuButton.setAttribute('aria-expanded', String(menu.classList.toggle('open'))));
  document.addEventListener('click', (e) => { if (!e.target.closest('#menuButton')) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('open')) { closeMenu(); menuButton.focus(); } });

  function fit() {
    const small = innerWidth <= 760;
    $('.show .stage').style.setProperty('--stage', String($('.canvas').clientWidth / (small ? 665 : 615)));
    $('.duo .stage').style.setProperty('--stage', String($('.duo').clientWidth / 600));
  }
  addEventListener('resize', () => { if (innerWidth > 850) closeMenu(); fit(); });
  if (window.ResizeObserver) new ResizeObserver(fit).observe($('.canvas'));
  fit();

  const nets = {
    loop: ['Lia Nova', t.caption, 'The Loop'], square: [t.whoSquare, t.capSquare, t.square],
    studio: [t.whoStudio, t.capStudio, 'Studio'], yours: [t.yourName, t.yourLogo, t.yourName],
  };
  let now = 'loop';
  let tour = 0;
  function setNet(k) {
    now = k;
    $('.show').dataset.now = k;
    $$('[data-scene]').forEach((x) => x.classList.toggle('on', x.dataset.scene === k));
    $$('[data-net]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.net === k)));
    $('#who').textContent = nets[k][0];
    $('#caption').textContent = nets[k][1];
    $('#tagName').textContent = $('#netName').textContent = nets[k][2];
  }
  $$('[data-net]').forEach((b) => b.addEventListener('click', () => { clearInterval(tour); setNet(b.dataset.net); }));
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
    tour = setInterval(() => { const k = Object.keys(nets); if (!document.hidden) setNet(k[(k.indexOf(now) + 1) % k.length]); }, 4200);
  }

  const voice = $('#voice');
  const audio = $('#recording');
  const voiceState = () => { voice.setAttribute('aria-pressed', String(!audio.paused)); voice.setAttribute('aria-label', audio.paused ? t.listen : t.pause); };
  voice.addEventListener('click', () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); });
  ['play', 'pause', 'ended'].forEach((k) => audio.addEventListener(k, voiceState));

  // ---------------------------------------------------------------- windows
  const dialog = $('#modal');
  const video = $('#video');
  const phone = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'desktop';
  let apk = '../downloads/SOS-1.0.124.apk';
  fetch('../apk-version.json').then((r) => (r.ok ? r.json() : null)).then((v) => { if (v && v.published === true && /^https:\/\/sos010\.com\/downloads\/[\w.-]+\.apk$/.test(v.url || '')) apk = v.url; }).catch(() => {});

  function link(text, href) {
    const go = $('#go');
    go.hidden = !text;
    go.textContent = text || '';
    if (href) go.href = href;
  }
  function setDevice(d) {
    $$('.options button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.device === d)));
    $('#deviceInfo').textContent = { android: t.android, ios: t.ios, desktop: t.computer }[d];
    if (d === 'android') link(t.getApk, apk);
    else link(t.toFeed, '../videos.html');
  }
  $$('[data-device]').forEach((b) => b.addEventListener('click', () => setDevice(b.dataset.device)));

  /** Text in which the name SOS010 has its brand colours. */
  function named(node, text) {
    node.textContent = '';
    text.split('SOS010').forEach((part, i) => {
      if (i) node.append($('.brand .sos010').cloneNode(true));
      node.append(part);
    });
  }
  function show(what) {
    audio.pause();
    const film = what === 'movie';
    dialog.classList.toggle('film', film);
    named($('#modalTitle'), { movie: t.intro, privacy: t.privacyTitle, download: t.devices }[what]);
    named($('#info'), what === 'privacy' ? t.privacyText : '');
    $('#film').hidden = !film;
    $('#devices').hidden = what !== 'download';
    $('#controls').hidden = film;
    link(what === 'privacy' ? t.privacy : '', lang === 'he' ? '../privacy.html' : '../privacy-en.html');
    if (what === 'download') setDevice(phone);
    if (!dialog.open) dialog.showModal();
    if (film) { video.currentTime = 0; video.play().catch(() => {}); }
  }
  $$('[data-action]').forEach((b) => b.addEventListener('click', () => show(b.dataset.action)));
  dialog.addEventListener('close', () => video.pause());
  dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest('.close,[data-close]')) dialog.close(); });

  // ---------------------------------------------------------------- communities
  const cards = $('#cards');
  const first = Array.from(cards.children); // written in the page: the main community and The Loop
  const search = $('#search');
  const LOOP = 'sos-fc2da1f5cf81b481';
  const fold = (s) => (window.SosGroupNames ? window.SosGroupNames.key(s) : String(s).toLowerCase().normalize('NFKC').replace(/[\u0591-\u05c7\s.'’־-]/g, ''));
  let rows = [
    { node: first[0], text: 'הכיכר כיכר ככר The Square SOS010' },
    { node: first[1], text: 'The Loop לופ הלופ' },
  ];
  let page = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  /** The logo is the one the community keeps on its own site; without one, its first letter. */
  function cardFor(g) {
    const a = el('a', 'community plain');
    a.href = g.url;
    let h = 0;
    for (const c of g.networkTag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    a.style.setProperty('--a', 'hsl(' + (h % 360) + ' 55% 24%)');
    a.style.setProperty('--b', 'hsl(' + ((h >> 3) % 360) + ' 55% 20%)');
    const mono = el('span', 'mark mono', (Array.from(g.name)[0] || '•').toUpperCase());
    const logo = el('img', 'mark');
    logo.alt = '';
    logo.loading = 'lazy';
    logo.onload = () => mono.replaceWith(logo);
    logo.src = g.url + 'group-logo.png';
    const name = el('strong', '', g.name);
    name.dir = 'auto';
    const copy = el('span', 'copy');
    const cat = (g.category !== 'other' && t.categories[g.category]) || new URL(g.url).host;
    copy.append(name, el('span', '', cat));
    a.append(mono, copy, el('span', 'join', t.joinShort));
    return a;
  }

  function draw() {
    const term = fold(search.value);
    const hits = rows.filter((r) => fold(r.text).includes(term));
    const pages = Math.max(1, Math.ceil(hits.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    cards.replaceChildren(...hits.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((r) => r.node || (r.node = cardFor(r.group))));
    $('#noResults').hidden = hits.length > 0;
    $('#clearSearch').hidden = !search.value;
    $('#results').textContent = hits.length < 3 ? t.results[hits.length] : String(hits.length);
    const nav = $('#pages');
    nav.hidden = pages < 2;
    const prev = el('button', '', t.prev);
    const next = el('button', '', t.nextp);
    prev.type = next.type = 'button';
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    prev.onclick = () => { page -= 1; draw(); };
    next.onclick = () => { page += 1; draw(); };
    nav.replaceChildren(prev, el('span', '', page + 1 + ' / ' + pages), next);
  }
  search.addEventListener('input', () => { page = 0; draw(); more(); });
  const reset = () => { search.value = ''; page = 0; draw(); };
  $('#clearSearch').addEventListener('click', () => { reset(); search.focus(); });
  $('#noResults button').addEventListener('click', () => { reset(); search.focus(); });
  draw();

  const add = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
  let asked = false;
  /** The full list comes only when someone gets near it, so opening the page costs the relays nothing. */
  async function more() {
    if (asked) return;
    asked = true;
    try {
      for (const s of ['vendor/nostr.bundle.min.js', 'config.js', 'group-names.js', 'group-directory.js', 'community-index.js']) await add('../' + s + '?v=' + V);
      const take = () => {
        const list = window.SosCommunityIndex.list().filter((g) => g.networkTag !== 'israel-network' && g.networkTag !== LOOP && /^https:/.test(g.url));
        const loop = window.SosCommunityIndex.list().some((g) => g.networkTag === LOOP);
        rows = rows.slice(0, 2).filter((_r, i) => i === 0 || loop).concat(list.map((g) => ({ group: g, text: g.name + ' ' + new URL(g.url).host })));
        draw();
      };
      take();
      await window.SosCommunityIndex.load();
      take();
    } catch (_e) {
      // The two communities in the page stay.
    }
  }
  if ('IntersectionObserver' in window) {
    const near = new IntersectionObserver((r) => { if (r.some((x) => x.isIntersecting)) { near.disconnect(); more(); } }, { rootMargin: '300px' });
    near.observe($('#communities'));
  } else more();
})();
