// חלק סייר וחיפוש (explore-search.js) – גריד גילוי + חיפוש צד־לקוח + טעינה במנות של 18 + מטמון תמונות מקומי | HYPER CORE TECH
(function initExploreSearch(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const BATCH_SIZE = 18;
  const MAX_CONCURRENT_DECODERS = 4;
  const IDB_NAME = 'sos_explore_thumbs_v1';
  const IDB_STORE = 'thumbs';
  const MAX_PERSISTED_THUMBS = 150;

  let panelEl = null;
  let searchInputEl = null;
  let clearBtnEl = null;
  let chipsEl = null;
  let metaEl = null;
  let gridEl = null;
  let sentinelEl = null;
  let sentinelObserver = null;

  let activeQuery = '';
  let activeFilter = 'all'; // 'all' | 'captioned' | '#tag'
  let searchTimer = null;

  // מטמון צד־לקוח בלבד (זיכרון + IndexedDB מקומי, ללא שום העלאה לשרת/Blossom) | HYPER CORE TECH
  const thumbCache = new Map(); // videoId -> data:image/jpeg
  const deadVideoIds = new Set(); // videoId שנכשל בכל המקורות (404 / לא זמין)
  // A file that no server has is not asked for again on every visit: once a day is enough.
  const DEAD_KEY = 'sos_explore_dead_v1';
  const DEAD_MS = 24 * 60 * 60 * 1000;
  let deadSince = {};
  try { deadSince = JSON.parse(window.localStorage.getItem(DEAD_KEY) || '{}') || {}; } catch (_) {}
  Object.keys(deadSince).forEach((id) => {
    if (Date.now() - deadSince[id] < DEAD_MS) deadVideoIds.add(id);
    else delete deadSince[id];
  });
  let someLoaded = false; // the connection and the servers do work
  function rememberDead(id) {
    deadVideoIds.add(id);
    if (!someLoaded || navigator.onLine === false) return;
    deadSince[id] = Date.now();
    try { window.localStorage.setItem(DEAD_KEY, JSON.stringify(deadSince)); } catch (_) {}
  }
  let idbPromise = null;
  let idbLoaded = false;

  // מצב טעינה מדורגת במנות | HYPER CORE TECH
  let renderSessionId = 0;
  let currentResults = [];
  let nextBatchIndex = 0;
  let shownCount = 0;
  let batchBusy = false;
  let lastRenderedKey = '';

  function openThumbDb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) { resolve(null); return; }
        const req = window.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return idbPromise;
  }

  async function warmThumbCacheFromIdb() {
    if (idbLoaded) return;
    idbLoaded = true;
    try {
      const db = await openThumbDb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          rows.forEach((r) => {
            if (r && r.id && r.dataUrl && !thumbCache.has(r.id)) {
              thumbCache.set(r.id, r.dataUrl);
            }
          });
          resolve();
        };
        req.onerror = () => resolve();
      });
    } catch (_) {}
  }

  function persistThumbToIdb(id, dataUrl) {
    if (!id || !dataUrl) return;
    openThumbDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put({ id, dataUrl, ts: Date.now() });
        const countReq = store.count();
        countReq.onsuccess = () => {
          if (countReq.result > MAX_PERSISTED_THUMBS) {
            const getAllReq = store.getAll();
            getAllReq.onsuccess = () => {
              const rows = (getAllReq.result || []).sort((a, b) => (a.ts || 0) - (b.ts || 0));
              const excess = rows.length - MAX_PERSISTED_THUMBS;
              for (let i = 0; i < excess; i += 1) {
                try { store.delete(rows[i].id); } catch (_) {}
              }
            };
          }
        };
      } catch (_) {}
    }).catch(() => {});
  }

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
      return (App.getExploreVideos() || []).filter((v) => v && v.id && !deadVideoIds.has(v.id));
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
      if (!v || !v.id || deadVideoIds.has(v.id)) continue;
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

  function getVideoCandidates(video) {
    const list = [];
    if (video && video.videoUrl) list.push(video.videoUrl);
    if (video && Array.isArray(video.mirrors)) {
      video.mirrors.forEach((m) => { if (m && !list.includes(m)) list.push(m); });
    }
    return list;
  }

  /** The video itself from this device or from another user; null when only a server has it. */
  async function fileWithoutServer(video) {
    const app = window.NostrApp || {};
    const hash = typeof app.feedFileHash === 'function' ? app.feedFileHash(video) : '';
    if (!hash) return null;
    try {
      const kept = typeof app.getCachedMedia === 'function' ? await app.getCachedMedia(hash) : null;
      if (kept && kept.blob) return kept.blob;
      if (typeof app.downloadFromUsers !== 'function') return null;
      return await Promise.race([
        app.downloadFromUsers(hash, 'video/mp4', video.videoUrl).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
      ]);
    } catch (_) {
      return null;
    }
  }

  // פענוח פריים ראשון אחד לסרטון, צילום לתמונה קלה (~8KB) ושחרור מיידי של אלמנט ה-<video> | HYPER CORE TECH
  async function captureVideoThumbnail(video) {
    if (!video || !video.id) return null;
    if (thumbCache.has(video.id)) {
      return Promise.resolve({ ok: true, dataUrl: thumbCache.get(video.id) });
    }
    if (video.imageUrl && !video.videoUrl) {
      return Promise.resolve({ ok: true, imgUrl: video.imageUrl });
    }
    const candidates = getVideoCandidates(video);
    if (!candidates.length) {
      deadVideoIds.add(video.id);
      return null;
    }
    const file = await fileWithoutServer(video);
    const fileUrl = file ? URL.createObjectURL(file) : '';
    if (fileUrl) candidates.unshift(fileUrl);

    return new Promise((resolve) => {
      let idx = 0;
      let settled = false;
      let vid = null;
      let timer = null;

      const cleanup = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        if (vid) {
          try {
            vid.pause();
            vid.removeAttribute('src');
            vid.load();
          } catch (_) {}
          vid = null;
        }
      };

      const finish = (res) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (fileUrl && !(res && res.videoFallbackUrl === fileUrl)) URL.revokeObjectURL(fileUrl);
        resolve(res);
      };

      const tryNext = () => {
        if (settled) return;
        cleanup();
        if (idx >= candidates.length) {
          rememberDead(video.id);
          finish(null);
          return;
        }
        const url = candidates[idx];
        idx += 1;
        vid = document.createElement('video');
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.crossOrigin = 'anonymous';

        const snap = () => {
          if (settled || !vid) return;
          const vw = vid.videoWidth || 0;
          const vh = vid.videoHeight || 0;
          if (!vw || !vh) { tryNext(); return; }
          try {
            const maxW = 320;
            const scale = Math.min(1, maxW / vw);
            const c = document.createElement('canvas');
            c.width = Math.max(2, Math.round(vw * scale));
            c.height = Math.max(2, Math.round(vh * scale));
            c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height);
            const dataUrl = c.toDataURL('image/jpeg', 0.72);
            if (dataUrl && dataUrl.length > 200) {
              thumbCache.set(video.id, dataUrl);
              persistThumbToIdb(video.id, dataUrl);
              finish({ ok: true, dataUrl });
              return;
            }
          } catch (_) {
            // CORS חוסם toDataURL — הסרטון עצמו תקין, נציג <video> עם פריים ראשון | HYPER CORE TECH
            finish({ ok: true, videoFallbackUrl: url });
            return;
          }
          finish({ ok: true, videoFallbackUrl: url });
        };

        vid.addEventListener('seeked', snap, { once: true });
        vid.addEventListener('loadeddata', () => {
          if (settled || !vid) return;
          try {
            const target = Math.min(0.4, (vid.duration && isFinite(vid.duration)) ? vid.duration * 0.1 : 0.25);
            if (target > 0.05) {
              vid.currentTime = target;
            } else {
              snap();
            }
          } catch (_) {
            snap();
          }
        }, { once: true });
        vid.addEventListener('error', () => tryNext(), { once: true });
        timer = setTimeout(() => tryNext(), 7000);
        vid.src = url;
      };

      tryNext();
    });
  }

  function createExploreCardEl(entry, thumb) {
    const { video, hasCaptions, matchedCue, content, author } = entry;
    const card = document.createElement('article');
    card.className = 'explore-card';
    const groupName = video.groupTag ? App.GroupFeed?.groupName(video.groupTag) : '';
    card.dataset.videoId = video.id;

    let mediaHtml = '';
    if (thumb && thumb.dataUrl) {
      mediaHtml = `<img src="${thumb.dataUrl}" alt="" loading="lazy">`;
    } else if (thumb && thumb.imgUrl) {
      mediaHtml = `<img src="${escapeHtml(thumb.imgUrl)}" alt="" loading="lazy">`;
    } else if (thumb && thumb.videoFallbackUrl) {
      const src = thumb.videoFallbackUrl.includes('#')
        ? thumb.videoFallbackUrl
        : `${thumb.videoFallbackUrl}#t=0.25`;
      mediaHtml = `<video src="${escapeHtml(src)}" muted playsinline preload="metadata"></video>`;
    }

    const quoteHtml = matchedCue
      ? `<div class="explore-card__quote" dir="auto">💬 "${escapeHtml(matchedCue.text)}"</div>`
      : '';

    card.innerHTML = `
      <div class="explore-card__media">
        ${mediaHtml}
        ${hasCaptions ? '<span class="explore-card__cc">CC</span>' : ''}
      </div>
      <div class="explore-card__info">
        <div class="explore-card__author">${escapeHtml(author || 'משתמש')}${groupName ? ` <span class="sos-group-chip" dir="auto">${escapeHtml(groupName)}</span>` : ''}</div>
        ${content ? `<div class="explore-card__text" dir="auto">${escapeHtml(content)}</div>` : ''}
        ${quoteHtml}
      </div>
    `;
    card.addEventListener('click', () => {
      closeExplorePanel();
      if (typeof App.jumpToFeedVideo === 'function') {
        App.jumpToFeedVideo(video.id, matchedCue ? matchedCue.start : 0);
      }
    });
    return card;
  }

  function updateMetaText() {
    if (!metaEl) return;
    const q = activeQuery.trim();
    const totalAlive = currentResults.filter((r) => !deadVideoIds.has(r.video.id)).length;
    metaEl.textContent = q
      ? `נמצאו ${totalAlive} תוצאות עבור "${q}"`
      : `${totalAlive} סרטונים ותמונות בפיד`;
  }

  async function loadNextBatch(sessionId) {
    if (batchBusy || sessionId !== renderSessionId) return;
    if (nextBatchIndex >= currentResults.length) return;
    batchBusy = true;

    const batch = currentResults.slice(nextBatchIndex, nextBatchIndex + BATCH_SIZE);
    nextBatchIndex += batch.length;

    const app = window.NostrApp || {};
    if (typeof app.lookUpHolders === 'function' && typeof app.feedFileHash === 'function') {
      app.lookUpHolders(batch.filter((e) => e && e.video && e.video.videoUrl && !thumbCache.has(e.video.id)).map((e) => app.feedFileHash(e.video)));
    }
    let cursor = 0;
    const worker = async () => {
      while (cursor < batch.length) {
        if (sessionId !== renderSessionId) return;
        const pos = nextBatchIndex - batch.length + cursor;
        const entry = batch[cursor];
        cursor += 1;
        if (!entry || !entry.video || deadVideoIds.has(entry.video.id)) continue;
        const thumb = await captureVideoThumbnail(entry.video);
        if (sessionId !== renderSessionId) return;
        if (!thumb || !thumb.ok) {
          updateMetaText();
          continue;
        }
        if (thumb.dataUrl) someLoaded = true;
        if (gridEl) {
          // In the order of the list, whichever picture is ready first.
          const card = createExploreCardEl(entry, thumb);
          card.dataset.pos = String(pos);
          gridEl.insertBefore(card, Array.from(gridEl.children).find((c) => Number(c.dataset.pos) > pos) || null);
          shownCount += 1;
        }
      }
    };

    const workers = [];
    const n = Math.min(MAX_CONCURRENT_DECODERS, batch.length);
    for (let i = 0; i < n; i += 1) workers.push(worker());
    await Promise.all(workers);

    if (sessionId !== renderSessionId) return;
    batchBusy = false;
    updateMetaText();

    if (shownCount === 0 && nextBatchIndex < currentResults.length) {
      loadNextBatch(sessionId);
    } else if (shownCount === 0 && gridEl) {
      gridEl.innerHTML = '<div class="explore-empty">לא נמצאו תוצאות מתאימות. נסה מילה אחרת או בחר קטגוריה למעלה.</div>';
    }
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
      <div class="explore-panel__body" id="exploreBody">
        <div class="explore-grid" id="exploreGrid"></div>
        <div class="explore-sentinel" id="exploreSentinel" style="height:24px;"></div>
      </div>
    `;
    document.body.appendChild(panelEl);

    searchInputEl = panelEl.querySelector('#exploreSearchInput');
    clearBtnEl = panelEl.querySelector('#exploreSearchClear');
    chipsEl = panelEl.querySelector('#exploreChips');
    metaEl = panelEl.querySelector('#exploreMeta');
    gridEl = panelEl.querySelector('#exploreGrid');
    sentinelEl = panelEl.querySelector('#exploreSentinel');
    const bodyEl = panelEl.querySelector('#exploreBody');

    if (typeof IntersectionObserver === 'function' && sentinelEl && bodyEl) {
      sentinelObserver = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          loadNextBatch(renderSessionId);
        }
      }, { root: bodyEl, rootMargin: '280px' });
      sentinelObserver.observe(sentinelEl);
    }

    panelEl.querySelector('#explorePanelClose')?.addEventListener('click', () => closeExplorePanel());
    clearBtnEl?.addEventListener('click', () => {
      activeQuery = '';
      syncInputs('');
      renderExplore(true);
      searchInputEl?.focus();
    });
    searchInputEl?.addEventListener('input', (e) => {
      const val = e.target.value || '';
      activeQuery = val;
      syncSidebarInput(val);
      if (clearBtnEl) clearBtnEl.hidden = !val.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderExplore(true), 180);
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
        renderExplore(true);
      });
      chipsEl.appendChild(btn);
    });
  }

  async function renderExplore(forceReset) {
    ensurePanel();
    await warmThumbCacheFromIdb();
    const videos = getSourceVideos();
    const key = `${activeQuery.trim().toLowerCase()}|${activeFilter}|${videos.length}`;

    // שימור הגריד הקיים בחזרה לסייר אם כלום לא השתנה — פתיחה מיידית ב-0ms | HYPER CORE TECH
    if (!forceReset && key === lastRenderedKey && gridEl && gridEl.children.length > 0) {
      updateMetaText();
      return;
    }

    lastRenderedKey = key;
    renderSessionId += 1;
    const mySession = renderSessionId;
    batchBusy = false;
    nextBatchIndex = 0;
    shownCount = 0;

    renderChips(videos);
    currentResults = scoreAndFilterVideos(videos, activeQuery, activeFilter);
    updateMetaText();

    if (!gridEl) return;
    gridEl.innerHTML = '';

    if (!currentResults.length) {
      gridEl.innerHTML = '<div class="explore-empty">לא נמצאו תוצאות מתאימות. נסה מילה אחרת או בחר קטגוריה למעלה.</div>';
      return;
    }

    loadNextBatch(mySession);
  }

  function openExplorePanel(initialQuery) {
    ensurePanel();
    let forceReset = false;
    if (typeof initialQuery === 'string' && initialQuery !== activeQuery) {
      activeQuery = initialQuery;
      syncInputs(initialQuery);
      forceReset = true;
    }
    try {
      document.querySelectorAll('.videos-feed video').forEach((v) => { try { v.pause(); } catch (_) {} });
    } catch (_) {}
    panelEl.hidden = false;
    panelEl.removeAttribute('hidden');
    document.body.classList.add('explore-panel-open');
    renderExplore(forceReset);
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
          renderExplore(true);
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
