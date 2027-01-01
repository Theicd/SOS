// חלק דף וידאו (videos.js) – מנגנון משיכת וידאו והצגת פיד בסגנון טיקטוק | HYPER CORE TECH

// גרסת קוד לזיהוי עדכונים
// גרסת קוד לזיהוי עדכונים
const VIDEOS_CODE_VERSION = '2.6.31-comment-plain';
console.log(`%c🔧 Videos.js גרסה: ${VIDEOS_CODE_VERSION}`, 'color: #FF5722; font-weight: bold; font-size: 14px');

// הסרת כפתורי דילוג ±5 שנשארו מ־DOM/קאש ישן (במיוחד דסקטופ) | HYPER CORE TECH
function removeFeedSkipControls(root) {
  const scope = root && root.querySelectorAll ? root : document;
  try {
    scope.querySelectorAll('.video-skip-btn, .video-skip-indicator').forEach((el) => {
      try { el.remove(); } catch (_) {}
    });
  } catch (_) {}
}
try {
  if (typeof document !== 'undefined') {
    const scrub = () => removeFeedSkipControls(document);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scrub, { once: true });
    } else {
      scrub();
    }
    const startObserver = () => {
      const feed = document.querySelector('.videos-feed') || document.body;
      if (!feed || feed.__sosSkipScrub) return;
      feed.__sosSkipScrub = true;
      try {
        new MutationObserver((mutations) => {
          for (const m of mutations) {
            for (const node of m.addedNodes || []) {
              if (!(node instanceof Element)) continue;
              if (node.matches?.('.video-skip-btn, .video-skip-indicator') || node.querySelector?.('.video-skip-btn, .video-skip-indicator')) {
                removeFeedSkipControls(node.parentElement || node);
                return;
              }
            }
          }
        }).observe(feed, { childList: true, subtree: true });
      } catch (_) {}
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    } else {
      startObserver();
    }
  }
} catch (_) {}

// חלק מרכוז פליי (videos.js) – אינליין חזק; בלי inset shorthand שמאפס top/left | HYPER CORE TECH
function centerPlayOverlayButton(playOverlay) {
  if (!playOverlay) return playOverlay;
  playOverlay.style.removeProperty('inset');
  playOverlay.style.setProperty('position', 'absolute', 'important');
  playOverlay.style.setProperty('top', '50%', 'important');
  playOverlay.style.setProperty('left', '50%', 'important');
  playOverlay.style.setProperty('right', 'auto', 'important');
  playOverlay.style.setProperty('bottom', 'auto', 'important');
  playOverlay.style.setProperty('margin', '0', 'important');
  playOverlay.style.setProperty('transform', 'translate(-50%, -50%)', 'important');
  playOverlay.style.setProperty('z-index', '1250', 'important');
  return playOverlay;
}

// חלק יחס מדיה (videos.js) – portrait/square/landscape למובייל+דסקטופ | HYPER CORE TECH
function applyVideoAspect(mediaEl, widthOrVideoEl, heightMaybe) {
  if (!mediaEl) return;
  let w = 0;
  let h = 0;
  if (widthOrVideoEl && typeof widthOrVideoEl === 'object' && 'videoWidth' in widthOrVideoEl) {
    w = Number(widthOrVideoEl.videoWidth) || 0;
    h = Number(widthOrVideoEl.videoHeight) || 0;
  } else if (widthOrVideoEl && typeof widthOrVideoEl === 'object' && 'naturalWidth' in widthOrVideoEl) {
    w = Number(widthOrVideoEl.naturalWidth) || 0;
    h = Number(widthOrVideoEl.naturalHeight) || 0;
  } else {
    w = Number(widthOrVideoEl) || 0;
    h = Number(heightMaybe) || 0;
  }
  if (w < 2 || h < 2) return;
  const ar = w / h;
  if (!Number.isFinite(ar) || ar <= 0) return;
  // landscape includes 4:3 WhatsApp clips — mobile must contain, not crop | HYPER CORE TECH
  const kind = ar > 1.05 ? 'landscape' : (ar < 0.95 ? 'portrait' : 'square');
  try {
    mediaEl.style.setProperty('--video-ar', String(ar));
    mediaEl.dataset.videoAr = kind;
    mediaEl.classList.toggle('is-landscape', kind === 'landscape');
    mediaEl.classList.toggle('is-portrait', kind === 'portrait');
    mediaEl.classList.toggle('is-square', kind === 'square');
    const card = mediaEl.closest?.('.videos-feed__card');
    if (card) {
      card.style.setProperty('--video-ar', String(ar));
      card.dataset.videoAr = kind;
      card.classList.toggle('is-landscape', kind === 'landscape');
      card.classList.toggle('is-portrait', kind === 'portrait');
      card.classList.toggle('is-square', kind === 'square');
      syncDesktopStageMode(card, ar);
    }
  } catch (_) {}
}

// Alias — existing call sites | HYPER CORE TECH
function applyDesktopVideoAspect(mediaEl, widthOrVideoEl, heightMaybe) {
  return applyVideoAspect(mediaEl, widthOrVideoEl, heightMaybe);
}

let desktopStageResizeBound = false;
function syncDesktopStageMode(card, ar) {
  if (!card) return;
  const ratio = Number(ar);
  if (window.innerWidth < 1024 || !(ratio > 0)) {
    card.classList.remove('is-stage-wide');
    return;
  }
  const stage = card.closest('.videos-feed__viewport') || card;
  const rect = stage.getBoundingClientRect();
  if (!(rect.width > 40 && rect.height > 40)) {
    card.classList.remove('is-stage-wide');
    return;
  }
  card.classList.toggle('is-stage-wide', ratio >= (rect.width / rect.height) - 0.04);
  if (!desktopStageResizeBound) {
    desktopStageResizeBound = true;
    window.addEventListener('resize', () => {
      document.querySelectorAll('.videos-feed__card').forEach((item) => {
        const itemAr = parseFloat(item.style.getPropertyValue('--video-ar') || '');
        if (itemAr > 0) syncDesktopStageMode(item, itemAr);
      });
    });
  }
}

// חלק דסקטופ (videos.js) – כרטיס תמונה לפי היחס האמיתי; במובייל --video-ar לא בשימוש | HYPER CORE TECH
function bindDesktopImageCard(mediaDiv, img) {
  if (!mediaDiv || !img) return;
  const apply = () => {
    applyDesktopVideoAspect(mediaDiv, img.naturalWidth, img.naturalHeight);
    try {
      if (document.body.classList.contains('videos-comments-open')) {
        syncDesktopCommentsVideoLayout();
      }
    } catch (_) {}
  };
  if (img.complete && img.naturalWidth > 1 && img.naturalHeight > 1) {
    apply();
    return;
  }
  img.addEventListener('load', apply, { once: true });
}

// חלק מצב גלובלי (videos.js) – מצב STOP/PLAY גלובלי לשליטה בהפעלה אוטומטית | HYPER CORE TECH
// הממשק מתחיל במצב PLAY – גלילה מפעילה אוטומטית | HYPER CORE TECH
let globalAutoplayEnabled = true;

// עדכון מחלקה על הגוף לפי מצב STOP/PLAY
function updateGlobalStopClass() {
  if (globalAutoplayEnabled) {
    document.body.classList.remove('global-stop');
  } else {
    document.body.classList.add('global-stop');
  }
}

/**
 * חלק STOP/WebView (videos.js) – צובע פריים ראשון + poster כדי שלא יופיע פליי ענק של Android WebView | HYPER CORE TECH
 */
function captureVideoPosterFromFrame(videoEl) {
  if (!videoEl || videoEl.dataset.posterCaptured === '1') return;
  if (!videoEl.videoWidth || !videoEl.videoHeight) return;
  try {
    const maxW = 720;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl && dataUrl.startsWith('data:image')) {
      videoEl.poster = dataUrl;
      videoEl.dataset.posterCaptured = '1';
    }
  } catch (_) {
    // cross-origin / tainted canvas – מתעלמים
  }
}

async function ensurePausedPreviewFrame(videoEl) {
  if (!videoEl || videoEl.dataset.previewFrame === '1') return;
  if (videoEl.readyState < 2) return;
  let wasMuted = true;
  try {
    wasMuted = videoEl.muted;
    videoEl.muted = true;
    // play קצר + pause מצייר פריים ב-WebView; אחרת רואים פליי מערכת מתוח על כל הכרטיס
    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      await playPromise.catch(() => {});
    }
    videoEl.pause();
    videoEl.muted = wasMuted;
    try {
      if (!(isFinite(videoEl.currentTime) && videoEl.currentTime > 0.05)) {
        if (typeof videoEl.fastSeek === 'function') {
          videoEl.fastSeek(0.001);
        } else {
          videoEl.currentTime = 0.001;
        }
      }
    } catch (_) {}
    captureVideoPosterFromFrame(videoEl);
    videoEl.dataset.previewFrame = '1';
    videoEl.classList.add('has-preview-frame');
  } catch (_) {
    try { videoEl.muted = wasMuted; } catch (_) {}
  }
}

function refreshVisiblePausedPreviews() {
  if (globalAutoplayEnabled) return;
  const videos = document.querySelectorAll('.videos-feed__media[data-media-type="file"] video');
  videos.forEach((videoEl) => {
    ensurePausedPreviewFrame(videoEl);
  });
}

// הפעלה ראשונית - הממשק מתחיל במצב PLAY
document.addEventListener('DOMContentLoaded', () => {
  updateGlobalStopClass();
});

function videoMediaHash(video) {
  let h = String(video?.hash || '').trim().toLowerCase();
  if (/^[a-f0-9]{64}$/.test(h)) return h;
  const src = [video?.videoUrl, video?.originalVideoUrl].concat(Array.isArray(video?.mirrors) ? video.mirrors : []).join(' ');
  const m = String(src).match(/\/([0-9a-f]{64})(?:\.[a-z0-9]+)?(?:\?|#|$)/i);
  return m ? m[1].toLowerCase() : '';
}

function uniqueFeedFileVideos() {
  try { window.localStorage.removeItem('sos_feed_file_count_v1'); } catch (_) {}
  const list = typeof getDisplayVideos === 'function' ? getDisplayVideos() : [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (!v || !v.id || seen.has(v.id)) continue;
    if (!v.videoUrl && !v.hash && !videoMediaHash(v)) continue;
    seen.add(v.id);
    out.push(v);
  }
  return out;
}

function countFeedFileVideos() {
  return uniqueFeedFileVideos().length;
}

function hashInSet(hash, setLike) {
  if (!hash || !setLike) return false;
  if (typeof setLike.has === 'function') {
    return setLike.has(hash) || setLike.has(String(hash));
  }
  if (Array.isArray(setLike)) return setLike.indexOf(hash) !== -1;
  return false;
}

function countFeedSourceBreakdown() {
  const videos = uniqueFeedFileVideos();
  const App = window.NostrApp || {};
  let seen = {};
  let sentToPeers = 0;
  try {
    if (typeof App.getP2PStats === 'function') {
      const stats = App.getP2PStats() || {};
      seen = stats.downloadSeen || {};
      sentToPeers = Number(stats.sentToPeers || stats.shares?.sentToPeers || 0) || 0;
    }
  } catch (_) {}

  const torrentSet = new Set(seen.torrent || []);
  const p2pSet = new Set(seen.p2p || []);
  const blossomSet = new Set(seen.blossom || []);
  const cacheSet = new Set(seen.cache || []);
  const cached = App.mediaCacheHashSet;

  let cache = 0;
  let blossom = 0;
  let p2p = 0;
  let pending = 0;
  for (let i = 0; i < videos.length; i++) {
    const h = videoMediaHash(videos[i]);
    // טורנט = אותה רשת משתמשים | HYPER CORE TECH
    if (h && (hashInSet(h, torrentSet) || hashInSet(h, p2pSet))) { p2p++; continue; }
    if (h && hashInSet(h, blossomSet)) { blossom++; continue; }
    if (h && hashInSet(h, cacheSet)) { cache++; continue; }
    if (h && hashInSet(h, cached)) { cache++; continue; }
    pending++;
  }

  return {
    feed: videos.length,
    cache,
    blossom,
    p2p,
    pending,
    sentToPeers,
  };
}

// חלק עיגול סטטיסטיקות (videos.js) – עיגול = סרטונים בפיד; חלון = Blossom / SOS / קאש | HYPER CORE TECH
const p2pStatsUI = {
  p2p: 0,
  blossom: 0,
  cache: 0,
  pending: 0,
  feedCount: 0,
  sentToPeers: 0,
  total: 0,
  
  // עדכון הסטטיסטיקות
  update(source) {
    if (source === 'p2p' || source === 'torrent' || source === 'webtorrent') this.p2p++;
    else if (source === 'blossom') this.blossom++;
    else if (source === 'cache') this.cache++;
    this.sync();
  },
  
  // עדכון מפיד בפועל — אותו ספירה לעיגול ולכרטיסיה | HYPER CORE TECH
  sync() {
    const breakdown = countFeedSourceBreakdown();
    this.feedCount = breakdown.feed;
    this.cache = breakdown.cache;
    this.blossom = breakdown.blossom;
    this.p2p = breakdown.p2p;
    this.pending = breakdown.pending;
    this.sentToPeers = breakdown.sentToPeers || 0;
    this.total = this.feedCount;
    this.render();
  },
  
  // רינדור העיגול
  render() {
    const circle = document.getElementById('p2pStatsCircle');
    const textEl = document.getElementById('p2pStatsText');
    if (!circle || !textEl) return;
    
    const p2pCircle = circle.querySelector('.p2p-stats-p2p');
    const blossomCircle = circle.querySelector('.p2p-stats-blossom');
    
    if (!p2pCircle || !blossomCircle) return;
    
    // חישוב אחוזים
    const pieTotal = Math.max(1, this.p2p + this.blossom + this.cache);
    const p2pPercent = (this.p2p / pieTotal) * 100;
    const blossomPercent = (this.blossom / pieTotal) * 100;
    
    // עדכון ה-SVG - עיגול עוגה
    // P2P מתחיל מ-0
    p2pCircle.setAttribute('stroke-dasharray', `${p2pPercent} ${100 - p2pPercent}`);
    p2pCircle.setAttribute('stroke-dashoffset', '0');
    
    // Blossom מתחיל אחרי P2P
    blossomCircle.setAttribute('stroke-dasharray', `${blossomPercent} ${100 - blossomPercent}`);
    blossomCircle.setAttribute('stroke-dashoffset', `-${p2pPercent}`);
    
    // המספר בעיגול = סרטונים בפיד (לא סכום הורדות חלקי) | HYPER CORE TECH
    textEl.textContent = this.feedCount || this.total || 0;
    
    // עדכון title
    circle.title = `בפיד: ${this.feedCount} | Blossom: ${this.blossom} | SOS (טורנט): ${this.p2p} | קאש: ${this.cache} | נשלחו: ${this.sentToPeers || 0}`;
  },
  
  // יצירת טולטיפ מפורט – נפתח מחוץ לתפריט (fixed) כי העיגול יושב בתפריט הפרופיל | HYPER CORE TECH
  createTooltip() {
    const circle = document.getElementById('p2pStatsCircle');
    const menuItem = document.getElementById('topBarP2pStats');
    if (!circle || document.getElementById('p2pStatsTooltipPanel')) return;
    
    const closeP2PTooltip = () => {
      const tooltipEl = document.getElementById('p2pStatsTooltipPanel');
      if (tooltipEl) {
        tooltipEl.classList.remove('visible');
      }
      circle.setAttribute('aria-expanded', 'false');
      if (menuItem) menuItem.setAttribute('aria-expanded', 'false');
    };

    const tooltip = document.createElement('div');
    tooltip.id = 'p2pStatsTooltipPanel';
    tooltip.className = 'p2p-stats-tooltip p2p-stats-tooltip--fixed';
    tooltip.innerHTML = `
      <div class="p2p-stats-tooltip__header">
        <button type="button" class="p2p-stats-tooltip__close" id="p2pStatsTooltipClose" aria-label="סגור סטטיסטיקות">✕</button>
        <div class="p2p-stats-tooltip__title">📊 סטטיסטיקות SOS</div>
      </div>
      <div class="p2p-stats-tooltip__section">📥 הורדות בסשן</div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">בפיד (סה״כ)</span>
        <span class="p2p-stats-tooltip__value" id="tooltipFeedCount">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">
          <span class="p2p-stats-tooltip__dot p2p-stats-tooltip__dot--blossom"></span>
          Blossom (שרת)
        </span>
        <span class="p2p-stats-tooltip__value" id="tooltipBlossom">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">
          <span class="p2p-stats-tooltip__dot p2p-stats-tooltip__dot--p2p"></span>
          SOS (טורנט)
        </span>
        <span class="p2p-stats-tooltip__value" id="tooltipP2P">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">
          <span class="p2p-stats-tooltip__dot p2p-stats-tooltip__dot--cache"></span>
          כבר במכשיר
        </span>
        <span class="p2p-stats-tooltip__value" id="tooltipCache">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">
          <span class="p2p-stats-tooltip__dot p2p-stats-tooltip__dot--pending"></span>
          עדיין לא נטענו
        </span>
        <span class="p2p-stats-tooltip__value" id="tooltipPending">0</span>
      </div>
      <div class="p2p-stats-tooltip__section">⬇️ הורדה פעילה</div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">מקורות זמינים</span>
        <span class="p2p-stats-tooltip__value" id="tooltipDownloadPeers">-</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">התקדמות</span>
        <span class="p2p-stats-tooltip__value" id="tooltipDownloadProgress">-</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">מהירות</span>
        <span class="p2p-stats-tooltip__value" id="tooltipDownloadSpeed">-</span>
      </div>
      <div class="p2p-stats-tooltip__section">⬆️ נשלחו למשתמשים</div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">קבצים שנמסרו</span>
        <span class="p2p-stats-tooltip__value" id="tooltipSentToPeers">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">שולחים עכשיו</span>
        <span class="p2p-stats-tooltip__value" id="tooltipUploadFiles">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">מהירות</span>
        <span class="p2p-stats-tooltip__value" id="tooltipUploadSpeed">-</span>
      </div>
      <div class="p2p-stats-tooltip__section">👥 רשת</div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">עמיתים פעילים</span>
        <span class="p2p-stats-tooltip__value" id="tooltipPeers">0</span>
      </div>
      <div class="p2p-stats-tooltip__row">
        <span class="p2p-stats-tooltip__label">בתור</span>
        <span class="p2p-stats-tooltip__value" id="tooltipQueue">0</span>
      </div>
    `;
    document.body.appendChild(tooltip);

    const closeBtn = tooltip.querySelector('#p2pStatsTooltipClose');
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeP2PTooltip();
      });
    }
    
    const closeProfileMenu = () => {
      const profileMenu = document.getElementById('topBarProfileMenu');
      const profileBtn = document.getElementById('topBarProfileButton');
      if (profileMenu && !profileMenu.hasAttribute('hidden')) {
        profileMenu.setAttribute('hidden', '');
      }
      if (profileBtn) {
        profileBtn.setAttribute('aria-expanded', 'false');
      }
    };

    const openOrToggleStats = (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      closeProfileMenu();
      this.sync();
      this.updateTooltip();
      const willOpen = !tooltip.classList.contains('visible');
      if (willOpen && tooltip.parentElement !== document.body) {
        document.body.appendChild(tooltip);
      }
      tooltip.classList.toggle('visible', willOpen);
      circle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (menuItem) menuItem.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    };

    if (menuItem) {
      menuItem.addEventListener('click', openOrToggleStats);
    } else {
      circle.addEventListener('click', openOrToggleStats);
    }
    
    // סגירה בלחיצה מחוץ
    document.addEventListener('click', (e) => {
      if (tooltip.contains(e.target)) return;
      if (menuItem && menuItem.contains(e.target)) return;
      if (circle.contains(e.target)) return;
      closeP2PTooltip();
    });

    // חלק תפריט פרופיל (videos.js) – פתיחת תפריט פרופיל סוגרת טולטיפ P2P | HYPER CORE TECH
    const profileBtn = document.getElementById('topBarProfileButton');
    if (profileBtn) {
      profileBtn.addEventListener('click', () => {
        closeP2PTooltip();
      }, true);
    }
  },
  
  // עדכון הטולטיפ
  updateTooltip() {
    const p2pEl = document.getElementById('tooltipP2P');
    const blossomEl = document.getElementById('tooltipBlossom');
    const cacheEl = document.getElementById('tooltipCache');
    const feedEl = document.getElementById('tooltipFeedCount');
    const pendingEl = document.getElementById('tooltipPending');
    const sentEl = document.getElementById('tooltipSentToPeers');
    const queueEl = document.getElementById('tooltipQueue');
    const peersEl = document.getElementById('tooltipPeers');
    const downloadPeersEl = document.getElementById('tooltipDownloadPeers');
    const downloadSpeedEl = document.getElementById('tooltipDownloadSpeed');
    const uploadFilesEl = document.getElementById('tooltipUploadFiles');
    const uploadSpeedEl = document.getElementById('tooltipUploadSpeed');
    
    if (p2pEl) p2pEl.textContent = this.p2p;
    if (blossomEl) blossomEl.textContent = this.blossom;
    if (cacheEl) cacheEl.textContent = this.cache;
    if (feedEl) feedEl.textContent = this.feedCount;
    if (pendingEl) pendingEl.textContent = this.pending || 0;
    if (sentEl) sentEl.textContent = this.sentToPeers || 0;
    
    // קבלת נתונים נוספים מ-App
    const App = window.NostrApp || {};
    if (typeof App.getP2PStats === 'function') {
      const stats = App.getP2PStats();
      if (stats) {
        if (queueEl) queueEl.textContent = stats.shareQueueLength || 0;
        if (peersEl) peersEl.textContent = stats.peerCount || 0;
        
        // הורדות פעילות
        const download = stats.activeDownload;
        if (downloadPeersEl) {
          downloadPeersEl.textContent = download?.peers || '-';
        }
        const downloadProgressEl = document.getElementById('tooltipDownloadProgress');
        if (downloadProgressEl) {
          downloadProgressEl.textContent = download?.percent ? `${download.percent}%` : '-';
        }
        if (downloadSpeedEl) {
          const speed = download?.speed;
          downloadSpeedEl.textContent = speed ? this.formatSpeed(speed) : '-';
        }
        
        // שולחים עכשיו — לא סה״כ שנמסר
        if (uploadFilesEl) {
          uploadFilesEl.textContent = stats.activeUploadCount || stats.activeTransfers || 0;
        }
        if (uploadSpeedEl) {
          const speed = stats.activeUpload?.speed;
          uploadSpeedEl.textContent = speed ? this.formatSpeed(speed) : '-';
        }
      }
    }
  },
  
  // פורמט מהירות
  formatSpeed(bytesPerSec) {
    if (bytesPerSec < 1024) return `${bytesPerSec} B/s`;
    if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
    return `${(bytesPerSec / 1024 / 1024).toFixed(1)} MB/s`;
  },
  
  // אתחול
  init() {
    this.createTooltip();
    this.sync();
    this.updateTooltip();
    // עדכון כל שנייה לתצוגה חיה - גם העיגול וגם הטולטיפ
    setInterval(() => {
      this.sync();
      this.updateTooltip();
    }, 1000);
  }
};

// מנורת העלאה - בוטלה והועברה לעיגול P2P (פועלת דרך המחלקות is-active/is-pending על p2pStatsCircle)
const uploadIndicatorUI = {
  unsubscribe: null,
  
  init() {
    // אין אלמנט נפרד; משתמשים ב-p2pStatsCircle
    const App = window.NostrApp || {};
    if (typeof App.onUploadStatusChange === 'function') {
      this.unsubscribe = App.onUploadStatusChange((status) => {
        this.updatePendingStatus(status);
      });
    }
    setInterval(() => this.update(), 1000);
  },
  
  getCircle() {
    return document.getElementById('p2pStatsCircle');
  },
  
  update() {
    const circle = this.getCircle();
    if (!circle) return;
    const App = window.NostrApp || {};
    if (typeof App.getP2PStats !== 'function') return;
    
    const stats = App.getP2PStats();
    const activeUploads = stats?.activeUploadCount || 0;
    let pendingCount = 0;
    if (typeof App.getPendingUploadsStatus === 'function') {
      const pendingStatus = App.getPendingUploadsStatus();
      pendingCount = pendingStatus.pending?.length || 0;
    }
    
    circle.classList.remove('is-active', 'is-pending', 'is-confirmed');
    if (activeUploads > 0) {
      circle.classList.add('is-active');
      circle.title = `סטטוס P2P: העלאות פעילות (${activeUploads})`;
    } else if (pendingCount > 0) {
      circle.classList.add('is-pending');
      circle.title = `סטטוס P2P: ממתין לאישור (${pendingCount})`;
    }
  },
  
  updatePendingStatus(status) {
    const circle = this.getCircle();
    if (!circle || !status) return;
    circle.classList.remove('is-active', 'is-pending', 'is-confirmed');
    if (status.state === 'waiting') {
      circle.classList.add('is-pending');
    } else if (status.state === 'uploading') {
      circle.classList.add('is-active');
    } else if (status.state === 'complete') {
      circle.classList.add('is-confirmed');
      setTimeout(() => circle.classList.remove('is-confirmed'), 2000);
    }
  },
  
  destroy() {
    if (this.unsubscribe) {
      try { this.unsubscribe(); } catch (e) {}
      this.unsubscribe = null;
    }
  }
};

// אתחול עיגול הסטטיסטיקות כשהדף נטען
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    p2pStatsUI.init();
    uploadIndicatorUI.init();
  }, 1000);
});

// חשיפה גלובלית לעדכון מקבצים אחרים
window.updateP2PStatsUI = (source) => p2pStatsUI.update(source);
window.syncP2PStatsUI = () => {
  try {
    p2pStatsUI.sync();
    p2pStatsUI.updateTooltip();
  } catch (_) {}
};

// תור טעינה סדרתית לוידאו
let videoDownloadQueue = [];
let isProcessingVideoQueue = false;
let feedDownloadsPaused = false; // השהיית הורדות פיד בזמן העלאת פוסט | HYPER CORE TECH
let feedWarmupPaused = false; // השהיית תור וידאו בלבד כששיחות פתוחות | HYPER CORE TECH
const BOOTSTRAP_VIDEO_DELAY = 100; // 100ms בין שיגורים | HYPER CORE TECH
const INITIAL_NATIVE_MEDIA_WARM_CONCURRENCY = 3;
const FEED_VIDEO_MAX_PARALLEL = INITIAL_NATIVE_MEDIA_WARM_CONCURRENCY; // עד 3 קבצים במקביל | HYPER CORE TECH
const BOOT_MEDIA_CANDIDATE_TIMEOUT_MS = 4000;
const FEED_MEDIA_CANDIDATE_TIMEOUT_MS = 12000;
const MEDIA_HOST_PENALTY_MS = 60000;
const PUBLIC_MEDIA_HASH_HOSTS = ['blossom.band', 'blossom.nostr.build', 'files.sovbit.host'];
const PREFERRED_HASH_BLOSSOM_HOSTS = ['blossom.band', 'blossom.nostr.build'];
const DEPRIORITIZED_MEDIA_HOSTS = ['files.sovbit.host'];
// חלק מניעת כפילויות (videos.js) – מעקב אחרי וידאו שכבר בתור או הורדו | HYPER CORE TECH
const videoDownloadedOrQueued = new Set();

function isFeedHeavyWorkPaused() {
  return feedDownloadsPaused || feedWarmupPaused;
}

function tryResumeFeedHeavyWork(reason = 'resume') {
  if (isFeedHeavyWorkPaused()) return;
  console.log('[videos] feed video queue RESUMED', reason);
  try { pumpFeedWarmQueue(); } catch (_) {}
  processVideoDownloadQueue().catch((err) => {
    console.warn('[videos] resume download queue failed', err);
  });
}

function hasActiveChatFileTransfer() {
  try {
    const t = window.NostrApp && window.NostrApp.activeP2PTransfers;
    return t instanceof Map && t.size > 0;
  } catch (_) {
    return false;
  }
}

function maybeResumeFeedAfterChat() {
  if (isChatFeedWarmupActive()) return;
  if (hasActiveChatFileTransfer()) return;
  if (feedDownloadsPaused) return;
  setFeedWarmupPaused(false);
}

function setFeedDownloadsPaused(paused) {
  feedDownloadsPaused = !!paused;
  console.log('[videos] feed downloads', feedDownloadsPaused ? 'PAUSED (upload in progress)' : 'RESUMED');
  if (!feedDownloadsPaused) {
    maybeResumeFeedAfterChat();
    tryResumeFeedHeavyWork('upload-done');
  }
}

// חלק שיתוף (videos.js) – מצלמה/עורך פוסט פתוחים נחשבים כמו שיחות לצורך עצירת תור | HYPER CORE TECH
function isCameraOrComposeFeedHoldActive() {
  try {
    if (document.body && document.body.classList.contains('video-record-open')) return true;
  } catch (_) {}
  try {
    const rec = document.getElementById('videoRecordModal');
    if (rec && rec.classList.contains('is-visible')) return true;
  } catch (_) {}
  try {
    const compose = document.getElementById('composeModal');
    if (compose && compose.classList.contains('is-visible')) return true;
  } catch (_) {}
  return false;
}

// חלק שיחות (videos.js) – שיחה פעילה נחשבת כמו פאנל שיחות פתוח | HYPER CORE TECH
function isIncomingCallFeedHoldActive() {
  try {
    if (window.__sosIncomingCallActive) return true;
  } catch (_) {}
  try {
    if (document.body && document.body.classList.contains('sos-call-active')) return true;
  } catch (_) {}
  try {
    const params = new URLSearchParams(window.location.search || '');
    if (String(params.get('incomingCall') || '').trim()) return true;
  } catch (_) {}
  return false;
}

function isNzpFeedHoldActive() {
  try {
    if (document.body && document.body.classList.contains('nzp-open')) return true;
  } catch (_) {}
  return false;
}

// חלק עומס מכשיר (videos.js) – האם פאנל שיחות באמת פתוח (לא רק דגל ישן) | HYPER CORE TECH
function isChatFeedWarmupActive() {
  if (isIncomingCallFeedHoldActive()) return true;
  if (isCameraOrComposeFeedHoldActive()) return true;
  if (isNzpFeedHoldActive()) return true;
  try {
    const app = window.NostrApp || {};
    if (app.chatState && typeof app.chatState.isOpen === 'boolean') {
      return !!app.chatState.isOpen;
    }
  } catch (_) {}
  try {
    const panel = document.getElementById('chatPanel');
    if (panel && !panel.hasAttribute('hidden')) return true;
  } catch (_) {}
  return false;
}

// חלק עומס מכשיר (videos.js) – עצירה כשיחות/שיחה פעילה; חזרה רק כששניהם לא פעילים | HYPER CORE TECH
function syncFeedWarmupPauseWithChat(reason = 'sync') {
  if (isChatFeedWarmupActive() || hasActiveChatFileTransfer()) {
    if (!feedWarmupPaused) setFeedWarmupPaused(true);
    return;
  }
  if (feedDownloadsPaused) return;
  if (feedWarmupPaused) {
    console.log('[videos] clearing stale feedWarmupPaused — chat not open', { reason });
    setFeedWarmupPaused(false);
  }
}

// חלק עומס מכשיר (videos.js) – השהיית תור פיד/קאש בשיחות; מיזוג פוסטים ממשיך | HYPER CORE TECH
function setFeedWarmupPaused(paused) {
  const next = !!paused;
  if (!next && (isChatFeedWarmupActive() || hasActiveChatFileTransfer() || feedDownloadsPaused)) {
    feedWarmupPaused = true;
    console.log('[videos] feed video queue stays PAUSED (chat/file/camera/upload busy)');
    return;
  }
  if (feedWarmupPaused === next) return;
  feedWarmupPaused = next;
  console.log('[videos] feed video queue', feedWarmupPaused ? 'PAUSED (chat open)' : 'RESUMED (chat closed)');
  if (feedWarmupPaused) {
    try {
      if (typeof window.NostrApp?.pauseFeedMediaForChat === 'function') {
        window.NostrApp.pauseFeedMediaForChat('chat-open');
      }
    } catch (_) {}
  } else {
    try {
      if (typeof window.NostrApp?.resumeFeedMediaAfterChat === 'function') {
        window.NostrApp.resumeFeedMediaAfterChat();
      }
    } catch (_) {}
    tryResumeFeedHeavyWork('chat-closed');
  }
}

// הוספת וידאו לתור ההורדה הסדרתי
function addToVideoDownloadQueue(videoEl, url, hash, mirrors, fallbackFn) {
  // מניעת כפילויות רק אם אותו אלמנט עדיין מחובר — אחרת אחרי רינדור מחדש חייבים לטעון שוב | HYPER CORE TECH
  const key = hash || url;
  if (key && videoDownloadedOrQueued.has(key)) {
    const stillInDom = videoEl && videoEl.isConnected;
    if (stillInDom && videoEl.src) {
      return;
    }
    // אלמנט חדש אחרי refresh/rerender — מאפשרים טעינה מחדש
    videoDownloadedOrQueued.delete(key);
  }
  if (key) videoDownloadedOrQueued.add(key);
  
  videoDownloadQueue.push({ videoEl, url, hash, mirrors, fallbackFn });
  processVideoDownloadQueue();
}

// חלק קאש מקומי (videos.js) – הצמדה מיידית מ-IndexedDB בלי רשת | HYPER CORE TECH
async function tryAttachVideoFromLocalCache(videoEl, hash, blob) {
  if (!videoEl || !hash || typeof App.getCachedMedia !== 'function') return false;
  try {
    if (typeof App.whenMediaCacheReady === 'function') {
      await App.whenMediaCacheReady();
    }
    const cached = blob ? { blob } : await App.getCachedMedia(hash);
    if (!cached || !cached.blob) return false;
    const key = String(hash || '').trim().toLowerCase();
    const alreadyPlaying = !videoEl.paused && isFinite(videoEl.currentTime) && videoEl.currentTime > 0.25;
    if (key && videoEl.dataset.attachedHash === key && videoEl.src && alreadyPlaying) {
      return true;
    }
    const resumeAt = alreadyPlaying ? videoEl.currentTime : 0;
    videoEl.src = URL.createObjectURL(cached.blob);
    if (key) videoEl.dataset.attachedHash = key;
    if (alreadyPlaying && resumeAt > 0.25) {
      videoEl.addEventListener('loadedmetadata', () => {
        try {
          if (isFinite(videoEl.duration) && resumeAt < videoEl.duration) {
            videoEl.currentTime = resumeAt;
          }
          videoEl.play().catch(() => {});
        } catch (_) {}
      }, { once: true });
    }
    try { videoEl.load(); } catch (_) {}
    try {
      if (blob) return true;
      if (typeof App.recordP2PDownload === 'function') {
        App.recordP2PDownload('cache', hash);
      } else if (typeof window.updateP2PStatsUI === 'function') {
        window.updateP2PStatsUI('cache');
      }
    } catch (_) {}
    return true;
  } catch (err) {
    console.warn('[videos] local cache attach failed', err);
    return false;
  }
}

// The file from other users, if it starts to arrive soon. A slow one goes on in the background and is kept for sharing.
let feedFilesStarted = 0;
const USERS_START_MS = 2500;
const USERS_TOTAL_MS = 8000;

async function takeFileFromUsers(hash, mimeType, url) {
  if (!hash || typeof App.downloadFromUsers !== 'function') return null;
  let file;
  App.downloadFromUsers(hash, mimeType, url).then((f) => { file = f; }, () => { file = null; });
  const t0 = Date.now();
  while (file === undefined && Date.now() - t0 < (App.receivedFromUsers(hash) ? USERS_TOTAL_MS : USERS_START_MS)) {
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return file || null;
}

/** A picture of a post: from this device, from other users, and only then from the server. */
async function fillFeedImage(img, url) {
  const show = (src) => {
    if (img.src) return;
    img.src = src;
    img.alt = img.dataset.alt || '';
  };
  const hash = videoMediaHash({ mirrors: [url] });
  if (!hash) return show(url);
  const late = setTimeout(() => show(url), 4000);
  try {
    let file = (await App.getCachedMedia?.(hash))?.blob;
    if (!file && bootGate.released) file = await takeFileFromUsers(hash, 'image/webp', url);
    if (!file) {
      let res = await fetch(url, { mode: 'cors' }).catch(() => null);
      const own = App.CommunityServer?.fileUrl(hash);
      if (own && !res?.ok) res = await fetch(own, { mode: 'cors' });
      if (!res?.ok) throw new Error('HTTP ' + res?.status);
      file = await res.blob();
      App.registerFileAvailability?.(hash, file, file.type || 'image/webp')?.catch(() => {});
    }
    show(URL.createObjectURL(file));
  } catch (_) {
    show(url);
  }
  clearTimeout(late);
}

let feedImageObserver = null;

/** Starts when the post is up to two screens away. */
function loadFeedImage(img, url, alt) {
  img.dataset.alt = alt || '';
  if (!feedImageObserver) {
    feedImageObserver = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach(({ target }) => {
        feedImageObserver.unobserve(target);
        fillFeedImage(target, target.__sosUrl);
      });
    }, { root: document.querySelector('.videos-feed__viewport'), rootMargin: '200% 0px' });
  }
  img.__sosUrl = url;
  feedImageObserver.observe(img);
}

// ---- what background-keeper.js uses: the list, what was not seen yet, and the files of a post
const isOnDevice = (hash) => !!App.mediaCacheHashSet?.has?.(hash);

function postFiles(video) {
  const list = video?.videoUrl
    ? [{ hash: videoMediaHash(video), url: video.videoUrl, mirrors: video.mirrors, type: 'video/mp4' }]
    : (video?.imageUrls?.length ? video.imageUrls : [video?.imageUrl]).filter(Boolean)
      .map((url) => ({ hash: videoMediaHash({ mirrors: [url] }), url, mirrors: [], type: 'image/webp' }));
  return list.filter((f) => /^[0-9a-f]{64}$/.test(f.hash || ''));
}

async function keepPicture({ hash, url }) {
  for (const from of [url, App.CommunityServer?.fileUrl(hash)].filter(Boolean)) {
    try {
      const res = await fetch(from, { mode: 'cors', signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const file = await res.blob();
      const digest = new Uint8Array(await window.crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
      if (Array.from(digest).map((b) => b.toString(16).padStart(2, '0')).join('') !== hash) continue;
      await App.cacheMedia(from, hash, file, file.type || 'image/webp');
      Promise.resolve(App.registerFileAvailability?.(hash, file, file.type || 'image/webp')).catch(() => {});
      return file;
    } catch (_) {}
  }
  return null;
}


// חלק מדיה ציבורית (videos.js) – סדר מועמדים קנוני, בלי ניסיון כפול לאותו URL | HYPER CORE TECH
const mediaHostPenaltyUntil = new Map();

function mediaUrlHost(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; }
}

function isMediaHostPenalized(url) {
  const until = mediaHostPenaltyUntil.get(mediaUrlHost(url)) || 0;
  return until > Date.now();
}

function penalizeMediaHost(url) {
  const host = mediaUrlHost(url);
  if (host) mediaHostPenaltyUntil.set(host, Date.now() + MEDIA_HOST_PENALTY_MS);
}

function buildPublicMediaCandidates(url, hash, mirrors) {
  const h = String(hash || '').trim().toLowerCase();
  const validHash = /^[0-9a-f]{64}$/.test(h);
  const seen = new Set();
  const all = [];
  const add = (u) => {
    const s = typeof u === 'string' ? u.trim() : '';
    if (!/^https?:\/\//i.test(s) || seen.has(s)) return;
    seen.add(s);
    all.push(s);
  };
  add(url);
  sameFileOnly(mirrors, [h, url]).forEach(add);
  if (validHash) add(App.CommunityServer?.fileUrl(h));
  if (validHash) expandHashMediaUrls(h, url || '').forEach(add);
  const original = all[0] === url ? url : '';
  const hasHash = (u) => validHash && u.toLowerCase().includes(h);
  const isDeprioritized = (u) => DEPRIORITIZED_MEDIA_HOSTS.includes(mediaUrlHost(u));
  const isPreferredBlossom = (u) => hasHash(u) && PREFERRED_HASH_BLOSSOM_HOSTS.includes(mediaUrlHost(u));
  const isGenericHashHost = (u) => hasHash(u) && PUBLIC_MEDIA_HASH_HOSTS.includes(mediaUrlHost(u));
  // The address it was uploaded to, declared mirrors, then servers that may have a copy; sovbit is always last.
  const taken = new Set();
  const pick = (pred) => all.filter((u) => {
    if (taken.has(u) || isDeprioritized(u) || !pred(u)) return false;
    taken.add(u);
    return true;
  });
  const groups = [
    pick((u) => u === original),
    pick((u) => hasHash(u) && !isGenericHashHost(u)),
    pick(isPreferredBlossom),
    pick((u) => !isGenericHashHost(u)),
  ];
  groups.push(all.filter((u) => !taken.has(u)));
  const ordered = [].concat(...groups);
  // שרת שנכשל ב־503 / timeout לאחרונה — לסוף התור (יציב) | HYPER CORE TECH
  // A server that did not have the last files is asked last, also after one that was slow.
  const turn = (u) => (missesInRow.get(mediaUrlHost(u)) >= 3 ? 2 : isMediaHostPenalized(u) ? 1 : 0);
  return [0, 1, 2].flatMap((n) => ordered.filter((u) => turn(u) === n));
}

/** Addresses that answered "no such file" in this visit. */
const missingMediaUrls = new Set();
const missesInRow = new Map(); // server -> how many of the last files it did not have

function noteMissing(url) {
  if (missingMediaUrls.has(url)) return;
  missingMediaUrls.add(url);
  const host = mediaUrlHost(url);
  missesInRow.set(host, (missesInRow.get(host) || 0) + 1);
}

function probePublicMediaStatus(url) {
  if (typeof fetch !== 'function' || typeof AbortController === 'undefined') return Promise.resolve('transient');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2000);
  return fetch(url, { method: 'HEAD', mode: 'cors', cache: 'no-store', signal: ctrl.signal })
    .then((res) => {
      if (res.status === 404 || res.status === 410) {
        noteMissing(url);
        return 'missing';
      }
      if (res.ok) return 'invalid';
      return 'transient';
    })
    .catch(() => 'transient')
    .finally(() => clearTimeout(timer));
}

function tryPublicMediaCandidate(videoEl, url, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      videoEl.removeEventListener('loadedmetadata', onOk);
      videoEl.removeEventListener('error', onBad);
      resolve(result);
    };
    const onOk = () => finish('ok');
    const onBad = () => finish('error');
    timer = setTimeout(() => finish('timeout'), timeoutMs);
    videoEl.addEventListener('loadedmetadata', onOk);
    videoEl.addEventListener('error', onBad);
    try {
      videoEl.src = url;
      videoEl.load();
    } catch (_) {
      finish('error');
    }
  });
}

// stream-first: ה־src מוזרם מיד; שמירה קבועה במטמון רצה ברקע (העברה כפולה מודעת) | HYPER CORE TECH
async function resolvePublicFeedMedia(videoEl, url, hash, mirrors) {
  if (!videoEl) return false;
  const candidates = buildPublicMediaCandidates(url, hash, mirrors);
  const card = typeof videoEl.closest === 'function' ? videoEl.closest('[data-event-id]') : null;
  const id8 = String(card?.getAttribute('data-event-id') || '').slice(0, 8);
  const timeoutMs = bootGate.released ? FEED_MEDIA_CANDIDATE_TIMEOUT_MS : BOOT_MEDIA_CANDIDATE_TIMEOUT_MS;
  const outcomes = [];
  videoEl.dataset.sosResolving = '1';
  try {
    for (let idx = 0; idx < candidates.length; idx += 1) {
      const candidate = candidates[idx];
      if (missingMediaUrls.has(candidate)) {
        outcomes.push(Promise.resolve('missing'));
        continue;
      }
      let ref = '';
      try {
        const u = new URL(candidate);
        ref = u.hostname + '/…' + u.pathname.slice(-16);
      } catch (_) {}
      console.log('[videos] media candidate', { id8, idx, total: candidates.length, ref });
      const result = await tryPublicMediaCandidate(videoEl, candidate, timeoutMs);
      if (result === 'ok') {
        missesInRow.delete(mediaUrlHost(candidate));
        videoEl.dataset.mediaSource = candidate;
        delete videoEl.dataset.sosResolving;
        armViewDrivenMediaPersist(videoEl, candidate, hash);
        return true;
      }
      if (result === 'timeout') {
        penalizeMediaHost(candidate);
        outcomes.push(Promise.resolve('transient'));
      } else {
        outcomes.push(probePublicMediaStatus(candidate).then((status) => {
          if (status === 'transient') penalizeMediaHost(candidate);
          return status;
        }));
      }
    }
    const statuses = await Promise.all(outcomes);
    const exhausted = statuses.length > 0 && statuses.every((s) => s === 'missing' || s === 'invalid');
    videoEl.__sosResolveError = new Error(exhausted ? 'media-candidates-exhausted' : 'media-candidates-transient-timeout');
    console.warn('[videos] media candidates failed', { id8, exhausted, statuses });
  } finally {
    delete videoEl.dataset.sosResolving;
  }
  try {
    videoEl.removeAttribute('src');
    videoEl.load();
  } catch (_) {}
  try { videoEl.dispatchEvent(new Event('error')); } catch (_) {}
  return false;
}

const SERVER_FILE_MAX_BYTES = 25 * 1024 * 1024;
const PATIENT_FILE_MAX_BYTES = 80 * 1024 * 1024; // in the background, when nobody waits for the video
const streamOnlyHosts = new Set();   // servers that do not let the page keep the file
let slowUntil = 0;                   // on a slow connection videos are streamed, so that they are ready to watch sooner
const SLOW_MS = 60000;
const streamedForSpeed = new Set();  // files that were too slow to wait for; not downloaded a second time

/**
 * The whole file from the server, once: the same copy is played, kept and shared with other users.
 * When it is not about to finish — on the first screen (`quick`) or on a slow connection — null, and the video is streamed.
 * `patient`: nobody waits for it (background-keeper.js), so a slow or large file is finished and every address is tried.
 */
async function downloadServerFileOnce(url, hash, mirrors, quick, patient = false) {
  const maxBytes = patient ? PATIENT_FILE_MAX_BYTES : SERVER_FILE_MAX_BYTES;
  const stallMs = patient ? 30000 : 12000;
  if (!hash || !window.crypto?.subtle || typeof App.cacheMedia !== 'function' || isSaveDataRequested()) return null;
  if (!patient && Date.now() < slowUntil) {
    streamedForSpeed.add(hash);
    return null;
  }
  for (const candidate of buildPublicMediaCandidates(url, hash, mirrors)) {
    if (missingMediaUrls.has(candidate)) continue;
    const host = mediaUrlHost(candidate);
    if ((/primal\.net$/i.test(host) && !window.SosBackground?.fetchesFiles) || streamOnlyHosts.has(host)) {
      if (patient) continue;
      return null;
    }
    const ctrl = new AbortController();
    let timer = setTimeout(() => ctrl.abort(), quick ? 1200 : stallMs);
    try {
      const res = await fetch(candidate, { mode: 'cors', signal: ctrl.signal });
      if (res.status === 404 || res.status === 410) {
        noteMissing(candidate);
        continue;
      }
      if (!res.ok || !res.body) {
        penalizeMediaHost(candidate);
        continue;
      }
      const size = Number(res.headers.get('content-length') || 0);
      if (size > maxBytes) {
        ctrl.abort();
        return null;
      }
      const reader = res.body.getReader();
      const parts = [];
      const startedAt = Date.now();
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        clearTimeout(timer);
        timer = setTimeout(() => ctrl.abort(), stallMs);
        const spent = Date.now() - startedAt;
        if (got > maxBytes || (!patient && spent > (quick ? 400 : 800) && (!size || (spent * (size - got)) / got > (quick ? 900 : 6000)))) {
          ctrl.abort();
          if (got <= maxBytes) {
            slowUntil = Date.now() + SLOW_MS;
            streamedForSpeed.add(hash);
          }
          return null;
        }
      }
      const type = res.headers.get('content-type') || '';
      const blob = new Blob(parts, { type: /^video\//i.test(type) ? type : /\.webm(\?|$)/i.test(candidate) ? 'video/webm' : 'video/mp4' });
      const digest = await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      if (Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('') !== hash) continue;
      await App.cacheMedia(candidate, hash, blob, blob.type, { pinned: true });
      Promise.resolve(App.registerFileAvailability?.(hash, blob, blob.type)).catch(() => {});
      App.recordP2PDownload?.('blossom', hash);
      missesInRow.delete(host);
      return blob;
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (quick) {
          slowUntil = Date.now() + SLOW_MS;
          streamedForSpeed.add(hash);
        } else penalizeMediaHost(candidate);
      } else {
        streamOnlyHosts.add(host);
      }
      if (patient) continue;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/** Plays a downloaded file; false when this browser refuses it, and then it is streamed. */
async function playDownloadedFile(videoEl, hash, blob) {
  videoEl.dataset.sosResolving = '1';
  try {
    const ok = (await tryPublicMediaCandidate(videoEl, URL.createObjectURL(blob), 8000)) === 'ok';
    if (ok) videoEl.dataset.attachedHash = hash;
    return ok;
  } finally {
    delete videoEl.dataset.sosResolving;
  }
}

// שמירה קבועה רק לסרטון שנצפה (ממורכז ומתנגן), עם אימות SHA-256 לפני כתיבה למטמון | HYPER CORE TECH
const BACKGROUND_PERSIST_QUEUE_MAX = 3;
const BACKGROUND_PERSIST_SESSION_BYTE_BUDGET = 160 * 1024 * 1024;
const BACKGROUND_PERSIST_MAX_BYTES = 80 * 1024 * 1024;
const backgroundPersistQueue = [];
const backgroundPersistSeen = new Set();
let backgroundPersistActive = false;
let backgroundPersistActiveHash = '';
let backgroundPersistRetryTimer = null;
let backgroundPersistSessionBytes = 0;

function isSaveDataRequested() {
  try { return navigator.connection?.saveData === true; } catch (_) { return false; }
}

function armViewDrivenMediaPersist(videoEl, url, hash) {
  if (!videoEl || typeof videoEl.addEventListener !== 'function') return;
  if (videoEl.__sosPersistOnPlaying) videoEl.removeEventListener('playing', videoEl.__sosPersistOnPlaying);
  const onPlaying = () => {
    if (videoEl.dataset.mediaSource !== url) {
      videoEl.removeEventListener('playing', onPlaying);
      return;
    }
    const card = typeof videoEl.closest === 'function' ? videoEl.closest('.videos-feed__card') : null;
    // תצוגה מקדימה / חימום של כרטיס לא ממורכז לא מפעילים הורדה מלאה ברקע | HYPER CORE TECH
    if (!card || !card.isConnected || !bootGate.released || getCenteredFeedCard() !== card) return;
    videoEl.removeEventListener('playing', onPlaying);
    videoEl.__sosPersistOnPlaying = null;
    scheduleBackgroundMediaPersist(url, hash);
  };
  videoEl.__sosPersistOnPlaying = onPlaying;
  videoEl.addEventListener('playing', onPlaying);
}

function scheduleBackgroundMediaPersist(url, hash) {
  const h = String(hash || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(h) || !/^https?:\/\//i.test(String(url || ''))) return;
  if (/primal\.net/i.test(url) || isSaveDataRequested()) return;
  if (backgroundPersistSessionBytes >= BACKGROUND_PERSIST_SESSION_BYTE_BUDGET) return;
  if (backgroundPersistSeen.has(h) || backgroundPersistActiveHash === h || isVideoHashCached({ hash: h })) return;
  while (backgroundPersistQueue.length >= BACKGROUND_PERSIST_QUEUE_MAX) {
    const dropped = backgroundPersistQueue.shift();
    if (dropped) backgroundPersistSeen.delete(dropped.hash);
  }
  backgroundPersistSeen.add(h);
  backgroundPersistQueue.push({ url, hash: h });
  console.log('[videos] background persist scheduled', { hash: h.slice(0, 12), queued: backgroundPersistQueue.length });
  pumpBackgroundMediaPersist();
}

async function pumpBackgroundMediaPersist() {
  if (backgroundPersistActive || !backgroundPersistQueue.length) return;
  if (!bootGate.released || isFeedHeavyWorkPaused()) {
    if (!backgroundPersistRetryTimer) {
      backgroundPersistRetryTimer = setTimeout(() => {
        backgroundPersistRetryTimer = null;
        pumpBackgroundMediaPersist();
      }, 2000);
    }
    return;
  }
  if (typeof App.cacheMedia !== 'function' || !window.crypto?.subtle || isSaveDataRequested()) {
    backgroundPersistQueue.length = 0;
    return;
  }
  backgroundPersistActive = true;
  try {
    while (backgroundPersistQueue.length && !isFeedHeavyWorkPaused()) {
      if (backgroundPersistSessionBytes >= BACKGROUND_PERSIST_SESSION_BYTE_BUDGET) {
        backgroundPersistQueue.length = 0;
        break;
      }
      const { url, hash } = backgroundPersistQueue.shift();
      if (isVideoHashCached({ hash })) continue;
      backgroundPersistActiveHash = hash;
      if (await App.downloadFromUsers?.(hash, 'video/mp4', url).catch(() => null)) continue;
      if (streamedForSpeed.has(hash)) continue;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60000);
      try {
        const res = await fetch(url, { mode: 'cors', signal: ctrl.signal });
        if (!res.ok) continue;
        const declaredLen = Number(res.headers.get('content-length') || 0);
        if (declaredLen > BACKGROUND_PERSIST_MAX_BYTES
          || backgroundPersistSessionBytes + declaredLen > BACKGROUND_PERSIST_SESSION_BYTE_BUDGET) {
          ctrl.abort();
          continue;
        }
        const blob = await res.blob();
        backgroundPersistSessionBytes += blob.size;
        if (!blob.size || blob.size > BACKGROUND_PERSIST_MAX_BYTES) continue;
        const digest = await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
        if (hex !== hash) {
          console.warn('[videos] background persist hash mismatch', { hash: hash.slice(0, 12) });
          continue;
        }
        await App.cacheMedia(url, hash, blob, blob.type || 'video/mp4', { pinned: true });
        if (typeof App.registerFileAvailability === 'function') {
          Promise.resolve(App.registerFileAvailability(hash, blob, blob.type || 'video/mp4')).catch(() => {});
        }
      } catch (_) {
        // כשל רקע לא משפיע על הכרטיס שכבר מוזרם | HYPER CORE TECH
      } finally {
        clearTimeout(timer);
        backgroundPersistActiveHash = '';
      }
    }
  } finally {
    backgroundPersistActive = false;
  }
  if (backgroundPersistQueue.length) pumpBackgroundMediaPersist();
}

// עיבוד תור — עד 3 במקביל | HYPER CORE TECH
async function processVideoDownloadQueue() {
  if (isProcessingVideoQueue || videoDownloadQueue.length === 0) return;
  // בית בלי שיחות — לא נשארים תקועים על pause ישן | HYPER CORE TECH
  syncFeedWarmupPauseWithChat('download-queue');
  if (isFeedHeavyWorkPaused()) {
    console.log('[videos] download queue waiting —', feedWarmupPaused ? 'chat open' : 'upload in progress');
    return;
  }

  isProcessingVideoQueue = true;

  // פיד ציבורי: בלי חיפוש עמיתים לפני הצגה ראשונה — מטמון מקומי ואז מועמדי HTTP | HYPER CORE TECH
  const totalInQueue = videoDownloadQueue.length;
  let processedCount = 0;
  console.log(`%c╔════════════════════════════════════════╗`, 'color: #4CAF50; font-weight: bold');
  console.log(`%c║  🎬 תור וידאו (${FEED_VIDEO_MAX_PARALLEL} במקביל) ║`, 'color: #4CAF50; font-weight: bold');
  console.log(`%c╚════════════════════════════════════════╝`, 'color: #4CAF50; font-weight: bold');

  const runOne = async (item) => {
    const { videoEl, url, hash, mirrors } = item;
    const loadedFromCache = await tryAttachVideoFromLocalCache(videoEl, hash);
    if (!loadedFromCache) {
      try {
        // The first two files of a visit come straight from the server; the next ones are loaded ahead, so users come first.
        feedFilesStarted += 1;
        const key = videoMediaHash({ hash, mirrors: [url] });
        const file = bootGate.released || feedFilesStarted > 2 ? await takeFileFromUsers(key, 'video/mp4', url) : null;
        if (!file || !(await tryAttachVideoFromLocalCache(videoEl, key, file))) {
          const own = await downloadServerFileOnce(url, key, mirrors, !bootGate.released);
          if (!own || !(await playDownloadedFile(videoEl, key, own))) await resolvePublicFeedMedia(videoEl, url, hash, mirrors);
        }
      } catch (err) {
        console.warn('[videos] public media resolve failed', err);
      }
    }
    try {
      const card = videoEl && typeof videoEl.closest === 'function'
        ? videoEl.closest('.videos-feed__card[data-event-id]')
        : null;
      const id = card && card.getAttribute('data-event-id');
      if (id) mountParkedFeedCard(id);
    } catch (_) {}
    return loadedFromCache;
  };

  const inFlight = new Set();

  while ((videoDownloadQueue.length > 0 || inFlight.size > 0) && !isFeedHeavyWorkPaused()) {
    while (
      videoDownloadQueue.length > 0 &&
      inFlight.size < FEED_VIDEO_MAX_PARALLEL &&
      !isFeedHeavyWorkPaused()
    ) {
      const item = videoDownloadQueue.shift();
      processedCount += 1;
      const p = runOne(item).finally(() => inFlight.delete(p));
      inFlight.add(p);
      if (videoDownloadQueue.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, BOOTSTRAP_VIDEO_DELAY));
      }
      // אם ההורדה איטית — ממשיכים לפתוח את הבא עד המקסימום | HYPER CORE TECH
      if (
        inFlight.size >= 1 &&
        typeof App.shouldPipelineNextFeedDownload === 'function' &&
        App.shouldPipelineNextFeedDownload()
      ) {
        continue;
      }
    }
    if (inFlight.size === 0) break;
    await Promise.race([...inFlight]);
  }

  console.log(`%c╔════════════════════════════════════════╗`, 'color: #4CAF50; font-weight: bold');
  console.log(`%c║  ✅ תור וידאו הושלם - ${processedCount}/${totalInQueue}    ║`, 'color: #4CAF50; font-weight: bold');
  console.log(`%c╚════════════════════════════════════════╝`, 'color: #4CAF50; font-weight: bold');

  isProcessingVideoQueue = false;
  if (!isFeedHeavyWorkPaused() && videoDownloadQueue.length > 0) {
    processVideoDownloadQueue().catch(() => {});
  }
}

// המתנה לטעינת App והפיד
function waitForApp() {
  return new Promise((resolve) => {
    let attempts = 0;
    const maxAttempts = 100;

    const checkApp = () => {
      attempts++;
      // ממתין ל-pool ול-relayUrls מוכנים; לא תלוי ב-postsById
      if (window.NostrApp && window.NostrApp.pool && Array.isArray(window.NostrApp.relayUrls)) {
        console.log('[videos] waitForApp: pool+relays ready', { relays: window.NostrApp.relayUrls?.length || 0 });
        resolve(window.NostrApp);
      } else if (attempts >= maxAttempts) {
        console.warn('[videos] waitForApp: App לא נטען אחרי', maxAttempts, 'ניסיונות');
        resolve(window.NostrApp || {});
      } else {
        setTimeout(checkApp, 200);
      }
    };

    checkApp();
  });
}

// חלק יאללה וידאו (videos.js) – חיבור בקרי מדיה (Play/Pause)
function wireMediaControls(root = document) {
  const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
  scope.querySelectorAll('.videos-feed__media').forEach((mediaDiv) => {
    if (mediaDiv.dataset.mediaControlsWired === 'true') return;
    mediaDiv.dataset.mediaControlsWired = 'true';

    const toggleBtn = mediaDiv.querySelector('[data-play-toggle]');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (mediaDiv.dataset.state === 'playing') {
          pauseMedia(mediaDiv, { resetThumb: false, manual: true });
        } else {
          playMedia(mediaDiv, { manual: true });
        }
      });
    }

    // לחיצה על אזור המדיה תחליף בין ניגון להפסקה ידנית (ללא כפתור)
    mediaDiv.addEventListener('click', (event) => {
      // אם לחצו על כפתור ייעודי או דילוג או זמן, לא להפעיל את הטוגל
      if (event.target.closest('[data-play-toggle]') || event.target.closest('.video-time-display') || event.target.closest('.videos-live-fs-btn') || event.target.closest('.videos-live-fs-close') || event.target.closest('.videos-game-fs-btn') || event.target.closest('.videos-game-release-btn') || event.target.closest('.videos-game-fs-close') || event.target.closest('.videos-game-fs-edge') || event.target.closest('.videos-feed__game-scroll-shield') || event.target.closest('.videos-feed__game-scroll-lane') || event.target.closest('.videos-feed__game-stage') || event.target.closest('.videos-feed__game-iframe') || event.target.closest('[data-game-tap-zone]')) return;
      if (mediaDiv.dataset.state === 'playing') {
        pauseMedia(mediaDiv, { resetThumb: false, manual: true });
      } else {
        playMedia(mediaDiv, { manual: true });
      }
    });
  });
}

// חלק יאללה וידאו (videos.js) – הפעלה אוטומטית של הווידאו הראשון לפי סדר כרונולוגי | HYPER CORE TECH
function autoPlayFirstVideo() {
  if (bootGate.active && !bootGate.released) return;
  if (!selectors.stream) return;
  const ordered = getDisplayVideos();
  const firstId = ordered[0]?.id;
  let firstCard = null;
  if (firstId) {
    firstCard = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${firstId}"]`);
  }
  if (!firstCard) {
    // דילוג על LoadNug / כרטיסים בלי event-id
    firstCard = Array.from(selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]'))[0] || null;
  }
  if (!firstCard) return;
  const mediaDiv = firstCard.querySelector('.videos-feed__media');
  if (!mediaDiv) return;
  // יוטיוב ראשון: play אחד; seek רק בפעם הראשונה (ytNeedsRestart) | HYPER CORE TECH
  if (mediaDiv.dataset.mediaType === 'youtube') {
    mediaDiv.dataset.ytNeedsRestart = '1';
    prepareYouTubeMedia(mediaDiv);
  }
  playMedia(mediaDiv, { manual: false, priority: true });
  try { prefetchNeighborLiveChannels(firstCard); } catch (_) {}
}

function getCenteredFeedCard() {
  const viewport = document.querySelector('.videos-feed__viewport');
  const stream = selectors.stream || document.getElementById('videosStream');
  if (!stream) return null;
  const cards = Array.from(stream.querySelectorAll('.videos-feed__card[data-event-id]'));
  if (!cards.length) return null;
  if (!viewport) return cards[0];
  const mid = viewport.scrollTop + viewport.clientHeight / 2;
  return cards.find((card) => {
    const top = card.offsetTop;
    const bottom = top + card.offsetHeight;
    return mid >= top && mid <= bottom;
  }) || cards[0];
}

// חלק זיהוי פיד (videos.js) – אחרי replaceState ה־pathname הוא "/" ולכן לא סומכים עליו | HYPER CORE TECH
function isOnVideosFeedPage() {
  try {
    if (document.body && document.body.classList.contains('videos-page')) return true;
  } catch (_) {}
  if (document.getElementById('videosStream')) return true;
  if (document.querySelector('.videos-feed')) return true;
  const path = String(window.location.pathname || '');
  if (path.includes('videos.html') || path.endsWith('/videos')) return true;
  return false;
}

// חלק חזרה מ־overlay (videos.js) – ממשיכים את הפוסט שבמרכז המסך, בלי רענון | HYPER CORE TECH
function resumeCenteredFeedVideo() {
  // LoadNug שנשאר ב-DOM אחרי שיחה מ־APK מסתיר את כל הכרטיסים (:has) | HYPER CORE TECH
  try {
    const stuckNug = document.getElementById('sosLoadNugOverlay');
    if (stuckNug) {
      try { stuckNug.remove(); } catch (_) {}
      try { document.body.classList.remove('videos-boot-loading'); } catch (_) {}
      bootGate.active = false;
      bootGate.released = true;
      bootGate.releasePromise = null;
    }
  } catch (_) {}
  if (bootGate.active && !bootGate.released) return;
  globalAutoplayEnabled = true;
  updateGlobalStopClass();
  const active = getCenteredFeedCard();
  if (!active) return;
  const mediaDiv = active.querySelector('.videos-feed__media');
  if (mediaDiv) {
    playMedia(mediaDiv, { manual: false, priority: true });
    console.log('[videos] resumed centered feed video', { id: active.getAttribute('data-event-id') });
  }
}

/**
 * אחרי שיחה נכנסת מ־APK האתחול נקטע – מנקים LoadNug/דגלים ומכינים את הפיד מחדש | HYPER CORE TECH
 */
function recoverFeedUiAfterCall(reason = 'after-call') {
  console.log('[videos] recoverFeedUiAfterCall', reason);
  try {
    document.body.classList.remove('sos-call-active', 'sos-deeplink-chat', 'videos-boot-loading');
    document.documentElement.removeAttribute('data-sos-deeplink');
  } catch (_) {}
  try {
    if (typeof App.clearSosDeepLinkFlags === 'function') App.clearSosDeepLinkFlags();
  } catch (_) {}
  try {
    bootGate.active = false;
    bootGate.released = true;
    bootGate.releasePromise = null;
    bootGate.holdUntil = 0;
  } catch (_) {}
  try {
    const ov = document.getElementById('sosLoadNugOverlay');
    if (ov) ov.remove();
  } catch (_) {}
  try {
    if (window.SOSLoadNug && typeof window.SOSLoadNug.signalReady === 'function') {
      window.SOSLoadNug.signalReady();
    }
  } catch (_) {}
  try {
    hideLoadingAnimation({ force: true });
    hideSoftFeedLoading();
  } catch (_) {}

  try {
    document.querySelectorAll('.videos-feed__media[data-media-pending="1"]').forEach((mediaDiv) => {
      const videoEl = mediaDiv.querySelector('video');
      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        revealVideoSurface(mediaDiv, videoEl);
      }
    });
  } catch (_) {}

  // אם דף שיחות פתוח – רק מכינים; בלי autoplay מאחורי השיחות | HYPER CORE TECH
  let chatOpen = false;
  try {
    chatOpen = document.body.classList.contains('chat-overlay-open')
      || !!(document.getElementById('chatPanel') && !document.getElementById('chatPanel').hasAttribute('hidden'));
  } catch (_) {}
  if (chatOpen) return;

  globalAutoplayEnabled = true;
  updateGlobalStopClass();
  try { resumeCenteredFeedVideo(); } catch (_) {}
}

// חלק בית (videos.js) – לחיצה 1: סגירת overlay / רמז; לחיצה 2: רענון חם בלבד | HYPER CORE TECH
const HOME_REFRESH_ARM_MS = 4500;
const HOME_ACTION_DEBOUNCE_MS = 450; // WebView לעיתים יורה 2 clicks מאותו מגע | HYPER CORE TECH
const HOME_ARM_GUARD_MS = 500; // אחרי לחיצה 1 לא מאפשרים refresh מיידי מ־double-fire | HYPER CORE TECH
let homeRefreshArmedUntil = 0;
let homeRefreshArmedAt = 0;
let homeRefreshHintTimer = null;
let lastHomeActionInvokeAt = 0;

function clearHomeRefreshArm() {
  homeRefreshArmedUntil = 0;
  homeRefreshArmedAt = 0;
  if (homeRefreshHintTimer) {
    clearTimeout(homeRefreshHintTimer);
    homeRefreshHintTimer = null;
  }
  document.querySelectorAll('.videos-home-refresh-hint').forEach((el) => {
    try { el.remove(); } catch (_) {}
  });
}

function showHomeRefreshHint() {
  document.querySelectorAll('.videos-home-refresh-hint').forEach((el) => {
    try { el.remove(); } catch (_) {}
  });
  if (homeRefreshHintTimer) {
    clearTimeout(homeRefreshHintTimer);
    homeRefreshHintTimer = null;
  }
  const card = getCenteredFeedCard();
  const host = card || document.querySelector('.videos-feed__viewport') || document.body;
  const hint = document.createElement('div');
  hint.className = 'videos-home-refresh-hint';
  hint.setAttribute('role', 'status');
  hint.setAttribute('aria-live', 'polite');
  hint.innerHTML = '<span>לחיצה נוספת על דף הבית תרענן את הפיד</span>';
  host.appendChild(hint);
  requestAnimationFrame(() => {
    try { hint.classList.add('is-visible'); } catch (_) {}
  });
  const now = Date.now();
  homeRefreshArmedAt = now;
  homeRefreshArmedUntil = now + HOME_REFRESH_ARM_MS;
  homeRefreshHintTimer = setTimeout(() => {
    clearHomeRefreshArm();
  }, HOME_REFRESH_ARM_MS);
}

function markHomeNavActive() {
  try {
    document.querySelectorAll('.primary-nav [data-nav]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-nav') === 'videos');
    });
  } catch (_) {}
}

/**
 * התנהגות אחידה ללחיצת בית — לעולם בלי location.href / LoadNug בלחיצה 1:
 * - פרופיל / התראות פתוחים → סוגר בלבד + ממשיך את אותו פוסט
 * - שיחות פתוחות → סוגר (לחיצה 1) ואז אותו soft-refresh של לחיצה 2, בלי LoadNug
 * - IPTV / משחקים / פוסטים שלי → יציאה לפיד הראשי בלבד (בלי רמז רענון)
 * - על הפיד הראשי בלבד: לחיצה ראשונה = רמז; לחיצה שנייה = soft-refresh חם
 */
function handleHomeButtonAction() {
  const now = Date.now();
  if (now - lastHomeActionInvokeAt < HOME_ACTION_DEBOUNCE_MS) {
    console.log('[videos] Home debounced', { ms: now - lastHomeActionInvokeAt });
    return 'debounced';
  }
  lastHomeActionInvokeAt = now;

  try { document.body.classList.add('videos-page'); } catch (_) {}

  const App = window.NostrApp || {};
  markHomeNavActive();

  const hadOverlay = areFeedOverlaysOpen();
  if (hadOverlay) {
    if (isNzpFeedHoldActive()) {
      requestCloseNzpGame(null);
      return 'nzp-confirm';
    }
    let fromChat = false;
    try {
      fromChat = !!(
        document.body.classList.contains('chat-overlay-open')
        || (App.chatState && App.chatState.isOpen)
        || (document.getElementById('chatPanel') && !document.getElementById('chatPanel').hasAttribute('hidden'))
      );
    } catch (_) {}
    clearHomeRefreshArm();
    try {
      if (typeof App.closeExplorePanel === 'function') App.closeExplorePanel();
      if (typeof App.closeAllOverlays === 'function') App.closeAllOverlays();
    } catch (_) {}
    resumeCenteredFeedVideo();
    if (fromChat) {
      const refreshFn = App.softRefreshVideosFeed || window.softRefreshVideosFeed || softRefreshVideosFeed;
      if (typeof refreshFn === 'function') {
        console.log('[videos] Home from chat — same as second Home tap');
        refreshFn({ preferWarm: true, fromHome: true, fromChatHome: true });
        return 'closed-overlay-refresh';
      }
    }
    console.log('[videos] Home closed overlay — no refresh');
    return 'closed-overlay';
  }

  // IPTV / משחקים / פוסטים שלי / במעקב — לחיצה אחת מחזירה לבית, בלי הודעת רענון | HYPER CORE TECH
  const mode = state && state.feedMode;
  if (mode === 'live-tv' || mode === 'games' || mode === 'own-posts' || mode === 'following') {
    clearHomeRefreshArm();
    try {
      if (mode === 'live-tv' && typeof App.exitLiveTvFeedMode === 'function') {
        App.exitLiveTvFeedMode();
      } else if (mode === 'games' && typeof App.exitGamesFeedMode === 'function') {
        App.exitGamesFeedMode();
      } else if (mode === 'own-posts' && typeof App.exitOwnPostsFeedMode === 'function') {
        App.exitOwnPostsFeedMode({ reopenProfile: false });
      } else if (mode === 'following' && typeof App.exitFollowingFeedMode === 'function') {
        App.exitFollowingFeedMode();
      }
    } catch (_) {}
    try { resumeCenteredFeedVideo(); } catch (_) {}
    console.log('[videos] Home exited special feed mode — no refresh hint', { mode });
    return 'closed-feed-mode';
  }

  // לחיצה שנייה אחרי הרמז — רק בדף הבית (feedMode all) | HYPER CORE TECH
  if (homeRefreshArmedUntil > 0 && now < homeRefreshArmedUntil) {
    if (now - homeRefreshArmedAt < HOME_ARM_GUARD_MS) {
      console.log('[videos] Home second-tap ignored (arm guard)');
      return 'arm-guard';
    }
    clearHomeRefreshArm();
    // תמיד warm אם יש תוכן על המסך — לא LoadNug | HYPER CORE TECH
    const refreshFn = App.softRefreshVideosFeed || window.softRefreshVideosFeed || softRefreshVideosFeed;
    if (typeof refreshFn === 'function') {
      console.log('[videos] Home second tap — soft refresh (prefer warm)');
      refreshFn({ preferWarm: true, fromHome: true });
      return 'refresh';
    }
    return 'refresh-missing';
  }

  showHomeRefreshHint();
  console.log('[videos] Home first tap on main feed — armed refresh hint', { version: VIDEOS_CODE_VERSION });
  return 'armed';
}

function areFeedOverlaysOpen() {
  // לא לקרוא ל-App.areFeedOverlaysOpen אם זה אנחנו — מונע רקורסיה אחרי overwrite | HYPER CORE TECH
  if (document.body.classList.contains('chat-overlay-open')) return true;
  try {
    const App = window.NostrApp || {};
    if (App.chatState && App.chatState.isOpen) return true;
    const navCheck = App.areFeedOverlaysOpen;
    if (typeof navCheck === 'function' && navCheck !== areFeedOverlaysOpen) {
      return !!navCheck();
    }
  } catch (_) {}
  const ids = ['profilePanel', 'publicProfilePanel', 'gamesPanel', 'nzpPanel', 'chatPanel', 'notificationsPanel', 'explorePanel'];
  if (document.body.classList.contains('explore-panel-open')) return true;
  if (document.body.classList.contains('videos-comments-open')) return true;
  if (document.querySelector('.videos-comments-overlay')) return true;
  return ids.some((id) => {
    const el = document.getElementById(id);
    if (!el || el.hidden || el.hasAttribute('hidden')) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    } catch (_) {}
    return true;
  });
}

// חלק בית (videos.js) – מאזין capture מוקדם (לפני navigation.js bubble) | HYPER CORE TECH
let homeCaptureBound = false;
function bindHomeNavCaptureOnce() {
  if (homeCaptureBound) return;
  homeCaptureBound = true;
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const homeNav = target.closest('.primary-nav [data-nav="videos"]');
    if (!homeNav) return;
    if (!isOnVideosFeedPage()) return;

    event.preventDefault();
    event.stopPropagation();
    try { event.stopImmediatePropagation(); } catch (_) {}
    handleHomeButtonAction();
  }, true);
}
try {
  bindHomeNavCaptureOnce();
} catch (_) {}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    try {
      document.body.classList.add('videos-page');
      bindHomeNavCaptureOnce();
    } catch (_) {}
  });
} else {
  try { document.body.classList.add('videos-page'); } catch (_) {}
}

// חלק יאללה וידאו (videos.js) – איפוס התחלה בגלילה (כמו טיקטוק) — מונע seek כבד בחזרה לפוסט | HYPER CORE TECH
function resetFeedVideoToStart(videoEl) {
  if (!videoEl) return;
  try {
    if (!(isFinite(videoEl.currentTime) && videoEl.currentTime > 0.05)) return;
    if (typeof videoEl.fastSeek === 'function') {
      try { videoEl.fastSeek(0); } catch (_) { videoEl.currentTime = 0; }
    } else {
      videoEl.currentTime = 0;
    }
  } catch (_) {}
}

// חלק יאללה וידאו (videos.js) – הפעלת מדיה עבור כרטיס נתון
function playMedia(mediaDiv, { manual = false, priority = false } = {}) {
  if (!mediaDiv) return;

  // בזמן סטודיו שידור חי — לא מפעילים וידאו מהפיד ברקע | HYPER CORE TECH
  if (document.body.classList.contains('live-studio-open')) {
    return;
  }

  // דף שיחות/overlay פתוח — לא מנגנים פיד ברקע (גם אחרי פוסט חדש) | HYPER CORE TECH
  if (!manual) {
    try {
      if (typeof areFeedOverlaysOpen === 'function' && areFeedOverlaysOpen()) return;
    } catch (_) {}
  }

  // בזמן דף טעינה – לא מנגנים מאחורי המסך; נתחיל מיד אחרי הסגירה | HYPER CORE TECH
  if (bootGate.active && !bootGate.released && !manual) {
    return;
  }
  
  // אם זו לחיצה ידנית - מפעילים מצב PLAY גלובלי
  if (manual) {
    globalAutoplayEnabled = true;
    updateGlobalStopClass();
  }

  // פיד LIVE TV תמיד מנגן (כמו משחקים) – לא נתקעים ב־STOP מהפיד הכללי | HYPER CORE TECH
  const forceLivePlay = (mediaDiv.dataset.mediaType === 'hls-live'
      && (state.feedMode === 'live-tv' || mediaDiv.classList.contains('is-live-fullscreen') || priority))
    || mediaDiv.dataset.mediaType === 'p2p-live';
  if (forceLivePlay && !globalAutoplayEnabled) {
    globalAutoplayEnabled = true;
    updateGlobalStopClass();
  }
  
  // אם לא במצב PLAY גלובלי ולא לחיצה ידנית - לא מפעילים
  if (!globalAutoplayEnabled && !manual && !forceLivePlay) {
    return;
  }
  
  if (activeMediaDiv && activeMediaDiv !== mediaDiv) {
    // במסך מלא לא מחליפים ערוץ בגלל IO | HYPER CORE TECH
    if (document.body.classList.contains('live-channel-fullscreen')) {
      return;
    }
    pauseMedia(activeMediaDiv, { resetThumb: false });
  }

  const mediaType = mediaDiv.dataset.mediaType;
  if (!mediaType) return;

  // יוטיוב שכבר מנגן בכרטיס הזה — לא seek/play מחדש (מונע התחלה-עצירה-התחלה) | HYPER CORE TECH
  if (mediaType === 'youtube'
      && activeMediaDiv === mediaDiv
      && mediaDiv.dataset.state === 'playing'
      && mediaDiv.dataset.ytWantPlay === '1') {
    return;
  }

  // יוטיוב: לפני ניגון — משתיקים אחרים (רך) בלי להרוס חימום שכן | HYPER CORE TECH
  if (mediaType === 'youtube') {
    hushAllYouTubeExcept(mediaDiv);
  } else {
    // מעבר לקובץ/אחר — משתיקים יוטיוב חמים בלי להרוס ±1 | HYPER CORE TECH
    hushAllYouTubeExcept(null);
  }

  if (mediaType === 'file') {
    const videoEl = mediaDiv.querySelector('video');
    if (!videoEl) return;
    mediaDiv.classList.add('videos-feed__media--ready');
    // איפוס רק במעבר לכרטיס אחר — לא אחרי הבהוב IO על אותו כרטיס | HYPER CORE TECH
    if (!manual && lastPlayedFileMediaDiv !== mediaDiv) {
      resetFeedVideoToStart(videoEl);
    }
    lastPlayedFileMediaDiv = mediaDiv;
    
    // ניסיון להפעיל עם צליל
    videoEl.muted = false;
    videoEl.play().catch(() => {
      // אם autoplay עם צליל נכשל, ננסה עם mute
      videoEl.muted = true;
      videoEl.play().catch(() => {
        // גם עם mute נכשל – להחזיר מצב נייח
        videoEl.pause();
      });
    });
  } else if (mediaType === 'hls-live') {
    playHlsLiveMedia(mediaDiv);
  } else if (mediaType === 'p2p-live') {
    playP2pLiveMedia(mediaDiv);
  } else if (mediaType === 'game-embed') {
    playGameEmbedMedia(mediaDiv);
  } else if (mediaType === 'youtube') {
    playYouTubeMedia(mediaDiv);
  }

  mediaDiv.dataset.state = 'playing';
  updatePlayToggleIcon(mediaDiv, true);
  // הסרת חיווי עצירה ידנית
  mediaDiv.classList.remove('is-paused');
  activeMediaDiv = mediaDiv;
}

// חלק יאללה וידאו (videos.js) – עצירת מדיה עבור כרטיס נתון
function pauseMedia(mediaDiv, { resetThumb = false, manual = false } = {}) {
  if (!mediaDiv) return;
  // לא עוצרים רק את הערוץ שבמסך מלא עצמו (סיבוב/IO) – ערוצים אחרים כן נעצרים | HYPER CORE TECH
  if (!manual && mediaDiv.classList.contains('is-live-fullscreen')) {
    return;
  }
  
  // אם זו עצירה ידנית - מכבים מצב PLAY גלובלי (חוזרים ל-STOP)
  if (manual) {
    globalAutoplayEnabled = false;
    updateGlobalStopClass();
    // אחרי מעבר ל-STOP – מציירים פריימים כדי שלא יופיע פליי-ענק בגלילה | HYPER CORE TECH
    queueMicrotask(refreshVisiblePausedPreviews);
  }
  
  const mediaType = mediaDiv.dataset.mediaType;
  if (!mediaType) return;

  if (mediaType === 'file' || mediaType === 'hls-live' || mediaType === 'p2p-live') {
    const videoEl = mediaDiv.querySelector('video');
    if (videoEl) {
      videoEl.pause();
    }
    if (mediaType === 'hls-live') {
      mediaDiv.classList.remove('is-live-playing');
      const playOverlay = mediaDiv.querySelector('.videos-feed__play-overlay');
      if (playOverlay && manual) {
        playOverlay.hidden = false;
        playOverlay.style.display = '';
        centerPlayOverlayButton(playOverlay);
      } else if (playOverlay && !manual) {
        playOverlay.hidden = true;
        playOverlay.style.display = 'none';
      }
    }
    if (mediaType === 'p2p-live') {
      try {
        const LiveApp = window.NostrApp || {};
        if (LiveApp._p2pLiveActiveMedia === mediaDiv) LiveApp._p2pLiveActiveMedia = null;
      } catch (_) {}
    }
  } else if (mediaType === 'game-embed') {
    const App = window.NostrApp || {};
    // עצירה רכה – שומרת פרילוד כמו ערוץ חי | HYPER CORE TECH
    if (typeof App.softDeactivateGameMedia === 'function') {
      App.softDeactivateGameMedia(mediaDiv);
    } else if (typeof App.deactivateGameMedia === 'function') {
      App.deactivateGameMedia(mediaDiv);
    }
  } else if (mediaType === 'youtube') {
    // תמיד soft pause — משאיר iframe מלא (לא thumb קטן למעלה במובייל) | HYPER CORE TECH
    softPauseYouTubeInMedia(mediaDiv);
  }

  mediaDiv.dataset.state = 'paused';
  updatePlayToggleIcon(mediaDiv, false);
  // הוספת חיווי עצירה רק אם זו עצירה ידנית; עצירות אוטומטיות (גלילה/כרטיס אחר) לא יציגו את האייקון
  if (manual) {
    mediaDiv.classList.add('is-paused');
  } else {
    mediaDiv.classList.remove('is-paused');
  }
  if (activeMediaDiv === mediaDiv) {
    activeMediaDiv = null;
  }
}

function updatePlayToggleIcon(mediaDiv, isPlaying) {
  const toggleBtn = mediaDiv.querySelector('[data-play-toggle]');
  if (!toggleBtn) return;
  toggleBtn.innerHTML = isPlaying ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
  toggleBtn.setAttribute('aria-label', isPlaying ? 'Pause video' : 'Play video');
}

function postYouTubeCommand(iframe, func, args = []) {
  if (!iframe || !iframe.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      '*'
    );
  } catch (_) {}
}

function bumpYouTubeEpoch(mediaDiv) {
  if (!mediaDiv) return '0';
  const next = String((Number(mediaDiv.dataset.ytPlayEpoch || 0) || 0) + 1);
  mediaDiv.dataset.ytPlayEpoch = next;
  return next;
}

function isYouTubeEpochCurrent(mediaDiv, epoch) {
  return !!mediaDiv && String(mediaDiv.dataset.ytPlayEpoch || '0') === String(epoch || '');
}

function isYouTubeFrontCard(mediaDiv) {
  return !!mediaDiv
    && (mediaDiv.dataset.ytWantPlay === '1'
      || mediaDiv.dataset.state === 'playing'
      || activeMediaDiv === mediaDiv);
}

function setYouTubeThumbVisible(mediaDiv, visible) {
  if (!mediaDiv) return;
  const thumb = mediaDiv.querySelector('.videos-feed__media-thumb');
  if (!thumb) return;
  thumb.style.opacity = visible ? '1' : '0';
  if (visible) delete mediaDiv.dataset.ytFrame;
  else mediaDiv.dataset.ytFrame = '1';
}

// בדיקת תקינות לינק יוטיוב לפני הצגה בפיד | HYPER CORE TECH
async function verifyYouTubeIdAvailable(youtubeId) {
  const id = String(youtubeId || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) return false;
  const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`;
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => { try { ctrl?.abort(); } catch (_) {} }, 8000);
    const res = await fetch(oembed, { method: 'GET', mode: 'cors', signal: ctrl?.signal });
    clearTimeout(timer);
    if (res && res.ok) return true;
  } catch (_) {}
  // fallback: תמונה רשמית של יוטיוב | HYPER CORE TECH
  return await new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(!!ok);
    };
    const t = setTimeout(() => finish(false), 8000);
    img.onload = () => { clearTimeout(t); finish(img.naturalWidth > 120); };
    img.onerror = () => { clearTimeout(t); finish(false); };
    img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  });
}

// חלק YouTube (videos.js) – עצירה קשיחה: מחיקת iframe + החזרת thumb | HYPER CORE TECH
function stopYouTubeInMedia(mediaDiv) {
  if (!mediaDiv) return;
  bumpYouTubeEpoch(mediaDiv);
  const iframe = mediaDiv.querySelector('iframe.videos-feed__media-iframe, iframe[src*="youtube"], iframe[src*="youtu.be"]');
  if (iframe) {
    postYouTubeCommand(iframe, 'stopVideo');
    try { iframe.src = 'about:blank'; } catch (_) {}
    try { iframe.remove(); } catch (_) {}
  }
  delete mediaDiv.dataset.ytPrepared;
  delete mediaDiv.dataset.ytReady;
  delete mediaDiv.dataset.ytWantPlay;
  delete mediaDiv.dataset.ytNeedsRestart;
  delete mediaDiv.dataset.ytFrame;
  restoreYouTubeThumbnail(mediaDiv);
  setYouTubeThumbVisible(mediaDiv, true);
}

// pause רך — מבטל play מתוזמן (epoch) ומשאיר iframe מלא | HYPER CORE TECH
function softPauseYouTubeInMedia(mediaDiv) {
  if (!mediaDiv) return;
  bumpYouTubeEpoch(mediaDiv);
  mediaDiv.dataset.ytWantPlay = '';
  mediaDiv.dataset.ytNeedsRestart = '1';
  const iframe = mediaDiv.querySelector('iframe.videos-feed__media-iframe, iframe[src*="youtube"], iframe[src*="youtu.be"]');
  if (!iframe) {
    restoreYouTubeThumbnail(mediaDiv);
    setYouTubeThumbVisible(mediaDiv, true);
    return;
  }
  postYouTubeCommand(iframe, 'pauseVideo');
  postYouTubeCommand(iframe, 'seekTo', [0, true]);
  postYouTubeCommand(iframe, 'mute');
  mediaDiv.dataset.ytPrepared = '1';
  // בעצירה: תמיד מסתירים thumb אם יש iframe — רואים את הווידאו עצמו, לא תמונת יוטיוב | HYPER CORE TECH
  if (mediaDiv.dataset.ytReady === '1') {
    setYouTubeThumbVisible(mediaDiv, false);
  } else {
    setYouTubeThumbVisible(mediaDiv, true);
  }
}

function hushAllYouTubeExcept(keepMediaDiv) {
  document.querySelectorAll('.videos-feed__media[data-media-type="youtube"]').forEach((media) => {
    if (keepMediaDiv && media === keepMediaDiv) return;
    const hasIframe = media.querySelector('iframe');
    if (!hasIframe && media.dataset.ytWantPlay !== '1') return;
    softPauseYouTubeInMedia(media);
    if (media.dataset.state === 'playing') {
      media.dataset.state = 'paused';
      updatePlayToggleIcon(media, false);
      media.classList.remove('is-paused');
    }
    if (activeMediaDiv === media) activeMediaDiv = null;
  });
}

function stopAllYouTubePlayersExcept(keepMediaDiv) {
  document.querySelectorAll('.videos-feed__media[data-media-type="youtube"]').forEach((media) => {
    if (keepMediaDiv && media === keepMediaDiv) return;
    const hasIframe = media.querySelector('iframe');
    if (!hasIframe && media.dataset.ytWantPlay !== '1') {
      bumpYouTubeEpoch(media);
      media.dataset.ytWantPlay = '';
      return;
    }
    stopYouTubeInMedia(media);
    if (media.dataset.state === 'playing') {
      media.dataset.state = 'paused';
      updatePlayToggleIcon(media, false);
      media.classList.remove('is-paused');
    }
    if (activeMediaDiv === media) activeMediaDiv = null;
  });
}

function stopAllYouTubePlayers() {
  stopAllYouTubePlayersExcept(null);
}

// חימום שקט — לא נוגע בכרטיס שמנגן בפרונט | HYPER CORE TECH
function prepareYouTubeMedia(mediaDiv) {
  if (!mediaDiv || mediaDiv.dataset.mediaType !== 'youtube') return;
  if (document.body.classList.contains('live-studio-open')) return;
  if (isYouTubeFrontCard(mediaDiv)) {
    if (!mediaDiv.querySelector('iframe.videos-feed__media-iframe, iframe[src*="youtube"]')) {
      ensureYouTubeIframe(mediaDiv, { autoplay: false, mute: true, revealFrame: false });
      mediaDiv.dataset.ytPrepared = '1';
    }
    return;
  }
  const existing = mediaDiv.querySelector('iframe.videos-feed__media-iframe, iframe[src*="youtube"]');
  if (existing && mediaDiv.dataset.ytPrepared === '1') {
    return;
  }
  ensureYouTubeIframe(mediaDiv, { autoplay: false, mute: true, revealFrame: false });
  mediaDiv.dataset.ytPrepared = '1';
}

function playYouTubeMedia(mediaDiv) {
  if (!mediaDiv) return;
  // לא bump כאן — softPause כבר ביטל דור קודם; bump ב־play שובר load של prepare | HYPER CORE TECH
  mediaDiv.dataset.ytWantPlay = '1';
  const epoch = String(mediaDiv.dataset.ytPlayEpoch || '0');
  const iframe = mediaDiv.querySelector('iframe.videos-feed__media-iframe, iframe[src*="youtube"]');
  const needsRestart = mediaDiv.dataset.ytNeedsRestart === '1';

  if (iframe && mediaDiv.dataset.ytPrepared === '1') {
    if (mediaDiv.dataset.ytReady === '1') setYouTubeThumbVisible(mediaDiv, false);
    if (needsRestart) {
      postYouTubeCommand(iframe, 'seekTo', [0, true]);
      delete mediaDiv.dataset.ytNeedsRestart;
    }
    postYouTubeCommand(iframe, 'unMute');
    postYouTubeCommand(iframe, 'playVideo');
    return;
  }
  ensureYouTubeIframe(mediaDiv, { autoplay: true, mute: false, revealFrame: false, playEpoch: epoch });
  mediaDiv.dataset.ytPrepared = '1';
  delete mediaDiv.dataset.ytNeedsRestart;
}

// חלק שיחות (videos.js) – עצירת כל הווידיאו בפיד כשמתחילה שיחת קול/וידיאו | HYPER CORE TECH
function pauseAllFeedVideos(options = {}) {
  if (options.disableAutoplay === false) {
    console.log('[VIDEOS] Pausing feed videos (rerender/hydrate)');
  } else {
    console.log('[VIDEOS] Pausing all feed videos for call');
  }
  
  if (activeMediaDiv) {
    pauseMedia(activeMediaDiv, { manual: false });
  }
  
  const allVideos = document.querySelectorAll('video');
  allVideos.forEach(video => {
    try {
      if (video.id === 'liveStudioCam') return;
      if (video.id === 'videoRecordPreview' || video.id === 'videoRecordReviewVideo') return;
      if (video.closest && (video.closest('.live-studio') || video.closest('.video-record-modal'))) return;
      if (!video.paused) {
        video.pause();
      }
      if (options.muteFeed) video.muted = true;
    } catch (e) {
      console.warn('[VIDEOS] Failed to pause video', e);
    }
  });
  
  stopAllYouTubePlayers();
  
  if (options.disableAutoplay !== false) {
    globalAutoplayEnabled = false;
    updateGlobalStopClass();
    queueMicrotask(refreshVisiblePausedPreviews);
  }
}

function ensureYouTubeIframe(mediaDiv, { autoplay = false, mute = false, revealFrame = false, playEpoch = null } = {}) {
  let iframe = mediaDiv.querySelector('iframe.videos-feed__media-iframe, iframe[src*="youtube"]');
  const youtubeId = mediaDiv.dataset.youtubeId;
  if (!youtubeId) return null;
  const wantMute = mute || !autoplay ? 1 : 0;
  const epochAtCreate = playEpoch != null ? String(playEpoch) : String(mediaDiv.dataset.ytPlayEpoch || '0');
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.className = 'videos-feed__media-iframe';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.src = `https://www.youtube.com/embed/${youtubeId}?enablejsapi=1&autoplay=${autoplay ? 1 : 0}&mute=${wantMute}&rel=0&playsinline=1&controls=0&fs=0&loop=1&playlist=${encodeURIComponent(youtubeId)}`;
    // thumb מכסה עד ready — בלי שחור | HYPER CORE TECH
    setYouTubeThumbVisible(mediaDiv, true);
    mediaDiv.insertBefore(iframe, mediaDiv.firstChild);
    iframe.addEventListener('load', () => {
      mediaDiv.dataset.ytReady = '1';
      // רק ytWantPlay קובע — epoch מבוטל ב־softPause (מונע play ברקע אחרי גלילה) | HYPER CORE TECH
      if (mediaDiv.dataset.ytWantPlay === '1') {
        postYouTubeCommand(iframe, 'unMute');
        postYouTubeCommand(iframe, 'playVideo');
        setYouTubeThumbVisible(mediaDiv, false);
      } else {
        postYouTubeCommand(iframe, 'pauseVideo');
        postYouTubeCommand(iframe, 'seekTo', [0, true]);
        postYouTubeCommand(iframe, 'mute');
        setYouTubeThumbVisible(mediaDiv, true);
      }
    }, { once: true });
  } else if (autoplay) {
    if (mediaDiv.dataset.ytWantPlay !== '1') {
      return iframe;
    }
    if (mediaDiv.dataset.ytNeedsRestart === '1') {
      postYouTubeCommand(iframe, 'seekTo', [0, true]);
      delete mediaDiv.dataset.ytNeedsRestart;
    }
    postYouTubeCommand(iframe, 'unMute');
    postYouTubeCommand(iframe, 'playVideo');
    if (mediaDiv.dataset.ytReady === '1') setYouTubeThumbVisible(mediaDiv, false);
  }
  return iframe;
}

function restoreYouTubeThumbnail(mediaDiv) {
  const youtubeId = mediaDiv.dataset.youtubeId;
  if (!youtubeId) return;
  if (!mediaDiv.querySelector('.videos-feed__media-thumb')) {
    const thumb = document.createElement('img');
    thumb.src = `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`;
    thumb.alt = 'YouTube Video';
    thumb.className = 'videos-feed__media-thumb';
    thumb.onerror = () => {
      thumb.src = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
      thumb.onerror = null;
    };
    mediaDiv.insertBefore(thumb, mediaDiv.firstChild);
  } else {
    mediaDiv.querySelector('.videos-feed__media-thumb').style.opacity = '1';
  }
}

// חלק שידור חי P2P (videos.js) – ניגון כרטיס LIVE מהמשתמשים בפיד | HYPER CORE TECH
function playP2pLiveMedia(mediaDiv) {
  if (!mediaDiv) return;
  const App = window.NostrApp || {};
  const videoEl = mediaDiv.querySelector('video');
  if (!videoEl) return;

  App._p2pLiveActiveMedia = mediaDiv;
  mediaDiv.classList.add('videos-feed__media--ready');
  mediaDiv.classList.remove('is-paused');
  mediaDiv.dataset.state = 'playing';
  activeMediaDiv = mediaDiv;

  if (videoEl.srcObject) {
    videoEl.muted = false;
    videoEl.play().catch(() => {
      videoEl.muted = true;
      videoEl.play().catch(() => {});
    });
    const hint = mediaDiv.querySelector('.videos-p2p-live-hint');
    if (hint) hint.hidden = true;
    // הקשה על הכרטיס מנסה להפעיל סאונד (מדיניות autoplay) | HYPER CORE TECH
    if (!mediaDiv.dataset.p2pAudioBound) {
      mediaDiv.dataset.p2pAudioBound = '1';
      mediaDiv.addEventListener('pointerdown', () => {
        try {
          videoEl.muted = false;
          videoEl.play().catch(() => {});
        } catch (_) {}
      }, { passive: true });
    }
    return;
  }

  const owner = mediaDiv.dataset.liveOwner;
  const slug = mediaDiv.dataset.liveSlug || 'live';
  if (!owner || typeof App.live?.watch !== 'function') return;

  if (mediaDiv.dataset.p2pLiveJoined !== '1') {
    mediaDiv.dataset.p2pLiveJoined = '1';
    Promise.resolve(App.live.watch(owner, slug)).catch((err) => {
      console.warn('[videos] p2p live watch failed', err);
      const hint = mediaDiv.querySelector('.videos-p2p-live-hint');
      if (hint) {
        hint.hidden = false;
        hint.textContent = 'לא ניתן להתחבר לשידור';
      }
    });
  }
}

// חלק ערוץ חי (videos.js) – הפעלת HLS עם מסך טעינה כמו משחקים | HYPER CORE TECH
async function playHlsLiveMedia(mediaDiv) {
  if (!mediaDiv) return;
  const App = window.NostrApp || {};
  const videoEl = mediaDiv.querySelector('video');
  if (!videoEl) return;

  if (activeMediaDiv && activeMediaDiv !== mediaDiv) {
    // תמיד עוצרים את הקודם – גם במסך מלא (מונע סאונד כפול בין ערוצים) | HYPER CORE TECH
    const prev = activeMediaDiv;
    const prevVideo = prev.querySelector('video');
    if (prevVideo) {
      try { prevVideo.pause(); } catch (_) {}
      try { prevVideo.muted = true; } catch (_) {}
    }
    prev.classList.remove('is-live-playing');
    prev.classList.add('is-paused');
    prev.dataset.state = 'paused';
    if (!prev.classList.contains('is-live-fullscreen')) {
      pauseMedia(prev, { resetThumb: false });
    }
  }
  activeMediaDiv = mediaDiv;
  mediaDiv.dataset.state = 'playing';
  mediaDiv.classList.add('is-live-playing');
  mediaDiv.classList.remove('is-paused');
  updatePlayToggleIcon(mediaDiv, true);
  const playOverlay = mediaDiv.querySelector('.videos-feed__play-overlay');
  if (playOverlay) {
    playOverlay.hidden = true;
    playOverlay.style.display = 'none';
  }
  if (typeof App.ensureLiveBadge === 'function') {
    App.ensureLiveBadge(mediaDiv);
  }

  const showLoading = typeof App.setLiveLoadingVisible === 'function'
    ? (v, label) => App.setLiveLoadingVisible(mediaDiv, v, label)
    : (typeof App.setTuningVisible === 'function'
      ? (v, label) => App.setTuningVisible(mediaDiv, v, label)
      : () => {});

  const revealWhenReady = async () => {
    // מציגים וידאו רק כשיש פריים – מונע סאונד בלי תמונה | HYPER CORE TECH
    const waitFrame = () => new Promise((resolve) => {
      if (videoEl.readyState >= 2) {
        resolve();
        return;
      }
      const done = () => {
        videoEl.removeEventListener('loadeddata', done);
        videoEl.removeEventListener('playing', done);
        resolve();
      };
      videoEl.addEventListener('loadeddata', done, { once: true });
      videoEl.addEventListener('playing', done, { once: true });
      setTimeout(done, 2500);
    });
    videoEl.muted = true;
    try {
      await videoEl.play();
    } catch (_) {
      try { await videoEl.play(); } catch (__) {}
    }
    await waitFrame();
    showLoading(false);
    videoEl.muted = false;
    try { await videoEl.play(); } catch (_) {
      videoEl.muted = true;
      try { await videoEl.play(); } catch (__) {}
    }
  };

  try {
    if (mediaDiv.dataset.livePrepared === '1') {
      // כבר חם – בלי מסך טעינה מחדש | HYPER CORE TECH
      showLoading(false);
      await revealWhenReady();
      return;
    }

    showLoading(true, 'טוען ערוץ...');
    if (typeof App.prepareLiveMedia === 'function') {
      const result = await App.prepareLiveMedia(mediaDiv, {
        autoplay: false,
        showLoading: true,
        loadingLabel: 'טוען ערוץ...',
        muted: true,
      });
      if (result && result.ok) {
        await revealWhenReady();
      } else {
        // ערוץ שנכשל – לא מציגים ברשימה | HYPER CORE TECH
        const channelId = mediaDiv.dataset.liveChannelId || '';
        if (channelId && typeof App.markLiveTvChannelOffline === 'function') {
          App.markLiveTvChannelOffline(channelId);
        }
        removeLiveTvCardFromFeed(mediaDiv);
      }
    }
  } catch (err) {
    console.warn('[videos] HLS live play failed', err);
    showLoading(true, 'לא מצליח לתפוס ערוץ');
  }
}

// חלק משחק בפיד (videos.js) – טעינת iframe למשחק HTML5 | HYPER CORE TECH
function playGameEmbedMedia(mediaDiv) {
  if (!mediaDiv) return;
  // עוצרים מדיה קודמת (כולל סאונד משחק קודם) בלי תלות ב-autoplay גלובלי | HYPER CORE TECH
  if (activeMediaDiv && activeMediaDiv !== mediaDiv) {
    pauseMedia(activeMediaDiv, { resetThumb: false });
  }
  const App = window.NostrApp || {};
  if (typeof App.activateGameMedia === 'function') {
    App.activateGameMedia(mediaDiv);
  } else {
    const url = mediaDiv.dataset.gameUrl;
    let iframe = mediaDiv.querySelector('iframe.videos-feed__game-iframe');
    if (!iframe && url) {
      iframe = document.createElement('iframe');
      iframe.className = 'videos-feed__game-iframe';
      iframe.src = url;
      mediaDiv.insertBefore(iframe, mediaDiv.firstChild);
    }
  }
  mediaDiv.classList.add('videos-feed__media--ready');
  mediaDiv.dataset.state = 'playing';
  mediaDiv.classList.remove('is-paused');
  activeMediaDiv = mediaDiv;
}

// חלק יאללה וידאו (videos.js) – שאילת פוסטים לפי רשת המשתמש (authors)
async function fetchNetworkNotes(authors = [], limit = 100, sinceOverride = undefined) {
  const app = window.NostrApp;
  if (!app || !app.pool || !Array.isArray(app.relayUrls) || app.relayUrls.length === 0) return [];
  if (!Array.isArray(authors) || authors.length === 0) return [];
  // אם יש sinceOverride חיובי (מהמטמון) - נשתמש בו; 0 = בלי since (שחזור) | HYPER CORE TECH
  const since = (sinceOverride != null && Number(sinceOverride) > 0)
    ? Number(sinceOverride)
    : (sinceOverride === 0 ? undefined : Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 30);
  const networkTag = getNetworkTag();
  const filters = [{ kinds: [1], authors, limit, '#t': [networkTag] }];
  if (since) filters[0].since = since;
  try {
    if (typeof app.pool.list === 'function') {
      const r = await app.pool.list(app.relayUrls, filters);
      if (Array.isArray(r) && r.length) return r;
    }
    if (typeof app.pool.listMany === 'function') {
      const r = await app.pool.listMany(app.relayUrls, filters);
      if (Array.isArray(r) && r.length) return r;
    }
    if (typeof app.pool.querySync === 'function') {
      const res = await app.pool.querySync(app.relayUrls, filters[0]);
      const ev = Array.isArray(res) ? res : (Array.isArray(res?.events) ? res.events : []);
      if (ev.length) return ev;
    }
  } catch (_) {
    // ignore and fallback to empty
  }
  return [];
}

const App = window.NostrApp || (window.NostrApp = {});

App.feedFileHash = videoMediaHash;

/** The files of the next posts that are not on this device yet: other users are asked about all of them together. */
App.upcomingFeedFiles = () => {
  const list = getDisplayVideos();
  const cards = selectors.stream ? Array.from(selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]')) : [];
  const viewport = document.querySelector('.videos-feed__viewport');
  const current = viewport && cards.length ? cards[getCenteredFeedCardIndex(viewport, cards)]?.getAttribute('data-event-id') : '';
  const from = Math.max(0, list.findIndex((v) => v?.id === current));
  const here = App.mediaCacheHashSet;
  return list.slice(from, from + 60)
    .flatMap((v) => (v?.videoUrl ? [videoMediaHash(v)] : (v?.imageUrls?.length ? v.imageUrls : [v?.imageUrl]).map((u) => videoMediaHash({ mirrors: [u] }))))
    .filter((h) => h && !here?.has?.(h));
};

// חלק שיחות (videos.js) – חשיפת פונקציה לעצירת וידיאו בפיד | HYPER CORE TECH
App.pauseAllFeedVideos = pauseAllFeedVideos;
App.playHlsLiveMedia = playHlsLiveMedia;
App.setFeedDownloadsPaused = setFeedDownloadsPaused;
App.setFeedWarmupPaused = setFeedWarmupPaused;
App.syncFeedWarmupPauseWithChat = syncFeedWarmupPauseWithChat;
App.isFeedHeavyWorkPaused = isFeedHeavyWorkPaused;
App.maybeResumeFeedAfterChat = maybeResumeFeedAfterChat;
App.hideLoadingAnimation = hideLoadingAnimation;
App.showLoadingAnimation = showLoadingAnimation;

App.feedKeeper = {
  /** Only for the hidden page: the list that is kept on the device. */
  async open() {
    await waitForApp();
    await Promise.race([loadDeletionsFirst(), sleepMs(6000)]);
    hydrateFeedFromCache();
  },
  refresh: () => loadVideos(),
  /** The next posts by the viewer's own order that were not seen yet. */
  unseen(limit) {
    const seen = new Set(feedSeen);
    return getDisplayVideos().filter((v) => v?.id && !seen.has(v.id)).slice(0, limit);
  },
  missingFiles: (video) => postFiles(video).filter((f) => !isOnDevice(f.hash)),
  /** The videos on the screen come first. */
  busy: () => !bootGate.released || isProcessingVideoQueue || isFeedHeavyWorkPaused(),
  /** Asks once who holds these files, instead of once for each. */
  whoHolds: (files) => App.lookUpHolders?.(files.map((f) => f.hash)),
  /** From other users first, and from the server only when nobody has it. Returns its size, or 0. */
  async keep(file, usersOnly = false) {
    let got = await App.downloadFromUsers?.(file.hash, file.type, file.url).catch(() => null);
    if (!got && !usersOnly) got = file.type.startsWith('image/') ? await keepPicture(file) : await downloadServerFileOnce(file.url, file.hash, file.mirrors, false, true);
    return isOnDevice(file.hash) ? got?.size || 1 : 0;
  },
  /** Files of posts that were already seen: the only ones that make room for new ones. */
  seenFiles() {
    const seen = new Set(feedSeen);
    const wanted = new Set(this.unseen(200).flatMap(postFiles).map((f) => f.hash));
    return new Set((state.videos || []).filter((v) => seen.has(v?.id)).flatMap(postFiles).map((f) => f.hash).filter((h) => !wanted.has(h)));
  },
};

try {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncFeedWarmupPauseWithChat('visibility');
    }
  });
  window.addEventListener('pageshow', () => {
    syncFeedWarmupPauseWithChat('pageshow');
  });
} catch (_) {}

const state = {
  videos: [],
  currentIndex: 0,
  incrementalRender: null,
  firstCardRendered: false,
  pendingOldCards: null,
  downloadedBytes: 0, // מעקב אחרי כמות הנתונים שהורדו
  feedMode: 'all', // 'all' | 'games' | 'live-tv' | 'own-posts' | HYPER CORE TECH
  liveTvVideos: [],
  ownPostsVideos: [],
  ownPostsStartId: null,
  ownPostsReturnSource: 'personal', // 'personal' | 'public'
  ownPostsReturnPubkey: null,
};

// חלק טעינה (videos.js) – סף מינימלי להורדה לפני סגירת מסך הטעינה | HYPER CORE TECH
const MIN_DOWNLOAD_BYTES = 20 * 1024 * 1024; // 20MB מינימום
// כמה פוסטים ראשונים חייבים להיות מוכנים לצפייה לפני סגירת LoadNug | HYPER CORE TECH
const BOOT_READY_POST_COUNT = 2;
const BOOT_CANDIDATE_WINDOW = 6;
const BOOT_YOUTUBE_ELIGIBLE = false;
const BOOT_MEDIA_TIMEOUT_MS = 20000;
const BOOT_LOCAL_AFTER_MS = [1200, 2500]; // not seen yet, already seen
const BOOT_SAFETY_TIMEOUT_MS = 45000;

const bootGate = {
  active: true,
  released: false,
  releasePromise: null,
  holdUntil: 0,
};

// פוסטים חדשים שירדו ברקע — מוצגים בראש רק בלחיצת בית (בלי קפיצה באמצע צפייה) | HYPER CORE TECH
const pendingNewVideoIds = new Set();

const selectors = {
  stream: null,
  status: null,
};

let activeMediaDiv = null;
let lastPlayedFileMediaDiv = null;
let intersectionObserver = null;

const FEED_CACHE_KEY = 'videos_feed_cache_v3';

// ---- the viewer's own order: the pinned post, new posts of people he follows, new posts of all the groups, older ones he did
// not see, and only then what he already saw. "New" = 24 hours. Within each part the newest is first.
const FEED_SEEN_KEY = 'sos_feed_seen_v1';
const FEED_SEEN_MAX = 3000;
const FEED_SEEN_AFTER_MS = 1200;
const FEED_NEW_SEC = 24 * 60 * 60;
let feedSeen = [];
try { feedSeen = JSON.parse(window.localStorage.getItem(FEED_SEEN_KEY) || '[]').filter((id) => typeof id === 'string'); } catch (_) {}
// before: seen before this visit; what is seen now changes nothing until the next one. passed: what he already went through, in that order.
const feedOrder = { before: new Set(feedSeen), passed: [], last: [], front: [] };
let currentFeedPostId = '';
let feedSeenTimer = null;

// מגבלת פוסטים במטא־קאש — חובה מוגדרת (בלי זה truncate זורק ושובר שמירה) | HYPER CORE TECH
const FEED_CACHE_LIMIT = 400;
const FEED_CACHE_MAX_BYTES = 4 * 1024 * 1024; // ~4MB — מציאותי ל-localStorage | HYPER CORE TECH
const FEED_CACHE_CLEANUP_BATCH = 40; // כמה פוסטים למחוק בכל ניסיון | HYPER CORE TECH
const FEED_CACHE_MIN_KEEP = 40; // מינימום לשמור גם אחרי quota | HYPER CORE TECH
try { window.FEED_CACHE_LIMIT = FEED_CACHE_LIMIT; } catch (_) {}

// פוסטים עם מדיה מתה (404/Blossom) — לא מציגים שוב כרטיסיה ריקה | HYPER CORE TECH
const FAILED_MEDIA_CACHE_KEY = 'videos_failed_media_v4'; // v3 also listed picture posts that were looked for as videos
const FAILED_MEDIA_MAX = 800;
const failedMediaIds = new Set();
const failedMediaHashes = new Set();

function loadFailedMediaBlacklist() {
  try {
    const raw = window.localStorage.getItem(FAILED_MEDIA_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const ids = Array.isArray(parsed?.ids) ? parsed.ids : (Array.isArray(parsed) ? parsed : []);
    const hashes = Array.isArray(parsed?.hashes) ? parsed.hashes : [];
    ids.forEach((id) => { if (id) failedMediaIds.add(String(id)); });
    hashes.forEach((h) => { if (h) failedMediaHashes.add(String(h)); });
    console.log('[videos] failed-media blacklist loaded', {
      ids: failedMediaIds.size,
      hashes: failedMediaHashes.size,
    });
  } catch (err) {
    console.warn('[videos] failed-media blacklist load failed', err);
  }
}

function saveFailedMediaBlacklist() {
  try {
    const ids = Array.from(failedMediaIds).slice(-FAILED_MEDIA_MAX);
    const hashes = Array.from(failedMediaHashes).slice(-FAILED_MEDIA_MAX);
    window.localStorage.setItem(
      FAILED_MEDIA_CACHE_KEY,
      JSON.stringify({ ids, hashes, updatedAt: Date.now() })
    );
  } catch (err) {
    console.warn('[videos] failed-media blacklist save failed', err);
  }
}

function isMediaUnavailable(videoOrId) {
  if (!videoOrId) return false;
  if (typeof videoOrId === 'string') return failedMediaIds.has(videoOrId);
  return !!(videoOrId.id && failedMediaIds.has(videoOrId.id));
}

function extractMediaHashFromEvent(event) {
  if (!event || !Array.isArray(event.tags)) return '';
  for (const tag of event.tags) {
    if (!Array.isArray(tag) || tag[0] !== 'media') continue;
    const hash = String(tag[3] || '').trim();
    if (hash && /^[a-f0-9]{64}$/i.test(hash)) return hash.toLowerCase();
  }
  const content = String(event.content || '');
  const m = content.match(/(?:\/|hashes\/)([a-f0-9]{64})(?:\.[a-z0-9]+)?(?:\?|#|$)/i);
  return m ? m[1].toLowerCase() : '';
}

function isEventBlockedByFailedMedia(event) {
  if (!event?.id) return false;
  const hash = extractMediaHashFromEvent(event);
  try {
    const cached = window.NostrApp?.mediaCacheHashSet;
    if (hash && cached && cached.has(hash)) {
      if (failedMediaIds.has(event.id)) failedMediaIds.delete(event.id);
      if (failedMediaHashes.has(hash)) failedMediaHashes.delete(hash);
    }
  } catch (_) {}
  return failedMediaIds.has(event.id);
}

function markMediaUnavailable(videoId, hash = null) {
  let changed = false;
  if (videoId && !failedMediaIds.has(videoId)) {
    failedMediaIds.add(String(videoId));
    changed = true;
  }
  if (hash && !failedMediaHashes.has(hash)) {
    failedMediaHashes.add(String(hash));
    changed = true;
  }
  if (changed) saveFailedMediaBlacklist();
}

try { loadFailedMediaBlacklist(); } catch (_) {}
window.addEventListener('sos-community-server', () => {
  failedMediaIds.clear();
  failedMediaHashes.clear();
  missingMediaUrls.clear();
  saveFailedMediaBlacklist();
});

// חלק סדר פיד (videos.js) – נרמול createdAt גם מ־created_at / מחרוזת / ms | HYPER CORE TECH
function getVideoCreatedAt(video) {
  if (!video || typeof video !== 'object') return 0;
  let raw = video.createdAt ?? video.created_at ?? 0;
  if (typeof raw === 'string' && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      raw = asNum;
    } else {
      const parsed = Date.parse(raw);
      raw = Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
    }
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  // אם נשמר בטעות במילישניות
  if (raw > 1e12) return Math.floor(raw / 1000);
  return Math.floor(raw);
}

// דירוג לפיד: שיתוף אחרון מעלה פוסט לראש כמו טיקטוק | HYPER CORE TECH
function getVideoRankAt(video) {
  const created = getVideoCreatedAt(video) || 0;
  const id = video?.id;
  let boosted = Number(video?.boostedAt) || 0;
  try {
    const app = window.NostrApp;
    if (id && app?.latestShareAtByEventId instanceof Map) {
      const fromShares = Number(app.latestShareAtByEventId.get(id)) || 0;
      if (fromShares > boosted) boosted = fromShares;
    }
  } catch (_) {}
  return Math.max(created, boosted);
}

// חלק הגבלת טעינה (videos.js) – מניעת טעינת יותר מדי פוסטים בהתחלה | HYPER CORE TECH
const INITIAL_LOAD_LIMIT = 50; // מנת רענון כשהפיד כבר מלא
const RECOVER_FETCH_LIMIT = 200; // שחזור פיד דל / מחורר
const FEED_HEALTHY_MIN = 180; // מתחת לזה — ממשיכים לחפש, לא נעצרים על 50
const LOAD_MORE_BATCH = 20; // מספר פוסטים בכל טעינה נוספת
let isLoadingMore = false; // מונע טעינות כפולות
let loadMoreObserver = null; // observer לזיהוי סוף הפיד
let feedOlderSeenIds = new Set(); // IDs שכבר נבדקו בטעינת-ישנים (כולל tombstones)

// SOS-FEED-OLDER-PAGINATION-POLICY-START
function createFeedOlderPaginationState() {
  return {
    exhausted: false,
    scopeKey: '',
    oldestBound: 0,
    untilCursor: 0,
    gapFillUntil: 0,
  };
}

function applyFeedOlderPaginationDecision(state, action) {
  const s = {
    exhausted: !!(state && state.exhausted),
    scopeKey: String((state && state.scopeKey) || ''),
    oldestBound: Number((state && state.oldestBound) || 0) || 0,
    untilCursor: Number((state && state.untilCursor) || 0) || 0,
    gapFillUntil: Number((state && state.gapFillUntil) || 0) || 0,
  };
  const type = action && action.type;
  if (type === 'sync') {
    const scopeKey = String(action.scopeKey || '');
    const oldestBound = Number(action.oldestBound) || 0;
    const videoCount = Number(action.videoCount) || 0;
    const untilTime = Number(action.untilTime) || s.untilCursor || oldestBound;
    if (videoCount <= 0) {
      s.exhausted = false;
      s.untilCursor = 0;
      s.gapFillUntil = 0;
      s.oldestBound = 0;
      if (scopeKey) s.scopeKey = scopeKey;
      s.allowLoadMore = false;
      s.allowGapFill = false;
      s.resetReason = 'empty-feed';
      return s;
    }
    if (scopeKey && s.scopeKey && scopeKey !== s.scopeKey) {
      s.exhausted = false;
      s.scopeKey = scopeKey;
      s.untilCursor = 0;
      s.gapFillUntil = 0;
      s.oldestBound = oldestBound;
      s.allowLoadMore = true;
      s.allowGapFill = true;
      s.resetReason = 'scope-change';
      return s;
    }
    if (scopeKey && !s.scopeKey) s.scopeKey = scopeKey;
    if (oldestBound && s.oldestBound && oldestBound < s.oldestBound) {
      s.exhausted = false;
      s.untilCursor = 0;
      s.gapFillUntil = 0;
      s.oldestBound = oldestBound;
      s.allowLoadMore = true;
      s.allowGapFill = true;
      s.resetReason = 'older-bound-moved';
      return s;
    }
    if (oldestBound && !s.oldestBound) s.oldestBound = oldestBound;
    s.allowLoadMore = !s.exhausted;
    s.allowGapFill = !s.exhausted && s.gapFillUntil !== untilTime;
    s.resetReason = '';
    return s;
  }
  if (type === 'success') {
    s.exhausted = false;
    s.untilCursor = 0;
    s.gapFillUntil = 0;
    if (action.oldestBound) s.oldestBound = Number(action.oldestBound) || s.oldestBound;
    s.allowLoadMore = true;
    s.allowGapFill = true;
    s.resetReason = 'appended-older';
    return s;
  }
  if (type === 'no-progress') {
    const untilStart = Number(action.untilStart) || 0;
    const untilEnd = Number(action.untilEnd) || untilStart;
    const usableCount = Number(action.usableCount) || 0;
    const untilMoved = untilEnd > 0 && untilStart > 0 && untilEnd < untilStart;
    s.untilCursor = untilEnd || untilStart || s.untilCursor;
    if (action.gapFilled && untilStart) s.gapFillUntil = untilStart;
    if (!untilMoved && usableCount === 0) {
      s.exhausted = true;
      s.allowLoadMore = false;
      s.allowGapFill = false;
      s.resetReason = '';
      return s;
    }
    s.exhausted = false;
    s.allowLoadMore = true;
    s.allowGapFill = s.gapFillUntil !== s.untilCursor;
    s.resetReason = '';
    return s;
  }
  if (type === 'mark-gap-fill') {
    s.gapFillUntil = Number(action.untilTime) || s.untilCursor;
    s.allowGapFill = false;
    s.allowLoadMore = !s.exhausted;
    s.resetReason = '';
    return s;
  }
  s.allowLoadMore = !s.exhausted;
  s.allowGapFill = !s.exhausted;
  s.resetReason = '';
  return s;
}
// SOS-FEED-OLDER-PAGINATION-POLICY-END

let feedOlderPag = createFeedOlderPaginationState();

/** Posts of this group. The posts of the other groups are read separately (group-feed.js) and say nothing about what is missing here. */
function ownGroupVideos() {
  return (state.videos || []).filter((v) => v && !v.groupTag && !v.readAlone);
}

function getDisplayedOldestCreatedAt() {
  const list = ownGroupVideos();
  if (!list.length) return 0;
  return list.reduce((min, v) => {
    const ts = getVideoCreatedAt(v) || 0;
    if (!ts) return min;
    return min ? Math.min(min, ts) : ts;
  }, 0);
}

function getFeedOlderScopeKey() {
  const app = window.NostrApp || {};
  return String(app.publicKey || '') + '|' + getNetworkTag();
}

function syncFeedOlderPagination(untilHint) {
  feedOlderPag = applyFeedOlderPaginationDecision(feedOlderPag, {
    type: 'sync',
    scopeKey: getFeedOlderScopeKey(),
    oldestBound: getDisplayedOldestCreatedAt(),
    videoCount: ownGroupVideos().length,
    untilTime: untilHint || feedOlderPag.untilCursor || getDisplayedOldestCreatedAt(),
  });
  if (
    feedOlderPag.resetReason === 'scope-change' ||
    feedOlderPag.resetReason === 'older-bound-moved' ||
    feedOlderPag.resetReason === 'empty-feed'
  ) {
    feedOlderSeenIds.clear();
  }
  return feedOlderPag;
}

function canStartOlderPagination() {
  syncFeedOlderPagination();
  return !!feedOlderPag.allowLoadMore;
}

function isKnownDeletedEventId(id, app) {
  return !!(id && app && app.deletedEventIds instanceof Set && app.deletedEventIds.has(id));
}

function dropKnownDeletedAndSeen(events, existingIds, app) {
  const kept = [];
  (events || []).forEach((ev) => {
    if (!ev || !ev.id) return;
    if (existingIds.has(ev.id) || feedOlderSeenIds.has(ev.id) || isKnownDeletedEventId(ev.id, app)) {
      feedOlderSeenIds.add(ev.id);
      return;
    }
    kept.push(ev);
  });
  return kept;
}

try {
  const _pagApp = window.NostrApp || (window.NostrApp = {});
  _pagApp._feedOlderPagination = {
    getState: () => Object.assign({}, feedOlderPag, { seen: feedOlderSeenIds.size }),
    apply: applyFeedOlderPaginationDecision,
    create: createFeedOlderPaginationState,
  };
} catch (_) {}

function getNetworkTag() {
  const app = window.NostrApp;
  if (app && typeof app.NETWORK_TAG === 'string' && app.NETWORK_TAG.trim()) {
    return app.NETWORK_TAG.trim();
  }
  return 'israel-network';
}

function sanitizeCachedVideo(video) {
  if (!video || typeof video !== 'object') {
    return null;
  }
  // כרטיסי P2P LIVE לא נשמרים במטמון — בלי MediaStream הם ריקים ותוקעים את הפיד | HYPER CORE TECH
  if (video.p2pLive || String(video.id || '').startsWith('p2plive-')) {
    return null;
  }
  const clone = { ...video };
  // Older versions kept the video of a shared link in every post.
  const ownFile = [clone.hash, hashOfUrl(clone.originalVideoUrl) || hashOfUrl(clone.videoUrl)];
  clone.mirrors = sameFileOnly(video.mirrors, ownFile).slice(0, 10);
  if (clone.videoUrl && !sameFileOnly([clone.videoUrl], ownFile).length) clone.videoUrl = clone.originalVideoUrl || null;
  // נרמול זמן — בלי זה פוסטי וידאו עם created_at / בלי camelCase נזרקים לסוף והיוטיוב עולה ראשון | HYPER CORE TECH
  clone.createdAt = getVideoCreatedAt(clone);
  // Links that older versions kept (channels, YouTube, shared sites) are not shown any more.
  clone.liveUrl = null;
  clone.youtubeId = null;
  if (!isPlayableGameLink(clone.gameUrl)) {
    clone.gameUrl = null;
    clone.gameForced = false;
  }
  if (clone.videoUrl && !isFeedVideoAddress(clone.videoUrl, clone.hash)) clone.videoUrl = null;
  if (!clone.gameUrl && !clone.videoUrl && !clone.imageUrl && !clone.hash) return null;
  return clone;
}

function writeFeedCachePayload(videos) {
  const payload = {
    timestamp: Date.now(),
    videos: Array.isArray(videos) ? videos : [],
  };
  window.localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(payload));
  return payload.videos.length;
}

function saveFeedCache(videos) {
  try {
    let trimmed = sortVideosByCreatedAtDesc(
      (videos || [])
        .map((video) => sanitizeCachedVideo(video))
        .filter(Boolean)
    );
    // תמיד חותכים למגבלה — מונע פיצוץ localStorage אחרי אלפי פוסטים | HYPER CORE TECH
    if (trimmed.length > FEED_CACHE_LIMIT) {
      console.log('[videos] feed cache trim to limit', {
        before: trimmed.length,
        after: FEED_CACHE_LIMIT,
      });
      trimmed = trimmed.slice(0, FEED_CACHE_LIMIT);
    }

    // הקטנה עד שנכנס בגודל סביר ל-localStorage | HYPER CORE TECH
    while (trimmed.length > FEED_CACHE_MIN_KEEP) {
      const sizeBytes = new Blob([JSON.stringify({ timestamp: Date.now(), videos: trimmed })]).size;
      if (sizeBytes <= FEED_CACHE_MAX_BYTES) break;
      const nextLen = Math.max(FEED_CACHE_MIN_KEEP, trimmed.length - FEED_CACHE_CLEANUP_BATCH);
      console.log('[videos] feed cache shrink for size', {
        sizeMB: Math.round(sizeBytes / 1024 / 1024 * 10) / 10,
        before: trimmed.length,
        after: nextLen,
      });
      trimmed = trimmed.slice(0, nextLen);
    }

    try {
      const kept = writeFeedCachePayload(trimmed);
      console.log('[videos] feed cache saved', { count: kept });
      return;
    } catch (err) {
      if (err?.name !== 'QuotaExceededError') throw err;
      console.warn('[videos] storage quota exceeded — shrinking feed cache');
    }

    // Quota: מצמצמים בהדרגה — בלי למחוק את כל הקאש | HYPER CORE TECH
    let keep = trimmed;
    while (keep.length > FEED_CACHE_MIN_KEEP) {
      keep = keep.slice(0, Math.max(FEED_CACHE_MIN_KEEP, Math.floor(keep.length * 0.6)));
      try {
        const kept = writeFeedCachePayload(keep);
        console.log('[videos] feed cache saved after quota shrink', { count: kept });
        return;
      } catch (err2) {
        if (err2?.name !== 'QuotaExceededError') throw err2;
      }
    }

    try {
      writeFeedCachePayload(keep.slice(0, FEED_CACHE_MIN_KEEP));
      console.log('[videos] feed cache saved minimal set', { count: Math.min(keep.length, FEED_CACHE_MIN_KEEP) });
    } catch (err3) {
      console.warn('[videos] feed cache save failed even minimal — keeping previous cache', err3);
      // לא מוחקים localStorage — עדיף ישן מאשר כלום | HYPER CORE TECH
    }
  } catch (err) {
    console.warn('[videos] failed saving feed cache', err);
  }
}

function loadFeedCache() {
  try {
    const raw = window.localStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.videos)) {
      return null;
    }
    // אין TTL - המטמון תקף לעולם (עד שנגמר המקום)
    return parsed.videos
      .map((video) => sanitizeCachedVideo(video))
      .filter(Boolean);
  } catch (err) {
    console.warn('[videos] failed loading feed cache', err);
    return null;
  }
}

// חלק מטמון (videos.js) – קבלת מידע על המטמון לצורך טעינה חכמה | HYPER CORE TECH
function getCacheInfo() {
  try {
    const raw = window.localStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.videos)) return null;
    
    // מציאת ה-timestamp של הפוסט החדש ביותר במטמון
    let newestPostTime = 0;
    parsed.videos.forEach(v => {
      const ts = v?.groupTag ? 0 : getVideoCreatedAt(v);
      if (ts > newestPostTime) {
        newestPostTime = ts;
      }
    });
    
    return {
      lastUpdate: parsed.timestamp || 0,
      videoCount: parsed.videos.length,
      newestPostTime: newestPostTime,
      cachedIds: new Set(parsed.videos.map(v => v?.id).filter(Boolean))
    };
  } catch (err) {
    return null;
  }
}

// חלק מטמון (videos.js) – בדיקה אם צריך לרענן מהרשת | HYPER CORE TECH
// תמיד נבדוק אם יש פוסטים חדשים, אבל נוריד רק את החדשים (since = הפוסט האחרון)
function shouldRefreshFromNetwork() {
  return true; // תמיד נבדוק - הסינון נעשה ב-loadVideos לפי newestPostTime
}

function restoreOriginalMediaFromEvent(video, app) {
  if (!video) return video;
  try {
    const event = app?.postsById?.get?.(video.id);
    if (event) {
      const parsed = parseEventToVideoItem(event, app);
      if (parsed?.videoUrl) {
        video.originalVideoUrl = parsed.videoUrl;
        video.videoUrl = parsed.videoUrl;
        if (parsed.hash) video.hash = parsed.hash;
        if (Array.isArray(parsed.mirrors) && parsed.mirrors.length) video.mirrors = parsed.mirrors;
        return video;
      }
    }
  } catch (_) {}
  const urls = [video.originalVideoUrl, video.videoUrl].concat(Array.isArray(video.mirrors) ? video.mirrors : []);
  const real = urls.find((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/blossom\.band\//i.test(u));
  if (real) {
    video.originalVideoUrl = real;
    video.videoUrl = real;
  }
  return video;
}

function hydrateFeedFromCache() {
  const cached = loadFeedCache();
  if (Array.isArray(cached) && cached.length) {
    // סינון פוסטים מחוקים + מדיה מתה מהמטמון
    const app = window.NostrApp;
    const deletedIds = app?.deletedEventIds || new Set();
    const filtered = sortVideosByCreatedAtDesc(
      cached.filter((video) => video?.id
        && !deletedIds.has(video.id)
        && !isMediaUnavailable(video))
    );
    const restored = filtered.map((video) => restoreOriginalMediaFromEvent(video, app));
    console.log('[videos] hydrate feed from cache', { 
      total: cached.length, 
      afterFilter: restored.length,
      deletedCount: cached.length - restored.length,
      firstId: restored[0]?.id || null,
      firstCreatedAt: restored[0] ? getVideoCreatedAt(restored[0]) : 0,
      firstUrl: String(restored[0]?.videoUrl || '').slice(0, 60),
      firstIsYouTube: !!(restored[0]?.youtubeId && !restored[0]?.videoUrl),
    });
    state.videos = restored;
    if (!restored.length) {
      return false;
    }
    try { saveFeedCache(restored); } catch (_) {}
    // Whatever was removed while this device was away is asked for by the posts themselves.
    try { app?.checkRemovals?.(restored.filter((v) => !v.groupTag).map((v) => v.id)); } catch (_) {}
    // רינדור מלא מהמטמון — בלי DOM ישן / מרוץ מוכנות מדיה | HYPER CORE TECH
    if (typeof forceFullFeedRerender === 'function' && selectors.stream) {
      forceFullFeedRerender();
    } else {
      renderVideos();
    }
    // חלק לייקים מהקאש (videos.js) – רק חלון הצפייה נטען; שאר הפוסטים כשמתקרבים | HYPER CORE TECH
    scheduleEngagementWindow().catch(err => console.warn('[videos] Failed to load likes for cached videos', err));
    return true;
  }
  return false;
}

function removeVideoFromState(eventId) {
  if (!eventId) return;
  const index = state.videos.findIndex((video) => video.id === eventId);
  if (index >= 0) {
    state.videos.splice(index, 1);
    saveFeedCache(state.videos);
  }
  if (Array.isArray(state.ownPostsVideos)) {
    state.ownPostsVideos = state.ownPostsVideos.filter((video) => video && video.id !== eventId);
  }
  if (Array.isArray(state.liveTvVideos)) {
    state.liveTvVideos = state.liveTvVideos.filter((video) => video && video.id !== eventId);
  }
}

function removeVideoCard(eventId) {
  if (!eventId || !selectors.stream) return;
  const card = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${eventId}"]`);
  if (card) {
    try {
      const mediaDiv = card.querySelector('.videos-feed__media');
      if (typeof activeMediaDiv !== 'undefined' && activeMediaDiv && mediaDiv && activeMediaDiv === mediaDiv) {
        activeMediaDiv = null;
      }
    } catch (_) {}
    card.remove();
  }
}

function purgeDeletedVideo(eventId) {
  if (!eventId) return;
  try { pendingWarmCards.delete(eventId); } catch (_) {}
  try { pendingNewVideoIds.delete(eventId); } catch (_) {}
  removeVideoFromState(eventId);
  removeVideoCard(eventId);
  try {
    if (typeof autoPlayFirstVideo === 'function') autoPlayFirstVideo();
  } catch (_) {}
}

try {
  const _app = window.NostrApp || (window.NostrApp = {});
  _app.purgeDeletedVideo = purgeDeletedVideo;
} catch (_) {}

const hiddenVideoIds = new Set();

function videoModerationPolicy() {
  return window.NostrApp?.ModerationPolicy || window.SosModerationPolicy;
}

/**
 * A live broadcast from another group of the index: its own group approved the broadcaster.
 * A group that was taken out of the index does not count.
 */
function isLiveOfOtherGroup(video) {
  const app = window.NostrApp || {};
  const D = app.GroupDirectory;
  if (!video?.p2pLive || !D) return false;
  const tag = video.p2pLiveGroup || D.otherGroupOf(video.pubkey)?.networkTag;
  return !!tag && tag !== app.NETWORK_TAG && D.groups().some((g) => g.networkTag === tag);
}

/** Beyond what its author may publish in a day (post-limits.js). */
let overPostLimit = { key: '', ids: new Set() };
function isOverPostLimit(video) {
  const limits = window.NostrApp?.PostLimits;
  if (!limits || !video?.id || video.p2pLive) return false;
  const list = state.videos;
  const key = [list.length, list[0]?.id, list[list.length >> 1]?.id, list[list.length - 1]?.id].join();
  if (key !== overPostLimit.key) overPostLimit = { key, ids: limits.overLimit(list.filter((v) => !v.p2pLive && !v.gameUrl)) };
  return overPostLimit.ids.has(video.id);
}

/** A post of another group is shown while that group is in the index and approves the author. */
function isRefusedByItsGroup(video) {
  return !!video?.groupTag && window.NostrApp?.GroupFeed?.allowed(video.pubkey, video.groupTag, getVideoCreatedAt(video)) !== true;
}

function isVideoAuthorSuppressed(video) {
  const MP = videoModerationPolicy();
  // Date 0 = without this group's own approval rule. Whoever is blocked here stays hidden.
  const elsewhere = !!video?.groupTag || isLiveOfOtherGroup(video);
  const hidden = isRefusedByItsGroup(video) || isOverPostLimit(video) || !!(video && video.pubkey && MP && typeof MP.isAuthorSuppressed === 'function' && MP.isAuthorSuppressed(video.pubkey, null, elsewhere ? 0 : getVideoCreatedAt(video)));
  if (hidden && video.id) hiddenVideoIds.add(video.id);
  return hidden;
}

/** The answer is final (group state verified), so the item may be dropped and not only hidden. */
function isVideoDefinitelySuppressed(video) {
  return isVideoAuthorSuppressed(video) && videoModerationPolicy()?.approvalKnown?.() === true;
}

/** Suppressed cards leave the screen but stay in state, so an approval brings them back without a reload. */
function purgeSuppressedVideoAuthors() {
  if (videoModerationPolicy()?.approvalKnown?.() !== true) return;
  [state.videos, state.ownPostsVideos, state.liveTvVideos].forEach((list) => {
    if (Array.isArray(list)) list.forEach((v) => { if (v?.id && isVideoAuthorSuppressed(v)) removeVideoCard(v.id); });
  });
  const released = getDisplayVideos().filter((v) => hiddenVideoIds.has(v.id));
  released.forEach((v) => hiddenVideoIds.delete(v.id));
  if (!released.length) return;
  if (!selectors.stream?.querySelector('.videos-feed__card')) renderVideos();
  else released.slice(0, 20).forEach((v) => prependNewFeedCardQuietly(v));
}

window.addEventListener('sos-first-group-state-changed', () => {
  try { purgeSuppressedVideoAuthors(); } catch (_) {}
});

function truncateFeedLength() {
  if (state.videos.length <= FEED_CACHE_LIMIT) {
    return;
  }
  const removed = state.videos.splice(FEED_CACHE_LIMIT);
  removed.forEach((video) => removeVideoCard(video.id));
}

function markCardMediaReady(card) {
  if (!card) return;
  card.dataset.mediaReady = 'ready';
  card.style.removeProperty('display');
}

function hideCardUntilMediaReady(card) {
  if (!card) return;
  card.dataset.mediaReady = 'pending';
  card.style.display = 'none';
}

const deferredFeedCards = new Map();
const FEED_VISIBLE_FILL_MIN = 12;

function parkFeedCardUntilMediaReady(card, video, mediaReadyPromise) {
  if (!video?.id || !card) return;
  hideCardUntilMediaReady(card);
  deferredFeedCards.set(video.id, { card, video, mediaReadyPromise });
  if (mediaReadyPromise && card.dataset.parkedListen !== '1') {
    card.dataset.parkedListen = '1';
    mediaReadyPromise.then(() => {
      mountParkedFeedCard(video.id, true);
    }).catch((err) => {
      deferredFeedCards.delete(video.id);
      try { handleCardMediaFailure(card, video.id, err); } catch (_) {}
    });
  }
  console.log('[videos] parked card until media ready', { id: video.id });
}

function mountParkedFeedCard(videoId, force = false) {
  if (!videoId || !selectors.stream) return false;
  const parked = deferredFeedCards.get(videoId);
  if (!parked || !parked.card) return false;
  if (selectors.stream.querySelector(`.videos-feed__card[data-event-id="${videoId}"]`)) {
    deferredFeedCards.delete(videoId);
    return false;
  }
  const videoEl = parked.card.querySelector && parked.card.querySelector('video');
  const hasSrc = !!(videoEl && (videoEl.src || videoEl.dataset.attachedHash));
  const playable = !videoEl || videoEl.readyState >= 2 || hasSrc;
  if (!force && !playable) return false;
  mountCardInOrder(parked.card, videoId);
  markCardMediaReady(parked.card);
  deferredFeedCards.delete(videoId);
  try { feedCardOutcome.set(videoId, 'ready'); } catch (_) {}
  console.log('[videos] mounted parked card', { id: videoId });
  return true;
}

function isVideoHashCached(video) {
  const hash = String(video?.hash || '').trim().toLowerCase();
  if (!hash) return false;
  try {
    const set = window.NostrApp && window.NostrApp.mediaCacheHashSet;
    return !!(set && (set.has(hash) || set.has(String(video.hash))));
  } catch (_) {
    return false;
  }
}

function revealReadyFeedPosts() {
  if (!selectors.stream) return 0;
  let added = 0;
  deferredFeedCards.forEach((parked, id) => {
    if (mountParkedFeedCard(id)) added += 1;
  });
  const list = typeof getDisplayVideos === 'function' ? getDisplayVideos() : (state.videos || []);
  list.forEach((video) => {
    if (!video?.id) return;
    if (selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) return;
    if (deferredFeedCards.has(video.id)) return;
    if (isVideoHashCached(video)) {
      enqueueWarmAndMount(video);
    }
  });
  if (added) {
    console.log('[videos] revealed ready parked posts', { added });
  }
  return added;
}

function feedDomCardCount() {
  try {
    return selectors.stream
      ? selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]').length
      : 0;
  } catch (_) {
    return 0;
  }
}

// חלק מדיה מתה (videos.js) – הסרת כרטיסיה לגמרי כשהקובץ לא זמין (404) | HYPER CORE TECH
function handleCardMediaFailure(card, videoId, error) {
  const mediaDiv = card?.querySelector?.('.videos-feed__media') || null;
  const mediaType = mediaDiv?.dataset?.mediaType || '';
  const video = (Array.isArray(state.videos) && videoId)
    ? state.videos.find((v) => v.id === videoId)
    : null;
  const isFileMedia = mediaType === 'file'
    || !!(video?.videoUrl && !video?.youtubeId && !video?.liveUrl && !video?.gameUrl);

  const errMsg = String(error?.message || error || '');
  const isTimeout = /timeout/i.test(errMsg) || /media-ready-timeout/i.test(errMsg) || /pending-media-timeout/i.test(errMsg);

  console.warn('[videos] media failed — hide card, keep post', {
    videoId,
    mediaType,
    isFileMedia,
    retryable: isTimeout,
    error: errMsg,
  });

  try {
    console.log('[MEDIA-STATE]', {
      eventId: videoId,
      mediaState: isTimeout ? 'pending' : 'unavailable',
      retryable: !!isTimeout,
    });
  } catch (_) {}

  // timeout לא משחית פוסט; 404 רק מסמן מדיה, לא מוחק אירוע | HYPER CORE TECH
  if (isFileMedia && videoId && !isTimeout) {
    markMediaUnavailable(videoId, video?.hash || null);
  }

  try {
    if (activeMediaDiv && mediaDiv && activeMediaDiv === mediaDiv) {
      activeMediaDiv = null;
    }
  } catch (_) {}

  // timeout: הכרטיס נשאר מוסתר/בפארק; ההורדה ממשיכה ואז מרכיבים | HYPER CORE TECH
  if (isTimeout) {
    hideCardUntilMediaReady(card);
    return;
  }

  if (videoId) {
    try { deferredFeedCards.delete(videoId); } catch (_) {}
  }
  if (card) {
    try { card.remove(); } catch (_) {}
  }
  if (videoId) {
    removeVideoCard(videoId);
  }

  // ממשיכים לכרטיס הבא אם נפל הכרטיס שבמרכז | HYPER CORE TECH
  try {
    if (globalAutoplayEnabled && typeof autoPlayFirstVideo === 'function') {
      const viewport = document.querySelector('.videos-feed__viewport');
      const mid = viewport
        ? (viewport.scrollTop + viewport.clientHeight / 2)
        : 0;
      const cards = selectors.stream
        ? Array.from(selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]'))
        : [];
      let best = null;
      let bestDist = Infinity;
      cards.forEach((c) => {
        const center = c.offsetTop + c.offsetHeight / 2;
        const dist = Math.abs(center - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = c;
        }
      });
      const nextMedia = best?.querySelector('.videos-feed__media');
      if (nextMedia) {
        playMedia(nextMedia, { manual: false });
      }
    }
  } catch (_) {}
}

function mountCard(card, { prepend = false } = {}) {
  if (!selectors.stream || !card) return;
  // Deleted while its media was still loading.
  if (isKnownDeletedEventId(card.getAttribute?.('data-event-id'), window.NostrApp)) return;
  if (card.isConnected) {
    wireActions(card);
    wireMediaControls(card);
    observeVideoCard(card);
    onFeedCardMountedForEngagement(card);
    updateLoadMoreTrigger();
    return;
  }
  if (prepend) {
    selectors.stream.insertBefore(card, selectors.stream.firstChild || null);
  } else {
    selectors.stream.appendChild(card);
  }
  wireActions(card);
  wireMediaControls(card);
  observeVideoCard(card);
  onFeedCardMountedForEngagement(card);
  // טריגר טעינת המשך חייב להתעדכן אחרי כל mount (אחרת נעצרים באמצע) | HYPER CORE TECH
  updateLoadMoreTrigger();
  if (!state.firstCardRendered) {
    // לא סוגרים LoadNug כאן — רק אחרי ensureBootFeedReady | HYPER CORE TECH
    if (selectors.status) {
      selectors.status.style.display = 'none';
    }
    state.firstCardRendered = true;
    
    // חלק שחזור מיקום (videos.js) – שחזור מיקום גלילה אחרי טעינת הפוסט הראשון | HYPER CORE TECH
    if (savedScrollPosition > 0) {
      const viewport = document.querySelector('.videos-feed__viewport');
      if (viewport) {
        // המתנה קצרה לאחר שהתוכן נטען
        setTimeout(() => {
          viewport.scrollTop = savedScrollPosition;
          savedScrollPosition = 0; // איפוס אחרי שחזור
        }, 50);
      }
    }
    // autoplay רק אחרי שחרור שער הטעינה
  }
}

function prependVideoCard(video, { forceShow = false } = {}) {
  if (!selectors.stream) return;
  if (video?.fromDeepLink || (video?.id && video.id === pendingPostDeepLinkId)) {
    try { enrichVideoMediaSources(video); } catch (_) {}
  }
  const existing = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
  if (existing) {
    existing.remove();
  }
  const { card, mediaReadyPromise } = renderVideoCard(video);

  // כמו בגיטהוב: מציגים רק אחרי שהמדיה מוכנה — בלי כרטיסיות ריקות | HYPER CORE TECH
  mediaReadyPromise
    .then(() => {
      mountCard(card, { prepend: true });
      markCardMediaReady(card);
      if (forceShow) {
        try {
          const viewport = document.querySelector('.videos-feed__viewport');
          if (viewport) viewport.scrollTop = 0;
        } catch (_) {}
        requestAnimationFrame(() => {
          try { autoPlayFirstVideo(); } catch (__) {}
        });
      }
    })
    .catch((err) => {
      handleCardMediaFailure(card, video.id, err);
    });
}

// חימום מדיה ברקע לפוסטים חדשים — בלי להציג כרטיסיה עד לחיצת בית | HYPER CORE TECH
const pendingWarmCards = new Map();

/**
 * מסלול יחיד לפוסט חדש (זמן אמת / סנכרון חם / רענון תקופתי): חימום, ואז mount בסדר הפיד
 * רק כשהמדיה מוכנה. באמצע הפיד הכרטיס שבמרכז נשמר; בראש הפיד הפוסט החדש יכול להיות ראשון. | HYPER CORE TECH
 */
const NEW_POST_MEDIA_WAIT_MS = 45000;

function prependNewFeedCardQuietly(video) {
  if (!selectors.stream || !video?.id) return false;
  const app = window.NostrApp;
  if (app?.deletedEventIds?.has?.(video.id)) return false;
  if (!isVideosGeneralFeedMode() || !isGeneralFeedVideo(video)) return false;
  if (isVideoAuthorSuppressed(video) || isMediaUnavailable(video)) return false;
  if (selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) return false;
  if (pendingWarmCards.has(video.id) || deferredFeedCards.has(video.id)) return false;

  let rendered = null;
  try {
    rendered = renderVideoCard(video);
  } catch (err) {
    console.warn('[videos] new post render failed', err);
    return false;
  }
  const { card, mediaReadyPromise } = rendered;
  pendingWarmCards.set(video.id, { card, mediaReadyPromise, video });
  let timer = null;
  Promise.race([
    mediaReadyPromise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('pending-media-timeout')), NEW_POST_MEDIA_WAIT_MS);
    }),
  ])
    .then(() => {
      pendingWarmCards.delete(video.id);
      if (!selectors.stream || !isVideosGeneralFeedMode()) return;
      if (selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) return;
      if (!getDisplayVideos().some((v) => v && v.id === video.id)) return;
      mountCardInOrder(card, video.id);
      markCardMediaReady(card);
      console.log('[videos] new post auto-mounted', { id: video.id.slice(0, 8) });
    })
    .catch((err) => {
      pendingWarmCards.delete(video.id);
      const isTimeout = /timeout/i.test(String(err?.message || err || ''));
      if (isTimeout) {
        parkFeedCardUntilMediaReady(card, video, mediaReadyPromise);
      } else {
        try { handleCardMediaFailure(card, video.id, err); } catch (_) {}
      }
    })
    .finally(() => clearTimeout(timer));
  console.log('[videos] new post warming', { id: video.id.slice(0, 8) });
  return true;
}

function upsertVideoInState(video, options = {}) {
  if (!video || !video.id) return;
  const app = window.NostrApp;
  if (app?.deletedEventIds?.has?.(video.id)) {
    try { console.log('[DELETE-LIFECYCLE] FILTER_BLOCK', { id: video.id, source: 'upsertVideoInState' }); } catch (_) {}
    return;
  }
  if (isVideoDefinitelySuppressed(video)) return;
  if (isMediaUnavailable(video)) {
    console.log('[videos] skip unavailable media post', { id: video.id });
    return;
  }
  const existingIndex = state.videos.findIndex((v) => v.id === video.id);
  if (existingIndex > -1) {
    state.videos.splice(existingIndex, 1);
  }
  state.videos.unshift(video);
  if (options.forceShow) feedOrder.front = [video.id].concat(feedOrder.front.filter((id) => id !== video.id));
  truncateFeedLength();
  saveFeedCache(state.videos);

  // משחקים רק בפיד משחקים; ערוצי LIVE רק בכפתור LIVE TV; שאר התוכן בפיד הכללי | HYPER CORE TECH
  let showNow = false;
  if (state.feedMode === 'games') showNow = isGameFeedVideo(video);
  else if (state.feedMode === 'live-tv' || state.feedMode === 'own-posts') showNow = false;
  else showNow = isGeneralFeedVideo(video);
  if (!showNow) return;

  // פוסט עצמי / immediate — מיד בראש (+ קפיצה אחרי מדיה מוכנה); אחרת חימום ברקע עד בית | HYPER CORE TECH
  if (options.forceShow || options.immediate) {
    prependVideoCard(video, options);
    return;
  }
  if (bootGate.released && state.firstCardRendered) {
    prependNewFeedCardQuietly(video);
    return;
  }
  prependVideoCard(video, options);
}

function hasWarmFeedContent() {
  if (Array.isArray(state.videos) && state.videos.length > 0) return true;
  try {
    return !!(selectors.stream && selectors.stream.querySelector('.videos-feed__card[data-event-id]'));
  } catch (_) {
    return false;
  }
}

// גיבוי: אם נשארו IDs ב־pending — מכניסים לראש רק כשהמדיה מוכנה | HYPER CORE TECH
async function applyPendingNewPostsToDom() {
  if (!selectors.stream) return 0;
  const ids = Array.from(pendingNewVideoIds);
  pendingNewVideoIds.clear();
  if (!ids.length) return 0;

  const videos = ids
    .map((id) => (Array.isArray(state.videos) ? state.videos.find((v) => v.id === id) : null))
    .filter((v) => v && isGeneralFeedVideo(v));
  const sorted = sortVideosByCreatedAtDesc(videos);
  let added = 0;
  // מהישן לחדש כדי שהחדש יישאר בראש אחרי prepend | HYPER CORE TECH
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const video = sorted[i];
    if (!video?.id) continue;
    if (selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) {
      pendingWarmCards.delete(video.id);
      continue;
    }
    const warm = pendingWarmCards.get(video.id);
    pendingWarmCards.delete(video.id);
    const rendered = warm || renderVideoCard(video);
    const card = rendered?.card;
    const mediaReadyPromise = rendered?.mediaReadyPromise;
    try {
      await Promise.race([
        mediaReadyPromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('pending-media-timeout')), 45000)),
      ]);
      if (!selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) {
        mountCard(card, { prepend: true });
        markCardMediaReady(card);
        added += 1;
      }
    } catch (err) {
      const isTimeout = /timeout/i.test(String(err?.message || err || ''));
      if (isTimeout && card) {
        parkFeedCardUntilMediaReady(card, video, mediaReadyPromise);
      } else {
        console.warn('[videos] pending post skipped (media not ready)', { id: video.id, err: err?.message || err });
        if (card) {
          try { handleCardMediaFailure(card, video.id, err); } catch (_) {}
        }
      }
    }
  }
  if (added) {
    console.log('[videos] applied pending posts at top (media-ready)', { added });
  }
  return added;
}

function mountFeedAlbum(mediaDiv, urls, seconds) {
  const stack = document.createElement('div');
  stack.className = 'videos-feed__album';
  const frames = urls.map((url, index) => {
    const img = document.createElement('img');
    loadFeedImage(img, url);
    img.className = 'videos-feed__album-img' + (index === 0 ? ' is-on' : '');
    img.draggable = false;
    stack.appendChild(img);
    return img;
  });
  const dots = document.createElement('div');
  dots.className = 'videos-feed__album-dots';
  urls.forEach((_, index) => {
    const dot = document.createElement('span');
    if (index === 0) dot.className = 'is-on';
    dots.appendChild(dot);
  });
  stack.appendChild(dots);
  mediaDiv.appendChild(stack);
  let index = 0;
  const effects = ['fade', 'slide', 'zoom'];
  const paint = (next, animate) => {
    index = ((next % urls.length) + urls.length) % urls.length;
    frames.forEach((img, i) => {
      img.classList.toggle('is-on', i === index);
      img.classList.remove('is-fade', 'is-slide', 'is-zoom');
    });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('is-on', i === index));
    if (animate) {
      const effect = effects[Math.floor(Math.random() * effects.length)];
      frames[index].classList.add(`is-${effect}`);
    }
  };
  const wait = Math.max(1, Number(seconds) || 5) * 1000;
  let timer = setInterval(() => paint(index + 1, true), wait);
  let startX = 0;
  let startY = 0;
  stack.addEventListener('pointerdown', (event) => {
    startX = event.clientX;
    startY = event.clientY;
  });
  stack.addEventListener('pointerup', (event) => {
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy)) return;
    event.stopPropagation();
    paint(index + (dx < 0 ? 1 : -1), true);
    clearInterval(timer);
    timer = setInterval(() => paint(index + 1, true), wait);
  });
}

// חלק חותם פיד (videos.js) – פותח טקסט מוצפן לפני הניגון, ומשאיר תגיות מדיה אם אין מפתח | HYPER CORE TECH
async function openFeedEventForVideo(event) {
  const seal = (window.NostrApp || {}).feedSeal;
  if (!event || !seal) return event;
  if (typeof seal.isCarrier === 'function' && seal.isCarrier(event)) {
    try { await seal.ingestCarrier(event); } catch (_) {}
    return null;
  }
  if (typeof seal.isSealed !== 'function' || !seal.isSealed(event.content)) return event;
  try {
    if (typeof seal.ready === 'function') await seal.ready();
    const view = typeof seal.presentPost === 'function' ? await seal.presentPost(event) : null;
    if (view) return view;
  } catch (_) {}
  return Object.assign({}, event, { content: '' });
}

// חלק עדכון בזמן אמת (videos.js) – המרת אירוע Nostr לפריט פיד וידאו | HYPER CORE TECH
function parseEventToVideoItem(event, currentApp) {
  if (!event || event.kind !== 1) return null;
  if (currentApp?.deletedEventIds?.has(event.id)) return null;
  if (isEventBlockedByFailedMedia(event)) return null;

  const lines = String(event.content || '').split('\n');
  const mediaLinks = [];
  const textLines = [];

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('http') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
      mediaLinks.push(trimmed);
    } else {
      textLines.push(trimmed);
    }
  });

  // Uploaded pictures and videos, and the site's own games. Other links (YouTube, channels, sites) are not shown.
  let gameUrl = mediaLinks.find(isPlayableGameLink) || null;
  let videoUrl = mediaLinks.find(isVideoLink) || null;
  let imageUrl = mediaLinks.find(isImageLink) || null;
  const albumInfo = collectAlbumFromEvent(event, mediaLinks);
  let mediaHash = '';
  const mediaMirrors = [];

  if (Array.isArray(event.tags)) {
    event.tags.forEach((tag) => {
      if (!Array.isArray(tag)) return;
      if (tag[0] === 'media' && tag[2]) {
        const mime = String(tag[1] || '');
        const tagUrl = String(tag[2]);
        const tagHash = tag[3] || '';
        if (mime.includes('mpegurl') || isHlsLiveLink(tagUrl) || parseYouTube(tagUrl)) return;
        if (mime.includes('text/html') || isPlayableGameLink(tagUrl)) {
          if (isPlayableGameLink(tagUrl)) gameUrl = gameUrl || tagUrl;
        } else if (mime.startsWith('video/') || isVideoLink(tagUrl)) {
          videoUrl = videoUrl || tagUrl;
          if (tagHash) mediaHash = tagHash;
        } else if (mime.startsWith('image/') || isImageLink(tagUrl)) {
          imageUrl = imageUrl || tagUrl;
        }
      }
      if (tag[0] === 'mirror' && tag[1]) {
        mediaMirrors.push(tag[1]);
      }
    });
  }

  if (!videoUrl && !imageUrl && !gameUrl) return null;

  const profileData = currentApp?.profileCache?.get(event.pubkey) || {};
  return {
    id: event.id,
    pubkey: event.pubkey,
    groupTag: currentApp?.GroupFeed?.groupOf(event) || undefined,
    content: textLines.join(' '),
    youtubeId: null,
    liveUrl: null,
    gameUrl,
    gameForced: false,
    videoUrl: gameUrl ? null : videoUrl,
    imageUrl,
    imageUrls: albumInfo.imageUrls,
    albumSeconds: albumInfo.albumSeconds,
    hash: mediaHash || (imageUrl && !videoUrl ? '' : extractMediaHashFromEvent(event)) || '',
    mirrors: mediaMirrors,
    fx: resolveFxValue(event, imageUrl),
    captions: (window.SosCaptionsFeed && typeof window.SosCaptionsFeed.parseFromEvent === 'function')
      ? window.SosCaptionsFeed.parseFromEvent(event)
      : null,
    createdAt: event.created_at || 0,
    authorName: profileData.name || `משתמש ${String(event.pubkey || '').slice(0, 8)}`,
    authorPicture: profileData.picture || '',
    authorInitials: profileData.initials || 'AN',
    likes: 0,
    comments: 0,
  };
}

// חלק עדכון בזמן אמת (videos.js) – הוספת פוסט חדש לפיד מיד אחרי פרסום | HYPER CORE TECH
function onVideoPostPublished(signedEvent) {
  if (!signedEvent || !signedEvent.id) {
    console.warn('[videos] onVideoPostPublished: invalid event');
    return;
  }

  const app = window.NostrApp || {};
  if (!(app.postsById instanceof Map)) {
    app.postsById = new Map();
  }
  app.postsById.set(signedEvent.id, signedEvent);

  if (!(app.eventAuthorById instanceof Map)) {
    app.eventAuthorById = new Map();
  }
  const authorKey = typeof signedEvent.pubkey === 'string' ? signedEvent.pubkey.toLowerCase() : '';
  if (authorKey) {
    app.eventAuthorById.set(signedEvent.id, authorKey);
  }

  Promise.resolve(openFeedEventForVideo(signedEvent)).then((opened) => {
    const video = parseEventToVideoItem(opened || signedEvent, app);
    if (!video) {
      console.warn('[videos] onVideoPostPublished: no displayable media', { id: signedEvent.id });
      return;
    }

    try {
      registerVideoSourceEvent(signedEvent);
    } catch (_) {}

    upsertVideoInState(video, { forceShow: true });

    const viewport = document.querySelector('.videos-feed__viewport');
    if (viewport) {
      viewport.scrollTo({ top: 0, behavior: 'smooth' });
    }

    console.log('[videos] onVideoPostPublished: added to feed', { id: video.id });
  }).catch((err) => {
    console.warn('[videos] onVideoPostPublished failed', err);
  });
}

App.onVideoPostPublished = onVideoPostPublished;

// חלק יאללה וידאו (videos.js) – פונקציית עזר להבאת תג הרשת העיקרי
function getNetworkTag() {
  const app = window.NostrApp;
  if (app && typeof app.NETWORK_TAG === 'string' && app.NETWORK_TAG.trim()) {
    return app.NETWORK_TAG.trim();
  }
  return 'israel-network';
}

// חלק יאללה וידאו (videos.js) – טעינת מחיקות עם קאש לזיכרון (v2 = רק מחיקות מאושרות) | HYPER CORE TECH
const DELETIONS_CACHE_KEY = 'videos_deletions_cache_v2';
const DELETIONS_CACHE_TTL = 5 * 60 * 1000; // 5 דקות
let deletionsLoadedOnce = false;
try { window.localStorage.removeItem('videos_deletions_cache_v1'); } catch (_) {}

function loadDeletionsFromCache() {
  try {
    const cached = localStorage.getItem(DELETIONS_CACHE_KEY);
    if (!cached) return null;
    const { ids } = JSON.parse(cached);
    return Array.isArray(ids) ? ids : null;
  } catch { return null; }
}

function saveDeletionsToCache(ids) {
  try {
    localStorage.setItem(DELETIONS_CACHE_KEY, JSON.stringify({ ids, timestamp: Date.now() }));
  } catch {}
}

// חלק מחיקות (videos.js) – ממלא eventAuthorById מהקאש לפני סינון מחיקות | HYPER CORE TECH
function seedEventAuthorsFromFeedCache() {
  try {
    const app = window.NostrApp;
    if (!app) return;
    if (!(app.eventAuthorById instanceof Map)) app.eventAuthorById = new Map();
    const cached = loadFeedCache();
    if (!Array.isArray(cached) || !cached.length) return;
    let seeded = 0;
    cached.forEach((video) => {
      if (!video?.id || !video?.pubkey) return;
      const key = String(video.pubkey).toLowerCase();
      if (!app.eventAuthorById.has(video.id)) {
        app.eventAuthorById.set(video.id, key);
        seeded += 1;
      }
    });
    if (seeded) console.log('[videos] seeded event authors from feed cache', { seeded });
  } catch (err) {
    console.warn('[videos] seedEventAuthorsFromFeedCache failed', err);
  }
}

async function loadDeletionsFirst() {
  const app = window.NostrApp;

  seedEventAuthorsFromFeedCache();
  if (typeof app?.restoreDeletionTombstones === 'function') {
    try { app.restoreDeletionTombstones(); } catch (_) {}
  }

  // אם כבר נטענו מחיקות בסשן הזה - דלג על רשת, אחרי שחזור tombstones
  if (deletionsLoadedOnce && app?.deletedEventIds?.size > 0) {
    console.log('[videos] deletions already loaded, skipping');
    if (typeof app.retryPendingDeletionPublishes === 'function') {
      try { app.retryPendingDeletionPublishes(); } catch (_) {}
    }
    return;
  } 
  // ניסיון לטעון מקאש מקומי קודם
  const cachedIds = loadDeletionsFromCache();
  if (cachedIds && cachedIds.length > 0) {
    if (!app.deletedEventIds) app.deletedEventIds = new Set();
    cachedIds.forEach((id) => app.deletedEventIds.add(id));
    console.log('[videos] deletions merged from cache:', cachedIds.length);
  }
  if (typeof app.retryPendingDeletionPublishes === 'function') {
    try { app.retryPendingDeletionPublishes(); } catch (_) {}
  }

  if (!app || !app.pool || !Array.isArray(app.relayUrls) || app.relayUrls.length === 0) {
    deletionsLoadedOnce = app?.deletedEventIds?.size > 0;
    return;
  }

  const networkTag = getNetworkTag();
  // שלב 1: limit נמוך יותר להיסטוריית מחיקות (ריליי מחזיר בדרך כלל את החדשות קודם) | HYPER CORE TECH
  const deletionFilters = [{ kinds: [5], '#t': [networkTag], limit: 100 }];
  
  if (app.adminPublicKeys instanceof Set && app.adminPublicKeys.size > 0) {
    deletionFilters.push({ kinds: [5], authors: Array.from(app.adminPublicKeys), limit: 50 });
  }

  try {
    let deletionEvents = [];
    if (typeof app.pool.list === 'function') {
      deletionEvents = await app.pool.list(app.relayUrls, deletionFilters);
    } else if (typeof app.pool.querySync === 'function') {
      const res = await app.pool.querySync(app.relayUrls, deletionFilters[0]);
      deletionEvents = Array.isArray(res) ? res : (Array.isArray(res?.events) ? res.events : []);
    }

    if (Array.isArray(deletionEvents) && deletionEvents.length > 0) {
      deletionEvents.forEach((event) => {
        if (event && event.kind === 5 && typeof app.registerDeletion === 'function') {
          app.registerDeletion(event);
        }
      });
      // רק IDs ש־registerDeletion באמת קיבל (לא כל תגי e גולמיים) | HYPER CORE TECH
      const acceptedIds = app.deletedEventIds instanceof Set
        ? Array.from(app.deletedEventIds)
        : [];
      saveDeletionsToCache(acceptedIds);
      deletionsLoadedOnce = true;
      console.log('[videos] deletions loaded from network:', acceptedIds.length, {
        events: deletionEvents.length,
      });
    }
  } catch (err) {
    console.warn('[videos] loadDeletionsFirst failed', err);
  }
}

// חלק יאללה וידאו (videos.js) – בניית פילטרים לשימוש משותף בין מודולים | HYPER CORE TECH
function buildVideoFeedFilters() {
  const app = window.NostrApp || {};

  if (typeof app.buildCoreFeedFilters === 'function' && app.buildCoreFeedFilters !== buildVideoFeedFilters) {
    try {
      return app.buildCoreFeedFilters();
    } catch (err) {
      console.warn('[videos] buildCoreFeedFilters failed, using local filters', err);
    }
  }

  const networkTag = getNetworkTag();
  const filters = [{ kinds: [1], '#t': [networkTag], limit: 200 }];
  const viewerKey = typeof app.publicKey === 'string' ? app.publicKey : '';

  if (viewerKey) {
    filters.push({ kinds: [1], authors: [viewerKey], limit: 50 });

    const deletionAuthors = new Set();
    deletionAuthors.add(viewerKey.toLowerCase());
    if (app.adminPublicKeys instanceof Set) {
      app.adminPublicKeys.forEach((key) => {
        if (typeof key === 'string' && key) {
          deletionAuthors.add(key.toLowerCase());
        }
      });
    }

    // מחיקות: אחרי hydrate — since 2ש׳ + limit נמוך (שלב 1) | HYPER CORE TECH
    const delNet = { kinds: [5], '#t': [networkTag], limit: 80 };
    const deletionsHydrated = app.deletedEventIds instanceof Set && app.deletedEventIds.size > 0;
    if (deletionsHydrated) {
      delNet.since = Math.floor(Date.now() / 1000) - (2 * 60 * 60);
    }
    filters.push(delNet);
    if (deletionAuthors.size > 0) {
      const delAuthors = { kinds: [5], authors: Array.from(deletionAuthors), limit: 40 };
      if (deletionsHydrated) {
        delAuthors.since = delNet.since;
      }
      filters.push(delAuthors);
    }
    console.log('%c[DELETE_DEBUG] videos deletion filter', 'color: #FF5722; font-weight: bold', {
      deletionAuthors: Array.from(deletionAuthors),
      adminKeys: app.adminPublicKeys instanceof Set ? Array.from(app.adminPublicKeys) : [],
      viewerKey,
      since: delNet.since || 0,
      hydrated: deletionsHydrated,
    });

    pushModerationFilters(filters, networkTag, delNet.since);
    filters.push({ kinds: [7], '#t': [networkTag], limit: 500 });

    const datingKind = typeof app.DATING_LIKE_KIND === 'number' ? app.DATING_LIKE_KIND : 9000;
    const datingFilter = { kinds: [datingKind], '#p': [viewerKey], limit: 200 };
    if (networkTag) {
      datingFilter['#t'] = [networkTag];
    }
    filters.push(datingFilter);

    const followKind = typeof app.FOLLOW_KIND === 'number' ? app.FOLLOW_KIND : 40010;
    filters.push({ kinds: [followKind], '#p': [viewerKey], limit: 200 });
  } else {
    const guestDel = { kinds: [5], '#t': [networkTag], limit: 80 };
    if (app.deletedEventIds instanceof Set && app.deletedEventIds.size > 0) {
      guestDel.since = Math.floor(Date.now() / 1000) - (2 * 60 * 60);
    }
    filters.push(guestDel);
    pushModerationFilters(filters, networkTag, guestDel.since);
    filters.push({ kinds: [7], '#t': [networkTag], limit: 500 });
  }

  return filters;
}

// Group moderation (39002) and its Admin 2FA attestations (39004), consumed by feed.js validators.
function pushModerationFilters(filters, networkTag, since) {
  const modNet = { kinds: [39002], '#t': [networkTag], limit: 80 };
  const attNet = { kinds: [39004], '#t': [networkTag], limit: 200 };
  if (since) {
    modNet.since = since;
    attNet.since = since;
  }
  filters.push(attNet, modNet);
}

// חלק יאללה וידאו (videos.js) – בדיקה האם אירוע שייך לרשת שלנו
function eventHasNetworkTag(event, networkTag) {
  if (!event || !Array.isArray(event.tags)) {
    return false;
  }
  return event.tags.some((tag) => Array.isArray(tag) && tag[0] === 't' && tag[1] === networkTag);
}

// חלק יאללה וידאו (videos.js) – מסנן מערכי אירועים לפי תג הרשת
function filterEventsByNetwork(events, networkTag) {
  if (!Array.isArray(events) || events.length === 0) {
    return [];
  }
  return events.filter((event) => eventHasNetworkTag(event, networkTag));
}

// חלק יאללה וידאו (videos.js) – הצגת/הסתרת אנימציית טעינה
function showLoadingAnimation() {
  // כשצ'אט פתוח / deep-link – לא מציגים מסך טעינה מעל השיחה | HYPER CORE TECH
  try {
    const chatOpen = document.getElementById('chatPanel') && !document.getElementById('chatPanel').hasAttribute('hidden');
    const deeplink = document.documentElement.getAttribute('data-sos-deeplink') === '1'
      || document.body.classList.contains('sos-deeplink-chat');
    if (chatOpen || deeplink) {
      hideLoadingAnimation({ force: true });
      return;
    }
  } catch (_) {}
  const overlay = document.getElementById('videosLoadingOverlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.removeAttribute('hidden');
    overlay.setAttribute('aria-busy', 'true');
    overlay.setAttribute('aria-hidden', 'false');
    overlay.style.display = 'flex';
    // חייב על body – viewport עם contain שובר fixed | HYPER CORE TECH
    if (overlay.parentElement !== document.body) {
      document.body.appendChild(overlay);
    }
  }
  try { document.body.classList.add('videos-boot-loading'); } catch (_) {}
  // איפוס מד הטעינה
  setLoadingProgress(0);
  setLoadingStatus('מתחבר לרשת...');
}

function hideLoadingAnimation(options = {}) {
  const force = options === true || options?.force === true;
  // בזמן אתחול – לא סוגרים LoadNug עד ש־2 הפוסטים הראשונים מוכנים | HYPER CORE TECH
  if (bootGate.active && !bootGate.released && !force) {
    console.log('[videos] hideLoading blocked — waiting for first posts to be view-ready');
    return;
  }
  const overlay = document.getElementById('videosLoadingOverlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-busy', 'false');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.display = 'none';
  }
  // סגירת LOADNUG כשהפיד מוכן | HYPER CORE TECH
  try {
    if (window.SOSLoadNug && typeof window.SOSLoadNug.signalReady === 'function') {
      window.SOSLoadNug.signalReady();
    }
  } catch (_) {}
}

function showSoftFeedLoading() {
  let el = document.getElementById('videosSoftLoading');
  if (!el) {
    el = document.createElement('div');
    el.id = 'videosSoftLoading';
    el.className = 'videos-soft-loading';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', 'טוען');
    el.innerHTML = '<img class="videos-soft-loading__logo" src="./icons/sos-logo-mobile.png?v=20261206logo1" alt="SOS">';
    document.body.appendChild(el);
  } else if (el.parentElement !== document.body) {
    // viewport עם contain שובר position:fixed — חייב body | HYPER CORE TECH
    document.body.appendChild(el);
  }
  el.hidden = false;
  el.removeAttribute('hidden');
  el.setAttribute('aria-hidden', 'false');
  el.style.cssText = 'display:flex!important;position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:calc(56px + var(--safe-bottom, 0px))!important;z-index:2940!important;background:#000!important;align-items:center;justify-content:center;pointer-events:auto;';
}

function hideSoftFeedLoading() {
  const el = document.getElementById('videosSoftLoading');
  if (!el) return;
  el.hidden = true;
  el.setAttribute('hidden', '');
  el.setAttribute('aria-hidden', 'true');
  el.style.display = 'none';
}

function rearmBootGate(reason = 'rearm', { showSoft = false, holdMs = 0 } = {}) {
  bootGate.active = true;
  bootGate.released = false;
  bootGate.releasePromise = null;
  bootGate.holdUntil = holdMs > 0 ? (Date.now() + holdMs) : 0;
  console.log('[videos] boot gate rearmed:', reason, { showSoft, holdMs });
  try { document.body.classList.add('videos-boot-loading'); } catch (_) {}
  // חשוב לפני LoadNug.replay — אחרת MutationObserver סוגר מיד | HYPER CORE TECH
  showLoadingAnimation();
  if (showSoft) showSoftFeedLoading();
  else hideSoftFeedLoading();
  setLoadingStatus('מרענן...');
  setLoadingProgress(25);
  // עוצרים כל ניגון ברקע בזמן המסך | HYPER CORE TECH
  try {
    document.querySelectorAll('.videos-feed__media video').forEach((v) => {
      try { v.pause(); } catch (_) {}
    });
  } catch (_) {}
}

async function releaseBootLoading(reason = 'ready') {
  if (bootGate.released) return;
  watchForEmptiedFeed();
  // בלי השהיית hold מלאכותית — סוגרים כש־2 פוסטים מוכנים | HYPER CORE TECH
  bootGate.holdUntil = 0;
  bootGate.released = true;
  bootGate.active = false;
  console.log('[videos] boot loading released:', reason);
  setLoadingProgress(100);
  setLoadingStatus('הכל מוכן!');
  hideSoftFeedLoading();
  hideLoadingAnimation({ force: true });
  // מסירים videos-boot-loading רק אחרי fade של LoadNug — מונע הבזק נגן מתחת | HYPER CORE TECH
  const revealFeed = () => {
    try { document.body.classList.remove('videos-boot-loading'); } catch (_) {}
  };
  const skipLoadNugWait = reason === 'deeplink' || reason === 'url-deeplink' || hasCommunicationDeepLink();
  if (document.getElementById('sosLoadNugOverlay') && !skipLoadNugWait) {
    setTimeout(revealFeed, 800);
  } else {
    revealFeed();
  }
  if (selectors.status) {
    selectors.status.style.display = 'none';
  }
  try {
    const viewport = document.querySelector('.videos-feed__viewport');
    if (viewport) viewport.scrollTop = 0;
  } catch (_) {}
  // יוטיוב: מחממים את הראשון לפני play (בלי להרוס) | HYPER CORE TECH
  try {
    const firstCard = selectors.stream?.querySelector('.videos-feed__card[data-event-id]');
    const firstYt = firstCard?.querySelector('.videos-feed__media[data-media-type="youtube"]');
    if (firstYt) prepareYouTubeMedia(firstYt);
    const firstFile = firstCard?.querySelector('.videos-feed__media[data-media-type="file"] video');
    if (firstFile && firstFile.currentTime > 0.35) {
      try {
        if (typeof firstFile.fastSeek === 'function') firstFile.fastSeek(0);
        else firstFile.currentTime = 0;
      } catch (_) {}
    }
  } catch (_) {}
  requestAnimationFrame(() => {
    autoPlayFirstVideo();
  });
}

// חלק Deep Link (videos.js) – משחרר מסך טעינה מיד כשפותחים שיחה מהתרעה | HYPER CORE TECH
function hasCommunicationDeepLink() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const chat = String(params.get('chat') || '').trim();
    const call = String(params.get('incomingCall') || '').trim();
    return (chat.length === 64) || !!call || document.documentElement.getAttribute('data-sos-deeplink') === '1';
  } catch (_) {
    return false;
  }
}

App.releaseBootForDeepLink = function releaseBootForDeepLink(reason = 'deeplink') {
  try {
    document.documentElement.setAttribute('data-sos-deeplink', '1');
    document.body.classList.add('sos-deeplink-chat');
  } catch (_) {}
  try {
    hideLoadingAnimation({ force: true });
  } catch (_) {}
  releaseBootLoading(reason || 'deeplink');
};

if (hasCommunicationDeepLink()) {
  try {
    document.documentElement.setAttribute('data-sos-deeplink', '1');
  } catch (_) {}
  setTimeout(() => {
    try { App.releaseBootForDeepLink('url-deeplink'); } catch (_) {}
  }, 50);
}

function restartOriginalLoadingScreen() {
  // מסך הטעינה המקורי (LoadNug) כמו בפתיחת הממשק | HYPER CORE TECH
  try {
    showLoadingAnimation();
    if (window.SOSLoadNug && typeof window.SOSLoadNug.replay === 'function') {
      window.SOSLoadNug.replay();
      console.log('[videos] LoadNug replay started');
      try {
        const viewport = document.querySelector('.videos-feed__viewport');
        if (viewport) viewport.scrollTop = 0;
      } catch (_) {}
      return true;
    }
  } catch (err) {
    console.warn('[videos] LoadNug replay failed', err);
  }
  return false;
}

let lastHomeSoftRefreshAt = 0;

// חלק רענון בית (videos.js) – חם: מיידי מהמטמון; קר: דף טעינה רק בלי תוכן | HYPER CORE TECH
async function softRefreshVideosFeed(options = {}) {
  clearHomeRefreshArm();
  const now = Date.now();
  if (now - lastHomeSoftRefreshAt < 700) {
    console.log('[videos] softRefresh debounced');
    return;
  }
  lastHomeSoftRefreshAt = now;
  const preferWarm = !!(options && (options.preferWarm || options.fromHome));
  const fromChatHome = !!(options && options.fromChatHome);
  console.log('[videos] softRefreshVideosFeed start', { preferWarm, fromChatHome, version: VIDEOS_CODE_VERSION });
  try {
    if (typeof pauseAllFeedVideos === 'function') {
      pauseAllFeedVideos({ disableAutoplay: false });
    }
  } catch (_) {}

  const hasContent = hasWarmFeedContent() || !!(document.querySelector('.videos-feed__card[data-event-id]'));
  const warm = hasContent && (bootGate.released || state.firstCardRendered || preferWarm);

  if (warm || (preferWarm && hasContent)) {
    // הפעלה חמה: חדשים כבר בראש הפיד מהרקע — רק קפיצה למעלה + play | HYPER CORE TECH
    console.log('[videos] warm Home refresh (scroll-to-top)', {
      videos: state.videos.length,
      pendingLeftover: pendingNewVideoIds.size,
      preferWarm,
    });
    try {
      document.body.classList.remove('videos-boot-loading');
    } catch (_) {}
    hideSoftFeedLoading();
    if (!fromChatHome) {
      hideLoadingAnimation({ force: true });
    }
    bootGate.active = false;
    bootGate.released = true;
    bootGate.releasePromise = null;
    startFeedOrderAgain();
    if (!state.feedMode || state.feedMode === 'all') applyFeedDomOrder(getDisplayVideos());

    // גיבוי נדיר אם נשארו pending ישנים — רק כרטיסים עם מדיה מוכנה | HYPER CORE TECH
    try {
      await applyPendingNewPostsToDom();
    } catch (_) {}
    try {
      revealReadyFeedPosts();
    } catch (_) {}

    try {
      const viewport = document.querySelector('.videos-feed__viewport');
      if (viewport) viewport.scrollTop = 0;
    } catch (_) {}

    requestAnimationFrame(() => {
      autoPlayFirstVideo();
    });

    // משיחות: בלי loadVideos — שם firstCardRendered עדיין false וזה פותח LoadNug | HYPER CORE TECH
    if (!fromChatHome) {
      loadVideos().catch((err) => console.warn('[videos] warm Home loadVideos failed', err));
    }
    return;
  }

  // הפעלה קרה (אין פיד במכשיר) — דף טעינה עד הפוסט הראשון | HYPER CORE TECH
  // מבית עם תוכן — לא מגיעים לכאן | HYPER CORE TECH
  if (preferWarm) {
    console.warn('[videos] Home refresh skipped cold LoadNug — no content yet');
    return;
  }

  rearmBootGate('home-cold-refresh', { showSoft: false, holdMs: 0 });
  showLoadingAnimation();
  setLoadingStatus('טוען את הפיד...');
  setLoadingProgress(30);

  try {
    const viewport = document.querySelector('.videos-feed__viewport');
    if (viewport) viewport.scrollTop = 0;
  } catch (_) {}

  state.videos = sortVideosByCreatedAtDesc(Array.isArray(state.videos) ? state.videos : []);
  restartOriginalLoadingScreen();

  if (typeof forceFullFeedRerender === 'function') {
    forceFullFeedRerender();
  } else {
    renderVideos();
  }

  showLoadingAnimation();
  try {
    const viewport = document.querySelector('.videos-feed__viewport');
    if (viewport) viewport.scrollTop = 0;
  } catch (_) {}

  await ensureBootFeedReady();
  if (!bootGate.released) {
    await releaseBootLoading('soft-refresh-fallback');
  }

  loadVideos().catch((err) => console.warn('[videos] soft refresh loadVideos failed', err));
}

// חלק יאללה וידאו (videos.js) – עדכון מד טעינה והודעות סטטוס | HYPER CORE TECH
function setLoadingProgress(percent) {
  const clamped = Math.min(100, Math.max(0, Number(percent) || 0));
  const fill = document.getElementById('videosLoadingBarFill');
  if (fill) {
    fill.style.width = `${clamped}%`;
  }
  const pctEl = document.getElementById('videosLoadingPct');
  if (pctEl) {
    pctEl.textContent = `${Math.round(clamped)}%`;
  }
  // סנכרון ל־LoadNug (המד הויזואלי האמיתי) | HYPER CORE TECH
  try {
    const bar = document.querySelector('#sosLoadNugOverlay .sos-loadnug__bar');
    const pct = document.querySelector('#sosLoadNugOverlay .sos-loadnug__pct');
    const progress = document.querySelector('#sosLoadNugOverlay .sos-loadnug__progress');
    if (bar) bar.style.width = `${clamped}%`;
    if (pct) pct.textContent = `${Math.round(clamped)}%`;
    if (progress) progress.setAttribute('aria-valuenow', String(Math.round(clamped)));
  } catch (_) {}
}

function setLoadingStatus(message) {
  const status = document.getElementById('videosLoadingStatus');
  if (status) {
    status.textContent = message;
  }
  try {
    const ln = document.querySelector('#sosLoadNugOverlay .sos-loadnug__status');
    if (ln && message) ln.textContent = message;
  } catch (_) {}
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFeedCard(eventId, timeoutMs = 12000) {
  if (!eventId) return null;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const card = selectors.stream?.querySelector(`.videos-feed__card[data-event-id="${eventId}"]`);
    if (card) return card;
    await sleepMs(40);
  }
  return null;
}

function waitForMediaElementReady(el, { timeoutMs = BOOT_MEDIA_TIMEOUT_MS, events = ['loadeddata', 'canplay'] } = {}) {
  return new Promise((resolve) => {
    if (!el) {
      resolve(false);
      return;
    }
    if (el.tagName === 'VIDEO' && el.readyState >= 2) {
      resolve(true);
      return;
    }
    if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0) {
      resolve(true);
      return;
    }
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(!!ok);
    };
    const onOk = () => done(true);
    const onErr = () => done(false);
    const timer = setTimeout(() => done(false), timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      events.forEach((name) => el.removeEventListener(name, onOk));
      el.removeEventListener('error', onErr);
    };
    events.forEach((name) => el.addEventListener(name, onOk, { once: true }));
    el.addEventListener('error', onErr, { once: true });
  });
}

async function waitForPostMediaPlayable(video) {
  if (!video?.id) return false;
  const card = await waitForFeedCard(video.id);
  if (!card) return false;
  const mediaDiv = card.querySelector('.videos-feed__media');
  if (!mediaDiv) return false;
  const type = mediaDiv.dataset.mediaType || '';

  if (type === 'youtube') {
    const thumb = mediaDiv.querySelector('img.videos-feed__media-thumb, img');
    if (!thumb) return true;
    return waitForMediaElementReady(thumb, { events: ['load'], timeoutMs: 12000 });
  }
  if (type === 'image') {
    const img = mediaDiv.querySelector('img');
    if (!img) return true;
    return waitForMediaElementReady(img, { events: ['load'], timeoutMs: 12000 });
  }
  if (type === 'file') {
    const videoEl = mediaDiv.querySelector('video');
    if (!videoEl) return false;
    // פריים ראשון מספיק להצגה — לא מחכים להורדה מלאה / canplaythrough | HYPER CORE TECH
    if (videoEl.readyState >= 2 || (videoEl.videoWidth > 0 && videoEl.readyState >= 1)) {
      return true;
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        clearTimeout(timer);
        videoEl.removeEventListener('loadeddata', onOk);
        videoEl.removeEventListener('canplay', onOk);
        videoEl.removeEventListener('loadedmetadata', onOk);
        videoEl.removeEventListener('error', onErr);
        resolve(!!ok);
      };
      const onOk = () => done(true);
      const onErr = () => done(false);
      const poll = setInterval(() => {
        if (videoEl.readyState >= 2 || (videoEl.videoWidth > 0 && videoEl.readyState >= 1)) {
          done(true);
        }
      }, 100);
      const timer = setTimeout(() => done(false), BOOT_MEDIA_TIMEOUT_MS);
      videoEl.addEventListener('loadeddata', onOk, { once: true });
      videoEl.addEventListener('canplay', onOk, { once: true });
      videoEl.addEventListener('loadedmetadata', onOk, { once: true });
      videoEl.addEventListener('error', onErr, { once: true });
    });
  }
  // live/game/other — לא חוסמים את ה-boot יותר מדי
  return true;
}

function prioritizeBootDownloads(posts) {
  if (!Array.isArray(posts) || !posts.length || !videoDownloadQueue.length) return;
  const keys = new Set();
  posts.forEach((p) => {
    if (p?.hash) keys.add(p.hash);
    if (p?.videoUrl) keys.add(p.videoUrl);
  });
  if (!keys.size) return;
  const priority = [];
  const rest = [];
  videoDownloadQueue.forEach((item) => {
    const key = item.hash || item.url;
    if (keys.has(key)) priority.push(item);
    else rest.push(item);
  });
  if (priority.length) {
    videoDownloadQueue = [...priority, ...rest];
    console.log('[videos] prioritized boot downloads', { count: priority.length });
  }
}

function removeVideoElFromDownloadQueue(videoEl) {
  if (!videoEl || !videoDownloadQueue.length) return;
  videoDownloadQueue = videoDownloadQueue.filter((item) => item.videoEl !== videoEl);
}

function revealVideoSurface(mediaDiv, videoEl) {
  if (!videoEl) return;
  try {
    if (mediaDiv) {
      mediaDiv.dataset.mediaPending = '0';
      applyDesktopVideoAspect(mediaDiv, videoEl);
    }
    videoEl.style.visibility = 'visible';
    videoEl.style.opacity = '1';
    videoEl.style.background = '#000';
  } catch (_) {}
}

function revealBootVideoFrame(video) {
  if (!video?.id || !selectors.stream) return;
  try {
    const card = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
    const mediaDiv = card?.querySelector('.videos-feed__media');
    const videoEl = mediaDiv?.querySelector('video');
    if (!videoEl) return;
    // ב־Android לא לחשוף משטח ירוק לפני playing | HYPER CORE TECH
    if (videoEl.readyState >= 2 && !videoEl.paused && videoEl.videoWidth > 0) {
      revealVideoSurface(mediaDiv, videoEl);
      return;
    }
    const onPlaying = () => revealVideoSurface(mediaDiv, videoEl);
    videoEl.addEventListener('playing', onPlaying, { once: true });
    // גיבוי אם כבר יש פריים בלי playing | HYPER CORE TECH
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      revealVideoSurface(mediaDiv, videoEl);
    }
  } catch (_) {}
}

function updateCardAuthorUi(video) {
  if (!video?.id || !selectors.stream) return;
  const card = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
  if (!card) return;
  const btn = card.querySelector('.videos-feed__action--avatar');
  if (!btn) return;
  if (video.authorPicture) {
    let img = btn.querySelector('img');
    if (!img) {
      btn.textContent = '';
      img = document.createElement('img');
      img.alt = video.authorName || 'משתמש';
      btn.appendChild(img);
    }
    img.src = video.authorPicture;
    img.alt = video.authorName || 'משתמש';
  }
  if (video.authorName) {
    btn.setAttribute('aria-label', video.authorName);
    const nameEl = card.querySelector('[data-author-name], .videos-feed__name');
    if (nameEl) nameEl.textContent = video.authorName;
  }
  updateVideoLikeButton(video.id);
  const commentCount = getVisibleCommentCount(video.id);
  const commentEl = card.querySelector(`[data-comment-count="${video.id}"]`);
  if (commentEl) {
    if (commentCount > 0) {
      commentEl.textContent = String(commentCount);
      commentEl.style.display = '';
    } else {
      commentEl.textContent = '';
      commentEl.style.display = 'none';
    }
  }
}

const isStubAuthorName = (name, pubkey) => !name || name === 'משתמש' || name === `משתמש ${String(pubkey || '').slice(0, 8)}`;

/** A name or picture that arrived from the servers goes to every post of that person, on screen and in the saved feed. */
let authorSaveTimer = 0;
function applyAuthorProfile(pubkey, profile) {
  if (!pubkey || !profile || isStubAuthorName(profile.name, pubkey)) return;
  let changed = false;
  state.videos.forEach((video) => {
    if (video?.p2pLive || String(video?.pubkey || '').toLowerCase() !== pubkey) return;
    const picture = profile.picture || video.authorPicture || '';
    if (video.authorName === profile.name && (video.authorPicture || '') === picture) return;
    video.authorName = profile.name;
    video.authorPicture = picture;
    if (profile.initials) video.authorInitials = profile.initials;
    changed = true;
    updateCardAuthorUi(video);
  });
  if (!changed) return;
  clearTimeout(authorSaveTimer);
  authorSaveTimer = setTimeout(() => saveFeedCache(state.videos), 3000);
}
(window.NostrApp || (window.NostrApp = {})).onAuthorProfile = applyAuthorProfile;

/** A post that is drawn without its author's name: use what is known by now, or ask once (and once more if no server answered). */
const authorAsked = new Set();
function completeAuthor(video) {
  const app = window.NostrApp || {};
  const key = String(video?.pubkey || '').toLowerCase();
  if (!key || !isStubAuthorName(video.authorName, key)) return;
  const known = app.profileCache?.get?.(key);
  if (known && !isStubAuthorName(known.name, key)) {
    video.authorName = known.name;
    video.authorPicture = known.picture || '';
    if (known.initials) video.authorInitials = known.initials;
    return;
  }
  if (authorAsked.has(key) || typeof app.fetchProfile !== 'function') return;
  authorAsked.add(key);
  const ask = () => Promise.resolve(app.fetchProfile(key)).catch(() => null);
  ask().then((profile) => {
    if (profile && !isStubAuthorName(profile.name, key)) return;
    setTimeout(() => { app.profileMissAt?.delete?.(key); ask(); }, 20000);
  });
}

async function loadBootMetaForPosts(posts) {
  const app = window.NostrApp || {};
  const ids = posts.map((p) => p.id).filter(Boolean);
  const authors = [...new Set(posts.map((p) => p.pubkey).filter(Boolean))];
  setLoadingStatus('טוען לייקים, תגובות ופרופילים...');
  setLoadingProgress(72);

  const tasks = [];
  if (ids.length) {
    tasks.push(requestEngagementHydration(ids).catch((err) => {
      console.warn('[videos] boot likes/comments failed', err);
    }));
  }
  if (authors.length && typeof app.fetchProfile === 'function') {
    authors.forEach((pubkey) => {
      tasks.push(app.fetchProfile(pubkey).catch(() => null));
    });
  }
  await Promise.all(tasks);

  posts.forEach((video) => {
    const profile = app.profileCache?.get(video.pubkey) || {};
    if (profile.name) video.authorName = profile.name;
    if (profile.picture) video.authorPicture = profile.picture;
    if (profile.initials) video.authorInitials = profile.initials;
    updateCardAuthorUi(video);
  });
}

// מצב כרטיס בחלון הבוט: ready = מחובר ומוכן לצפייה; settled = נכשל / בפארק / יוטיוב | HYPER CORE TECH
function bootCardState(video) {
  if (!video?.id) return 'settled';
  const card = selectors.stream?.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
  if (card && card.dataset.mediaReady === 'ready' && card.style.display !== 'none') {
    const type = card.querySelector('.videos-feed__media')?.dataset?.mediaType || '';
    if (type === 'youtube' && !BOOT_YOUTUBE_ELIGIBLE) return 'settled';
    return 'ready';
  }
  const outcome = feedCardOutcome.get(video.id);
  if (outcome === 'failed' || outcome === 'parked' || isMediaUnavailable(video)) return 'settled';
  return 'pending';
}

// ---- פיד ריק: קבוצה שעוד אין בה פוסטים ----
const EMPTY_FEED_CHECKS = window.SOS_GROUP ? 2 : 4;
const EMPTY_FEED_OFFLINE_MS = 12000;
const EMPTY_FEED_POLL_MS = 8000;
let emptyFeedChecks = 0;
let emptyFeedSince = 0;
let emptyFeedTimer = null;

function anyRelayConnected() {
  try {
    const list = window.NostrApp?.pool?.listConnectionStatus?.();
    return !list || Array.from(list.values()).some(Boolean);
  } catch (_) {
    return true;
  }
}

// נקרא אחרי טעינה מלאה שלא הביאה אף פוסט להצגה. "ריק" נאמר רק כשהשרתים באמת ענו, יותר מפעם אחת | HYPER CORE TECH
function noteEmptyFeed() {
  if (state.feedMode && state.feedMode !== 'all') return;
  const connected = anyRelayConnected() && navigator.onLine !== false;
  if (!emptyFeedSince) emptyFeedSince = Date.now();
  if (connected) emptyFeedChecks += 1;
  const empty = connected && emptyFeedChecks >= EMPTY_FEED_CHECKS;
  const offline = !connected && Date.now() - emptyFeedSince >= EMPTY_FEED_OFFLINE_MS;
  const view = window.NostrApp?.FeedEmpty;
  if ((empty || offline) && view) {
    view.show({ offline });
    if (selectors.status) selectors.status.style.display = 'none';
    if (!bootGate.released) releaseBootLoading(offline ? 'offline' : 'empty-feed');
  }
  clearTimeout(emptyFeedTimer);
  emptyFeedTimer = setTimeout(() => {
    if (getDisplayVideos().length) return;
    loadVideos().catch((err) => console.warn('[videos] empty feed check failed', err));
  }, bootGate.released ? EMPTY_FEED_POLL_MS : 1500);
}

// הפוסט האחרון נמחק בזמן שהפיד פתוח | HYPER CORE TECH
let emptyFeedWatchTimer = null;
function watchForEmptiedFeed() {
  if (!selectors.stream || typeof MutationObserver !== 'function') return;
  new MutationObserver(() => {
    if (!bootGate.released || selectors.stream.childElementCount) return;
    clearTimeout(emptyFeedWatchTimer);
    emptyFeedWatchTimer = setTimeout(() => {
      if (!selectors.stream.childElementCount && !getDisplayVideos().length) noteEmptyFeed();
    }, 700);
  }).observe(selectors.stream, { childList: true });
}

// חלק טעינה (videos.js) – סגירת LoadNug כש־2 מתוך חלון 6 הראשונים מוכנים; פריט מת לא חוסם | HYPER CORE TECH
async function ensureBootFeedReady() {
  syncFeedWarmupPauseWithChat('boot');
  if (bootGate.released) return;
  if (bootGate.releasePromise) return bootGate.releasePromise;

  bootGate.releasePromise = (async () => {
    showLoadingAnimation();
    setLoadingStatus('מכין את הפוסטים הראשונים...');
    setLoadingProgress(50);

    let posts = getDisplayVideos().slice(0, BOOT_CANDIDATE_WINDOW);
    if (!posts.length) {
      console.log('[videos] boot gate: no posts yet');
      bootGate.releasePromise = null;
      noteEmptyFeed();
      return;
    }

    const startedAt = Date.now();
    let reason = '';
    let localTry = 0;
    while (!bootGate.released) {
      posts = getDisplayVideos().slice(0, BOOT_CANDIDATE_WINDOW);
      const states = posts.map(bootCardState);
      const ready = states.filter((s) => s === 'ready').length;
      const need = Math.max(1, Math.min(BOOT_READY_POST_COUNT, posts.length));
      setLoadingProgress(50 + (Math.min(ready, need) / need) * 40);
      const first = states.find((s) => s !== 'settled');
      if (ready >= need || first === 'ready') {
        reason = `boot-ready media=${ready}/${need}`;
        break;
      }
      if (!ready && localTry < 2 && (Date.now() - startedAt >= BOOT_LOCAL_AFTER_MS[localTry] || states.every((s) => s === 'settled'))) {
        localTry += 1;
        if (bringLocalPostsFirst(localTry === 2)) {
          localTry = 2;
          forceFullFeedRerender();
        }
        await sleepMs(50);
        continue;
      }
      if (posts.length && states.every((s) => s !== 'pending')) {
        reason = `boot-degraded media=${ready}/${need} settled`;
        break;
      }
      if (Date.now() - startedAt >= BOOT_MEDIA_TIMEOUT_MS) {
        reason = `boot-degraded media=${ready}/${need} timeout`;
        break;
      }
      await sleepMs(100);
    }

    if (bootGate.released) {
      bootGate.releasePromise = null;
      return;
    }

    posts.forEach((p) => revealBootVideoFrame(p));
    await releaseBootLoading(reason);

    loadBootMetaForPosts(posts).catch((err) => {
      console.warn('[videos] boot meta after release failed', err);
    });
  })().catch(async (err) => {
    console.warn('[videos] ensureBootFeedReady failed', err);
    await releaseBootLoading('boot-error-fallback');
  });

  return bootGate.releasePromise;
}

// חלק יאללה וידאו (videos.js) – יצירת הודעת סטטוס למשתמש
function setStatus(message) {
  if (!selectors.status) {
    return;
  }
  selectors.status.textContent = message;
  selectors.status.style.display = 'block';
}

// חלק יאללה וידאו (videos.js) – זיהוי YouTube כולל Shorts / בלי www | HYPER CORE TECH
function parseYouTube(link) {
  if (!link) return null;
  const raw = String(link).trim();
  if (!raw || !/youtu\.?be/i.test(raw)) return null;
  const patterns = [
    /(?:youtube\.com\/shorts\/)([\w-]{11})/i,
    /(?:youtu\.be\/)([\w-]{11})/i,
    /(?:youtube\.com\/embed\/)([\w-]{11})/i,
    /(?:youtube\.com\/live\/)([\w-]{11})/i,
    /(?:youtube\.com\/watch\?(?:[^#]*&)?v=)([\w-]{11})/i,
    /(?:youtube\.com\/watch\?.*[?&]v=)([\w-]{11})/i,
    /[?&]v=([\w-]{11})/i
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

// חלק יאללה וידאו (videos.js) – זיהוי אם קישור הוא וידאו
function isHlsLiveLink(link) {
  const App = window.NostrApp || {};
  if (typeof App.isHlsLiveUrl === 'function') return App.isHlsLiveUrl(link);
  if (!link) return false;
  return /\.m3u8(\?|#|$)/i.test(link) || /(mediatailor|amagi\.tv|\/hls\/)/i.test(link);
}

/** The site's own games only (game-embed.js holds the list). */
function isPlayableGameLink(link) {
  const App = window.NostrApp || {};
  return !!link && typeof App.isPlayableGameUrl === 'function' && App.isPlayableGameUrl(link);
}

/** An address that a video uploaded to the network can have. */
function isFeedVideoAddress(link, hash) {
  return !!hash || isVideoLink(link);
}

function isVideoLink(link) {
  if (!link) return false;
  if (isHlsLiveLink(link)) return false;
  if (isPlayableGameLink(link)) return false;
  if (link.startsWith('data:video')) return true;
  if (link.startsWith('blob:')) return true;
  if (/\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(link)) return true;
  // Blossom / CDN / sovbit בלי סיומת — כולל files.sovbit.host/ | HYPER CORE TECH
  if (/^https?:\/\//i.test(link) && !isImageLink(link)) {
    if (/sovbit|blossom|void\.cat|nostr\.build|satellite\.earth|media\.|cdn\.|primal\.net/i.test(link)) {
      return true;
    }
    if (/\/(blob\/)?[a-f0-9]{64}(\.[a-z0-9]+)?(\?|#|$)/i.test(link)) {
      return true;
    }
  }
  return false;
}

// חלק יאללה וידאו (videos.js) – זיהוי אם קישור הוא תמונה | HYPER CORE TECH
function isImageLink(link) {
  if (!link) return false;
  if (link.startsWith('data:image')) return true;
  if (/\.(jpe?g|png|gif|webp)$/i.test(link)) return true;
  return false;
}

function collectAlbumFromEvent(event, mediaLinks) {
  const imageUrls = (mediaLinks || []).filter(isImageLink);
  let seconds = 5;
  if (Array.isArray(event?.tags)) {
    event.tags.forEach((tag) => {
      if (!Array.isArray(tag)) return;
      if (tag[0] === 'album') {
        const n = Number(tag[1]);
        if (n >= 1 && n <= 15) seconds = n;
      }
    });
  }
  return {
    imageUrls,
    albumSeconds: imageUrls.length > 1 ? seconds : 0,
  };
}

// חלק אפקטים (videos.js) – חילוץ תגית fx מהאירוע במידת הצורך | HYPER CORE TECH
function extractFxTag(event) {
  if (!event || !Array.isArray(event.tags)) return null;
  const fxTag = event.tags.find((tag) => Array.isArray(tag) && tag[0] === 'fx' && tag[1]);
  return fxTag ? String(fxTag[1]) : null;
}

// חלק אפקטים (videos.js) – קביעת ערך fx ברירת מחדל לפוסטים עם data:image | HYPER CORE TECH
function resolveFxValue(event, imageUrl) {
  const fxValue = extractFxTag(event);
  if (fxValue) return fxValue;
  if (typeof imageUrl === 'string' && imageUrl.startsWith('data:image')) {
    return 'zoomin';
  }
  return null;
}

// חלק יאללה וידאו (videos.js) – בניית קלף HTML לכל וידאו
function renderVideoCard(video) {
  completeAuthor(video);
  const article = document.createElement('article');
  article.className = 'videos-feed__card';
  article.setAttribute('role', 'listitem');
  article.setAttribute('data-event-id', video.id);
  if (video.fx) {
    article.dataset.fx = video.fx;
    article.classList.add('videos-feed__card--fx');
  }

  let resolveReady;
  let rejectReady;
  const mediaReadyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  const markReady = () => {
    markCardMediaReady(article);
    resolveReady();
  };

  const failReady = (error) => {
    rejectReady(error || new Error('media failed'));
  };

  const mediaDiv = document.createElement('div');
  mediaDiv.className = 'videos-feed__media';

  if (video.gameUrl) {
    mediaDiv.dataset.mediaType = 'game-embed';
    mediaDiv.dataset.gameUrl = video.gameUrl;
    if (video.gameForced) mediaDiv.dataset.gameForced = '1';
    mediaDiv.classList.add('videos-feed__media--game');

    const AppGame = window.NostrApp || {};
    if (typeof AppGame.removeGameBadge === 'function') {
      AppGame.removeGameBadge(mediaDiv);
    }

    // placeholder עד שהמשחק נטען אוטומטית (כמו ערוץ חי) | HYPER CORE TECH
    const placeholder = document.createElement('div');
    placeholder.className = 'videos-feed__game-placeholder';
    placeholder.setAttribute('data-game-tap-zone', '');
    placeholder.innerHTML = '<i class="fa-solid fa-gamepad"></i><span>טוען משחק...</span>';
    mediaDiv.appendChild(placeholder);

    if (typeof AppGame.ensureGameFullscreenControls === 'function') {
      AppGame.ensureGameFullscreenControls(mediaDiv);
    }
    if (typeof AppGame.ensureGameScrollShield === 'function') {
      AppGame.ensureGameScrollShield(mediaDiv);
    }

    const playOverlay = document.createElement('button');
    playOverlay.type = 'button';
    playOverlay.className = 'videos-feed__play-overlay';
    playOverlay.setAttribute('aria-label', 'Play game');
    playOverlay.setAttribute('data-play-toggle', '');
    playOverlay.innerHTML = '<i class="fa-solid fa-play"></i>';
    playOverlay.style.display = 'none';
    centerPlayOverlayButton(playOverlay);
    mediaDiv.appendChild(playOverlay);

    queueMicrotask(markReady);
  } else if (video.liveUrl) {
    mediaDiv.dataset.mediaType = 'hls-live';
    mediaDiv.dataset.liveUrl = video.liveUrl;
    mediaDiv.dataset.videoUrl = video.liveUrl;
    mediaDiv.dataset.liveCaption = video.content || '';
    if (video.liveTvgId) mediaDiv.dataset.liveTvgId = String(video.liveTvgId);
    if (video.liveChannelNumber) mediaDiv.dataset.liveChannelNumber = String(video.liveChannelNumber);
    if (video.liveChannelId) mediaDiv.dataset.liveChannelId = String(video.liveChannelId);
    if (video.liveCategory) mediaDiv.dataset.liveCategory = String(video.liveCategory);
    // שם ערוץ מהקטלוג/כיתוב נעול — לא יוחלף בזבל מ־URL/פלייליסט | HYPER CORE TECH
    if (video.liveCatalog || (video.content && String(video.content).trim())) {
      mediaDiv.dataset.liveChannelLocked = '1';
    }

    const videoEl = document.createElement('video');
    videoEl.controls = false;
    videoEl.muted = true;
    videoEl.loop = false;
    videoEl.playsInline = true;
    videoEl.autoplay = false;
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    videoEl.preload = 'auto';
    videoEl.className = 'videos-feed__media-video';
    mediaDiv.appendChild(videoEl);

    // LIVE בדסקטופ — ברירת מחדל 16:9; מתעדכן כשיש metadata | HYPER CORE TECH
    try { applyDesktopVideoAspect(mediaDiv, 16, 9); } catch (_) {}
    videoEl.addEventListener('loadedmetadata', () => {
      try { applyDesktopVideoAspect(mediaDiv, videoEl); } catch (_) {}
    });

    const AppLive = window.NostrApp || {};
    if (typeof AppLive.ensureLiveBadge === 'function') {
      AppLive.ensureLiveBadge(mediaDiv);
    } else {
      const badge = document.createElement('div');
      badge.className = 'videos-live-badge';
      badge.innerHTML = '<span class="videos-live-badge__dot"></span><span class="videos-live-badge__text">LIVE IPTV</span>';
      mediaDiv.appendChild(badge);
    }
    if (typeof AppLive.ensureLiveMetaOverlay === 'function') {
      AppLive.ensureLiveMetaOverlay(mediaDiv);
    }
    if (typeof AppLive.setLiveMetaOverlay === 'function' && video.content) {
      AppLive.setLiveMetaOverlay(mediaDiv, { channelName: video.content });
    }
    // מסך טעינה כמו משחקים – בלי שלג/מד סריקה | HYPER CORE TECH
    if (typeof AppLive.setLiveLoadingVisible === 'function') {
      AppLive.setLiveLoadingVisible(mediaDiv, true, 'טוען ערוץ...');
    } else if (typeof AppLive.setTuningVisible === 'function') {
      AppLive.setTuningVisible(mediaDiv, true, 'טוען ערוץ...');
    }
    if (typeof AppLive.ensureFullscreenControls === 'function') {
      AppLive.ensureFullscreenControls(mediaDiv);
    }

    const playOverlay = document.createElement('button');
    playOverlay.type = 'button';
    playOverlay.className = 'videos-feed__play-overlay';
    playOverlay.setAttribute('aria-label', 'Play live channel');
    playOverlay.setAttribute('data-play-toggle', '');
    playOverlay.innerHTML = '<i class="fa-solid fa-play"></i>';
    playOverlay.hidden = true;
    playOverlay.style.display = 'none';
    centerPlayOverlayButton(playOverlay);
    mediaDiv.appendChild(playOverlay);

    // כרטיס מוצג מיד – מטא־דאטה + בריאות ברקע (בלי שלג) | HYPER CORE TECH
    queueMicrotask(() => {
      markReady();
      if (typeof AppLive.enrichLiveCardMeta === 'function') {
        AppLive.enrichLiveCardMeta(mediaDiv, {
          url: video.liveUrl,
          content: video.content || '',
          lockedName: video.liveCatalog ? (video.content || '') : '',
        }).catch(() => {});
      }
      if (typeof AppLive.checkHlsHealth === 'function') {
        AppLive.checkHlsHealth(video.liveUrl).then((health) => {
          if (health && health.playlistMeta && typeof AppLive.enrichLiveCardMeta === 'function') {
            AppLive.enrichLiveCardMeta(mediaDiv, {
              url: video.liveUrl,
              content: video.content || '',
              lockedName: video.liveCatalog ? (video.content || '') : '',
              playlistMeta: health.playlistMeta,
            }).catch(() => {});
          }
          // ערוץ קטלוג שנכשל – מסמנים offline ומסירים מהפיד | HYPER CORE TECH
          if (video.liveCatalog && health && health.ok === false && !health.unverified) {
            if (typeof AppLive.markLiveTvChannelOffline === 'function' && video.liveChannelId) {
              AppLive.markLiveTvChannelOffline(video.liveChannelId);
            }
            const card = mediaDiv.closest('.videos-feed__card');
            if (card) card.remove();
            if (Array.isArray(state.liveTvVideos)) {
              state.liveTvVideos = state.liveTvVideos.filter((v) => v && v.id !== video.id);
            }
          }
        }).catch(() => {});
      }
    });
  } else if (video.p2pLive) {
    // שידור חי P2P מהמשתמשים – כרטיס רגיל בפיד עם אותן פעולות צד | HYPER CORE TECH
    mediaDiv.dataset.mediaType = 'p2p-live';
    mediaDiv.dataset.liveOwner = video.p2pLiveOwner || video.pubkey || '';
    mediaDiv.dataset.liveSlug = video.p2pLiveSlug || 'live';
    mediaDiv.dataset.liveRoomId = video.p2pLiveRoomId || video.id || '';
    if (video.content) mediaDiv.dataset.liveTitle = String(video.content);

    const videoEl = document.createElement('video');
    videoEl.controls = false;
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.autoplay = false;
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    videoEl.className = 'videos-feed__media-video';
    mediaDiv.appendChild(videoEl);

    // מצמידים סטרים מאומת מראש — בלי כרטיס ריק | HYPER CORE TECH
    try {
      const pendingMap = (window.NostrApp && window.NostrApp._p2pLivePendingStreams) || null;
      const pendingStream = pendingMap && pendingMap.get(video.id);
      if (pendingStream) {
        videoEl.srcObject = pendingStream;
        videoEl.muted = true;
        mediaDiv.dataset.p2pLiveJoined = '1';
        mediaDiv.classList.add('videos-feed__media--ready');
        try {
          videoEl.play().then(() => {
            videoEl.muted = false;
          }).catch(() => {
            videoEl.muted = true;
            videoEl.play().catch(() => {});
          });
        } catch (_) {}
        try {
          const LiveApp = window.NostrApp || {};
          LiveApp._p2pLiveActiveMedia = mediaDiv;
        } catch (_) {}
      }
    } catch (_) {}

    try { applyDesktopVideoAspect(mediaDiv, 9, 16); } catch (_) {}

    const badge = document.createElement('div');
    badge.className = 'videos-p2p-live-badge';
    badge.innerHTML = '<span class="videos-p2p-live-badge__dot" aria-hidden="true"></span><span>LIVE</span>';
    mediaDiv.appendChild(badge);

    const hint = document.createElement('div');
    hint.className = 'videos-p2p-live-hint';
    hint.textContent = 'מתחבר לשידור חי…';
    if (videoEl.srcObject) hint.hidden = true;
    mediaDiv.appendChild(hint);

    const playOverlay = document.createElement('button');
    playOverlay.type = 'button';
    playOverlay.className = 'videos-feed__play-overlay';
    playOverlay.setAttribute('aria-label', 'Play live');
    playOverlay.setAttribute('data-play-toggle', '');
    playOverlay.innerHTML = '<i class="fa-solid fa-play"></i>';
    playOverlay.hidden = true;
    playOverlay.style.display = 'none';
    centerPlayOverlayButton(playOverlay);
    mediaDiv.appendChild(playOverlay);

    // צ'אט TikTok מעל הווידאו (לא דוחף פריסה) | HYPER CORE TECH
    try {
      const LiveApp = window.NostrApp || {};
      if (video.p2pLiveRoomId && typeof LiveApp.attachP2pLiveViewerChat === 'function') {
        LiveApp.attachP2pLiveViewerChat(mediaDiv, video.p2pLiveRoomId);
      }
    } catch (_) {}

    queueMicrotask(markReady);
  } else if (video.youtubeId && !video.videoUrl && !(video.imageUrl && isVideosGeneralFeedMode())) {
    mediaDiv.dataset.mediaType = 'youtube';
    mediaDiv.dataset.youtubeId = video.youtubeId;

    const thumb = document.createElement('img');
    thumb.src = `https://i.ytimg.com/vi/${video.youtubeId}/maxresdefault.jpg`;
    thumb.alt = 'YouTube Video';
    thumb.className = 'videos-feed__media-thumb';
    thumb.loading = 'lazy';
    thumb.decoding = 'async';
    thumb.onerror = () => {
      thumb.src = `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`;
      thumb.onerror = null;
    };
    mediaDiv.appendChild(thumb);

    const playOverlay = document.createElement('button');
    playOverlay.type = 'button';
    playOverlay.className = 'videos-feed__play-overlay';
    playOverlay.setAttribute('aria-label', 'Play video');
    playOverlay.setAttribute('data-play-toggle', '');
    playOverlay.innerHTML = '<i class="fa-solid fa-play"></i>';
    centerPlayOverlayButton(playOverlay);
    mediaDiv.appendChild(playOverlay);

    try { applyDesktopVideoAspect(mediaDiv, 16, 9); } catch (_) {}
    // לא נכנסים לפיד עד שאימות לינק + thumb — מונע כרטיסים ריקים | HYPER CORE TECH
    (async () => {
      try {
        const okLink = await verifyYouTubeIdAvailable(video.youtubeId);
        if (!okLink) {
          failReady(new Error('youtube-unavailable'));
          return;
        }
        const thumbOk = await waitForMediaElementReady(thumb, { events: ['load'], timeoutMs: 12000 });
        if (!thumbOk && !(thumb.complete && thumb.naturalWidth > 0)) {
          failReady(new Error('youtube-thumb-failed'));
          return;
        }
        markReady();
      } catch (err) {
        failReady(err || new Error('youtube-ready-failed'));
      }
    })();
  } else if (video.videoUrl || ((video.hash || video.fromDeepLink) && !video.imageUrl)) {
    try { enrichVideoMediaSources(video); } catch (_) {}
    if (!video.videoUrl) {
      // אין מקור מדיה — נכשל מיד | HYPER CORE TECH
      queueMicrotask(() => failReady(new Error('no-media-url')));
      mediaDiv.dataset.mediaType = 'file';
    } else {
    mediaDiv.dataset.mediaType = 'file';
    mediaDiv.dataset.videoUrl = video.videoUrl;

    const videoEl = document.createElement('video');
    const mediaHashKey = String(video.hash || '').trim().toLowerCase();
    if (mediaHashKey) videoEl.dataset.mediaHash = mediaHashKey;
    videoEl.controls = false;
    videoEl.controlsList = 'nodownload nofullscreen noremoteplayback';
    videoEl.disablePictureInPicture = true;
    videoEl.muted = false; // וידאו מתחיל עם קול (ללא מיוט)
    videoEl.loop = true; // לופ כמו טיקטוק
    videoEl.playsInline = true;
    videoEl.autoplay = false; // חלק תאימות iOS (videos.js) – נשלט ידנית | HYPER CORE TECH
    
    // חלק תאימות iOS (videos.js) – תכונות HTML5 נדרשות לספארי | HYPER CORE TECH
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    videoEl.setAttribute('x-webkit-airplay', 'deny');
    videoEl.setAttribute('disableRemotePlayback', '');
    videoEl.setAttribute('disablePictureInPicture', '');
    videoEl.setAttribute('controlsList', 'nodownload nofullscreen noremoteplayback');
    
    // חלק תאימות iOS (videos.js) – preload=auto נדרש לספארי כדי ש-loadeddata יירה | HYPER CORE TECH
    videoEl.preload = 'auto';
    videoEl.className = 'videos-feed__media-video';
    // מוסתר עד playing — מונע משטח ירוק של MediaCodec ב־Android | HYPER CORE TECH
    mediaDiv.dataset.mediaPending = '1';
    videoEl.style.opacity = '0';
    videoEl.style.visibility = 'hidden';
    videoEl.style.background = '#000';
    // poster שחור בלבד בזמן טעינה — תמונה/ירוק לא יוצגו לפני פריים | HYPER CORE TECH
    videoEl.poster = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGD4DwABBAEAgLvRWwAAAABJRU5ErkJggg==';
    if (typeof video.imageUrl === 'string' && video.imageUrl) {
      videoEl.dataset.posterUrl = video.imageUrl;
    }
    mediaDiv.appendChild(videoEl);
    try {
      attachDesktopPlayerControls(mediaDiv, videoEl);
    } catch (_) {}
    try {
      if (video.captions && window.SosCaptionsFeed && typeof window.SosCaptionsFeed.attach === 'function') {
        window.SosCaptionsFeed.attach(mediaDiv, videoEl, video.captions);
      }
    } catch (_) {}

    const cleanup = () => {
      videoEl.removeEventListener('loadeddata', onLoadedData);
      videoEl.removeEventListener('loadedmetadata', onLoadedMeta);
      videoEl.removeEventListener('error', onError);
    };

    let readySettled = false;
    const settleReady = () => {
      if (readySettled) return;
      readySettled = true;
      markReady();
    };

    const onLoadedMeta = () => {
      try { applyDesktopVideoAspect(mediaDiv, videoEl); } catch (_) {}
    };

    const onLoadedData = () => {
      cleanup();
      settleReady();
      try { applyDesktopVideoAspect(mediaDiv, videoEl); } catch (_) {}
      // לא חושפים משטח ירוק ב־loadeddata — רק ב־playing / פריים אמיתי | HYPER CORE TECH
      const bootActive = document.body.classList.contains('videos-boot-loading')
        || (bootGate.active && !bootGate.released);
      if (!bootActive && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && !videoEl.paused) {
        revealVideoSurface(mediaDiv, videoEl);
      } else {
        const onPlaying = () => revealVideoSurface(mediaDiv, videoEl);
        videoEl.addEventListener('playing', onPlaying, { once: true });
        // במצב STOP עם פריים מוכן — אפשר לחשוף בזהירות | HYPER CORE TECH
        if (!globalAutoplayEnabled && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          revealVideoSurface(mediaDiv, videoEl);
        }
      }
      try {
        const ov = mediaDiv.querySelector('.videos-feed__play-overlay');
        if (ov && !document.body.classList.contains('videos-boot-loading')) {
          ov.hidden = false;
          ov.style.removeProperty('display');
          ov.style.removeProperty('opacity');
        }
      } catch (_) {}
      if (!globalAutoplayEnabled) {
        ensurePausedPreviewFrame(videoEl);
      }
    };

    const deepLinkMode = !!(video.fromDeepLink || (typeof pendingPostDeepLinkId === 'string' && video.id === pendingPostDeepLinkId));
    const mediaCandidates = deepLinkMode
      ? getVideoMediaCandidates(video)
      : [];
    let candidateIndex = 0;

    const onError = (event) => {
      // deep-link: מנסים mirror הבא לפני כשל סופי | HYPER CORE TECH
      if (deepLinkMode && candidateIndex < mediaCandidates.length - 1) {
        candidateIndex += 1;
        const nextUrl = mediaCandidates[candidateIndex];
        console.warn('[videos] deep-link mirror failed — trying next', {
          id: video.id,
          index: candidateIndex,
          host: (() => { try { return new URL(nextUrl).host; } catch (_) { return ''; } })(),
        });
        try {
          video.videoUrl = nextUrl;
          mediaDiv.dataset.videoUrl = nextUrl;
          videoEl.src = nextUrl;
          videoEl.load();
          videoEl.addEventListener('error', onError, { once: true });
        } catch (_) {
          cleanup();
          if (!readySettled) {
            failReady(event?.error || new Error('video load error'));
            readySettled = true;
          }
        }
        return;
      }
      // מקור שנכשל בזמן מעבר בין מועמדים — המנגנון ממשיך למועמד הבא | HYPER CORE TECH
      if (videoEl.dataset.sosResolving === '1') {
        videoEl.addEventListener('error', onError, { once: true });
        return;
      }
      cleanup();
      const loadErr = event?.error
        || videoEl.__sosResolveError
        || (videoEl.error && videoEl.error.code === 2 ? new Error('media-network-transient-timeout') : null)
        || new Error('video load error');
      if (!readySettled) {
        failReady(loadErr);
        readySettled = true;
      } else {
        handleCardMediaFailure(article, video.id, loadErr);
      }
    };

    videoEl.addEventListener('loadedmetadata', onLoadedMeta);
    videoEl.addEventListener('loadeddata', onLoadedData, { once: true });
    videoEl.addEventListener('error', onError, { once: true });

    const applyFallbackSrc = () => {
      // חלק תאימות iOS 17.4+ (videos.js) – שימוש ב-source element במקום src ישירות | HYPER CORE TECH
      // באג ידוע: Blob URLs לא עובדים עם src ישירות ב-iOS 17.4+
      // https://developer.apple.com/forums/thread/751063
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
      
      if (isIOS) {
        // הסרת source קיימים
        while (videoEl.firstChild) {
          videoEl.removeChild(videoEl.firstChild);
        }
        // יצירת source element
        const sourceEl = document.createElement('source');
        sourceEl.src = video.videoUrl;
        // ניחוש MIME type לפי סיומת
        const url = video.videoUrl.toLowerCase();
        if (url.includes('.webm')) {
          sourceEl.type = 'video/webm';
        } else if (url.includes('.mp4') || url.includes('.m4v')) {
          sourceEl.type = 'video/mp4';
        } else if (url.includes('.mov')) {
          sourceEl.type = 'video/quicktime';
        } else {
          sourceEl.type = 'video/mp4'; // ברירת מחדל
        }
        videoEl.appendChild(sourceEl);
      } else {
        videoEl.src = video.videoUrl;
      }
      // קריאה ל-load() הכרחית לספארי
      videoEl.load();
    };

    if (deepLinkMode && mediaCandidates.length) {
      // טעינה מיידית על אלמנט מנותק — בלי לחכות ל־mount / תור | HYPER CORE TECH
      console.log('[videos] deep-link direct candidates', {
        id: video.id,
        count: mediaCandidates.length,
        first: mediaCandidates[0],
      });
      video.videoUrl = mediaCandidates[0];
      mediaDiv.dataset.videoUrl = mediaCandidates[0];
      videoEl.src = mediaCandidates[0];
      videoEl.load();
    } else {
      // הוספה לתור הסדרתי במקום טעינה ישירה
      addToVideoDownloadQueue(
        videoEl,
        video.videoUrl,
        video.hash || '',
        Array.from(new Set([...(video.mirrors || []), video.originalVideoUrl, video.videoUrl].filter(Boolean))),
        applyFallbackSrc
      );
    }

    // מוכן רק אחרי loadeddata — לא מציגים כרטיסיה ריקה לפני שהווידאו ירד | HYPER CORE TECH
    // (בעבר היה settleReady מיידי כדי לשמור סדר מול יוטיוב; עכשיו mount ממתין ל־mediaReady בסדר הרשימה)

    // רקע שחור בזמן טעינה — בלי כפתור פליי ענק על אפור | HYPER CORE TECH
    mediaDiv.style.background = '#000';
    videoEl.style.background = '#000';

    const playOverlay = document.createElement('button');
    playOverlay.type = 'button';
    playOverlay.className = 'videos-feed__play-overlay';
    playOverlay.setAttribute('aria-label', 'Play video');
    playOverlay.setAttribute('data-play-toggle', '');
    playOverlay.innerHTML = '<i class="fa-solid fa-play"></i>';
    playOverlay.hidden = true;
    playOverlay.style.display = 'none';
    centerPlayOverlayButton(playOverlay);
    mediaDiv.appendChild(playOverlay);

    // פס התקדמות כמו טיקטוק
    const progressBar = document.createElement('div');
    progressBar.className = 'video-progress-bar';
    const progressFill = document.createElement('div');
    progressFill.className = 'video-progress-bar__fill';
    // עיגול גרירה (thumb) לפס ההתקדמות | HYPER CORE TECH
    const progressThumb = document.createElement('div');
    progressThumb.className = 'video-progress-bar__thumb';
    progressBar.appendChild(progressFill);
    progressBar.appendChild(progressThumb);
    mediaDiv.appendChild(progressBar);

    // פורמט זמן mm:ss
    const formatTime = (sec) => {
      if (!isFinite(sec) || sec < 0) return '0:00';
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return `${m}:${s.toString().padStart(2, '0')}`;
    };

    // תצוגת זמן — נראית רק בזמן גרירת פס ההתקדמות | HYPER CORE TECH
    const timeDisplay = document.createElement('div');
    timeDisplay.className = 'video-time-display';
    timeDisplay.setAttribute('aria-hidden', 'true');
    mediaDiv.appendChild(timeDisplay);

    const setTimeDisplayScrubbing = (on) => {
      timeDisplay.classList.toggle('is-scrubbing', !!on);
      timeDisplay.setAttribute('aria-hidden', on ? 'false' : 'true');
    };
    
    // עדכון פס התקדמות וזמן
    let progressTimeout = null;
    let isDragging = false;
    let knownDuration = 0;

    // Blob/WebM לעיתים בלי duration עד הלופ השני – fallback ל-seekable/buffered | HYPER CORE TECH
    const getMediaDuration = () => {
      const d = videoEl.duration;
      if (d && isFinite(d) && d > 0) {
        knownDuration = d;
        return d;
      }
      try {
        if (videoEl.seekable && videoEl.seekable.length > 0) {
          const end = videoEl.seekable.end(videoEl.seekable.length - 1);
          if (end && isFinite(end) && end > 0) {
            knownDuration = Math.max(knownDuration, end);
            return knownDuration;
          }
        }
      } catch (_) {}
      try {
        if (videoEl.buffered && videoEl.buffered.length > 0) {
          const end = videoEl.buffered.end(videoEl.buffered.length - 1);
          if (end && isFinite(end) && end > videoEl.currentTime) {
            knownDuration = Math.max(knownDuration, end);
            return knownDuration;
          }
        }
      } catch (_) {}
      return knownDuration > 0 ? knownDuration : 0;
    };
    
    const updateProgress = () => {
      const reported = getMediaDuration();
      const current = isFinite(videoEl.currentTime) ? videoEl.currentTime : 0;
      // duration שמדווח קצר מהזמן שכבר נוגן (WebM) — לא לנעוץ את המד ואת העיגול בסוף | HYPER CORE TECH
      const duration = (reported > 0 && current <= reported + 0.35) ? reported : 0;
      if (!duration) {
        if (current > 0) {
          timeDisplay.textContent = formatTime(current);
          progressBar.classList.add('visible');
          progressFill.style.width = '0%';
          progressThumb.style.left = '100%';
        }
        return;
      }
      const pct = Math.max(0, Math.min(100, (current / duration) * 100));
      progressFill.style.width = `${pct}%`;
      // העיגול נע מימין לשמאל (פס RTL) ומוצג רק בזמן גרירה | HYPER CORE TECH
      progressThumb.style.left = `${100 - pct}%`;
      timeDisplay.textContent = `${formatTime(current)} / ${formatTime(duration)}`;
      
      // הצגת פס התקדמות בזמן ניגון | HYPER CORE TECH
      progressBar.classList.add('visible');
      clearTimeout(progressTimeout);
      if (!isDragging && videoEl.paused) {
        progressTimeout = setTimeout(() => {
          progressBar.classList.remove('visible');
        }, 2000);
      }
    };
    
    // גרירת פס ההתקדמות - תמיכה במובייל ודסקטופ | HYPER CORE TECH
    const seekToPosition = (clientX) => {
      const rect = progressBar.getBoundingClientRect();
      const x = clientX - rect.left;
      // פס RTL: ימין = התחלה, שמאל = סוף | HYPER CORE TECH
      const pct = 1 - Math.max(0, Math.min(1, x / rect.width));
      const duration = getMediaDuration();
      if (duration) {
        videoEl.currentTime = pct * duration;
        updateProgress();
      }
    };
    
    // מאזיני document רק בזמן גרירה פעילה — בלי דליפת touchmove חוסם לכל כרטיס | HYPER CORE TECH
    const bindDragListeners = () => {
      document.addEventListener('mousemove', handleDragMove);
      document.addEventListener('touchmove', handleDragMove, { passive: false });
      document.addEventListener('mouseup', handleDragEnd);
      document.addEventListener('touchend', handleDragEnd);
      document.addEventListener('touchcancel', handleDragEnd);
    };
    const unbindDragListeners = () => {
      document.removeEventListener('mousemove', handleDragMove);
      document.removeEventListener('touchmove', handleDragMove, { passive: false });
      document.removeEventListener('mouseup', handleDragEnd);
      document.removeEventListener('touchend', handleDragEnd);
      document.removeEventListener('touchcancel', handleDragEnd);
    };

    const handleDragStart = (e) => {
      e.preventDefault();
      e.stopPropagation();
      isDragging = true;
      bindDragListeners();
      progressBar.classList.add('visible', 'dragging');
      setTimeDisplayScrubbing(true);
      const clientX = e.type.includes('touch') ? e.touches[0].clientX : e.clientX;
      seekToPosition(clientX);
    };
    
    const handleDragMove = (e) => {
      if (!isDragging) return;
      e.preventDefault();
      const clientX = e.type.includes('touch') ? e.touches[0].clientX : e.clientX;
      seekToPosition(clientX);
    };
    
    const handleDragEnd = (e) => {
      unbindDragListeners();
      if (!isDragging) return;
      isDragging = false;
      progressBar.classList.remove('dragging');
      setTimeDisplayScrubbing(false);
      clearTimeout(progressTimeout);
      progressTimeout = setTimeout(() => {
        progressBar.classList.remove('visible');
      }, 2000);
    };
    
    // אירועי גרירה על פס ההתקדמות | HYPER CORE TECH
    progressBar.addEventListener('mousedown', handleDragStart);
    progressBar.addEventListener('touchstart', handleDragStart, { passive: false });
    
    // לחיצה פשוטה על הפס לדילוג למיקום | HYPER CORE TECH
    progressBar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      seekToPosition(e.clientX);
    });
    
    videoEl.addEventListener('loadedmetadata', updateProgress);
    videoEl.addEventListener('durationchange', updateProgress);
    videoEl.addEventListener('loadeddata', updateProgress);
    videoEl.addEventListener('timeupdate', updateProgress);
    videoEl.addEventListener('seeking', updateProgress);
    videoEl.addEventListener('play', updateProgress);
    videoEl.addEventListener('pause', updateProgress);
    } // end else has videoUrl
    
  } else if (video.imageUrl) {
    mediaDiv.dataset.mediaType = 'image';
    if (Array.isArray(video.imageUrls) && video.imageUrls.length > 1) {
      mountFeedAlbum(mediaDiv, video.imageUrls, video.albumSeconds || 5);
      bindDesktopImageCard(mediaDiv, mediaDiv.querySelector('.videos-feed__album-img'));
    } else {
      const imgEl = document.createElement('img');
      loadFeedImage(imgEl, video.imageUrl, video.authorName || 'פוסט תמונה');
      imgEl.className = 'videos-feed__media-image';
      mediaDiv.appendChild(imgEl);
      bindDesktopImageCard(mediaDiv, imgEl);
    }

    queueMicrotask(markReady);
  } else {
    queueMicrotask(() => {
      failReady(new Error('missing media sources'));
    });
  }

  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'videos-feed__actions';

  // Wrapper לכפתור פרופיל + פלוס עוקב
  const avatarWrap = document.createElement('div');
  avatarWrap.className = 'videos-feed__avatar-wrap';

  const authorAction = document.createElement('button');
  authorAction.type = 'button';
  authorAction.className = 'videos-feed__action videos-feed__action--avatar';
  authorAction.setAttribute('aria-label', video.authorName || 'משתמש');
  if (video.authorPicture) {
    const img = document.createElement('img');
    img.src = video.authorPicture;
    img.alt = video.authorName || 'משתמש';
    img.loading = 'lazy'; // אופטימיזציה למכשירים חלשים
    img.decoding = 'async';
    authorAction.appendChild(img);
  } else {
    const initialsSpan = document.createElement('span');
    initialsSpan.textContent = video.authorInitials || 'AN';
    authorAction.appendChild(initialsSpan);
  }
  authorAction.addEventListener('click', () => {
    const app = window.NostrApp;
    // בדיקת מצב אורח - חסימת פרופיל למשתמשים לא מחוברים | HYPER CORE TECH
    if (app && typeof app.requireAuth === 'function') {
      if (!app.requireAuth('כדי לצפות בפרופיל משתמש צריך להתחבר או להירשם.')) {
        return;
      }
    }
    if (video.pubkey && typeof window.openProfileByPubkey === 'function') {
      window.openProfileByPubkey(video.pubkey);
    }
  });
  avatarWrap.appendChild(authorAction);
  actionsDiv.appendChild(avatarWrap);

  const currentApp = window.NostrApp || {};
  const likeCount = currentApp.likesByEventId?.get(video.id)?.size || 0;
  const isLiked = currentApp.likesByEventId?.get(video.id)?.has(currentApp.publicKey) || false;
  const commentCount = getVisibleCommentCount(video.id);
  const shareCount = currentApp.sharesByEventId?.get(video.id)?.size || 0;

  actionsDiv.insertAdjacentHTML('beforeend', `
    <button class="videos-feed__action ${isLiked ? 'videos-feed__action--liked' : ''}" data-like-button data-event-id="${video.id}">
      <i class="fa-solid fa-thumbs-up"></i>
      <span class="videos-feed__action-count feed-post__like-count" style="${likeCount > 0 ? '' : 'display:none'}">${likeCount > 0 ? likeCount : ''}</span>
    </button>
    <button class="videos-feed__action" data-comment-button data-event-id="${video.id}">
      <i class="fa-solid fa-comment"></i>
      <span class="videos-feed__action-count feed-post__comment-count" data-comment-count="${video.id}" style="${commentCount > 0 ? '' : 'display:none'}">${commentCount > 0 ? commentCount : ''}</span>
    </button>
    <button class="videos-feed__action" data-share-button data-event-id="${video.id}">
      <i class="fa-solid fa-share-nodes"></i>
      <span class="videos-feed__action-count feed-post__share-count" data-share-count="${video.id}" style="${shareCount > 0 ? '' : 'display:none'}">${shareCount > 0 ? shareCount : ''}</span>
    </button>
  `);

  // תגובות + לייקים לשידור חי P2P — צ'אט מעל הווידאו כמו טיקטוק | HYPER CORE TECH
  if (video.p2pLive && video.p2pLiveRoomId) {
    const commentBtn = actionsDiv.querySelector('[data-comment-button]');
    if (commentBtn) {
      commentBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const LiveApp = window.NostrApp || {};
        if (typeof LiveApp.requireAuth === 'function' && !LiveApp.requireAuth('כדי לכתוב בשידור חי צריך להתחבר.')) {
          return;
        }
        const card = commentBtn.closest('.videos-feed__card');
        const media = card && card.querySelector('.videos-feed__media[data-media-type="p2p-live"]');
        if (media && typeof LiveApp.attachP2pLiveViewerChat === 'function') {
          LiveApp.attachP2pLiveViewerChat(media, video.p2pLiveRoomId);
        }
        if (media && typeof LiveApp.focusP2pLiveViewerChat === 'function' && LiveApp.focusP2pLiveViewerChat(media)) {
          return;
        }
        const text = window.prompt('כתוב תגובה לשידור החי:');
        if (!text || !String(text).trim()) return;
        if (typeof LiveApp.publishLiveChat === 'function') {
          LiveApp.publishLiveChat(video.p2pLiveRoomId, text);
        }
      }, true);
    }
    const likeBtn = actionsDiv.querySelector('[data-like-button]');
    if (likeBtn) {
      likeBtn.addEventListener('click', () => {
        const LiveApp = window.NostrApp || {};
        if (typeof LiveApp.publishLiveLike === 'function') {
          LiveApp.publishLiveLike(video.p2pLiveRoomId);
        }
      }, true);
    }
  }

  const viewerPubkey = typeof currentApp.publicKey === 'string' ? currentApp.publicKey.toLowerCase() : '';
  const videoOwnerPubkey = typeof video.pubkey === 'string' ? video.pubkey.toLowerCase() : '';
  const isSelf = viewerPubkey && videoOwnerPubkey ? viewerPubkey === videoOwnerPubkey : video.pubkey === currentApp.publicKey;
  const isFollowing = typeof currentApp.isFollowing === 'function'
    ? currentApp.isFollowing(videoOwnerPubkey || video.pubkey)
    : false;
  const canDelete = canViewerDeleteVideoPost(video);

  // עריכה / הורדה / מחיקה / דיווח — בגיליון השיתוף; אין תפריט שלוש נקודות בפס | HYPER CORE TECH
  if (!isSelf) {
    // כפתור עקוב מעודכן - ממוקם בשליש התחתון של כפתור הפרופיל | HYPER CORE TECH
    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = `videos-follow-button ${isFollowing ? 'is-following' : ''}`;
    // חלק עוקבים (videos.js) – שימוש ב-lowercase pubkey כמו בפיד הראשי לריענון עקב/בטל עקב | HYPER CORE TECH
    followBtn.setAttribute('data-follow-button', videoOwnerPubkey || video.pubkey);
    followBtn.innerHTML = `
      <span class="videos-follow-icon" aria-hidden="true">${isFollowing ? '✓' : '+'}</span>
      <span data-follow-label style="display:none;">${isFollowing ? 'עוקב/ת' : 'עקוב'}</span>
    `;
    avatarWrap.appendChild(followBtn);

    if (typeof currentApp.refreshFollowButtons === 'function') {
      currentApp.refreshFollowButtons(avatarWrap);
    }
  }

  // דיווח / מחיקת פוסט — בגיליון השיתוף; בפס רק הסרת ערוץ LIVE TV (אין לו גיליון שיתוף) | HYPER CORE TECH
  if (!isSelf && video.liveCatalog && canDelete) {
    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'videos-feed__action feed-post__action feed-post__action--delete';
    deleteBtn.setAttribute('data-admin-delete', video.id);
    deleteBtn.title = 'הסר ערוץ (מנהל)';
    deleteBtn.innerHTML = `
      <i class="fa-solid fa-trash"></i>
      <span>הסר</span>
    `;
    deleteBtn.addEventListener('click', async () => {
      if (video.liveChannelId) {
        const AppLive = window.NostrApp || {};
        if (typeof AppLive.hideLiveTvChannel === 'function') {
          const ok = await AppLive.hideLiveTvChannel(video.liveChannelId);
          if (ok && typeof refreshLiveTvFeed === 'function') {
            refreshLiveTvFeed();
          }
        }
        return;
      }
      if (typeof currentApp.deletePost === 'function') {
        currentApp.deletePost(video.id);
      }
    });
    actionsDiv.appendChild(deleteBtn);
  }

  const infoDiv = document.createElement('div');
  infoDiv.className = 'videos-feed__info';

  const openAuthorProfile = () => {
    const app = window.NostrApp;
    if (app && typeof app.requireAuth === 'function') {
      if (!app.requireAuth('כדי לצפות בפרופיל משתמש צריך להתחבר או להירשם.')) {
        return;
      }
    }
    if (video.pubkey && typeof window.openProfileByPubkey === 'function') {
      window.openProfileByPubkey(video.pubkey);
    }
  };

  // שם משתמש מעל התיאור כמו טיקטוק (בלי כרטיס/אווטאר כפול) | HYPER CORE TECH
  const nameBtn = document.createElement('button');
  nameBtn.type = 'button';
  nameBtn.className = 'videos-feed__name';
  nameBtn.setAttribute('data-author-name', '');
  nameBtn.textContent = video.authorName || 'משתמש';
  nameBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openAuthorProfile();
  });

  const contentDiv = document.createElement('div');
  contentDiv.className = 'videos-feed__content';
  contentDiv.textContent = video.content || '';

  const openFullText = () => {
    openPostTextPanel({
      authorName: video.authorName || 'משתמש',
      authorPicture: video.authorPicture || '',
      content: video.content || ''
    });
  };

  contentDiv.addEventListener('click', openFullText);

  // בכרטיסי LIVE שם הערוץ מוצג ליד תג LIVE IPTV — לא חוזרים על אותו טקסט בתחתית | HYPER CORE TECH
  if (!video.liveUrl) {
    infoDiv.appendChild(nameBtn);
    const groupName = video.groupTag && window.NostrApp?.GroupFeed?.groupName(video.groupTag);
    if (groupName) {
      const chip = document.createElement('span');
      chip.className = 'sos-group-chip videos-feed__group';
      chip.dir = 'auto';
      chip.textContent = groupName;
      infoDiv.appendChild(chip);
    }
    if (video.content) {
      infoDiv.appendChild(contentDiv);
      // בדיקת גלישת טקסט והוספת כפתור "עוד" לפתיחת חלונית טקסט מלאה | HYPER CORE TECH
      setTimeout(() => {
        try {
          if (contentDiv.scrollHeight > (contentDiv.clientHeight + 2)) {
            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'videos-feed__more';
            moreBtn.textContent = 'עוד';
            moreBtn.addEventListener('click', (e) => {
              e.preventDefault();
              openFullText();
            });
            contentDiv.appendChild(moreBtn);

            // גם לחיצה על הטקסט עצמו תפתח את החלונית | HYPER CORE TECH
            contentDiv.style.cursor = 'pointer';
            contentDiv.addEventListener('click', openFullText, { once: false });
          }
        } catch (_) {}
      }, 0);
    }
  }

  article.appendChild(mediaDiv);
  article.appendChild(actionsDiv);
  article.appendChild(infoDiv);

  // דסקטופ: בר הנגן מוצמד לכרטיס כולו (כמו טיקטוק) ולא רק לרוחב הווידאו | HYPER CORE TECH
  try {
    const desktopBar = mediaDiv.querySelector(':scope > .sos-desktop-player');
    if (desktopBar) {
      article.appendChild(desktopBar);
      if (typeof desktopBar._showUi === 'function') {
        article.addEventListener('mousemove', desktopBar._showUi, { passive: true });
        article.addEventListener('mouseenter', desktopBar._showUi, { passive: true });
      }
      if (typeof desktopBar._hideUiOnLeave === 'function') {
        article.addEventListener('mouseleave', desktopBar._hideUiOnLeave, { passive: true });
      }
    }
  } catch (_) {}

  return { card: article, mediaReadyPromise };
}

// הרשאת מחיקה קנונית (App.canViewerDeletePost → ModerationPolicy); משותף לכרטיס ולגיליון השיתוף | HYPER CORE TECH
function canViewerDeleteVideoPost(video) {
  if (!video) return false;
  const currentApp = window.NostrApp || {};
  const viewerPubkey = typeof currentApp.publicKey === 'string' ? currentApp.publicKey.toLowerCase() : '';
  const videoOwnerPubkey = typeof video.pubkey === 'string' ? video.pubkey.toLowerCase() : '';
  const isSelf = viewerPubkey && videoOwnerPubkey ? viewerPubkey === videoOwnerPubkey : video.pubkey === currentApp.publicKey;
  const isAdminUser = currentApp.adminPublicKeys instanceof Set && viewerPubkey
    ? currentApp.adminPublicKeys.has(viewerPubkey)
    : false;
  const MP = currentApp.ModerationPolicy || window.SosModerationPolicy;
  const canRemoveViaPolicy =
    MP && typeof MP.canViewerRemoveContent === 'function'
      ? MP.canViewerRemoveContent(viewerPubkey, videoOwnerPubkey, 1).ok === true
      : false;
  // קטלוג LIVE TV – רק מנהל יכול להסיר ערוץ | HYPER CORE TECH
  return video.liveCatalog
    ? isAdminUser
    : (typeof currentApp.canViewerDeletePost === 'function'
        ? currentApp.canViewerDeletePost(video.id)
        : (isSelf || isAdminUser || canRemoveViaPolicy));
}

// חלק תפריט פיד ווידאו (videos.js) – חיבור fallback לפתיחה/סגירה של תפריט העריכה | HYPER CORE TECH
function wireVideoPostMenu(rootEl, postId) {
  if (!rootEl || !postId) {
    return;
  }
  const toggle = rootEl.querySelector(`[data-post-menu-toggle="${postId}"]`);
  const menu = rootEl.querySelector(`[data-post-menu="${postId}"]`);
  if (!toggle || !menu) {
    return;
  }

  const close = () => {
    if (!menu.hasAttribute('hidden')) {
      menu.setAttribute('hidden', '');
      toggle.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', onOutside, true);
      document.removeEventListener('keydown', onKey);
    }
  };
  const onOutside = (event) => {
    if (!menu.contains(event.target) && !toggle.contains(event.target)) {
      close();
    }
  };
  const onKey = (event) => {
    if (event.key === 'Escape') {
      close();
    }
  };

  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    const hidden = menu.hasAttribute('hidden');
    if (hidden) {
      menu.removeAttribute('hidden');
      toggle.setAttribute('aria-expanded', 'true');
      document.addEventListener('click', onOutside, true);
      document.addEventListener('keydown', onKey);
    } else {
      close();
    }
  });
}

// חלק שמירת מיקום (videos.js) – משתנה גלובלי לשמירת מיקום גלילה | HYPER CORE TECH
let savedScrollPosition = 0;

// חלק יאללה וידאו (videos.js) – רינדור אינקרמנטלי של הווידאו | HYPER CORE TECH
function renderVideos() {
  if (!selectors.stream) return;
  
  // שמירת מיקום גלילה לפני רינדור
  const viewport = document.querySelector('.videos-feed__viewport');
  if (viewport && selectors.stream.children.length > 0) {
    savedScrollPosition = viewport.scrollTop;
  }
  
  // חלק רינדור חכם (videos.js) – עדכון דיפרנציאלי במקום מחיקת הכל | HYPER CORE TECH
  const existingCards = selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]');
  const existingIds = new Set();
  existingCards.forEach(card => {
    const id = card.getAttribute('data-event-id');
    if (id) existingIds.add(id);
  });
  
  // אם אין פוסטים קיימים - נקה והתחל מחדש
  const needsFullRender = existingIds.size === 0;
  if (needsFullRender) {
    // LoadNug הוא דף מלא על body — לא מוחקים/מעבירים אותו ל־stream | HYPER CORE TECH
    selectors.stream.innerHTML = '';
  }
  
  resetIncrementalRender();

  const sourceVideos = getDisplayVideos();
  // מסיר כרטיסי משחק שכבר הוזרקו ל-DOM (מטמון / load-more ישן) | HYPER CORE TECH
  if (!needsFullRender) {
    pruneFeedCardsNotInDisplay(sourceVideos);
  }

  if (!Array.isArray(sourceVideos) || sourceVideos.length === 0) {
    hideLoadingAnimation();
    if (bootGate.released && (!state.feedMode || state.feedMode === 'all')) {
      noteEmptyFeed();
      return;
    }
    setStatus(
      state.feedMode === 'games'
        ? 'אין משחקים להצגה'
        : (state.feedMode === 'live-tv'
          ? 'אין ערוצים להצגה'
          : (state.feedMode === 'own-posts' ? 'אין פוסטים להצגה' : 'אין סרטונים להצגה'))
    );
    return;
  }

  // אחרי prune – מרעננים את רשימת הקיימים כדי לא לדלג על הוספות | HYPER CORE TECH
  const currentIds = new Set();
  selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]').forEach((card) => {
    const id = card.getAttribute('data-event-id');
    if (id) currentIds.add(id);
  });

  // סינון רק פוסטים שעוד לא מוצגים
  const videosToRender = needsFullRender
    ? sourceVideos
    : sourceVideos.filter((v) => !currentIds.has(v.id));
  
  if (videosToRender.length === 0) {
    // כל הפוסטים כבר מוצגים — עדיין מסנכרנים סדר DOM (יוטיוב לא יישאר בראש בטעות) | HYPER CORE TECH
    syncFeedDomOrder(sourceVideos);
    hideLoadingAnimation();
    state.firstCardRendered = true;
    return;
  }

  if (!state.firstCardRendered && selectors.status) {
    selectors.status.textContent = state.feedMode === 'games'
      ? 'טוען משחקים...'
      : (state.feedMode === 'live-tv'
        ? 'טוען ערוצים...'
        : (state.feedMode === 'own-posts' ? 'טוען את הפוסטים שלך...' : 'טוען סרטונים...'));
    selectors.status.style.display = 'block';
  }

  setupIntersectionObserver();
  setupLoadMoreObserver();
  setupLikeUpdateListener();
  setupShareUpdateListener();
  setupCommentsChangedListener();
  setupCommentsAutoClose();

  state.incrementalRender = {
    nextIndex: 0,
    cancelled: false,
    timer: null,
    videosToRender, // רק הפוסטים החדשים
  };

  appendNextVideoCard();
}

// חלק יאללה וידאו (videos.js) – איפוס מנגנון הרינדור ההדרגתי | HYPER CORE TECH
function resetIncrementalRender() {
  if (state.incrementalRender?.timer) {
    clearTimeout(state.incrementalRender.timer);
  }
  if (state.incrementalRender) {
    state.incrementalRender.cancelled = true;
  }
  state.incrementalRender = null;
}

// חלק יאללה וידאו (videos.js) – עד 3 כרטיסים מתחממים במקביל; mount בסדר הרשימה ולא לפי סיום הורדה | HYPER CORE TECH
const FEED_CARD_MEDIA_WAIT_MS = 20000;
const feedCardOutcome = new Map();

// Only the next posts are loaded; the others when the viewer gets close to them.
const FEED_LOAD_AHEAD = 5;

function isFeedPostSoon(video) {
  if (state.feedMode === 'games' || state.feedMode === 'live-tv') return true;
  const order = getDisplayVideos();
  const pos = order.findIndex((v) => v?.id === video?.id);
  if (pos < 0) return true;
  const shown = new Set();
  selectors.stream?.querySelectorAll('.videos-feed__card[data-event-id]').forEach((c) => shown.add(c.getAttribute('data-event-id')));
  const viewport = document.querySelector('.videos-feed__viewport');
  const currentId = shown.size && viewport ? getCenteredFeedCard(viewport)?.getAttribute('data-event-id') : '';
  const current = Math.max(0, order.findIndex((v) => v?.id === currentId));
  if (pos <= current) return true;
  let ahead = 0;
  for (let i = current + 1; i < pos; i += 1) {
    const id = order[i]?.id;
    if (shown.has(id) || feedCardOutcome.get(id) === 'pending' || feedWarmingIds.has(id)) ahead += 1;
  }
  return ahead < FEED_LOAD_AHEAD;
}

/** Posts that are known but wait until the viewer gets closer. */
function feedPostsWaiting() {
  const c = state.incrementalRender;
  return !!(c && !c.cancelled && c.nextIndex < (c.videosToRender || state.videos).length) || feedWarmQueue.length > 0;
}

function loadFeedAhead() {
  appendNextVideoCard();
  pumpFeedWarmQueue();
}

function appendNextVideoCard() {
  const controller = state.incrementalRender;
  if (!controller || controller.cancelled) {
    return;
  }

  // שימוש ב-videosToRender אם קיים, אחרת state.videos
  const videos = controller.videosToRender || state.videos;
  if (typeof controller.active !== 'number') controller.active = 0;
  // The order may have changed since the list was made.
  const order = new Map(getDisplayVideos().map((v, i) => [v?.id, i]));
  const place = (v) => (order.has(v?.id) ? order.get(v.id) : Infinity);
  if (controller.videosToRender) videos.splice(controller.nextIndex, videos.length, ...videos.slice(controller.nextIndex).sort((a, b) => place(a) - place(b) || 0));

  while (controller.active < INITIAL_NATIVE_MEDIA_WARM_CONCURRENCY && controller.nextIndex < videos.length) {
    const video = videos[controller.nextIndex];
    if (video?.id && !isMediaUnavailable(video) && !isFeedPostSoon(video)) break;
    controller.nextIndex += 1;
    if (!video?.id || isMediaUnavailable(video)) continue;
    controller.active += 1;
    renderFeedCardWhenReady(controller, video).finally(() => {
      controller.active -= 1;
      if (!controller.cancelled) loadFeedAhead();
    });
  }

  const upcoming = videos[controller.nextIndex];
  if (upcoming?.id && (upcoming.liveUrl || upcoming.gameUrl) && controller.preloadedId !== upcoming.id) {
    controller.preloadedId = upcoming.id;
    preloadNextMedia(upcoming);
  }

  if (controller.active === 0) {
    const waiting = controller.nextIndex < videos.length;
    if (!waiting || !controller.settled) finalizeIncrementalRender(waiting);
  }
}

function renderFeedCardWhenReady(controller, video) {
  const { card, mediaReadyPromise } = renderVideoCard(video);
  feedCardOutcome.set(video.id, 'pending');
  let timer = null;
  const waitPromise = Promise.race([
    mediaReadyPromise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('media-ready-timeout')), FEED_CARD_MEDIA_WAIT_MS);
    }),
  ]);
  return waitPromise
    .then(() => {
      if (controller.cancelled) return;
      mountCardInOrder(card, video.id);
      markCardMediaReady(card);
      feedCardOutcome.set(video.id, 'ready');
    })
    .catch((err) => {
      if (controller.cancelled) return;
      const isTimeout = /timeout/i.test(String(err?.message || err || ''));
      if (isTimeout) {
        parkFeedCardUntilMediaReady(card, video, mediaReadyPromise);
        feedCardOutcome.set(video.id, 'parked');
      } else {
        handleCardMediaFailure(card, video.id, err);
        feedCardOutcome.set(video.id, 'failed');
      }
    })
    .finally(() => clearTimeout(timer));
}

// שמירת הכרטיס שבמרכז כשנכנס כרטיס מעליו (באמצע הפיד) | HYPER CORE TECH
function insertFeedCardPreservingAnchor(insert) {
  const viewport = document.querySelector('.videos-feed__viewport');
  if (!viewport || viewport.scrollTop <= 24) {
    insert();
    return;
  }
  const anchor = getCenteredFeedCard(viewport);
  const topBefore = anchor ? anchor.getBoundingClientRect().top : 0;
  insert();
  if (anchor && anchor.isConnected) {
    const delta = anchor.getBoundingClientRect().top - topBefore;
    if (delta) viewport.scrollTop += delta;
  }
}

// הכנסה לפי סדר getDisplayVideos — לפני הכרטיס המוצג הבא ברשימה | HYPER CORE TECH
function mountCardInOrder(card, videoId) {
  if (!selectors.stream || !card) return;
  if (card.isConnected) {
    mountCard(card);
    return;
  }
  let before = null;
  try {
    const order = getDisplayVideos();
    const pos = order.findIndex((v) => v && v.id === videoId);
    if (pos > -1) {
      const mounted = new Map();
      selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]').forEach((c) => {
        mounted.set(c.getAttribute('data-event-id'), c);
      });
      for (let i = pos + 1; i < order.length && !before; i += 1) {
        before = mounted.get(order[i]?.id) || null;
      }
    }
  } catch (_) {}
  const dup = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${videoId}"]`);
  if (dup && dup !== card) return;
  if (!before || !state.firstCardRendered) {
    mountCard(card);
    if (before && card.parentNode === selectors.stream) selectors.stream.insertBefore(card, before);
    return;
  }
  insertFeedCardPreservingAnchor(() => selectors.stream.insertBefore(card, before));
  mountCard(card);
}

// חלק יאללה וידאו (videos.js) – סיום סדרת הרינדור ההדרגתית | HYPER CORE TECH
function finalizeIncrementalRender(waiting = false) {
  if (!state.incrementalRender) return;
  if (state.incrementalRender.timer) {
    clearTimeout(state.incrementalRender.timer);
  }
  state.incrementalRender.settled = true;
  if (!waiting) {
    state.incrementalRender.cancelled = true;
    state.incrementalRender = null;
  }
  updateLoadMoreTrigger();

  // אחרי הוספת כרטיסים חדשים — מסדרים את כל ה-DOM לפי createdAt | HYPER CORE TECH
  try {
    insertFeedCardPreservingAnchor(() => syncFeedDomOrder(getDisplayVideos()));
  } catch (_) {}

  // במצב משחקים / LIVE TV / פוסטים שלי – הפעלה מיידית של הכרטיס הנראה | HYPER CORE TECH
  if (state.feedMode === 'games' || state.feedMode === 'live-tv' || state.feedMode === 'own-posts') {
    requestAnimationFrame(() => {
      const viewport = document.querySelector('.videos-feed__viewport');
      const cards = selectors.stream
        ? Array.from(selectors.stream.querySelectorAll('.videos-feed__card'))
        : [];
      let active = cards[0] || null;
      if (viewport && cards.length) {
        const mid = viewport.scrollTop + viewport.clientHeight / 2;
        active = cards.find((card) => {
          const top = card.offsetTop;
          const bottom = top + card.offsetHeight;
          return mid >= top && mid <= bottom;
        }) || cards[0];
      }
      if (state.feedMode === 'games') {
        const mediaDiv = active?.querySelector('.videos-feed__media[data-media-type="game-embed"]');
        if (mediaDiv) playGameEmbedMedia(mediaDiv);
      } else if (state.feedMode === 'live-tv') {
        globalAutoplayEnabled = true;
        updateGlobalStopClass();
        const mediaDiv = active?.querySelector('.videos-feed__media[data-media-type="hls-live"]');
        if (mediaDiv) playHlsLiveMedia(mediaDiv);
        if (active) prefetchNeighborLiveChannels(active);
      } else if (active) {
        globalAutoplayEnabled = true;
        updateGlobalStopClass();
        const gameDiv = active.querySelector('.videos-feed__media[data-media-type="game-embed"]');
        const liveDiv = active.querySelector('.videos-feed__media[data-media-type="hls-live"]');
        if (gameDiv) playGameEmbedMedia(gameDiv);
        else if (liveDiv) playHlsLiveMedia(liveDiv);
      }
    });
  }
}

// חלק יאללה וידאו (videos.js) – חיבור קלפים חדשים ל-IntersectionObserver | HYPER CORE TECH
function observeVideoCard(card) {
  if (!card) return;
  if (!intersectionObserver) {
    setupIntersectionObserver();
  }
  if (intersectionObserver) {
    intersectionObserver.observe(card);
  }
}

// חלק יאללה וידאו (videos.js) – פרילוד לווידאו/תמונה/ערוץ חי/משחק של הקלף הבא | HYPER CORE TECH
function preloadNextMedia(video) {
  if (!video) return;

  if (video.liveUrl) {
    const App = window.NostrApp || {};
    if (typeof App.prefetchLiveUrl === 'function') {
      App.prefetchLiveUrl(video.liveUrl).catch(() => {});
    }
    // חימום הכרטיס הבא אם כבר במסך
    const nextCard = document.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
    const mediaDiv = nextCard && nextCard.querySelector('.videos-feed__media[data-media-type="hls-live"]');
    if (mediaDiv && mediaDiv.dataset.livePrepared !== '1' && typeof App.prepareLiveMedia === 'function') {
      App.prepareLiveMedia(mediaDiv, {
        autoplay: false,
        showLoading: false,
        silent: true,
        muted: true,
      }).catch(() => {});
    }
    return;
  }

  if (video.gameUrl) {
    const App = window.NostrApp || {};
    const nextCard = document.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
    const mediaDiv = nextCard && nextCard.querySelector('.videos-feed__media[data-media-type="game-embed"]');
    if (mediaDiv && typeof App.prepareGameMedia === 'function') {
      App.prepareGameMedia(mediaDiv, { loadingLabel: 'טוען משחק...' });
    }
    return;
  }

  if (video.videoUrl) {
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = video.videoUrl;
    link.as = 'video';
    document.head.appendChild(link);
    setTimeout(() => link.remove(), 10000);
    return;
  }

  if (video.youtubeId) {
    const nextCard = document.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
    const mediaDiv = nextCard && nextCard.querySelector('.videos-feed__media[data-media-type="youtube"]');
    if (mediaDiv) prepareYouTubeMedia(mediaDiv);
    return;
  }

  const previewUrl = video.imageUrl
    ? video.imageUrl
    : (video.youtubeId ? `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg` : '');

  if (previewUrl) {
    const img = new Image();
    img.src = previewUrl;
  }
}

// חלק יאללה וידאו (videos.js) – עדכון כפתור לייק בדף הווידאו
function updateVideoLikeButton(eventId) {
  if (!eventId) return;
  const button = document.querySelector(`button[data-like-button][data-event-id="${eventId}"]`);
  if (!button) return;

  const app = window.NostrApp;
  const likeSet = app?.likesByEventId?.get(eventId);
  const count = likeSet ? likeSet.size : 0;
  const counterEl = button.querySelector('.videos-feed__action-count');
  
  if (counterEl) {
    if (count > 0) {
      counterEl.textContent = String(count);
      counterEl.style.display = '';
    } else {
      counterEl.textContent = '';
      counterEl.style.display = 'none';
    }
  }

  const currentUser = typeof app?.publicKey === 'string' ? app.publicKey.toLowerCase() : '';
  if (currentUser && likeSet && likeSet.has(currentUser)) {
    button.classList.add('videos-feed__action--liked');
  } else {
    button.classList.remove('videos-feed__action--liked');
  }
}

function getVisibleCommentCount(eventId) {
  if (!eventId) return 0;
  const app = window.NostrApp;
  if (typeof app?.listVisibleComments === 'function') {
    return (app.listVisibleComments(eventId) || []).length + (app.GroupFeed?.commentCount(eventId) || 0);
  }
  const commentMap = app?.commentsByParent?.get(eventId);
  if (!(commentMap instanceof Map)) return 0;
  const deleted = app?.deletedEventIds instanceof Set ? app.deletedEventIds : null;
  let count = 0;
  commentMap.forEach((_, id) => {
    if (deleted && deleted.has(id)) return;
    count += 1;
  });
  return count;
}

// חלק יאללה וידאו (videos.js) – עדכון כפתור תגובות בדף הווידאו
function refreshVideoComments(eventId) {
  updateVideoCommentButton(eventId);
  const list = document.getElementById('videoCommentsList');
  if (list && list.dataset.parentId === eventId && typeof loadCommentsForPost === 'function') {
    loadCommentsForPost(eventId);
  }
}
try {
  if (window.NostrApp) window.NostrApp.refreshVideoComments = refreshVideoComments;
} catch (_) {}

function updateVideoCommentButton(eventId) {
  if (!eventId) return;
  const button = document.querySelector(`button[data-comment-button][data-event-id="${eventId}"]`);
  if (!button) return;

  const count = getVisibleCommentCount(eventId);
  const counterEl = button.querySelector('.feed-post__comment-count') ||
    button.querySelector('.videos-feed__action-count');
  
  if (counterEl) {
    if (count > 0) {
      counterEl.textContent = String(count);
      counterEl.style.display = '';
    } else {
      counterEl.textContent = '';
      counterEl.style.display = 'none';
    }
  }
}

function updateVideoShareButton(eventId) {
  if (!eventId) return;
  const button = document.querySelector(`button[data-share-button][data-event-id="${eventId}"]`);
  if (!button) return;
  const app = window.NostrApp;
  const shareSet = app?.sharesByEventId?.get(eventId);
  const count = shareSet ? shareSet.size : 0;
  const counterEl = button.querySelector('.feed-post__share-count')
    || button.querySelector('[data-share-count]')
    || button.querySelector('.videos-feed__action-count');
  if (counterEl) {
    if (count > 0) {
      counterEl.textContent = String(count);
      counterEl.style.display = '';
    } else {
      counterEl.textContent = '';
      counterEl.style.display = 'none';
    }
  }
}

function bumpSharedVideoToTop(eventId, shareEvent = null) {
  const id = String(eventId || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/i.test(id)) return false;
  const app = window.NostrApp || {};
  // Sharing my own post is counted but does not raise it.
  if (shareEvent?.pubkey && app.eventAuthorById?.get?.(id) === String(shareEvent.pubkey).toLowerCase()) return false;
  const shareAt = Number(shareEvent?.created_at) || Math.floor(Date.now() / 1000);
  try {
    if (!(app.latestShareAtByEventId instanceof Map)) app.latestShareAtByEventId = new Map();
    const prev = Number(app.latestShareAtByEventId.get(id)) || 0;
    if (shareAt > prev) app.latestShareAtByEventId.set(id, shareAt);
  } catch (_) {}

  let video = Array.isArray(state.videos) ? state.videos.find((v) => v && v.id === id) : null;
  if (!video && app.postsById instanceof Map) {
    const ev = app.postsById.get(id);
    if (ev) video = parseEventToVideoItem(ev, app);
  }
  if (!video) return false;
  video.boostedAt = Math.max(Number(video.boostedAt) || 0, shareAt);
  upsertVideoInState(video, { forceShow: true, immediate: true });
  updateVideoShareButton(id);
  try {
    state.videos = sortVideosByCreatedAtDesc(state.videos);
    syncFeedDomOrder(getDisplayVideos());
  } catch (_) {}
  const tryScroll = () => {
    const card = selectors.stream?.querySelector(`.videos-feed__card[data-event-id="${id}"]`);
    if (!card) return false;
    try { card.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (_) {}
    return true;
  };
  if (!tryScroll()) {
    setTimeout(tryScroll, 300);
    setTimeout(tryScroll, 900);
  }
  return true;
}

// חלק יאללה וידאו (videos.js) – מאזין לעדכוני לייקים גלובליים
function setupLikeUpdateListener() {
  const app = window.NostrApp;
  if (!app || typeof app.registerLike !== 'function') return;
  
  // שמירת הפונקציה המקורית
  const originalRegisterLike = app.registerLike;
  
  // עטיפה שמעדכנת גם את הכפתורים בדף הווידאו
  app.registerLike = function(event) {
    const result = originalRegisterLike.call(this, event);
    
    // עדכון כפתורי הלייק בדף הווידאו
    if (event && Array.isArray(event.tags)) {
      event.tags.forEach((tag) => {
        if (Array.isArray(tag) && (tag[0] === 'e' || tag[0] === 'a') && tag[1]) {
          const eventId = tag[1];
          setTimeout(() => updateVideoLikeButton(eventId), 50);
        }
      });
    }
    
    return result;
  };
}

function setupShareUpdateListener() {
  const app = window.NostrApp || {};
  if (typeof app.registerShare === 'function' && !app._videosShareHooked) {
    app._videosShareHooked = true;
    const original = app.registerShare;
    app.registerShare = function(event) {
      const result = original.call(this, event);
      if (event && Array.isArray(event.tags)) {
        event.tags.forEach((tag) => {
          if (Array.isArray(tag) && tag[0] === 'e' && tag[1]) {
            setTimeout(() => updateVideoShareButton(tag[1]), 40);
          }
        });
      }
      return result;
    };
  }
  app.onFeedPostShared = function onFeedPostShared(eventId, event) {
    bumpSharedVideoToTop(eventId, event);
    updateVideoShareButton(eventId);
  };
  if (!window.__sosShareBumpBound) {
    window.__sosShareBumpBound = true;
    window.addEventListener('sos-feed-post-shared', (ev) => {
      const eventId = ev?.detail?.eventId;
      if (eventId) bumpSharedVideoToTop(eventId, ev.detail?.event || null);
    });
  }
}

// חלק תגובות (videos.js) – רענון פאנל/מונה כשמחיקה או עדכון מגיעים מ-feed.js | HYPER CORE TECH
function setupCommentsChangedListener() {
  if (window.__sosCommentsChangedWired) return;
  window.__sosCommentsChangedWired = true;
  window.addEventListener('sos:comments-changed', (evt) => {
    const parentId = evt?.detail?.parentId;
    if (!parentId) return;
    try {
      updateVideoCommentButton(parentId);
    } catch (_) {}
    const overlay = document.querySelector('.videos-comments-overlay');
    if (!overlay) return;
    const openId = overlay.dataset?.eventId || document.getElementById('videoCommentsList')?.dataset?.parentId;
    if (openId && openId === parentId) {
      loadCommentsForPost(parentId).catch(() => {});
    }
  });
}

// חלק יאללה וידאו (videos.js) – פתיחת פאנל תגובות בסגנון טיקטוק
function isCommentsPanelOpen() {
  try {
    if (document.body.classList.contains('videos-comments-open')) return true;
  } catch (_) {}
  return !!document.querySelector('.videos-comments-overlay');
}

function getOpenCommentsEventId() {
  try {
    return document.querySelector('.videos-comments-overlay')?.dataset?.eventId || null;
  } catch (_) {
    return null;
  }
}

function clearDesktopCommentsVideoLayout() {
  try {
    document.querySelectorAll('.videos-feed__media[data-comments-sized="1"]').forEach((media) => {
      media.style.removeProperty('width');
      media.style.removeProperty('height');
      media.style.removeProperty('max-width');
      media.style.removeProperty('max-height');
      media.style.removeProperty('min-width');
      media.style.removeProperty('align-self');
      media.style.removeProperty('transform');
      media.style.removeProperty('margin-top');
      delete media.dataset.commentsSized;
    });
    document.querySelectorAll('.videos-feed__card[data-comments-sized="1"]').forEach((card) => {
      card.style.removeProperty('align-items');
      card.style.removeProperty('padding-bottom');
      delete card.dataset.commentsSized;
    });
    document.querySelectorAll('.videos-feed__actions[data-comments-sized="1"]').forEach((actions) => {
      actions.style.removeProperty('align-self');
      actions.style.removeProperty('transform');
      actions.style.removeProperty('padding-top');
      actions.style.removeProperty('padding-bottom');
      actions.style.removeProperty('justify-content');
      actions.style.removeProperty('height');
      actions.style.removeProperty('margin-top');
      delete actions.dataset.commentsSized;
    });
    const feed = document.querySelector('.videos-feed');
    feed?.style?.removeProperty('--videos-desktop-feed-shift');
  } catch (_) {}
}

/** דסקטופ: כופים גודל וידאו למסגרת הפנויה בין תגובות לתפריט + מרכוז אנכי | HYPER CORE TECH */
function syncDesktopCommentsVideoLayout() {
  try {
    if (typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 769px)').matches) {
      clearDesktopCommentsVideoLayout();
      return;
    }
    if (!document.body.classList.contains('videos-comments-open')) {
      clearDesktopCommentsVideoLayout();
      return;
    }

    const card = getCenteredFeedCard();
    const media = card?.querySelector?.('.videos-feed__media');
    if (!media || !card) return;

    const panel = document.querySelector('.videos-comments-panel');
    const nav = document.querySelector('body:has(.videos-feed) .primary-nav, .primary-nav');
    const panelRight = panel ? Math.ceil(panel.getBoundingClientRect().right) : 424;
    const navLeft = nav ? Math.floor(nav.getBoundingClientRect().left) : (window.innerWidth - 220);
    const actions = card.querySelector('.videos-feed__actions');
    // רוחב עמודת פעולות קבוע בדסקטופ (גם אם translateY משנה את ה-rect) | HYPER CORE TECH
    const actionsW = 76;
    const gap = 24;

    const maxW = Math.max(260, Math.floor(navLeft - panelRight - actionsW - gap));
    const maxH = Math.max(220, Math.floor(window.innerHeight - 32));

    let ar = parseFloat(card.style.getPropertyValue('--video-ar'))
      || parseFloat(media.style.getPropertyValue('--video-ar'))
      || 0;
    if (!Number.isFinite(ar) || ar <= 0) {
      const v = media.querySelector('video');
      const img = media.querySelector('img.videos-feed__media-image, img.videos-feed__album-img.is-on, img.videos-feed__album-img');
      if (v && v.videoWidth > 1 && v.videoHeight > 1) ar = v.videoWidth / v.videoHeight;
      else if (img && img.naturalWidth > 1 && img.naturalHeight > 1) ar = img.naturalWidth / img.naturalHeight;
      else ar = 16 / 9;
    }

    let w = maxW;
    let h = w / ar;
    if (h > maxH) {
      h = maxH;
      w = h * ar;
    }
    w = Math.max(200, Math.round(w));
    h = Math.max(160, Math.round(h));

    // כפיית מרכוז אנכי בכרטיס (flex-end ברירת מחדל דוחף למטה בווידאו רחב) | HYPER CORE TECH
    card.style.setProperty('align-items', 'center', 'important');
    card.style.setProperty('padding-bottom', '0px', 'important');
    card.dataset.commentsSized = '1';

    media.style.setProperty('width', `${w}px`, 'important');
    media.style.setProperty('height', `${h}px`, 'important');
    media.style.setProperty('max-width', `${w}px`, 'important');
    media.style.setProperty('max-height', `${h}px`, 'important');
    media.style.setProperty('min-width', '0px', 'important');
    media.style.setProperty('align-self', 'center', 'important');
    media.style.removeProperty('transform');
    media.dataset.commentsSized = '1';

    if (actions) {
      actions.style.setProperty('align-self', 'center', 'important');
      actions.style.setProperty('transform', 'none', 'important');
      actions.style.setProperty('padding-top', '0px', 'important');
      actions.style.setProperty('padding-bottom', '0px', 'important');
      actions.style.setProperty('justify-content', 'center', 'important');
      actions.style.setProperty('height', 'auto', 'important');
      actions.dataset.commentsSized = '1';
    }

    // מרכוז אופקי במרחב הפנוי בין פאנל התגובות לתפריט | HYPER CORE TECH
    const freeCenter = (panelRight + navLeft) / 2;
    const viewportCenter = window.innerWidth / 2;
    const shift = Math.round(freeCenter - viewportCenter);
    const feed = document.querySelector('.videos-feed');
    feed?.style?.setProperty('--videos-desktop-feed-shift', `${shift}px`);

    // תיקון אנכי מדויק מול חלון התצוגה (16:9 וכו') | HYPER CORE TECH
    requestAnimationFrame(() => {
      try {
        if (!document.body.classList.contains('videos-comments-open')) return;
        if (!media.isConnected) return;
        const rect = media.getBoundingClientRect();
        const idealTop = (window.innerHeight - rect.height) / 2;
        const dy = Math.round(idealTop - rect.top);
        if (Math.abs(dy) > 3) {
          media.style.setProperty('transform', `translateY(${dy}px)`, 'important');
          if (actions) {
            actions.style.setProperty('transform', `translateY(${dy}px)`, 'important');
          }
        }
      } catch (_) {}
    });
  } catch (_) {}
}

function closeCommentsPanel(overlay) {
  try {
    document.body.classList.remove('videos-comments-open');
  } catch (_) {}
  clearDesktopCommentsVideoLayout();
  try {
    if (overlay && overlay.isConnected) overlay.remove();
    else document.querySelector('.videos-comments-overlay')?.remove();
  } catch (_) {}
}

function getCenteredFeedCard(viewport) {
  const vp = viewport || document.querySelector('.videos-feed__viewport');
  if (!vp) return null;
  const cards = vp.querySelectorAll('.videos-feed__card');
  if (!cards.length) return null;
  const viewportRect = vp.getBoundingClientRect();
  const viewportCenter = viewportRect.top + viewportRect.height / 2;
  let best = null;
  let bestDist = Infinity;
  cards.forEach((card) => {
    const cardRect = card.getBoundingClientRect();
    const cardCenter = cardRect.top + cardRect.height / 2;
    const dist = Math.abs(cardCenter - viewportCenter);
    if (dist < bestDist) {
      bestDist = dist;
      best = card;
    }
  });
  return best;
}

function closeCommentsPanelIfLeftActivePost() {
  if (Date.now() < (window.__sosCommentsOpenGuardUntil || 0)) return;
  if (!isCommentsPanelOpen()) return;
  const openId = getOpenCommentsEventId();
  if (!openId) {
    closeCommentsPanel();
    return;
  }
  const active = getCenteredFeedCard();
  const activeId = active?.getAttribute?.('data-event-id') || null;
  if (activeId && activeId !== openId) {
    closeCommentsPanel();
  }
}

// חלק תגובות (videos.js) – סגירה אוטומטית בגלילה / ניווט / overlays | HYPER CORE TECH
function setupCommentsAutoClose() {
  if (window.__sosCommentsAutoCloseWired) return;
  window.__sosCommentsAutoCloseWired = true;

  const bindViewportScroll = () => {
    const viewport = document.querySelector('.videos-feed__viewport');
    if (!viewport || viewport.dataset.commentsAutoCloseBound === '1') return;
    viewport.dataset.commentsAutoCloseBound = '1';
    let timer = null;
    viewport.addEventListener('scroll', () => {
      if (!isCommentsPanelOpen()) return;
      if (Date.now() < (window.__sosCommentsOpenGuardUntil || 0)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        closeCommentsPanelIfLeftActivePost();
      }, 60);
    }, { passive: true });
  };

  document.addEventListener('click', (event) => {
    if (!isCommentsPanelOpen()) return;
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    // אינטראקציה בתוך פאנל התגובות — לא סוגרים | HYPER CORE TECH
    if (target.closest('.videos-comments-overlay')) return;
    // כפתור התגובות של אותו פוסט — openCommentsPanel יטפל | HYPER CORE TECH
    if (target.closest('[data-comment-button]')) return;

    if (
      target.closest('.primary-nav [data-nav]') ||
      target.closest('#topBarProfileButton') ||
      target.closest('.videos-nav-arrow-btn') ||
      target.closest('[data-nav]')
    ) {
      closeCommentsPanel();
    }
  }, true);

  bindViewportScroll();
  try {
    const obs = new MutationObserver(() => bindViewportScroll());
    obs.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}

  if (!window.__sosCommentsLayoutResizeWired) {
    window.__sosCommentsLayoutResizeWired = true;
    window.addEventListener('resize', () => {
      if (!document.body.classList.contains('videos-comments-open')) return;
      syncDesktopCommentsVideoLayout();
    }, { passive: true });
  }
}

try {
  const AppRef = window.NostrApp || (window.NostrApp = {});
  AppRef.closeCommentsPanel = closeCommentsPanel;
  AppRef.isCommentsPanelOpen = isCommentsPanelOpen;
} catch (_) {}
try {
  window.closeCommentsPanel = closeCommentsPanel;
} catch (_) {}

function openCommentsPanel(eventId) {
  if (!eventId) return;

  // סגירת פאנל קודם אם פתוח | HYPER CORE TECH
  closeCommentsPanel();
  
  const app = window.NostrApp;
  // לא דורשים שהפוסט יהיה ב-postsById, רק שיהיה eventId תקין
  // הפוסט יכול להיות רק בדף הווידאו ולא בפיד הראשי

  // יצירת overlay
  const overlay = document.createElement('div');
  overlay.className = 'videos-comments-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'תגובות');
  overlay.innerHTML = `
    <div class="videos-comments-panel">
      <div class="videos-comments-header">
        <h3>תגובות</h3>
        <button type="button" class="videos-comments-close" aria-label="סגור">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div class="videos-comments-list" id="videoCommentsList">
        <div class="videos-comments-loading" role="status" aria-live="polite">טוען תגובות...</div>
      </div>
      <div class="videos-comments-input">
        <input type="text" placeholder="הוסף תגובה..." id="videoCommentInput" />
        <button type="button" id="videoCommentSend" aria-label="שלח תגובה">
          <i class="fa-solid fa-paper-plane"></i>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  try {
    overlay.dataset.eventId = eventId;
  } catch (_) {}
  // מונע סגירה מיידית בגלל scroll/layout אחרי פתיחה | HYPER CORE TECH
  try { window.__sosCommentsOpenGuardUntil = Date.now() + 450; } catch (_) {}
  try { document.body.classList.add('videos-comments-open'); } catch (_) {}
  try { setupCommentsAutoClose(); } catch (_) {}
  try {
    requestAnimationFrame(() => {
      syncDesktopCommentsVideoLayout();
      requestAnimationFrame(() => syncDesktopCommentsVideoLayout());
    });
  } catch (_) {
    try { syncDesktopCommentsVideoLayout(); } catch (__) {}
  }

  // סגירה: מובייל = לחיצה על רקע כהה; דסקטופ = רק X (רקע שקוף עם pointer-events:none) | HYPER CORE TECH
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('.videos-comments-close')) {
      closeCommentsPanel(overlay);
    }
  });

  // טעינת תגובות
  loadCommentsForPost(eventId);

  // שליחת תגובה
  const sendBtn = overlay.querySelector('#videoCommentSend');
  const input = overlay.querySelector('#videoCommentInput');
  
  // חלק תגובות (videos.js) – פרסום תגובה דרך postComment או publishPost כגיבוי | HYPER CORE TECH
  const sendComment = async () => {
    const text = input.value.trim();
    if (!text || !app) {
      return;
    }

    try {
      if (typeof app.postComment === 'function') {
        await app.postComment(eventId, text);
      } else if (typeof app.publishPost === 'function') {
        await app.publishPost({ content: text, replyTo: eventId });
      } else {
        return;
      }
      input.value = '';
      await loadCommentsForPost(eventId);
    } catch (err) {
      console.error('[videos] Failed to send comment:', err);
      if (app.ApprovalGate) app.ApprovalGate.prompt(err.code || err.message, 'comment_reply');
      else window.alert(err.message);
    }
  };

  sendBtn?.addEventListener('click', sendComment);
  input?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendComment();
  });

  // פוקוס לשדה בדסקטופ | HYPER CORE TECH
  try {
    if (window.matchMedia('(min-width: 769px)').matches) {
      setTimeout(() => input?.focus(), 50);
    }
  } catch (_) {}
}

// חלק יאללה וידאו (videos.js) – פתיחת חלונית טקסט מלאה בסגנון משופר | HYPER CORE TECH
function openPostTextPanel({ authorName, authorPicture, content, pubkey }) {
  try {
    document.querySelector('.videos-text-overlay')?.remove();
  } catch (_) {}

  const overlay = document.createElement('div');
  overlay.className = 'videos-text-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'תיאור הסרטון');

  // עיבוד הטקסט לפורמט מסודר
  const formattedContent = formatPostContent(content || '');

  // יצירת אוואטר
  const avatarHtml = authorPicture
    ? `<img src="${escapeHtml(authorPicture)}" alt="${escapeHtml(authorName || '')}" class="videos-text-avatar-img" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span class="videos-text-avatar-fallback" style="display:none;">${getInitials(authorName)}</span>`
    : `<span class="videos-text-avatar-fallback">${getInitials(authorName)}</span>`;

  // מבנה כמו פאנל תגובות: עולה מלמטה, X + שם, תוכן | HYPER CORE TECH
  overlay.innerHTML = `
    <div class="videos-text-panel">
      <div class="videos-text-header">
        <div class="videos-text-author">
          <div class="videos-text-avatar">
            ${avatarHtml}
          </div>
          <span class="videos-text-author-name">${escapeHtml(authorName || 'אנונימי')}</span>
        </div>
        <button type="button" class="videos-text-close" aria-label="סגור">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div class="videos-text-rainbow-bar" aria-hidden="true"></div>
      <div class="videos-text-content">
        ${formattedContent || '<p class="videos-text-paragraph">אין תיאור לסרטון זה.</p>'}
      </div>
      <div class="videos-text-footer">
        <button type="button" class="videos-text-less" aria-label="הצג פחות">פחות</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  try { document.body.classList.add('videos-text-open'); } catch (_) {}

  const closePanel = () => {
    try { document.body.classList.remove('videos-text-open'); } catch (_) {}
    try { overlay.remove(); } catch (_) {}
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('.videos-text-close') || e.target.closest('.videos-text-less')) {
      closePanel();
    }
  });
}

// חלק יאללה וידאו (videos.js) – עיבוד טקסט לפורמט מסודר עם כותרות וצבעים | HYPER CORE TECH
function formatPostContent(content) {
  if (!content) return '';
  
  // פיצול לשורות
  const lines = content.split('\n');
  let html = '';
  let inList = false;
  
  for (let i = 0; i < lines.length; i++) {
    let line = escapeHtml(lines[i].trim());
    
    if (!line) {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      html += '<div class="videos-text-spacer"></div>';
      continue;
    }
    
    // זיהוי כותרות (שורה קצרה בתחילת פסקה או עם נקודתיים)
    const isTitle = (line.length < 60 && (line.endsWith(':') || line.endsWith('-') || /^[א-ת\s]+$/.test(line) && line.length < 30));
    
    // זיהוי פריטי רשימה
    const listMatch = line.match(/^[-•*]\s*(.+)$/);
    
    // זיהוי קישורים
    line = line.replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" class="videos-text-link">$1</a>');
    
    // זיהוי האשטגים (לא תופס ישויות HTML כמו &#39; | HYPER CORE TECH)
    line = line.replace(/(^|[\s([{"'])#([א-תa-zA-Z0-9_]+)/g, '$1<span class="videos-text-hashtag">#$2</span>');
    
    // זיהוי אימוג'י מודגש
    line = line.replace(/([\u{1F300}-\u{1F9FF}])/gu, '<span class="videos-text-emoji">$1</span>');
    
    if (isTitle) {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      html += `<h4 class="videos-text-title" dir="auto">${line}</h4>`;
    } else if (listMatch) {
      if (!inList) {
        html += '<ul class="videos-text-list">';
        inList = true;
      }
      html += `<li dir="auto">${listMatch[1]}</li>`;
    } else {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      html += `<p class="videos-text-paragraph" dir="auto">${line}</p>`;
    }
  }
  
  if (inList) {
    html += '</ul>';
  }
  
  return html;
}

// חלק יאללה וידאו (videos.js) – קבלת ראשי תיבות משם | HYPER CORE TECH
function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

// חלק יאללה וידאו (videos.js) – פונקציית עזר לאסקפינג HTML בטוח
function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// חלק יאללה וידאו (videos.js) – האם פרופיל בקאש הוא רק stub בלי שם/תמונה אמיתיים | HYPER CORE TECH
function isStubCommentProfile(profile, pubkey) {
  if (!profile || typeof profile !== 'object') return true;
  const key = String(pubkey || '').toLowerCase();
  const name = typeof profile.name === 'string' ? profile.name.trim() : '';
  const picture = typeof profile.picture === 'string' ? profile.picture.trim() : '';
  if (picture) return false;
  if (!name) return true;
  if (key && name === `משתמש ${key.slice(0, 8)}`) return true;
  if (/^משתמש [0-9a-f]{6,16}$/i.test(name)) return true;
  return false;
}

async function resolveCommentAuthorProfile(pubkey) {
  const app = window.NostrApp || {};
  const key = typeof pubkey === 'string' ? pubkey.trim().toLowerCase() : '';
  if (!key) {
    return { name: 'משתמש', bio: '', picture: '', initials: '?' };
  }

  const readCached = () =>
    (app.profileCache instanceof Map
      ? app.profileCache.get(key) || app.profileCache.get(pubkey)
      : null) || null;

  const cached = readCached();
  // יש פרופיל מועשר בקאש — משתמשים בו | HYPER CORE TECH
  if (cached && !isStubCommentProfile(cached, key)) {
    return cached;
  }

  // אם כבר רצה fetch — מחכים לו בלי לקרוא שוב ל־fetchProfile (שדורס stub) | HYPER CORE TECH
  if (app.profileFetchPromises instanceof Map && app.profileFetchPromises.has(key)) {
    try {
      await app.profileFetchPromises.get(key);
    } catch (_) {}
    const afterWait = readCached();
    if (afterWait) return afterWait;
  }

  // אין הבטחה פתוחה — מריצים fetch מלא | HYPER CORE TECH
  try {
    if (typeof app.fetchProfile === 'function') {
      const profile = await app.fetchProfile(key);
      if (profile) return profile;
    }
  } catch (err) {
    console.warn('[videos] comment profile fetch failed', { key: key.slice(0, 8), err });
  }

  return readCached() || {
    name: `משתמש ${key.slice(0, 8)}`,
    bio: '',
    picture: '',
    initials: key.slice(0, 2).toUpperCase() || '?',
  };
}

// חלק יאללה וידאו (videos.js) – טעינת תגובות לפוסט
async function loadCommentsForPost(eventId) {
  const app = window.NostrApp;
  const commentsList = document.getElementById('videoCommentsList');
  if (!commentsList) {
    return;
  }

  // הודעת טעינה מיד (מובייל/דסקטופ) עד שהרשימה מוכנה | HYPER CORE TECH
  commentsList.innerHTML = '<div class="videos-comments-loading" role="status" aria-live="polite">טוען תגובות...</div>';
  try {
    commentsList.dataset.parentId = eventId;
  } catch (_) {}

  let comments = [];
  if (typeof app?.listVisibleComments === 'function') {
    comments = app.listVisibleComments(eventId) || [];
  } else {
    const commentMap = app?.commentsByParent?.get(eventId);
    const deleted = app?.deletedEventIds instanceof Set ? app.deletedEventIds : null;
    comments = commentMap
      ? Array.from(commentMap.values()).filter((c) => c?.id && !(deleted && deleted.has(c.id)))
      : [];
    comments.sort((a, b) => (a?.created_at || 0) - (b?.created_at || 0));
  }

  const commentButton = document.querySelector(`[data-comment-button][data-event-id="${eventId}"]`);
  const counterEl = commentButton?.querySelector('.videos-feed__action-count');

  if (!comments.length) {
    commentsList.innerHTML = '<div class="videos-comments-empty">אין תגובות עדיין</div>';
    if (counterEl) {
      counterEl.textContent = '';
      counterEl.style.display = 'none';
    }
    return;
  }

  // נשארים עם "טוען תגובות..." בזמן שליפת פרופילים (שם/אווטאר) | HYPER CORE TECH
  const uniqueKeys = [...new Set(
    comments
      .map((c) => (typeof c?.pubkey === 'string' ? c.pubkey.trim().toLowerCase() : ''))
      .filter(Boolean)
  )];
  const profileByKey = new Map();
  await Promise.all(
    uniqueKeys.map(async (key) => {
      const profile = await resolveCommentAuthorProfile(key);
      profileByKey.set(key, profile || null);
    })
  );

  // אם הפאנל נסגר בזמן הטעינה — לא מעדכנים DOM ישן | HYPER CORE TECH
  if (!commentsList.isConnected || commentsList.dataset.parentId !== eventId) {
    return;
  }

  const fragment = document.createDocumentFragment();

  comments.forEach((comment) => {
    const authorKey = typeof comment.pubkey === 'string' ? comment.pubkey.trim().toLowerCase() : '';
    const profile = profileByKey.get(authorKey) || {};
    const displayName = profile.name || (authorKey ? `משתמש ${authorKey.slice(0, 8)}` : 'משתמש');
    const initials = profile.initials || getInitials(displayName);
    const picture = profile.picture || '';
    const safeName = escapeHtml(displayName);
    const safeContent = escapeHtml(comment.content || '').replace(/\n/g, '<br>');

    const commentDiv = document.createElement('div');
    commentDiv.className = 'videos-comment-item';

    const avatarDiv = document.createElement('button');
    avatarDiv.type = 'button';
    avatarDiv.className = 'videos-comment-avatar';
    avatarDiv.setAttribute('aria-label', `פרופיל של ${displayName}`);
    if (picture) {
      const img = document.createElement('img');
      img.src = picture;
      img.alt = displayName;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => {
        try {
          img.remove();
          avatarDiv.textContent = initials;
        } catch (_) {}
      }, { once: true });
      avatarDiv.appendChild(img);
    } else {
      avatarDiv.textContent = initials;
    }
    avatarDiv.addEventListener('click', () => {
      const appRef = window.NostrApp;
      // בדיקת מצב אורח - חסימת פרופיל בתגובות למשתמשים לא מחוברים | HYPER CORE TECH
      if (appRef && typeof appRef.requireAuth === 'function') {
        if (!appRef.requireAuth('כדי לצפות בפרופיל משתמש צריך להתחבר או להירשם.')) {
          return;
        }
      }
      if (authorKey && typeof window.openProfileByPubkey === 'function') {
        window.openProfileByPubkey(authorKey);
      }
    });

    const contentWrap = document.createElement('div');
    contentWrap.className = 'videos-comment-content';

    const nameButton = document.createElement('button');
    nameButton.type = 'button';
    nameButton.className = 'videos-comment-author';
    nameButton.innerHTML = safeName;
    nameButton.addEventListener('click', () => {
      const appRef = window.NostrApp;
      // בדיקת מצב אורח - חסימת פרופיל בתגובות למשתמשים לא מחוברים | HYPER CORE TECH
      if (appRef && typeof appRef.requireAuth === 'function') {
        if (!appRef.requireAuth('כדי לצפות בפרופיל משתמש צריך להתחבר או להירשם.')) {
          return;
        }
      }
      if (authorKey && typeof window.openProfileByPubkey === 'function') {
        window.openProfileByPubkey(authorKey);
      }
    });

    const textDiv = document.createElement('div');
    textDiv.className = 'videos-comment-text';
    textDiv.innerHTML = safeContent;

    const headerRow = document.createElement('div');
    headerRow.className = 'videos-comment-header';
    headerRow.appendChild(nameButton);

    const viewerPk = typeof app?.publicKey === 'string' ? app.publicKey.toLowerCase() : '';
    const isAdmin = viewerPk && app?.adminPublicKeys instanceof Set && app.adminPublicKeys.has(viewerPk);
    const isOwn = viewerPk && authorKey && authorKey === viewerPk;
    const MP = app?.ModerationPolicy || window.SosModerationPolicy;
    const canRemove =
      typeof app?.canViewerDeleteComment === 'function'
        ? app.canViewerDeleteComment(comment)
        : MP && typeof MP.canViewerRemoveContent === 'function'
          ? MP.canViewerRemoveContent(viewerPk, authorKey, comment?.kind != null ? comment.kind : 1).ok === true
          : isOwn || isAdmin;
    const othersComment = !isOwn && !!authorKey && /^[0-9a-f]{64}$/.test(String(comment?.id || ''));
    if ((canRemove || othersComment) && comment?.id) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'videos-comment-delete';
      if (othersComment) {
        deleteBtn.setAttribute('data-mod-delete', comment.id);
        deleteBtn.setAttribute('data-parent-id', eventId || '');
      }
      if (!canRemove) {
        deleteBtn.hidden = true;
        deleteBtn.style.display = 'none';
      }
      deleteBtn.setAttribute('aria-label', 'מחק תגובה');
      deleteBtn.title = 'מחק תגובה';
      deleteBtn.innerHTML = '<i class="fa-solid fa-trash" aria-hidden="true"></i>';
      deleteBtn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        if (typeof app?.requireAuth === 'function') {
          if (!app.requireAuth('כדי למחוק תגובה צריך להתחבר או להירשם.')) {
            return;
          }
        }
        if (typeof app?.deleteComment === 'function') {
          app.deleteComment(comment.id, eventId);
        }
      });
      headerRow.appendChild(deleteBtn);
    }
    if (!isOwn && authorKey && /^[0-9a-f]{64}$/.test(String(comment?.id || ''))) {
      const reportBtn = document.createElement('button');
      reportBtn.type = 'button';
      reportBtn.className = 'videos-comment-report';
      reportBtn.setAttribute('data-report-event', comment.id);
      reportBtn.setAttribute('aria-label', 'דווח על תגובה');
      reportBtn.title = 'דווח';
      reportBtn.innerHTML = '<i class="fa-solid fa-flag" aria-hidden="true"></i>';
      reportBtn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        if (typeof app?.reportEvent === 'function') {
          app.reportEvent(comment.id, eventId, { pubkey: authorKey, kind: 1, content: comment.content || '' });
        }
      });
      headerRow.appendChild(reportBtn);
    }

    contentWrap.appendChild(headerRow);
    contentWrap.appendChild(textDiv);

    commentDiv.appendChild(avatarDiv);
    commentDiv.appendChild(contentWrap);

    fragment.appendChild(commentDiv);
  });

  commentsList.innerHTML = '';
  commentsList.appendChild(fragment);

  if (counterEl) {
    counterEl.textContent = String(comments.length);
    counterEl.style.display = '';
  }

  if (typeof app?.updateCommentsForParent === 'function') {
    try {
      app.updateCommentsForParent(eventId);
    } catch (err) {
      console.warn('[videos] failed syncing comment counter', err);
    }
  }

  // עדכון כפתור התגובות בדף הווידאו
  try {
    updateVideoCommentButton(eventId);
  } catch (err) {
    console.warn('[videos] failed updating video comment button', err);
  }
}

// חלק שיתוף פיד (videos.js) – כרטיסיית שיתוף מלמטה + לינק ?post= (+url/h/pk לאורח) | HYPER CORE TECH
const POST_ID_HEX = /^[0-9a-f]{64}$/i;
let videosShareToastTimer = null;
let pendingPostDeepLinkId = '';
let postDeepLinkHandled = false;
const pendingPostDeepLinkExtras = { url: '', hash: '', pk: '', mirrors: [] };

function mediaUrlRank(url) {
  const u = String(url || '');
  if (/files\.sovbit\.host/i.test(u)) return 1;
  if (/primal\.net/i.test(u)) return 2;
  if (/nostr\.build/i.test(u) && !/blossom\.nostr\.build/i.test(u)) return 3;
  if (/blossom\.nostr\.build/i.test(u)) return 6;
  if (/blossom\.band/i.test(u)) return 7;
  return 4;
}

function expandHashMediaUrls(hash, tipUrl = '') {
  let h = String(hash || '').trim().toLowerCase();
  const tip = String(tipUrl || '').trim();
  if (!/^[0-9a-f]{64}$/.test(h)) {
    const m = tip.match(/\/([0-9a-f]{64})(?:\.[a-z0-9]+)?(?:\?|#|$)/i);
    if (m) h = m[1].toLowerCase();
  }
  const urls = [];
  const push = (u) => {
    if (typeof u === 'string' && /^https?:\/\//i.test(u) && !urls.includes(u)) urls.push(u);
  };
  const tipIsPrimal = /primal\.net/i.test(tip);
  if (tip && !tipIsPrimal) push(tip);
  if (/^[0-9a-f]{64}$/.test(h)) {
    let ext = 'mp4';
    try {
      const m = tip.match(/\.([a-z0-9]{2,5})(?:\?|$)/i);
      if (m && m[1]) ext = m[1].toLowerCase();
    } catch (_) {}
    push(`https://blossom.band/${h}.${ext}`);
    push(`https://blossom.nostr.build/${h}.${ext}`);
    push(`https://files.sovbit.host/${h}.${ext}`);
  }
  if (tip && tipIsPrimal) push(tip);
  return urls;
}

/** The hash inside the address of a file, '' when there is none. */
function hashOfUrl(url) {
  const m = String(url || '').match(/\/([0-9a-f]{64})(?:\.[a-z0-9]+)?(?:\?|#|$)/i);
  return m ? m[1].toLowerCase() : '';
}

/** Only addresses of the post's own file. An address with another hash is another video. */
function sameFileOnly(urls, own) {
  const mine = new Set((own || []).map((x) => (/^[0-9a-f]{64}$/i.test(String(x || '')) ? String(x).toLowerCase() : hashOfUrl(x))).filter(Boolean));
  const list = Array.isArray(urls) ? urls : [];
  return mine.size ? list.filter((u) => !hashOfUrl(u) || mine.has(hashOfUrl(u))) : list;
}

function getVideoMediaCandidates(video) {
  if (!video) return [];
  // What came in a shared link belongs to the post of that link and to no other post.
  const linked = !!video.id && video.id === pendingPostDeepLinkId ? pendingPostDeepLinkExtras : { url: '', hash: '', mirrors: [] };
  const list = [];
  const add = (u) => {
    if (typeof u === 'string' && /^https?:\/\//i.test(u) && !list.includes(u)) list.push(u);
  };
  (Array.isArray(video.mirrors) ? video.mirrors : []).forEach(add);
  (Array.isArray(linked.mirrors) ? linked.mirrors : []).forEach(add);
  expandHashMediaUrls(video.hash || linked.hash || '', video.videoUrl || linked.url || '').forEach(add);
  add(video.videoUrl);
  add(linked.url);
  return sameFileOnly(list, [video.hash, video.originalVideoUrl || video.videoUrl])
    .sort((a, b) => mediaUrlRank(a) - mediaUrlRank(b));
}

function enrichVideoMediaSources(video) {
  if (!video || typeof video !== 'object') return video;
  if (video.videoUrl && !video.originalVideoUrl) {
    video.originalVideoUrl = video.videoUrl;
  }
  const original = video.originalVideoUrl || video.videoUrl || '';
  const candidates = getVideoMediaCandidates(video);
  const extras = candidates.filter((u) => u && u !== original);
  if (extras.length) video.mirrors = extras;
  // לא מחליפים URL מקורי ב־blossom.band — הקובץ יושב בשרת שהועלה אליו | HYPER CORE TECH
  if (!video.videoUrl && candidates.length) video.videoUrl = candidates[0];
  return video;
}

function capturePostDeepLinkFromLocation() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const id = String(params.get('post') || '').trim().toLowerCase();
    const url = String(params.get('url') || params.get('media') || '').trim();
    const hash = String(params.get('h') || params.get('hash') || '').trim().toLowerCase();
    const pk = String(params.get('pk') || params.get('author') || '').trim().toLowerCase();
    const mirrorsRaw = String(params.get('m') || '').trim();
    if (url && /^https?:\/\//i.test(url)) pendingPostDeepLinkExtras.url = url;
    if (hash && /^[0-9a-f]{64}$/i.test(hash)) pendingPostDeepLinkExtras.hash = hash;
    if (pk && POST_ID_HEX.test(pk)) pendingPostDeepLinkExtras.pk = pk;
    if (mirrorsRaw) {
      pendingPostDeepLinkExtras.mirrors = mirrorsRaw
        .split(',')
        .map((s) => String(s || '').trim())
        .filter((s) => /^https?:\/\//i.test(s))
        .slice(0, 4);
    }
    if (POST_ID_HEX.test(id)) {
      pendingPostDeepLinkId = id;
      return id;
    }
  } catch (_) {}
  return pendingPostDeepLinkId || '';
}

// קליטה מוקדמת — לפני hydrate/loadVideos | HYPER CORE TECH
try { capturePostDeepLinkFromLocation(); } catch (_) {}

function findVideoForShare(eventId) {
  const id = String(eventId || '').trim().toLowerCase();
  if (!id) return null;
  if (Array.isArray(state.videos)) {
    const hit = state.videos.find((v) => v && v.id === id);
    if (hit) return hit;
  }
  try {
    const app = window.NostrApp || {};
    if (app.postsById instanceof Map && app.postsById.has(id)) {
      return parseEventToVideoItem(app.postsById.get(id), app);
    }
  } catch (_) {}
  return null;
}

function buildPostShareUrl(eventId) {
  const id = String(eventId || '').trim().toLowerCase();
  const origin = (typeof window !== 'undefined' && window.location && window.location.origin)
    ? window.location.origin
    : 'https://sos010.com';
  const url = new URL(`${origin}/videos.html`);
  url.searchParams.set('post', id);
  const video = findVideoForShare(id);
  if (video) {
    enrichVideoMediaSources(video);
    const candidates = getVideoMediaCandidates(video);
    const best = candidates[0] || String(video.videoUrl || '').trim();
    const hash = String(video.hash || '').trim().toLowerCase();
    const pk = String(video.pubkey || '').trim().toLowerCase();
    if (best && /^https?:\/\//i.test(best)) url.searchParams.set('url', best);
    if (hash && /^[0-9a-f]{64}$/i.test(hash)) url.searchParams.set('h', hash);
    if (pk && POST_ID_HEX.test(pk)) url.searchParams.set('pk', pk);
    // עד 2 מראות נוספות (לא primal) לגיבוי בלינק | HYPER CORE TECH
    const extras = candidates
      .filter((u) => u !== best && !/primal\.net/i.test(u))
      .slice(0, 2);
    if (extras.length) url.searchParams.set('m', extras.join(','));
  }
  return url.toString();
}

function buildVideoStubFromDeepLink(postId) {
  const url = pendingPostDeepLinkExtras.url || '';
  const hash = pendingPostDeepLinkExtras.hash || '';
  const pk = pendingPostDeepLinkExtras.pk || '';
  if (!url && !hash) return null;
  const stub = {
    id: postId,
    pubkey: pk || '',
    createdAt: Math.floor(Date.now() / 1000),
    content: '',
    videoUrl: url || '',
    hash: hash || '',
    mirrors: [
      ...(url ? [url] : []),
      ...(Array.isArray(pendingPostDeepLinkExtras.mirrors) ? pendingPostDeepLinkExtras.mirrors : []),
    ],
    youtubeId: null,
    liveUrl: null,
    gameUrl: null,
    imageUrl: null,
    authorName: 'SOS',
    authorPicture: '',
    authorInitials: 'SO',
    fromDeepLink: true,
  };
  return enrichVideoMediaSources(stub);
}

function mergeDeepLinkExtrasIntoVideo(video) {
  if (!video || typeof video !== 'object') return video;
  if (pendingPostDeepLinkExtras.url && !video.videoUrl) {
    video.videoUrl = pendingPostDeepLinkExtras.url;
  }
  if (pendingPostDeepLinkExtras.hash && !video.hash) {
    video.hash = pendingPostDeepLinkExtras.hash;
  }
  if (pendingPostDeepLinkExtras.pk && !video.pubkey) {
    video.pubkey = pendingPostDeepLinkExtras.pk;
  }
  const mirrors = Array.isArray(video.mirrors) ? video.mirrors.slice() : [];
  if (pendingPostDeepLinkExtras.url && !mirrors.includes(pendingPostDeepLinkExtras.url)) {
    mirrors.unshift(pendingPostDeepLinkExtras.url);
  }
  (pendingPostDeepLinkExtras.mirrors || []).forEach((u) => {
    if (u && !mirrors.includes(u)) mirrors.push(u);
  });
  video.mirrors = mirrors;
  video.fromDeepLink = true;
  return enrichVideoMediaSources(video);
}

async function prioritizeDeepLinkMedia(video) {
  if (!video?.id) return false;
  enrichVideoMediaSources(video);
  const candidates = getVideoMediaCandidates(video);
  console.log('[videos] deep-link media priority', {
    id: video.id,
    candidates: candidates.length,
    first: candidates[0] || '',
  });
  // הטעינה האמיתית רצה ב־renderVideoCard על אלמנט מנותק (לפני mount) | HYPER CORE TECH
  // כאן רק מנסים שוב אם הכרטיס כבר ב־DOM אחרי כשל זמני
  const card = selectors.stream?.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`);
  const videoEl = card?.querySelector('video');
  if (!videoEl || !candidates.length) return false;
  removeVideoElFromDownloadQueue(videoEl);
  for (let i = 0; i < candidates.length; i += 1) {
    const url = candidates[i];
    try {
      videoEl.src = url;
      videoEl.load();
      const ok = await waitForPostMediaPlayable(video);
      if (ok) {
        revealBootVideoFrame(video);
        return true;
      }
    } catch (_) {}
  }
  return false;
}

function showVideosShareToast(message) {
  let toast = document.getElementById('videosShareToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'videosShareToast';
    toast.className = 'videos-share-sheet__toast';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
  }
  toast.textContent = String(message || '');
  toast.classList.add('is-visible');
  if (videosShareToastTimer) clearTimeout(videosShareToastTimer);
  videosShareToastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 2200);
}

function closeVideosShareSheet() {
  const sheet = document.getElementById('videosShareSheet');
  if (!sheet) return;
  sheet.classList.remove('is-open');
  document.body.classList.remove('videos-share-sheet-open');
  setTimeout(() => {
    try { sheet.remove(); } catch (_) {}
  }, 280);
}

function getShareSheetContacts(limit = 18) {
  const app = window.NostrApp || {};
  try {
    const list = typeof app.getChatContacts === 'function' ? app.getChatContacts() : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((c) => c && typeof c.pubkey === 'string' && POST_ID_HEX.test(c.pubkey) && !app.isEmptyChatContact?.(c))
      .slice(0, limit);
  } catch (_) {
    return [];
  }
}

async function sharePostToFeed(eventId) {
  const app = window.NostrApp || {};
  if (typeof app.requireAuth === 'function') {
    if (!app.requireAuth('כדי לשתף בפיד צריך להתחבר או להירשם.')) return false;
  }
  if (app.ApprovalGate && !(await app.ApprovalGate.require('post_create'))) return false;
  if (app.PostLimits && !(await app.PostLimits.require('share'))) return false;
  if (typeof app.sharePost !== 'function') {
    showVideosShareToast('שיתוף בפיד לא זמין כרגע');
    return false;
  }
  try {
    const shared = await app.sharePost(eventId);
    if (!shared) {
      showVideosShareToast('שיתוף בפיד נכשל');
      return false;
    }
    // registerShare/onFeedPostShared כבר מעלים לראש; גיבוי מקומי | HYPER CORE TECH
    bumpSharedVideoToTop(eventId, shared);
    updateVideoShareButton(eventId);
    showVideosShareToast('שותף בפיד');
    return true;
  } catch (err) {
    console.warn('[videos] share to feed failed', err);
    showVideosShareToast('שיתוף בפיד נכשל');
    return false;
  }
}

async function sharePostToContact(eventId, peerPubkey) {
  const app = window.NostrApp || {};
  if (typeof app.requireAuth === 'function') {
    if (!app.requireAuth('כדי לשלוח לחבר בצ׳אט צריך להתחבר או להירשם.')) return false;
  }
  const peer = String(peerPubkey || '').toLowerCase();
  if (!POST_ID_HEX.test(peer)) return false;
  const link = buildPostShareUrl(eventId);
  const text = `סרטון ב-SOS:\n${link}`;
  try {
    if (typeof app.ensureChatContact === 'function') app.ensureChatContact(peer);
  } catch (_) {}
  try {
    if (typeof app.publishChatMessage === 'function') {
      await app.publishChatMessage(peer, text);
    }
  } catch (err) {
    console.warn('[videos] share to contact message failed', err);
  }
  try {
    if (typeof app.showChatConversation === 'function') {
      app.showChatConversation(peer);
    } else if (typeof app.openChatConversation === 'function') {
      app.openChatConversation(peer);
    }
  } catch (_) {}
  showVideosShareToast('נשלח בצ׳אט');
  return true;
}

async function copyPostShareLink(eventId) {
  const link = buildPostShareUrl(eventId);
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(link);
    } else {
      const ta = document.createElement('textarea');
      ta.value = link;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showVideosShareToast('הקישור הועתק');
    return true;
  } catch (err) {
    console.warn('[videos] copy link failed', err);
    showVideosShareToast('העתקה נכשלה');
    return false;
  }
}

function openExternalShare(eventId, network) {
  const link = buildPostShareUrl(eventId);
  const say = (s) => (window.SosLang ? window.SosLang.t(s) : s);
  const text = say(`סרטון ב-SOS: ${link}`);
  let target = '';
  if (network === 'whatsapp') {
    target = `https://wa.me/?text=${encodeURIComponent(text)}`;
  } else if (network === 'telegram') {
    target = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(say('סרטון ב-SOS'))}`;
  }
  if (!target) return;
  try {
    window.open(target, '_blank', 'noopener,noreferrer');
  } catch (_) {
    window.location.href = target;
  }
}

async function openSystemShare(eventId) {
  const link = buildPostShareUrl(eventId);
  if (!navigator.share) {
    await copyPostShareLink(eventId);
    return;
  }
  try {
    await navigator.share({
      title: 'SOS',
      text: 'סרטון ב-SOS',
      url: link,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    await copyPostShareLink(eventId);
  }
}

// פעולות ניהול פוסט בגיליון: אותם תנאים כמו בפס הצדדי לפני ההעברה, מחושבים בפתיחה | HYPER CORE TECH
function getShareSheetPostTarget(id) {
  const app = window.NostrApp || {};
  const video = (Array.isArray(state.videos) ? state.videos : []).find((v) => v && v.id === id) || null;
  const ev = app.postsById instanceof Map ? app.postsById.get(id) : null;
  const pubkey = String(video?.pubkey || ev?.pubkey || app.eventAuthorById?.get?.(id) || '');
  return video || { id, pubkey, content: ev?.content || '' };
}

function getShareSheetPostActions(id) {
  const app = window.NostrApp || {};
  const target = getShareSheetPostTarget(id);
  if (target.liveCatalog) return { target, canReport: false, canDelete: false, canEdit: false, download: null };
  const viewer = typeof app.publicKey === 'string' ? app.publicKey.toLowerCase() : '';
  const owner = String(target.pubkey || '').toLowerCase();
  const isSelf = viewer && owner ? viewer === owner : target.pubkey === app.publicKey;
  return {
    target,
    canReport: !isSelf && POST_ID_HEX.test(id),
    canDelete: canViewerDeleteVideoPost(target),
    canEdit: !!isSelf && typeof app.openEditPost === 'function',
    canPin: app.PinnedPost?.canPin(target) === true,
    download: typeof app.downloadChatMedia === 'function' ? getShareSheetDownloadSource(target) : null,
  };
}

// מקור הורדה: הווידאו שכבר נטען בכרטיס (blob) קודם, אחרת כתובת המדיה; יוטיוב בלבד — אין הורדה | HYPER CORE TECH
function getShareSheetDownloadSource(target) {
  if (!target || !target.id) return null;
  const card = document.querySelector(`.videos-feed__card[data-event-id="${target.id}"]`);
  const videoEl = card ? card.querySelector('video') : null;
  const loadedSrc = videoEl ? String(videoEl.currentSrc || videoEl.src || '') : '';
  const videoUrl = typeof target.videoUrl === 'string' ? target.videoUrl : '';
  const imageUrl = typeof target.imageUrl === 'string' ? target.imageUrl : '';
  const isVideo = !!(videoUrl || loadedSrc);
  const src = (loadedSrc.startsWith('blob:') ? loadedSrc : '') || videoUrl || loadedSrc || imageUrl;
  if (!src || !/^(https?:|blob:)/i.test(src)) return null;
  const extMatch = (videoUrl || imageUrl || '').match(/\.(mp4|webm|mov|m4v|jpe?g|png|gif|webp)(?:[?#]|$)/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : (isVideo ? 'mp4' : 'jpg');
  return { src, name: `sos-${isVideo ? 'video' : 'image'}-${target.id.slice(0, 8)}.${ext}` };
}

function openVideosShareSheet(eventId) {
  const id = String(eventId || '').trim().toLowerCase();
  if (!POST_ID_HEX.test(id)) return;

  closeVideosShareSheet();

  const postActions = getShareSheetPostActions(id);
  const manageButtonsHtml = `${postActions.download ? `
          <button type="button" class="videos-share-sheet__action" data-share-action="download">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--download"><i class="fa-solid fa-download"></i></span>
            <span class="videos-share-sheet__label">הורד</span>
          </button>` : ''}${postActions.canEdit ? `
          <button type="button" class="videos-share-sheet__action" data-share-action="edit">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--edit"><i class="fa-solid fa-pen-to-square"></i></span>
            <span class="videos-share-sheet__label">ערוך</span>
          </button>` : ''}${postActions.canPin ? `
          <button type="button" class="videos-share-sheet__action" data-share-action="pin">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--edit"><i class="fa-solid fa-thumbtack"></i></span>
            <span class="videos-share-sheet__label">${window.NostrApp.PinnedPost.id() === id ? 'בטל נעיצה' : 'נעץ'}</span>
          </button>` : ''}${postActions.canDelete ? `
          <button type="button" class="videos-share-sheet__action videos-share-sheet__action--danger" data-share-action="delete">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--delete"><i class="fa-solid fa-trash"></i></span>
            <span class="videos-share-sheet__label">מחק</span>
          </button>` : ''}${postActions.canReport ? `
          <button type="button" class="videos-share-sheet__action" data-share-action="report">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--report"><i class="fa-solid fa-flag"></i></span>
            <span class="videos-share-sheet__label">דווח</span>
          </button>` : ''}`;
  const manageHtml = manageButtonsHtml
    ? `
        <div class="videos-share-sheet__divider"></div>
        <div class="videos-share-sheet__row" aria-label="ניהול פוסט">${manageButtonsHtml}
        </div>`
    : '';

  const contacts = getShareSheetContacts();
  const sheet = document.createElement('div');
  sheet.id = 'videosShareSheet';
  sheet.className = 'videos-share-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'videosShareSheetTitle');

  const contactsHtml = contacts.length
    ? contacts.map((c) => {
      const name = String(c.name || 'משתמש').trim() || 'משתמש';
      const initials = String(c.initials || name.slice(0, 2) || 'מ').slice(0, 2);
      const pic = typeof c.picture === 'string' && c.picture ? c.picture : '';
      const avatarInner = pic
        ? `<img src="${pic.replace(/"/g, '')}" alt="">`
        : `<span class="videos-share-sheet__avatar-fallback">${initials}</span>`;
      return `<button type="button" class="videos-share-sheet__person" data-share-to-peer="${c.pubkey}">
        <span class="videos-share-sheet__avatar">${avatarInner}</span>
        <span class="videos-share-sheet__label">${name.replace(/</g, '&lt;')}</span>
      </button>`;
    }).join('')
    : '<div class="videos-share-sheet__empty">אין אנשי קשר עדיין — אפשר לשתף בקישור למטה</div>';

  sheet.innerHTML = `
    <div class="videos-share-sheet__backdrop" data-share-close></div>
    <div class="videos-share-sheet__panel" role="document">
      <div class="videos-share-sheet__handle" aria-hidden="true"></div>
      <header class="videos-share-sheet__header">
        <button type="button" class="videos-share-sheet__icon-btn" data-share-close aria-label="סגור">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <h3 id="videosShareSheetTitle" class="videos-share-sheet__title">שלח אל</h3>
        <span aria-hidden="true"></span>
      </header>
      <div class="videos-share-sheet__body">
        <div class="videos-share-sheet__row" aria-label="אנשי קשר">${contactsHtml}</div>
        <div class="videos-share-sheet__divider"></div>
        <div class="videos-share-sheet__row" aria-label="שיתוף">
          <button type="button" class="videos-share-sheet__action" data-share-action="feed">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--feed"><i class="fa-solid fa-retweet"></i></span>
            <span class="videos-share-sheet__label">שתף בפיד</span>
          </button>
          <button type="button" class="videos-share-sheet__action" data-share-action="whatsapp">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--whatsapp"><i class="fa-brands fa-whatsapp"></i></span>
            <span class="videos-share-sheet__label">וואטסאפ</span>
          </button>
          <button type="button" class="videos-share-sheet__action" data-share-action="telegram">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--telegram"><i class="fa-brands fa-telegram"></i></span>
            <span class="videos-share-sheet__label">טלגרם</span>
          </button>
          <button type="button" class="videos-share-sheet__action" data-share-action="copy">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--copy"><i class="fa-solid fa-link"></i></span>
            <span class="videos-share-sheet__label">העתק קישור</span>
          </button>
          <button type="button" class="videos-share-sheet__action" data-share-action="more">
            <span class="videos-share-sheet__action-icon videos-share-sheet__action-icon--more"><i class="fa-solid fa-ellipsis"></i></span>
            <span class="videos-share-sheet__label">עוד</span>
          </button>
        </div>${manageHtml}
      </div>
    </div>
  `;

  document.body.appendChild(sheet);
  document.body.classList.add('videos-share-sheet-open');
  requestAnimationFrame(() => sheet.classList.add('is-open'));

  sheet.addEventListener('click', async (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-share-close]')) {
      closeVideosShareSheet();
      return;
    }
    const peerBtn = t.closest('[data-share-to-peer]');
    if (peerBtn) {
      const peer = peerBtn.getAttribute('data-share-to-peer');
      await sharePostToContact(id, peer);
      closeVideosShareSheet();
      return;
    }
    const actionBtn = t.closest('[data-share-action]');
    if (!actionBtn) return;
    const action = actionBtn.getAttribute('data-share-action');
    if (action === 'feed') {
      const ok = await sharePostToFeed(id);
      if (ok) closeVideosShareSheet();
      return;
    }
    if (action === 'whatsapp') {
      openExternalShare(id, 'whatsapp');
      closeVideosShareSheet();
      return;
    }
    if (action === 'telegram') {
      openExternalShare(id, 'telegram');
      closeVideosShareSheet();
      return;
    }
    if (action === 'copy') {
      await copyPostShareLink(id);
      closeVideosShareSheet();
      return;
    }
    if (action === 'more') {
      await openSystemShare(id);
      closeVideosShareSheet();
      return;
    }
    if (action === 'download') {
      closeVideosShareSheet();
      const app = window.NostrApp || {};
      const dl = postActions.download;
      if (dl && typeof app.downloadChatMedia === 'function') {
        const ok = await app.downloadChatMedia(dl.src, dl.name);
        if (!ok) showVideosShareToast('ההורדה נכשלה');
      }
      return;
    }
    if (action === 'edit') {
      closeVideosShareSheet();
      const app = window.NostrApp || {};
      if (postActions.canEdit && typeof app.openEditPost === 'function') {
        app.openEditPost(id);
      }
      return;
    }
    if (action === 'pin') {
      closeVideosShareSheet();
      const pin = window.NostrApp.PinnedPost;
      const off = pin.id() === id;
      const ok = await pin.set(off ? '' : id).catch(() => false);
      showVideosShareToast(!ok ? 'הנעיצה נכשלה. נסו שוב.' : off ? 'הנעיצה בוטלה' : 'הפוסט ננעץ');
      return;
    }
    if (action === 'report') {
      closeVideosShareSheet();
      const app = window.NostrApp || {};
      const target = postActions.target;
      if (typeof app.reportEvent === 'function') {
        app.reportEvent(id, '', { pubkey: target.pubkey, kind: 1, content: target.content || '' });
      }
      return;
    }
    if (action === 'delete') {
      closeVideosShareSheet();
      const app = window.NostrApp || {};
      if (canViewerDeleteVideoPost(postActions.target) && typeof app.deletePost === 'function') {
        app.deletePost(id);
      }
    }
  });
}

async function fetchNoteById(eventId) {
  const app = window.NostrApp || {};
  if (app.postsById instanceof Map && app.postsById.has(eventId)) {
    return app.postsById.get(eventId);
  }
  if (!app.pool || !Array.isArray(app.relayUrls) || !app.relayUrls.length) return null;
  const filters = [{ ids: [eventId], limit: 1 }];
  try {
    if (typeof app.pool.list === 'function') {
      const listed = await app.pool.list(app.relayUrls, filters);
      if (Array.isArray(listed) && listed[0]) return listed[0];
    }
    if (typeof app.pool.querySync === 'function') {
      const res = await app.pool.querySync(app.relayUrls, filters[0]);
      const events = Array.isArray(res) ? res : (Array.isArray(res?.events) ? res.events : []);
      if (events[0]) return events[0];
    }
    // fallback קצר עם subscribeMany | HYPER CORE TECH
    if (typeof app.pool.subscribeMany === 'function') {
      return await new Promise((resolve) => {
        let done = false;
        const finish = (ev) => {
          if (done) return;
          done = true;
          try { sub.close(); } catch (_) {}
          resolve(ev || null);
        };
        const sub = app.pool.subscribeMany(app.relayUrls, filters, {
          onevent: (ev) => finish(ev),
          oneose: () => finish(null),
        });
        setTimeout(() => finish(null), 3500);
      });
    }
  } catch (err) {
    console.warn('[videos] fetchNoteById failed', err);
  }
  return null;
}

function stripPostParamFromUrl() {
  try {
    if (typeof history.replaceState !== 'function') return;
    const url = new URL(window.location.href);
    let changed = false;
    ['post', 'url', 'media', 'h', 'hash', 'pk', 'author', 'm'].forEach((key) => {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    });
    if (!changed) return;
    const next = url.pathname + (url.searchParams.toString() ? `?${url.searchParams}` : '') + url.hash;
    history.replaceState({}, '', next);
  } catch (_) {}
}

async function handlePostDeepLink(options = {}) {
  const { force = false } = options;
  const postId = capturePostDeepLinkFromLocation() || pendingPostDeepLinkId;
  if (!POST_ID_HEX.test(postId)) return false;
  if (postDeepLinkHandled && !force) return true;

  console.log('[videos] post deep link', {
    id: postId,
    hasUrl: !!pendingPostDeepLinkExtras.url,
    hasHash: !!pendingPostDeepLinkExtras.hash,
    hasPk: !!pendingPostDeepLinkExtras.pk,
  });
  const app = window.NostrApp || {};

  let video = Array.isArray(state.videos) ? state.videos.find((v) => v && v.id === postId) : null;
  if (app?.deletedEventIds?.has?.(postId)) {
    try { console.log('[DELETE-LIFECYCLE] FILTER_BLOCK', { id: postId, source: 'deep-link' }); } catch (_) {}
    return false;
  }
  if (!video) {
    const event = await fetchNoteById(postId);
    if (event) {
      video = parseEventToVideoItem(event, app);
      if (video) {
        try {
          if (typeof app.registerVideoSourceEvent === 'function') app.registerVideoSourceEvent(event);
          else {
            if (!(app.postsById instanceof Map)) app.postsById = new Map();
            app.postsById.set(event.id, event);
          }
        } catch (_) {}
      }
    }
  }

  // אורח בלי קאש/ריליי: stub מ־url/h/pk בלינק | HYPER CORE TECH
  if (!video) {
    video = buildVideoStubFromDeepLink(postId);
  } else {
    mergeDeepLinkExtrasIntoVideo(video);
  }

  if (!video) {
    console.warn('[videos] post deep link — post not found yet', { id: postId });
    return false;
  }

  mergeDeepLinkExtrasIntoVideo(video);
  postDeepLinkHandled = true;
  pendingPostDeepLinkId = postId;
  video.boostedAt = Math.max(Number(video.boostedAt) || 0, Math.floor(Date.now() / 1000));
  upsertVideoInState(video, { forceShow: true, immediate: true });
  try {
    state.videos = sortVideosByCreatedAtDesc(state.videos);
    syncFeedDomOrder(getDisplayVideos());
  } catch (_) {}
  stripPostParamFromUrl();

  // טעינת מדיה מיד (Blossom/URL לפני קאש) — קריטי לאורח | HYPER CORE TECH
  prioritizeDeepLinkMedia(video).then((ok) => {
    console.log('[videos] deep-link media done', { id: postId, ok: !!ok });
    if (ok) {
      try { revealBootVideoFrame(video); } catch (_) {}
    }
  }).catch((err) => {
    console.warn('[videos] deep-link media failed', err);
  });

  const tryScroll = () => {
    const card = selectors.stream?.querySelector(`.videos-feed__card[data-event-id="${postId}"]`);
    if (!card) return false;
    try {
      card.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (_) {
      try {
        const viewport = document.querySelector('.videos-feed__viewport');
        if (viewport) viewport.scrollTop = card.offsetTop;
      } catch (__) {}
    }
    return true;
  };
  if (!tryScroll()) {
    setTimeout(tryScroll, 400);
    setTimeout(tryScroll, 1200);
    setTimeout(tryScroll, 2500);
  }
  return true;
}

App.openVideosShareSheet = openVideosShareSheet;
App.buildPostShareUrl = buildPostShareUrl;
App.handlePostDeepLink = handlePostDeepLink;

// חלק יאללה וידאו (videos.js) – חיבור כפתורי פעולה
function wireActions(root = selectors.stream) {
  const rootEl = root && typeof root.querySelectorAll === 'function' ? root : selectors.stream;
  if (!rootEl) return;

  rootEl.querySelectorAll('[data-like-button]').forEach((button) => {
    if (button.dataset.listenerAttached === 'true') return;
    button.dataset.listenerAttached = 'true';
    button.addEventListener('click', async () => {
      const app = window.NostrApp;
      // בדיקת מצב אורח - חסימת לייק למשתמשים לא מחוברים | HYPER CORE TECH
      if (app && typeof app.requireAuth === 'function') {
        if (!app.requireAuth('כדי לעשות לייק צריך להתחבר או להירשם.')) {
          return;
        }
      }
      const eventId = button.getAttribute('data-event-id');
      if (eventId && app && typeof app.likePost === 'function') {
        await app.likePost(eventId);
        // עדכון מיידי של הכפתור
        setTimeout(() => updateVideoLikeButton(eventId), 100);
      }
    });
  });

  rootEl.querySelectorAll('[data-comment-button]').forEach((button) => {
    if (button.dataset.listenerAttached === 'true') return;
    button.dataset.listenerAttached = 'true';
    button.addEventListener('click', () => {
      const app = window.NostrApp;
      // בדיקת מצב אורח - חסימת תגובה למשתמשים לא מחוברים | HYPER CORE TECH
      if (app && typeof app.requireAuth === 'function') {
        if (!app.requireAuth('כדי להגיב על פוסט צריך להתחבר או להירשם.')) {
          return;
        }
      }
      const eventId = button.getAttribute('data-event-id');
      if (eventId) {
        openCommentsPanel(eventId);
      }
    });
  });

  rootEl.querySelectorAll('[data-share-button]').forEach((button) => {
    if (button.dataset.listenerAttached === 'true') return;
    button.dataset.listenerAttached = 'true';
    button.addEventListener('click', () => {
      const eventId = button.getAttribute('data-event-id');
      if (eventId) openVideosShareSheet(eventId);
    });
  });

  // כפתורי עקוב מטופלים על ידי המאזין הגלובלי ב-follow-service.js
  // לא צריך מאזין נוסף כאן - זה יגרום ל-toggleFollow להיקרא פעמיים
}

// חלק ערוץ חי + משחק (videos.js) – חימום 3 ערוצים קדימה לגלילה חלקה | HYPER CORE TECH
function prefetchNeighborLiveChannels(activeCard) {
  if (!activeCard || !activeCard.parentElement) return;
  const App = window.NostrApp || {};

  const cards = Array.from(activeCard.parentElement.querySelectorAll('.videos-feed__card'));
  const idx = cards.indexOf(activeCard);
  if (idx < 0) return;

  // חימום יוטיוב רק לשכן הבא (idx+1) — לא 3 iframes כבדים | HYPER CORE TECH
  [cards[idx + 1], cards[idx + 2], cards[idx + 3]].forEach((neighbor, n) => {
    if (!neighbor) return;
    const liveDiv = neighbor.querySelector('.videos-feed__media[data-media-type="hls-live"]');
    if (liveDiv && liveDiv.dataset.livePrepared !== '1' && typeof App.prepareLiveMedia === 'function') {
      App.prepareLiveMedia(liveDiv, {
        autoplay: false,
        showLoading: false,
        silent: true,
        muted: true,
        loadingLabel: 'טוען ערוץ...',
      }).then((result) => {
        if (result && result.ok === false) {
          const channelId = liveDiv.dataset.liveChannelId || '';
          if (channelId && typeof App.markLiveTvChannelOffline === 'function') {
            App.markLiveTvChannelOffline(channelId);
          }
          removeLiveTvCardFromFeed(liveDiv);
        }
      }).catch(() => {
        removeLiveTvCardFromFeed(liveDiv);
      });
    }
    const gameDiv = neighbor.querySelector('.videos-feed__media[data-media-type="game-embed"]');
    if (gameDiv && typeof App.prepareGameMedia === 'function') {
      App.prepareGameMedia(gameDiv, { loadingLabel: 'טוען משחק...', load: false });
    }
    if (n === 0) {
      const ytDiv = neighbor.querySelector('.videos-feed__media[data-media-type="youtube"]');
      if (ytDiv) prepareYouTubeMedia(ytDiv);
    }
  });

  // שחרור ערוצים/משחקים/יוטיוב רחוקים – יוטיוב ±1, LIVE/משחק ±3 | HYPER CORE TECH
  cards.forEach((card, i) => {
    const dist = Math.abs(i - idx);
    if (dist > 1) {
      const farYt = card.querySelector('.videos-feed__media[data-media-type="youtube"]');
      if (farYt && farYt !== activeMediaDiv && farYt.querySelector('iframe')) {
        stopYouTubeInMedia(farYt);
      }
    }
    if (dist <= 3) return;
    const liveDiv = card.querySelector('.videos-feed__media[data-media-type="hls-live"]');
    if (liveDiv && liveDiv.dataset.livePrepared === '1' && typeof App.releaseLiveMedia === 'function') {
      if (!liveDiv.classList.contains('is-live-fullscreen') && liveDiv !== activeMediaDiv) {
        App.releaseLiveMedia(liveDiv);
      }
    }
    if (typeof App.deactivateGameMedia === 'function') {
      const gameDiv = card.querySelector('.videos-feed__media[data-media-type="game-embed"]');
      if (!gameDiv || gameDiv.dataset.gamePrepared !== '1') return;
      if (gameDiv.classList.contains('is-game-active') || gameDiv.classList.contains('is-game-fullscreen')) return;
      App.deactivateGameMedia(gameDiv);
    }
  });
}

// חלק יאללה וידאו (videos.js) – Intersection Observer פשוט לגלילה כמו טיקטוק
function setupIntersectionObserver() {
  const viewport = document.querySelector('.videos-feed__viewport');
  if (!viewport) return;

  if (intersectionObserver) {
    intersectionObserver.disconnect();
  }

  // גלילה פשוטה - רק ניגן/עצור וידאו + פרילוד ערוץ חי של השכן | HYPER CORE TECH
  intersectionObserver = new IntersectionObserver(
    (entries) => {
      // במסך מלא של ערוץ – לא מחליפים/עוצרים בגלל סיבוב או IO | HYPER CORE TECH
      if (document.body.classList.contains('live-channel-fullscreen')) return;

      // יוטיוב/פיד רגיל: רק הכרטיס הכי גלוי (>50%) — מונע כמה autoplay ביחד אחרי boot | HYPER CORE TECH
      let bestFeedEntry = null;
      const feedCandidates = [];

      entries.forEach((entry) => {
        const card = entry.target;
        const mediaDiv = card.querySelector('.videos-feed__media');
        if (!mediaDiv) return;

        // משחקים: playGameEmbed ישירות (לא playMedia – בלי חסימת autoplay) | HYPER CORE TECH
        if (mediaDiv.dataset.mediaType === 'game-embed') {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            playGameEmbedMedia(mediaDiv);
            prefetchNeighborLiveChannels(card);
          } else if (!entry.isIntersecting) {
            pauseMedia(mediaDiv, { resetThumb: false });
          }
          return;
        }

        // שידור חי P2P – ניגון כרטיס כמו LIVE TV | HYPER CORE TECH
        if (mediaDiv.dataset.mediaType === 'p2p-live') {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            if (activeMediaDiv && activeMediaDiv !== mediaDiv) {
              pauseMedia(activeMediaDiv, { resetThumb: false });
            }
            playP2pLiveMedia(mediaDiv);
          } else if (!entry.isIntersecting) {
            pauseMedia(mediaDiv, { resetThumb: false });
          }
          return;
        }

        // LIVE TV: ניגון ישיר כמו משחקים | HYPER CORE TECH
        if (mediaDiv.dataset.mediaType === 'hls-live' && state.feedMode === 'live-tv') {
          if (entry.isIntersecting && entry.intersectionRatio > 0.5) {
            playHlsLiveMedia(mediaDiv);
            prefetchNeighborLiveChannels(card);
          } else if (entry.isIntersecting && entry.intersectionRatio > 0) {
            const App = window.NostrApp || {};
            if (mediaDiv.dataset.livePrepared !== '1' && typeof App.prepareLiveMedia === 'function') {
              App.prepareLiveMedia(mediaDiv, {
                autoplay: false,
                showLoading: false,
                silent: true,
                muted: true,
              }).catch(() => {});
            }
          } else if (!entry.isIntersecting) {
            pauseMedia(mediaDiv, { resetThumb: false });
          }
          return;
        }

        // פיד רגיל (קובץ / יוטיוב / תמונה / hls מחוץ ל־live-tv)
        if (!entry.isIntersecting || entry.intersectionRatio <= 0) {
          pauseMedia(mediaDiv, { resetThumb: false });
          return;
        }
        if (entry.isIntersecting && entry.intersectionRatio > 0 && entry.intersectionRatio <= 0.5) {
          const App = window.NostrApp || {};
          // חימום רק לשכן — לא לכרטיס שכבר בפרונט/מנגן | HYPER CORE TECH
          if (mediaDiv.dataset.mediaType === 'youtube' && !isYouTubeFrontCard(mediaDiv)) {
            prepareYouTubeMedia(mediaDiv);
          }
          if (mediaDiv.dataset.mediaType === 'hls-live' && mediaDiv.dataset.livePrepared !== '1') {
            if (typeof App.prepareLiveMedia === 'function') {
              App.prepareLiveMedia(mediaDiv, {
                autoplay: false,
                showLoading: false,
                silent: true,
                muted: true,
              }).catch(() => {});
            }
          }
          return;
        }
        if (entry.isIntersecting && entry.intersectionRatio > 0.5) {
          feedCandidates.push({ entry, card, mediaDiv });
        }
      });

      if (!feedCandidates.length) return;

      feedCandidates.sort((a, b) => b.entry.intersectionRatio - a.entry.intersectionRatio);
      bestFeedEntry = feedCandidates[0];

      // עוצרים מועמדים חלשים באותו באץ' (לא מפעילים כמה יוטיוב) | HYPER CORE TECH
      feedCandidates.slice(1).forEach(({ mediaDiv }) => {
        pauseMedia(mediaDiv, { resetThumb: false });
      });

      const { card, mediaDiv } = bestFeedEntry;
      playMedia(mediaDiv, { manual: false });
      prefetchNeighborLiveChannels(card);
      try {
        const openId = getOpenCommentsEventId();
        const cardId = card.getAttribute('data-event-id');
        if (openId && cardId && openId !== cardId) {
          closeCommentsPanel();
        }
      } catch (_) {}
    },
    {
      root: viewport,
      threshold: [0, 0.15, 0.5],
      rootMargin: '-10% 0px'
    }
  );

  const cards = document.querySelectorAll('.videos-feed__card');
  cards.forEach((card) => intersectionObserver.observe(card));

  // גיבוי לגלילת משחקים – מפעיל את הכרטיס במרכז גם אם IO פספס | HYPER CORE TECH
  if (!viewport.dataset.gameScrollSyncBound) {
    viewport.dataset.gameScrollSyncBound = '1';
    let gameSyncTimer = null;
    viewport.addEventListener('scroll', () => {
      if (state.feedMode !== 'games') return;
      clearTimeout(gameSyncTimer);
      gameSyncTimer = setTimeout(() => {
        syncCenteredGameCard(viewport);
      }, 120);
    }, { passive: true });
  }

  return intersectionObserver;
}

// חלק משחקים (videos.js) – הפעלת הכרטיס הקרוב למרכז המסך | HYPER CORE TECH
function syncCenteredGameCard(viewport) {
  if (state.feedMode !== 'games' || !viewport || !selectors.stream) return;
  const cards = Array.from(selectors.stream.querySelectorAll('.videos-feed__card'));
  if (!cards.length) return;
  const mid = viewport.scrollTop + viewport.clientHeight / 2;
  let best = null;
  let bestDist = Infinity;
  cards.forEach((card) => {
    const center = card.offsetTop + card.offsetHeight / 2;
    const dist = Math.abs(center - mid);
    if (dist < bestDist) {
      bestDist = dist;
      best = card;
    }
  });
  if (!best) return;
  // רק אם הכרטיס באמת קרוב למרכז (לא באמצע מעבר) | HYPER CORE TECH
  if (bestDist > viewport.clientHeight * 0.35) return;
  const mediaDiv = best.querySelector('.videos-feed__media[data-media-type="game-embed"]');
  if (!mediaDiv) return;
  if (!mediaDiv.classList.contains('is-game-active')) {
    playGameEmbedMedia(mediaDiv);
  }
}

// חלק טעינת המשך (videos.js) – טעינת פוסטים נוספים כשמגיעים לסוף הפיד | HYPER CORE TECH
function setupLoadMoreObserver() {
  const viewport = document.querySelector('.videos-feed__viewport');
  if (!viewport) return;
  
  if (loadMoreObserver) {
    loadMoreObserver.disconnect();
  }
  
  loadMoreObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && !isLoadingMore) {
          if (bootGate.active && !bootGate.released) return;
          if (feedPostsWaiting()) {
            loadFeedAhead();
            return;
          }
          loadOlderGroupPosts();
          if (!canStartOlderPagination()) return;
          console.log('[videos] Near end of feed, loading more...');
          loadMoreVideos();
        }
      });
    },
    {
      root: viewport,
      threshold: 0,
      rootMargin: '400px 0px'
    }
  );

  // גיבוי לפי גלילה – IO לבד לא תמיד יורה עם scroll-snap | HYPER CORE TECH
  if (!viewport.dataset.loadMoreScrollBound) {
    viewport.dataset.loadMoreScrollBound = '1';
    let scrollTicking = false;
    let aheadTimer = null;
    viewport.addEventListener('scroll', () => {
      if (!aheadTimer) {
        aheadTimer = setTimeout(() => {
          aheadTimer = null;
          loadFeedAhead();
        }, 120);
      }
      if (scrollTicking || isLoadingMore || feedPostsWaiting()) return;
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < viewport.clientHeight * 1.75) loadOlderGroupPosts();
      if (!canStartOlderPagination()) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        if (!canStartOlderPagination() || isLoadingMore) return;
        const remaining = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
        if (remaining < viewport.clientHeight * 1.75) {
          if (bootGate.active && !bootGate.released) {
            return;
          }
          loadMoreVideos();
        }
      });
    }, { passive: true });
  }
  
  updateLoadMoreTrigger();
}

function updateLoadMoreTrigger() {
  if (!loadMoreObserver || !selectors.stream) return;
  
  // הסר observer מקלפים קודמים
  loadMoreObserver.disconnect();

  // sentinel בסוף ה־DOM – אמין יותר מקלף לפני-אחרון | HYPER CORE TECH
  let sentinel = selectors.stream.querySelector('[data-load-more-sentinel]');
  if (!sentinel) {
    sentinel = document.createElement('div');
    sentinel.setAttribute('data-load-more-sentinel', '');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.className = 'videos-feed__load-more-sentinel';
  }
  selectors.stream.appendChild(sentinel);
  loadMoreObserver.observe(sentinel);

  const cards = selectors.stream.querySelectorAll('.videos-feed__card');
  if (cards.length >= 2) {
    loadMoreObserver.observe(cards[cards.length - 2]);
  } else if (cards.length === 1) {
    loadMoreObserver.observe(cards[0]);
  }
}

let feedBackfillTimer = null;
function maybeScheduleFeedBackfill() {
  if (state.feedMode && state.feedMode !== 'all') return;
  if (ownGroupVideos().length >= FEED_HEALTHY_MIN) return;
  if (!canStartOlderPagination()) return;
  if (feedBackfillTimer) return;
  feedBackfillTimer = setTimeout(() => {
    feedBackfillTimer = null;
    if (state.feedMode && state.feedMode !== 'all') return;
    if (ownGroupVideos().length >= FEED_HEALTHY_MIN) return;
    if (!canStartOlderPagination()) return;
    if (bootGate.active && !bootGate.released) {
      maybeScheduleFeedBackfill();
      return;
    }
    const before = ownGroupVideos().length;
    console.log('[videos] backfill still needed', { have: before, want: FEED_HEALTHY_MIN });
    Promise.resolve(loadMoreVideos()).then(() => {
      if (ownGroupVideos().length > before) maybeScheduleFeedBackfill();
    }).catch(() => {});
  }, 800);
}

async function loadMoreVideos() {
  if (bootGate.active && !bootGate.released) return;
  if (isLoadingMore) return;
  // upload pause בלבד — שיחות לא דוחות מיזוג/מטא־דאטה של פוסטים | HYPER CORE TECH
  if (feedDownloadsPaused) {
    console.log('[videos] loadMoreVideos deferred — upload in progress');
    return;
  }
  // במצב משחקים / LIVE TV / פוסטים שלי לא טוענים עוד וידאו כללי לתוך התצוגה | HYPER CORE TECH
  if (state.feedMode === 'games' || state.feedMode === 'live-tv' || state.feedMode === 'own-posts') return;
  if (!canStartOlderPagination()) return;
  isLoadingMore = true;
  
  // While the list is still short, one large request instead of many small ones; only the next posts are downloaded anyway.
  const own = ownGroupVideos();
  const batchSize = own.length < FEED_HEALTHY_MIN ? RECOVER_FETCH_LIMIT : LOAD_MORE_BATCH;
  const currentApp = window.NostrApp;
  const networkTag = getNetworkTag();
  
  // מצא את הפוסט הישן ביותר שיש לנו
  const oldestVideo = own.length > 0
    ? own.reduce((oldest, v) => (getVideoCreatedAt(v) < getVideoCreatedAt(oldest) ? v : oldest), own[0])
    : null;
  
  if (!oldestVideo) {
    isLoadingMore = false;
    syncFeedOlderPagination();
    return;
  }
  
  let untilTime = getVideoCreatedAt(oldestVideo);
  if (feedOlderPag.untilCursor > 0 && feedOlderPag.untilCursor < untilTime) {
    untilTime = feedOlderPag.untilCursor;
  }
  const untilStart = untilTime;
  let usableCount = 0;
  let gapFilled = false;
  console.log('[videos] loadMoreVideos: loading older than', new Date(untilTime * 1000).toLocaleString());
  
  try {
    const existingIds = new Set(state.videos.map(v => v.id));
    const collectedVideos = [];

    // כמה ניסיונות עם until – הרבה נוטס בלי מדיה | HYPER CORE TECH
    for (let attempt = 0; attempt < 4 && collectedVideos.length < 5; attempt++) {
      let moreEvents = [];

      // קודם until מהריליי – לא since (שזה רק החדשים ביותר) | HYPER CORE TECH
      const fetched = await fetchRecentNotes(batchSize, undefined, untilTime);
      const olderFromRelay = (fetched || []).filter(ev =>
        ev &&
        ev.id &&
        (ev.created_at || 0) < untilTime
      );
      let filtered = filterEventsByNetwork(olderFromRelay, networkTag);
      filtered.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
      moreEvents = dropKnownDeletedAndSeen(filtered, existingIds, currentApp).slice(0, batchSize);

      if (moreEvents.length === 0 && currentApp?.postsById?.size > 0) {
        const fromApp = Array.from(currentApp.postsById.values());
        const olderEvents = fromApp.filter(ev =>
          ev &&
          ev.id &&
          (ev.created_at || 0) < untilTime
        );
        filtered = filterEventsByNetwork(olderEvents, networkTag);
        filtered.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
        moreEvents = dropKnownDeletedAndSeen(filtered, existingIds, currentApp).slice(0, batchSize);
      }

      const gapSync = applyFeedOlderPaginationDecision(feedOlderPag, {
        type: 'sync',
        scopeKey: getFeedOlderScopeKey(),
        oldestBound: getDisplayedOldestCreatedAt(),
        videoCount: own.length,
        untilTime,
      });
      if (moreEvents.length === 0 && own.length < FEED_HEALTHY_MIN && gapSync.allowGapFill) {
        feedOlderPag = applyFeedOlderPaginationDecision(feedOlderPag, { type: 'mark-gap-fill', untilTime });
        gapFilled = true;
        const gapFetched = await fetchRecentNotes(RECOVER_FETCH_LIMIT, 0);
        const gapNew = (gapFetched || []).filter((ev) => ev && ev.id && (ev.created_at || 0) < untilTime);
        filtered = filterEventsByNetwork(gapNew, networkTag);
        filtered.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
        moreEvents = dropKnownDeletedAndSeen(filtered, existingIds, currentApp).slice(0, batchSize);
        if (moreEvents.length) {
          console.log('[videos] loadMoreVideos: gap fill', { added: moreEvents.length, have: state.videos.length });
        }
      }

      if (moreEvents.length === 0) {
        console.log('[videos] loadMoreVideos: no older events on attempt', attempt + 1);
        break;
      }

      usableCount += moreEvents.length;
      moreEvents.forEach((ev) => {
        if (ev?.id) {
          existingIds.add(ev.id);
          feedOlderSeenIds.add(ev.id);
        }
      });
      const oldestFetched = moreEvents.reduce(
        (min, ev) => Math.min(min, ev.created_at || untilTime),
        untilTime
      );
      untilTime = oldestFetched < untilTime ? oldestFetched : untilTime - 1;

      const batchVideos = await processEventsToVideos(moreEvents, currentApp);
      batchVideos.forEach((v) => {
        if (!collectedVideos.some((x) => x.id === v.id)) {
          collectedVideos.push(v);
        }
      });
    }

    if (collectedVideos.length > 0) {
      state.videos = [...state.videos, ...collectedVideos];
      console.log('[videos] loadMoreVideos: added', collectedVideos.length, 'videos, total:', state.videos.length);
      saveFeedCache(state.videos);
      feedOlderPag = applyFeedOlderPaginationDecision(feedOlderPag, {
        type: 'success',
        oldestBound: getDisplayedOldestCreatedAt(),
      });
      // בפיד הכללי לא מציגים משחקים/ערוצי LIVE גם בטעינת המשך | HYPER CORE TECH
      const toShow = collectedVideos.filter((v) => isGeneralFeedVideo(v));
      if (toShow.length) {
        renderMoreVideos(toShow);
      }
    } else {
      feedOlderPag = applyFeedOlderPaginationDecision(feedOlderPag, {
        type: 'no-progress',
        untilStart,
        untilEnd: untilTime,
        usableCount,
        gapFilled,
      });
      console.log('[videos] loadMoreVideos: no more videos available', {
        exhausted: feedOlderPag.exhausted,
        untilStart,
        untilEnd: untilTime,
        usableCount,
      });
    }
  } catch (err) {
    console.warn('[videos] loadMoreVideos failed', err);
  } finally {
    isLoadingMore = false;
    updateLoadMoreTrigger();
    try {
      const stream = selectors.stream;
      const net = (typeof window.NostrApp?.p2pGetNetworkState === 'function')
        ? window.NostrApp.p2pGetNetworkState()
        : null;
      console.log('[FEED-BOOT]', {
        stateVideos: Array.isArray(state.videos) ? state.videos.length : 0,
        domCards: stream ? stream.querySelectorAll('.videos-feed__card[data-event-id]').length : 0,
        pendingMedia: ((typeof pendingWarmCards !== 'undefined' && pendingWarmCards && pendingWarmCards.size) || 0)
          + ((typeof deferredFeedCards !== 'undefined' && deferredFeedCards && deferredFeedCards.size) || 0),
        loadingMore: isLoadingMore,
        activePeers: net && net.peerCount,
        connectedDc: (typeof window.NostrApp?.dataChannel?.getChatDC === 'function') ? 'ready' : 'no',
      });
    } catch (_) {}
  }
}

async function processEventsToVideos(events, currentApp) {
  const videoEvents = [];
  const openedEvents = [];
  const list = Array.isArray(events) ? events : [];
  for (let eventIndex = 0; eventIndex < list.length; eventIndex += 1) {
    const opened = await openFeedEventForVideo(list[eventIndex]);
    if (opened) openedEvents.push(opened);
  }

  openedEvents.forEach((event) => {
    if (!event || event.kind !== 1) return;
    if (currentApp?.deletedEventIds?.has(event.id)) {
      try { console.log('[DELETE-LIFECYCLE] FILTER_BLOCK', { id: event.id, source: 'processEventsToVideos' }); } catch (_) {}
      return;
    }
    if (isMediaUnavailable(event.id)) return;
    
    const lines = String(event.content || '').split('\n');
    const mediaLinks = [];
    const textLines = [];
    
    lines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('http') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
        mediaLinks.push(trimmed);
      } else {
        textLines.push(trimmed);
      }
    });
    
    const gameUrl = mediaLinks.find(isPlayableGameLink) || null;
    const videoUrl = mediaLinks.find(isVideoLink);
    
    const imageUrl = mediaLinks.find(isImageLink) || null;
    if (!videoUrl && !gameUrl && !imageUrl) return;
    
    const profileData = currentApp?.profileCache?.get(event.pubkey) || {};
    const mirrorsFn =
      (typeof extractMirrors === 'function' && extractMirrors) ||
      (typeof window !== 'undefined' && typeof window.NostrApp?.extractMirrorsFromEvent === 'function'
        && window.NostrApp.extractMirrorsFromEvent) ||
      null;
    
    videoEvents.push({
      id: event.id,
      pubkey: event.pubkey,
      createdAt: event.created_at || 0,
      liveUrl: null,
      gameUrl: gameUrl || null,
      videoUrl: gameUrl ? null : (videoUrl || null),
      imageUrl,
      ...collectAlbumFromEvent(event, mediaLinks),
      youtubeId: null,
      text: textLines.join('\n'),
      likes: 0,
      comments: 0,
      authorName: profileData.name || `משתמש ${String(event.pubkey || '').slice(0, 8)}`,
      authorPicture: profileData.picture || '',
      authorInitials: profileData.initials || 'AN',
      mediaLinks,
      mirrors: mirrorsFn ? (mirrorsFn(event) || []) : []
    });
  });
  
  return videoEvents;
}

try {
  const _appFeed = window.NostrApp || (window.NostrApp = {});
  _appFeed.processEventsToVideos = processEventsToVideos;
  _appFeed.upsertVideoInState = upsertVideoInState;
  _appFeed.showGroupPosts = showGroupPosts;
  _appFeed.refreshFeedOrder = () => { if (state.firstCardRendered) scheduleEngagementRankSync(); };
  _appFeed.hasFeedPost = (id) => state.videos.some((v) => v?.id === id);
  _appFeed.groupPostsShown = () => state.videos.filter((v) => v?.groupTag).map((v) => ({ id: v.id, pubkey: v.pubkey, tag: v.groupTag, createdAt: getVideoCreatedAt(v) }));
  _appFeed.recheckFeedPosts = purgeSuppressedVideoAuthors;
  _appFeed.refreshCommentCount = updateVideoCommentButton;
} catch (_) {}

function loadOlderGroupPosts() {
  if (state.feedMode && state.feedMode !== 'all') return;
  if (bootGate.active && !bootGate.released) return;
  window.NostrApp?.GroupFeed?.loadOlder();
}

/** Posts of the other groups, after group-feed.js checked them: [{ event, group }]. They join the posts of this group. */
async function showGroupPosts(items) {
  const app = window.NostrApp || {};
  const shown = new Set(state.videos.map((v) => v?.id));
  const fresh = [];
  items.forEach(({ event, group }) => {
    if (shown.has(event.id)) return;
    registerVideoSourceEvent(event);
    const video = parseEventToVideoItem(event, app);
    if (!video || !isGeneralFeedVideo(video) || isMediaUnavailable(video)) return;
    if (group) video.groupTag = group;
    else video.readAlone = true; // the pinned post: older ones in between were not read
    fresh.push(video);
  });
  if (!fresh.length) return;
  state.videos = sortVideosByCreatedAtDesc(state.videos.concat(fresh));
  truncateFeedLength();
  saveFeedCache(state.videos);
  const named = fresh.map((video) =>
    Promise.resolve(app.fetchProfile?.(video.pubkey)).then((profile) => {
      if (!profile) return;
      if (profile.name) video.authorName = profile.name;
      if (profile.picture) video.authorPicture = profile.picture;
      if (profile.initials) video.authorInitials = profile.initials;
      updateCardAuthorUi(video);
    }).catch(() => {}));
  await Promise.race([Promise.all(named), sleepMs(2000)]); // the names have a fallback
  console.log('[videos] posts of other groups', { added: fresh.length, total: state.videos.length });
  if (!isVideosGeneralFeedMode()) return;
  const visible = fresh.filter((v) => !isVideoAuthorSuppressed(v));
  if (!visible.length) return;
  if (state.firstCardRendered) {
    renderMoreVideos(sortVideosByCreatedAtDesc(visible));
    return;
  }
  renderVideos();
  if (!bootGate.released) await ensureBootFeedReady();
}

function createVideoCard(video) {
  const result = renderVideoCard(video);
  const card = result && result.card ? result.card : result;
  if (result && result.mediaReadyPromise) {
    result.mediaReadyPromise.catch(() => {});
  }
  return card;
}

// load-more: חימום מקבילי מחוץ ל-DOM; כרטיס נכנס רק כשהמדיה מוכנה | HYPER CORE TECH
const MEDIA_WARM_CONCURRENCY = 3;
let feedWarmActive = 0;
const feedWarmQueue = [];
const feedWarmQueuedIds = new Set();
const feedWarmingIds = new Set();

function enqueueWarmAndMount(video) {
  if (!video?.id || isMediaUnavailable(video)) return;
  if (feedWarmQueuedIds.has(video.id)) return;
  if (deferredFeedCards.has(video.id)) return;
  if (selectors.stream && selectors.stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) return;
  feedWarmQueuedIds.add(video.id);
  feedWarmQueue.push(video);
  pumpFeedWarmQueue();
}

function pumpFeedWarmQueue() {
  if (isFeedHeavyWorkPaused()) return;
  const stream = selectors.stream;
  if (!stream) return;
  while (feedWarmActive < MEDIA_WARM_CONCURRENCY && feedWarmQueue.length) {
    const next = feedWarmQueue.findIndex(isFeedPostSoon);
    if (next < 0) return;
    const [video] = feedWarmQueue.splice(next, 1);
    feedWarmActive += 1;
    feedWarmingIds.add(video.id);
    Promise.resolve(warmAndMountFeedCard(video, stream))
      .catch(() => {})
      .finally(() => {
        feedWarmQueuedIds.delete(video.id);
        feedWarmingIds.delete(video.id);
        feedWarmActive -= 1;
        loadFeedAhead();
      });
  }
}

async function warmAndMountFeedCard(video, stream) {
  if (!video?.id || isMediaUnavailable(video)) return;
  if (stream && stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) return;
  let card = null;
  let mediaReadyPromise = null;
  try {
    const rendered = renderVideoCard(video);
    card = rendered?.card || null;
    mediaReadyPromise = rendered?.mediaReadyPromise;
    if (!card || !mediaReadyPromise) return;
    const outcome = await Promise.race([
      mediaReadyPromise.then(() => 'ready'),
      new Promise((resolve) => {
        setTimeout(() => resolve('timeout'), 20000);
      }),
    ]);
    if (stream && stream.querySelector(`.videos-feed__card[data-event-id="${video.id}"]`)) return;
    if (outcome === 'ready') {
      mountCardInOrder(card, video.id);
      markCardMediaReady(card);
      return;
    }
    parkFeedCardUntilMediaReady(card, video, mediaReadyPromise);
  } catch (err) {
    if (card) {
      const isTimeout = /timeout/i.test(String(err?.message || err || ''));
      if (isTimeout) {
        parkFeedCardUntilMediaReady(card, video, mediaReadyPromise);
      } else {
        try { handleCardMediaFailure(card, video.id, err); } catch (_) {}
      }
    }
  }
}

function renderMoreVideos(videos) {
  const stream = document.querySelector('.videos-feed__stream');
  if (!stream || !videos.length) return;

  const list = state.feedMode === 'games'
    ? videos.filter((v) => isGameFeedVideo(v))
    : state.feedMode === 'live-tv'
      ? []
      : state.feedMode === 'own-posts'
        ? []
        : videos.filter((v) => isGeneralFeedVideo(v));

  list.forEach((video) => enqueueWarmAndMount(video));
  updateLoadMoreTrigger();
}

// חלק לופ אינסופי (videos.js) – לולאה אינסופית כמו טיקטוק
// הגלילה הטבעית של CSS snap עובדת, רק מוסיפים חזרה להתחלה בסוף
function setupInfiniteLoop() {
  const viewport = document.querySelector('.videos-feed__viewport');
  const stream = document.querySelector('.videos-feed__stream');
  if (!viewport || !stream) return;
  
  let currentIndex = 0;
  
  const getCards = () => document.querySelectorAll('.videos-feed__card:not(.clone)');
  const getCardCount = () => getCards().length;
  
  // מעקב אחרי גלילה לזיהוי הכרטיס הנוכחי ולולאה אינסופית
  let scrollTimeout = null;
  let lastScrollTop = 0;
  let isJumping = false;
  
  const jumpToEnd = () => {
    if (isJumping) return;
    isJumping = true;
    const cards = getCards();
    const maxScroll = viewport.scrollHeight - viewport.clientHeight;
    viewport.style.scrollBehavior = 'auto';
    viewport.scrollTop = maxScroll;
    viewport.style.scrollBehavior = '';
    currentIndex = cards.length - 1;
    lastScrollTop = maxScroll;
    setTimeout(() => { isJumping = false; }, 50); /* מהיר יותר - 50ms במקום 200ms | HYPER CORE TECH */
  };
  
  const jumpToStart = () => {
    if (isJumping) return;
    isJumping = true;
    viewport.style.scrollBehavior = 'auto';
    viewport.scrollTop = 0;
    viewport.style.scrollBehavior = '';
    currentIndex = 0;
    lastScrollTop = 0;
    setTimeout(() => { isJumping = false; }, 50); /* מהיר יותר - 50ms במקום 200ms | HYPER CORE TECH */
  };
  
  // זיהוי גלילה למעלה כשאנחנו בהתחלה (wheel)
  viewport.addEventListener('wheel', (e) => {
    if (viewport.scrollTop <= 5 && e.deltaY < 0) {
      // בהתחלה וגוללים למעלה - קופצים לסוף
      e.preventDefault();
      jumpToEnd();
    }
  }, { passive: false });
  
  // זיהוי swipe למעלה כשאנחנו בהתחלה (touch)
  let touchStartY = 0;
  viewport.addEventListener('touchstart', (e) => {
    touchStartY = e.touches[0].clientY;
  }, { passive: true });
  
  viewport.addEventListener('touchend', (e) => {
    const touchEndY = e.changedTouches[0].clientY;
    const deltaY = touchStartY - touchEndY;
    
    // swipe למטה (אצבע למטה = רוצה לחזור אחורה) כשבהתחלה
    if (viewport.scrollTop <= 5 && deltaY < -30) {
      jumpToEnd();
    }
  }, { passive: true });
  
  viewport.addEventListener('scroll', () => {
    if (scrollTimeout) clearTimeout(scrollTimeout);
    if (isJumping) return;
    
    scrollTimeout = setTimeout(() => {
      const cards = getCards();
      const cardCount = cards.length;
      if (cardCount === 0) return;
      
      const viewportTop = viewport.scrollTop;
      const viewportHeight = viewport.clientHeight;
      const maxScroll = viewport.scrollHeight - viewportHeight;
      const scrollingDown = viewportTop > lastScrollTop;
      lastScrollTop = viewportTop;
      
      // מציאת הכרטיס הנוכחי לפי גובה הכרטיסייה | HYPER CORE TECH
      const cardHeight = cards[0]?.offsetHeight || viewport.clientHeight;
      currentIndex = Math.round(viewportTop / cardHeight);
      if (currentIndex < 0) currentIndex = 0;
      if (currentIndex >= cardCount) currentIndex = cardCount - 1;
      
      // לולאה אינסופית - כשמגיעים לסוף, חוזרים להתחלה
      if (scrollingDown && viewportTop >= maxScroll - 5 && !feedPostsWaiting()) {
        setTimeout(jumpToStart, 30); /* מהיר יותר - 30ms במקום 150ms | HYPER CORE TECH */
      }
    }, 16); /* מהיר יותר - 16ms (~60fps) במקום 100ms | HYPER CORE TECH */
  }, { passive: true });
  
  // תמיכה במקשי חצים
  document.addEventListener('keydown', (e) => {
    if (!document.querySelector('.videos-feed')) return;
    
    const cards = getCards();
    const cardCount = cards.length;
    if (cardCount === 0) return;
    
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      if (currentIndex >= cardCount - 1 && feedPostsWaiting()) return;
      currentIndex = (currentIndex + 1) % cardCount;
      cards[currentIndex]?.scrollIntoView({ behavior: 'auto', block: 'start' });
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      currentIndex = (currentIndex - 1 + cardCount) % cardCount;
      cards[currentIndex]?.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  });
  
  // חשיפה גלובלית
  window.videoFeedNav = { getCurrentIndex: () => currentIndex, getCardCount };
}

// חלק יאללה וידאו (videos.js) – שאילת פוסטים מהרילאים (fallback ללא הפיד הראשי)
let feedReadAt = 0;
let feedWholeReadAt = 0;
const FEED_WHOLE_READ_MS = 30 * 60 * 1000;
const FEED_LATE_POSTS_SEC = 15 * 60;
window.addEventListener('online', () => { feedReadAt = 0; });

let feedRefreshTurn = 0;

/** `onlyNew`: one relay is asked, in turn, because new posts also arrive by themselves; an empty answer means nothing new. */
async function fetchRecentNotes(limit = 100, sinceOverride = undefined, untilOverride = undefined, onlyNew = false) {
  const app = window.NostrApp;
  if (!app || !app.pool || !Array.isArray(app.relayUrls) || app.relayUrls.length === 0) {
    console.warn('[videos] fetchRecentNotes: pool/relays not ready');
    return [];
  }
  const networkTag = getNetworkTag();
  const filters = [{ kinds: [1], limit, '#t': [networkTag] }];
  // until = פוסטים ישנים יותר (load-more); since = פוסטים חדשים יותר | HYPER CORE TECH
  // sinceOverride === 0 → שחזור בלי חלון 30 יום | HYPER CORE TECH
  if (untilOverride != null && Number.isFinite(Number(untilOverride))) {
    filters[0].until = Number(untilOverride);
  } else if (sinceOverride === 0) {
    // unbounded recover
  } else if (sinceOverride != null && Number.isFinite(Number(sinceOverride)) && Number(sinceOverride) > 0) {
    filters[0].since = Number(sinceOverride);
  } else {
    filters[0].since = Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 30;
  }
  // עם until – לא ליפול ל"חדשים ביותר"; בלי until – fallback בלי since | HYPER CORE TECH
  const filtersFallback = untilOverride != null
    ? [{ kinds: [1], limit, until: Number(untilOverride), '#t': [networkTag] }]
    : [{ kinds: [1], limit, '#t': [networkTag] }];
  try {
    console.log('[videos] fetchRecentNotes: using list', {
      relays: app.relayUrls.length,
      limit,
      since: filters[0].since,
      until: filters[0].until,
      fromCache: sinceOverride != null || untilOverride != null
    });
    if (typeof app.pool.list === 'function') {
      const listed = await app.pool.list(app.relayUrls, filters);
      if (Array.isArray(listed) && listed.length > 0) {
        console.log('[videos] fetchRecentNotes: list returned', listed.length);
        return listed;
      }
      const listed2 = await app.pool.list(app.relayUrls, filtersFallback);
      if (Array.isArray(listed2) && listed2.length > 0) {
        console.log('[videos] fetchRecentNotes: list (fallback) returned', listed2.length);
        return listed2;
      }
    }
    if (typeof app.pool.listMany === 'function') {
      const listed = await app.pool.listMany(app.relayUrls, filters);
      if (Array.isArray(listed) && listed.length > 0) {
        console.log('[videos] fetchRecentNotes: listMany returned', listed.length);
        return listed;
      }
      const listed2 = await app.pool.listMany(app.relayUrls, filtersFallback);
      if (Array.isArray(listed2) && listed2.length > 0) {
        console.log('[videos] fetchRecentNotes: listMany (fallback) returned', listed2.length);
        return listed2;
      }
    }
    if (typeof app.pool.querySync === 'function') {
      console.log('[videos] fetchRecentNotes: trying querySync');
      const ready = onlyNew ? App.connectedRelays?.(app.relayUrls) || [] : [];
      const res = await app.pool.querySync(ready.length ? [ready[feedRefreshTurn++ % ready.length]] : app.relayUrls, filters[0]);
      const events = Array.isArray(res) ? res : (Array.isArray(res?.events) ? res.events : []);
      if (events.length > 0) {
        console.log('[videos] fetchRecentNotes: querySync returned', events.length);
        return events;
      }
      if (onlyNew) return [];
      const res2 = await app.pool.querySync(app.relayUrls, filtersFallback[0]);
      const events2 = Array.isArray(res2) ? res2 : (Array.isArray(res2?.events) ? res2.events : []);
      if (events2.length > 0) {
        console.log('[videos] fetchRecentNotes: querySync (fallback) returned', events2.length);
        return events2;
      }
    }
    // fallback: שימוש במנוי כדי למשוך אירועים חיים ומהירים
    if (typeof app.pool.sub === 'function' || typeof app.pool.subscribeMany === 'function') {
      console.log('[videos] fetchRecentNotes: fallback sub start');
      return await new Promise((resolve) => {
        const collected = [];
        const subFilters = untilOverride != null ? filters : filtersFallback;
        const sub = typeof app.pool.sub === 'function'
          ? app.pool.sub(app.relayUrls, subFilters)
          : app.pool.subscribeMany(app.relayUrls, subFilters);
        const done = () => {
          try { sub.unsub(); } catch (_) {}
          const sorted = collected.sort((a,b) => (b.created_at||0)-(a.created_at||0));
          console.log('[videos] fetchRecentNotes: sub done', { count: sorted.length });
          resolve(sorted);
        };
        const timer = setTimeout(done, 3000);
        sub.on('event', (ev) => { collected.push(ev); });
        sub.on('eose', () => {
          clearTimeout(timer);
          done();
        });
      });
    }
  } catch (err) {
    console.warn('[videos] fetchRecentNotes failed', err);
  }
  return [];
}

// חלק יאללה וידאו (videos.js) – טעינת לייקים ותגובות לפוסטי וידאו
// חלק באצ'ים (videos.js) – פיצול שאילתות לבאצ'ים קטנים למניעת עומס על relays | HYPER CORE TECH
// חלק חלון מעורבות (videos.js) – מתזמן יחיד: רק הכרטיס הנוכחי והשכנים הקרובים נטענים מהריליים | HYPER CORE TECH
const ENGAGEMENT_NEAR = 2;           // when one of the next two posts has no numbers yet…
const ENGAGEMENT_WINDOW_AHEAD = 12;  // …the numbers of the next twelve are read together
const ENGAGEMENT_WINDOW_BEHIND = 1;
const ENGAGEMENT_BATCH_SIZE = 14;
const ENGAGEMENT_MAX_CONCURRENT_BATCHES = 2;
const ENGAGEMENT_MAX_ATTEMPTS = 3;
const ENGAGEMENT_RETRY_DELAYS_MS = [3000, 10000];
const ENGAGEMENT_POOL_WAIT_MS = 1500;
// Engagement may predate the post's own timestamp by clock skew between clients.
const ENGAGEMENT_SINCE_SKEW_SEC = 24 * 60 * 60;
const ENGAGEMENT_WINDOW_DEBOUNCE_MS = 150;
const ENGAGEMENT_RANK_SYNC_DEBOUNCE_MS = 1500;
// Engagement is enrichment: a dead or silent relay must never hold a batch open.
const ENGAGEMENT_QUERY_MAX_WAIT_MS = 4000;
const ENGAGEMENT_QUERY_HARD_TIMEOUT_MS = 6000;

const engagementHydratedIds = new Set();
const engagementInFlightIds = new Set();
// id -> { attempts, nextAt }: רק שאילתה שהושלמה מסמנת hydrated; timeout/כשל = לא ידוע
const engagementRetryState = new Map();
const engagementWaiters = new Map();
let engagementQueue = [];
let engagementActiveBatches = 0;
let engagementRetryTimer = null;
let engagementWindowTimer = null;
let engagementRankSyncTimer = null;
let engagementLastWindow = new Set();
let engagementScrollBound = false;

function boundedEngagementQuery(run, label) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ENGAGEMENT_QUERY_HARD_TIMEOUT_MS);
  });
  const query = Promise.resolve()
    .then(run)
    .then((res) => ({ ok: true, events: Array.isArray(res) ? res : (Array.isArray(res?.events) ? res.events : []) }))
    .catch((err) => {
      console.warn('[videos] engagement query failed', { label, error: String(err?.message || err).slice(0, 80) });
      return { ok: false, events: [] };
    });
  return Promise.race([query, timeout]).then((res) => {
    clearTimeout(timer);
    if (res === null) {
      console.warn('[videos] engagement query timed out', { label, ms: ENGAGEMENT_QUERY_HARD_TIMEOUT_MS });
      return { ok: false, events: [] };
    }
    return res;
  });
}

function findVideoForEngagement(id) {
  const lists = [state.videos, state.ownPostsVideos, state.liveTvVideos];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    const found = list.find((v) => v && v.id === id);
    if (found) return found;
  }
  return null;
}

// בסיס היסטורי מזמן יצירת הפוסט — בלי חיתוך קבוע של 30 יום
function getEngagementBatchSince(ids) {
  let oldest = Infinity;
  for (const id of ids) {
    const createdAt = getVideoCreatedAt(findVideoForEngagement(id));
    if (!createdAt) return undefined;
    if (createdAt < oldest) oldest = createdAt;
  }
  return Number.isFinite(oldest) ? Math.max(0, oldest - ENGAGEMENT_SINCE_SKEW_SEC) : undefined;
}

function registerEngagementEvents(app, events) {
  let sharesSeen = false;
  events.forEach((event) => {
    if (event.kind === 7 && typeof app.registerLike === 'function') {
      app.registerLike(event);
      return;
    }
    if (event.kind === 6 && typeof app.registerShare === 'function') {
      app.registerShare(event);
      sharesSeen = true;
      return;
    }
    if (event.kind !== 1 || !Array.isArray(event.tags)) {
      return;
    }
    const parentTag = event.tags.find((tag) => Array.isArray(tag) && tag[0] === 'e' && tag[1]);
    if (!parentTag) {
      return;
    }
    registerVideoCommentRecord(app, event, parentTag[1]);
  });
  return sharesSeen;
}

function refreshEngagementCounters(id) {
  updateVideoLikeButton(id);
  updateVideoCommentButton(id);
  updateVideoShareButton(id);
}

// שיתוף משנה דירוג — סידור מאוחד אחד במקום סידור אחרי כל באץ'
function scheduleEngagementRankSync() {
  if (engagementRankSyncTimer) return;
  engagementRankSyncTimer = setTimeout(() => {
    engagementRankSyncTimer = null;
    try {
      if (Array.isArray(state.videos) && state.videos.length) {
        state.videos = sortVideosByCreatedAtDesc(state.videos);
        if (bootGate.released && state.firstCardRendered) {
          syncFeedDomOrder(getDisplayVideos());
        }
      }
    } catch (_) {}
  }, ENGAGEMENT_RANK_SYNC_DEBOUNCE_MS);
}

// returns 'ok' | 'failed' | 'unavailable'
async function queryEngagementBatch(batch) {
  const app = window.NostrApp;
  if (!app || !app.pool || !Array.isArray(app.relayUrls) || app.relayUrls.length === 0) {
    return 'unavailable';
  }
  const since = getEngagementBatchSince(batch);
  const withSince = (filter) => (since ? { ...filter, since } : filter);
  const likesFilter = withSince({ kinds: [7], '#e': batch });
  const sharesFilter = withSince({ kinds: [6], '#e': batch });
  const commentsFilter = withSince({ kinds: [1], '#e': batch });

  let results = [];
  if (typeof app.pool.list === 'function') {
    results = [await boundedEngagementQuery(
      () => app.pool.list(app.relayUrls, [likesFilter, sharesFilter, commentsFilter]),
      'list'
    )];
  } else if (typeof app.pool.subscribeManyEose === 'function') {
    results = [await boundedEngagementQuery(() => new Promise((resolve) => {
      const found = [];
      app.pool.subscribeManyEose(app.relayUrls, [likesFilter, sharesFilter, commentsFilter], {
        maxWait: ENGAGEMENT_QUERY_MAX_WAIT_MS,
        onevent: (event) => found.push(event),
        onclose: () => resolve(found),
      });
    }), 'likes, shares and comments')];
  } else if (typeof app.pool.querySync === 'function') {
    const opts = { maxWait: ENGAGEMENT_QUERY_MAX_WAIT_MS };
    results = await Promise.all([
      boundedEngagementQuery(() => app.pool.querySync(app.relayUrls, likesFilter, opts), 'likes'),
      boundedEngagementQuery(() => app.pool.querySync(app.relayUrls, sharesFilter, opts), 'shares'),
      boundedEngagementQuery(() => app.pool.querySync(app.relayUrls, commentsFilter, opts), 'comments'),
    ]);
  } else {
    return 'unavailable';
  }

  const events = results.flatMap((r) => r.events);
  let sharesSeen = false;
  try {
    sharesSeen = registerEngagementEvents(app, events);
  } catch (err) {
    console.warn('[videos] Failed to register engagement batch:', err);
  }
  batch.forEach(refreshEngagementCounters);
  if (sharesSeen) scheduleEngagementRankSync();
  return results.every((r) => r.ok) ? 'ok' : 'failed';
}

function resolveEngagementWaiters(id) {
  const waiters = engagementWaiters.get(id);
  if (!waiters) return;
  engagementWaiters.delete(id);
  waiters.forEach((resolve) => resolve());
}

function scheduleEngagementRetryTimer() {
  if (engagementRetryTimer) {
    clearTimeout(engagementRetryTimer);
    engagementRetryTimer = null;
  }
  let nextAt = Infinity;
  engagementRetryState.forEach((entry) => {
    if (entry.attempts < ENGAGEMENT_MAX_ATTEMPTS && entry.nextAt < nextAt) nextAt = entry.nextAt;
  });
  if (!Number.isFinite(nextAt)) return;
  engagementRetryTimer = setTimeout(() => {
    engagementRetryTimer = null;
    scheduleEngagementWindow();
  }, Math.max(0, nextAt - Date.now()));
}

async function runEngagementBatch(batch) {
  let outcome = 'failed';
  try {
    outcome = await queryEngagementBatch(batch);
  } catch (err) {
    console.warn('[videos] engagement batch failed', err);
  }
  const now = Date.now();
  batch.forEach((id) => {
    engagementInFlightIds.delete(id);
    if (outcome === 'ok') {
      engagementHydratedIds.add(id);
      engagementRetryState.delete(id);
    } else {
      const entry = engagementRetryState.get(id) || { attempts: 0, nextAt: 0 };
      if (outcome === 'unavailable') {
        entry.nextAt = now + ENGAGEMENT_POOL_WAIT_MS;
      } else {
        entry.attempts += 1;
        entry.nextAt = now + (ENGAGEMENT_RETRY_DELAYS_MS[entry.attempts - 1] || ENGAGEMENT_RETRY_DELAYS_MS[ENGAGEMENT_RETRY_DELAYS_MS.length - 1]);
      }
      engagementRetryState.set(id, entry);
    }
    resolveEngagementWaiters(id);
  });
  if (outcome !== 'ok') scheduleEngagementRetryTimer();
}

function pumpEngagementQueue() {
  while (engagementActiveBatches < ENGAGEMENT_MAX_CONCURRENT_BATCHES && engagementQueue.length) {
    const batch = [];
    while (batch.length < ENGAGEMENT_BATCH_SIZE && engagementQueue.length) {
      const id = engagementQueue.shift();
      if (engagementHydratedIds.has(id) || engagementInFlightIds.has(id) || batch.includes(id)) continue;
      batch.push(id);
    }
    if (!batch.length) break;
    batch.forEach((id) => engagementInFlightIds.add(id));
    engagementActiveBatches += 1;
    runEngagementBatch(batch).finally(() => {
      engagementActiveBatches -= 1;
      pumpEngagementQueue();
    });
  }
}

function isEngagementRequestable(id, now) {
  if (!id || engagementHydratedIds.has(id) || engagementInFlightIds.has(id)) return false;
  const retry = engagementRetryState.get(id);
  if (retry && (retry.attempts >= ENGAGEMENT_MAX_ATTEMPTS || retry.nextAt > now)) return false;
  return true;
}

// בקשה ממוקדת לרשימת פוסטים קטנה (חלון/בוט) — מחזירה הבטחה שנפתרת אחרי ניסיון אחד לכל מזהה
function requestEngagementHydration(ids) {
  const now = Date.now();
  const wanted = (Array.isArray(ids) ? ids : []).filter((id) => isEngagementRequestable(id, now));
  const pending = [];
  (Array.isArray(ids) ? ids : []).forEach((id) => {
    if (engagementHydratedIds.has(id) || !(wanted.includes(id) || engagementInFlightIds.has(id))) return;
    pending.push(new Promise((resolve) => {
      const list = engagementWaiters.get(id) || [];
      list.push(resolve);
      engagementWaiters.set(id, list);
    }));
  });
  if (wanted.length) {
    engagementQueue = wanted.concat(engagementQueue.filter((id) => !wanted.includes(id)));
    pumpEngagementQueue();
  }
  return Promise.all(pending).then(() => undefined);
}

function getEngagementWindowIds() {
  const display = getDisplayVideos();
  if (!Array.isArray(display) || !display.length) return [];
  let index = 0;
  try {
    const centered = getCenteredFeedCard(document.querySelector('.videos-feed__viewport'));
    const centeredId = centered?.getAttribute?.('data-event-id');
    if (centeredId) {
      const found = display.findIndex((v) => v && v.id === centeredId);
      if (found > -1) index = found;
    }
  } catch (_) {}
  const ids = [];
  const add = (video) => {
    if (video?.id && !ids.includes(video.id)) ids.push(video.id);
  };
  add(display[index]);
  for (let k = 1; k <= ENGAGEMENT_NEAR; k += 1) add(display[index + k]);
  for (let k = 1; k <= ENGAGEMENT_WINDOW_BEHIND; k += 1) add(display[index - k]);
  const now = Date.now();
  if (!ids.some((id) => isEngagementRequestable(id, now))) return ids;
  for (let k = ENGAGEMENT_NEAR + 1; k <= ENGAGEMENT_WINDOW_AHEAD; k += 1) add(display[index + k]);
  return ids;
}

function bindEngagementWindowTracking() {
  if (engagementScrollBound) return;
  const viewport = document.querySelector('.videos-feed__viewport');
  if (!viewport) return;
  engagementScrollBound = true;
  viewport.addEventListener('scroll', () => scheduleEngagementWindowSoon(), { passive: true });
}

function scheduleEngagementWindow() {
  bindEngagementWindowTracking();
  noteCurrentPost();
  const windowIds = getEngagementWindowIds();
  const nextWindow = new Set(windowIds);
  // כניסה מחודשת לחלון = סשן צפייה חדש: מאפסים מונה ניסיונות שנכשלו
  windowIds.forEach((id) => {
    if (engagementLastWindow.has(id)) return;
    const retry = engagementRetryState.get(id);
    if (retry && retry.attempts >= ENGAGEMENT_MAX_ATTEMPTS) engagementRetryState.delete(id);
  });
  engagementLastWindow = nextWindow;
  // פוסטים שיצאו מהחלון ועוד לא נשלחו — לא נטענים עד שיתקרבו שוב
  engagementQueue = engagementQueue.filter((id) => nextWindow.has(id) || engagementWaiters.has(id));
  return requestEngagementHydration(windowIds);
}

function scheduleEngagementWindowSoon() {
  if (engagementWindowTimer) return;
  engagementWindowTimer = setTimeout(() => {
    engagementWindowTimer = null;
    scheduleEngagementWindow();
  }, ENGAGEMENT_WINDOW_DEBOUNCE_MS);
}

// מונים מהמפות מיד עם mount — לפני כל הנחה שאין מעורבות
function onFeedCardMountedForEngagement(card) {
  const id = card?.getAttribute?.('data-event-id');
  if (id) refreshEngagementCounters(id);
  scheduleEngagementWindowSoon();
}

// חלק יאללה וידאו (videos.js) – רישום אירועים למפות המשותפות כדי לאפשר התרעות מלאות | HYPER CORE TECH
function registerVideoSourceEvent(event) {
  if (!event || !event.id) return;
  const app = window.NostrApp;
  if (!app) return;
  if (app.deletedEventIds instanceof Set && app.deletedEventIds.has(event.id)) {
    try { console.log('[DELETE-LIFECYCLE] FILTER_BLOCK', { id: event.id, source: 'registerVideoSourceEvent' }); } catch (_) {}
    return;
  }

  if (!(app.eventAuthorById instanceof Map)) {
    app.eventAuthorById = new Map();
  }
  if (!(app.postsById instanceof Map)) {
    app.postsById = new Map();
  }

  const normalizedPubkey = typeof event.pubkey === 'string' ? event.pubkey.toLowerCase() : '';
  if (normalizedPubkey) {
    app.eventAuthorById.set(event.id, normalizedPubkey);
  }
  app.postsById.set(event.id, event);
  if (typeof app.retryModerationForTarget === 'function') app.retryModerationForTarget(event.id);

  if (typeof app.processPendingNotifications === 'function') {
    try {
      app.processPendingNotifications(event.id);
    } catch (err) {
      console.warn('[videos] processPendingNotifications failed', err);
    }
  }
}

// חלק יאללה וידאו (videos.js) – רישום לייקים/תגובות להשלמת ספירות UI | HYPER CORE TECH
function registerVideoEngagementEvent(event) {
  if (!event || !event.kind) return;
  const app = window.NostrApp;
  if (!app) return;

  if (event.kind === 7 && typeof app.registerLike === 'function') {
    app.registerLike(event);
    return;
  }

  if (event.kind !== 1) {
    return;
  }

  const parentTag = Array.isArray(event.tags) ? event.tags.find((tag) => Array.isArray(tag) && tag[0] === 'e' && tag[1]) : null;
  if (!parentTag) {
    return;
  }

  registerVideoCommentRecord(app, event, parentTag[1]);
}

// חלק יאללה וידאו (videos.js) – רישום תגובה למבני הנתונים המשותפים והפעלת ההתרעות | HYPER CORE TECH
function registerVideoCommentRecord(app, event, parentId) {
  if (!app || !event || !parentId) {
    return;
  }

  if (app.deletedEventIds instanceof Set && event.id && app.deletedEventIds.has(event.id)) {
    return;
  }

  if (typeof app.registerComment === 'function') {
    try {
      app.registerComment(event, parentId);
      // registerComment מעדכן פיד בית בלבד — חובה לרענן בועת הווידאו | HYPER CORE TECH
      try {
        updateVideoCommentButton(parentId);
      } catch (err) {
        console.warn('[videos] updateVideoCommentButton failed', err);
      }
      return;
    } catch (err) {
      console.warn('[videos] app.registerComment failed, falling back to local handler', err);
    }
  }

  if (!(app.commentsByParent instanceof Map)) {
    app.commentsByParent = new Map();
  }

  if (!app.commentsByParent.has(parentId)) {
    app.commentsByParent.set(parentId, new Map());
  } else if (Array.isArray(app.commentsByParent.get(parentId))) {
    const legacyList = app.commentsByParent.get(parentId);
    const normalizedMap = new Map();
    legacyList.forEach((legacyEvent) => {
      if (legacyEvent?.id) {
        normalizedMap.set(legacyEvent.id, legacyEvent);
      }
    });
    app.commentsByParent.set(parentId, normalizedMap);
  }

  const commentMap = app.commentsByParent.get(parentId);
  if (!(commentMap instanceof Map)) {
    return;
  }

  if (event.id) {
    commentMap.set(event.id, event);
  }

  if (!(app.eventAuthorById instanceof Map)) {
    app.eventAuthorById = new Map();
  }
  if (event?.id && typeof event?.pubkey === 'string') {
    app.eventAuthorById.set(event.id, event.pubkey.toLowerCase());
  }

  if (typeof app.updateCommentsForParent === 'function') {
    try {
      app.updateCommentsForParent(parentId);
    } catch (err) {
      console.warn('[videos] updateCommentsForParent failed', err);
    }
  }

  // עדכון כפתור התגובות בדף הווידאו
  try {
    updateVideoCommentButton(parentId);
  } catch (err) {
    console.warn('[videos] updateVideoCommentButton failed', err);
  }

  if (typeof app.handleNotificationForComment === 'function') {
    try {
      app.handleNotificationForComment(event, parentId);
    } catch (err) {
      console.warn('[videos] handleNotificationForComment failed', err);
    }
  }
}

// חלק יאללה וידאו (videos.js) – טעינת סרטונים מהפיד
async function loadVideos() {
  // שיחות משהות רק תור וידאו — מיזוג פוסטים ממשיך ברקע | HYPER CORE TECH
  if (feedDownloadsPaused) {
    console.log('[videos] loadVideos deferred — upload in progress');
    return;
  }

  // הצגת אנימציית טעינה רק אם אין תוכן מהמטמון
  if (!state.firstCardRendered && !window.NostrApp?.FeedEmpty?.isShown()) {
    showLoadingAnimation();
  }
  
  const currentApp = window.NostrApp;
  let sourceEvents = [];
  const networkTag = getNetworkTag();
  
  // קבלת מידע על המטמון לסינון פוסטים קיימים והורדת רק החדשים
  const cacheInfo = getCacheInfo();
  const cachedIds = cacheInfo?.cachedIds || new Set();
  const newestCachedTime = cacheInfo?.newestPostTime || 0;
  // מה שכבר מוצג בפיד — לא רק מה שנשמר בדיסק | HYPER CORE TECH
  const displayedIds = new Set((state.videos || []).map((v) => v?.id).filter(Boolean));
  let newestDisplayedTime = 0;
  ownGroupVideos().forEach((v) => {
    const ts = getVideoCreatedAt(v) || 0;
    if (ts > newestDisplayedTime) newestDisplayedTime = ts;
  });
  // דילוג רק על מה שמוצג בפועל — לא על IDs "רפאים" בדיסק אחרי סינון | HYPER CORE TECH
  const skipIds = displayedIds;
  // פיד דל / מחורר — מושכים בלי since ובלי תקרת 50 | HYPER CORE TECH
  const recoverMode = ownGroupVideos().length < FEED_HEALTHY_MIN;
  // Once the whole list was read, only what is new since the last look (with room for late posts) is asked for.
  const wholeListRead = feedReadAt > 0 && Date.now() - feedWholeReadAt < FEED_WHOLE_READ_MS;
  const readStartedAt = Date.now();
  const sinceMergeTime = wholeListRead
    ? Math.floor(feedReadAt / 1000) - FEED_LATE_POSTS_SEC
    : recoverMode
      ? 0
      : Math.max(newestCachedTime || 0, newestDisplayedTime || 0);
  const fetchLimit = recoverMode ? RECOVER_FETCH_LIMIT : INITIAL_LOAD_LIMIT;
  
  setLoadingProgress(10);
  setLoadingStatus('בודק מטמון מקומי...');
  
  console.log('[videos] loadVideos: cache info', { 
    cachedCount: cachedIds.size,
    displayedCount: displayedIds.size,
    skipCount: skipIds.size,
    recoverMode,
    fetchLimit,
    newestPostTime: newestCachedTime ? new Date(newestCachedTime * 1000).toLocaleString() : 'none',
    newestDisplayed: newestDisplayedTime ? new Date(newestDisplayedTime * 1000).toLocaleString() : 'none',
  });

  setLoadingProgress(20);
  setLoadingStatus('מתחבר לשרתים...');

  if (currentApp && currentApp.postsById && currentApp.postsById.size > 0) {
    const fromApp = Array.from(currentApp.postsById.values());
    // פוסטים שעדיין לא מוצגים בפיד (גם אם חסרים מקאש הדיסק אחרי So-Call) | HYPER CORE TECH
    const newFromApp = fromApp.filter((ev) => {
      if (!ev || !ev.id) return false;
      if (skipIds.has(ev.id)) return false;
      if (currentApp.deletedEventIds instanceof Set && currentApp.deletedEventIds.has(ev.id)) return false;
      return true;
    });
    const filtered = filterEventsByNetwork(newFromApp, networkTag);
    // מיון לפי תאריך (חדש ראשון) והגבלה למספר הפוסטים הראשוני
    filtered.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    sourceEvents = filtered.slice(0, fetchLimit);
    console.log('[videos] loadVideos: postsById', { total: fromApp.length, new: newFromApp.length, afterFilter: filtered.length, limited: sourceEvents.length, recoverMode });
    setLoadingProgress(40);
  }

  // פיד דל: גם אם postsById כבר מלא — מושכים מהריליי בלי since (אחרת נתקעים על 50/70) | HYPER CORE TECH
  // רענון חם (תקופתי): תמיד שואלים את הריליי מ־since — postsById מכיל גם תגובות ואירועים שאינם בפיד | HYPER CORE TECH
  const warmRefresh = bootGate.released && state.firstCardRendered;
  if (!sourceEvents.length || recoverMode || warmRefresh) {
    setLoadingStatus('מוריד פוסטים מהרשת...');
    const sinceTime = recoverMode ? sinceMergeTime : (sinceMergeTime > 0 ? sinceMergeTime : undefined);
    const fetched = await fetchRecentNotes(fetchLimit, sinceTime, undefined, wholeListRead);
    if (wholeListRead || fetched?.length) {
      feedReadAt = readStartedAt;
      if (!wholeListRead) feedWholeReadAt = readStartedAt;
    }
    setLoadingProgress(40);
    const seenSrc = new Set(sourceEvents.map((ev) => ev && ev.id).filter(Boolean));
    const newFetched = (fetched || []).filter((ev) => ev && ev.id && !skipIds.has(ev.id) && !seenSrc.has(ev.id));
    const filtered = filterEventsByNetwork(newFetched, networkTag);
    filtered.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    sourceEvents = sourceEvents.concat(filtered).slice(0, fetchLimit);
    console.log('[videos] loadVideos: relays', { fetched: fetched.length || 0, new: newFetched.length, afterFilter: sourceEvents.length, since: sinceTime, recoverMode });
  }

  setLoadingProgress(50);
  setLoadingStatus('בודק עדכונים מהרשת שלך...');

  // העשרת המקור עם רשת המשתמש - רק פוסטים חדשים
  const authors = [];
  const followedAuthors = typeof currentApp?.getFollowingList === 'function'
    ? currentApp.getFollowingList()
    : [];
  if (Array.isArray(followedAuthors) && followedAuthors.length) authors.push(...followedAuthors);
  if (currentApp?.publicKey) authors.push(currentApp.publicKey);
  // The posts of followed people are part of the group's posts, which were just asked for.
  if (authors.length && !wholeListRead) {
    const sinceTime = recoverMode ? sinceMergeTime : (sinceMergeTime > 0 ? sinceMergeTime : undefined);
    const netNotes = await fetchNetworkNotes(authors.slice(0, 100), recoverMode ? RECOVER_FETCH_LIMIT : LOAD_MORE_BATCH, sinceTime);
    if (Array.isArray(netNotes) && netNotes.length) {
      // סינון פוסטים שכבר יש בתצוגה
      const newNetNotes = netNotes.filter((ev) => ev && !skipIds.has(ev.id));
      const filteredNet = filterEventsByNetwork(newNetNotes, networkTag);
      console.log('[videos] loadVideos: network authors', { fetched: netNotes.length, new: newNetNotes.length, afterFilter: filteredNet.length });
      sourceEvents = sourceEvents.concat(filteredNet);
    } else {
      console.log('[videos] loadVideos: network authors', { fetched: netNotes.length || 0, afterFilter: 0 });
    }
  }

  setLoadingProgress(60);
  setLoadingStatus('מסנן תוכן...');

  // הסרת כפילויות לפי id והגבלה סופית
  if (Array.isArray(sourceEvents) && sourceEvents.length) {
    const seen = new Set();
    sourceEvents = sourceEvents.filter(ev => { if (!ev || !ev.id) return false; if (seen.has(ev.id)) return false; seen.add(ev.id); return true; });
    // מיון לפי תאריך והגבלה למספר הפוסטים המקסימלי
    sourceEvents.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    sourceEvents = sourceEvents.slice(0, fetchLimit);
    console.log('[videos] loadVideos: final limited to', sourceEvents.length, { recoverMode });
  }

  // The hidden page of the app has no screen: it only keeps the list up to date.
  const listOnly = window.__sosBackgroundPage === true;
  if (listOnly && !sourceEvents?.length) return;

  // אם אין פוסטים חדשים ויש כבר תוכן מהמטמון - סיים
  if ((!Array.isArray(sourceEvents) || sourceEvents.length === 0) && state.videos.length > 0) {
    console.log('[videos] loadVideos: no new events, keeping cached content');
    // Coming back to a feed that is already here: new posts, likes and deletions still have to arrive by themselves.
    if (!videoRealtimeSub) setupVideoRealtimeSubscription(ownGroupVideos().slice(0, 40).map((v) => v.id), { onlyNew: true });
    // חלק לייקים (videos.js) – גם כשאין פוסטים חדשים: רק חלון הצפייה | HYPER CORE TECH
    scheduleEngagementWindow().catch(() => {});
    setLoadingProgress(100);
    setLoadingStatus('הכל מעודכן!');
    // לא סוגרים כאן אם שער ה-boot עדיין פעיל — ensureBootFeedReady יסגור | HYPER CORE TECH
    if (bootGate.released) {
      hideLoadingAnimation();
    } else {
      await ensureBootFeedReady();
    }
    maybeScheduleFeedBackfill();
    return;
  }

  if (!Array.isArray(sourceEvents) || sourceEvents.length === 0) {
    console.warn('[videos] loadVideos: no events after both sources');
    setLoadingStatus('מחפש תוכן...');
    noteEmptyFeed();
    return;
  }

  const videoEvents = [];
  const openedSourceEvents = [];
  for (let sourceIndex = 0; sourceIndex < sourceEvents.length; sourceIndex += 1) {
    const opened = await openFeedEventForVideo(sourceEvents[sourceIndex]);
    if (opened) openedSourceEvents.push(opened);
  }
  openedSourceEvents.forEach((event) => {
    if (!event || event.kind !== 1) return;
    if (currentApp?.deletedEventIds?.has(event.id)) {
      try {
        console.log('%c[DELETE_DEBUG] videos skip deleted', 'color: #FF5722; font-weight: bold', { id: event.id });
      } catch (_) {}
      return;
    }
    if (isMediaUnavailable(event.id)) return;

    const lines = String(event.content || '').split('\n');
    const mediaLinks = [];
    const textLines = [];

    lines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('http') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
        mediaLinks.push(trimmed);
      } else {
        textLines.push(trimmed);
      }
    });

    let gameUrl = mediaLinks.find(isPlayableGameLink) || null;
    let videoUrl = mediaLinks.find(isVideoLink);
    const imageUrl = mediaLinks.find(isImageLink);
    const albumInfo = collectAlbumFromEvent(event, mediaLinks);

    // תגיות media / mirror
    let mediaHash = '';
    const mediaMirrors = [];
    if (Array.isArray(event.tags)) {
      event.tags.forEach(tag => {
        if (!Array.isArray(tag)) return;
        if (tag[0] === 'media' && tag[2]) {
          const mime = String(tag[1] || '');
          const tagUrl = String(tag[2]);
          const tagHash = tag[3] || '';
          if (isPlayableGameLink(tagUrl)) {
            gameUrl = gameUrl || tagUrl;
          } else if (tagUrl === videoUrl && tagHash) {
            mediaHash = tagHash;
          }
        }
        if (tag[0] === 'mirror' && tag[1]) {
          mediaMirrors.push(tag[1]);
        }
      });
    }

    if (gameUrl) videoUrl = null;
    const hasMedia = gameUrl || videoUrl || imageUrl;

    if (hasMedia) {
      registerVideoSourceEvent(event);
      
      videoEvents.push({
        id: event.id,
        pubkey: event.pubkey,
        content: textLines.join(' '),
        youtubeId: null,
        liveUrl: null,
        gameUrl: gameUrl || null,
        gameForced: false,
        videoUrl: videoUrl || null,
        imageUrl: imageUrl || null,
        imageUrls: albumInfo.imageUrls,
        albumSeconds: albumInfo.albumSeconds,
        hash: mediaHash || (imageUrl && !videoUrl ? '' : extractMediaHashFromEvent(event)) || '',
        mirrors: mediaMirrors,
        fx: resolveFxValue(event, imageUrl),
        captions: (window.SosCaptionsFeed && typeof window.SosCaptionsFeed.parseFromEvent === 'function')
          ? window.SosCaptionsFeed.parseFromEvent(event)
          : null,
        createdAt: event.created_at || 0,
      });
    }
  });

  setLoadingProgress(70);
  setLoadingStatus('טוען פרופילים...');

  // משיכת פרופילים לכל המחברים
  const uniqueAuthors = [...new Set(videoEvents.map(v => v.pubkey))];
  if (uniqueAuthors.length > 0 && typeof currentApp?.fetchProfile === 'function') {
    // names have a fallback, so a stalled profile relay must not hold the first render
    const profilesLoaded = Promise.all(uniqueAuthors.map(pubkey => Promise.resolve(currentApp.fetchProfile(pubkey)).catch(() => null)));
    await Promise.race([profilesLoaded, new Promise((resolve) => setTimeout(resolve, 5000))]);
  }

  setLoadingProgress(80);

  // Likes/comments/shares hydrate in the background around the visible card and never gate the first render.
  if (!listOnly) scheduleEngagementWindow().catch((err) => {
    console.warn('[videos] background engagement hydration failed', err);
  });

  // רישום נתוני מעורבות למפות המטא | HYPER CORE TECH
  if (Array.isArray(sourceEvents)) {
    sourceEvents.forEach(registerVideoEngagementEvent);
  }

  // התחלת מנוי חי כדי לקבל התרעות חדשות בזמן אמת
  if (!listOnly) setupVideoRealtimeSubscription(videoEvents.map(v => v.id));

  setLoadingProgress(90);
  setLoadingStatus('מכין תצוגה...');

  // עדכון נתוני המחברים
  videoEvents.forEach((video) => {
    const profileData = currentApp?.profileCache?.get(video.pubkey) || {};
    video.authorName = profileData.name || `משתמש ${String(video.pubkey || '').slice(0, 8)}`;
    video.authorPicture = profileData.picture || '';
    video.authorInitials = profileData.initials || 'AN';
  });

  videoEvents.sort((a, b) => getVideoCreatedAt(b) - getVideoCreatedAt(a));
  console.log('[videos] loadVideos: video events found', { count: videoEvents.length });
  
  // חלק מיזוג מטמון (videos.js) – מיזוג פוסטים חדשים עם קיימים במקום החלפה מלאה | HYPER CORE TECH
  const existingById = new Map(state.videos.map(v => [v.id, v]));
  videoEvents.forEach((fresh) => {
    const existing = existingById.get(fresh.id);
    if (!existing) return;
    if (!existing.captions && fresh.captions) {
      existing.captions = fresh.captions;
      if (selectors.stream && window.SosCaptionsFeed && typeof window.SosCaptionsFeed.attach === 'function') {
        const card = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${fresh.id}"]`);
        const mediaDiv = card && card.querySelector('.videos-feed__media');
        const videoEl = mediaDiv && mediaDiv.querySelector('video');
        if (mediaDiv && videoEl) {
          window.SosCaptionsFeed.attach(mediaDiv, videoEl, fresh.captions);
        }
      }
    }
  });
  const existingIds = new Set(state.videos.map(v => v.id));
  const newVideos = videoEvents.filter(v => !existingIds.has(v.id) && !isKnownDeletedEventId(v.id, currentApp));
  
  if (newVideos.length > 0) {
    // הוספת פוסטים חדשים בתחילת הרשימה
    state.videos = [...newVideos, ...state.videos];
    // הסרת כפילויות ומיון מחדש
    const seen = new Set();
    state.videos = state.videos.filter(v => {
      if (seen.has(v.id)) return false;
      seen.add(v.id);
      return true;
    });
    state.videos.sort((a, b) => getVideoCreatedAt(b) - getVideoCreatedAt(a));
    console.log('[videos] merged new videos', { newCount: newVideos.length, totalCount: state.videos.length });
  } else if (state.videos.length === 0) {
    // אין פוסטים קיימים – השתמש בחדשים
    state.videos = videoEvents;
  }

  // חיתוך זיכרון+קאש לפני שמירה — מונע Quota וריקון ברענון | HYPER CORE TECH
  truncateFeedLength();
  
  // חלק מד טעינה חכם (videos.js) – שחרור הפיד מוקדם כשיש לפחות 5 פוסטים | HYPER CORE TECH
  const MIN_POSTS_FOR_RELEASE = 5;
  const totalPosts = state.videos.length;
  
  if (totalPosts >= MIN_POSTS_FOR_RELEASE) {
    // יש מספיק פוסטים - שחרור מיידי של הפיד
    setLoadingProgress(100);
    setLoadingStatus(`נמצאו ${totalPosts} פוסטים!`);
    console.log('[videos] Early release: enough posts ready', { count: totalPosts });
  } else if (totalPosts > 0) {
    // יש פוסטים אבל פחות מ-5 - עדכון מד לפי כמות
    const progress = Math.min(95, 60 + (totalPosts / MIN_POSTS_FOR_RELEASE) * 35);
    setLoadingProgress(progress);
    setLoadingStatus(`נמצאו ${totalPosts} פוסטים, מחפש עוד...`);
  } else {
    setLoadingProgress(95);
    setLoadingStatus('מחפש תוכן...');
  }
  
  // לא שומרים קאש ריק אחרי מיזוג כושל | HYPER CORE TECH
  if ((state.videos || []).length > 0) {
    saveFeedCache(state.videos);
  } else {
    console.warn('[videos] skip saving empty feed cache after loadVideos');
  }
  if (listOnly) return;

  // הפעלה חמה: פוסטים חדשים מחוממים ברקע ונכנסים לפיד כשהמדיה מוכנה (בלי לחיצת בית) | HYPER CORE TECH
  const warmUi = bootGate.released && state.firstCardRendered;
  if (warmUi) {
    if (newVideos.length > 0) {
      const toQueue = sortVideosByCreatedAtDesc(
        newVideos.filter((v) => v?.id && isGeneralFeedVideo(v))
      );
      const started = toQueue.filter((v) => prependNewFeedCardQuietly(v)).length;
      console.log('[videos] warm sync new posts', { eligible: toQueue.length, started });
    }
    setLoadingProgress(100);
    hideLoadingAnimation();
    maybeScheduleFeedBackfill();
    return;
  }

  console.log('[videos] loadVideos: rendering before boot gate', {
    total: (state.videos || []).length,
    display: getDisplayVideos().length,
    bootReleased: bootGate.released,
  });
  renderVideos();

  // אחרי רינדור מהרשת — מוודאים שהראשון מוכן לפני סגירת LoadNug | HYPER CORE TECH
  if (!bootGate.released) {
    await ensureBootFeedReady();
  } else {
    setLoadingProgress(100);
    hideLoadingAnimation();
  }
  maybeScheduleFeedBackfill();
}

// חלק יאללה וידאו (videos.js) – מנוי נתונים חי לפיד הווידאו לצורך לייקים/תגובות/התראות | HYPER CORE TECH
let videoRealtimeSub = null;
let videoRealtimeSubKey = '';
/** `onlyNew`: the posts are here already, so only what happens from now on is asked for and not the whole history again. */
function setupVideoRealtimeSubscription(eventIds = [], { onlyNew = !!videoRealtimeSub } = {}) {
  const app = window.NostrApp;
  if (!app || !app.pool || typeof app.pool.subscribeMany !== 'function') {
    return;
  }
  // שלב 3: לא סוגרים/פותחים מחדש אם אותו מפתח מנויים כבר פעיל | HYPER CORE TECH
  const idsKey = Array.isArray(eventIds)
    ? eventIds.filter(Boolean).slice(0, 40).sort().join(',')
    : '';
  const nextKey = `${typeof app.publicKey === 'string' ? app.publicKey.slice(0, 16) : ''}|${idsKey}`;
  if (videoRealtimeSub && videoRealtimeSubKey === nextKey) {
    return;
  }
  if (videoRealtimeSub) {
    try { videoRealtimeSub.close(); } catch (_) {}
    videoRealtimeSub = null;
  }
  const viewerKey = typeof app.publicKey === 'string' ? app.publicKey : '';
  const filters = buildVideoFeedFilters();
  if (Array.isArray(eventIds) && eventIds.length > 0) {
    filters.push({ kinds: [1], '#e': eventIds, limit: 200 });
    filters.push({ kinds: [7], '#e': eventIds, limit: 200 });
    filters.push({ kinds: [6], '#e': eventIds, limit: 200 });
  }
  if (onlyNew) {
    const since = Math.floor(Date.now() / 1000) - 10 * 60;
    filters.forEach((f) => { if (!f['#p'] && !f.since) f.since = since; });
  }

  videoRealtimeSubKey = nextKey;
  const subState = { startSec: Math.floor(Date.now() / 1000), eosed: false };
  videoRealtimeSub = app.pool.subscribeMany(app.relayUrls, filters, {
    onevent: (event) => {
      if (!event || !event.kind) return;
      if (event.kind === 1) {
        registerVideoSourceEvent(event);
        registerVideoEngagementEvent(event);
        Promise.resolve(openFeedEventForVideo(event)).then((opened) => {
          if (!opened) return;
          try { maybeInsertLiveVideoPost(opened, subState, app); } catch (err) {
            console.warn('[videos] live post insert failed', err);
          }
        }).catch((err) => {
          console.warn('[videos] live post insert failed', err);
        });
      } else if (event.kind === 5) {
        if (typeof app.registerDeletion === 'function') {
          app.registerDeletion(event);
        }
      } else if (event.kind === 39004) {
        if (typeof app.registerAdmin2faAttestation === 'function') app.registerAdmin2faAttestation(event);
      } else if (event.kind === 39002) {
        if (typeof app.registerModeration === 'function') app.registerModeration(event);
      } else if (event.kind === 7) {
        registerVideoEngagementEvent(event);
      } else if (event.kind === 6) {
        const raised = typeof app.registerShare === 'function' && app.registerShare(event);
        if (raised) scheduleEngagementRankSync();
        // השיתוף שלי ממכשיר אחר — הקפצה לראש. שיתוף של אחרים מעלה את הפוסט בסדר הפיד, בלי להזיז את מי שצופה | HYPER CORE TECH
        const ageSec = Math.floor(Date.now() / 1000) - (Number(event.created_at) || 0);
        if (raised && event.pubkey === app.publicKey && ageSec >= 0 && ageSec <= 180) {
          const eTag = Array.isArray(event.tags)
            ? event.tags.find((t) => Array.isArray(t) && t[0] === 'e' && t[1])
            : null;
          if (eTag && eTag[1]) bumpSharedVideoToTop(eTag[1], event);
        }
      } else if (event.kind === (app.FOLLOW_KIND || 40010)) {
        if (typeof app.handleNotificationForFollow === 'function') {
          app.handleNotificationForFollow(event);
        }
      } else if (event.kind === (app.DATING_LIKE_KIND || 9000)) {
        if (typeof app.handleNotificationForDatingLike === 'function') {
          app.handleNotificationForDatingLike(event);
        }
      }
    },
    oneose: () => {
      subState.eosed = true;
      if (typeof app.refreshFollowButtons === 'function') {
        app.refreshFollowButtons(selectors.stream || document);
      }
    }
  });
}

// פוסט kind 1 חי: רק אחרי EOSE, טרי, לא נראה קודם, לא תגובה, ברשת שלנו ועובר את כללי הפיד | HYPER CORE TECH
const LIVE_POST_BACKDATE_SEC = 120;
const liveSeenVideoIds = new Set();

function maybeInsertLiveVideoPost(event, subState, app) {
  if (!event?.id || event.kind !== 1 || !subState) return false;
  const firstSeen = !liveSeenVideoIds.has(event.id);
  liveSeenVideoIds.add(event.id);
  if (!subState.eosed || !firstSeen) return false;
  if ((Number(event.created_at) || 0) < subState.startSec - LIVE_POST_BACKDATE_SEC) return false;
  if (Array.isArray(state.videos) && state.videos.some((v) => v && v.id === event.id)) return false;
  if (!eventHasNetworkTag(event, getNetworkTag())) return false;
  if (app?.deletedEventIds?.has?.(event.id)) return false;
  if ((event.tags || []).some((t) => Array.isArray(t) && t[0] === 'e')) return false;
  if (typeof app?.strictVerifyNostrEvent === 'function' && !app.strictVerifyNostrEvent(event)) return false;
  const video = parseEventToVideoItem(event, app);
  if (!video || !isGeneralFeedVideo(video)) return false;
  if (isVideoDefinitelySuppressed(video) || isMediaUnavailable(video)) return false;
  console.log('[videos] live post accepted', { id: event.id.slice(0, 8) });
  upsertVideoInState(video);
  if (typeof app?.fetchProfile === 'function' && event.pubkey) {
    app.fetchProfile(event.pubkey).then((profile) => {
      if (!profile) return;
      if (profile.name) video.authorName = profile.name;
      if (profile.picture) video.authorPicture = profile.picture;
      if (profile.initials) video.authorInitials = profile.initials;
      updateCardAuthorUi(video);
    }).catch(() => {});
  }
  return true;
}

// חלק ניווט כרטיסים (videos.js) – תנועה אחת מבוקרת לכרטיס סמוך: גלגלת / מגע / חיצים / מקלדת | HYPER CORE TECH
// snap של CSS נשאר כרשת ביטחון; בזמן אנימציה/גרירה הוא מושבת inline ומוחזר רק כשהיעד מיושר בדיוק | HYPER CORE TECH
const FEED_WHEEL_THRESHOLD_PX = 40;
const FEED_WHEEL_GESTURE_GAP_MS = 160;
const FEED_TOUCH_DECIDE_PX = 6;
const FEED_TOUCH_DISTANCE_RATIO = 0.2;
const FEED_TOUCH_FLICK_PX_PER_MS = 0.3;
const FEED_SCROLL_IDLE_MS = 160;

const feedNav = {
  animating: false,
  raf: 0,
  targetCard: null,
  targetIndex: -1,
  snapDisabled: false,
  touch: null,
  lastWritten: 0,
  lastScrollAt: 0,
  pendingDomOrder: null,
  pendingTimer: null,
  onSettle: null,
};

function getFeedViewport() {
  return document.querySelector('.videos-feed__viewport');
}

function getNavigableFeedCards(viewport) {
  return Array.from(viewport.querySelectorAll('.videos-feed__card')).filter((card) => card.offsetHeight > 0);
}

function getCenteredFeedCardIndex(viewport, cards) {
  const centered = getCenteredFeedCard(viewport);
  const idx = centered ? cards.indexOf(centered) : -1;
  return idx >= 0 ? idx : 0;
}

// מיקומי snap מדויקים (snap-align: start + scroll-padding-top) — נמדדים פעם אחת בתחילת ניווט/ג'סטה | HYPER CORE TECH
function measureFeedSnapTops(viewport, cardList) {
  const padTop = parseFloat(getComputedStyle(viewport).scrollPaddingTop) || 0;
  const vpTop = viewport.getBoundingClientRect().top;
  const scrollTop = viewport.scrollTop;
  const max = viewport.scrollHeight - viewport.clientHeight;
  return cardList.map((card) => {
    if (!card) return null;
    const top = scrollTop + card.getBoundingClientRect().top - vpTop - padTop;
    return Math.round(Math.max(0, Math.min(max, top)));
  });
}

function getFeedCardSnapTop(viewport, card) {
  return measureFeedSnapTops(viewport, [card])[0];
}

function setFeedSnapDisabled(viewport, disabled) {
  if (disabled === feedNav.snapDisabled) return;
  feedNav.snapDisabled = disabled;
  viewport.style.scrollSnapType = disabled ? 'none' : '';
}

function stopFeedNavAnimation() {
  if (feedNav.raf) cancelAnimationFrame(feedNav.raf);
  feedNav.raf = 0;
  feedNav.animating = false;
}

// כתיבת scrollTop עם מעקב: שינוי חיצוני (scroll anchoring בהכנסת כרטיס מעל) מזיז את הגאומטריה השמורה | HYPER CORE TECH
function writeFeedScrollTop(viewport, value) {
  viewport.scrollTop = value;
  feedNav.lastWritten = value;
}

function readFeedExternalShift(viewport) {
  const shift = viewport.scrollTop - feedNav.lastWritten;
  return Math.abs(shift) > 1.5 ? shift : 0;
}

function finishFeedNav(viewport) {
  stopFeedNavAnimation();
  const card = feedNav.targetCard;
  if (card && card.isConnected) {
    const exact = getFeedCardSnapTop(viewport, card);
    if (Math.abs(viewport.scrollTop - exact) > 0.5) writeFeedScrollTop(viewport, exact);
  }
  setFeedSnapDisabled(viewport, false);
  feedNav.lastScrollAt = performance.now();
  if (typeof feedNav.onSettle === 'function') {
    try { feedNav.onSettle(); } catch (_) {}
  }
  scheduleFeedDomOrderFlush();
}

// משך קצר בסגנון TikTok/Shorts: כרטיס מלא ~200ms, מקלדת ~180ms, חזרה קצרה 100–150ms | HYPER CORE TECH
function getFeedNavDuration(distance, options = {}) {
  if (options.releaseVelocity > 0.05 && options.advancing) {
    return Math.max(120, Math.min(180, (2 * distance) / options.releaseVelocity));
  }
  if (options.returning) return Math.max(100, Math.min(150, 100 + distance * 0.13));
  if (options.keyboard) return Math.max(90, Math.min(180, 90 + distance * 0.11));
  return Math.max(100, Math.min(220, 100 + distance * 0.13));
}

// אנימציה אחת (ease-out quad) — start/target מחושבים פעם אחת; בכל פריים רק חשבון + כתיבת scrollTop | HYPER CORE TECH
function animateFeedScroll(viewport, card, targetTop, durationOptions = {}) {
  stopFeedNavAnimation();
  feedNav.targetCard = card;
  let from = viewport.scrollTop;
  let to = targetTop;
  feedNav.lastWritten = from;
  if (Math.abs(to - from) < 1) {
    finishFeedNav(viewport);
    return;
  }
  setFeedSnapDisabled(viewport, true);
  feedNav.animating = true;
  const duration = getFeedNavDuration(Math.abs(to - from), durationOptions);
  // ראש פריים אחד: התזוזה הראשונה נכתבת כבר באירוע הקלט ונצבעת בפריים הקרוב | HYPER CORE TECH
  const t0 = performance.now() - 16;
  const step = () => {
    const now = performance.now();
    const shift = readFeedExternalShift(viewport);
    if (shift) {
      from += shift;
      to += shift;
    }
    const p = Math.min(1, Math.max(0, (now - t0) / duration));
    const eased = p * (2 - p);
    writeFeedScrollTop(viewport, from + (to - from) * eased);
    if (p < 1) feedNav.raf = requestAnimationFrame(step);
    else finishFeedNav(viewport);
  };
  step();
}

// הפונקציה הקנונית: direction = 1 הבא, -1 הקודם, 0 התיישבות על הכרטיס הנוכחי | HYPER CORE TECH
function navigateFeedCard(direction, options = {}) {
  const viewport = getFeedViewport();
  if (!viewport) return false;
  const cards = getNavigableFeedCards(viewport);
  if (!cards.length) return false;

  let fromIndex = -1;
  if (feedNav.animating) {
    if (!options.retarget) return false;
    fromIndex = feedNav.targetCard ? cards.indexOf(feedNav.targetCard) : -1;
  }
  if (fromIndex < 0) fromIndex = getCenteredFeedCardIndex(viewport, cards);

  const step = direction > 0 ? 1 : (direction < 0 ? -1 : 0);
  const targetIndex = Math.max(0, Math.min(cards.length - 1, fromIndex + step));
  if (targetIndex !== fromIndex) {
    try { closeCommentsPanel(); } catch (_) {}
  }
  feedNav.targetIndex = targetIndex;
  const target = cards[targetIndex];
  animateFeedScroll(viewport, target, getFeedCardSnapTop(viewport, target), { keyboard: !!options.keyboard });
  return targetIndex !== fromIndex;
}

function isFeedMotionActive() {
  if (feedNav.animating || feedNav.touch) return true;
  return performance.now() - feedNav.lastScrollAt < FEED_SCROLL_IDLE_MS;
}

function deferFeedDomOrder(sourceVideos) {
  feedNav.pendingDomOrder = sourceVideos;
  scheduleFeedDomOrderFlush();
}

function scheduleFeedDomOrderFlush() {
  if (!feedNav.pendingDomOrder || feedNav.pendingTimer) return;
  feedNav.pendingTimer = setTimeout(() => {
    feedNav.pendingTimer = null;
    flushFeedDomOrder();
  }, FEED_SCROLL_IDLE_MS);
}

function flushFeedDomOrder() {
  const pending = feedNav.pendingDomOrder;
  if (!pending) return;
  if (isFeedMotionActive()) {
    scheduleFeedDomOrderFlush();
    return;
  }
  feedNav.pendingDomOrder = null;
  try {
    insertFeedCardPreservingAnchor(() => applyFeedDomOrder(pending));
  } catch (_) {}
}

// אלמנט פנימי שיכול לגלול בכיוון — משאירים לו את הגלילה (למשל טקסט ארוך בכרטיס) | HYPER CORE TECH
function findInnerFeedScroller(target, viewport, dy) {
  let el = target instanceof Element ? target : target?.parentElement;
  for (; el && el !== viewport; el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
      if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return el;
    }
  }
  return null;
}

// דיאלוגים סטטיים מסומנים aria-modal גם כשהם מוסתרים — בודקים נראות בפועל | HYPER CORE TECH
function isFeedModalDialogVisible() {
  return Array.from(document.querySelectorAll('[aria-modal="true"]')).some((el) => {
    if (el.closest('[aria-hidden="true"]')) return false;
    const rects = el.getClientRects();
    if (!rects.length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  });
}

function setupFeedCardNavigation() {
  const viewport = getFeedViewport();
  if (!viewport || viewport.dataset.feedNavBound === '1') return;
  viewport.dataset.feedNavBound = '1';

  viewport.addEventListener('scroll', () => {
    feedNav.lastScrollAt = performance.now();
  }, { passive: true });
  if ('onscrollend' in viewport) {
    viewport.addEventListener('scrollend', () => {
      feedNav.lastScrollAt = 0;
      scheduleFeedDomOrderFlush();
    });
  }

  // גלגלת / trackpad: צבירה עד סף → כרטיס אחד; שאר הג'סטה (כולל אינרציה) נבלעת | HYPER CORE TECH
  const wheel = { acc: 0, lastAt: 0, lastAbs: 0, dir: 0, locked: false };
  viewport.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.defaultPrevented || window._hfBlockScroll) return;
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= viewport.clientHeight;
    if (!dy || Math.abs(e.deltaX) > Math.abs(dy)) return;
    if (findInnerFeedScroller(e.target, viewport, dy)) return;
    e.preventDefault();

    const now = e.timeStamp;
    const absDy = Math.abs(dy);
    const dir = Math.sign(dy);
    const newGesture = now - wheel.lastAt > FEED_WHEEL_GESTURE_GAP_MS
      || dir !== wheel.dir
      || (absDy >= 30 && absDy > wheel.lastAbs * 2.2);
    wheel.lastAt = now;
    wheel.lastAbs = absDy;
    wheel.dir = dir;
    if (newGesture && !feedNav.animating) {
      wheel.locked = false;
      wheel.acc = 0;
    }
    if (wheel.locked) return;
    wheel.acc += dy;
    if (Math.abs(wheel.acc) >= FEED_WHEEL_THRESHOLD_PX) {
      wheel.locked = true;
      wheel.acc = 0;
      navigateFeedCard(dir);
    }
  }, { passive: false });

  // מגע: בקר אחד על ה-viewport — הכרטיס עוקב אחרי האצבע, ובשחרור נחיתה אחת | HYPER CORE TECH
  const endTouch = (cancelled, endTime = 0) => {
    const touch = feedNav.touch;
    feedNav.touch = null;
    if (!touch || touch.mode !== 'nav') {
      scheduleFeedDomOrderFlush();
      return;
    }
    const moved = feedNav.lastWritten - touch.tops[1];
    const samples = touch.samples;
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (let i = samples.length - 1; i >= 0; i -= 1) {
      if (last.t - samples[i].t > 100) break;
      first = samples[i];
    }
    const dt = last.t - first.t;
    const heldBeforeRelease = endTime && endTime - last.t > 100;
    const velocity = dt > 0 && !heldBeforeRelease ? (first.y - last.y) / dt : 0;
    let dir = 0;
    if (!cancelled) {
      if (Math.abs(moved) > touch.cardHeight * FEED_TOUCH_DISTANCE_RATIO) dir = Math.sign(moved);
      else if (Math.abs(velocity) > FEED_TOUCH_FLICK_PX_PER_MS && Math.abs(moved) > 12) dir = Math.sign(velocity);
      if (dir && Math.abs(velocity) > FEED_TOUCH_FLICK_PX_PER_MS && Math.sign(velocity) === -dir) dir = 0;
    }
    let slot = 1 + dir;
    if (touch.tops[slot] == null) slot = 1;
    const card = touch.neighbors[slot];
    if (slot !== 1) {
      try { closeCommentsPanel(); } catch (_) {}
    }
    const towardTarget = Math.sign(touch.tops[slot] - feedNav.lastWritten);
    animateFeedScroll(viewport, card, touch.tops[slot], {
      advancing: slot !== 1,
      returning: slot === 1,
      releaseVelocity: Math.max(0, velocity * towardTarget),
    });
  };

  viewport.addEventListener('touchstart', (e) => {
    if (window._hfBlockScroll) return;
    if (e.touches.length !== 1) {
      if (feedNav.touch) endTouch(true);
      return;
    }
    const t = e.touches[0];
    feedNav.touch = {
      x0: t.clientX,
      y0: t.clientY,
      target: e.target,
      mode: null,
      startTop: 0,
      neighbors: null,
      tops: null,
      cardHeight: 0,
      samples: [{ y: t.clientY, t: e.timeStamp }],
    };
  }, { passive: true });

  viewport.addEventListener('touchmove', (e) => {
    const touch = feedNav.touch;
    if (!touch || touch.mode === 'native') return;
    if (e.touches.length !== 1) {
      endTouch(true);
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - touch.x0;
    const dy = touch.y0 - t.clientY;
    if (!touch.mode) {
      if (Math.abs(dx) < FEED_TOUCH_DECIDE_PX && Math.abs(dy) < FEED_TOUCH_DECIDE_PX) return;
      if (Math.abs(dx) > Math.abs(dy) || !e.cancelable || findInnerFeedScroller(touch.target, viewport, dy)) {
        touch.mode = 'native';
        return;
      }
      touch.mode = 'nav';
      const cards = getNavigableFeedCards(viewport);
      if (!cards.length) {
        touch.mode = 'native';
        return;
      }
      const fromIndex = feedNav.animating && feedNav.targetCard && cards.includes(feedNav.targetCard)
        ? cards.indexOf(feedNav.targetCard)
        : getCenteredFeedCardIndex(viewport, cards);
      stopFeedNavAnimation();
      setFeedSnapDisabled(viewport, true);
      touch.neighbors = [cards[fromIndex - 1] || null, cards[fromIndex], cards[fromIndex + 1] || null];
      touch.tops = measureFeedSnapTops(viewport, touch.neighbors);
      touch.cardHeight = cards[fromIndex].offsetHeight || viewport.clientHeight;
      touch.startTop = viewport.scrollTop;
      feedNav.lastWritten = touch.startTop;
    }
    if (e.cancelable) e.preventDefault();
    touch.samples.push({ y: t.clientY, t: e.timeStamp });
    if (touch.samples.length > 12) touch.samples.shift();
    const shift = readFeedExternalShift(viewport);
    if (shift) {
      touch.startTop += shift;
      touch.tops = touch.tops.map((top) => (top == null ? null : top + shift));
    }
    const [prevTop, curTop, nextTop] = touch.tops;
    const minTop = prevTop == null ? curTop : prevTop;
    const maxTop = nextTop == null ? curTop : nextTop;
    const desired = touch.startTop + (touch.y0 - t.clientY);
    writeFeedScrollTop(viewport, Math.max(minTop, Math.min(maxTop, desired)));
  }, { passive: false });

  viewport.addEventListener('touchend', (e) => endTouch(false, e.timeStamp), { passive: true });
  viewport.addEventListener('touchcancel', () => endTouch(true), { passive: true });

  // מקלדת: ArrowDown/J הבא, ArrowUp/K הקודם — רק כשהפוקוס בפיד ואין חלון פתוח | HYPER CORE TECH
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || window._hfBlockScroll) return;
    const key = e.key;
    let dir = 0;
    if (key === 'ArrowDown' || key === 'j' || key === 'J') dir = 1;
    else if (key === 'ArrowUp' || key === 'k' || key === 'K') dir = -1;
    if (!dir) return;
    const vp = getFeedViewport();
    if (!vp || !vp.isConnected) return;
    const target = e.target;
    const inFeed = target === document.body
      || target === document.documentElement
      || (target instanceof Node && vp.contains(target))
      || (target instanceof Element && target.closest('.videos-nav-arrows'));
    if (!inFeed) return;
    if (target instanceof Element && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return;
    if (document.body.classList.contains('videos-share-sheet-open') || isFeedModalDialogVisible()) return;
    e.preventDefault();
    navigateFeedCard(dir, { retarget: true, keyboard: true });
  });
}

// חלק נגן דסקטופ בסגנון טיקטוק + גלילה אוטומטית (videos.js) | HYPER CORE TECH
const DESKTOP_AUTOSCROLL_KEY = 'sos_desktop_autoscroll_v1';
const DESKTOP_RATE_KEY = 'sos_desktop_playback_rate_v1';
const DESKTOP_RATES = [1, 1.25, 1.5, 2, 0.5];

function isDesktopAutoScrollEnabled() {
  try { return localStorage.getItem(DESKTOP_AUTOSCROLL_KEY) === '1'; } catch (_) { return false; }
}

function setDesktopAutoScrollEnabled(enabled) {
  const next = !!enabled;
  try { localStorage.setItem(DESKTOP_AUTOSCROLL_KEY, next ? '1' : '0'); } catch (_) {}
  window.dispatchEvent(new CustomEvent('sos-autoscroll-change', { detail: { enabled: next } }));
}

function getDesktopPlaybackRate() {
  try {
    const val = parseFloat(localStorage.getItem(DESKTOP_RATE_KEY) || '1');
    return DESKTOP_RATES.includes(val) ? val : 1;
  } catch (_) {
    return 1;
  }
}

function setDesktopPlaybackRate(rate) {
  const next = DESKTOP_RATES.includes(rate) ? rate : 1;
  try { localStorage.setItem(DESKTOP_RATE_KEY, String(next)); } catch (_) {}
  window.dispatchEvent(new CustomEvent('sos-playback-rate-change', { detail: { rate: next } }));
}

function formatPlayerTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function attachDesktopPlayerControls(mediaDiv, videoEl) {
  if (!mediaDiv || !videoEl || mediaDiv.querySelector('.sos-desktop-player')) return;

  const bar = document.createElement('div');
  bar.className = 'sos-desktop-player';
  bar.innerHTML = `
    <div class="sos-desktop-player__scrub" role="slider" aria-label="התקדמות סרטון" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
      <div class="sos-desktop-player__track">
        <div class="sos-desktop-player__fill"></div>
        <div class="sos-desktop-player__thumb"></div>
      </div>
    </div>
    <div class="sos-desktop-player__row">
      <div class="sos-desktop-player__group sos-desktop-player__group--start">
        <button type="button" class="sos-desktop-player__btn sos-desktop-player__play" aria-label="הפעל או השהה">
          <i class="fa-solid fa-pause" aria-hidden="true"></i>
        </button>
        <span class="sos-desktop-player__time" dir="ltr">00:00 / 00:00</span>
      </div>
      <div class="sos-desktop-player__group sos-desktop-player__group--end">
        <button type="button" class="sos-desktop-player__autoscroll" role="switch" aria-checked="false" title="גלילה אוטומטית לפוסט הבא בסיום">
          <span class="sos-desktop-player__autoscroll-label">גלילה אוטומטית</span>
          <span class="sos-desktop-player__switch" aria-hidden="true"><span class="sos-desktop-player__switch-knob"></span></span>
        </button>
        <button type="button" class="sos-desktop-player__btn sos-desktop-player__speed" aria-label="מהירות ניגון">1.0x</button>
        <button type="button" class="sos-desktop-player__btn sos-desktop-player__mute" aria-label="השתקה או הפעלת שמע">
          <i class="fa-solid fa-volume-high" aria-hidden="true"></i>
        </button>
      </div>
    </div>
  `;

  const scrub = bar.querySelector('.sos-desktop-player__scrub');
  const fill = bar.querySelector('.sos-desktop-player__fill');
  const thumb = bar.querySelector('.sos-desktop-player__thumb');
  const playBtn = bar.querySelector('.sos-desktop-player__play');
  const playIcon = playBtn.querySelector('i');
  const timeEl = bar.querySelector('.sos-desktop-player__time');
  const autoBtn = bar.querySelector('.sos-desktop-player__autoscroll');
  const speedBtn = bar.querySelector('.sos-desktop-player__speed');
  const muteBtn = bar.querySelector('.sos-desktop-player__mute');
  const muteIcon = muteBtn.querySelector('i');

  let hideTimer = null;
  let barHovered = false;
  let scrubbing = false;

  const isDesktop = () => window.innerWidth >= 1024;

  const showUi = () => {
    if (!isDesktop()) return;
    bar.classList.add('is-ui-visible');
    if (hideTimer) clearTimeout(hideTimer);
    if (!videoEl.paused && !barHovered && !scrubbing) {
      hideTimer = window.setTimeout(() => {
        if (!videoEl.paused && !barHovered && !scrubbing) {
          bar.classList.remove('is-ui-visible');
        }
      }, 2400);
    }
  };

  const syncPlayState = () => {
    const paused = videoEl.paused;
    playIcon.className = paused ? 'fa-solid fa-play' : 'fa-solid fa-pause';
    mediaDiv.classList.toggle('is-paused', paused);
    bar.classList.toggle('is-paused', paused);
    if (paused && isDesktop()) {
      bar.classList.add('is-ui-visible');
      if (hideTimer) clearTimeout(hideTimer);
    } else if (!paused && !barHovered && !scrubbing) {
      showUi();
    }
  };

  const syncTime = () => {
    const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0;
    const cur = Number.isFinite(videoEl.currentTime) ? videoEl.currentTime : 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    fill.style.width = `${pct}%`;
    thumb.style.left = `${pct}%`;
    scrub.setAttribute('aria-valuenow', String(Math.round(pct)));
    timeEl.textContent = `${formatPlayerTime(cur)} / ${formatPlayerTime(dur)}`;
  };

  const syncMute = () => {
    const muted = videoEl.muted || videoEl.volume === 0;
    muteIcon.className = muted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
  };

  const syncAutoScroll = (enabled) => {
    const active = !!enabled && isDesktop();
    videoEl.loop = !active;
    autoBtn.setAttribute('aria-checked', enabled ? 'true' : 'false');
    autoBtn.classList.toggle('is-on', !!enabled);
  };

  const syncSpeed = (rate) => {
    const r = DESKTOP_RATES.includes(rate) ? rate : 1;
    try { videoEl.playbackRate = r; } catch (_) {}
    speedBtn.textContent = `${r.toFixed(r % 1 === 0 ? 1 : 2).replace(/\.00$/, '.0')}x`;
  };

  // מניעת פתיחה/עצירה של הווידאו כשלוחצים על בר הבקרים
  ['click', 'pointerdown', 'mousedown', 'touchstart'].forEach((ev) => {
    bar.addEventListener(ev, (e) => e.stopPropagation());
  });

  playBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (videoEl.paused) {
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
    syncPlayState();
  });

  autoBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDesktopAutoScrollEnabled(!isDesktopAutoScrollEnabled());
    showUi();
  });

  speedBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cur = getDesktopPlaybackRate();
    const idx = DESKTOP_RATES.indexOf(cur);
    const next = DESKTOP_RATES[(idx + 1) % DESKTOP_RATES.length];
    setDesktopPlaybackRate(next);
    showUi();
  });

  muteBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    videoEl.muted = !videoEl.muted;
    if (!videoEl.muted && videoEl.volume === 0) videoEl.volume = 1;
    syncMute();
    showUi();
  });

  const seekFromClientX = (clientX) => {
    const rect = scrub.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
      videoEl.currentTime = ratio * videoEl.duration;
      syncTime();
    }
  };

  scrub.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    scrubbing = true;
    scrub.classList.add('is-scrubbing');
    try { scrub.setPointerCapture(e.pointerId); } catch (_) {}
    seekFromClientX(e.clientX);
    showUi();
  });

  scrub.addEventListener('pointermove', (e) => {
    if (!scrubbing) return;
    e.preventDefault();
    seekFromClientX(e.clientX);
  });

  const endScrub = (e) => {
    if (!scrubbing) return;
    scrubbing = false;
    scrub.classList.remove('is-scrubbing');
    try { scrub.releasePointerCapture(e.pointerId); } catch (_) {}
    showUi();
  };
  scrub.addEventListener('pointerup', endScrub);
  scrub.addEventListener('pointercancel', endScrub);

  bar.addEventListener('mouseenter', () => { barHovered = true; showUi(); });
  bar.addEventListener('mouseleave', () => { barHovered = false; showUi(); });
  mediaDiv.addEventListener('mousemove', showUi, { passive: true });
  mediaDiv.addEventListener('mouseenter', showUi, { passive: true });
  mediaDiv.addEventListener('mouseleave', () => {
    barHovered = false;
    if (!videoEl.paused && !scrubbing) {
      bar.classList.remove('is-ui-visible');
    }
  });

  videoEl.addEventListener('play', syncPlayState);
  videoEl.addEventListener('pause', syncPlayState);
  videoEl.addEventListener('timeupdate', syncTime);
  videoEl.addEventListener('loadedmetadata', () => {
    syncTime();
    syncSpeed(getDesktopPlaybackRate());
  });
  videoEl.addEventListener('volumechange', syncMute);
  videoEl.addEventListener('ended', () => {
    if (!isDesktop() || !isDesktopAutoScrollEnabled()) return;
    if (document.body.classList.contains('videos-share-sheet-open') || isFeedModalDialogVisible()) return;
    if (typeof navigateFeedCard === 'function') {
      navigateFeedCard(1, { retarget: true, keyboard: true });
    }
  });

  const onAutoScrollChange = (e) => syncAutoScroll(e?.detail?.enabled);
  const onRateChange = (e) => syncSpeed(e?.detail?.rate);
  window.addEventListener('sos-autoscroll-change', onAutoScrollChange);
  window.addEventListener('sos-playback-rate-change', onRateChange);

  syncAutoScroll(isDesktopAutoScrollEnabled());
  syncSpeed(getDesktopPlaybackRate());
  syncMute();
  syncPlayState();
  syncTime();

  bar._showUi = showUi;
  bar._hideUiOnLeave = () => {
    barHovered = false;
    if (!videoEl.paused && !scrubbing) {
      bar.classList.remove('is-ui-visible');
    }
  };
  mediaDiv.appendChild(bar);
}

// חלק כפתורי גלילה (videos.js) – יצירת כפתורי גלילה שמאליים למעלה/למטה בדסקטופ | HYPER CORE TECH
function createNavArrows() {
  // בדיקה אם כבר קיימים
  if (document.querySelector('.videos-nav-arrows')) return;
  
  const container = document.createElement('div');
  container.className = 'videos-nav-arrows';
  
  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'videos-nav-arrow-btn';
  upBtn.setAttribute('aria-label', 'סרטון קודם');
  upBtn.innerHTML = '<i class="fa-solid fa-chevron-up"></i>';
  
  const downBtn = document.createElement('button');
  downBtn.type = 'button';
  downBtn.className = 'videos-nav-arrow-btn';
  downBtn.setAttribute('aria-label', 'סרטון הבא');
  downBtn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
  
  container.appendChild(upBtn);
  container.appendChild(downBtn);
  document.body.appendChild(container);
  
  // פונקציונליות גלילה — דרך פונקציית הניווט הקנונית | HYPER CORE TECH
  upBtn.addEventListener('click', () => navigateFeedCard(-1, { retarget: true }));
  downBtn.addEventListener('click', () => navigateFeedCard(1, { retarget: true }));
  
  // עדכון מצב כפתורים בגלילה
  const viewport = document.querySelector('.videos-feed__viewport');
  if (viewport) {
    // בלי סריקת כרטיסים בכל פריים של תנועה — עדכון אחרי נחיתה | HYPER CORE TECH
    const updateArrowState = () => {
      const cards = getNavigableFeedCards(viewport);
      if (!cards.length) return;
      const currentIndex = getCenteredFeedCardIndex(viewport, cards);
      upBtn.disabled = currentIndex <= 0;
      downBtn.disabled = currentIndex >= cards.length - 1;
    };
    let settleTimer = null;
    feedNav.onSettle = () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        if (feedNav.animating || feedNav.touch) return;
        const count = viewport.querySelectorAll('.videos-feed__card').length;
        upBtn.disabled = feedNav.targetIndex <= 0;
        downBtn.disabled = feedNav.targetIndex >= count - 1;
      }, 120);
    };
    viewport.addEventListener('scroll', () => {
      if (feedNav.animating || feedNav.touch) return;
      updateArrowState();
    }, { passive: true });
  }
  
  console.log('[videos] Nav arrows created');
}

// חלק עוקבים בתפריט צד (videos.js) – יצירת מקטע עוקבים ופוטר בתפריט הצד בדסקטופ | HYPER CORE TECH
function createSidebarFollowersSection() {
  // רק בדסקטופ
  if (window.innerWidth < 769) return;
  
  // בדיקה אם כבר קיים
  if (document.querySelector('.sidebar-followers-separator')) return;
  
  const sidebar = document.querySelector('.primary-nav');
  if (!sidebar) {
    console.log('[videos] Sidebar not found, skipping followers section');
    return;
  }
  
  // יצירת קו הפרדה
  const separator1 = document.createElement('div');
  separator1.className = 'sidebar-followers-separator';
  
  // כותרת מקטע עוקבים
  const title = document.createElement('div');
  title.className = 'sidebar-followers-title';
  title.textContent = 'חשבונות עוקבים';
  
  // רשימת עוקבים
  const followersList = document.createElement('ul');
  followersList.className = 'sidebar-followers-list';
  followersList.id = 'sidebarFollowersList';
  
  // הודעה ראשונית
  const emptyMsg = document.createElement('li');
  emptyMsg.className = 'sidebar-followers-empty';
  emptyMsg.textContent = 'טוען עוקבים...';
  followersList.appendChild(emptyMsg);
  
  // קו הפרדה לפוטר
  const separator2 = document.createElement('div');
  separator2.className = 'sidebar-followers-separator';

  // כותרת משחקים | HYPER CORE TECH
  const gamesHead = document.createElement('div');
  gamesHead.className = 'sidebar-games-head';

  const gamesTitle = document.createElement('div');
  gamesTitle.className = 'nav-section-title sidebar-games-title';
  gamesTitle.textContent = 'משחקים';

  const gamesAllBtn = document.createElement('button');
  gamesAllBtn.type = 'button';
  gamesAllBtn.className = 'nav-item sidebar-games-all-btn';
  gamesAllBtn.setAttribute('aria-label', 'כל המשחקים');
  gamesAllBtn.innerHTML = '<i class="fa-solid fa-gamepad" aria-hidden="true"></i><span>כל המשחקים</span>';

  const App = window.NostrApp || {};

  const openGamesHub = (e) => {
    if (e) e.preventDefault();
    if (typeof App.openGamesPanel === 'function') {
      App.openGamesPanel('./netplay/index.html');
    } else {
      window.location.href = './netplay/index.html';
    }
  };
  gamesAllBtn.addEventListener('click', openGamesHub);
  gamesHead.appendChild(gamesTitle);

  // פרומו משחקים מתחלף בתפריט הצד — רק המשחקים מדף המשחקים (netplay/index.html) | HYPER CORE TECH
  const NETPLAY_PROMO_GAMES = [
    {
      id: 'kart',
      title: 'KART ROYALE',
      subtitle: 'מרוץ קטן. אקשן גדול.',
      badge: 'מרוצים • P2P',
      poster: './netplay/assets/posters/kart-portrait.jpg',
      internalHref: 'games.html#kart'
    },
    {
      id: 'chess',
      title: "KING'S GAMBIT",
      subtitle: 'שחמט שהופך לקרב אפי.',
      badge: 'שחמט • 3D',
      poster: './netplay/assets/posters/chess-portrait.jpg',
      internalHref: 'games.html#chess'
    },
    {
      id: 'quake',
      title: 'SOS QUAKE',
      subtitle: 'נכנסים לזירה. לא נרגעים.',
      badge: 'FPS • Co-op',
      poster: './netplay/assets/posters/quake-portrait.jpg',
      externalUrl: 'https://theicd.github.io/sos010-quake/'
    },
    {
      id: 'astra',
      title: "ASTRA'S POTATO FARM",
      subtitle: 'החווה הכי חמודה ברשת.',
      badge: 'חווה • הרפתקה',
      poster: './netplay/assets/posters/astra-portrait.jpg',
      externalUrl: 'https://theicd.github.io/ASTRAFARM/'
    },
    {
      id: 'nzp',
      title: 'NZ: PORTABLE',
      subtitle: 'שורדים מול גלי זומבים.',
      badge: 'הישרדות • זומבים',
      poster: './netplay/assets/posters/nzp-portrait.jpg',
      internalHref: 'games.html#nzp'
    }
  ];

  const launchPromoGame = (game) => {
    if (!game) return;
    const targetUrl = `./netplay/index.html?game=${encodeURIComponent(game.id)}`;
    if (typeof App.openGamesPanel === 'function') {
      App.openGamesPanel(targetUrl);
    } else {
      window.location.href = targetUrl;
    }
  };

  const gamesPromo = document.createElement('div');
  gamesPromo.className = 'sidebar-games-promo';
  gamesPromo.setAttribute('role', 'region');
  gamesPromo.setAttribute('aria-label', 'משחקי SOS NETPLAY');

  const promoStage = document.createElement('div');
  promoStage.className = 'sidebar-games-promo__stage';

  const promoSlides = [];
  const promoDots = [];
  let promoIdx = Math.floor(Math.random() * NETPLAY_PROMO_GAMES.length);
  let promoTimer = null;
  let promoHover = false;

  NETPLAY_PROMO_GAMES.forEach((game, idx) => {
    const slide = document.createElement('div');
    slide.className = 'sidebar-games-promo__slide' + (idx === promoIdx ? ' is-active' : '');
    slide.dataset.gameId = game.id;
    slide.innerHTML = `
      <img class="sidebar-games-promo__img" src="${game.poster}" alt="${game.title}" loading="lazy" decoding="async">
      <div class="sidebar-games-promo__scrim" aria-hidden="true"></div>
      <span class="sidebar-games-promo__badge">${game.badge}</span>
      <div class="sidebar-games-promo__body">
        <div class="sidebar-games-promo__title" dir="ltr">${game.title}</div>
        <div class="sidebar-games-promo__sub">${game.subtitle}</div>
        <button type="button" class="sidebar-games-promo__cta">
          <i class="fa-solid fa-play" aria-hidden="true"></i>
          <span>שחקו עכשיו</span>
        </button>
      </div>
    `;
    slide.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      launchPromoGame(game);
    });
    promoStage.appendChild(slide);
    promoSlides.push(slide);
  });

  const promoDotsWrap = document.createElement('div');
  promoDotsWrap.className = 'sidebar-games-promo__dots';
  promoDotsWrap.setAttribute('role', 'tablist');
  promoDotsWrap.setAttribute('aria-label', 'בחירת משחק');

  const setPromoIndex = (nextIdx) => {
    const total = NETPLAY_PROMO_GAMES.length;
    promoIdx = ((nextIdx % total) + total) % total;
    promoSlides.forEach((el, i) => el.classList.toggle('is-active', i === promoIdx));
    promoDots.forEach((dot, i) => {
      const on = i === promoIdx;
      dot.classList.toggle('is-active', on);
      dot.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  };

  NETPLAY_PROMO_GAMES.forEach((game, idx) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'sidebar-games-promo__dot' + (idx === promoIdx ? ' is-active' : '');
    dot.setAttribute('role', 'tab');
    dot.setAttribute('aria-label', game.title);
    dot.setAttribute('aria-selected', idx === promoIdx ? 'true' : 'false');
    dot.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setPromoIndex(idx);
      restartPromoTimer();
    });
    promoDotsWrap.appendChild(dot);
    promoDots.push(dot);
  });

  const reducedMotionMq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  const restartPromoTimer = () => {
    if (promoTimer) clearInterval(promoTimer);
    if (reducedMotionMq && reducedMotionMq.matches) return;
    promoTimer = window.setInterval(() => {
      if (document.hidden || promoHover || !gamesPromo.isConnected) return;
      setPromoIndex(promoIdx + 1);
    }, 4200);
  };

  gamesPromo.addEventListener('mouseenter', () => { promoHover = true; });
  gamesPromo.addEventListener('mouseleave', () => { promoHover = false; });

  gamesPromo.appendChild(promoStage);
  restartPromoTimer();

  // קו הפרדה אחרי מקטע משחקים
  const gamesSeparatorAfter = document.createElement('div');
  gamesSeparatorAfter.className = 'nav-separator sidebar-games-separator';

  // פוטר עם קישורים משפטיים ומידע (ללא חדר חדשות) | HYPER CORE TECH
  const footer = document.createElement('div');
  footer.className = 'sidebar-footer';
  footer.innerHTML = `
    <div class="footer-links">
      <a href="terms.html#about">אודות</a> • 
      <a href="terms.html#community">הנחיות קהילה</a> • 
      <a href="terms.html#contact" data-action="contact-admin">צור קשר</a>
    </div>
    <div class="footer-links">
      <a href="terms.html#terms">תנאי שימוש</a> • 
      <a href="privacy.html">מדיניות פרטיות</a>
    </div>
    <div class="footer-copyright">© 2026 SOS010</div>
  `;
  const contactLink = footer.querySelector('[data-action="contact-admin"]');
  if (contactLink) {
    contactLink.addEventListener('click', (e) => {
      const GR = window.NostrApp && window.NostrApp.GroupReports;
      if (GR && typeof GR.openContactDialog === 'function') {
        e.preventDefault();
        GR.openContactDialog();
      }
    });
  }
  
  // הוספה לתפריט הצד – משחקים לפני חשבונות עוקבים | HYPER CORE TECH
  sidebar.appendChild(separator1);
  sidebar.appendChild(gamesHead);
  sidebar.appendChild(gamesPromo);
  sidebar.appendChild(promoDotsWrap);
  sidebar.appendChild(gamesAllBtn);
  sidebar.appendChild(separator2); // קו בין משחקים לעוקבים
  sidebar.appendChild(title);
  sidebar.appendChild(followersList);
  sidebar.appendChild(gamesSeparatorAfter); // קו אחרי עוקבים / לפני פוטר
  sidebar.appendChild(footer);
  
  console.log('[videos] Sidebar followers section created');
  
  // טעינת עוקבים מהרשת
  loadSidebarFollowers();
}

// חלק טעינת עוקבים (videos.js) – משיכת עוקבים מהרשת והצגתם בתפריט הצד | HYPER CORE TECH
async function loadSidebarFollowers() {
  const App = window.NostrApp || {};
  const followersList = document.getElementById('sidebarFollowersList');
  if (!followersList) return;
  
  // בדיקה אם המשתמש מחובר
  if (!App.publicKey) {
    followersList.innerHTML = '<li class="sidebar-followers-empty">התחבר לצפייה בעוקבים</li>';
    return;
  }
  
  // ניסיון להירשם לעוקבים אם קייםת הפונקציה
  if (typeof App.subscribeFollowers === 'function') {
    App.subscribeFollowers(App.publicKey, (followers) => {
      renderSidebarFollowers(followers);
    });
  } else {
    // Fallback - ניסיון לקחת מהרשת
    followersList.innerHTML = '<li class="sidebar-followers-empty">אין עוקבים להצגה</li>';
  }
}

// חלק רינדור עוקבים (videos.js) – הצגת רשימת העוקבים בתפריט הצד | HYPER CORE TECH
function renderSidebarFollowers(followers) {
  const followersList = document.getElementById('sidebarFollowersList');
  if (!followersList) return;
  
  const App = window.NostrApp || {};
  const escapeHtml = typeof App.escapeHtml === 'function' ? App.escapeHtml : (v) => v;
  
  // ניקוי הרשימה
  followersList.innerHTML = '';
  
  if (!Array.isArray(followers) || followers.length === 0) {
    const emptyMsg = document.createElement('li');
    emptyMsg.className = 'sidebar-followers-empty';
    emptyMsg.textContent = 'אין עוקבים להצגה כרגע';
    followersList.appendChild(emptyMsg);
    return;
  }
  
  // הצגת עד 5 עוקבים
  const displayFollowers = followers.slice(0, 5);
  
  displayFollowers.forEach((follower) => {
    const pubkey = follower.pubkey || '';
    const cached = App.profileCache instanceof Map ? App.profileCache.get(pubkey) : null;
    const fallbackName = pubkey ? `משתמש ${pubkey.slice(0, 8)}` : 'משתמש';
    const name = follower.name || cached?.name || fallbackName;
    const picture = follower.picture || cached?.picture || '';
    const initials = typeof App.getInitials === 'function' ? App.getInitials(name) : name.slice(0, 2).toUpperCase();
    const tag = pubkey ? pubkey.slice(0, 12) : '';
    
    const li = document.createElement('li');
    li.className = 'sidebar-follower-item';
    li.setAttribute('data-pubkey', pubkey);
    
    li.innerHTML = `
      <div class="sidebar-follower-img">
        ${picture ? `<img src="${escapeHtml(picture)}" alt="${escapeHtml(name)}" loading="lazy">` : `<span>${escapeHtml(initials)}</span>`}
      </div>
      <div class="sidebar-follower-info">
        <div class="sidebar-follower-name">${escapeHtml(name)}</div>
        <div class="sidebar-follower-tag">${escapeHtml(tag)}</div>
      </div>
    `;
    
    // לחיצה פותחת פרופיל
    li.addEventListener('click', () => {
      if (pubkey && typeof App.openPublicProfile === 'function') {
        App.openPublicProfile(pubkey);
      } else if (pubkey) {
        window.location.href = `profile-view.html?pubkey=${pubkey}`;
      }
    });
    
    followersList.appendChild(li);
    
    // טעינת פרופיל אם חסר
    if (!picture && !cached && typeof App.fetchProfile === 'function') {
      App.fetchProfile(pubkey).then((profile) => {
        if (profile) {
          const imgEl = li.querySelector('.sidebar-follower-img');
          const nameEl = li.querySelector('.sidebar-follower-name');
          if (imgEl && profile.picture) {
            imgEl.innerHTML = `<img src="${escapeHtml(profile.picture)}" alt="${escapeHtml(profile.name || name)}" loading="lazy">`;
          }
          if (nameEl && profile.name) {
            nameEl.textContent = profile.name;
          }
        }
      }).catch(() => {});
    }
  });
  
  console.log(`[videos] Rendered ${displayFollowers.length} followers in sidebar`);
}

// חלק יאללה וידאו (videos.js) – אתחול בעת טעינת הדף
async function init() {
  selectors.stream = document.getElementById('videosStream');
  selectors.status = document.getElementById('videosStatus');

  if (!selectors.stream || !selectors.status) {
    return;
  }

  // אחרי שיש stream – מעטפת הboot יכולה לרדת אם LoadNug כבר עלה / דולג | HYPER CORE TECH
  const bootShell = document.getElementById('feedBootShell');
  if (bootShell && document.getElementById('sosLoadNugOverlay')) {
    try { bootShell.remove(); } catch (_) {}
  }

  // חלק כפתורי גלילה (videos.js) – יצירת כפתורי גלילה בדסקטופ | HYPER CORE TECH
  createNavArrows();
  setupFeedCardNavigation();
  
  // חלק עוקבים בתפריט צד (videos.js) – יצירת מקטע עוקבים ופוטר בדסקטופ | HYPER CORE TECH
  createSidebarFollowersSection();

  // חלק כפתור בית (videos.js) – לחיצה 1 סוגרת overlay / רמז; לחיצה 2 מרעננת | HYPER CORE TECH
  const homeButton = document.getElementById('videosTopHomeButton');
  if (homeButton) {
    homeButton.addEventListener('click', (event) => {
      try {
        event.preventDefault();
        event.stopPropagation();
      } catch (_) {}
      handleHomeButtonAction();
    });
  }

  bindHomeNavCaptureOnce();
  try { document.body.classList.add('videos-page'); } catch (_) {}

  // גלילה מבטלת את מצב "לחיצה נוספת תרענן" | HYPER CORE TECH
  const feedViewport = document.querySelector('.videos-feed__viewport');
  if (feedViewport) {
    feedViewport.addEventListener('scroll', () => {
      if (homeRefreshArmedUntil > 0) clearHomeRefreshArm();
    }, { passive: true });
  }

  const refreshButton = document.getElementById('videosTopRefreshButton');
  if (refreshButton) {
    refreshButton.addEventListener('click', () => {
      setStatus('מרענן...');
      loadVideos();
    });
  }

  bindNzpPanelChrome();





  // הסתרת מסך טעינה כגיבוי בטיחותי בלבד — לא אחרי 8 שניות | HYPER CORE TECH
  setTimeout(() => {
    if (!bootGate.released) {
      console.warn('[videos] Boot safety timeout — releasing loading screen');
      releaseBootLoading('safety-timeout');
    }
  }, BOOT_SAFETY_TIMEOUT_MS);

  await waitForApp();
  const bootHash = String(window.location.hash || '').replace('#', '').toLowerCase();
  if (bootHash === 'nzp') openNzpGame();
  if (bootHash === 'kart') openKartGame();
  if (bootHash === 'chess') openChessGame();
  const app = window.NostrApp || {};
  if (typeof app.buildCoreFeedFilters !== 'function') {
    app.buildCoreFeedFilters = buildVideoFeedFilters;
  }

  try {
    const cold = window.SosCallColdBoot;
    if (cold && typeof cold.detectFromPage === 'function' && cold.detectFromPage()) {
      cold.enable('videos-init');
    }
    if (cold && typeof cold.isActive === 'function' && cold.isActive()) {
      try { console.log('CALL_COLD_BOOT_DEFER subsystem=feed-hydrate'); } catch (_) {}
      try {
        document.body.classList.add('sos-call-active');
        window.__sosIncomingCallActive = true;
        document.documentElement.setAttribute('data-sos-deeplink', '1');
      } catch (_) {}
      setFeedWarmupPaused(true);
      try { releaseBootLoading('call-cold-boot'); } catch (_) {}
      if (typeof cold.defer === 'function') {
        cold.defer('feed-hydrate', () => {
          try {
            if (cold.markEntry && !cold.markEntry('feed-hydrate')) return;
          } catch (_) {}
          loadVideos().catch((err) => console.warn('[videos] deferred loadVideos failed', err));
        });
        cold.defer('periodic-refresh', () => {
          try { startPeriodicRefresh(); } catch (_) {}
        });
      }
      return;
    }
  } catch (_) {}

  // שחזור תגובות מקאש מקומי לפני רינדור/בועות | HYPER CORE TECH
  if (typeof app.restoreCommentsFromStorage === 'function' && !app.commentsRestored) {
    try {
      app.restoreCommentsFromStorage();
      app.commentsRestored = true;
    } catch (err) {
      console.warn('[videos] restoreCommentsFromStorage failed', err);
    }
  }

  // טעינת מחיקות לפני הצגת המטמון כדי לסנן פוסטים מחוקים
  // What this device already knows is applied at once. The network is asked behind it, and removes a shown post when it answers.
  const deletions = loadDeletionsFirst();
  if (!loadDeletionsFromCache()) await Promise.race([deletions, sleepMs(1200)]);
  if (!App.mediaCacheHashSet) {
    for (let i = 0; i < 16 && !App.mediaCacheHashSet; i += 1) await sleepMs(50);
  }
  // בית בלי שיחות — מוודאים ש־pause שיחות לא תקוע אחרי רענון | HYPER CORE TECH
  syncFeedWarmupPauseWithChat('boot-init');

  showLoadingAnimation();
  setLoadingStatus('טוען פוסטים...');
  setLoadingProgress(20);
  try { document.body.classList.add('videos-boot-loading'); } catch (_) {}
  bootGate.holdUntil = 0;

  // חלק מטמון (videos.js) – מטא־דאטה מהקאש מיד; מסך נסגר רק אחרי פריים וידאו ראשון | HYPER CORE TECH
  // בלי retryMediaCacheOpen לפני hydrate — close+reopen שובר hit בקאש בזמן boot | HYPER CORE TECH
  const hadCachedContent = hydrateFeedFromCache();
  if (hadCachedContent && (state.videos || []).length > 0) {
    if (selectors.status) {
      selectors.status.style.display = 'none';
    }
    // לא מסמנים firstCardRendered לפני שיש כרטיס אמיתי — אחרת warmUi בולע פוסטים | HYPER CORE TECH
    console.log('[videos] warm start from cache — waiting for first video frame');
    setLoadingStatus('טוען את הפוסט הראשון מהקאש...');
    setLoadingProgress(45);
    // רענון בועות תגובה מהקאש המקומי ששוחזר | HYPER CORE TECH
    try {
      (state.videos || []).forEach((v) => {
        if (v?.id) updateVideoCommentButton(v.id);
      });
    } catch (_) {}
    // לינק ישיר לפוסט — מנסים מיד מהקאש לפני boot | HYPER CORE TECH
    try { await handlePostDeepLink(); } catch (_) {}
    await ensureBootFeedReady();
    try { await handlePostDeepLink({ force: !postDeepLinkHandled }); } catch (_) {}
  } else {
    try { await handlePostDeepLink(); } catch (_) {}
  }

  // טעינת תוכן חדש ברקע (גם אם יש מטמון)
  loadVideos()
    .then(async () => {
      if (!bootGate.released) {
        await ensureBootFeedReady();
      }
      try {
        await handlePostDeepLink({ force: !postDeepLinkHandled });
        if (!postDeepLinkHandled && pendingPostDeepLinkId) {
          showVideosShareToast('הפוסט לא נמצא');
        }
      } catch (err) {
        console.warn('[videos] post deep link failed', err);
      }
    })
    .catch((err) => console.warn('[videos] loadVideos failed', err));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// חלק טעינה חוזרת (videos.js) – רענון אוטומטי בחזרה לדף | HYPER CORE TECH
let lastVisibilityTime = Date.now();
const REFRESH_THRESHOLD_MS = 60000; // רענון אם עברו יותר מדקה

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const now = Date.now();
    const elapsed = now - lastVisibilityTime;
    
    // אם עברה יותר מדקה מאז שהדף היה מוסתר - בדוק פוסטים חדשים
    if (elapsed > REFRESH_THRESHOLD_MS) {
      console.log('[videos] Page became visible after', Math.round(elapsed / 1000), 'seconds, checking for new posts');
      try {
        if (window.SosCallColdBoot && typeof window.SosCallColdBoot.isActive === 'function'
            && window.SosCallColdBoot.isActive()) {
          return;
        }
      } catch (_) {}
      // טעינת פוסטים חדשים ברקע ללא הצגת מסך טעינה
      loadVideos().catch(err => console.warn('[videos] Background refresh failed', err));
    }
    lastVisibilityTime = now;
  } else {
    lastVisibilityTime = Date.now();
  }
});

// חלק טעינה חוזרת (videos.js) – טיפול ב-pageshow עבור bfcache | HYPER CORE TECH
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    // הדף הוחזר מ-bfcache - רענן פוסטים
    console.log('[videos] Page restored from bfcache, refreshing');
    loadVideos().catch(err => console.warn('[videos] Bfcache refresh failed', err));
  }
});

// חלק רענון תקופתי (videos.js) – בדיקת פוסטים חדשים כל 2 דקות | HYPER CORE TECH
let periodicRefreshInterval = null;

function startPeriodicRefresh() {
  if (periodicRefreshInterval) return;
  periodicRefreshInterval = setInterval(() => {
    if (document.visibilityState === 'visible' && state.firstCardRendered) {
      try {
        if (window.SosCallColdBoot && typeof window.SosCallColdBoot.isActive === 'function'
            && window.SosCallColdBoot.isActive()) {
          return;
        }
      } catch (_) {}
      console.log('[videos] Periodic refresh check');
      loadVideos().catch(err => console.warn('[videos] Periodic refresh failed', err));
    }
  }, 120000); // כל 2 דקות
}

// הפעלה אחרי שהפיד נטען
setTimeout(startPeriodicRefresh, 5000);

// חלק פאנל פרופיל ציבורי (videos.js) – סגירת overlay פרופיל ציבורי ללא רענון | HYPER CORE TECH
function closePublicProfilePanel() {
  const publicPanel = document.getElementById('publicProfilePanel');
  const publicFrame = document.getElementById('publicProfilePanelFrame');
  if (publicPanel && !publicPanel.hidden) {
    publicPanel.hidden = true;
    if (publicFrame) publicFrame.src = '';
    console.log('[VIDEOS] Public profile panel closed');
    return true;
  }
  return false;
}

// חלק סגירת פאנלים (videos.js) – כל הפאנלים נסגרים דרך postMessage מכפתורי החזרה המקוריים | HYPER CORE TECH

// חלק פאנל משחקים (videos.js) – פיד משחקים = אותו videos-feed (כפתורים/תפריט צד/דסקטופ) | HYPER CORE TECH
const GAMES_CATALOG_POSTS = [];

function getGamesCatalogPosts() {
  return GAMES_CATALOG_POSTS
    .filter((post) => post.gameUrl && isPlayableGameLink(post.gameUrl))
    .map((post) => ({ ...post }));
}

function buildGamesFeedVideos() {
  const seen = new Set();
  const list = [];
  const blockedParts = [
    'mahdif.github.io/taptaptap',
    'hexgl.bkcore.com',
    'gamh5.com/full/ninja-leap',
    'gamh5.com/full/meteorite-shooter',
    'gamh5.com/full/zoo-boom',
    'krunker.io',
    'cdn-factory.marketjs.com/en/3d-penalty-kick',
  ];
  const isBlocked = (url) => {
    const value = String(url || '').toLowerCase();
    return blockedParts.some((part) => value.includes(part));
  };
  const push = (video) => {
    if (!video || !video.gameUrl) return;
    if (isBlocked(video.gameUrl)) return;
    if (!isPlayableGameLink(video.gameUrl)) return;
    const key = String(video.gameUrl).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(video);
  };

  (state.videos || [])
    .filter((v) => v && v.gameUrl)
    .sort((a, b) => getVideoCreatedAt(b) - getVideoCreatedAt(a))
    .forEach(push);

  getGamesCatalogPosts().forEach(push);
  return list;
}

function isGameFeedVideo(video) {
  // פוסט משחק = יש gameUrl / סומן כמשחק לכפיית embed | HYPER CORE TECH
  return !!(video && (video.gameUrl || video.gameForced));
}

function isLiveFeedVideo(video) {
  // ערוץ טלוויזיה / IPTV – מוצג רק במצב LIVE TV | HYPER CORE TECH
  return !!(video && (video.liveUrl || video.liveCatalog));
}

// פיד הסרטונים: רק מדיה מקומית (וידאו / תמונה / LIVE P2P). מזהה YouTube לבד לא מכשיר פוסט | HYPER CORE TECH
function hasVideosFeedMedia(video) {
  return !!(video && (video.videoUrl || video.hash || video.imageUrl || video.fromDeepLink || video.p2pLive));
}

function isGeneralFeedVideo(video) {
  return !!(video && !isGameFeedVideo(video) && !isLiveFeedVideo(video) && hasVideosFeedMedia(video));
}

function isVideosGeneralFeedMode() {
  return state.feedMode !== 'games' && state.feedMode !== 'live-tv' && state.feedMode !== 'own-posts';
}

function sortVideosByCreatedAtDesc(videos) {
  if (!Array.isArray(videos)) return [];
  return videos
    .slice()
    .map((video) => {
      if (!video || typeof video !== 'object') return video;
      video.createdAt = getVideoCreatedAt(video);
      return video;
    })
    .sort((a, b) => getVideoRankAt(b) - getVideoRankAt(a));
}

function personalFeedOrder(videos) {
  const app = window.NostrApp || {};
  const pinned = app.PinnedPost?.id() || '';
  const followed = getFollowedPubkeySet();
  const newFrom = Math.floor(Date.now() / 1000) - FEED_NEW_SEC;
  const partOf = (v) => {
    if (v.id === pinned) return 0;
    if (feedOrder.front.includes(v.id)) return 1;
    if (v.p2pLive) return 2;
    if (feedOrder.before.has(v.id)) return 6;
    if (getVideoRankAt(v) < newFrom) return 5;
    return followed.has(String(v.pubkey || '').toLowerCase()) ? 3 : 4;
  };
  const sorted = sortVideosByCreatedAtDesc(videos);
  const parts = [[], [], [], [], [], [], []];
  const byId = new Map(sorted.map((v) => [v.id, v]));
  const passed = feedOrder.passed.filter((id) => byId.has(id)).map((id) => byId.get(id));
  const done = new Set(passed);
  sorted.forEach((v) => { if (!done.has(v)) parts[partOf(v)].push(v); });
  parts[1].sort((a, b) => feedOrder.front.indexOf(a.id) - feedOrder.front.indexOf(b.id));
  const order = passed.concat(...parts);
  feedOrder.last = order.map((v) => v.id);
  return order;
}

/** Follows the viewer: new posts enter after the one he is watching, never above it. On the first post they enter at the top. */
function noteCurrentPost() {
  if ((state.feedMode && state.feedMode !== 'all') || !bootGate.released) return;
  const id = getCenteredFeedCard(document.querySelector('.videos-feed__viewport'))?.getAttribute('data-event-id');
  if (!id || id === currentFeedPostId) return;
  currentFeedPostId = id;
  const at = feedOrder.last.indexOf(id);
  if (at === 0) feedOrder.passed = [];
  else if (at >= feedOrder.passed.length) feedOrder.passed = feedOrder.last.slice(0, at + 1);
  clearTimeout(feedSeenTimer);
  feedSeenTimer = setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    feedSeen = feedSeen.filter((x) => x !== id).concat(id).slice(-FEED_SEEN_MAX);
    try { window.localStorage.setItem(FEED_SEEN_KEY, JSON.stringify(feedSeen)); } catch (_) {}
  }, FEED_SEEN_AFTER_MS);
}

/**
 * The opening screen: the first post by the usual order did not arrive in time, so a post whose video is already on this
 * device is put before it. `seenToo`: there is no such post that was not seen yet, so one that was seen is shown.
 */
function bringLocalPostsFirst(seenToo) {
  const here = App.mediaCacheHashSet;
  if (!here?.size || !loadFeedCache()?.length || (state.feedMode && state.feedMode !== 'all')) return false;
  const local = getDisplayVideos().filter((v) => v.videoUrl && here.has(videoMediaHash(v)) && (seenToo || !feedOrder.before.has(v.id)));
  if (!local.length) return false;
  feedOrder.front = local.slice(0, 2).map((v) => v.id);
  return true;
}

/** A new visit to the feed (Home button): what was seen until now goes after what was not. */
function startFeedOrderAgain() {
  feedOrder.before = new Set(feedSeen);
  feedOrder.passed = [];
  feedOrder.front = [];
  currentFeedPostId = '';
}

// חלק סדר פיד (videos.js) – סנכרון DOM לסדר הכרונולוגי אחרי טעינה דיפרנציאלית / מטמון | HYPER CORE TECH
// בזמן גלילה / ניווט פעיל — הסידור נדחה עד שהפיד נח, ואז רץ עם שימור הכרטיס הנראה | HYPER CORE TECH
function syncFeedDomOrder(sourceVideos) {
  if (isFeedMotionActive()) {
    deferFeedDomOrder(sourceVideos);
    return;
  }
  applyFeedDomOrder(sourceVideos);
}

function applyFeedDomOrder(sourceVideos) {
  if (!selectors.stream || !Array.isArray(sourceVideos) || !sourceVideos.length) return;
  const byId = new Map();
  selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]').forEach((card) => {
    const id = card.getAttribute('data-event-id');
    if (id) byId.set(id, card);
  });
  if (!byId.size) return;

  const loadnug = document.getElementById('sosLoadNugOverlay');
  sourceVideos.forEach((video) => {
    const card = video?.id ? byId.get(video.id) : null;
    if (card) {
      selectors.stream.appendChild(card);
    }
  });
  // LoadNug נשאר על body כדף טעינה מלא — לא מחזירים ל־stream | HYPER CORE TECH
  if (loadnug && loadnug.parentElement !== document.body) {
    try { document.body.appendChild(loadnug); } catch (_) {}
  }
}

function getFollowedPubkeySet() {
  const App = window.NostrApp || {};
  const list = typeof App.getFollowingList === 'function' ? App.getFollowingList() : [];
  const set = new Set();
  if (Array.isArray(list)) {
    list.forEach((pk) => {
      const norm = String(pk || '').trim().toLowerCase();
      if (norm) set.add(norm);
    });
  }
  return set;
}

function getDisplayVideos() {
  // פיד כללי = בלי משחקים ובלי ערוצי LIVE; משחקים / LIVE TV / פוסטים שלי / במעקב = מצבים נפרדים | HYPER CORE TECH
  if (state.feedMode === 'games') {
    return buildGamesFeedVideos();
  }
  if (state.feedMode === 'live-tv') {
    return Array.isArray(state.liveTvVideos) ? state.liveTvVideos : [];
  }
  if (state.feedMode === 'own-posts') {
    return Array.isArray(state.ownPostsVideos) ? state.ownPostsVideos : [];
  }
  if (state.feedMode === 'following') {
    const followed = getFollowedPubkeySet();
    if (!followed.size) return [];
    const all = Array.isArray(state.videos) ? state.videos : [];
    return sortVideosByCreatedAtDesc(
      all.filter((v) =>
        isGeneralFeedVideo(v) &&
        !isMediaUnavailable(v) &&
        !isVideoAuthorSuppressed(v) &&
        followed.has(String(v.pubkey || '').trim().toLowerCase())
      )
    );
  }
  const all = Array.isArray(state.videos) ? state.videos : [];
  const filtered = sortVideosByCreatedAtDesc(
    all.filter((v) => isGeneralFeedVideo(v) && !isMediaUnavailable(v) && !isVideoAuthorSuppressed(v))
  );
  // מצב המטמון לא משנה את סדר התצוגה | HYPER CORE TECH
  if (filtered.length) return personalFeedOrder(filtered);
  if (state.feedMode === 'all' && all.length) {
    const fallback = sortVideosByCreatedAtDesc(
      all.filter((v) => v && (v.videoUrl || v.hash) && !v.liveCatalog && !isMediaUnavailable(v) && !isVideoAuthorSuppressed(v))
    );
    if (fallback.length) {
      console.warn('[videos] getDisplayVideos fallback to file/hash posts', {
        all: all.length,
        fallback: fallback.length,
      });
      return fallback;
    }
  }
  return filtered;
}

function pruneFeedCardsNotInDisplay(sourceVideos) {
  if (!selectors.stream) return;
  const allowedIds = new Set((sourceVideos || []).map((v) => v && v.id).filter(Boolean));
  const cards = Array.from(selectors.stream.querySelectorAll('.videos-feed__card[data-event-id]'));
  cards.forEach((card) => {
    const id = card.getAttribute('data-event-id');
    if (!id) return;
    if (!allowedIds.has(id)) {
      card.remove();
      return;
    }
    // חגורת בטיחות: כרטיס משחק/LIVE בפיד הכללי תמיד מוסר | HYPER CORE TECH
    if (state.feedMode === 'all') {
      const isGameCard = !!card.querySelector('.videos-feed__media[data-media-type="game-embed"]');
      const isLiveCard = !!card.querySelector('.videos-feed__media[data-media-type="hls-live"]');
      if (isGameCard || isLiveCard) card.remove();
    }
  });
}

function forceFullFeedRerender() {
  if (!selectors.stream) return;
  resetIncrementalRender();
  // לא מכבים PLAY גלובלי ברינדור מחדש (במיוחד LIVE TV / משחקים) | HYPER CORE TECH
  pauseAllFeedVideos({ disableAutoplay: false });

  // מאפשרים טעינת וידאו מחדש אחרי ניקוי DOM | HYPER CORE TECH
  try { videoDownloadedOrQueued.clear(); } catch (_) {}
  videoDownloadQueue = [];
  isProcessingVideoQueue = false;

  // LoadNug על body — לא מעבירים ל־stream (שובר fullscreen) | HYPER CORE TECH
  selectors.stream.innerHTML = '';
  const loadnugCard = document.getElementById('sosLoadNugOverlay');
  if (loadnugCard && loadnugCard.parentElement !== document.body) {
    try { document.body.appendChild(loadnugCard); } catch (_) {}
  }

  state.firstCardRendered = false;
  const videos = getDisplayVideos();
  if (!videos.length) {
    hideLoadingAnimation();
    if (bootGate.released && (!state.feedMode || state.feedMode === 'all')) {
      noteEmptyFeed();
      return;
    }
    setStatus(
      state.feedMode === 'games'
        ? 'אין משחקים להצגה'
        : (state.feedMode === 'live-tv'
          ? 'אין ערוצים להצגה'
          : (state.feedMode === 'own-posts' ? 'אין פוסטים להצגה' : 'אין סרטונים להצגה'))
    );
    return;
  }

  if (selectors.status) {
    selectors.status.textContent = state.feedMode === 'games'
      ? 'טוען משחקים...'
      : (state.feedMode === 'live-tv'
        ? 'טוען ערוצים...'
        : (state.feedMode === 'own-posts' ? 'טוען את הפוסטים שלך...' : 'טוען סרטונים...'));
    selectors.status.style.display = 'block';
  }

  // LIVE / משחקים / פוסטים שלי – תמיד PLAY אחרי רינדור | HYPER CORE TECH
  if (state.feedMode === 'live-tv' || state.feedMode === 'games' || state.feedMode === 'own-posts') {
    globalAutoplayEnabled = true;
    updateGlobalStopClass();
  }

  setupIntersectionObserver();
  setupLoadMoreObserver();
  setupLikeUpdateListener();
  setupShareUpdateListener();
  setupCommentsChangedListener();
  setupCommentsAutoClose();

  state.incrementalRender = {
    nextIndex: 0,
    cancelled: false,
    timer: null,
    videosToRender: videos,
  };
  appendNextVideoCard();

  const viewport = document.querySelector('.videos-feed__viewport');
  if (viewport) {
    try { viewport.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) { viewport.scrollTop = 0; }
  }
}

function closePersonalProfilePanelQuiet() {
  try {
    const profilePanel = document.getElementById('profilePanel');
    const profileFrame = document.getElementById('profilePanelFrame');
    if (profilePanel) profilePanel.hidden = true;
    if (profileFrame) profileFrame.src = '';
  } catch (_) {}
}

function reopenPersonalProfilePanel() {
  try {
    const profilePanel = document.getElementById('profilePanel');
    const profileFrame = document.getElementById('profilePanelFrame');
    if (!profilePanel || !profileFrame) return false;
    if (typeof pauseAllFeedVideos === 'function') {
      pauseAllFeedVideos();
    }
    profileFrame.src = './profile.html?embedded=1&v=20261202prof5';
    profilePanel.hidden = false;
    return true;
  } catch (err) {
    console.warn('[VIDEOS] reopen profile failed', err);
    return false;
  }
}

function reopenPublicProfilePanel(pubkey) {
  try {
    const key = typeof pubkey === 'string' ? pubkey.trim() : '';
    if (!key) return false;
    if (typeof pauseAllFeedVideos === 'function') {
      pauseAllFeedVideos();
    }
    const App = window.NostrApp || {};
    if (typeof App.openProfileByPubkey === 'function') {
      App.openProfileByPubkey(key);
      return true;
    }
    if (typeof window.openProfileByPubkey === 'function') {
      window.openProfileByPubkey(key);
      return true;
    }
    const publicPanel = document.getElementById('publicProfilePanel');
    const publicFrame = document.getElementById('publicProfilePanelFrame');
    if (!publicPanel || !publicFrame) return false;
    const encoded = encodeURIComponent(key.toLowerCase());
    publicFrame.src = `./profile-viewer.html?pubkey=${encoded}&embedded=1&v=20261202prof5`;
    publicPanel.hidden = false;
    return true;
  } catch (err) {
    console.warn('[VIDEOS] reopen public profile failed', err);
    return false;
  }
}

function ensureOwnPostsBackButton() {
  let btn = document.getElementById('ownPostsFeedBack');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'ownPostsFeedBack';
    btn.type = 'button';
    btn.className = 'videos-own-posts-back';
    btn.setAttribute('aria-label', 'חזרה לפרופיל');
    btn.title = 'חזרה לפרופיל';
    btn.innerHTML = '<i class="fa-solid fa-arrow-right" aria-hidden="true"></i><span>חזרה</span>';
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      exitOwnPostsFeedMode({ reopenProfile: true });
    });
    document.body.appendChild(btn);
  }
  const visible = state.feedMode === 'own-posts';
  btn.hidden = !visible;
  btn.setAttribute('aria-hidden', visible ? 'false' : 'true');
  document.body.classList.toggle('videos-feed-mode-own-posts', visible);
  return btn;
}

function scrollOwnPostsFeedToStart(startEventId, attempt = 0) {
  if (!startEventId || !selectors.stream) return;
  const card = selectors.stream.querySelector(`.videos-feed__card[data-event-id="${startEventId}"]`);
  if (card) {
    try {
      card.scrollIntoView({ behavior: 'auto', block: 'start' });
    } catch (_) {
      const viewport = document.querySelector('.videos-feed__viewport');
      if (viewport) viewport.scrollTop = card.offsetTop || 0;
    }
    return;
  }
  if (attempt < 40) {
    setTimeout(() => scrollOwnPostsFeedToStart(startEventId, attempt + 1), 50);
  }
}

function buildOwnPostsVideosFromEvents(events) {
  const currentApp = window.NostrApp || {};
  const list = [];
  const seen = new Set();
  (Array.isArray(events) ? events : []).forEach((event) => {
    if (!event || !event.id || seen.has(event.id)) return;
    const video = parseEventToVideoItem(event, currentApp);
    // רק סרטונים ותמונות של הפיד הראשי — בלי משחקים, בלי ערוצי טלוויזיה ובלי מדיה מתה | HYPER CORE TECH
    if (!video || !isGeneralFeedVideo(video)) return;
    if (typeof isMediaUnavailable === 'function' && isMediaUnavailable(video)) return;
    seen.add(video.id);
    list.push(video);
  });
  return sortVideosByCreatedAtDesc(list);
}

function enterOwnPostsFeedMode(events, startEventId = null, options = {}) {
  // יוצאים ממצבים אחרים לפני פיד הפוסטים האישי / ציבורי | HYPER CORE TECH
  if (state.feedMode === 'games') {
    document.body.classList.remove('videos-feed-mode-games');
  }
  if (state.feedMode === 'live-tv') {
    document.body.classList.remove('videos-feed-mode-live-tv');
  }

  const returnSource = options && options.source === 'public' ? 'public' : 'personal';
  const returnPubkey = typeof options?.pubkey === 'string' ? options.pubkey.trim() : '';

  closePersonalProfilePanelQuiet();
  closePublicProfilePanel();

  const videos = buildOwnPostsVideosFromEvents(events);
  let resolvedStartId = startEventId || null;
  if (resolvedStartId && !videos.some((v) => v.id === resolvedStartId)) {
    const clicked = (Array.isArray(events) ? events : []).find((e) => e && e.id === resolvedStartId);
    if (clicked && typeof clicked.created_at === 'number') {
      const nearest = videos.find((v) => getVideoCreatedAt(v) <= clicked.created_at);
      resolvedStartId = nearest ? nearest.id : (videos[0] && videos[0].id) || null;
    } else {
      resolvedStartId = (videos[0] && videos[0].id) || null;
    }
  }

  // מתחילים מהפוסט שנלחץ ואז ממשיכים לישנים יותר (ואז עוטפים לחדשים) | HYPER CORE TECH
  if (resolvedStartId && videos.length > 1) {
    const idx = videos.findIndex((v) => v.id === resolvedStartId);
    if (idx > 0) {
      state.ownPostsVideos = videos.slice(idx).concat(videos.slice(0, idx));
    } else {
      state.ownPostsVideos = videos;
    }
  } else {
    state.ownPostsVideos = videos;
  }
  state.ownPostsStartId = resolvedStartId;
  state.ownPostsReturnSource = returnSource;
  state.ownPostsReturnPubkey = returnSource === 'public' ? returnPubkey : null;
  state.feedMode = 'own-posts';
  document.body.classList.add('videos-feed-mode-own-posts');
  document.body.classList.remove('videos-feed-mode-games', 'videos-feed-mode-live-tv');
  ensureOwnPostsBackButton();

  globalAutoplayEnabled = true;
  updateGlobalStopClass();
  forceFullFeedRerender();
  globalAutoplayEnabled = true;
  updateGlobalStopClass();

  if (resolvedStartId) {
    requestAnimationFrame(() => scrollOwnPostsFeedToStart(state.ownPostsVideos[0]?.id || resolvedStartId));
  }

  console.log('[VIDEOS] Own posts feed mode ON', {
    count: state.ownPostsVideos.length,
    start: state.ownPostsStartId,
    returnSource: state.ownPostsReturnSource,
  });
  return true;
}

function exitOwnPostsFeedMode(options = {}) {
  if (state.feedMode !== 'own-posts') {
    ensureOwnPostsBackButton();
    return false;
  }
  const reopenProfile = !!options.reopenProfile;
  const returnSource = state.ownPostsReturnSource || 'personal';
  const returnPubkey = state.ownPostsReturnPubkey || '';
  state.feedMode = 'all';
  state.ownPostsVideos = [];
  state.ownPostsStartId = null;
  state.ownPostsReturnSource = 'personal';
  state.ownPostsReturnPubkey = null;
  document.body.classList.remove('videos-feed-mode-own-posts');
  ensureOwnPostsBackButton();
  forceFullFeedRerender();
  if (reopenProfile) {
    if (returnSource === 'public' && returnPubkey) {
      reopenPublicProfilePanel(returnPubkey);
    } else {
      reopenPersonalProfilePanel();
    }
  } else {
    resumeCenteredFeedVideo();
  }
  console.log('[VIDEOS] Own posts feed mode OFF', { reopenProfile, returnSource });
  return true;
}

function enterGamesFeedMode() {
  if (state.feedMode === 'own-posts') {
    state.ownPostsVideos = [];
    state.ownPostsStartId = null;
    state.ownPostsReturnSource = 'personal';
    state.ownPostsReturnPubkey = null;
    document.body.classList.remove('videos-feed-mode-own-posts');
  }
  state.feedMode = 'games';
  document.body.classList.add('videos-feed-mode-games');
  document.body.classList.remove('videos-feed-mode-live-tv', 'videos-feed-mode-own-posts');
  ensureOwnPostsBackButton();
  forceFullFeedRerender();
  syncTopFeedTab('games');
  console.log('[VIDEOS] Games feed mode ON', { count: getDisplayVideos().length });
  return true;
}

function exitGamesFeedMode() {
  if (state.feedMode !== 'games') return false;
  state.feedMode = 'all';
  document.body.classList.remove('videos-feed-mode-games');
  syncTopFeedTab('feed');
  forceFullFeedRerender();
  console.log('[VIDEOS] Games feed mode OFF');
  return true;
}

// חלק פיד במעקב (videos.js) – מציג רק סרטונים/תמונות ממשתמשים שהמשתמש עוקב אחריהם (קאש + P2P/טורנט + Blossom) | HYPER CORE TECH
function openFollowingFeedMode() {
  if (state.feedMode === 'own-posts') {
    state.ownPostsVideos = [];
    state.ownPostsStartId = null;
    document.body.classList.remove('videos-feed-mode-own-posts');
  }
  if (state.feedMode === 'games') document.body.classList.remove('videos-feed-mode-games');
  if (state.feedMode === 'live-tv') document.body.classList.remove('videos-feed-mode-live-tv');
  state.feedMode = 'following';
  document.body.classList.add('videos-feed-mode-following');
  ensureOwnPostsBackButton();
  forceFullFeedRerender();
  const displayNow = getDisplayVideos();
  if (!displayNow.length && selectors.status) {
    const followed = getFollowedPubkeySet();
    selectors.status.textContent = followed.size
      ? 'אין עדיין סרטונים ממשתמשים שאתה עוקב אחריהם'
      : 'עדיין אינך עוקב אחרי משתמשים — לחץ + עקוב על יוצר כדי לראות כאן את הסרטונים שלו';
    selectors.status.style.display = 'block';
  }
  // רענון רקע ממוקד מה־relays לפי רשימת הנעקבים (משלים סרטונים שלא היו עדיין בקאש המקומי) | HYPER CORE TECH
  const App = window.NostrApp || {};
  const followedList = Array.from(getFollowedPubkeySet());
  if (followedList.length && App.pool && Array.isArray(App.relayUrls) && App.relayUrls.length) {
    Promise.resolve(App.pool.querySync(App.relayUrls, { kinds: [1], authors: followedList, limit: 80 }))
      .then((events) => {
        if (!Array.isArray(events) || !events.length) return;
        const existingIds = new Set((state.videos || []).map((v) => v && v.id));
        const parsed = typeof buildOwnPostsVideosFromEvents === 'function'
          ? buildOwnPostsVideosFromEvents(events)
          : [];
        let added = 0;
        parsed.forEach((v) => {
          if (!v || !v.id || existingIds.has(v.id)) return;
          if (isGeneralFeedVideo(v) && !isMediaUnavailable(v) && !isVideoAuthorSuppressed(v)) {
            state.videos.push(v);
            existingIds.add(v.id);
            added += 1;
          }
        });
        if (added > 0) {
          state.videos.sort((a, b) => getVideoCreatedAt(b) - getVideoCreatedAt(a));
          saveFeedCache(state.videos);
          if (state.feedMode === 'following') {
            forceFullFeedRerender();
          }
        }
      })
      .catch(() => {});
  }
  console.log('[VIDEOS] Following feed mode ON', { count: displayNow.length, followedCount: followedList.length });
  return true;
}

function exitFollowingFeedMode() {
  if (state.feedMode !== 'following') return false;
  state.feedMode = 'all';
  document.body.classList.remove('videos-feed-mode-following');
  syncTopFeedTab('feed');
  forceFullFeedRerender();
  console.log('[VIDEOS] Following feed mode OFF');
  return true;
}

async function refreshLiveTvFeed() {
  const App = window.NostrApp || {};
  if (typeof App.getLiveTvFeedVideos === 'function') {
    state.liveTvVideos = await App.getLiveTvFeedVideos();
  } else {
    state.liveTvVideos = [];
  }
  if (state.feedMode === 'live-tv') {
    forceFullFeedRerender();
  }
}

function appendLiveTvChannelToFeed(video) {
  if (!video || !video.id || state.feedMode !== 'live-tv') return;
  if (!Array.isArray(state.liveTvVideos)) state.liveTvVideos = [];
  if (state.liveTvVideos.some((v) => v && v.id === video.id)) return;
  video.liveChannelNumber = state.liveTvVideos.length + 1;
  state.liveTvVideos.push(video);
  if (!selectors.stream) return;
  try {
    const { card, mediaReadyPromise } = renderVideoCard(video);
    // רק אחרי מדיה מוכנה — בלי כרטיסיית LIVE ריקה | HYPER CORE TECH
    mediaReadyPromise.then(() => {
      if (state.feedMode !== 'live-tv') return;
      if (!card.isConnected) {
        mountCard(card);
        markCardMediaReady(card);
      }
    }).catch((err) => {
      try { handleCardMediaFailure(card, video.id, err); } catch (_) {}
    });
  } catch (err) {
    console.warn('[VIDEOS] appendLiveTvChannelToFeed failed', err);
  }
}

window.appendLiveTvChannelToFeed = appendLiveTvChannelToFeed;

function removeLiveTvCardFromFeed(mediaDivOrId) {
  let id = '';
  let card = null;
  if (typeof mediaDivOrId === 'string') {
    id = mediaDivOrId;
    card = selectors.stream && selectors.stream.querySelector(`.videos-feed__card[data-event-id="${id}"]`);
  } else if (mediaDivOrId && mediaDivOrId.closest) {
    card = mediaDivOrId.closest('.videos-feed__card');
    id = (card && card.getAttribute('data-event-id')) || '';
  }
  if (id && Array.isArray(state.liveTvVideos)) {
    state.liveTvVideos = state.liveTvVideos.filter((v) => v && v.id !== id);
  }
  if (card) card.remove();
}

async function enterLiveTvFeedMode() {
  if (enterLiveTvFeedMode._loading) return true;
  enterLiveTvFeedMode._loading = true;
  try {
    // יוצאים ממצב משחקים / פוסטים שלי אם פתוח – בלי לגעת בפיד הראשי (all) | HYPER CORE TECH
    if (state.feedMode === 'games') {
      document.body.classList.remove('videos-feed-mode-games');
    }
    if (state.feedMode === 'own-posts') {
      state.ownPostsVideos = [];
      state.ownPostsStartId = null;
      document.body.classList.remove('videos-feed-mode-own-posts');
      ensureOwnPostsBackButton();
    }

    // פיד LIVE תמיד מתחיל ב־PLAY | HYPER CORE TECH
    globalAutoplayEnabled = true;
    updateGlobalStopClass();

    // רק הודעת סטטוס – לא מוסיפים class LIVE ולא מוחקים את פיד הבית עד שהערוצים מוכנים | HYPER CORE TECH
    if (selectors.status) {
      selectors.status.textContent = 'טוען ערוצים...';
      selectors.status.style.display = 'block';
    }

    let loaded = [];
    const App = window.NostrApp || {};
    try {
      // רק ערוצים שעברו בדיקה מוצגים | HYPER CORE TECH
      if (typeof App.getReadyLiveTvFeedVideos === 'function') {
        loaded = await App.getReadyLiveTvFeedVideos(10);
      } else {
        if (typeof App.warmInitialLiveTvHealth === 'function') {
          await App.warmInitialLiveTvHealth(16);
        }
        if (typeof App.getLiveTvFeedVideos === 'function') {
          loaded = await App.getLiveTvFeedVideos();
        } else {
          loaded = [];
        }
      }
    } catch (err) {
      console.warn('[VIDEOS] LIVE TV catalog failed', err);
      loaded = [];
    }

    // מעבר ל־IPTV רק עכשיו – class + החלפת DOM ביחד | HYPER CORE TECH
    state.liveTvVideos = Array.isArray(loaded) ? loaded : [];
    state.feedMode = 'live-tv';
    document.body.classList.add('videos-feed-mode-live-tv');
    document.body.classList.remove('videos-feed-mode-own-posts', 'videos-feed-mode-games');
    syncTopFeedTab('iptv');
    ensureOwnPostsBackButton();

    globalAutoplayEnabled = true;
    updateGlobalStopClass();
    forceFullFeedRerender();
    // אחרי רינדור – כופים PLAY שוב (pauseAllFeedVideos הישן שבר את זה) | HYPER CORE TECH
    globalAutoplayEnabled = true;
    updateGlobalStopClass();
    requestAnimationFrame(() => {
      globalAutoplayEnabled = true;
      updateGlobalStopClass();
      const first = selectors.stream && selectors.stream.querySelector('.videos-feed__media[data-media-type="hls-live"]');
      if (first) playHlsLiveMedia(first);
    });
    console.log('[VIDEOS] LIVE TV feed mode ON', { count: getDisplayVideos().length });
    return true;
  } finally {
    enterLiveTvFeedMode._loading = false;
  }
}

function exitLiveTvFeedMode() {
  if (state.feedMode !== 'live-tv') return false;
  state.feedMode = 'all';
  document.body.classList.remove('videos-feed-mode-live-tv');
  syncTopFeedTab('feed');
  forceFullFeedRerender();
  console.log('[VIDEOS] LIVE TV feed mode OFF');
  return true;
}

function openLiveTvFeed() {
  if (state.feedMode === 'live-tv') {
    refreshLiveTvFeed();
    return true;
  }
  enterLiveTvFeedMode();
  return true;
}

function closeLiveTvFeed() {
  return exitLiveTvFeedMode();
}

function hideGamesCatalog() {
  const gamesPanel = document.getElementById('gamesPanel');
  const gamesFrame = document.getElementById('gamesPanelFrame');
  if (!gamesPanel || gamesPanel.hidden) return false;
  gamesPanel.hidden = true;
  gamesPanel.setAttribute('hidden', '');
  document.body.classList.remove('games-catalog-open');
  if (gamesFrame) gamesFrame.src = '';
  return true;
}

function syncTopFeedTab(mode) {
  document.querySelectorAll('[data-top-tab]').forEach((btn) => {
    const on = btn.getAttribute('data-top-tab') === mode;
    btn.classList.toggle('is-active', on);
  });
}

function bindTopFeedTabs() {
  if (document.documentElement.dataset.topTabsBound === '1') return;
  document.documentElement.dataset.topTabsBound = '1';
  document.querySelectorAll('[data-top-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-top-tab');
      if (tab === 'games') {
        openGamesPanel('./games.html');
        syncTopFeedTab('games');
        return;
      }
      hideGamesCatalog();
      try { resumeCenteredFeedVideo(); } catch (_) {}
      if (state.feedMode === 'games') exitGamesFeedMode();
      else if (state.feedMode === 'live-tv') exitLiveTvFeedMode();
      syncTopFeedTab('feed');
    });
  });
  const liveBtn = document.getElementById('topBarLiveWatch');
  if (liveBtn) {
    liveBtn.addEventListener('click', () => {
      hideGamesCatalog();
      const App = window.NostrApp || {};
      if (typeof App.openLiveWatchHub === 'function') App.openLiveWatchHub();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindTopFeedTabs);
} else {
  bindTopFeedTabs();
}

function ensureNzpPanel() {
  let panel = document.getElementById('nzpPanel');
  let frame = document.getElementById('nzpPanelFrame');
  if (panel && frame) {
    bindNzpPanelChrome();
    return panel;
  }
  if (!document.getElementById('nzp-panel-css')) {
    const link = document.createElement('link');
    link.id = 'nzp-panel-css';
    link.rel = 'stylesheet';
    link.href = './styles/nzp-panel.css?v=20260916nzp14';
    document.head.appendChild(link);
  }
  panel = document.createElement('div');
  panel.id = 'nzpPanel';
  panel.className = 'nzp-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="nzp-panel__bar">
      <button type="button" class="nzp-panel__back" id="nzpPanelClose" aria-label="חזרה">
        <i class="fa-solid fa-chevron-right"></i>
      </button>
      <span class="nzp-panel__title">NZ:P</span>
      <button type="button" class="nzp-panel__fs" id="nzpPanelFullscreen">מסך מלא</button>
    </div>
    <iframe class="nzp-panel__frame" id="nzpPanelFrame" src="" allow="autoplay; fullscreen; gamepad; keyboard-map; encrypted-media" allowfullscreen></iframe>
  `;
  document.body.appendChild(panel);
  bindNzpPanelChrome();
  return panel;
}

function bindNzpPanelChrome() {
  const nzpClose = document.getElementById('nzpPanelClose');
  const nzpFs = document.getElementById('nzpPanelFullscreen');
  const panel = document.getElementById('nzpPanel');
  if (nzpClose && nzpClose.dataset.bound !== '1') {
    nzpClose.dataset.bound = '1';
    nzpClose.addEventListener('click', () => handleNzpBack());
  }
  if (nzpFs && nzpFs.dataset.bound !== '1') {
    nzpFs.dataset.bound = '1';
    nzpFs.addEventListener('click', () => toggleNzpFullscreen());
  }
  if (panel && panel.dataset.touchLock !== '1') {
    panel.dataset.touchLock = '1';
    panel.addEventListener('touchmove', (event) => {
      const frame = document.getElementById('nzpPanelFrame');
      if (frame && event.target === frame) return;
      event.preventDefault();
    }, { passive: false });
  }
  if (document.documentElement.dataset.nzpFsBound !== '1') {
    document.documentElement.dataset.nzpFsBound = '1';
    document.addEventListener('fullscreenchange', syncNzpFsClass);
  }
  bindLeaveNzpModal();
}

function freezeFeedForNzp() {
  try { pauseAllFeedVideos({ muteFeed: true }); } catch (_) {}
  try { setFeedWarmupPaused(true); } catch (_) {}
}

function unfreezeFeedForNzp() {
  try { maybeResumeFeedAfterChat(); } catch (_) {}
  try { resumeCenteredFeedVideo(); } catch (_) {}
}

function openNzpGame() {
  const panel = ensureNzpPanel();
  const frame = document.getElementById('nzpPanelFrame');
  if (!panel || !frame) return false;
  closeGamesPanelKeepNzp();
  panel.classList.remove('is-playing', 'is-fs');
  panel.hidden = false;
  panel.removeAttribute('hidden');
  document.body.classList.add('nzp-open');
  document.documentElement.classList.add('nzp-open');
  freezeFeedForNzp();
  const title = panel.querySelector('.nzp-panel__title');
  if (title) title.textContent = 'NZ:P';
  frame.src = './nzp-multiplayer.html?v=20260916nzp15';
  return true;
}

const KART_GAME_URL = 'https://theicd.github.io/SOS--GAME03-BY-kart-royale/';
const KART_OPEN_LINES = [
  (name) => `${name} פתח מרוץ קארטינג. נשאר מקום על הגריד.`,
  (name) => `ארבעה קארטים, מפה אחת, ${name} כבר על הגז. נכנסים?`,
  (name) => `המרוץ של ${name} עלה. מי שלא נכנס עכשיו רואה את הזנב.`,
  (name) => `${name} הדליק מרוץ רשת. הכיסא הפנוי לא מחכה.`,
];

function kartPlayerName() {
  const App = window.NostrApp || {};
  const raw = App.profile?.name || App.profile?.display_name || '';
  return String(raw).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
}

function kartGameUrl() {
  const url = new URL(KART_GAME_URL);
  const name = kartPlayerName();
  if (name) url.searchParams.set('name', name);
  return url.toString();
}

function openKartGame() {
  const panel = ensureNzpPanel();
  const frame = document.getElementById('nzpPanelFrame');
  if (!panel || !frame) return false;
  closeGamesPanelKeepNzp();
  panel.classList.remove('is-playing', 'is-fs');
  panel.hidden = false;
  panel.removeAttribute('hidden');
  document.body.classList.add('nzp-open');
  document.documentElement.classList.add('nzp-open');
  freezeFeedForNzp();
  const title = panel.querySelector('.nzp-panel__title');
  if (title) title.textContent = 'Kart';
  frame.src = kartGameUrl();
  return true;
}

const CHESS_GAME_URL = 'https://theicd.github.io/SOS-rork-medieval-3d-chess/';
const CHESS_OPEN_LINES = [
  (name) => `${name} פתח משחק שחמט. הלוח מחכה ליריב.`,
  (name) => `${name} כבר על הלוח. נכנסים למשחק, או למחשב עד שמישהו מגיע.`,
  (name) => `המשחק של ${name} עלה. חמש דקות להיכנס במקום המחשב.`,
  (name) => `${name} הדליק שחמט רשת. המהלך הראשון עליך.`,
];

function chessPlayerName() {
  const App = window.NostrApp || {};
  const raw = App.profile?.name || App.profile?.display_name || '';
  return String(raw).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20);
}

function chessGameUrl() {
  const url = new URL(CHESS_GAME_URL);
  const name = chessPlayerName();
  if (name) url.searchParams.set('name', name);
  return url.toString();
}

function openChessGame() {
  const panel = ensureNzpPanel();
  const frame = document.getElementById('nzpPanelFrame');
  if (!panel || !frame) return false;
  closeGamesPanelKeepNzp();
  panel.classList.remove('is-playing', 'is-fs');
  panel.hidden = false;
  panel.removeAttribute('hidden');
  document.body.classList.add('nzp-open');
  document.documentElement.classList.add('nzp-open');
  freezeFeedForNzp();
  const title = panel.querySelector('.nzp-panel__title');
  if (title) title.textContent = 'Chess';
  frame.src = chessGameUrl();
  return true;
}

async function announceChessMatch() {
  const App = window.NostrApp || {};
  if (App.ApprovalGate && !App.ApprovalGate.check('post_create').ok) return;
  const relays = Array.isArray(App.relayUrls) ? App.relayUrls.filter(Boolean) : [];
  if (!App.pool || !App.publicKey || !App.privateKey || typeof App.finalizeEvent !== 'function' || !relays.length) return;
  try {
    if (sessionStorage.getItem('sos_chess_announced') === '1') return;
  } catch (_) {}
  const name = chessPlayerName() || 'שחקן';
  const line = CHESS_OPEN_LINES[Math.floor(Math.random() * CHESS_OPEN_LINES.length)](name);
  const tags = [['t', 'game-embed'], ['media', 'text/html', CHESS_GAME_URL]];
  if (App.NETWORK_TAG) tags.push(['t', App.NETWORK_TAG]);
  try {
    const signed = App.finalizeEvent({
      kind: 1,
      pubkey: App.publicKey,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: `${line}\n${CHESS_GAME_URL}`,
    }, App.privateKey);
    await App.pool.publish(relays, signed);
    try { sessionStorage.setItem('sos_chess_announced', '1'); } catch (_) {}
    if (typeof App.onVideoPostPublished === 'function') App.onVideoPostPublished(signed);
  } catch (err) {
    console.warn('[CHESS] announce failed', err);
  }
}

async function announceKartRace() {
  const App = window.NostrApp || {};
  if (App.ApprovalGate && !App.ApprovalGate.check('post_create').ok) return;
  const relays = Array.isArray(App.relayUrls) ? App.relayUrls.filter(Boolean) : [];
  if (!App.pool || !App.publicKey || !App.privateKey || typeof App.finalizeEvent !== 'function' || !relays.length) return;
  try {
    if (sessionStorage.getItem('sos_kart_announced') === '1') return;
  } catch (_) {}
  const name = kartPlayerName() || 'שחקן';
  const line = KART_OPEN_LINES[Math.floor(Math.random() * KART_OPEN_LINES.length)](name);
  const tags = [['t', 'game-embed'], ['media', 'text/html', KART_GAME_URL]];
  if (App.NETWORK_TAG) tags.push(['t', App.NETWORK_TAG]);
  try {
    const signed = App.finalizeEvent({
      kind: 1,
      pubkey: App.publicKey,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: `${line}\n${KART_GAME_URL}`,
    }, App.privateKey);
    await App.pool.publish(relays, signed);
    try { sessionStorage.setItem('sos_kart_announced', '1'); } catch (_) {}
    if (typeof App.onVideoPostPublished === 'function') App.onVideoPostPublished(signed);
  } catch (err) {
    console.warn('[KART] announce failed', err);
  }
}

function closeNzpGame() {
  const panel = document.getElementById('nzpPanel');
  const frame = document.getElementById('nzpPanelFrame');
  if (!panel || panel.hidden) return false;
  panel.hidden = true;
  panel.setAttribute('hidden', '');
  panel.classList.remove('is-playing', 'is-fs');
  if (frame) frame.src = '';
  document.body.classList.remove('nzp-open');
  document.documentElement.classList.remove('nzp-open');
  if (document.fullscreenElement) {
    try { document.exitFullscreen(); } catch (_) {}
  }
  hideLeaveNzpModal(false);
  unfreezeFeedForNzp();
  return true;
}

let leaveNzpPendingItem = null;
let leaveNzpDialogBusy = false;

function bindLeaveNzpModal() {
  const modal = document.getElementById('leaveNzpModal') || ensureLeaveNzpModal();
  if (!modal || modal.dataset.bound === '1') return modal;
  modal.dataset.bound = '1';
  modal.addEventListener('click', (event) => {
    if (event.target === modal) {
      hideLeaveNzpModal(false);
      return;
    }
    const btn = event.target.closest('[data-leave-nzp]');
    if (!btn) return;
    hideLeaveNzpModal(btn.getAttribute('data-leave-nzp') === 'leave');
  });
  return modal;
}

function ensureLeaveNzpModal() {
  let modal = document.getElementById('leaveNzpModal');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = 'leaveNzpModal';
  modal.className = 'leave-share-modal';
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `
    <div class="leave-share-modal__card" role="dialog" aria-modal="true" aria-labelledby="leaveNzpTitle">
      <div class="leave-share-modal__icon" aria-hidden="true"><i class="fa-solid fa-gamepad"></i></div>
      <h3 class="leave-share-modal__title" id="leaveNzpTitle">לצאת מהמשחק?</h3>
      <p class="leave-share-modal__text">החדר ייסגר והמשחק ייעצר.</p>
      <div class="leave-share-modal__actions">
        <button type="button" class="leave-share-modal__btn leave-share-modal__btn--stay" data-leave-nzp="stay">המשך לשחק</button>
        <button type="button" class="leave-share-modal__btn leave-share-modal__btn--leave" data-leave-nzp="leave">יציאה</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  return modal;
}

function hideLeaveNzpModal(confirmed) {
  const modal = document.getElementById('leaveNzpModal');
  if (modal) {
    modal.classList.remove('is-visible');
    modal.setAttribute('aria-hidden', 'true');
  }
  leaveNzpDialogBusy = false;
  const pending = leaveNzpPendingItem;
  leaveNzpPendingItem = null;
  if (!confirmed) return;
  closeNzpGame();
  if (pending && pending.getAttribute && pending.getAttribute('data-nav') === 'videos') return;
  if (pending) {
    window.setTimeout(() => {
      try { pending.click(); } catch (_) {}
    }, 40);
  }
}

function requestCloseNzpGame(pendingItem) {
  if (!isNzpFeedHoldActive()) {
    closeNzpGame();
    return;
  }
  if (leaveNzpDialogBusy) return;
  leaveNzpPendingItem = pendingItem || null;
  leaveNzpDialogBusy = true;
  const modal = bindLeaveNzpModal();
  if (!modal) {
    closeNzpGame();
    return;
  }
  modal.classList.add('is-visible');
  modal.setAttribute('aria-hidden', 'false');
}

function handleNzpBack() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  requestCloseNzpGame(null);
}

function syncNzpFsClass() {
  const panel = document.getElementById('nzpPanel');
  if (!panel) return;
  panel.classList.toggle('is-fs', !!document.fullscreenElement);
}

function markNzpPlaying() {
  const panel = document.getElementById('nzpPanel');
  if (panel) panel.classList.add('is-playing');
}

function toggleNzpFullscreen() {
  const panel = document.getElementById('nzpPanel');
  if (!panel) return;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  const target = panel.requestFullscreen ? panel : document.documentElement;
  target.requestFullscreen?.().catch(() => {});
}

function closeGamesPanelKeepNzp() {
  const gamesPanel = document.getElementById('gamesPanel');
  const gamesFrame = document.getElementById('gamesPanelFrame');
  if (gamesPanel && !gamesPanel.hidden) {
    gamesPanel.hidden = true;
    if (gamesFrame) gamesFrame.src = '';
  }
}

function resolveGamesPanelUrl(href = './games.html') {
  const raw = String(href || './games.html').trim() || './games.html';
  try {
    const url = new URL(raw, window.location.href);
    url.searchParams.set('embedded', '1');
    return `${url.pathname}${url.search}${url.hash}`;
  } catch (_) {
    if (raw.includes('embedded=1')) return raw;
    if (raw.includes('#')) {
      return raw.replace('#', '?embedded=1#');
    }
    return raw.includes('?') ? `${raw}&embedded=1` : `${raw}?embedded=1`;
  }
}

function openGamesPanel(href = './games.html') {
  const raw = String(href || './games.html');
  let hash = '';
  try {
    hash = new URL(raw, window.location.href).hash.replace(/^#/, '').toLowerCase();
  } catch (_) {
    hash = String(raw.split('#')[1] || '').toLowerCase();
  }

  if (hash === 'doom') {
    window.open('./doom-multiplayer.html', 'doomGame', 'width=1200,height=800');
    return true;
  }
  if (hash === 'nzp') {
    openNzpGame();
    return true;
  }
  if (hash === 'kart') {
    openKartGame();
    return true;
  }
  if (hash === 'chess') {
    openChessGame();
    return true;
  }
  if (hash === 'trivia') {
    if (typeof window.NostrApp?.openTriviaGame === 'function') {
      window.NostrApp.openTriviaGame();
    }
    return true;
  }

  // סגירת iframe ישן אם נשאר פתוח | HYPER CORE TECH
  const gamesPanel = document.getElementById('gamesPanel');
  const gamesFrame = document.getElementById('gamesPanelFrame');
  if (!gamesPanel || !gamesFrame) {
    window.location.href = './netplay/index.html';
    return true;
  }
  if (state.feedMode === 'live-tv') exitLiveTvFeedMode();
  if (state.feedMode === 'own-posts') exitOwnPostsFeedMode();
  if (state.feedMode === 'games') exitGamesFeedMode();
  if (state.feedMode === 'following') exitFollowingFeedMode();
  try { pauseAllFeedVideos({ muteFeed: true }); } catch (_) {}
  const nextSrc = new URL('./netplay/index.html?embedded=1&v=20261031trim1', window.location.href).href;
  if (!String(gamesFrame.src || '').includes('netplay/index.html')) {
    gamesFrame.src = nextSrc;
  }
  gamesPanel.hidden = false;
  gamesPanel.removeAttribute('hidden');
  document.body.classList.add('games-catalog-open');
  syncTopFeedTab('games');
  return true;
}

function closeGamesPanel() {
  let closed = false;
  const gamesPanel = document.getElementById('gamesPanel');
  const gamesFrame = document.getElementById('gamesPanelFrame');
  if (gamesPanel && !gamesPanel.hidden) {
    gamesPanel.hidden = true;
    if (gamesFrame) gamesFrame.src = '';
    closed = true;
    console.log('[VIDEOS] Games panel closed');
  }
  if (closeNzpGame()) closed = true;
  if (exitGamesFeedMode()) closed = true;
  if (exitLiveTvFeedMode()) closed = true;
  if (exitOwnPostsFeedMode()) closed = true;
  return closed;
}

function getSharedGamePosts() {
  return (Array.isArray(state.videos) ? state.videos : [])
    .filter((video) => video && video.gameUrl)
    .map((video) => ({
      id: video.id,
      gameUrl: video.gameUrl,
      content: video.content || '',
      authorName: video.authorName || 'משתמש',
      authorPicture: video.authorPicture || '',
      authorInitials: video.authorInitials || '',
      pubkey: video.pubkey || '',
      createdAt: video.createdAt || getVideoCreatedAt(video) || 0,
      source: 'feed',
    }));
}

// חלק שידור חי P2P (videos.js) – הכנסת כרטיס LIVE לפיד רק אחרי וידאו מאומת | HYPER CORE TECH
function upsertP2pLiveFeedCard(room) {
  if (!room || !room.roomId || !room.owner) return;
  if (!room.streamReady) {
    console.log('[videos] skip LIVE card — stream not verified', room.roomId);
    return;
  }
  const safeId = room.cardId || `p2plive-${String(room.roomId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96)}`;
  const pending = (window.NostrApp && window.NostrApp._p2pLivePendingStreams)
    ? window.NostrApp._p2pLivePendingStreams.get(safeId)
    : null;
  if (!pending) {
    console.log('[videos] skip LIVE card — missing pending MediaStream', safeId);
    return;
  }
  const app = window.NostrApp || {};
  const profile = (app.profileCache instanceof Map)
    ? (app.profileCache.get(room.owner) || app.profileCache.get(String(room.owner).toLowerCase()) || {})
    : {};
  const authorName = String(room.name || profile.name || profile.display_name || '').trim() || String(room.owner).slice(0, 8);
  const authorPicture = String(room.picture || profile.picture || '').trim();
  const video = {
    id: safeId,
    pubkey: room.owner,
    content: room.title || 'שידור חי',
    authorName,
    authorInitials: authorName.slice(0, 2).toUpperCase() || 'LV',
    authorPicture,
    createdAt: Math.floor(Date.now() / 1000),
    p2pLive: true,
    p2pLiveOwner: room.owner,
    p2pLiveSlug: room.slug || 'live',
    p2pLiveRoomId: room.roomId,
    p2pLiveStreamReady: true,
    p2pLiveGroup: room.group || '',
  };
  upsertVideoInState(video, { forceShow: true, immediate: true });

    // עדכון אווטאר/שם בכרטיס קיים אחרי fetchProfile | HYPER CORE TECH
  try {
    const media = Array.from(document.querySelectorAll('.videos-feed__media[data-live-room-id]'))
      .find((m) => m.dataset.liveRoomId === room.roomId);
    const card = media && media.closest('.videos-feed__card');
    if (card && (authorPicture || authorName)) {
      const avBtn = card.querySelector('[data-author-button], .videos-feed__author');
      if (avBtn && authorPicture) {
        let img = avBtn.querySelector('img');
        if (!img) {
          img = document.createElement('img');
          avBtn.innerHTML = '';
          avBtn.appendChild(img);
        }
        img.src = authorPicture;
        img.alt = authorName;
      }
      const nameEl = card.querySelector('.videos-feed__author-name, [data-author-name]');
      if (nameEl && authorName) nameEl.textContent = authorName;
    }
  } catch (_) {}

  if (room._profileResolved) return;

  if (typeof app.fetchProfile === 'function') {
    app.fetchProfile(room.owner).then((p) => {
      if (!p) return;
      const nextName = String(p.name || p.display_name || room.name || '').trim();
      const nextPic = String(p.picture || room.picture || '').trim();
      if (nextName === authorName && nextPic === authorPicture) return;
      upsertP2pLiveFeedCard({
        ...room,
        name: nextName,
        picture: nextPic,
        streamReady: true,
        cardId: safeId,
        _profileResolved: true
      });
    }).catch(() => null);
  }
}

function markP2pLiveEnded(roomId, message, detail) {
  const rid = String(roomId || '');
  if (!rid) return;
  const msg = String(message || 'השידור הסתיים');
  document.querySelectorAll('.videos-feed__media[data-media-type="p2p-live"]').forEach((media) => {
    if (media.dataset.liveRoomId !== rid) return;
    const videoEl = media.querySelector('video');
    if (videoEl) {
      try { videoEl.pause(); } catch (_) {}
      try { videoEl.removeAttribute('src'); videoEl.srcObject = null; videoEl.load(); } catch (_) {}
    }
    media.classList.add('videos-p2p-live--ended');
    media.dataset.state = 'ended';
    let overlay = media.querySelector('.videos-p2p-live-ended');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'videos-p2p-live-ended';
      overlay.innerHTML = `
        <div class="videos-p2p-live-ended__card">
          <i class="fa-solid fa-circle-stop" aria-hidden="true"></i>
          <strong>${msg}</strong>
          <span>${detail ? String(detail) : 'המשדר סיים את השידור החי'}</span>
        </div>`;
      media.appendChild(overlay);
    }
    const hint = media.querySelector('.videos-p2p-live-hint');
    if (hint) hint.hidden = true;
    const badge = media.querySelector('.videos-p2p-live-badge');
    if (badge) badge.classList.add('is-off');
  });
  try {
    const app = window.NostrApp;
    if (app && app._p2pLivePendingStreams instanceof Map) {
      const safeId = `p2plive-${rid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96)}`;
      app._p2pLivePendingStreams.delete(safeId);
    }
  } catch (_) {}
}

function showTransientFeedHint(message) {
  const text = String(message || '').trim();
  if (!text) return;
  let el = document.getElementById('videosTransientHint');
  if (!el) {
    el = document.createElement('div');
    el.id = 'videosTransientHint';
    el.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:9500;max-width:min(92vw,420px);padding:10px 14px;border-radius:12px;background:rgba(0,0,0,.88);color:#fff;font-size:13px;font-weight:700;text-align:center;border:1px solid rgba(0,175,255,.35);pointer-events:none;';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(showTransientFeedHint._t);
  showTransientFeedHint._t = setTimeout(() => {
    try { el.hidden = true; } catch (_) {}
  }, 4200);
}

// חשיפה גלובלית לפאנל משחקים + LIVE TV | HYPER CORE TECH
window.closeGamesPanel = closeGamesPanel;
window.openGamesPanel = openGamesPanel;
window.openNzpGame = openNzpGame;
window.openKartGame = openKartGame;
window.openChessGame = openChessGame;
window.closeNzpGame = closeNzpGame;
window.requestCloseNzpGame = requestCloseNzpGame;
window.exitGamesFeedMode = exitGamesFeedMode;
window.enterGamesFeedMode = enterGamesFeedMode;
window.openLiveTvFeed = openLiveTvFeed;
window.closeLiveTvFeed = closeLiveTvFeed;
window.exitLiveTvFeedMode = exitLiveTvFeedMode;
window.enterLiveTvFeedMode = enterLiveTvFeedMode;
window.enterOwnPostsFeedMode = enterOwnPostsFeedMode;
window.exitOwnPostsFeedMode = exitOwnPostsFeedMode;
window.openFollowingFeedMode = openFollowingFeedMode;
window.exitFollowingFeedMode = exitFollowingFeedMode;
window.refreshLiveTvFeed = refreshLiveTvFeed;
window.getSharedGamePosts = getSharedGamePosts;
window.softRefreshVideosFeed = softRefreshVideosFeed;
window.resumeCenteredFeedVideo = resumeCenteredFeedVideo;
window.recoverFeedUiAfterCall = recoverFeedUiAfterCall;
window.handleHomeButtonAction = handleHomeButtonAction;
window.clearHomeRefreshArm = clearHomeRefreshArm;
window.isOnVideosFeedPage = isOnVideosFeedPage;
{
  const AppRef = window.NostrApp || (window.NostrApp = {});
  AppRef.closeGamesPanel = closeGamesPanel;
  AppRef.openGamesPanel = openGamesPanel;
  AppRef.openNzpGame = openNzpGame;
  AppRef.openKartGame = openKartGame;
  AppRef.openChessGame = openChessGame;
  AppRef.closeNzpGame = closeNzpGame;
  AppRef.requestCloseNzpGame = requestCloseNzpGame;
  AppRef.exitGamesFeedMode = exitGamesFeedMode;
  AppRef.enterGamesFeedMode = enterGamesFeedMode;
  AppRef.openLiveTvFeed = openLiveTvFeed;
  AppRef.closeLiveTvFeed = closeLiveTvFeed;
  AppRef.exitLiveTvFeedMode = exitLiveTvFeedMode;
  AppRef.enterLiveTvFeedMode = enterLiveTvFeedMode;
  AppRef.enterOwnPostsFeedMode = enterOwnPostsFeedMode;
  AppRef.exitOwnPostsFeedMode = exitOwnPostsFeedMode;
  AppRef.openFollowingFeedMode = openFollowingFeedMode;
  AppRef.exitFollowingFeedMode = exitFollowingFeedMode;
  AppRef.getExploreVideos = function getExploreVideos() {
    const all = Array.isArray(state.videos) ? state.videos : [];
    return sortVideosByCreatedAtDesc(
      all.filter((v) => isGeneralFeedVideo(v) && !isMediaUnavailable(v) && !isVideoAuthorSuppressed(v))
    );
  };
  AppRef.jumpToFeedVideo = function jumpToFeedVideo(videoId, seekSec) {
    if (!videoId) return false;
    if (state.feedMode === 'games') exitGamesFeedMode();
    else if (state.feedMode === 'live-tv') exitLiveTvFeedMode();
    else if (state.feedMode === 'own-posts') exitOwnPostsFeedMode({ reopenProfile: false });
    else if (state.feedMode === 'following') exitFollowingFeedMode();
    const card = selectors.stream && selectors.stream.querySelector(`.videos-feed__card[data-event-id="${videoId}"]`);
    if (card) {
      try { card.scrollIntoView({ behavior: 'instant', block: 'start' }); } catch (_) { card.scrollIntoView(); }
      const v = card.querySelector('video');
      if (v) {
        const applySeek = () => {
          try {
            if (seekSec > 0) v.currentTime = Math.max(0, Number(seekSec) - 0.25);
            v.play().catch(() => {});
          } catch (_) {}
        };
        if (v.readyState >= 1) applySeek();
        else v.addEventListener('loadedmetadata', applySeek, { once: true });
      }
      return true;
    }
    const list = AppRef.getExploreVideos();
    const found = list.find((v) => v && v.id === videoId);
    if (found && typeof enterOwnPostsFeedMode === 'function') {
      enterOwnPostsFeedMode(list, videoId, { returnSource: 'explore' });
      return true;
    }
    return false;
  };
  AppRef.refreshLiveTvFeed = refreshLiveTvFeed;
  AppRef.getSharedGamePosts = getSharedGamePosts;
  AppRef.softRefreshVideosFeed = softRefreshVideosFeed;
  AppRef.resumeCenteredFeedVideo = resumeCenteredFeedVideo;
  AppRef.recoverFeedUiAfterCall = recoverFeedUiAfterCall;
  AppRef.areFeedOverlaysOpen = areFeedOverlaysOpen;
  AppRef.handleHomeButtonAction = handleHomeButtonAction;
  AppRef.clearHomeRefreshArm = clearHomeRefreshArm;
  AppRef.isOnVideosFeedPage = isOnVideosFeedPage;
  AppRef.upsertP2pLiveFeedCard = upsertP2pLiveFeedCard;
  AppRef.markP2pLiveEnded = markP2pLiveEnded;
  AppRef.showTransientFeedHint = showTransientFeedHint;
}

(function bindNzpPanelChromeBoot() {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindNzpPanelChrome);
  else bindNzpPanelChrome();
})();

// חשיפה גלובלית לסגירת פאנל פרופיל ציבורי | HYPER CORE TECH
window.closePublicProfilePanel = closePublicProfilePanel;
window.parseYouTube = parseYouTube;
if (window.NostrApp) {
  window.NostrApp.closePublicProfilePanel = closePublicProfilePanel;
  window.NostrApp.parseYouTube = parseYouTube;
}

// חלק מאזין הודעות (videos.js) – סגירת overlay בקבלת postMessage מ-iframe | HYPER CORE TECH
window.addEventListener('message', function handleOverlayMessage(event) {
  console.log('[VIDEOS] Received postMessage:', event.data);
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'closePublicProfile') {
    console.log('[VIDEOS] Closing public profile panel via postMessage');
    closePublicProfilePanel();
    // פרופיל שנפתח מתוך שיחה נסגר חזרה לשיחה, בלי להפעיל סרטון מאחוריה
    const chat = document.getElementById('chatPanel');
    if (!chat || chat.hidden) resumeCenteredFeedVideo();
    return;
  }
  if (data.type === 'closeGames') {
    console.log('[VIDEOS] Closing games panel via postMessage');
    closeGamesPanel();
    resumeCenteredFeedVideo();
    return;
  }
  // בית מתוך iframe פרופיל/משחקים — סגירה + אותו פוסט, בלי רענון | HYPER CORE TECH
  if (data.type === 'closeProfileAndResumeFeed' || data.type === 'closeProfilePanel') {
    console.log('[VIDEOS] Closing profile/games via postMessage + resume feed');
    try {
      const App = window.NostrApp || {};
      if (typeof App.closeAllOverlays === 'function') App.closeAllOverlays();
      else {
        closePublicProfilePanel();
        const profilePanel = document.getElementById('profilePanel');
        const profileFrame = document.getElementById('profilePanelFrame');
        if (profilePanel) profilePanel.hidden = true;
        if (profileFrame) profileFrame.src = '';
        closeGamesPanel();
      }
    } catch (_) {}
    resumeCenteredFeedVideo();
    return;
  }
  // חלק פיד פוסטים (videos.js) – פתיחה מתוך גריד פרופיל אישי / ציבורי | HYPER CORE TECH
  if (data.type === 'openOwnPostsFeed') {
    const events = Array.isArray(data.events) ? data.events : [];
    const startEventId = typeof data.startEventId === 'string' ? data.startEventId : null;
    const source = data.source === 'public' ? 'public' : 'personal';
    const pubkey = typeof data.pubkey === 'string' ? data.pubkey : '';
    console.log('[VIDEOS] Opening own posts feed via postMessage', {
      count: events.length,
      startEventId,
      source,
    });
    enterOwnPostsFeedMode(events, startEventId, { source, pubkey });
    return;
  }
  if (data.type === 'openTriviaGame') {
    closeGamesPanel();
    if (typeof window.NostrApp?.openTriviaGame === 'function') {
      window.NostrApp.openTriviaGame();
    }
  }
  if (data.type === 'openDoomGame') {
    closeGamesPanel();
    window.open('./doom-multiplayer.html', 'doomGame', 'width=1200,height=800');
  }
  if (data.type === 'openNzpGame') {
    closeGamesPanelKeepNzp();
    openNzpGame();
    return;
  }
  if (data.type === 'openKartGame') {
    closeGamesPanelKeepNzp();
    openKartGame();
    return;
  }
  if (data.type === 'nzp-playing') {
    markNzpPlaying();
    return;
  }
  if (data.type === 'openChessGame') {
    closeGamesPanelKeepNzp();
    openChessGame();
    return;
  }
  if (data.type === 'kart-playing') {
    markNzpPlaying();
    announceKartRace();
    return;
  }
  if (data.type === 'chess-playing') {
    markNzpPlaying();
    announceChessMatch();
    return;
  }
  if (data.type === 'nzp-fullscreen') {
    toggleNzpFullscreen();
    return;
  }
});
