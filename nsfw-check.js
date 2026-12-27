/**
 * Content check for everything a user shares: files, links, profile pictures and logos.
 * Loads the model only when there is something to check. Returns { ok, error, reasons }; what cannot be checked is not ok.
 */
(function initSosNsfwCheck(global) {
  const BLOCKED_MESSAGE = 'עמכם הסליחה, אי אפשר לשתף את זה. יש כאן תוכן לא הולם. בחרו תמונה או סרטון אחר.';
  const FAILED_MESSAGE = 'לא הצלחנו לבדוק את זה עכשיו. נסו שוב בעוד רגע.';
  const CHECKING_MESSAGE = 'בודקים את התוכן…';
  const LINK_FAILED_MESSAGE = 'לא הצלחנו לבדוק את הקישור, ולכן אי אפשר לפרסם אותו. העלו את התמונה או הסרטון עצמם.';
  const NO_LINKS_MESSAGE = 'אי אפשר לפרסם קישורים. העלו תמונה או סרטון מהמכשיר.';
  const LIB_VERSION = '20261227nsfw6';

  const cache = new WeakMap();
  let modelPromise = null;
  let tail = Promise.resolve();
  let canvas = null;
  let frameCanvas = null;
  let videoEl = null;

  function policy() {
    return global.SosNsfwPolicy || null;
  }

  function loadScript(src) {
    const marker = 'script[data-sos-nsfw="' + src + '"]';
    const existing = document.querySelector(marker);
    if (existing) {
      if (existing.dataset.loaded === '1') return Promise.resolve();
      return new Promise((resolve, reject) => {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('טעינת בדיקת התוכן נכשלה')), { once: true });
      });
    }
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.dataset.sosNsfw = src;
      script.onload = () => {
        script.dataset.loaded = '1';
        resolve();
      };
      script.onerror = () => reject(new Error('טעינת בדיקת התוכן נכשלה'));
      document.head.appendChild(script);
    });
  }

  function ensureLibs() {
    const jobs = [];
    if (!global.SosNsfwPolicy) jobs.push(loadScript('./nsfw-policy.js?v=' + LIB_VERSION));
    if (!global.nsfwjs) jobs.push(loadScript('./vendor/nsfwjs.min.js?v=' + LIB_VERSION));
    return Promise.all(jobs);
  }

  function ensureModel() {
    if (!modelPromise) {
      modelPromise = ensureLibs().then(() => {
        const rules = policy();
        if (!rules) throw new Error('מדיניות הבדיקה לא נטענה');
        if (!global.nsfwjs || typeof global.nsfwjs.load !== 'function') {
          throw new Error('מנוע הבדיקה לא נטען');
        }
        return global.nsfwjs.load(rules.modelUrl, { size: rules.modelSize || 224 });
      }).catch((err) => {
        modelPromise = null;
        throw err;
      });
    }
    return modelPromise;
  }

  function enqueue(fn) {
    const run = tail.then(fn, fn);
    tail = run.then(() => {}, () => {});
    return run;
  }

  function mediaKind(file) {
    const type = String(file && file.type || '');
    const name = String(file && file.name || '');
    if (type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(name)) return 'video';
    if (type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(name)) return 'image';
    return '';
  }

  function stage() {
    if (canvas && videoEl) return;
    canvas = document.createElement('canvas');
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('webkit-playsinline', '');
    videoEl.preload = 'auto';
    const box = document.createElement('div');
    box.hidden = true;
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;overflow:hidden;';
    box.appendChild(videoEl);
    document.body.appendChild(box);
  }

  function waitEvent(el, name, timeoutMs) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const done = () => {
        el.removeEventListener(name, done);
        if (timer) clearTimeout(timer);
        resolve();
      };
      el.addEventListener(name, done);
      if (timeoutMs) {
        timer = setTimeout(() => {
          el.removeEventListener(name, done);
          reject(new Error('timeout:' + name));
        }, timeoutMs);
      }
    });
  }

  async function seekTo(video, time) {
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error('לא ניתן לקרוא את משך הווידאו');
    }
    const target = Math.min(Math.max(0.01, time), Math.max(0.01, video.duration - 0.05));
    if (Math.abs(video.currentTime - target) < 0.02) return;
    const pending = waitEvent(video, 'seeked', 15000);
    video.currentTime = target;
    await pending;
    // Some servers cannot start from the middle; the player then stays at the beginning and nothing else would be seen.
    if (Math.abs(video.currentTime - target) > 1) throw new Error('לא ניתן לדגום את הווידאו');
  }

  /** The whole picture is squeezed into the model's square, the way the model was trained, so no side is left out. */
  function drawPart(source, x, y, w, h, target) {
    const board = target || canvas;
    const size = (policy() && policy().modelSize) || 224;
    const ctx = board.getContext('2d', { willReadFrequently: true });
    board.width = size;
    board.height = size;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    // No smoothing: smoothed skin and fabric are taken for explicit far more often, and browsers smooth differently.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, x, y, w, h, 0, 0, size, size);
    return ctx;
  }

  function sizeOf(source) {
    const w = source.videoWidth || source.naturalWidth || source.displayWidth || 0;
    const h = source.videoHeight || source.naturalHeight || source.displayHeight || 0;
    if (!w || !h) throw new Error('אין מימדי פריים לדגימה');
    return { w, h };
  }

  /** A very long picture (a panorama, a screenshot) would be squeezed beyond recognition, so it is checked in parts. */
  function partsOf(w, h) {
    const ratio = Math.max(w, h) / Math.min(w, h);
    if (ratio <= 2.4) return [[0, 0, w, h]];
    const n = Math.min(3, Math.ceil(ratio / 1.5));
    return Array.from({ length: n }, (_, i) => (w > h ? [(w / n) * i, 0, w / n, h] : [0, (h / n) * i, w, h / n]));
  }

  /** A black or empty frame (a fade, a title) says nothing about the video. */
  function isBlank(ctx) {
    const d = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    let n = 0;
    let sum = 0;
    let squares = 0;
    for (let i = 0; i < d.length; i += 4 * 37) {
      const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      n += 1;
      sum += v;
      squares += v * v;
    }
    const mean = sum / n;
    return squares / n - mean * mean < 16;
  }

  function loadImage(src, remote) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (remote) {
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';
      }
      const timer = setTimeout(() => reject(new Error('טעינת התמונה נכשלה')), 20000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('טעינת התמונה נכשלה'));
      };
      img.src = src;
    });
  }

  /** What is wrong with one frame, or null. */
  function judge(predictions, limit) {
    const scores = {};
    (predictions || []).forEach((item) => {
      scores[item.className] = Number(item.probability) || 0;
    });
    if (!('Porn' in scores) && !('Hentai' in scores)) throw new Error('תוצאת הבדיקה לא תקינה');
    const value = (scores.Porn || 0) + (scores.Hentai || 0);
    return value >= limit ? { label: (scores.Porn || 0) >= (scores.Hentai || 0) ? 'Porn' : 'Hentai', value, threshold: limit } : null;
  }

  async function look(model, at, result) {
    const predictions = await model.classify(canvas, 5);
    result.frames.push({ at, predictions });
    const bad = judge(predictions, policy().explicitTotal);
    if (!bad) return true;
    result.ok = false;
    result.worst = Object.assign({ at }, bad);
    result.reasons.push(result.worst);
    return false;
  }

  const newResult = () => ({ ok: true, reasons: [], worst: null, frames: [] });

  async function classifyImageSource(model, source, at, result) {
    const { w, h } = sizeOf(source);
    const parts = partsOf(w, h);
    for (let i = 0; i < parts.length; i += 1) {
      drawPart(source, parts[i][0], parts[i][1], parts[i][2], parts[i][3]);
      if (!(await look(model, at, result))) break;
    }
    return result;
  }

  async function classifyImage(model, src, remote) {
    stage();
    return classifyImageSource(model, await loadImage(src, remote), 'image', newResult());
  }

  /** The real format, from the first bytes: a file name often says something else. */
  async function animatedType(blob) {
    const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const text = (from, to) => String.fromCharCode.apply(null, b.subarray(from, to));
    if (text(0, 4) === 'GIF8') return 'image/gif';
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
    if (text(1, 4) === 'PNG') return 'image/png';
    if (text(4, 8) === 'ftyp') return 'image/avif';
    return '';
  }

  /** An animated picture is a small video: the same three looks. Returns null when it does not move. */
  async function classifyAnimation(model, blob) {
    const type = typeof global.ImageDecoder === 'function' ? await animatedType(blob) : '';
    if (!type || !(await global.ImageDecoder.isTypeSupported(type))) return null;
    const decoder = new global.ImageDecoder({ data: await blob.arrayBuffer(), type });
    try {
      await decoder.tracks.ready;
      await decoder.completed;
      const count = decoder.tracks.selectedTrack ? decoder.tracks.selectedTrack.frameCount : 1;
      if (count < 2) return null;
      stage();
      const result = newResult();
      const at = policy().samplePoints.map((p) => Math.min(count - 1, Math.floor(count * p)));
      for (const frameIndex of Array.from(new Set([0].concat(at)))) {
        const { image } = await decoder.decode({ frameIndex });
        await classifyImageSource(model, image, 'frame ' + frameIndex, result);
        image.close();
        if (!result.ok) break;
      }
      return result;
    } finally {
      decoder.close();
    }
  }

  /** Files recorded in the browser can come without a length; jumping to the end makes the browser find it. */
  async function lengthOf(video) {
    if (video.duration === Infinity) {
      const known = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('משך הווידאו לא תקין')), 15000);
        video.addEventListener('durationchange', function check() {
          if (!Number.isFinite(video.duration)) return;
          clearTimeout(timer);
          video.removeEventListener('durationchange', check);
          resolve();
        });
      });
      video.currentTime = 1e101;
      await known;
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('משך הווידאו לא תקין');
    return video.duration;
  }

  async function classifyVideo(model, src, remote) {
    stage();
    try {
      if (remote) videoEl.crossOrigin = 'anonymous';
      else videoEl.removeAttribute('crossorigin');
      videoEl.src = src;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('טעינת וידאו נכשלה')), 20000);
        const done = (fn) => () => {
          clearTimeout(timer);
          videoEl.onloadedmetadata = videoEl.onerror = null;
          fn();
        };
        videoEl.onloadedmetadata = done(resolve);
        videoEl.onerror = done(() => reject(new Error('טעינת וידאו נכשלה')));
      });
      try {
        await videoEl.play();
        videoEl.pause();
      } catch (_) {}
      const duration = await lengthOf(videoEl);
      const { w, h } = sizeOf(videoEl);
      const step = Math.min(1, duration * 0.05);
      const result = newResult();
      for (const point of policy().samplePoints) {
        const at = duration * point;
        for (let shift = 0; shift < 3; shift += 1) {
          await seekTo(videoEl, at + shift * step);
          await new Promise((resolve) => requestAnimationFrame(resolve));
          if (!isBlank(drawPart(videoEl, 0, 0, w, h))) break;
        }
        if (!(await look(model, Math.round(point * 100) + '%', result))) break;
      }
      return result;
    } finally {
      videoEl.removeAttribute('src');
      try { videoEl.load(); } catch (_) {}
    }
  }

  async function classify(file) {
    const kind = mediaKind(file);
    const model = await ensureModel();
    const url = URL.createObjectURL(file);
    try {
      if (kind === 'video') return await classifyVideo(model, url, false);
      return (await classifyAnimation(model, file)) || (await classifyImage(model, url, false));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const failed = (err) => ({ ok: false, error: true, reasons: [], message: (err && err.message) || FAILED_MESSAGE });

  function checkMedia(file) {
    if (!file || !mediaKind(file)) return Promise.resolve(failed(new Error('סוג הקובץ לא נתמך')));
    if (cache.has(file)) return cache.get(file);
    const job = enqueue(() => classify(file)).catch((err) => {
      cache.delete(file);
      return failed(err);
    });
    cache.set(file, job);
    return job;
  }

  /** One look at a playing video, for live broadcasts. blank: a black picture, nothing to see. */
  async function checkFrame(source) {
    try {
      const model = await ensureModel();
      if (!frameCanvas) frameCanvas = document.createElement('canvas');
      const { w, h } = sizeOf(source);
      if (isBlank(drawPart(source, 0, 0, w, h, frameCanvas))) return { ok: true, blank: true, reasons: [] };
      const bad = judge(await model.classify(frameCanvas, 5), policy().live.explicitTotal);
      return { ok: !bad, reasons: bad ? [bad] : [] };
    } catch (err) {
      return failed(err);
    }
  }

  // ---------------------------------------------------------------- links

  const linkCache = new Map();
  const LINK_MAX_BYTES = 100 * 1024 * 1024;
  const looksLikeImage = (link) =>
    typeof global.isImageLink === 'function' ? global.isImageLink(link) : /^data:image|\.(jpe?g|png|gif|webp)$/i.test(link);
  const looksLikeVideo = (link) =>
    typeof global.isVideoLink === 'function' ? global.isVideoLink(link) : /^(data:video|blob:)|\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(link);

  /** Posts carry text and uploaded media only. */
  function hasLink(text) {
    return /(https?:\/\/|blob:|magnet:\?|data:[a-z]+\/)|(^|[\s(])(www\.|(m\.)?youtube\.com|youtu\.be)/i.test(String(text || ''));
  }

  /** Lines of a post that the feed turns into a picture or a video (the feed itself reads a post line by line). */
  function mediaLinks(text) {
    return Array.from(new Set(String(text || '').split('\n').map((line) => line.trim())))
      .filter((line) => /^(https?:|data:|blob:)/i.test(line) && (looksLikeImage(line) || looksLikeVideo(line)));
  }

  async function classifyLink(link) {
    const model = await ensureModel();
    const remote = /^https?:/i.test(link);
    const image = async () => {
      // An animated picture needs the bytes; a server that refuses them still may allow the picture itself.
      const blob = await fetch(link, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
      return (blob && (await classifyAnimation(model, blob))) || classifyImage(model, link, remote);
    };
    const video = async () => {
      try {
        return await classifyVideo(model, link, remote);
      } catch (err) {
        if (!remote) throw err;
        const res = await fetch(link, { credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!res.ok || Number(res.headers.get('content-length') || 0) > LINK_MAX_BYTES) throw err;
        const url = URL.createObjectURL(await res.blob());
        try {
          return await classifyVideo(model, url, false);
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    };
    // Many media servers use addresses without an ending, so the guess can be wrong.
    const order = looksLikeImage(link) ? [image, video] : [video, image];
    try {
      return await order[0]();
    } catch (_e) {
      return order[1]();
    }
  }

  function checkLink(link) {
    const url = String(link || '').trim();
    if (!/^(https?:|data:|blob:)/i.test(url)) return Promise.resolve(failed());
    if (linkCache.has(url)) return linkCache.get(url);
    const job = enqueue(() => classifyLink(url)).catch((err) => {
      linkCache.delete(url);
      return failed(err);
    });
    linkCache.set(url, job);
    return job;
  }

  /** Every picture or video link in the text of a post. */
  async function checkText(text) {
    for (const link of mediaLinks(text)) {
      const r = await checkLink(link);
      if (!r.ok) return r;
    }
    return { ok: true, reasons: [] };
  }

  /** What to tell the user about a refused result. */
  function messageFor(result, isLink) {
    if (!result || result.error) return isLink ? LINK_FAILED_MESSAGE : FAILED_MESSAGE;
    return BLOCKED_MESSAGE;
  }

  function carry(from, to) {
    if (!from || !to || from === to || !cache.has(from)) return;
    cache.set(to, cache.get(from));
  }

  global.SosNsfwCheck = {
    ensureModel,
    checkMedia,
    checkFrame,
    checkLink,
    checkText,
    hasLink,
    mediaLinks,
    messageFor,
    carry,
    BLOCKED_MESSAGE,
    FAILED_MESSAGE,
    NO_LINKS_MESSAGE,
    CHECKING_MESSAGE
  };
})(window);
