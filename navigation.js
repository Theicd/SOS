// חלק ניווט ראשי (navigation.js) – ניהול מצב הניווט העליון באפליקציה
(function initNavigation(window) {
  const App = window.NostrApp || (window.NostrApp = {});

  // חלק ניווט ראשי (navigation.js) – מאחסן את מצב הלשונית הפעילה
  App.activeNav = App.activeNav || 'videos';

  const navRoot = document.querySelector('.primary-nav');
  if (!navRoot) {
    console.warn('[NAV] primary-nav not found');
    return;
  }

  const navButtons = Array.from(navRoot.querySelectorAll('[data-nav]'));
  console.log('[NAV] Navigation buttons found:', navButtons.length, navButtons.map(b => b.getAttribute('data-nav')));

  // חלק שיתוף (navigation.js) – זיהוי/סגירה של מצלמה+review+קומפוזר | HYPER CORE TECH
  function isShareFlowOpen() {
    try {
      if (document.body.classList.contains('video-record-open')) return true;
    } catch (_) {}
    const record = document.getElementById('videoRecordModal');
    if (record?.classList.contains('is-visible')) return true;
    const compose = document.getElementById('composeModal');
    if (compose?.classList.contains('is-visible')) return true;
    if (compose && compose.getAttribute('aria-hidden') === 'false') return true;
    return false;
  }

  function closeShareFlow() {
    let closed = false;
    try {
      const record = document.getElementById('videoRecordModal');
      if (record?.classList.contains('is-visible') || document.body.classList.contains('video-record-open')) {
        if (typeof window.closeVideoRecordModal === 'function') {
          window.closeVideoRecordModal();
        } else if (window.videoRecorder?.closeModal) {
          window.videoRecorder.closeModal();
        }
        closed = true;
      }
    } catch (_) {}
    try {
      const compose = document.getElementById('composeModal');
      if (compose?.classList.contains('is-visible') || compose?.getAttribute('aria-hidden') === 'false') {
        if (typeof window.closeCompose === 'function') {
          window.closeCompose();
        } else if (typeof App.closeCompose === 'function') {
          App.closeCompose();
        }
        closed = true;
      }
    } catch (_) {}
    return closed;
  }

  let leaveSharePendingItem = null;
  let leaveShareDialogBusy = false;

  function bindLeaveShareModal() {
    const modal = document.getElementById('leaveShareModal') || ensureLeaveShareModalFallback();
    if (!modal || modal.dataset.bound === '1') return modal;
    modal.dataset.bound = '1';
    modal.addEventListener('click', (event) => {
      if (event.target === modal) {
        hideLeaveShareModal(false);
        return;
      }
      const btn = event.target.closest('[data-leave-share]');
      if (!btn) return;
      hideLeaveShareModal(btn.getAttribute('data-leave-share') === 'leave');
    });
    return modal;
  }

  function ensureLeaveShareModalFallback() {
    let modal = document.getElementById('leaveShareModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'leaveShareModal';
    modal.className = 'leave-share-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = `
      <div class="leave-share-modal__card" role="dialog" aria-modal="true" aria-labelledby="leaveShareTitle">
        <div class="leave-share-modal__icon" aria-hidden="true"><i class="fa-solid fa-arrow-right-from-bracket"></i></div>
        <h3 class="leave-share-modal__title" id="leaveShareTitle">לצאת ממסך השיתוף?</h3>
        <p class="leave-share-modal__text">השינויים שלא פורסמו לא יישמרו.</p>
        <div class="leave-share-modal__actions">
          <button type="button" class="leave-share-modal__btn leave-share-modal__btn--stay" data-leave-share="stay">המשך לשתף</button>
          <button type="button" class="leave-share-modal__btn leave-share-modal__btn--leave" data-leave-share="leave">יציאה</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    return modal;
  }

  function hideLeaveShareModal(confirmed) {
    const modal = document.getElementById('leaveShareModal');
    if (modal) {
      modal.classList.remove('is-visible');
      modal.setAttribute('aria-hidden', 'true');
    }
    leaveShareDialogBusy = false;
    const pending = leaveSharePendingItem;
    leaveSharePendingItem = null;
    if (confirmed && pending) {
      closeShareFlow();
      window.setTimeout(() => {
        try { pending.click(); } catch (_) {}
      }, 40);
    }
  }

  function openLeaveShareModal(pendingItem) {
    leaveSharePendingItem = pendingItem || null;
    leaveShareDialogBusy = true;
    const modal = bindLeaveShareModal();
    if (!modal) return;
    modal.classList.add('is-visible');
    modal.setAttribute('aria-hidden', 'false');
    try {
      modal.querySelector('[data-leave-share="stay"]')?.focus();
    } catch (_) {}
  }

  // לחיצה על תפריט בזמן משחק זומבים — אישור ואז סגירה | HYPER CORE TECH
  navRoot.addEventListener('click', (event) => {
    const item = event.target.closest(
      '.nav-item, [data-nav], #messagesToggle, #notificationsToggle, #moreOptionsToggle'
    );
    if (!item || !navRoot.contains(item)) return;
    if (!document.body.classList.contains('nzp-open')) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (typeof App.requestCloseNzpGame === 'function') App.requestCloseNzpGame(item);
    else if (typeof window.requestCloseNzpGame === 'function') window.requestCloseNzpGame(item);
  }, true);

  // לחיצה על תפריט הצד בזמן שיתוף — כרטיס אישור מעוצב ואז סגירה | HYPER CORE TECH
  navRoot.addEventListener('click', (event) => {
    const item = event.target.closest(
      '.nav-item, [data-nav], #messagesToggle, #notificationsToggle, #moreOptionsToggle'
    );
    if (!item || !navRoot.contains(item)) return;
    if (item.id === 'navCompose') return;
    if (leaveShareDialogBusy) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }
    if (!isShareFlowOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    openLeaveShareModal(item);
  }, true);

  function updateNavSelection(targetKey) {
    navButtons.forEach((button) => {
      const key = button.getAttribute('data-nav');
      const isActive = key === targetKey;
      button.classList.toggle('is-active', isActive);
    });
    App.activeNav = targetKey;
  }

  // חלק פאנל פרופיל (navigation.js) – פונקציה לסגירת פאנל הפרופיל האישי | HYPER CORE TECH
  function closeProfilePanel() {
    const profilePanel = document.getElementById('profilePanel');
    const profileFrame = document.getElementById('profilePanelFrame');
    if (profilePanel && !profilePanel.hidden) {
      profilePanel.hidden = true;
      if (profileFrame) profileFrame.src = '';
      console.log('[NAV] Profile panel closed');
      return true;
    }
    return false;
  }

  // חלק פאנל פרופיל ציבורי (navigation.js) – פונקציה לסגירת פאנל פרופיל ציבורי | HYPER CORE TECH
  function closePublicProfilePanel() {
    const publicPanel = document.getElementById('publicProfilePanel');
    const publicFrame = document.getElementById('publicProfilePanelFrame');
    if (publicPanel && !publicPanel.hidden) {
      publicPanel.hidden = true;
      if (publicFrame) publicFrame.src = '';
      console.log('[NAV] Public profile panel closed');
      return true;
    }
    return false;
  }

  // חלק פאנל משחקים (navigation.js) – סגירת iframe + יציאה ממצב פיד משחקים | HYPER CORE TECH
  function closeGamesPanel() {
    let closed = false;
    const gamesPanel = document.getElementById('gamesPanel');
    const gamesFrame = document.getElementById('gamesPanelFrame');
    if (gamesPanel && !gamesPanel.hidden) {
      gamesPanel.hidden = true;
      if (gamesFrame) gamesFrame.src = '';
      console.log('[NAV] Games panel closed');
      closed = true;
    }
    if (typeof App.exitGamesFeedMode === 'function' && App.exitGamesFeedMode()) {
      console.log('[NAV] Games feed mode closed');
      closed = true;
    } else if (typeof window.exitGamesFeedMode === 'function' && window.exitGamesFeedMode()) {
      closed = true;
    }
    return closed;
  }

  // חלק פאנל צ'אט (navigation.js) – סגירה דרך chat-ui (מסנכרן isOpen + chat-overlay-open) | HYPER CORE TECH
  function closeChatPanel() {
    const chatPanel = document.getElementById('chatPanel');
    const wasOpen = !!(
      (chatPanel && !chatPanel.hidden && !chatPanel.hasAttribute('hidden')) ||
      document.body.classList.contains('chat-overlay-open') ||
      App.chatState?.isOpen
    );
    const externalClose = App.closeChatPanel;
    if (typeof externalClose === 'function' && externalClose !== closeChatPanel) {
      try { externalClose(); } catch (_) {}
    } else if (chatPanel && !chatPanel.hidden) {
      chatPanel.hidden = true;
    }
    try { document.body.classList.remove('chat-overlay-open'); } catch (_) {}
    if (wasOpen) console.log('[NAV] Chat panel closed');
    return wasOpen;
  }

  // חלק פאנל התראות (navigation.js) – פונקציה לסגירת פאנל ההתראות | HYPER CORE TECH
  function closeNotificationsPanel() {
    const notificationsPanel = document.getElementById('notificationsPanel');
    if (notificationsPanel && !notificationsPanel.hidden) {
      notificationsPanel.hidden = true;
      console.log('[NAV] Notifications panel closed');
      return true;
    }
    return false;
  }

  // חלק סגירת כל ה-overlays (navigation.js) – סוגר כל הפאנלים הפתוחים | HYPER CORE TECH
  function closeCommentsPanelSafe() {
    let wasOpen = false;
    try {
      wasOpen = !!(
        document.body.classList.contains('videos-comments-open') ||
        document.querySelector('.videos-comments-overlay')
      );
    } catch (_) {}
    if (!wasOpen) return false;
    try {
      if (typeof App.closeCommentsPanel === 'function') {
        App.closeCommentsPanel();
        return true;
      }
    } catch (_) {}
    try {
      if (typeof window.closeCommentsPanel === 'function') {
        window.closeCommentsPanel();
        return true;
      }
    } catch (_) {}
    try {
      document.body.classList.remove('videos-comments-open');
      document.querySelector('.videos-comments-overlay')?.remove();
      return true;
    } catch (_) {}
    return false;
  }

  function closeAllOverlays() {
    // תגובות נסגרות תמיד, אבל לא חוסמות ניווט לבד (בניגוד לפרופיל/צ׳אט) | HYPER CORE TECH
    closeCommentsPanelSafe();
    let closed = false;
    if (closeShareFlow()) closed = true;
    if (closeProfilePanel()) closed = true;
    if (closePublicProfilePanel()) closed = true;
    if (closeGamesPanel()) closed = true;
    if (typeof App.closeExplorePanel === 'function' && App.closeExplorePanel()) closed = true;
    try {
      if (typeof App.closeNzpGame === 'function' && App.closeNzpGame()) closed = true;
    } catch (_) {}
    try {
      if (typeof App.closeLiveWatchHub === 'function' && App.isLiveWatchHubOpen && App.isLiveWatchHubOpen()) {
        App.closeLiveWatchHub();
        closed = true;
      }
    } catch (_) {}
    try {
      if (document.body.classList.contains('live-studio-open') && typeof App.closeLiveStudio === 'function') {
        App.closeLiveStudio();
        closed = true;
      }
    } catch (_) {}
    try {
      if (document.body.classList.contains('live-modal-open') && typeof App.live?.end === 'function') {
        App.live.end();
        closed = true;
      }
      const liveModal = document.querySelector('.live-modal');
      if (liveModal) {
        liveModal.remove();
        document.body.classList.remove('live-modal-open');
        closed = true;
      }
    } catch (_) {}
    if (closeChatPanel()) closed = true;
    if (closeNotificationsPanel()) closed = true;
    return closed;
  }

  function isOverlayElementVisible(el) {
    if (!el) return false;
    if (el.hasAttribute('hidden') || el.hidden) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    } catch (_) {}
    return true;
  }

  function areFeedOverlaysOpen() {
    if (isShareFlowOpen()) return true;
    if (document.body.classList.contains('chat-overlay-open')) return true;
    if (document.body.classList.contains('videos-comments-open')) return true;
    if (document.body.classList.contains('live-hub-open')) return true;
    if (document.body.classList.contains('live-modal-open')) return true;
    if (document.body.classList.contains('live-studio-open')) return true;
    if (document.querySelector('.videos-comments-overlay')) return true;
    try {
      if (App.chatState && App.chatState.isOpen) return true;
    } catch (_) {}
    try {
      if (typeof App.isLiveWatchHubOpen === 'function' && App.isLiveWatchHubOpen()) return true;
    } catch (_) {}
    const ids = ['profilePanel', 'publicProfilePanel', 'gamesPanel', 'nzpPanel', 'chatPanel', 'notificationsPanel'];
    return ids.some((id) => isOverlayElementVisible(document.getElementById(id)));
  }

  function isEmbeddedInParentOverlay() {
    try {
      if (window.parent === window) return false;
      const params = new URLSearchParams(window.location.search || '');
      if (params.get('embedded') === '1') return true;
      // פרופיל/משחקים ב-iframe מתוך videos.html | HYPER CORE TECH
      return true;
    } catch (_) {
      return false;
    }
  }

  function requestParentResumeFeed() {
    try {
      window.parent.postMessage({ type: 'closeProfileAndResumeFeed' }, '*');
      console.log('[NAV] Asked parent to close overlay and resume feed');
    } catch (err) {
      console.warn('[NAV] parent postMessage failed', err);
    }
  }

  // חשיפה גלובלית לסגירת פאנלים | HYPER CORE TECH
  App.closeProfilePanel = closeProfilePanel;
  App.closePublicProfilePanel = closePublicProfilePanel;
  App.closeGamesPanel = closeGamesPanel;
  App.closeChatPanel = closeChatPanel;
  App.closeNotificationsPanel = closeNotificationsPanel;
  App.closeAllOverlays = closeAllOverlays;
  App.areFeedOverlaysOpen = areFeedOverlaysOpen;
  App.closeCommentsPanelSafe = closeCommentsPanelSafe;
  App.isShareFlowOpen = isShareFlowOpen;
  App.closeShareFlow = closeShareFlow;

  function isOnVideosFeedPage() {
    try {
      if (typeof App.isOnVideosFeedPage === 'function') return !!App.isOnVideosFeedPage();
    } catch (_) {}
    try {
      if (document.body && document.body.classList.contains('videos-page')) return true;
    } catch (_) {}
    if (document.getElementById('videosStream')) return true;
    if (document.querySelector('.videos-feed')) return true;
    const path = String(window.location.pathname || '');
    if (path.includes('videos.html') || path.endsWith('/videos')) return true;
    return false;
  }

  function handleNavClick(event) {
    const key = event.currentTarget.getAttribute('data-nav');
    if (!key) {
      return;
    }

    console.log('[NAV] Navigation clicked:', key);
    const previousNav = App.activeNav;

    // LIVE TV: פתיחת פיד IPTV גם אם היה overlay פתוח | HYPER CORE TECH
    if (key === 'live-tv') {
      closeAllOverlays();
      updateNavSelection('live-tv');
      if (typeof App.openLiveTvFeed === 'function') {
        App.openLiveTvFeed();
        return;
      }
      if (typeof window.openLiveTvFeed === 'function') {
        window.openLiveTvFeed();
      }
      return;
    }

    // שידור חי: מרכז צפייה במשדרים פעילים (לא התחלת שידור) | HYPER CORE TECH
    if (key === 'live') {
      closeAllOverlays();
      updateNavSelection('live');
      if (typeof App.openLiveWatchHub === 'function') {
        App.openLiveWatchHub();
        return;
      }
      console.warn('[NAV] openLiveWatchHub not available');
      return;
    }

    // במעקב: פיד מסונן לסרטונים של משתמשים שהמשתמש עוקב אחריהם (קאש + P2P/טורנט + Blossom) | HYPER CORE TECH
    if (key === 'following') {
      closeAllOverlays();
      updateNavSelection('following');
      if (typeof App.openFollowingFeedMode === 'function') {
        App.openFollowingFeedMode();
        return;
      }
      if (typeof window.openFollowingFeedMode === 'function') {
        window.openFollowingFeedMode();
        return;
      }
      return;
    }

    // סייר: גריד גילוי וחיפוש צד־לקוח (תיאור, האשטאגים, יוצר, כתוביות) | HYPER CORE TECH
    if (key === 'explore') {
      closeAllOverlays();
      updateNavSelection('explore');
      if (typeof App.openExplorePanel === 'function') {
        App.openExplorePanel();
        return;
      }
      if (typeof window.openExplorePanel === 'function') {
        window.openExplorePanel();
        return;
      }
      return;
    }
    
    // חלק סגירת overlays (navigation.js) – בית מטופל ב־handleHomeButtonAction (בלי רענון בלחיצה 1) | HYPER CORE TECH
    let overlayClosed = false;
    if (key !== 'profile' && key !== 'videos' && key !== 'home') {
      overlayClosed = !!closeAllOverlays();
      if (overlayClosed) {
        updateNavSelection(key === 'games' ? 'videos' : key);
        console.log('[NAV] Overlay was closed, staying on current page');
        return;
      }
    }
    
    updateNavSelection(key);

    // חלק ניווט בית (navigation.js) – לחיצה על "בית" מחזירה לפיד הראשי (index)
    if (key === 'home') {
      // אם כבר בדף index.html - לא לרענן | HYPER CORE TECH
      if (window.location.pathname.includes('index.html') || window.location.pathname === '/' || window.location.pathname.endsWith('/')) {
        console.log('[NAV] Already on home page, staying here');
        return;
      }
      console.log('[NAV] Navigating to index.html');
      window.location.href = './index.html';
      return;
    }

    // חלק ניווט חדשות (navigation.js) – לחיצה על "חדשות" עוברת לדף החדשות החדש
    if (key === 'news') {
      console.log('[NAV] Navigating to news.html');
      window.location.href = './news.html';
      return;
    }

    // חלק ניווט וידאו (navigation.js) – לחיצה על "וידאו פיד" עוברת לדף הווידאו בסגנון רשתות
    if (key === 'videos') {
      // בתוך iframe (פרופיל/משחקים) — מבקשים מההורה לסגור ולחזור לאותו פוסט | HYPER CORE TECH
      if (isEmbeddedInParentOverlay()) {
        requestParentResumeFeed();
        return;
      }
      // אחרי history.replaceState ה־pathname הוא "/" — מזהים לפי body / #videosStream | HYPER CORE TECH
      if (isOnVideosFeedPage()) {
        const homeFn = App.handleHomeButtonAction || window.handleHomeButtonAction;
        if (typeof homeFn === 'function') {
          console.log('[NAV] Home delegated to handleHomeButtonAction (no location.href)');
          homeFn();
          return;
        }
        // Fallback אם videos.js עוד לא נטען — רק סגירת overlay, בלי רענון | HYPER CORE TECH
        if (areFeedOverlaysOpen()) {
          closeAllOverlays();
          if (typeof App.resumeCenteredFeedVideo === 'function') App.resumeCenteredFeedVideo();
          else if (typeof window.resumeCenteredFeedVideo === 'function') window.resumeCenteredFeedVideo();
          return;
        }
        console.log('[NAV] Already on videos feed, handleHomeButtonAction missing — stay put');
        return;
      }
      if (previousNav === 'profile' && App.cameFromVideos && typeof window.history?.back === 'function') {
        console.log('[NAV] Returning to videos via history.back()');
        window.history.back();
        return;
      }
      console.log('[NAV] Navigating to videos.html');
      window.location.href = './videos.html';
      return;
    }

    if (key === 'profile') {
      const app = window.NostrApp || {};
      // סגירת תגובות לפני פתיחת פרופיל — אחרת הכרטיס נשאר מעל ה-overlay | HYPER CORE TECH
      closeCommentsPanelSafe();
      // בדיקת מצב אורח - חסימת פרופיל למשתמשים לא מחוברים | HYPER CORE TECH
      if (app && typeof app.requireAuth === 'function') {
        if (!app.requireAuth('כדי לצפות בפרופיל אישי צריך להתחבר או להירשם.')) {
          return;
        }
      }
      // חלק פאנל פרופיל (navigation.js) – פתיחת פרופיל כ-overlay במקום ניווט לדף | HYPER CORE TECH
      const profilePanel = document.getElementById('profilePanel');
      const profileFrame = document.getElementById('profilePanelFrame');
      if (profilePanel && profileFrame) {
        // Toggle - אם פתוח, סגור; אם סגור, פתח
        if (!profilePanel.hidden) {
          profilePanel.hidden = true;
          profileFrame.src = '';
          console.log('[NAV] Profile panel closed');
        } else {
          // עצירת וידאו בפתיחת פרופיל אישי | HYPER CORE TECH
          if (typeof App.pauseAllFeedVideos === 'function') {
            App.pauseAllFeedVideos();
          }
          if (typeof App.clearHomeRefreshArm === 'function') {
            App.clearHomeRefreshArm();
          } else if (typeof window.clearHomeRefreshArm === 'function') {
            window.clearHomeRefreshArm();
          }
          // טעינת הפרופיל ב-iframe
          profileFrame.src = './profile.html?embedded=1';
          profilePanel.hidden = false;
          console.log('[NAV] Profile panel opened');
        }
        return;
      }
      // Fallback - אם אין פאנל, נווט לדף
      console.log('[NAV] Navigating to profile.html');
      window.location.href = './profile.html';
      return;
    }

    // חלק ניווט אחסון (navigation.js) – העברת המשתמש לדף "האחסון שלי" | HYPER CORE TECH
    if (key === 'storage') {
      console.log('[NAV] Navigating to storage.html');
      window.location.href = './storage.html';
      return;
    }

    // חלק ניווט חוזה (navigation.js) – לחיצה על "חוזה חכם" מפעילה את חוויית SPEAR ONE המעודכנת
    if (key === 'contract-v2' && typeof App.openContractDashboardV2 === 'function') {
      App.openContractDashboardV2();
      return;
    }

    // חלק ניווט משחקים (navigation.js) – פיד משחקים בתוך אותו videos-feed | HYPER CORE TECH
    if (key === 'games') {
      if (typeof App.openGamesPanel === 'function') {
        App.openGamesPanel('./netplay/index.html');
        return;
      }
      window.location.href = './netplay/index.html';
      return;
    }

    // חלק ניווט הכרויות (navigation.js) – לחיצה על "הכרויות" פותחת את דף הטינדר החדש
    if (key === 'dating') {
      window.location.href = './dating.html';
    }
  }

  navButtons.forEach((button) => {
    const key = button.getAttribute('data-nav');
    console.log('[NAV] Binding click listener to button:', key);
    button.addEventListener('click', handleNavClick);
  });

  // חלק ניווט הכרויות (navigation.js) – חיבור אייקון הלב בסרגל העליון לאותה התנהגות
  try {
    const newsTopBtn = document.getElementById('newsToggleTop');
    if (newsTopBtn) {
      newsTopBtn.addEventListener('click', () => {
        updateNavSelection('news');
        window.location.href = './news.html';
      });
    }
    const datingTopBtn = document.getElementById('datingToggleTop');
    if (datingTopBtn) {
      datingTopBtn.addEventListener('click', () => {
        updateNavSelection('dating');
        window.location.href = './dating.html';
      });
    }
    // חלק כפתור משחקים עליון (navigation.js) – כניסה לפיד משחקים בתוך הפיד הראשי | HYPER CORE TECH
    const gamesTopBtn = document.getElementById('gamesToggleTop');
    if (gamesTopBtn) {
      gamesTopBtn.addEventListener('click', () => {
        updateNavSelection('games');
        if (typeof App.openGamesPanel === 'function') {
          App.openGamesPanel('./netplay/index.html');
          return;
        }
        window.location.href = './netplay/index.html';
      });
    }
  } catch (_) {}

  // חלק ניווט ראשי (navigation.js) – בעת טעינה מחדש, דואג שלשונית ברירת המחדל תוצג
  updateNavSelection(App.activeNav);

  // חלק ניווט ראשי (navigation.js) – הסתרה והצגה של סרגל הניווט בעת גלילה
  let lastScrollY = window.scrollY;
  let frameRequestId = null;

  function scheduleNavStateUpdate() {
    if (frameRequestId) {
      window.cancelAnimationFrame(frameRequestId);
    }
    frameRequestId = window.requestAnimationFrame(() => {
      const currentY = window.scrollY;
      const isScrollingDown = currentY > lastScrollY;
      lastScrollY = currentY;

      if (currentY <= 90) {
        navRoot.classList.remove('primary-nav--hidden');
        navRoot.classList.remove('primary-nav--compact');
        return;
      }

      if (isScrollingDown) {
        navRoot.classList.add('primary-nav--hidden');
        navRoot.classList.remove('primary-nav--compact');
      } else {
        navRoot.classList.remove('primary-nav--hidden');
        navRoot.classList.add('primary-nav--compact');
      }
    });
  }

  window.addEventListener('scroll', scheduleNavStateUpdate, { passive: true });
})(window);
