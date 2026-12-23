(function initProfilePostRenderer(window) {
  // חלק דף פרופיל (profile-post.js) – מספק רנדר זהה לפיד עבור הפוסטים האישיים
  const App = window.NostrApp || (window.NostrApp = {});

  // חלק בניית מדיה (profile-post.js) – יוצר HTML זהה לפיד עבור תמונות, וידאו ו-YouTube
  function createMediaHtml(links = []) {
    if (!Array.isArray(links) || links.length === 0) {
      return '';
    }

    return links
      .map((link) => {
        if (!link) return '';

        const youtubeMatch = link.match(/(?:https?:\/\/)?(?:www\.|m\.)?youtu(?:\.be|be\.com)\/(?:watch\?v=|embed\/|v\/)?([\w-]{11})/);
        if (youtubeMatch) {
          const youtubeId = youtubeMatch[1];
          const thumbUrl = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
          return `
            <div class="feed-media feed-media--youtube" data-youtube-id="${youtubeId}">
              <img class="feed-media__thumb" src="${thumbUrl}" alt="תצוגה מקדימה של YouTube">
              <span class="feed-media__play"><i class="fa-solid fa-play"></i></span>
            </div>
          `;
        }

        if (link.startsWith('data:image') || link.split('?')[0].match(/\.(png|jpe?g|gif|webp|avif)$/i)) {
          return `<div class="feed-media"><img src="${link}" alt="תמונה מצורפת"></div>`;
        }

        if (link.startsWith('data:video') || link.match(/\.(mp4|webm|ogg)$/i)) {
          // חלק תצוגה מקדימה (profile-post.js) – src מיד כמו בפיד (קריטי ל-WebView/APK) | HYPER CORE TECH
          const hashMatch = link.match(/\/([a-f0-9]{64})\./i);
          const hash = hashMatch ? hashMatch[1] : '';
          const safeSrc = typeof App.escapeHtml === 'function' ? App.escapeHtml(link) : link;
          return `
            <div class="feed-media feed-media--video">
              <video src="${safeSrc}" playsinline muted preload="metadata" data-p2p-url="${safeSrc}" data-p2p-hash="${hash}" data-p2p-upgrade="true"></video>
              <div class="feed-media__play-overlay" data-play-overlay aria-hidden="true">
                <i class="fa-solid fa-play"></i>
              </div>
            </div>
          `;
        }

        if (/^https?:\/\//i.test(link)) {
          if (link.match(/\.(mp4|webm|ogg)$/i)) {
            const hashMatch = link.match(/\/([a-f0-9]{64})\./i);
            const hash = hashMatch ? hashMatch[1] : '';
            const safeSrc = typeof App.escapeHtml === 'function' ? App.escapeHtml(link) : link;
            return `
              <div class="feed-media feed-media--video">
                <video src="${safeSrc}" playsinline muted preload="metadata" data-p2p-url="${safeSrc}" data-p2p-hash="${hash}" data-p2p-upgrade="true"></video>
                <div class="feed-media__play-overlay" data-play-overlay aria-hidden="true">
                  <i class="fa-solid fa-play"></i>
                </div>
              </div>
            `;
          }
          const pathWithoutQuery = link.split('?')[0];
          if (pathWithoutQuery.match(/\.(png|jpe?g|gif|webp|avif)$/i)) {
            return `<div class="feed-media"><img src="${link}" alt="תמונה מצורפת"></div>`;
          }
          // לא מציגים כרטיס לינק כחול ריק בתוך גריד הפוסטים | HYPER CORE TECH
          return '';
        }

        return '';
      })
      .filter(Boolean)
      .join('');
  }

  function ensureProfileContainer(containerId) {
    const list = document.getElementById(containerId);
    return list || null;
  }

  function formatTimestamp(seconds) {
    if (!seconds) {
      return '';
    }
    try {
      const date = new Date(seconds * 1000);
      return date.toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
    } catch (err) {
      return '';
    }
  }

  function buildPostTemplate(event, profileData, isReply) {
    const safeName = App.escapeHtml(profileData.name || `משתמש ${event.pubkey.slice(0, 8)}`);
    const lines = (event.content || '').split('\n');
    const mediaLinks = [];
    const textLines = [];
    lines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('http') || trimmed.startsWith('data:image') || trimmed.startsWith('data:video')) {
        mediaLinks.push(trimmed);
      } else {
        textLines.push(trimmed);
      }
    });
    const rawText = textLines.join('\n');
    const safeContent = App.escapeHtml(rawText).replace(/\n/g, '<br>');
    const isLongPost = textLines.length > 6 || rawText.length > 420;
    const contentClass = isLongPost
      ? 'feed-post__content feed-post__content--collapsed'
      : 'feed-post__content';
    const showMoreHtml = isLongPost
      ? `
        <button class="feed-post__show-more" type="button" data-show-more="${event.id}" aria-expanded="false">
          הצג עוד
        </button>
      `
      : '';

    const mediaHtml = typeof App.createMediaHtml === 'function'
      ? App.createMediaHtml(mediaLinks)
      : createMediaHtml(mediaLinks);
    const likeCount = App.likesByEventId?.get(event.id)?.size || 0;
    const commentCount = App.commentsByParent?.get(event.id)?.size || 0;
    const safeBio = profileData.bio ? App.escapeHtml(profileData.bio) : '';
    const metaParts = [];
    if (safeBio) {
      metaParts.push(safeBio);
    }
    if (event.created_at) {
      metaParts.push(formatTimestamp(event.created_at));
    }
    const metaHtml = metaParts.join(' • ');
    const avatarHtml = profileData.picture
      ? `<button class="feed-post__avatar" type="button" data-profile-link="${event.pubkey}"><img src="${App.escapeHtml(String(profileData.picture))}" alt="${safeName}"></button>`
      : `<button class="feed-post__avatar" type="button" data-profile-link="${event.pubkey}">${profileData.initials || 'AN'}</button>`;

    const isOwn = typeof App.publicKey === 'string' && event.pubkey === App.publicKey;
    const isAdminUser = App.adminPublicKeys instanceof Set && typeof App.publicKey === 'string'
      ? App.adminPublicKeys.has(App.publicKey.toLowerCase())
      : false;
    const canDelete =
      !isReply &&
      (typeof App.canViewerDeletePost === 'function'
        ? App.canViewerDeletePost(event.id)
        : isOwn || isAdminUser);
    const modTarget = !isReply && !isOwn && /^[0-9a-f]{64}$/.test(String(event.id || ''));
    const deleteButtonHtml = canDelete || modTarget
      ? `
        <button class="feed-post__action feed-post__action--delete" type="button" data-delete-post="${event.id}"${modTarget ? ` data-mod-delete="${event.id}"` : ''}${canDelete ? '' : ' hidden style="display:none"'}>
          <i class="fa-solid fa-trash"></i>
          <span>מחק</span>
        </button>
      `
      : '';

    const actionsHtml = isReply
      ? ''
      : `
        <div class="feed-post__actions">
          <button class="feed-post__action" type="button" data-like-button data-event-id="${event.id}">
            <i class="fa-regular fa-thumbs-up"></i>
            <span>אהבתי</span>
            <span class="feed-post__like-count" data-like-counter="${event.id}" ${likeCount ? '' : 'style=\"display:none;\"'}>${likeCount || ''}</span>
          </button>
          <button class="feed-post__action" type="button" data-share-post="${event.id}">
            <i class="fa-solid fa-share"></i>
            <span>שתף</span>
          </button>
          ${deleteButtonHtml}
        </div>
      `;

    const commentsToggleHtml = isReply
      ? ''
      : `
        <button class="feed-post__comments-toggle" type="button" data-comments-toggle="${event.id}">
          <i class="fa-regular fa-message"></i>
          <span>תגובות</span>
          <span class="feed-post__comment-count" data-comment-count="${event.id}" ${commentCount ? '' : 'style=\"display:none;\"'}>${commentCount || ''}</span>
        </button>
      `;

    const commentsSectionHtml = isReply
      ? ''
      : `
        <section class="feed-comments" data-comments-section="${event.id}" hidden>
          <div class="feed-comments__list" data-comments-list="${event.id}"></div>
          <form class="feed-comments__form" data-comment-form="${event.id}">
            <div class="feed-comments__composer">
              <div class="feed-comments__avatar">${getViewerAvatarHtml()}</div>
              <div class="feed-comments__input">
                <textarea rows="2" placeholder="כתוב תגובה..." required></textarea>
                <button class="feed-comments__submit" type="submit" aria-label="שלח תגובה">
                  <i class="fa-solid fa-paper-plane"></i>
                </button>
              </div>
            </div>
          </form>
        </section>
      `;

    return `
      <article class="feed-post${isReply ? ' feed-post--reply' : ''}" data-event-id="${event.id}">
        <header class="feed-post__header">
          ${avatarHtml}
          <div class="feed-post__info">
            <button class="feed-post__name" type="button" data-profile-link="${event.pubkey}">${safeName}</button>
            ${metaHtml ? `<span class="feed-post__meta">${metaHtml}</span>` : ''}
          </div>
        </header>
        ${safeContent ? `<div class="${contentClass}" data-post-content="${event.id}">${safeContent}</div>` : ''}
        ${showMoreHtml}
        ${mediaHtml ? `<div class="feed-post__media">${mediaHtml}</div>` : ''}
        <footer class="feed-post__stats">
          <span class="feed-post__likes" data-like-total="${event.id}">
            <i class="fa-solid fa-thumbs-up"></i>
            <span class="feed-post__like-counter" data-like-counter="${event.id}">${likeCount || ''}</span>
          </span>
          ${commentsToggleHtml}
        </footer>
        ${actionsHtml}
        ${commentsSectionHtml}
      </article>
    `;
  }

  // סינון פוסטים לפיד הפרופיל: רק סרטונים ותמונות של הפיד (בלי ערוצי טלוויזיה/LIVE, משחקים או לינקים ריקים) | HYPER CORE TECH
  function isVideoFeedPostEvent(event) {
    if (!event || typeof event !== 'object') return false;
    const content = String(event.content || '');
    const tags = Array.isArray(event.tags) ? event.tags : [];

    // שלילת ערוצי טלוויזיה / שידור חי / משחקים לפי תגיות | HYPER CORE TECH
    const blockedTagKeys = new Set(['live', 'live-url', 'iptv', 'p2p-live', 'game', 'game-url', 'room']);
    const blockedTagValues = new Set(['live', 'live-tv', 'iptv', 'p2p-live', 'game', 'games', 'tv-channel']);
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      if (!Array.isArray(t) || !t.length) continue;
      const k = String(t[0] || '').toLowerCase();
      const v = String(t[1] || '').toLowerCase();
      if (blockedTagKeys.has(k)) return false;
      if (k === 't' && blockedTagValues.has(v)) return false;
      if (k === 'url' && /\.m3u8(\?|$)/i.test(v)) return false;
    }

    // שלילת לינקי IPTV (.m3u8) או משחקי GitHub/Web embed | HYPER CORE TECH
    if (/\.m3u8(\?|\s|$)/i.test(content)) return false;
    if (/https?:\/\/[^\s]*github\.io\//i.test(content)) return false;

    // איסוף כל הקישורים מתוכן הפוסט ומהתגיות | HYPER CORE TECH
    const urls = [];
    const lines = content.split(/\s+/);
    for (let i = 0; i < lines.length; i++) {
      const tok = lines[i].trim();
      if (/^(https?:\/\/|data:image\/|data:video\/)/i.test(tok)) {
        urls.push(tok);
      }
    }
    let hasMediaHashTag = false;
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      if (!Array.isArray(t) || t.length < 2) continue;
      const k = String(t[0] || '').toLowerCase();
      if (k === 'imeta') {
        for (let j = 1; j < t.length; j++) {
          const part = String(t[j] || '');
          if (part.startsWith('url ')) urls.push(part.slice(4).trim());
          if (/^m\s+(video|image)\//i.test(part)) hasMediaHashTag = true;
        }
      } else if ((k === 'url' || k === 'r') && /^https?:\/\//i.test(String(t[1] || ''))) {
        urls.push(String(t[1]).trim());
      } else if (k === 'm' && /^(video|image)\//i.test(String(t[1] || ''))) {
        hasMediaHashTag = true;
      } else if (k === 'x' && /^[a-f0-9]{64}$/i.test(String(t[1] || ''))) {
        hasMediaHashTag = true;
      }
    }

    const isNativeVideo = (u) => {
      if (u.startsWith('data:video/')) return true;
      const clean = u.split('?')[0].split('#')[0];
      return /\.(mp4|webm|ogg|mov|m4v)$/i.test(clean);
    };
    const isNativeImage = (u) => {
      if (u.startsWith('data:image/')) return true;
      const clean = u.split('?')[0].split('#')[0];
      return /\.(png|jpe?g|gif|webp|avif)$/i.test(clean);
    };

    for (let i = 0; i < urls.length; i++) {
      if (isNativeVideo(urls[i]) || isNativeImage(urls[i])) return true;
    }
    return hasMediaHashTag && urls.length > 0;
  }

  function renderProfilePosts(events, containerId = 'profileTimeline') {
    const container = ensureProfileContainer(containerId);
    if (!container) {
      return;
    }
    container.innerHTML = '';
    const isFeedPostsGrid = containerId === 'profileTimeline' || containerId === 'viewerTimeline';
    const rawList = Array.isArray(events) ? events : [];
    const list = isFeedPostsGrid ? rawList.filter(isVideoFeedPostEvent) : rawList;
    if (list.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'feed-post feed-post--empty';
      empty.textContent = 'לא נמצאו פוסטים עבור משתמש זה.';
      container.appendChild(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    const isReplyList = containerId.toLowerCase().includes('reply');
    list.forEach((event) => {
      const profileData = App.profileCache?.get(event.pubkey) || {
        name: `משתמש ${event.pubkey.slice(0, 8)}`,
        initials: typeof App.getInitials === 'function' ? App.getInitials(event.pubkey) : 'AN',
        picture: '',
      };
      const wrapper = document.createElement('li');
      wrapper.innerHTML = buildPostTemplate(event, profileData, isReplyList);
      fragment.appendChild(wrapper);
    });
    container.appendChild(fragment);

    wireProfileLinks(container);
    wireShowMore(container);
    wireLikeButtons(container);
    wireShareButtons(container);
    wireDeleteButtons(container);
    wireComments(container);
    tidyCounters(container);
    wireP2PVideos(container);
    if (isFeedPostsGrid) {
      pruneUnplayableGridTiles(container);
    }
    App.enhanceYouTubePlayers?.(container);
  }

  // הסתרת אריחים מתים (404 / וידאו או תמונה שלא נטענים) בגריד הפוסטים של הפרופיל | HYPER CORE TECH
  function pruneUnplayableGridTiles(container) {
    if (!container) return;
    const dropTile = (el) => {
      const li = el && el.closest ? el.closest('li') : null;
      if (!li || !li.parentNode) return;
      li.remove();
      if (!container.querySelector('li:not(.feed-post--empty)')) {
        const empty = document.createElement('li');
        empty.className = 'feed-post feed-post--empty';
        empty.textContent = 'לא נמצאו פוסטים לצפייה.';
        container.appendChild(empty);
      }
    };

    container.querySelectorAll('li').forEach((li) => {
      const hasMedia = li.querySelector('.feed-media video, .feed-media img');
      if (!hasMedia) {
        dropTile(li);
        return;
      }
      const video = li.querySelector('.feed-media video');
      if (video) {
        video.addEventListener('error', () => {
          // אם גם P2P כבר סיים או שאין שדרוג ממתין — מסירים את האריח המת | HYPER CORE TECH
          if (!video.dataset.p2pTrying) {
            dropTile(video);
          }
        });
      }
      const img = li.querySelector('.feed-media img');
      if (img) {
        img.addEventListener('error', () => dropTile(img), { once: true });
      }
    });
  }

  function wireShowMore(root) {
    if (!root) return;
    root.querySelectorAll('[data-show-more]').forEach((button) => {
      button.addEventListener('click', () => {
        const postId = button.getAttribute('data-show-more');
        const li = button.closest('li');
        const contentEl = li ? li.querySelector(`[data-post-content="${postId}"]`) : null;
        if (!contentEl) {
          return;
        }
        const expanded = contentEl.classList.toggle('feed-post__content--expanded');
        if (expanded) {
          contentEl.classList.remove('feed-post__content--collapsed');
          button.textContent = 'הצג פחות';
          button.setAttribute('aria-expanded', 'true');
        } else {
          contentEl.classList.add('feed-post__content--collapsed');
          button.textContent = 'הצג עוד';
          button.setAttribute('aria-expanded', 'false');
        }
      });
    });
  }

  function wireProfileLinks(root) {
    if (!root) return;
    root.querySelectorAll('[data-profile-link]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = button.getAttribute('data-profile-link');
        if (target && typeof window.openProfileByPubkey === 'function') {
          window.openProfileByPubkey(target);
        }
      });
    });
  }

  function tidyCounters(root) {
    if (!root) return;
    root.querySelectorAll('[data-like-counter]').forEach((counter) => {
      if (!counter.textContent.trim()) {
        counter.style.display = 'none';
      } else {
        counter.style.display = '';
      }
    });
    root.querySelectorAll('[data-comment-count]').forEach((counter) => {
      if (!counter.textContent.trim()) {
        counter.style.display = 'none';
      } else {
        counter.style.display = '';
      }
    });
    root.querySelectorAll('.feed-media--youtube').forEach((el) => {
      el.addEventListener('click', () => {
        const videoId = el.getAttribute('data-youtube-id');
        if (!videoId) {
          return;
        }
        const iframe = document.createElement('iframe');
        iframe.src = `https://www.youtube.com/embed/${videoId}?autoplay=1`;
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        iframe.allowFullscreen = true;
        iframe.className = 'feed-media__player';
        el.innerHTML = '';
        el.appendChild(iframe);
      });
    });
  }

  // חלק P2P (profile-post.js) – שדרוג אופציונלי מ-blob + ציור פריים לתצוגה מקדימה ב-WebView | HYPER CORE TECH
  function paintVideoPreviewFrame(video) {
    if (!video) return;
    const paint = () => {
      try {
        if (video.readyState >= 1) {
          const t = video.currentTime;
          if (!t || t < 0.05) {
            video.currentTime = 0.08;
          }
        }
      } catch (_) {}
    };
    if (video.readyState >= 1) {
      paint();
      return;
    }
    video.addEventListener('loadedmetadata', paint, { once: true });
    video.addEventListener('loadeddata', paint, { once: true });
  }

  function wireP2PVideos(root) {
    if (!root) return;

    root.querySelectorAll('video[data-p2p-upgrade="true"], video[data-p2p-pending="true"]').forEach(async (video) => {
      const url = video.dataset.p2pUrl || video.getAttribute('src') || '';
      const hash = video.dataset.p2pHash || '';
      const wasPending = video.getAttribute('data-p2p-pending') === 'true';
      video.removeAttribute('data-p2p-pending');
      video.removeAttribute('data-p2p-upgrade');

      // תצוגה מקדימה מיד מה-URL (חשוב ל-APK/WebView) | HYPER CORE TECH
      if (url && !video.getAttribute('src')) {
        video.src = url;
      }
      video.setAttribute('playsinline', '');
      video.setAttribute('muted', '');
      video.setAttribute('preload', 'metadata');
      video.removeAttribute('controls');
      paintVideoPreviewFrame(video);

      // שדרוג P2P ברקע אם אפשר – בלי לחכות לפני הצגת הפריים | HYPER CORE TECH
      if (hash && typeof App.downloadVideoWithP2P === 'function') {
        try {
          const result = await App.downloadVideoWithP2P(url, hash, 'video/webm');
          if (result && result.blob) {
            const nextSrc = result.blob._directUrl || URL.createObjectURL(result.blob);
            if (nextSrc && video.src !== nextSrc) {
              video.src = nextSrc;
              paintVideoPreviewFrame(video);
            }
            console.log(`[Profile P2P] וידאו נטען מ-${result.source}:`, hash.slice(0, 16));
            return;
          }
        } catch (err) {
          console.warn('[Profile P2P] P2P נכשל, נשארים עם URL ישיר:', err.message);
        }
      }

      if (wasPending && url && !video.getAttribute('src')) {
        video.src = url;
        paintVideoPreviewFrame(video);
      }
    });
  }

  function wireLikeButtons(root) {
    if (!root) return;
    root.querySelectorAll('[data-like-button]').forEach((button) => {
      if (button.dataset.listenerAttached === 'true') {
        return;
      }
      button.dataset.listenerAttached = 'true';
      button.addEventListener('click', () => {
        const eventId = button.getAttribute('data-event-id');
        if (eventId && typeof App.likePost === 'function') {
          App.likePost(eventId);
        }
      });
    });
  }

  function wireShareButtons(root) {
    if (!root) return;
    root.querySelectorAll('[data-share-post]').forEach((button) => {
      if (button.dataset.listenerAttached === 'true') {
        return;
      }
      button.dataset.listenerAttached = 'true';
      button.addEventListener('click', () => {
        const eventId = button.getAttribute('data-share-post');
        if (eventId && typeof App.sharePost === 'function') {
          App.sharePost(eventId);
        }
      });
    });
  }

  function wireDeleteButtons(root) {
    if (!root) return;
    root.querySelectorAll('[data-delete-post]').forEach((button) => {
      if (button.dataset.listenerAttached === 'true') {
        return;
      }
      button.dataset.listenerAttached = 'true';
      button.addEventListener('click', () => {
        const eventId = button.getAttribute('data-delete-post');
        if (eventId && typeof App.deletePost === 'function') {
          App.deletePost(eventId);
        }
      });
    });
  }

  function wireComments(root) {
    if (!root) return;
    root.querySelectorAll('[data-comments-toggle]').forEach((button) => {
      const parentId = button.getAttribute('data-comments-toggle');
      const article = button.closest('article');
      const section = article ? article.querySelector(`[data-comments-section="${parentId}"]`) : null;
      if (!section) {
        return;
      }
      if (button.dataset.listenerAttached === 'true') {
        const hidden = section.hasAttribute('hidden');
        if (hidden) {
          section.removeAttribute('hidden');
          if (typeof App.updateCommentsForParent === 'function') {
            App.updateCommentsForParent(parentId);
          }
        } else {
          section.setAttribute('hidden', '');
        }
        return;
      }
      button.dataset.listenerAttached = 'true';
      button.addEventListener('click', () => {
        const hidden = section.hasAttribute('hidden');
        if (hidden) {
          section.removeAttribute('hidden');
          if (typeof App.updateCommentsForParent === 'function') {
            App.updateCommentsForParent(parentId);
          }
        } else {
          section.setAttribute('hidden', '');
        }
      });
    });

    root.querySelectorAll('[data-comment-form]').forEach((form) => {
      const parentId = form.getAttribute('data-comment-form');
      if (form.dataset.listenerAttached === 'true') {
        return;
      }
      form.dataset.listenerAttached = 'true';
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const textarea = form.querySelector('textarea');
        if (!textarea || !textarea.value.trim()) {
          return;
        }
        const content = textarea.value.trim();
        try {
          if (typeof App.postComment === 'function') {
            await App.postComment(parentId, content);
          }
          textarea.value = '';
          if (typeof App.updateCommentsForParent === 'function') {
            App.updateCommentsForParent(parentId);
          }
        } catch (err) {
          console.error('Failed submitting profile comment', err);
        }
      });
    });

    root.querySelectorAll('[data-like-button]').forEach((button) => {
      button.addEventListener('click', () => {
        const eventId = button.getAttribute('data-event-id');
        if (eventId && typeof App.likePost === 'function') {
          App.likePost(eventId);
        }
      });
    });
  }

  function getViewerAvatarHtml() {
    const viewerProfile = App.profile || {};
    const viewerName = viewerProfile.name || 'אני';
    if (viewerProfile.picture) {
      return `<img src="${App.escapeHtml(String(viewerProfile.picture))}" alt="${App.escapeHtml(viewerName)}">`;
    }
    const initials = typeof App.getInitials === 'function'
      ? App.getInitials(viewerName)
      : viewerName.slice(0, 2).toUpperCase();
    return `<span>${App.escapeHtml(initials)}</span>`;
  }

  App.renderProfilePosts = renderProfilePosts;
  App.isVideoFeedPostEvent = isVideoFeedPostEvent;
})(window);
