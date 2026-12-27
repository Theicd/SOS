/* __F2B_AWAIT_WRAPPED__ */
(function initCompose(window) {
  const App = window.NostrApp || (window.NostrApp = {});

  const modal = document.getElementById('composeModal');
  if (!modal) return;

  const elements = {
    modal,
    chooser: document.getElementById('composeChooser'),
    editor: document.getElementById('composeEditor'),
    textTools: document.getElementById('composeTextTools'),
    termsAck: document.getElementById('composeTermsAck'),
    backButton: document.getElementById('composeBackToChooser'),
    uploadChoice: document.getElementById('composeUploadChoice'),
    textChoice: document.getElementById('composeTextChoice'),
    textarea: document.getElementById('postText'),
    mediaInput: document.getElementById('composeMediaInput'),
    previewContainer: document.getElementById('composeMediaPreview'),
    previewImage: document.getElementById('composeMediaPreviewImage'),
    previewVideo: document.getElementById('composeMediaPreviewVideo'),
    status: document.getElementById('composeStatus'),
    profileName: document.getElementById('composeProfileName'),
    profileBio: document.getElementById('composeProfileBio'),
    profileAvatar: document.getElementById('composeProfileAvatar'),
    bgToggle: document.getElementById('composeBgToggle'),
    bgGallery: document.getElementById('composeBackgrounds'),
    bgClear: document.getElementById('composeBgClear'),
    bgOptions: document.getElementById('composeBgOptions'),
    bgTextOnlyToggle: document.getElementById('composeBgTextOnlyToggle'),
    bgZoomToggle: document.getElementById('composeBgZoomToggle'),
    policyCheckbox: document.getElementById('composePolicyCheckbox'),
    rightsCheckbox: document.getElementById('composeRightsCheckbox'),
    publishButton: document.getElementById('composePublishButton'),
    markAsGame: document.getElementById('composeMarkAsGame'),
    gameFlagWrap: document.getElementById('composeGameFlagWrap'),
    hashtagsPill: document.getElementById('composeHashtagsPill'),
    hashtagSuggest: document.getElementById('composeHashtagSuggest'),
    hashtagSuggestList: document.getElementById('composeHashtagSuggestList'),
  };

  const POPULAR_HASHTAGS = ['sos', 'חדשות', 'ספורט', 'מוזיקה', 'אוכל', 'טיולים'];

  const HASHTAG_WORDS = [
    { tag: 'חדשות', words: ['חדש', 'עדכון', 'מבזק'] },
    { tag: 'ספורט', words: ['משחק', 'כדורגל', 'כדורסל', 'קבוצה', 'ספורט'] },
    { tag: 'מוזיקה', words: ['שיר', 'מוזיקה', 'הופעה', 'זמר'] },
    { tag: 'אוכל', words: ['אוכל', 'מתכון', 'מסעדה', 'בישול'] },
    { tag: 'טיולים', words: ['טיול', 'נוף', 'חופשה', 'ים'] },
    { tag: 'הומור', words: ['צחוק', 'בדיחה', 'הומור', 'מצחיק'] },
    { tag: 'משפחה', words: ['משפחה', 'ילדים', 'הורים'] },
    { tag: 'טכנולוגיה', words: ['טכנולוגיה', 'אפליקציה', 'טלפון'] },
    { tag: 'טבע', words: ['טבע', 'יער', 'פרח'] },
    { tag: 'כושר', words: ['כושר', 'אימון', 'ריצה'] },
    { tag: 'אופנה', words: ['אופנה', 'בגד', 'סטייל'] },
  ];

  const state = {
    media: null,
    // חלק קומפוזר – מצב עריכה: מזהה פוסט מקורי אם מדובר בעריכה ולא ביצירה חדשה
    editingOriginalId: null,
    mediaInputBound: false,
    step: 'chooser',
    composeMode: 'text', // camera | upload | text
    // חלק רקעים – שליטה בבורר רקעים חינמי
    backgroundActive: false,
    backgroundChoices: [],
    selectedBackgroundUrl: '',
    bgImage: null,
    bgTextOnly: false,
    bgZoomFx: false,
    fx: null,
    markAsGame: false,
  };

  App.composeState = state;

  function setStatus(message, type = 'info') {
    if (!elements.status) return;
    elements.status.textContent = message;
    elements.status.className = 'compose-dialog__status';
    if (type && type !== 'info') {
      elements.status.classList.add(`compose-dialog__status--${type}`);
    }
  }

  function updateComposeLegalState() {
    if (!elements.publishButton) return;
    const text = String(elements.textarea?.value || '').trim();
    const ack = !!(elements.termsAck && elements.termsAck.checked);
    const mediaWaiting = !!(state.media && state.mediaNsfw !== 'ok');
    const ready = ack && text.length > 0 && !mediaWaiting;
    elements.publishButton.disabled = !ready;
    elements.publishButton.classList.toggle('is-ready', ready);
  }

  function updateTextToolsVisibility() {
    // רקע/נקה הוסרו מהעורך — רקעים במסך המצלמה | HYPER CORE TECH
    if (elements.textTools) elements.textTools.setAttribute('hidden', '');
    if (elements.bgGallery) elements.bgGallery.setAttribute('hidden', '');
    if (elements.bgOptions) elements.bgOptions.setAttribute('hidden', '');
    if (elements.bgToggle) {
      elements.bgToggle.setAttribute('hidden', '');
      elements.bgToggle.classList.remove('active');
    }
    if (elements.bgClear) elements.bgClear.setAttribute('hidden', '');
    syncHasMediaClass();
    updateGameFlagVisibility();
  }

  function hideHashtagSuggest() {
    if (elements.hashtagSuggest) elements.hashtagSuggest.setAttribute('hidden', '');
    elements.hashtagsPill?.classList.remove('is-active');
    elements.editor?.classList.remove('is-tags-open');
  }

  function suggestTags(text) {
    const raw = String(text || '');
    const hash = raw.match(/(^|\s)#([^\s#]*)$/);
    const q = hash ? String(hash[2] || '').toLowerCase() : '';
    const pool = [...POPULAR_HASHTAGS];
    HASHTAG_WORDS.forEach((item) => {
      if (!pool.includes(item.tag)) pool.push(item.tag);
    });
    if (q) return pool.filter((tag) => tag.toLowerCase().includes(q)).slice(0, 6);
    const hits = [];
    HASHTAG_WORDS.forEach((item) => {
      if (item.words.some((word) => raw.includes(word)) && !hits.includes(item.tag)) hits.push(item.tag);
    });
    const merged = hits.slice();
    POPULAR_HASHTAGS.forEach((tag) => {
      if (!merged.includes(tag)) merged.push(tag);
    });
    return merged.slice(0, 6);
  }

  function textHasHashtagCue(text) {
    if (/(^|\s)#([^\s#]*)$/.test(text)) return true;
    return HASHTAG_WORDS.some((item) => item.words.some((word) => String(text || '').includes(word)));
  }

  function showHashtagSuggest(text) {
    if (!elements.hashtagSuggest || !elements.hashtagSuggestList) return;
    const list = suggestTags(text);
    elements.hashtagSuggestList.innerHTML = list
      .map((tag) => `<button type="button" class="compose-hashtag-chip" data-tag="${tag}" role="option">#${tag}</button>`)
      .join('');
    if (!list.length) {
      hideHashtagSuggest();
      return;
    }
    elements.hashtagSuggest.removeAttribute('hidden');
    elements.hashtagsPill?.classList.add('is-active');
    elements.editor?.classList.add('is-tags-open');
  }

  function insertHashtag(tag) {
    if (!elements.textarea || !tag) return;
    const clean = String(tag).replace(/^#/, '');
    const cur = elements.textarea.value || '';
    const needsSpace = cur && !/\s$/.test(cur);
    // אם כבר מקלידים #חלקי — מחליפים את החלק האחרון | HYPER CORE TECH
    const replaced = cur.replace(/(^|\s)#([^\s#]*)$/, `$1#${clean} `);
    if (replaced !== cur) {
      elements.textarea.value = replaced;
    } else {
      elements.textarea.value = cur + (needsSpace ? ' ' : '') + `#${clean} `;
    }
    elements.textarea.focus();
    hideHashtagSuggest();
    try {
      elements.textarea.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {}
  }

  function syncHasMediaClass() {
    const editor = elements.editor || document.getElementById('composeEditor');
    if (!editor) return;
    editor.classList.toggle('compose-editor--has-media', !!state.media);
  }

  // חלק קומפוזר (compose.js) – הצגת תיבת "זה משחק" כשיש לינק https בטקסט | HYPER CORE TECH
  function updateGameFlagVisibility() {
    const wrap = elements.gameFlagWrap;
    const checkbox = elements.markAsGame;
    if (!wrap) return;

    const show = state.composeMode === 'text' && !state.media;
    const text = elements.textarea ? elements.textarea.value : '';
    const AppLive = window.NostrApp || {};
    const liveUrl = typeof AppLive.extractHlsUrlFromText === 'function'
      ? AppLive.extractHlsUrlFromText(text)
      : '';
    const autoGame = typeof AppLive.extractGameUrlFromText === 'function'
      ? AppLive.extractGameUrlFromText(text)
      : '';
    const anyLink = typeof AppLive.extractEmbeddableGameUrlFromText === 'function'
      ? AppLive.extractEmbeddableGameUrlFromText(text)
      : '';

    if (!show || liveUrl || (!anyLink && !autoGame)) {
      wrap.hidden = true;
      if (!show || liveUrl || !anyLink) {
        state.markAsGame = false;
        if (checkbox) {
          checkbox.checked = false;
          delete checkbox.dataset.userTouched;
        }
      }
      return;
    }

    // זיהוי אוטומטי — בלי תיבת סימון כפולה לתצוגה | HYPER CORE TECH
    if (autoGame) {
      wrap.hidden = true;
      state.markAsGame = true;
      if (checkbox) checkbox.checked = true;
      return;
    }

    wrap.hidden = false;
  }

  function showComposeStep(step) {
    // רענון הפניות מה-DOM — מונע מצב תקוע אחרי פרסום/סגירה | HYPER CORE TECH
    elements.chooser = document.getElementById('composeChooser') || elements.chooser;
    elements.editor = document.getElementById('composeEditor') || elements.editor;

    const nextStep = step === 'editor' ? 'editor' : 'chooser';
    state.step = nextStep;

    const applyStepVisibility = (el, isActive) => {
      if (!el) return;
      if (isActive) {
        el.removeAttribute('hidden');
        el.hidden = false;
        el.style.removeProperty('display');
        el.classList.add('is-compose-step-active');
        el.classList.remove('is-compose-step-hidden');
      } else {
        el.setAttribute('hidden', '');
        el.hidden = true;
        el.style.display = 'none';
        el.classList.remove('is-compose-step-active');
        el.classList.add('is-compose-step-hidden');
      }
    };

    applyStepVisibility(elements.chooser, nextStep === 'chooser');
    applyStepVisibility(elements.editor, nextStep === 'editor');
    updateTextToolsVisibility();
    updateComposeLegalState();
  }

  // פונקציות התקדמות גרפיות חדשות
  function setProgressWithMeter(percent, stage, icon = '🎬') {
    if (!elements.status) return;
    
    const progressHTML = `
      <div class="progress-with-icon">
        <div class="progress-icon">${icon}</div>
        <div class="progress-text">${getProgressMessage(stage, percent)}</div>
        <div class="progress-spinner"></div>
      </div>
      <div class="progress-meter">
        <div class="progress-meter-fill" style="width: ${percent}%"></div>
      </div>
    `;
    
    elements.status.innerHTML = progressHTML;
    elements.status.className = 'compose-dialog__status';
  }

  function setProgressWithIcon(message, icon = '📤', showSpinner = true) {
    if (!elements.status) return;
    
    const progressHTML = `
      <div class="progress-with-icon">
        <div class="progress-icon">${icon}</div>
        <div class="progress-text">${message}</div>
        ${showSpinner ? '<div class="progress-spinner"></div>' : ''}
      </div>
    `;
    
    elements.status.innerHTML = progressHTML;
    elements.status.className = 'compose-dialog__status';
  }

  function getProgressMessage(stage, percent) {
    const messages = {
      'loading': 'טוען מנוע דחיסה...',
      'analyzing': 'מנתח וידאו...',
      'compressing': `מעבד וידאו... ${percent}%`,
      'finalizing': 'משלים עיבוד...',
      'uploading': `מעלה וידאו... ${percent}%`,
      'optimizing': `מייעל... ${percent}%`,
      'complete': 'הווידאו מוכן'
    };
    
    return messages[stage] || `מעבד... ${percent}%`;
  }

  function setBgTextOnly(value) {
    state.bgTextOnly = !!value;
    if (state.bgTextOnly) {
      setStatus('הטקסט יוצג רק על התמונה.', 'info');
    }
  }

  // חלק אפקטים (compose.js) – שליטה ידנית על הפעלת אפקט הזום בלופ | HYPER CORE TECH
  function setBgZoomFx(value) {
    const isEnabled = !!value;
    state.bgZoomFx = isEnabled;
    state.fx = isEnabled ? 'zoomin' : null;
  }

  function resetStatus() {
    setStatus('', 'info');
  }

  function clearMediaPreview() {
    state.media = null;
    state.mediaNsfw = null;
    state.captionTrack = null;
    state.captionSourceTrack = null;
    state.captionMeta = null;
    state.mediaNsfwToken = (state.mediaNsfwToken || 0) + 1;
    // איפוס קלט הקובץ כדי לאפשר בחירה חוזרת של אותו קובץ | HYPER CORE TECH
    if (elements.mediaInput) {
      elements.mediaInput.value = '';
    }
    if (elements.previewContainer) {
      elements.previewContainer.classList.remove('is-visible');
      elements.previewContainer.style.aspectRatio = '';
    }
    elements.editor?.classList.remove('is-media-cover');
    if (elements.previewImage) {
      elements.previewImage.style.display = 'none';
      elements.previewImage.src = '';
      elements.previewImage.removeAttribute('class');
      elements.previewImage.style.cssText = '';
    }
    if (elements.previewVideo) {
      elements.previewVideo.style.display = 'none';
      elements.previewVideo.removeAttribute('src');
      elements.previewVideo.load();
    }
    syncHasMediaClass();
    updateTextToolsVisibility();
  }

  function showMediaPreview(media) {
    if (!elements.previewContainer) return;
    elements.previewContainer.classList.add('is-visible');
    elements.previewContainer.removeAttribute('hidden');
    elements.editor?.classList.add('is-media-cover');
    if (elements.previewImage) elements.previewImage.style.display = 'none';
    if (elements.previewVideo) elements.previewVideo.style.display = 'none';
    syncHasMediaClass();
    updateTextToolsVisibility();

    if (media.type === 'image') {
      elements.previewImage.src = media.dataUrl;
      elements.previewImage.style.display = 'block';
      elements.previewImage.alt = 'תצוגה מקדימה';
      elements.previewImage.style.objectFit = 'cover';
      elements.previewImage.style.width = '100%';
      elements.previewImage.style.height = '100%';
      elements.previewImage.style.maxWidth = 'none';
      elements.previewImage.style.maxHeight = 'none';
      elements.previewContainer.style.aspectRatio = 'auto';
    } else if (media.type === 'video') {
      elements.previewVideo.src = media.dataUrl;
      elements.previewVideo.style.display = 'block';
      elements.previewVideo.style.objectFit = 'cover';
      elements.previewVideo.style.width = '100%';
      elements.previewVideo.style.height = '100%';
      elements.previewVideo.style.maxWidth = 'none';
      elements.previewVideo.style.maxHeight = 'none';
      elements.previewContainer.style.aspectRatio = 'auto';
      elements.previewVideo.muted = true;
      elements.previewVideo.playsInline = true;
      elements.previewVideo.removeAttribute('controls');
      elements.previewVideo.load();
      // פריים ראשון + יחס מקורי (16:9 / 9:16 וכו') | HYPER CORE TECH
      const seekPreview = () => {
        try {
          if (elements.previewVideo.readyState >= 1) {
            elements.previewVideo.currentTime = Math.min(0.1, elements.previewVideo.duration || 0.1);
          }
        } catch (_) {}
      };
      elements.previewVideo.addEventListener('loadedmetadata', seekPreview, { once: true });
    }
  }

  async function resizeImage(file) {
    // זיהוי יחס רוחב-גובה לפני ה-resize
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
    
    const aspectRatio = img.width / img.height;
    console.log('[COMPOSE] Original image dimensions:', {
      width: img.width,
      height: img.height,
      aspectRatio: aspectRatio.toFixed(2),
      orientation: aspectRatio > 1.2 ? 'landscape' : aspectRatio < 0.8 ? 'portrait' : 'square'
    });
    
    // ניקוי ה-URL זמני
    URL.revokeObjectURL(img.src);
    
    if (typeof App.resizeImageToDataUrl === 'function') {
      // התאמת המימדים לפי יחס הרוחב-גובה
      let maxWidth, maxHeight;
      
      if (aspectRatio > 1.2) {
        // תמונה רוחבית - מקסימום רוחב 1080, גובה מתאים
        maxWidth = 1080;
        maxHeight = Math.floor(1080 / aspectRatio);
      } else if (aspectRatio < 0.8) {
        // תמונה אנכית - מקסימום גובה 1080, רוחב מתאים
        maxHeight = 1080;
        maxWidth = Math.floor(1080 * aspectRatio);
      } else {
        // תמונה ריבועית או קרובה - מימדים שווים
        maxWidth = maxHeight = 1080;
      }
      
      console.log('[COMPOSE] Resizing image to:', {
        maxWidth,
        maxHeight,
        aspectRatio: aspectRatio.toFixed(2)
      });
      
      return App.resizeImageToDataUrl(file, maxWidth, maxHeight, 0.85);
    }
    
    // Fallback אם הפונקציה לא זמינה
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function contentCheckMessage(result) {
    const Check = window.SosNsfwCheck;
    if (result && result.error) return (Check && Check.FAILED_MESSAGE) || 'לא הצלחנו לבדוק את זה עכשיו. נסו שוב בעוד רגע.';
    return (Check && Check.BLOCKED_MESSAGE) || 'עמכם הסליחה, אי אפשר לשתף את זה. יש כאן תוכן לא הולם. בחרו תמונה או סרטון אחר.';
  }

  async function screenMediaFile(file) {
    const Check = window.SosNsfwCheck;
    if (!Check || typeof Check.checkMedia !== 'function') {
      return { ok: false, error: true, message: 'לא הצלחנו לבדוק את זה עכשיו. נסו שוב בעוד רגע.' };
    }
    try { Check.ensureModel(); } catch (_) {}
    try {
      return await Check.checkMedia(file);
    } catch (err) {
      return { ok: false, error: true, message: (err && err.message) || 'לא הצלחנו לבדוק את זה עכשיו. נסו שוב בעוד רגע.' };
    }
  }

  /**
   * Last gate of every way to publish: the added media was checked, and so is every picture or video link in the text.
   * Returns '' or the message for the user.
   */
  async function contentBlocker() {
    const Check = window.SosNsfwCheck;
    if (state.media && state.mediaNsfw !== 'ok') {
      return state.mediaNsfw === 'checking'
        ? ((Check && Check.CHECKING_MESSAGE) || 'בודקים את התוכן…')
        : contentCheckMessage({ ok: false });
    }
    const text = elements.textarea ? elements.textarea.value : '';
    if (!Check || typeof Check.checkText !== 'function') {
      return /^\s*(https?:|data:|blob:)/im.test(text) ? contentCheckMessage({ error: true }) : '';
    }
    if (!Check.mediaLinks(text).length) return '';
    setStatus(Check.CHECKING_MESSAGE);
    const verdict = await Check.checkText(text);
    return verdict.ok ? '' : Check.messageFor(verdict, true);
  }

  async function handleMediaInput(event) {
    const [file] = event.target.files || [];
    console.log('[COMPOSE] handleMediaInput called with:', {
      file: file ? {
        name: file.name,
        type: file.type,
        size: (file.size / 1024 / 1024).toFixed(2) + 'MB'
      } : null
    });
    
    if (!file) {
      clearMediaPreview();
      resetStatus();
      return;
    }

    try {
      resetStatus();
      // אם המשתמש בוחר מדיה ידנית – ביטול מצב רקע מהטקסט
      clearTextareaBg();
      
      // חלק וידאו (compose.js) – טיפול בקבצי וידאו עם דחיסה והעלאה
      const isVideo = (file.type && file.type.startsWith('video/'))
        || /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(file.name || '')
        || (file.type === 'application/octet-stream' && /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(file.name || ''));
      if (isVideo) {
        console.log('[COMPOSE] Processing video file...');
        const normalized = typeof App.normalizeVideoFile === 'function'
          ? App.normalizeVideoFile(file)
          : file;
        await handleVideoFile(normalized);
        event.target.value = '';
        return;
      }
      
      // טיפול בתמונות – מנוע SOS Squash (WebP/JPG + HEIC + EXIF strip + צילום/גרפיקה) | HYPER CORE TECH
      const isImage = (file.type && file.type.startsWith('image/'))
        || (window.SosSquash && typeof window.SosSquash.looksLikeHeic === 'function' && window.SosSquash.looksLikeHeic(file))
        || /\.(jpe?g|png|webp|gif|bmp|avif|hei[cf])$/i.test(file.name || '');

      let dataUrl = '';
      let squashedImage = null;
      let screenTarget = file;
      if (isImage) {
        setProgressWithIcon('מעבד תמונה...', '🖼️');
        if (window.SosSquash && typeof window.SosSquash.compressImage === 'function') {
          try {
            const sq = await window.SosSquash.compressImage(file);
            if (sq && sq.best && sq.best.blob && sq.best.blob.size > 0) {
              squashedImage = sq;
              const bestMime = sq.best.format || sq.best.blob.type || 'image/webp';
              const bestExt = bestMime === 'image/webp' ? 'webp' : 'jpg';
              dataUrl = URL.createObjectURL(sq.best.blob);
              try {
                screenTarget = new File([sq.best.blob], `image.${bestExt}`, { type: bestMime });
              } catch (_) {
                screenTarget = sq.best.blob;
              }
              console.log('[COMPOSE] SOS Squash image done:', {
                fromKB: (file.size / 1024).toFixed(1),
                toKB: (sq.best.bytes / 1024).toFixed(1),
                format: bestMime,
                dims: `${sq.width}x${sq.height}`,
                contentType: sq.source?.contentType,
                heic: !!sq.source?.converted,
                ms: sq.ms,
              });
            }
          } catch (sqImgErr) {
            console.warn('[COMPOSE] SOS Squash image failed, falling back to legacy resize:', sqImgErr?.message || sqImgErr);
          }
        }
        if (!dataUrl) {
          dataUrl = await resizeImage(file);
        }
        setProgressWithIcon('התמונה מוכנה!', '✅');
      } else {
        setStatus('סוג הקובץ לא נתמך. בחר תמונה או וידאו.', 'error');
        event.target.value = '';
        return;
      }

      if (!dataUrl) {
        setStatus('נכשלה טעינת הקובץ. נסה שוב.', 'error');
        event.target.value = '';
        return;
      }

      if (!squashedImage && App.MAX_INLINE_MEDIA_LENGTH && dataUrl.length > App.MAX_INLINE_MEDIA_LENGTH) {
        setStatus('המדיה גדולה מדי. נסה קובץ קטן יותר.', 'error');
        clearMediaPreview();
        event.target.value = '';
        return;
      }

      const checkToken = (state.mediaNsfwToken || 0) + 1;
      state.mediaNsfwToken = checkToken;
      state.mediaNsfw = 'checking';
      state.media = squashedImage
        ? {
            type: 'image',
            dataUrl,
            imageBlob: squashedImage.best.blob,
            mimeType: squashedImage.best.format || squashedImage.best.blob.type || 'image/webp',
            size: squashedImage.best.bytes || squashedImage.best.blob.size,
            width: squashedImage.width,
            height: squashedImage.height,
            pendingImageUpload: true,
            originalFile: file,
          }
        : { type: 'image', dataUrl };
      showMediaPreview(state.media);
      showComposeStep('editor');
      setStatus((window.SosNsfwCheck && window.SosNsfwCheck.CHECKING_MESSAGE) || 'בודקים את התוכן…');
      updateComposeLegalState();
      const verdict = await screenMediaFile(screenTarget);
      if (checkToken !== state.mediaNsfwToken) return;
      if (!verdict || !verdict.ok) {
        clearMediaPreview();
        setStatus(contentCheckMessage(verdict), 'error');
        return;
      }
      state.mediaNsfw = 'ok';
      updateComposeLegalState();
      if (state.composeMode === 'camera') resetStatus();
      else setStatus('המדיה נוספה. לחיצה על התצוגה תסיר אותה.');
    } catch (err) {
      console.error('Media load failed', err);
      setStatus('שגיאה בטעינת המדיה. נסה קובץ אחר.', 'error');
      clearMediaPreview();
    } finally {
      event.target.value = '';
    }
  }

  // חלק וידאו (compose.js) – טיפול בקובץ וידאו: תצוגה מקדימה בלבד, העיבוד יקרה בפרסום
  async function handleVideoFile(file) {
    console.log('[COMPOSE] handleVideoFile started:', {
      name: file.name,
      type: file.type,
      size: (file.size / 1024 / 1024).toFixed(2) + 'MB'
    });
    
    const MAX_VIDEO_SIZE = 100 * 1024 * 1024; // 100MB
    
    // בדיקת גודל
    if (file.size > MAX_VIDEO_SIZE) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      setStatus(`הוידיאו גדול מדי (${sizeMB}MB). מקסימום 100MB.`, 'error');
      return;
    }

    try {
      // יצירת תצוגה מקדימה מיידית - ללא עיבוד
      const previewUrl = URL.createObjectURL(file);
      
      // שמירת הקובץ המקורי לעיבוד מאוחר יותר
      state.media = {
        type: 'video',
        dataUrl: previewUrl,
        originalFile: file, // שומרים את הקובץ המקורי לעיבוד בפרסום
        pendingProcessing: true, // סימון שצריך עיבוד
        size: file.size,
        mimeType: file.type || 'video/mp4'
      };

      const checkToken = (state.mediaNsfwToken || 0) + 1;
      state.mediaNsfwToken = checkToken;
      state.mediaNsfw = 'checking';
      showMediaPreview(state.media);
      showComposeStep('editor');
      setStatus((window.SosNsfwCheck && window.SosNsfwCheck.CHECKING_MESSAGE) || 'בודקים את התוכן…');
      updateComposeLegalState();
      const verdict = await screenMediaFile(file);
      if (checkToken !== state.mediaNsfwToken) return;
      if (!verdict || !verdict.ok) {
        clearMediaPreview();
        setStatus(contentCheckMessage(verdict), 'error');
        return;
      }
      state.mediaNsfw = 'ok';
      updateComposeLegalState();
      setStatus(`וידאו מוכן (${(file.size / (1024 * 1024)).toFixed(1)}MB) — אפשר לפרסם`);
      console.log('[COMPOSE] Video preview ready, processing will happen on publish');
    } catch (err) {
      console.error('Video preview failed', err);
      setStatus(err.message || 'שגיאה בטעינת הוידאו', 'error');
      clearMediaPreview();
    }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  // חלק מדיה (compose.js) – דחיסה+העלאה לפני כל פרסום (וידאו + תמונות) — קריטי שלא ידלגו | HYPER CORE TECH
  async function ensureVideoReadyForPublish(onProgress) {
    if (!state.media) return state.media;

    // חלק תמונות (compose.js) – העלאת תמונה דחוסה (WebP/JPG) ל-Blossom לשמירת איכות מלאה עם fallback ל-inline | HYPER CORE TECH
    if (state.media.type === 'image' && state.media.pendingImageUpload && state.media.imageBlob) {
      const reportImg = (p) => {
        if (typeof onProgress === 'function') { try { onProgress(p); } catch (_) {} }
        if (typeof window.updateProcessingStatus === 'function') {
          try { window.updateProcessingStatus(p?.stage || 'uploading', p?.percent ?? 0); } catch (_) {}
        }
      };
      reportImg({ stage: 'uploading', percent: 25 });
      let uploadedUrl = '';
      if (typeof App.uploadToBlossom === 'function') {
        try {
          uploadedUrl = await App.uploadToBlossom(state.media.imageBlob);
        } catch (err) {
          console.warn('[COMPOSE] Image Blossom upload failed, falling back to inline data URL:', err?.message || err);
        }
      }
      if (!uploadedUrl) {
        let inlineUrl = await blobToDataUrl(state.media.imageBlob);
        const maxLen = App.MAX_INLINE_MEDIA_LENGTH || 150000;
        if (inlineUrl.length > maxLen && state.media.originalFile) {
          try {
            inlineUrl = await resizeImage(state.media.originalFile);
          } catch (_) {
            inlineUrl = await shrinkAlbumDataUrl(inlineUrl, 960, 0.72);
          }
        }
        uploadedUrl = inlineUrl;
      }
      try {
        if (typeof state.media.dataUrl === 'string' && state.media.dataUrl.startsWith('blob:')) {
          URL.revokeObjectURL(state.media.dataUrl);
        }
      } catch (_) {}
      state.media.url = uploadedUrl;
      state.media.dataUrl = uploadedUrl;
      state.media.pendingImageUpload = false;
      delete state.media.imageBlob;
      delete state.media.originalFile;
      reportImg({ stage: 'complete', percent: 100 });
      return state.media;
    }

    // חלק אלבום תמונות (compose.js) – העלאת תמונות האלבום ל-Blossom עם fallback לתקציב inline | HYPER CORE TECH
    if (state.media.type === 'image' && Array.isArray(state.media.pendingAlbumBlobs) && state.media.pendingAlbumBlobs.length) {
      const blobs = state.media.pendingAlbumBlobs;
      const uploadedUrls = [];
      let allUploaded = typeof App.uploadToBlossom === 'function';
      if (allUploaded) {
        for (let i = 0; i < blobs.length; i += 1) {
          try {
            const url = await App.uploadToBlossom(blobs[i]);
            if (url) uploadedUrls.push(url);
            else { allUploaded = false; break; }
          } catch (_) {
            allUploaded = false;
            break;
          }
        }
      }
      if (allUploaded && uploadedUrls.length === blobs.length) {
        (state.media.album || []).forEach((u) => {
          try { if (typeof u === 'string' && u.startsWith('blob:')) URL.revokeObjectURL(u); } catch (_) {}
        });
        state.media.album = uploadedUrls;
        state.media.dataUrl = uploadedUrls[0];
        state.media.url = uploadedUrls[0];
      } else {
        let dataUrls = [];
        for (let i = 0; i < blobs.length; i += 1) {
          dataUrls.push(await blobToDataUrl(blobs[i]));
        }
        const budget = 140000;
        let edge = 960;
        let quality = 0.72;
        while (dataUrls.reduce((sum, url) => sum + url.length, 0) > budget && quality >= 0.45) {
          const next = [];
          for (const url of dataUrls) next.push(await shrinkAlbumDataUrl(url, edge, quality));
          dataUrls = next;
          edge = Math.max(480, Math.round(edge * 0.8));
          quality -= 0.08;
        }
        state.media.album = dataUrls;
        state.media.dataUrl = dataUrls[0];
      }
      delete state.media.pendingAlbumBlobs;
      return state.media;
    }

    if (state.media.type !== 'video') {
      return state.media;
    }
    if (!state.media.pendingProcessing || !state.media.originalFile) {
      return state.media;
    }

    const file = state.media.originalFile;
    console.log('[COMPOSE] ensureVideoReadyForPublish', {
      name: file.name,
      sizeMB: (file.size / (1024 * 1024)).toFixed(2),
      type: file.type,
    });

    const report = (progress) => {
      try {
        if (typeof onProgress === 'function') onProgress(progress);
      } catch (_) {}
      const stage = progress?.stage || 'compressing';
      const pct = typeof progress?.percent === 'number' ? Math.round(progress.percent) : '';
      try {
        if (typeof window.updateProcessingStatus === 'function') {
          window.updateProcessingStatus(stage, progress?.percent);
        }
      } catch (_) {}
      try {
        setStatus(getProgressMessage(stage === 'loading' ? 'analyzing' : stage, pct));
      } catch (_) {}
    };

    if (typeof App.compressVideo !== 'function') {
      console.error('[COMPOSE] App.compressVideo not available');
      throw new Error('מנוע דחיסת הווידאו לא זמין');
    }

    report({ stage: 'loading', percent: 3 });
    const result = await App.compressVideo(file, report);
    console.log('[COMPOSE] Video compression done:', {
      method: result.method,
      reason: result.reason || null,
      originalMB: (file.size / (1024 * 1024)).toFixed(2),
      compressedMB: (result.size / (1024 * 1024)).toFixed(2),
      ratio: result.compressionRatio,
    });

    report({ stage: 'uploading', percent: 8 });
    let uploadedUrl = '';
    try {
      const uploadResult = await uploadVideoToBlossom(result.blob, result.hash);
      if (uploadResult && uploadResult.url) {
        uploadedUrl = uploadResult.url;
      } else {
        throw new Error('העלאה נכשלה');
      }
    } catch (uploadErr) {
      console.warn('[COMPOSE] Blossom upload failed, falling back to data URL', uploadErr);
      uploadedUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(result.blob);
      });
    }

    if (!uploadedUrl) {
      throw new Error('העלאת הווידאו נכשלה');
    }

    try {
      if (typeof state.media.dataUrl === 'string' && state.media.dataUrl.startsWith('blob:')) {
        URL.revokeObjectURL(state.media.dataUrl);
      }
    } catch (_) {}

    state.media.url = uploadedUrl;
    state.media.dataUrl = uploadedUrl;
    state.media.hash = result.hash;
    state.media.size = result.size;
    state.media.mimeType = result.type || 'video/mp4';
    state.media.pendingProcessing = false;
    state.media.compressionMethod = result.method || null;
    state.media.compressionRatio = result.compressionRatio || null;
    delete state.media.originalFile;

    if (typeof App.registerFileAvailability === 'function' && result.hash && result.blob) {
      try {
        await App.registerFileAvailability(result.hash, result.blob, result.type || 'video/mp4');
        console.log('[COMPOSE] וידאו נרשם ב-P2P:', result.hash);
      } catch (err) {
        console.warn('[COMPOSE] רישום P2P נכשל:', err);
      }
    }

    report({ stage: 'complete', percent: 100 });
    return state.media;
  }

  // חלק וידאו (compose.js) – עיבוד ישיר מקובץ (API ישן / בדיקות)
  async function processAndUploadVideo(file) {
    console.log('[COMPOSE] processAndUploadVideo started');
    state.media = {
      type: 'video',
      dataUrl: '',
      originalFile: file,
      pendingProcessing: true,
      size: file.size,
      mimeType: file.type || 'video/mp4',
    };
    const media = await ensureVideoReadyForPublish();
    return {
      url: media?.url || media?.dataUrl,
      hash: media?.hash,
      size: media?.size,
      mimeType: media?.mimeType || 'video/mp4',
      blob: null,
    };
  }

  // חלק וידאו (compose.js) – העלאה ל-Blossom/void.cat
  async function uploadVideoToBlossom(blob, hash) {
    try {
      // ניסיון העלאה דרך uploadToBlossom אם קיים
      if (typeof App.uploadToBlossom === 'function') {
        const url = await App.uploadToBlossom(blob);
        return { url, hash };
      }

      // Fallback: העלאה ישירה ל-void.cat
      const formData = new FormData();
      formData.append('file', blob, 'video.webm');

      const response = await fetch('https://void.cat/upload', {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        throw new Error('Upload failed: ' + response.statusText);
      }

      const data = await response.json();
      const url = data.file?.url || data.url;
      
      if (!url) {
        throw new Error('No URL in upload response');
      }

      return { url, hash };
    } catch (err) {
      console.error('Blossom upload failed', err);
      throw new Error('העלאת הוידאו נכשלה. בדוק חיבור לאינטרנט.');
    }
  }

  function removeMedia() {
    if (state.composeMode === 'camera') return;
    if (!state.media) return;
    const mode = state.composeMode;
    clearMediaPreview();
    // אחרי הסרת מדיה ממצלמה/העלאה — חזרה למסך 3 הבחירות | HYPER CORE TECH
    if (mode === 'upload' || mode === 'camera') {
      if (elements.textarea) {
        elements.textarea.value = '';
      }
      if (elements.termsAck) {
        elements.termsAck.checked = false;
      }
      if (window.NostrApp?.bg && typeof window.NostrApp.bg.onReset === 'function') {
        try { window.NostrApp.bg.onReset(); } catch (_) {}
      } else {
        setBackgroundActive(false);
      }
      clearTextareaBg();
      state.composeMode = 'text';
      updateComposeLegalState();
      showComposeStep('chooser');
      setStatus('המדיה הוסרה. בחרו שוב מה לשתף.');
      return;
    }
    updateTextToolsVisibility();
    setStatus('המדיה הוסרה.');
  }

  function applyTextareaBg(url) {
    // חלק קומפוזר – מציג רקע בתוך תיבת הטקסט, מונע גלילה מיותרת
    if (!elements.textarea) return;
    elements.textarea.style.backgroundImage = url ? `url('${url}')` : '';
    elements.textarea.style.backgroundSize = 'cover';
    elements.textarea.style.backgroundPosition = 'center';
    elements.textarea.style.backgroundRepeat = 'no-repeat';
    elements.textarea.style.backgroundColor = 'transparent';
    elements.textarea.style.color = '#fff';
    elements.textarea.style.textShadow = '0 1px 2px rgba(0,0,0,0.7)';
    elements.textarea.style.caretColor = '#fff';
    elements.textarea.style.padding = '20px';
  }

  function clearTextareaBg() {
    if (!elements.textarea) return;
    elements.textarea.style.backgroundImage = '';
    elements.textarea.style.backgroundSize = '';
    elements.textarea.style.backgroundPosition = '';
    elements.textarea.style.backgroundRepeat = '';
    elements.textarea.style.backgroundColor = '';
    elements.textarea.style.color = '';
    elements.textarea.style.textShadow = '';
    elements.textarea.style.caretColor = '';
    elements.textarea.style.padding = '';
  }

  async function fetchBackgroundsFromPicsum() {
    // חלק רקעים – מביא עד 12 רקעים רנדומליים מ-Picsum ללא צורך במפתח
    try {
      const page = Math.max(1, Math.floor(Math.random() * 50));
      const res = await fetch(`https://picsum.photos/v2/list?page=${page}&limit=12`);
      const arr = await res.json();
      return Array.isArray(arr)
        ? arr.map((x) => (x && x.id ? `https://picsum.photos/id/${x.id}/1080/1080` : null)).filter(Boolean)
        : [];
    } catch (e) {
      console.warn('Picsum fetch failed', e);
      return [];
    }
  }

  function renderBackgroundGallery(urls) {
    if (!elements.bgGallery) return;
    if (!Array.isArray(urls) || urls.length === 0) {
      elements.bgGallery.innerHTML = '';
      elements.bgGallery.setAttribute('hidden', '');
      return;
    }
    const items = urls.slice(0, 12).map((u) => `<button type="button" class="compose-bg__item" data-bg="${u}" style="background-image:url('${u}')"></button>`);
    elements.bgGallery.innerHTML = items.join('');
    elements.bgGallery.removeAttribute('hidden');
    Array.from(elements.bgGallery.querySelectorAll('button.compose-bg__item')).forEach((btn) => {
      btn.addEventListener('click', () => {
        const url = btn.getAttribute('data-bg');
        if (url) selectBackground(url);
      });
    });
  }

  function setBackgroundActive(active) {
    state.backgroundActive = !!active;
    if (!state.backgroundActive) {
      state.selectedBackgroundUrl = '';
      state.bgImage = null;
      state.bgTextOnly = false;
      setBgZoomFx(false);
      if (elements.bgTextOnlyToggle) {
        elements.bgTextOnlyToggle.checked = false;
      }
      if (elements.bgZoomToggle) {
        elements.bgZoomToggle.checked = false;
      }
      if (elements.bgGallery) elements.bgGallery.setAttribute('hidden', '');
      if (elements.bgOptions) elements.bgOptions.setAttribute('hidden', '');
      return;
    }
    // טוען גלריה טרייה בכל הפעלה
    fetchBackgroundsFromPicsum().then((urls) => {
      state.backgroundChoices = urls;
      renderBackgroundGallery(urls);
    });
    if (elements.bgOptions) {
      elements.bgOptions.removeAttribute('hidden');
    }
  }

  function selectBackground(url) {
    state.selectedBackgroundUrl = url;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      state.bgImage = img;
      regenerateBackgroundMedia();
    };
    img.onerror = () => {
      setStatus('טעינת הרקע נכשלה. נסה רקע אחר.', 'error');
    };
    img.src = url;
  }

  function wrapText(ctx, text, maxWidth, lineHeight) {
    const words = (text || '').split(/\s+/);
    const lines = [];
    let line = '';
    for (let n = 0; n < words.length; n += 1) {
      const testLine = line ? `${line} ${words[n]}` : words[n];
      const { width } = ctx.measureText(testLine);
      if (width > maxWidth && line) {
        lines.push(line);
        line = words[n];
      } else {
        line = testLine;
      }
    }
    if (line) lines.push(line);
    return lines.slice(0, 10); // הגבלה סבירה
  }

  function exportCanvasUnderLimitLocal(canvas) {
    const limit = (window.App && (App.MAX_INLINE_MEDIA_LENGTH || App.MAX_INLINE_PICTURE_LENGTH)) || 250000;
    const qualities = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.2, 0.15];
    const sizes = [1080, 960, 840, 720, 640, 600, 512, 448, 384, 320];
    for (let s = 0; s < sizes.length; s += 1) {
      const target = sizes[s];
      if (canvas.width !== target || canvas.height !== target) {
        const tmp = document.createElement('canvas');
        tmp.width = target; tmp.height = target;
        const tctx = tmp.getContext('2d');
        tctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, target, target);
        canvas = tmp;
      }
      for (let q = 0; q < qualities.length; q += 1) {
        const url = canvas.toDataURL('image/jpeg', qualities[q]);
        if (!limit || url.length <= limit) return url;
      }
    }
    return canvas.toDataURL('image/jpeg', 0.12);
  }

  function regenerateBackgroundMedia() {
    if (!state.backgroundActive || state.media || !state.bgImage || !elements.textarea) return;
    const text = elements.textarea.value.trim();
    if (!text) return;
    const size = 1080;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    // צייר רקע מכסה
    const img = state.bgImage;
    const ratio = Math.max(size / img.width, size / img.height);
    const w = img.width * ratio;
    const h = img.height * ratio;
    const dx = (size - w) / 2;
    const dy = (size - h) / 2;
    ctx.drawImage(img, dx, dy, w, h);
    // שכבת כהות קלה לשיפור ניגודיות
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, 0, size, size);
    // טקסט
    const padding = 80;
    const maxWidth = size - padding * 2;
    let fontSize = 64;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 4;
    // התאמת גודל פונט גסה
    ctx.font = `${fontSize}px sans-serif`;
    let lines = wrapText(ctx, text, maxWidth, fontSize * 1.3);
    while (lines.length > 6 && fontSize > 28) {
      fontSize -= 4;
      ctx.font = `${fontSize}px sans-serif`;
      lines = wrapText(ctx, text, maxWidth, fontSize * 1.3);
    }
    const lineHeight = fontSize * 1.3;
    const totalH = lines.length * lineHeight;
    let y = size / 2 - totalH / 2 + lineHeight / 2;
    lines.forEach((ln) => {
      ctx.strokeText(ln, size / 2, y);
      ctx.fillText(ln, size / 2, y);
      y += lineHeight;
    });
    const dataUrl = exportCanvasUnderLimitLocal(canvas);
    state.media = { type: 'image', dataUrl };
    state.mediaNsfw = 'ok';
    showMediaPreview(state.media);
  }

  function syncProfileDetails() {
    if (!App.profile) return;
    if (elements.profileName) {
      elements.profileName.textContent = App.profile.name;
    }
    if (elements.profileBio) {
      elements.profileBio.textContent = App.profile.bio;
    }
    if (elements.profileAvatar) {
      elements.profileAvatar.innerHTML = '';
      if (App.profile.picture) {
        const img = document.createElement('img');
        img.src = App.profile.picture;
        img.alt = App.profile.name;
        elements.profileAvatar.appendChild(img);
      } else {
        elements.profileAvatar.textContent = App.profile.avatarInitials || 'AN';
      }
    }
  }

  function openFileInputElement(input) {
    if (!input) return false;
    try { input.value = ''; } catch (_) {}
    try {
      if (typeof input.showPicker === 'function') {
        input.showPicker();
        return true;
      }
    } catch (err) {
      console.warn('[COMPOSE] showPicker failed, falling back to click', err);
    }
    try {
      input.click();
      return true;
    } catch (err2) {
      console.warn('[COMPOSE] file input click failed', err2);
      return false;
    }
  }

  function ensureMediaInputBound() {
    // חלק קומפוזר – מבטיח שמאזין change מחובר לקלט המדיה גם לאחר שינוי מיקום ב-DOM
    const input = document.getElementById('composeMediaInput');
    if (!input) return;
    elements.mediaInput = input;
    // חלק מובייל (compose.js) – מסיר hidden שחוסם file picker ב-WebView | HYPER CORE TECH
    if (input.hasAttribute('hidden')) {
      input.removeAttribute('hidden');
    }
    input.classList.add('compose-media-input');
    if (!input.getAttribute('accept')) {
      input.setAttribute('accept', 'image/*,video/*');
    }
    if (state.mediaInputBound) return;
    input.addEventListener('change', (event) => {
      handleMediaInput(event).catch((err) => {
        console.error('Media handler error', err);
        setStatus('שגיאה בטעינת הקובץ.', 'error');
      });
    });
    state.mediaInputBound = true;
  }

  function openCompose(rawOptions) {
    // רק אובייקט options מפורש (step/mode/composeMode/keep*) נחשב; Event → {} | HYPER CORE TECH
    let options = {};
    if (rawOptions && typeof rawOptions === 'object') {
      const looksLikeEvent = typeof rawOptions.preventDefault === 'function' || rawOptions instanceof Event;
      const hasComposeKeys = ['step', 'mode', 'composeMode', 'keepDraft', 'keepTerms', 'preserveForPublish']
        .some((key) => Object.prototype.hasOwnProperty.call(rawOptions, key));
      if (!looksLikeEvent && hasComposeKeys) {
        options = rawOptions;
      } else if (!looksLikeEvent && rawOptions.target == null && rawOptions.type == null) {
        options = rawOptions;
      }
    }

    const app = window.NostrApp || {};
    // בדיקת מצב אורח - חסימת פרסום פוסט למשתמשים לא מחוברים | HYPER CORE TECH
    if (app && typeof app.requireAuth === 'function') {
      if (!app.requireAuth('כדי לפרסם פוסט צריך להתחבר או להירשם.')) {
        return;
      }
    }
    
    // מי שעוד לא אושר מקבל הסבר כבר בלחיצה על הפלוס, לפני שהוא בוחר או מצלם משהו
    if (app.ApprovalGate && !app.ApprovalGate.check('post_create').ok) {
      app.ApprovalGate.require('post_create').then((ok) => { if (ok) openCompose(options); });
      return;
    }

    // סגירת פאנל פרופיל אם פתוח | HYPER CORE TECH
    if (typeof app.closeProfilePanel === 'function') {
      app.closeProfilePanel();
    }
    
    try { window.SosNsfwCheck?.ensureModel(); } catch (_) {}
    syncProfileDetails();
    resetStatus();
    ensureMediaInputBound();
    if (elements.policyCheckbox) {
      elements.policyCheckbox.checked = false;
    }
    if (elements.rightsCheckbox) {
      elements.rightsCheckbox.checked = false;
    }
    if (elements.termsAck && !options.keepTerms) {
      elements.termsAck.checked = false;
    }
    updateComposeLegalState();

    // פוסט חדש = תמיד chooser. editor רק עם step/mode מפורש | HYPER CORE TECH
    const forceEditor = options.step === 'editor' || options.mode === 'editor';
    const requestedStep = forceEditor ? 'editor' : 'chooser';

    // דסקטופ+מובייל: + נפתח למסך שיתוף/מצלמה (דסקטופ בלי מצלמה נשאר במסך) | HYPER CORE TECH
    if (!forceEditor && typeof window.openVideoRecordModal === 'function') {
      try {
        if (elements.modal?.classList.contains('is-visible')) {
          closeCompose({ keepDraft: true, skipResume: true });
        }
      } catch (_) {}
      window.openVideoRecordModal();
      return;
    }

    if (requestedStep === 'chooser') {
      // איפוס מלא לפני הצגה — גם אם נשאר מצב editor אחרי פרסום | HYPER CORE TECH
      if (!options.keepDraft) {
        if (elements.textarea) elements.textarea.value = '';
        clearMediaPreview();
        try {
          if (window.NostrApp?.bg && typeof window.NostrApp.bg.onReset === 'function') {
            window.NostrApp.bg.onReset();
          } else {
            setBackgroundActive(false);
          }
        } catch (_) {
          setBackgroundActive(false);
        }
        clearTextareaBg();
        setBgZoomFx(false);
        if (elements.bgZoomToggle) elements.bgZoomToggle.checked = false;
        if (elements.bgClear) elements.bgClear.setAttribute('hidden', '');
        state.editingOriginalId = null;
      }
      state.composeMode = 'text';
      state.step = 'chooser';
    }

    if (options.composeMode) {
      state.composeMode = options.composeMode;
    }

    // קודם שלב, אחר כך הצגת מודאל
    showComposeStep(requestedStep);
    // וידוא כפול מול ה-DOM (למקרה שמשהו מחזיר editor) | HYPER CORE TECH
    if (requestedStep === 'chooser') {
      showComposeStep('chooser');
    }

    try {
      if (typeof App !== 'undefined' && typeof App.pauseAllFeedVideos === 'function') {
        App.pauseAllFeedVideos();
      } else if (typeof window.pauseAllFeedVideos === 'function') {
        window.pauseAllFeedVideos();
      }
    } catch (_) {}

    elements.modal.style.display = 'flex';
    elements.modal.classList.add('is-visible');
    elements.modal.setAttribute('aria-hidden', 'false');

    if (requestedStep === 'editor' && elements.textarea) {
      const focusCaption = () => {
        try { elements.textarea.focus({ preventScroll: true }); }
        catch (_) { try { elements.textarea.focus(); } catch (__) {} }
      };
      focusCaption();
      requestAnimationFrame(focusCaption);
    }
    
    setupMobileKeyboardHandling();
    
    if (window.NostrApp?.bg && !window.NostrApp._bgBound) {
      window.NostrApp.bg.bind({
        elements,
        state,
        setStatus,
        showMediaPreview,
        getText: () => (elements.textarea ? elements.textarea.value : ''),
        applyTextareaBg,
        clearTextareaBg,
      });
      window.NostrApp._bgBound = true;
    }
    try {
      if (window.NostrApp?.bg && typeof window.NostrApp.bg.onOpenCompose === 'function') {
        window.NostrApp.bg.onOpenCompose();
      } else {
        setBackgroundActive(false);
      }
    } catch (_) {
      setBackgroundActive(false);
    }

    // אם נפתחנו ל-chooser — ודא שוב אחרי onOpenCompose שלא נשאר editor גלוי | HYPER CORE TECH
    if (requestedStep === 'chooser') {
      showComposeStep('chooser');
    }
  }

  function closeCompose(rawOptions) {
    let options = {};
    if (rawOptions && typeof rawOptions === 'object') {
      const looksLikeEvent = typeof rawOptions.preventDefault === 'function' || rawOptions instanceof Event;
      if (!looksLikeEvent) options = rawOptions;
    }
    elements.modal.classList.remove('is-visible');
    elements.modal.setAttribute('aria-hidden', 'true');
    elements.modal.style.display = 'none';
    // איפוס מצב לסגירה רגילה; בפרסום שומרים טיוטה עד סיום ההעלאה | HYPER CORE TECH
    if (!options.preserveForPublish && state.composeMode === 'camera') {
      try { window.videoRecorder?.rememberComposeCaption(); } catch (_) {}
    }
    if (!options.preserveForPublish && !options.keepDraft) {
      resetCompose();
    } else {
      // גם בשימור טיוטה — אל תשאיר את המודאל על editor גלוי ב-DOM attributes | HYPER CORE TECH
      // (המודאל מוסתר; השלב נשאר ב-state לצורך פרסום)
    }
    if (!options.skipResume) {
      try {
        const recordOpen = document.getElementById('videoRecordModal')?.classList.contains('is-visible');
        if (!recordOpen) {
          if (typeof App.maybeResumeFeedAfterChat === 'function') {
            App.maybeResumeFeedAfterChat();
          }
          if (typeof window.resumeCenteredFeedVideo === 'function') {
            window.resumeCenteredFeedVideo();
          } else if (typeof App !== 'undefined' && typeof App.resumeCenteredFeedVideo === 'function') {
            App.resumeCenteredFeedVideo();
          }
        }
      } catch (_) {}
    }
  }

  function resetCompose() {
    if (elements.textarea) {
      elements.textarea.value = '';
    }
    if (elements.mediaInput) {
      elements.mediaInput.value = '';
    }
    clearMediaPreview();
    resetStatus();
    // חלק קומפוזר – איפוס מצב עריכה
    state.editingOriginalId = null;
    state.composeMode = 'text';
    state.captionTrack = null;
    state.captionSourceTrack = null;
    state.captionMeta = null;
    // חלק רקעים – איפוס סטייט
    if (window.NostrApp?.bg && typeof window.NostrApp.bg.onReset === 'function') {
      window.NostrApp.bg.onReset();
    } else {
      setBackgroundActive(false);
    }
    clearTextareaBg();
    setBgZoomFx(false);
    if (elements.bgZoomToggle) {
      elements.bgZoomToggle.checked = false;
    }
    if (elements.policyCheckbox) {
      elements.policyCheckbox.checked = false;
    }
    if (elements.rightsCheckbox) {
      elements.rightsCheckbox.checked = false;
    }
    if (elements.termsAck) {
      elements.termsAck.checked = false;
    }
    state.markAsGame = false;
    if (elements.markAsGame) {
      elements.markAsGame.checked = false;
      delete elements.markAsGame.dataset.userTouched;
    }
    if (elements.gameFlagWrap) elements.gameFlagWrap.hidden = true;
    setComposeGameMode(false);
    updateTextToolsVisibility();
    hideHashtagSuggest();
    updateComposeLegalState();
    showComposeStep('chooser');
  }

  // פונקציית זיהוי מובייל
  function isMobile() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
           (window.innerWidth <= 768 && 'ontouchstart' in window);
  }

  // התאמת המודאל למקלדת במובייל
  function setupMobileKeyboardHandling() {
    if (!elements.modal) return;
    elements.modal.style.transform = 'none';
  }

  function getComposePayload() {
    // הצ'קבוקסים הועברו לחלון תנאים נפרד - אין צורך לבדוק כאן
    const text = elements.textarea ? elements.textarea.value.trim() : '';
    const includeTextContent = !(state.backgroundActive && state.bgTextOnly);
    const textContent = includeTextContent ? text : '';

    if (!textContent && !state.media) {
      setStatus('כתוב טקסט או הוסף מדיה לפני הפרסום.', 'error');
      return null;
    }

    const AppLive = window.NostrApp || {};
    const liveUrl = (!state.media && typeof AppLive.extractHlsUrlFromText === 'function')
      ? AppLive.extractHlsUrlFromText(textContent)
      : '';
    const autoGameUrl = (!state.media && !liveUrl && typeof AppLive.extractGameUrlFromText === 'function')
      ? AppLive.extractGameUrlFromText(textContent)
      : '';
    const forcedGameUrl = (!state.media && !liveUrl && (state.markAsGame || (elements.markAsGame && elements.markAsGame.checked))
      && typeof AppLive.extractEmbeddableGameUrlFromText === 'function')
      ? AppLive.extractEmbeddableGameUrlFromText(textContent)
      : '';
    const gameUrl = autoGameUrl || forcedGameUrl || '';
    const gameForced = !!(gameUrl && (!autoGameUrl || (state.markAsGame || elements.markAsGame?.checked)));

    const parts = [];
    if (textContent) {
      parts.push(textContent);
    }
    
    // חלק וידאו (compose.js) – אם יש וידאו מועלה, נשתמש ב-URL במקום dataUrl
    if (state.media) {
      if (state.media.type === 'image' && Array.isArray(state.media.album) && state.media.album.length > 1) {
        state.media.album.forEach((url) => parts.push(url));
      } else if (state.media.url) {
        parts.push(state.media.url);
      } else if (state.media.dataUrl) {
        parts.push(state.media.dataUrl);
      }
    }

    // אם יש לינק HLS בטקסט — מוודאים שהוא בשורה נפרדת בתוכן | HYPER CORE TECH
    if (liveUrl && !parts.some((p) => String(p).includes(liveUrl))) {
      parts.push(liveUrl);
    }
    if (gameUrl && !parts.some((p) => String(p).includes(gameUrl))) {
      parts.push(gameUrl);
    }

    const content = parts.join('\n');
    const textLimit = typeof App.MAX_TEXT_CONTENT_LENGTH === 'number' ? App.MAX_TEXT_CONTENT_LENGTH : 8000;
    if (textContent && textContent.length > textLimit) {
      setStatus('הטקסט ארוך מדי. קיצור קטן אמור לפתור.', 'error');
      return null;
    }

    // חלק וידאו (compose.js) – הוספת תגיות Nostr למדיה
    const mediaTags = [];
    if (state.media && state.media.type === 'video') {
      const mediaSource = state.media.url || state.media.dataUrl || '';
      if (mediaSource) {
        mediaTags.push(['media', state.media.mimeType || 'video/webm', mediaSource, state.media.hash || '']);
      }
      try {
        const capTag = window.SosCaptionsFeed && typeof window.SosCaptionsFeed.buildPublishTag === 'function'
          ? window.SosCaptionsFeed.buildPublishTag(state)
          : null;
        if (Array.isArray(capTag) && capTag.length >= 2) mediaTags.push(capTag);
      } catch (_) {}
    } else if (state.media && state.media.type === 'image' && Array.isArray(state.media.album) && state.media.album.length > 1) {
      mediaTags.push(['album', String(state.media.albumSeconds || 5)]);
      mediaTags.push(['t', 'sos-album']);
    } else if (state.media && state.media.type === 'image' && state.media.url) {
      mediaTags.push(['media', state.media.mimeType || 'image/webp', state.media.url]);
    } else if (liveUrl) {
      mediaTags.push(['media', 'application/vnd.apple.mpegurl', liveUrl]);
      mediaTags.push(['t', 'live-hls']);
    } else if (gameUrl) {
      mediaTags.push(['media', 'text/html', gameUrl]);
      mediaTags.push(['t', 'game-embed']);
    }

    return {
      content,
      text: textContent,
      media: state.media,
      mediaTags,
      liveUrl: liveUrl || null,
      gameUrl: gameUrl || null,
      gameForced: gameForced || false,
      // חלק קומפוזר – החזרת מזהה הפוסט המקורי (אם בעריכה)
      originalId: state.editingOriginalId || null,
    };
  }

  function initListeners() {
    ensureMediaInputBound();

    // כפתור פרסם בתפריט — תמיד פותח chooser לפוסט חדש (בלי step:editor) | HYPER CORE TECH
    const navComposeBtn = document.getElementById('navCompose');
    if (navComposeBtn && !navComposeBtn.dataset.composeBound) {
      navComposeBtn.dataset.composeBound = '1';
      navComposeBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openCompose({});
      });
    }

    if (elements.previewContainer) {
      elements.previewContainer.addEventListener('click', removeMedia);
    }

    if (elements.uploadChoice) {
      elements.uploadChoice.addEventListener('click', (event) => {
        // חלק מובייל (compose.js) – ה-input השקוף מקבל את הלחיצה ישירות; בלי click() כפול | HYPER CORE TECH
        event.stopPropagation();
        state.composeMode = 'upload';
        ensureMediaInputBound();
        if (event.target?.closest?.('input[type="file"]')) {
          return;
        }
        // דסקטופ/fallback בלבד אם הלחיצה לא נחתה על ה-input
        const input = elements.mediaInput || document.getElementById('composeMediaInput');
        if (input && event.target !== input) {
          openFileInputElement(input);
        }
      });
    }

    if (elements.textChoice) {
      elements.textChoice.addEventListener('click', () => {
        state.composeMode = 'text';
        showComposeStep('editor');
        if (elements.textarea && !isMobile()) {
          elements.textarea.focus();
        }
      });
    }

    // חלק האשטאגים (compose.js) – הצעות פופולריות במבנה בלבד | HYPER CORE TECH
    if (elements.hashtagsPill && !elements.hashtagsPill.dataset.bound) {
      elements.hashtagsPill.dataset.bound = '1';
      elements.hashtagsPill.addEventListener('click', () => {
        const open = elements.hashtagSuggest && !elements.hashtagSuggest.hasAttribute('hidden');
        if (open) {
          hideHashtagSuggest();
          return;
        }
        if (!elements.textarea) return;
        const cur = elements.textarea.value || '';
        if (!/(^|\s)#([^\s#]*)$/.test(cur)) {
          elements.textarea.value = cur + (cur && !/\s$/.test(cur) ? ' ' : '') + '#';
        }
        elements.textarea.focus();
        showHashtagSuggest(elements.textarea.value || '');
      });
    }
    if (elements.hashtagSuggestList && !elements.hashtagSuggestList.dataset.bound) {
      elements.hashtagSuggestList.dataset.bound = '1';
      elements.hashtagSuggestList.addEventListener('click', (event) => {
        const chip = event.target?.closest?.('[data-tag]');
        if (!chip) return;
        insertHashtag(chip.getAttribute('data-tag'));
      });
    }
    if (elements.textarea && !elements.textarea.dataset.hashtagBound) {
      elements.textarea.dataset.hashtagBound = '1';
      elements.textarea.addEventListener('input', () => {
        const cur = elements.textarea.value || '';
        const pillOpen = elements.hashtagsPill?.classList.contains('is-active');
        if (textHasHashtagCue(cur) || pillOpen) showHashtagSuggest(cur);
        else hideHashtagSuggest();
        updateComposeLegalState();
      });
    }

    if (elements.backButton) {
      const returnToPhotoEdit = () => {
        resetStatus();
        const fromShareFlow = state.composeMode === 'camera';
        const shareFile = state.media?.originalFile
          || window.videoRecorder?.lastShareFile
          || null;
        if (fromShareFlow && window.videoRecorder?.hasComposeDraft?.()) {
          window.videoRecorder.rememberComposeCaption();
          closeCompose({ skipResume: true });
          window.videoRecorder.restoreComposeDraft();
          return true;
        }
        if (fromShareFlow && typeof window.openVideoRecordReview === 'function') {
          if (state.media) clearMediaPreview();
          if (elements.mediaInput) elements.mediaInput.value = '';
          closeCompose({ keepDraft: true, skipResume: true });
          if (shareFile) window.openVideoRecordReview(shareFile);
          else if (typeof window.openVideoRecordModal === 'function') window.openVideoRecordModal();
          return true;
        }
        return false;
      };
      elements.backButton.addEventListener('click', () => {
        if (returnToPhotoEdit()) return;
        if (state.media) {
          clearMediaPreview();
        }
        if (elements.mediaInput) {
          elements.mediaInput.value = '';
        }
        if (elements.textarea) {
          elements.textarea.value = '';
        }
        if (window.NostrApp?.bg && typeof window.NostrApp.bg.onReset === 'function') {
          window.NostrApp.bg.onReset();
        } else {
          setBackgroundActive(false);
        }
        clearTextareaBg();
        state.composeMode = 'text';
        state.editingOriginalId = null;
        if (elements.termsAck) {
          elements.termsAck.checked = false;
        }
        updateComposeLegalState();
        showComposeStep('chooser');
      });
    }

    const editorClose = document.getElementById('composeEditorClose');
    if (editorClose && !editorClose.dataset.bound) {
      editorClose.dataset.bound = '1';
      editorClose.addEventListener('click', () => {
        if (state.composeMode === 'camera' && elements.backButton) {
          elements.backButton.click();
          return;
        }
        closeCompose();
      });
    }

    if (elements.termsAck) {
      elements.termsAck.addEventListener('change', updateComposeLegalState);
    }

    if (elements.publishButton) {
      elements.publishButton.addEventListener('click', () => {
        if (elements.publishButton.disabled || !elements.publishButton.classList.contains('is-ready')) return;
        const sheet = document.getElementById('composeShareConfirm');
        if (!sheet) {
          if (typeof window.publishFromCompose === 'function') window.publishFromCompose();
          return;
        }
        sheet.hidden = false;
        sheet.removeAttribute('hidden');
      });
    }
    const shareStay = document.getElementById('composeShareStay');
    const shareGo = document.getElementById('composeShareGo');
    const shareSheet = document.getElementById('composeShareConfirm');
    const closeShare = () => {
      if (!shareSheet) return;
      shareSheet.hidden = true;
      shareSheet.setAttribute('hidden', '');
    };
    shareStay?.addEventListener('click', closeShare);
    shareSheet?.addEventListener('click', (event) => {
      if (event.target === shareSheet) closeShare();
    });
    shareGo?.addEventListener('click', () => {
      closeShare();
      if (typeof window.publishFromCompose === 'function') window.publishFromCompose();
    });

    // חיבור מודול הרקעים המרכזי (אם נטען), מונע מאזינים כפולים
    if (window.NostrApp?.bg && !window.NostrApp._bgBound) {
      window.NostrApp.bg.bind({
        elements,
        state,
        setStatus,
        showMediaPreview,
        getText: () => (elements.textarea ? elements.textarea.value : ''),
        applyTextareaBg,
        clearTextareaBg,
      });
      window.NostrApp._bgBound = true;
    } else if (elements.bgToggle && !window.NostrApp?.bg) {
      // fallback: רק אם המודול לא קיים – מאזין בסיסי לכפתור
      elements.bgToggle.addEventListener('click', async () => {
        if (state.media) {
          setStatus('כדי להשתמש ברקע, הסר תחילה מדיה שהוספת.', 'info');
          return;
        }
        const next = !state.backgroundActive;
        setBackgroundActive(next);
        if (next && elements.textarea) {
          elements.textarea.dispatchEvent(new Event('input'));
        }
      });
    }

    if (elements.textarea) {
      elements.textarea.addEventListener('input', () => {
        updateComposeLivePreview();
        if (!window.NostrApp?.bg) {
          if (!state.media && state.backgroundActive && state.bgImage) {
            regenerateBackgroundMedia();
          }
        }
      });
    }

    if (elements.markAsGame) {
      elements.markAsGame.addEventListener('change', () => {
        elements.markAsGame.dataset.userTouched = '1';
        state.markAsGame = !!elements.markAsGame.checked;
        updateComposeLivePreview();
      });
    }

    if (elements.bgClear) {
      elements.bgClear.addEventListener('click', () => {
        // הסרת רקע טקסט: ניקוי state.media אם מקורו רקע, ניקוי רקע מהטקסט, והצגת הגלריה מחדש אם מצב רקע פעיל
        clearTextareaBg();
        if (state.media && state.media.type === 'image') {
          // מאפשר להסיר רק את הרקע; לא נוגעים במדיה ידנית אחרת
          state.media = null;
        }
        if (elements.previewContainer) {
          elements.previewContainer.classList.remove('is-visible');
          elements.previewContainer.setAttribute('hidden', '');
        }
        if (window.NostrApp?.bg) {
          // הצג מחדש את הגלריה לבחירה חדשה
          window.NostrApp.bg.setActive(true);
        } else if (elements.bgGallery) {
          elements.bgGallery.removeAttribute('hidden');
        }
        if (elements.bgOptions) {
          elements.bgOptions.setAttribute('hidden', '');
        }
        if (elements.bgTextOnlyToggle) {
          elements.bgTextOnlyToggle.checked = false;
        }
        state.bgTextOnly = false;
        updateTextToolsVisibility();
        setStatus('הרקע הוסר.');
      });
    }

    if (elements.bgTextOnlyToggle) {
      elements.bgTextOnlyToggle.addEventListener('change', (event) => {
        setBgTextOnly(Boolean(event.target.checked));
      });
    }

    if (elements.bgZoomToggle) {
      elements.bgZoomToggle.addEventListener('change', (event) => {
        const enabled = Boolean(event.target.checked);
        if (!state.backgroundActive && enabled) {
          setStatus('הפעל אפקט זום מחייב רקע פעיל.', 'info');
          event.target.checked = false;
          return;
        }
        setBgZoomFx(enabled);
      });
    }

    if (elements.policyCheckbox) {
      elements.policyCheckbox.addEventListener('change', () => {
        updateComposeLegalState();
      });
    }
    if (elements.rightsCheckbox) {
      elements.rightsCheckbox.addEventListener('change', () => {
        updateComposeLegalState();
      });
    }
  }

  function setComposeDraft(text, mediaDataUrl, originalId = null) {
    // חלק קומפוזר – טוען טיוטה מוכנה (לעריכה או לשחזור), כולל מדיה
    try {
      if (elements.textarea) {
        elements.textarea.value = text || '';
      }
      if (mediaDataUrl) {
        if (typeof mediaDataUrl === 'string' && mediaDataUrl.startsWith('data:video/')) {
          state.media = { type: 'video', dataUrl: mediaDataUrl };
        } else if (typeof mediaDataUrl === 'string' && mediaDataUrl.startsWith('data:image/')) {
          state.media = { type: 'image', dataUrl: mediaDataUrl };
        }
        if (state.media) {
          const draftToken = (state.mediaNsfwToken || 0) + 1;
          state.mediaNsfwToken = draftToken;
          state.mediaNsfw = 'checking';
          showMediaPreview(state.media);
          Promise.resolve(window.SosNsfwCheck ? window.SosNsfwCheck.checkLink(mediaDataUrl) : { ok: false, error: true }).then((verdict) => {
            if (draftToken !== state.mediaNsfwToken) return;
            state.mediaNsfw = verdict.ok ? 'ok' : 'blocked';
            if (!verdict.ok) {
              clearMediaPreview();
              setStatus(contentCheckMessage(verdict), 'error');
            }
            updateComposeLegalState();
          });
        } else {
          clearMediaPreview();
        }
      } else {
        clearMediaPreview();
      }
      state.editingOriginalId = originalId || null;
      state.composeMode = state.media ? 'upload' : 'text';
      openCompose({ step: 'editor', keepDraft: true, keepTerms: false });
      showComposeStep('editor');
    } catch (err) {
      console.warn('Failed setting compose draft', err);
    }
  }

  function clearEditing() {
    // חלק קומפוזר – ניקוי מצב העריכה בלבד (ללא מחיקת תוכן הטיוטה)
    state.editingOriginalId = null;
  }

  // חלק קומפוזר (compose.js) – תצוגה מקדימה כשמזהים לינק ערוץ חי / משחק בטקסט | HYPER CORE TECH
  function setComposeGameMode(active) {
    if (elements.editor) {
      elements.editor.classList.toggle('is-compose-game', !!active);
    }
  }

  function updateComposeLivePreview() {
    const container = elements.previewContainer;
    if (!container) return;

    const existing = container.querySelector('.compose-live-preview');
    if (existing) existing.remove();
    const existingGame = container.querySelector('.compose-game-preview');
    if (existingGame) existingGame.remove();

    if (state.media || state.composeMode !== 'text') {
      setComposeGameMode(false);
      updateGameFlagVisibility();
      return;
    }

    const text = elements.textarea ? elements.textarea.value : '';
    const AppLive = window.NostrApp || {};
    const liveUrl = typeof AppLive.extractHlsUrlFromText === 'function'
      ? AppLive.extractHlsUrlFromText(text)
      : '';
    const autoGameUrl = (!liveUrl && typeof AppLive.extractGameUrlFromText === 'function')
      ? AppLive.extractGameUrlFromText(text)
      : '';
    const markGame = !!(state.markAsGame || elements.markAsGame?.checked);
    const forcedGameUrl = (!liveUrl && markGame && typeof AppLive.extractEmbeddableGameUrlFromText === 'function')
      ? AppLive.extractEmbeddableGameUrlFromText(text)
      : '';
    const gameUrl = autoGameUrl || forcedGameUrl || '';

    updateGameFlagVisibility();
    setComposeGameMode(!!gameUrl);

    if (!liveUrl && !gameUrl) {
      if (!state.media) {
        container.classList.remove('is-visible');
        container.setAttribute('hidden', '');
      }
      return;
    }

    const preview = liveUrl
      ? (typeof AppLive.buildComposeLivePreview === 'function' ? AppLive.buildComposeLivePreview(liveUrl, text) : null)
      : (typeof AppLive.buildComposeGamePreview === 'function' ? AppLive.buildComposeGamePreview(gameUrl) : null);
    if (!preview) return;

    if (elements.previewImage) elements.previewImage.style.display = 'none';
    if (elements.previewVideo) elements.previewVideo.style.display = 'none';
    container.appendChild(preview);
    container.classList.add('is-visible');
    container.removeAttribute('hidden');
    // במצב משחק התצוגה עצמה מספיקה — בלי סטטוס כפול שתופס גובה | HYPER CORE TECH
    if (liveUrl) {
      setStatus('זוהה ערוץ חי — יפורסם עם תג LIVE IPTV', 'success');
    } else {
      resetStatus();
    }
  }

  // חלק קומפוזר (compose.js) – פרסום פוסט: דחיסת וידאו → בניית payload → חתימה ופרסום | HYPER CORE TECH
  async function publishPostImpl() {
    // חלון השיתוף כבר סגור בזמן הפרסום, ולכן שגיאה מוצגת גם בחלון נפרד
    const fail = (text, code) => {
      setStatus(text, 'error');
      const gateUi = window.NostrApp?.ApprovalGate;
      if (gateUi && !(modal && modal.classList.contains('is-visible'))) gateUi.prompt(code || text, 'post_create');
    };
    const stopAnim = () => {
      try { if (typeof window.stopProcessingAnimation === 'function') window.stopProcessingAnimation(); } catch (_) {}
    };

    try {
      resetStatus();
      const Gate = window.NostrApp.ApprovalGate;
      if (!Gate.check('post_create').ok) setStatus('בודקים שהחשבון אושר…');
      const gate = await Gate.ensure('post_create');
      if (!gate.ok) {
        fail(Gate.message(gate.code), gate.code);
        stopAnim();
        return;
      }
      resetStatus();
      const blocker = await contentBlocker();
      if (blocker) {
        fail(blocker);
        stopAnim();
        return;
      }
      resetStatus();

      // קריטי: מדיה ממתינה (וידאו או תמונה) תמיד עוברת דחיסה+העלאה לפני בניית ה-payload | HYPER CORE TECH
      const hasPendingMedia =
        (state.media?.type === 'video' && state.media.pendingProcessing && state.media.originalFile) ||
        (state.media?.type === 'image' && (state.media.pendingImageUpload || (Array.isArray(state.media.pendingAlbumBlobs) && state.media.pendingAlbumBlobs.length > 0)));
      if (hasPendingMedia) {
        try {
          if (typeof window.startProcessingAnimation === 'function') {
            window.startProcessingAnimation();
          }
          await ensureVideoReadyForPublish();
        } catch (videoErr) {
          console.error('[COMPOSE] Media processing failed before publish', videoErr);
          fail(videoErr?.message || 'שגיאה בעיבוד המדיה');
          stopAnim();
          return;
        }
      }

      const payload = getComposePayload();
      if (!payload) {
        stopAnim();
        return;
      }

      const app = window.NostrApp || {};
      if (!app.pool || !Array.isArray(app.relayUrls) || app.relayUrls.length === 0) {
        fail('אין חיבור לרשת. נסו שוב בעוד רגע.');
        stopAnim();
        return;
      }
      if (
        !(app.SosCryptoSigner && app.SosCryptoSigner.hasIdentityKey()) ||
        !app.publicKey
      ) {
        fail('חסר מפתח או חתימה. היכנסו לחשבון ונסו שוב.');
        stopAnim();
        return;
      }

      // בניית אירוע Kind 1
      const tags = [];
      if (Array.isArray(payload.mediaTags) && payload.mediaTags.length) {
        payload.mediaTags.forEach((t) => { if (Array.isArray(t)) tags.push(t); });
      }
      if (app.NETWORK_TAG) {
        tags.push(['t', app.NETWORK_TAG]);
      }

      const event = {
        kind: 1,
        pubkey: app.publicKey,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content: String(payload.content || '').trim(),
      };

      setStatus('מפרסם...');
      const signed = await Promise.resolve(app.SosCryptoSigner.signFeedEvent(event));
      await app.pool.publish(app.relayUrls, signed);

      // עדכון UI
      setStatus('פורסם בהצלחה');
      // חלק עדכון בזמן אמת (compose.js) – קריאה לעדכון הפיד הראשי והפיד הווידאו מיד אחרי פרסום | HYPER CORE TECH
      try { if (typeof app.onPostPublished === 'function') app.onPostPublished(signed); } catch (_) {}
      try { if (typeof app.onVideoPostPublished === 'function') app.onVideoPostPublished(signed); } catch (_) {}
      // אחרי פרסום — חזרה מפורשת ל-chooser לפני הסגירה | HYPER CORE TECH
      state.editingOriginalId = null;
      state.composeMode = 'text';
      try { window.videoRecorder?.clearComposeDraft(); } catch (_) {}
      resetCompose();
      showComposeStep('chooser');
      closeCompose();
      stopAnim();
    } catch (err) {
      console.error('Failed to publish post', err);
      fail('שגיאה בפרסום. נסו שוב.');
      stopAnim();
    }
  }

  initListeners();

  Object.assign(App, {
    setComposeStatus: setStatus,
    resetCompose,
    openCompose,
    closeCompose,
    getComposePayload,
    clearComposeMedia: removeMedia,
    showComposeStep,
    // חלק קומפוזר – API לזרימת עריכה
    setComposeDraft,
    clearEditing,
    // חלק קומפוזר – פרסום פוסט גלובלי כדי לתמוך ב-videos.html גם ללא app.js
    publishPost: publishPostImpl,
    // חלק וידאו – עיבוד והעלאת וידאו לפני פרסום (חובה לכל מסלול)
    processAndUploadVideo,
    ensureVideoReadyForPublish,
    composeContentBlocker: contentBlocker,
  });

  // פונקציות נפרדות לתמונה ווידיאו
  function handleImageInput(event) {
    console.log('[COMPOSE] handleImageInput called');
    handleMediaInput(event);
  }

  function handleVideoInput(event) {
    console.log('[COMPOSE] handleVideoInput called');
    handleMediaInput(event);
  }

  // חלק מעטפת Native (compose.js) – קבלת File מגשר APK בלי input HTML | HYPER CORE TECH
  function handleComposeMediaFile(file) {
    if (!file) return Promise.resolve();
    return handleMediaInput({
      target: {
        files: [file],
        value: '',
      },
    });
  }

  Object.assign(App, {
    handleComposeMediaFile,
  });

  // חשיפת פונקציות גלובליות עבור מודולים אחרים
  window.publishPost = publishPostImpl;
  window.handleMediaInput = handleMediaInput;

  async function shrinkAlbumDataUrl(dataUrl, maxEdge, quality) {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const edge = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height, 1);
    const scale = Math.min(1, maxEdge / edge);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function handleImageAlbum(files, options = {}) {
    const seconds = Math.max(1, Math.min(15, Number(options?.seconds) || 5));
    const incoming = (files || []).filter((file) => file && (
      String(file.type || '').startsWith('image/') ||
      (window.SosSquash && typeof window.SosSquash.looksLikeHeic === 'function' && window.SosSquash.looksLikeHeic(file)) ||
      /\.(jpe?g|png|webp|gif|bmp|avif|hei[cf])$/i.test(file.name || '')
    ));
    if (!incoming.length) return;
    setProgressWithIcon('מעבד תמונות...', '🖼️');
    const squashedEntries = [];
    for (const file of incoming) {
      if (window.SosSquash && typeof window.SosSquash.compressImage === 'function') {
        try {
          const sq = await window.SosSquash.compressImage(file);
          if (sq && sq.best && sq.best.blob && sq.best.blob.size > 0) {
            const bestMime = sq.best.format || sq.best.blob.type || 'image/webp';
            const bestExt = bestMime === 'image/webp' ? 'webp' : 'jpg';
            let screenFile = sq.best.blob;
            try { screenFile = new File([sq.best.blob], `album.${bestExt}`, { type: bestMime }); } catch (_) {}
            squashedEntries.push({ file, screenFile, blob: sq.best.blob });
            continue;
          }
        } catch (_) {}
      }
      squashedEntries.push({ file, screenFile: file, blob: null });
    }
    const list = [];
    let blocked = false;
    let failed = false;
    for (const entry of squashedEntries) {
      const verdict = await screenMediaFile(entry.screenFile);
      if (!verdict || !verdict.ok) {
        if (verdict && verdict.error) failed = true;
        else blocked = true;
        continue;
      }
      list.push(entry);
    }
    if (!list.length) {
      setStatus(failed && !blocked
        ? contentCheckMessage({ error: true })
        : contentCheckMessage({ ok: false }), 'error');
      return;
    }
    if (blocked || failed) setStatus(contentCheckMessage({ ok: false }), 'error');

    const allSquashed = list.every((e) => e.blob);
    if (allSquashed) {
      const previewUrls = list.map((e) => URL.createObjectURL(e.blob));
      state.media = {
        type: 'image',
        dataUrl: previewUrls[0],
        album: previewUrls,
        pendingAlbumBlobs: list.map((e) => e.blob),
        albumSeconds: seconds,
      };
    } else {
      let dataUrls = [];
      for (const entry of list) {
        const dataUrl = entry.blob ? await blobToDataUrl(entry.blob) : await resizeImage(entry.file);
        if (dataUrl) dataUrls.push(dataUrl);
      }
      if (!dataUrls.length) {
        setStatus('נכשלה טעינת התמונות. נסו שוב.', 'error');
        return;
      }
      const budget = 140000;
      let edge = 960;
      let quality = 0.72;
      while (dataUrls.reduce((sum, url) => sum + url.length, 0) > budget && quality >= 0.45) {
        const next = [];
        for (const url of dataUrls) {
          next.push(await shrinkAlbumDataUrl(url, edge, quality));
        }
        dataUrls = next;
        edge = Math.max(480, Math.round(edge * 0.8));
        quality -= 0.08;
      }
      state.media = {
        type: 'image',
        dataUrl: dataUrls[0],
        album: dataUrls,
        albumSeconds: seconds,
      };
    }
    state.mediaNsfw = 'ok';
    showMediaPreview(state.media);
    showComposeStep('editor');
    updateComposeLegalState();
    if (blocked || failed) {
      setStatus(contentCheckMessage({ ok: false }), 'error');
      return;
    }
    if (options.fromCamera) resetStatus();
    else setStatus(dataUrls.length > 1 ? `${dataUrls.length} תמונות מוכנות לפרסום` : 'המדיה נוספה. לחיצה על התצוגה תסיר אותה.');
  }

  window.handleImageAlbum = handleImageAlbum;
  window.handleImageInput = handleImageInput;
  window.handleVideoInput = handleVideoInput;
  window.handleComposeMediaFile = handleComposeMediaFile;
  window.openCompose = openCompose;
  window.closeCompose = closeCompose;
})(window);
