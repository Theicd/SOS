// חלק סייר וחיפוש (explore-search.js) – גריד גילוי + חיפוש צד־לקוח בתיאור, האשטאגים, יוצר וכתוביות | HYPER CORE TECH
(function initExploreSearch(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  let panelEl = null;
  let searchInputEl = null;
  let clearBtnEl = null;
  let chipsEl = null;
  let metaEl = null;
  let gridEl = null;

  let activeQuery = '';
  let activeFilter = 'all'; // 'all' | 'captioned' | '#tag'
  let searchTimer = null;

  function escapeHtml(str) {
    return String(str || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function extractHashtags(text) {
    const out = [];
    const seen = new Set();
    const re = /(?:^|[\s([{"'])#([א-תa-zA-Z0-9_]{2,40})/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
      const tag = '#' + m[1];
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(tag);
      }
    }
    return out;
  }

  function collectCaptionCues(video) {
    const cues = [];
    const tracks = video && video.captions && video.captions.tracks;
    if (!tracks || typeof tracks !== 'object') return cues;
    Object.keys(tracks).forEach((lang) => {
      const list = tracks[lang];
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i += 1) {
        const c = list[i];
        if (c && c.text) {
          cues.push({ text: String(c.text), start: Number(c.start) || 0, lang });
        }
      }
    });
    return cues;
  }

  function cleanCaptionPreview(text) {
    return String(text || '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getSourceVideos() {
    if (typeof App.getExploreVideos === 'function') {
      return App.getExploreVideos() || [];
    }
    return [];
  }

  function buildTrendingTags(videos) {
    const counts = new Map();
    const display = new Map();
    (videos || []).forEach((v) => {
      const tags = extractHashtags(v && (v.content || v.caption || ''));
      tags.forEach((tag) => {
        const key = tag.toLowerCase();
        counts.set(key, (counts.get(key) || 0) + 1);
        if (!display.has(key)) display.set(key, tag);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([key]) => display.get(key));
  }

  function scoreAndFilterVideos(videos, query, filter) {
    const q = String(query || '').trim().toLowerCase();
    const qNoHash = q.startsWith('#') ? q.slice(1) : q;
    const results = [];

    for (let i = 0; i < (videos || []).length; i += 1) {
      const v = videos[i];
      if (!v || !v.id) continue;
      const content = cleanCaptionPreview(v.content || v.caption || '');
      const contentLower = content.toLowerCase();
      const author = String(v.authorName || '').trim();
      const authorLower = author.toLowerCase();
      const tags = extractHashtags(content);
      const tagsLower = tags.map((t) => t.toLowerCase());
      const cues = collectCaptionCues(v);
      const hasCaptions = cues.length > 0;

      if (filter === 'captioned' && !hasCaptions) continue;
      if (filter && filter.startsWith('#')) {
        if (!tagsLower.includes(filter.toLowerCase())) continue;
      }

      let score = 0;
      let matchedCue = null;

      if (!q) {
        score = 1;
      } else {
        if (tagsLower.some((t) => t === '#' + qNoHash || t.includes(qNoHash))) score += 100;
        if (authorLower && authorLower.includes(q)) score += 60;
        if (contentLower && contentLower.includes(q)) score += 45;
        for (let c = 0; c < cues.length; c += 1) {
          if (cues[c].text.toLowerCase().includes(q)) {
            score += 35;
            matchedCue = cues[c];
            break;
          }
        }
      }

      if (score > 0) {
        results.push({ video: v, score, hasCaptions, matchedCue, content, author });
      }
    }

    if (q) {
      results.sort((a, b) => b.score - a.score || (b.video.createdAt || 0) - (a.video.createdAt || 0));
    }
    return results;
  }

  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement('section');
    panelEl.id = 'explorePanel';
    panelEl.className = 'explore-panel';
    panelEl.hidden = true;
    panelEl.setAttribute('aria-label', 'סייר וחיפוש');
    panelEl.innerHTML = `
      <header class="explore-panel__header">
        <div class="explore-panel__search-wrap">
          <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input type="search" class="explore-panel__search-input" id="exploreSearchInput" placeholder="חפש סרטונים, האשטאגים, יוצרים או מילים בכתוביות..." autocomplete="off">
          <button type="button" class="explore-panel__search-clear" id="exploreSearchClear" aria-label="נקה חיפוש" hidden>
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
        <button type="button" class="explore-panel__close" id="explorePanelClose" aria-label="סגור סייר">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
      </header>
      <div class="explore-panel__chips" id="exploreChips"></div>
      <div class="explore-panel__meta" id="exploreMeta"></div>
      <div class="explore-panel__body">
        <div class="explore-grid" id="exploreGrid"></div>
      </div>
    `;
    document.body.appendChild(panelEl);

    searchInputEl = panelEl.querySelector('#exploreSearchInput');
    clearBtnEl = panelEl.querySelector('#exploreSearchClear');
    chipsEl = panelEl.querySelector('#exploreChips');
    metaEl = panelEl.querySelector('#exploreMeta');
    gridEl = panelEl.querySelector('#exploreGrid');

    panelEl.querySelector('#explorePanelClose')?.addEventListener('click', () => closeExplorePanel());
    clearBtnEl?.addEventListener('click', () => {
      activeQuery = '';
      syncInputs('');
      renderExplore();
      searchInputEl?.focus();
    });
    searchInputEl?.addEventListener('input', (e) => {
      const val = e.target.value || '';
      activeQuery = val;
      syncSidebarInput(val);
      if (clearBtnEl) clearBtnEl.hidden = !val.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderExplore(), 180);
    });
    return panelEl;
  }

  function syncSidebarInput(val) {
    const sideInput = document.querySelector('.primary-nav__desktop-search-input');
    if (sideInput && sideInput.value !== val) sideInput.value = val;
  }

  function syncInputs(val) {
    if (searchInputEl && searchInputEl.value !== val) searchInputEl.value = val;
    syncSidebarInput(val);
    if (clearBtnEl) clearBtnEl.hidden = !String(val || '').trim();
  }

  function renderChips(videos) {
    if (!chipsEl) return;
    const trending = buildTrendingTags(videos);
    const items = [
      { id: 'all', label: 'הכל' },
      { id: 'captioned', label: 'עם כתוביות (CC)' },
      ...trending.map((tag) => ({ id: tag, label: tag })),
    ];
    chipsEl.innerHTML = '';
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'explore-chip' + (activeFilter === item.id ? ' is-active' : '');
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        activeFilter = item.id;
        renderExplore();
      });
      chipsEl.appendChild(btn);
    });
  }

  function renderExplore() {
    ensurePanel();
    const videos = getSourceVideos();
    renderChips(videos);
    const results = scoreAndFilterVideos(videos, activeQuery, activeFilter);

    if (metaEl) {
      const q = activeQuery.trim();
      metaEl.textContent = q
        ? `נמצאו ${results.length} תוצאות עבור "${q}"`
        : `${results.length} סרטונים ותמונות בפיד`;
    }

    if (!gridEl) return;
    gridEl.innerHTML = '';

    if (!results.length) {
      gridEl.innerHTML = '<div class="explore-empty">לא נמצאו תוצאות מתאימות. נסה מילה אחרת או בחר קטגוריה למעלה.</div>';
      return;
    }

    const frag = document.createDocumentFragment();
    results.slice(0, 60).forEach(({ video, hasCaptions, matchedCue, content, author }) => {
      const card = document.createElement('article');
      card.className = 'explore-card';
      const isImgOnly = !!(video.imageUrl && !video.videoUrl);
      const videoCandidates = [];
      if (video.videoUrl) videoCandidates.push(video.videoUrl);
      if (Array.isArray(video.mirrors)) {
        video.mirrors.forEach((m) => { if (m && !videoCandidates.includes(m)) videoCandidates.push(m); });
      }
      const firstVideoSrc = videoCandidates[0]
        ? (videoCandidates[0].includes('#') ? videoCandidates[0] : `${videoCandidates[0]}#t=0.25`)
        : '';
      const mediaHtml = isImgOnly
        ? `<img src="${escapeHtml(video.imageUrl)}" alt="" loading="lazy">`
        : `<video src="${escapeHtml(firstVideoSrc)}" muted playsinline preload="auto"></video>`;
      const quoteHtml = matchedCue
        ? `<div class="explore-card__quote" dir="auto">💬 "${escapeHtml(matchedCue.text)}"</div>`
        : '';
      card.innerHTML = `
        <div class="explore-card__media">
          ${mediaHtml}
          ${hasCaptions ? '<span class="explore-card__cc">CC</span>' : ''}
        </div>
        <div class="explore-card__info">
          <div class="explore-card__author">${escapeHtml(author || 'משתמש')}</div>
          ${content ? `<div class="explore-card__text" dir="auto">${escapeHtml(content)}</div>` : ''}
          ${quoteHtml}
        </div>
      `;
      if (!isImgOnly) {
        const vidEl = card.querySelector('video');
        if (vidEl) {
          let mirrorIdx = 0;
          vidEl.addEventListener('loadedmetadata', () => {
            try {
              const target = Math.min(0.4, (vidEl.duration && isFinite(vidEl.duration)) ? vidEl.duration * 0.1 : 0.25);
              if (target > 0) vidEl.currentTime = target;
            } catch (_) {}
          }, { once: true });
          vidEl.addEventListener('error', () => {
            mirrorIdx += 1;
            if (mirrorIdx < videoCandidates.length) {
              const next = videoCandidates[mirrorIdx];
              vidEl.src = next.includes('#') ? next : `${next}#t=0.25`;
            }
          });
        }
      }
      card.addEventListener('click', () => {
        closeExplorePanel();
        if (typeof App.jumpToFeedVideo === 'function') {
          App.jumpToFeedVideo(video.id, matchedCue ? matchedCue.start : 0);
        }
      });
      frag.appendChild(card);
    });
    gridEl.appendChild(frag);
  }

  function openExplorePanel(initialQuery) {
    ensurePanel();
    if (typeof initialQuery === 'string') {
      activeQuery = initialQuery;
      syncInputs(initialQuery);
    }
    try {
      document.querySelectorAll('.videos-feed video').forEach((v) => { try { v.pause(); } catch (_) {} });
    } catch (_) {}
    panelEl.hidden = false;
    panelEl.removeAttribute('hidden');
    document.body.classList.add('explore-panel-open');
    renderExplore();
    return true;
  }

  function closeExplorePanel() {
    if (!panelEl || panelEl.hidden) return false;
    panelEl.hidden = true;
    panelEl.setAttribute('hidden', '');
    document.body.classList.remove('explore-panel-open');
    try {
      if (typeof App.resumeCenteredFeedVideo === 'function') App.resumeCenteredFeedVideo();
    } catch (_) {}
    return true;
  }

  function bindDesktopSearchInput() {
    const sideInput = document.querySelector('.primary-nav__desktop-search-input');
    if (!sideInput || sideInput.dataset.exploreBound === '1') return;
    sideInput.dataset.exploreBound = '1';
    sideInput.addEventListener('input', (e) => {
      const val = e.target.value || '';
      activeQuery = val;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        if (val.trim()) {
          openExplorePanel(val);
        } else if (panelEl && !panelEl.hidden) {
          syncInputs('');
          renderExplore();
        }
      }, 220);
    });
    sideInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        openExplorePanel(sideInput.value || '');
      } else if (e.key === 'Escape' && panelEl && !panelEl.hidden) {
        closeExplorePanel();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindDesktopSearchInput);
  } else {
    bindDesktopSearchInput();
  }

  window.openExplorePanel = openExplorePanel;
  window.closeExplorePanel = closeExplorePanel;
  App.openExplorePanel = openExplorePanel;
  App.closeExplorePanel = closeExplorePanel;
})(window);
