/**
 * Background media check for the share flow.
 * Loads the model only when a photo or video is added. Returns { ok, reasons }.
 */
(function initSosNsfwCheck(global) {
  const BLOCKED_MESSAGE = 'עמכם הסליחה, אי אפשר לשתף את זה. יש כאן תוכן לא הולם. בחרו תמונה או סרטון אחר.';
  const FAILED_MESSAGE = 'לא הצלחנו לבדוק את זה עכשיו. נסו שוב בעוד רגע.';
  const CHECKING_MESSAGE = 'בודקים את התוכן…';
  const LIB_VERSION = '20261129nsfw4';

  const cache = new WeakMap();
  let modelPromise = null;
  let tail = Promise.resolve();
  let canvas = null;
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
  }

  function drawFrame(source) {
    const w = source.videoWidth || source.naturalWidth || 224;
    const h = source.videoHeight || source.naturalHeight || 224;
    if (!w || !h) throw new Error('אין מימדי פריים לדגימה');
    const size = (policy() && policy().modelSize) || 224;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    canvas.width = size;
    canvas.height = size;
    const scale = Math.max(size / w, size / h);
    const dw = w * scale;
    const dh = h * scale;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(source, (size - dw) / 2, (size - dh) / 2, dw, dh);
    return canvas;
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('טעינת התמונה נכשלה'));
      };
      img.src = url;
    });
  }

  function evaluateFrames(frameResults) {
    const rules = policy();
    const thresholds = (rules && rules.thresholds) || {};
    const reasons = [];
    let worst = null;
    frameResults.forEach((frame) => {
      const scores = {};
      (frame.predictions || []).forEach((item) => {
        scores[item.className] = Number(item.probability) || 0;
      });
      let topLabel = '';
      let topValue = -1;
      Object.keys(scores).forEach((name) => {
        if (scores[name] > topValue) {
          topValue = scores[name];
          topLabel = name;
        }
      });
      Object.keys(thresholds).forEach((label) => {
        const cfg = thresholds[label];
        if (!cfg || !cfg.enabled) return;
        const value = scores[label] || 0;
        if (label === topLabel && value >= cfg.value) {
          const reason = { at: frame.at, label, value, threshold: cfg.value };
          reasons.push(reason);
          if (!worst || value > worst.value) worst = reason;
        }
      });
    });
    return { ok: reasons.length === 0, reasons, worst, frames: frameResults };
  }

  async function classifyImage(model, file) {
    stage();
    const img = await loadImage(file);
    drawFrame(img);
    const predictions = await model.classify(canvas, 5);
    return evaluateFrames([{ at: 'image', seconds: 0, predictions }]);
  }

  async function classifyVideo(model, file) {
    stage();
    const url = URL.createObjectURL(file);
    const points = (policy() && policy().samplePoints) || [0.2, 0.7];
    try {
      videoEl.src = url;
      await Promise.race([
        waitEvent(videoEl, 'loadedmetadata', 20000),
        waitEvent(videoEl, 'error', 20000).then(() => { throw new Error('טעינת וידאו נכשלה'); })
      ]);
      try {
        await videoEl.play();
        videoEl.pause();
      } catch (_) {}
      const duration = videoEl.duration;
      if (!Number.isFinite(duration) || duration <= 0) throw new Error('משך הווידאו לא תקין');
      const frames = [];
      for (let i = 0; i < points.length; i += 1) {
        const ratio = Number(points[i]) || 0;
        const atSec = duration * ratio;
        await seekTo(videoEl, atSec);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        drawFrame(videoEl);
        const predictions = await model.classify(canvas, 5);
        frames.push({
          at: Math.round(ratio * 100) + '%',
          seconds: Number(atSec.toFixed(2)),
          predictions
        });
      }
      return evaluateFrames(frames);
    } finally {
      URL.revokeObjectURL(url);
      videoEl.removeAttribute('src');
      try { videoEl.load(); } catch (_) {}
    }
  }

  async function classify(file) {
    const model = await ensureModel();
    const kind = mediaKind(file);
    if (kind === 'image') return classifyImage(model, file);
    if (kind === 'video') return classifyVideo(model, file);
    return { ok: true, skipped: true, reasons: [] };
  }

  function checkMedia(file) {
    if (!file) return Promise.resolve({ ok: true, skipped: true, reasons: [] });
    if (!mediaKind(file)) return Promise.resolve({ ok: true, skipped: true, reasons: [] });
    if (cache.has(file)) return cache.get(file);
    const job = enqueue(() => classify(file)).catch((err) => {
      cache.delete(file);
      return { ok: false, error: true, reasons: [], message: (err && err.message) || FAILED_MESSAGE };
    });
    cache.set(file, job);
    return job;
  }

  function carry(from, to) {
    if (!from || !to || from === to || !cache.has(from)) return;
    cache.set(to, cache.get(from));
  }

  global.SosNsfwCheck = {
    ensureModel,
    checkMedia,
    carry,
    BLOCKED_MESSAGE,
    FAILED_MESSAGE,
    CHECKING_MESSAGE
  };
})(window);
