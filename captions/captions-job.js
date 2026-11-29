/**
 * Background caption jobs for the share flow.
 * The model download and transcription stay here, not in the camera page.
 */
(function initSosCaptions(global) {
  'use strict';

  const VERSION = '20261130cap1';
  const SCRIPTS = [
    'captions/captions-policy.js',
    'captions/hf-env.js',
    'captions/audio-extract.js',
    'captions/captions-timing.js',
    'captions/asr-main.js',
    'captions/translate-main.js'
  ];

  const byFile = new WeakMap();
  let loadPromise = null;
  let warmPromise = null;
  let toastTimer = 0;
  let activeJob = null;
  let clockTimer = 0;

  function loadScript(src) {
    const selector = 'script[data-sos-captions="' + src + '"]';
    const existing = document.querySelector(selector);
    if (existing) {
      if (existing.dataset.loaded === '1') return Promise.resolve();
      return new Promise(function (resolve, reject) {
        existing.addEventListener('load', function () { resolve(); }, { once: true });
        existing.addEventListener('error', function () { reject(new Error('טעינת כתוביות נכשלה')); }, { once: true });
      });
    }
    return new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.dataset.sosCaptions = src;
      script.onload = function () {
        script.dataset.loaded = '1';
        resolve();
      };
      script.onerror = function () { reject(new Error('טעינת כתוביות נכשלה')); };
      document.head.appendChild(script);
    });
  }

  function loadEngine() {
    if (!loadPromise) {
      loadPromise = SCRIPTS.reduce(function (chain, file) {
        return chain.then(function () {
          return loadScript('./' + file + '?v=' + VERSION);
        });
      }, Promise.resolve()).catch(function (err) {
        loadPromise = null;
        throw err;
      });
    }
    return loadPromise;
  }

  function warmup() {
    if (warmPromise) return warmPromise;
    warmPromise = loadEngine().then(function () {
      if (!global.CaptionsAsr || typeof global.CaptionsAsr.ensure !== 'function') {
        throw new Error('מנוע הכתוביות לא נטען');
      }
      return global.CaptionsAsr.ensure({
        onLog: function () {}
      });
    }).catch(function (err) {
      warmPromise = null;
      throw err;
    });
    return warmPromise;
  }

  function showToast(message) {
    const toast = document.getElementById('sosCaptionToast');
    if (!toast) return;
    toast.textContent = message || '';
    toast.hidden = false;
    toast.removeAttribute('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.hidden = true;
      toast.setAttribute('hidden', '');
    }, 7000);
  }

  function detectedCode(result) {
    const raw = result && (result.detected_language || result.language || '');
    const code = String(raw || '').toLowerCase().slice(0, 2);
    return code || 'he';
  }

  async function buildCues(file) {
    await warmup();
    const audio = await global.CaptionsAudio.extractMono16kFromFile(file);
    const result = await global.CaptionsAsr.transcribe(audio, { sourceLang: 'auto' });
    const duration = audio.length / 16000;
    let cues = global.CaptionsTiming.asrResultToCues(result, duration);
    if (global.CaptionsTiming.clampTrackToMedia) {
      cues = global.CaptionsTiming.clampTrackToMedia(cues, duration);
    }
    const detected = detectedCode(result);
    if (detected && detected !== 'he' && global.CaptionsTranslate && global.CaptionsTranslate.translateCues) {
      try {
        cues = await global.CaptionsTranslate.translateCues(cues, detected, 'he');
      } catch (_) {}
    }
    return { cues: cues || [], detected: detected };
  }

  function run(job) {
    buildCues(job.file).then(function (out) {
      if (!out.cues.length) throw new Error('empty transcript');
      job.status = 'done';
      job.cues = out.cues;
      job.detected = out.detected;
      showToast('הכתוביות מוכנות. אפשר לערוך אותן ולאשר לשיתוף.');
      openEditor(job);
    }).catch(function () {
      job.status = 'error';
      showToast('לא הצלחנו להכין כתוביות הפעם. אפשר לשתף את הסרטון גם בלי.');
    });
  }

  function request(file) {
    if (!file) return null;
    const existing = byFile.get(file);
    if (existing && existing.status === 'running') {
      showToast('מכינים את הכתוביות ברקע. אפשר לחזור לפיד, ונודיע כשיהיו מוכנות.');
      return existing;
    }
    if (existing && existing.status === 'done') {
      openEditor(existing);
      return existing;
    }
    const job = {
      file: file,
      status: 'running',
      cues: [],
      url: URL.createObjectURL(file)
    };
    byFile.set(file, job);
    showToast('מכינים את הכתוביות ברקע. אפשר לחזור לפיד, ונודיע כשיהיו מוכנות.');
    try { warmup(); } catch (_) {}
    run(job);
    return job;
  }

  function activeCue(cues, time) {
    const t = Number(time) || 0;
    for (let i = 0; i < cues.length; i += 1) {
      if (t >= cues[i].start && t <= cues[i].end) return cues[i];
    }
    return null;
  }

  function readEdits(job) {
    const root = document.getElementById('sosCaptionCues');
    if (!root) return job.cues || [];
    const inputs = root.querySelectorAll('[data-cue-id]');
    const next = (job.cues || []).map(function (cue) { return Object.assign({}, cue); });
    inputs.forEach(function (input) {
      const id = input.getAttribute('data-cue-id');
      const cue = next.find(function (item) { return String(item.id) === id; });
      if (cue) cue.text = input.value;
    });
    return next;
  }

  function renderCues(job) {
    const root = document.getElementById('sosCaptionCues');
    const line = document.getElementById('sosCaptionLine');
    if (!root) return;
    root.innerHTML = '';
    (job.cues || []).forEach(function (cue) {
      const row = document.createElement('label');
      row.className = 'sos-cap-cue';
      const time = document.createElement('span');
      time.className = 'sos-cap-cue__time';
      time.textContent = formatTime(cue.start);
      const input = document.createElement('input');
      input.type = 'text';
      input.value = cue.text || '';
      input.setAttribute('data-cue-id', String(cue.id));
      input.addEventListener('input', function () {
        cue.text = input.value;
        paintLine(job);
      });
      row.appendChild(time);
      row.appendChild(input);
      root.appendChild(row);
    });
    if (line && !(job.cues || []).length) line.textContent = '';
  }

  function paintLine(job) {
    const video = document.getElementById('sosCaptionVideo');
    const line = document.getElementById('sosCaptionLine');
    if (!video || !line) return;
    const cue = activeCue(job.cues || [], video.currentTime || 0);
    line.textContent = cue ? cue.text : '';
  }

  function formatTime(seconds) {
    const n = Math.max(0, Math.floor(Number(seconds) || 0));
    const m = Math.floor(n / 60);
    const s = n % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function closeEditor() {
    const editor = document.getElementById('sosCaptionEditor');
    const video = document.getElementById('sosCaptionVideo');
    clearInterval(clockTimer);
    clockTimer = 0;
    if (video) {
      try { video.pause(); } catch (_) {}
    }
    if (editor) {
      editor.hidden = true;
      editor.setAttribute('hidden', '');
    }
    document.body.classList.remove('sos-caption-open');
  }

  function openEditor(job) {
    const editor = document.getElementById('sosCaptionEditor');
    const video = document.getElementById('sosCaptionVideo');
    if (!editor || !video || !job) return;
    activeJob = job;
    try { global.closeVideoRecordModal && global.closeVideoRecordModal(); } catch (_) {}
    video.src = job.url;
    video.currentTime = 0;
    renderCues(job);
    paintLine(job);
    editor.hidden = false;
    editor.removeAttribute('hidden');
    document.body.classList.add('sos-caption-open');
    clearInterval(clockTimer);
    clockTimer = setInterval(function () { paintLine(job); }, 200);
    video.play && video.play().catch(function () {});
  }

  async function approve() {
    if (!activeJob || !activeJob.file) return;
    activeJob.cues = readEdits(activeJob);
    const app = global.NostrApp || {};
    if (app.composeState) app.composeState.captionTrack = activeJob.cues.slice();
    const file = activeJob.file;
    closeEditor();
    if (typeof global.handleMediaInput === 'function') {
      await global.handleMediaInput({ target: { files: [file], value: '' } });
    }
    if (typeof global.openCompose === 'function') {
      global.openCompose({ step: 'editor', composeMode: 'camera' });
    }
  }

  function bind() {
    const cc = document.getElementById('videoCaptionBtn');
    const info = document.getElementById('videoCaptionInfo');
    const dock = document.getElementById('videoCaptionDock');
    const closeBtn = document.getElementById('sosCaptionClose');
    const goBtn = document.getElementById('sosCaptionApprove');
    cc && cc.addEventListener('click', function () {
      const file = global.videoRecorder && global.videoRecorder.pendingFile;
      request(file);
    });
    info && info.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (!dock) return;
      const open = dock.classList.contains('is-collapsed');
      dock.classList.toggle('is-collapsed', !open);
      info.classList.toggle('is-open', open);
      info.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) info.classList.remove('is-hint');
    });
    closeBtn && closeBtn.addEventListener('click', closeEditor);
    goBtn && goBtn.addEventListener('click', function () { approve(); });
  }

  global.SosCaptions = {
    warmup: warmup,
    request: request,
    openEditor: openEditor
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})(window);
