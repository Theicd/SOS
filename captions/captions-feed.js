/**
 * Feed captions: publish track with the post, overlay on playback, viewer-lang display.
 * Overlay only — never burns text into a new video file.
 */
(function initSosCaptionsFeed(global) {
  'use strict';

  const TAG = 'sos-cap';
  const VERSION = '20261201cap8';
  const MAX_TAG_CHARS = 28000;
  const MAX_CUES = 80;
  const SUPPORTED = ['en', 'he', 'ar', 'ru', 'es', 'fr', 'de', 'uk', 'it', 'pt', 'pl', 'tr', 'nl', 'zh', 'ja', 'ko', 'hi'];
  const RTL = ['he', 'ar', 'fa', 'yi'];
  const trackCache = new WeakMap();
  let translateLoad = null;

  function compactCues(cues) {
    return (cues || []).slice(0, MAX_CUES).map(function (cue, index) {
      return {
        id: cue && cue.id != null ? cue.id : ('c' + (index + 1)),
        start: Math.round((Number(cue && cue.start) || 0) * 100) / 100,
        end: Math.round((Number(cue && cue.end) || 0) * 100) / 100,
        text: String((cue && cue.text) || '').slice(0, 220)
      };
    }).filter(function (cue) {
      return cue.end > cue.start && cue.text;
    });
  }

  function normalizeLang(code) {
    const lang = String(code || '').toLowerCase().slice(0, 2);
    if (!lang || lang === 'und') return '';
    return SUPPORTED.indexOf(lang) >= 0 ? lang : lang;
  }

  function getViewerCaptionLang() {
    const own = global.SosLang && normalizeLang(global.SosLang.content);
    if (own) return own;
    try {
      const stored = normalizeLang(global.localStorage && global.localStorage.getItem('sos-ui-lang'));
      if (stored) return stored;
    } catch (_) {}
    const htmlLang = normalizeLang(document.documentElement && document.documentElement.lang);
    if (htmlLang) return htmlLang;
    return normalizeLang((global.navigator && (navigator.languages && navigator.languages[0])) || navigator.language) || 'he';
  }

  function isRtl(code) {
    return RTL.indexOf(normalizeLang(code)) >= 0;
  }

  function buildPayloadFromCompose(state) {
    if (!state) return null;
    const source = compactCues(state.captionSourceTrack || state.captionTrack || []);
    if (!source.length) return null;
    const meta = Object.assign({
      style: 'classic',
      fontSize: 'md',
      position: 'bottom',
      displayMode: 'movie'
    }, state.captionMeta || {});
    const sourceLang = normalizeLang(meta.sourceLang || meta.detected || meta.fromLang) || 'he';
    const displayLang = normalizeLang(meta.displayLang || meta.targetLang) || sourceLang;
    const display = compactCues(state.captionTrack || source);
    const tracks = {};
    tracks[sourceLang] = source;
    if (displayLang && displayLang !== sourceLang && display.length) {
      tracks[displayLang] = display;
    }
    return {
      v: 1,
      sourceLang: sourceLang,
      meta: {
        style: meta.style || 'classic',
        fontSize: meta.fontSize || 'md',
        position: meta.position || 'bottom',
        displayMode: meta.displayMode || 'movie'
      },
      tracks: tracks
    };
  }

  function buildPublishTag(state) {
    const payload = buildPayloadFromCompose(state);
    if (!payload) return null;
    let json = JSON.stringify(payload);
    if (json.length > MAX_TAG_CHARS) {
      // Prefer source track if payload is too large.
      payload.tracks = {};
      payload.tracks[payload.sourceLang] = compactCues((state && state.captionSourceTrack) || (state && state.captionTrack) || []);
      json = JSON.stringify(payload);
    }
    if (!json || json.length > MAX_TAG_CHARS) return null;
    return [TAG, json];
  }

  function parseFromEvent(event) {
    if (!event || !Array.isArray(event.tags)) return null;
    for (let i = 0; i < event.tags.length; i += 1) {
      const tag = event.tags[i];
      if (!Array.isArray(tag) || tag[0] !== TAG || !tag[1]) continue;
      try {
        const data = JSON.parse(tag[1]);
        if (!data || !data.tracks) return null;
        const sourceLang = normalizeLang(data.sourceLang) || 'he';
        const tracks = {};
        Object.keys(data.tracks).forEach(function (key) {
          const lang = normalizeLang(key);
          if (!lang) return;
          tracks[lang] = compactCues(data.tracks[key]);
        });
        if (!tracks[sourceLang] || !tracks[sourceLang].length) {
          const first = Object.keys(tracks)[0];
          if (!first) return null;
        }
        return {
          v: data.v || 1,
          sourceLang: sourceLang,
          meta: data.meta || {},
          tracks: tracks
        };
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  function findCue(cues, time) {
    const t = Number(time) || 0;
    for (let i = 0; i < (cues || []).length; i += 1) {
      if (t >= cues[i].start && t < cues[i].end) return cues[i];
    }
    return null;
  }

  function ensureTranslate() {
    if (global.CaptionsTranslate && global.CaptionsTranslate.translateCues) {
      return Promise.resolve(global.CaptionsTranslate);
    }
    if (translateLoad) return translateLoad;
    translateLoad = new Promise(function (resolve, reject) {
      const existing = document.querySelector('script[data-sos-cap-translate="1"]');
      if (existing) {
        existing.addEventListener('load', function () { resolve(global.CaptionsTranslate); }, { once: true });
        existing.addEventListener('error', function () { reject(new Error('translate load failed')); }, { once: true });
        return;
      }
      const policy = document.createElement('script');
      policy.src = './captions/captions-policy.js?v=' + VERSION;
      policy.async = false;
      const script = document.createElement('script');
      script.src = './captions/translate-main.js?v=' + VERSION;
      script.async = false;
      script.dataset.sosCapTranslate = '1';
      script.onload = function () { resolve(global.CaptionsTranslate); };
      script.onerror = function () { reject(new Error('translate load failed')); };
      document.head.appendChild(policy);
      document.head.appendChild(script);
    }).catch(function (err) {
      translateLoad = null;
      throw err;
    });
    return translateLoad;
  }

  function resolveTrack(captionData, wantLang) {
    if (!captionData || !captionData.tracks) return Promise.resolve([]);
    const want = normalizeLang(wantLang) || getViewerCaptionLang();
    const sourceLang = normalizeLang(captionData.sourceLang) || 'he';
    if (captionData.tracks[want] && captionData.tracks[want].length) {
      return Promise.resolve(captionData.tracks[want]);
    }
    const source = captionData.tracks[sourceLang] || captionData.tracks[Object.keys(captionData.tracks)[0]] || [];
    if (!source.length) return Promise.resolve([]);
    if (want === sourceLang) return Promise.resolve(source);
    return ensureTranslate().then(function (api) {
      if (!api || typeof api.translateCues !== 'function') return source;
      return api.translateCues(source, sourceLang, want).then(function (translated) {
        const next = compactCues(translated);
        captionData.tracks[want] = next;
        return next;
      }).catch(function () {
        return source;
      });
    }).catch(function () {
      return source;
    });
  }

  function applyLook(line, meta, lang) {
    if (!line) return;
    const style = (meta && meta.style) || 'classic';
    const size = (meta && meta.fontSize) || 'md';
    const pos = (meta && meta.position) || 'bottom';
    line.className = 'videos-feed__caption-line cap-style-' + style;
    line.setAttribute('data-cap-size', size);
    line.setAttribute('data-position', pos);
    line.dir = isRtl(lang) ? 'rtl' : 'ltr';
  }

  function attach(mediaDiv, videoEl, captionData) {
    if (!mediaDiv || !videoEl || !captionData) return;
    let line = mediaDiv.querySelector('.videos-feed__caption-line');
    if (!line) {
      line = document.createElement('div');
      line.className = 'videos-feed__caption-line';
      line.setAttribute('aria-live', 'off');
      mediaDiv.appendChild(line);
    }
    const viewerLang = getViewerCaptionLang();
    applyLook(line, captionData.meta, viewerLang);
    const state = { cues: [], lang: viewerLang };
    trackCache.set(mediaDiv, state);

    const paint = function () {
      const cue = findCue(state.cues, videoEl.currentTime || 0);
      const text = cue ? cue.text : '';
      line.textContent = text;
      line.classList.toggle('is-visible', !!text);
      line.classList.toggle('empty', !text);
    };

    if (videoEl.dataset.sosCapBound !== '1') {
      videoEl.dataset.sosCapBound = '1';
      videoEl.addEventListener('timeupdate', paint);
      videoEl.addEventListener('seeked', paint);
      videoEl.addEventListener('play', paint);
      videoEl.addEventListener('pause', paint);
    }

    resolveTrack(captionData, viewerLang).then(function (cues) {
      state.cues = cues || [];
      state.lang = viewerLang;
      applyLook(line, captionData.meta, viewerLang);
      paint();
    });
  }

  global.SosCaptionsFeed = {
    TAG: TAG,
    buildPublishTag: buildPublishTag,
    parseFromEvent: parseFromEvent,
    attach: attach,
    getViewerCaptionLang: getViewerCaptionLang,
    compactCues: compactCues
  };
})(window);
