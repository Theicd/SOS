/**
 * Share-flow captions: wizard choices first, then background job, then editor.
 */
(function initSosCaptions(global) {
  'use strict';

  const VERSION = '20261201cap9';
  const SCRIPTS = [
    'captions/captions-policy.js',
    'captions/hf-env.js',
    'captions/audio-extract.js',
    'captions/captions-timing.js',
    'captions/asr-main.js',
    'captions/translate-main.js'
  ];
  const STYLES = ['classic', 'boxed', 'karaoke', 'neon', 'minimal'];
  const SIZES = ['sm', 'md', 'lg', 'xl'];

  const byFile = new WeakMap();
  let loadPromise = null;
  let warmPromise = null;
  let toastTimer = 0;
  let activeJob = null;
  let clockTimer = 0;
  let wizardMode = 'onboarding';
  let wizardFile = null;
  let translateBusy = false;
  const opts = {
    style: 'classic',
    fontSize: 'md',
    displayMode: 'movie',
    position: 'bottom',
    sourceLang: '',
    targetLang: 'he'
  };

  function $(id) {
    return document.getElementById(id);
  }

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
      return global.CaptionsAsr.ensure({ onLog: function () {} });
    }).catch(function (err) {
      warmPromise = null;
      throw err;
    });
    return warmPromise;
  }

  function showToast(message, onClick) {
    const toast = $('sosCaptionToast');
    if (!toast) return;
    toast.textContent = message || '';
    toast.hidden = false;
    toast.removeAttribute('hidden');
    toast.onclick = typeof onClick === 'function' ? function () {
      toast.onclick = null;
      toast.style.pointerEvents = 'none';
      toast.style.cursor = 'default';
      onClick();
    } : null;
    toast.style.pointerEvents = typeof onClick === 'function' ? 'auto' : 'none';
    toast.style.cursor = typeof onClick === 'function' ? 'pointer' : 'default';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.hidden = true;
      toast.setAttribute('hidden', '');
      toast.onclick = null;
      toast.style.pointerEvents = 'none';
      toast.style.cursor = 'default';
    }, 7000);
  }

  function leaveToFeed() {
    if (activeJob) activeJob.openOnDone = false;
    if (wizardFile) {
      const job = byFile.get(wizardFile);
      if (job) job.openOnDone = false;
    }
    closeWizard();
    closeEditor();
    try { global.closeVideoRecordModal && global.closeVideoRecordModal(); } catch (_) {}
    showToast('מכינים את הכתוביות ברקע. נודיע כשיהיו מוכנות.');
  }

  function detectedCode(result) {
    const raw = result && (result.detected_language || result.language || '');
    const code = String(raw || '').toLowerCase().slice(0, 2);
    return code || 'he';
  }

  function isRtl(code) {
    const policy = global.CaptionsPolicy;
    const list = (policy && policy.rtlLanguages) || ['he', 'ar', 'fa', 'yi'];
    return list.indexOf(String(code || '').slice(0, 2)) >= 0;
  }

  function cloneCues(cues) {
    return (cues || []).map(function (cue) {
      const copy = Object.assign({}, cue);
      if (cue.words) copy.words = cue.words.map(function (w) { return Object.assign({}, w); });
      return copy;
    });
  }

  function setChipGroup(root, attr, value) {
    if (!root) return;
    root.querySelectorAll('.sos-cap-chip').forEach(function (btn) {
      const on = btn.getAttribute(attr) === value;
      btn.classList.toggle('is-on', on);
      if (btn.getAttribute('role') === 'radio') btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function syncPreview() {
    const box = $('sosCapPreview');
    const sample = $('sosCapPreviewSample');
    if (!box) return;
    STYLES.forEach(function (name) { box.classList.remove('cap-style-' + name); });
    box.classList.add('cap-style-' + opts.style);
    box.setAttribute('data-cap-size', opts.fontSize);
    if (sample) sample.textContent = opts.displayMode === 'typing' ? 'Aa דוגמ|' : 'Aa דוגמה';
  }

  function syncWizardControls() {
    setChipGroup($('sosCapSizeChips'), 'data-size', opts.fontSize);
    setChipGroup($('sosCapModeChips'), 'data-display', opts.displayMode);
    setChipGroup($('sosCapStyleChips'), 'data-style', opts.style);
    const pos = $('sosCapPosSelect');
    if (pos) pos.value = opts.position;
    const src = $('sosCapSourceLang');
    if (opts.sourceLang === 'he') opts.sourceLang = '';
    if (src && opts.sourceLang) src.value = opts.sourceLang;
    const tgt = $('sosCapTargetLang');
    if (tgt) tgt.value = opts.targetLang || 'he';
    const processBtn = $('sosCapWizProcess');
    if (processBtn) processBtn.disabled = !(src && src.value);
    const nextBtn = $('sosCapWizToLangs');
    if (nextBtn) nextBtn.textContent = wizardMode === 'retouch' ? 'סיום' : 'המשך';
    syncPreview();
  }

  function applyLook(job) {
    const settings = (job && job.options) || opts;
    const stage = $('sosCaptionStage');
    const line = $('sosCaptionLine');
    if (stage) {
      STYLES.forEach(function (name) { stage.classList.remove('cap-style-' + name); });
      stage.classList.add('cap-style-' + (settings.style || 'classic'));
      stage.setAttribute('data-cap-size', settings.fontSize || 'md');
      stage.setAttribute('data-cap-pos', settings.position || 'bottom');
      stage.setAttribute('data-display', settings.displayMode || 'movie');
    }
    if (line) {
      line.setAttribute('data-position', settings.position || 'bottom');
      line.dir = isRtl(settings.targetLang || job && job.displayLang || 'he') ? 'rtl' : 'ltr';
    }
  }

  function showWizardStep(step) {
    ['sosCapWizStyle', 'sosCapWizLangs', 'sosCapWizProcessStep'].forEach(function (id) {
      const node = $(id);
      if (!node) return;
      const on = node.getAttribute('data-step') === step;
      node.hidden = !on;
      node.classList.toggle('is-active', on);
      if (on) node.removeAttribute('hidden');
      else node.setAttribute('hidden', '');
    });
  }

  function elevateLayer(node) {
    if (!node || !document.body) return;
    if (node.parentElement !== document.body) document.body.appendChild(node);
    else document.body.appendChild(node);
    node.style.position = 'fixed';
    node.style.inset = '0';
    node.style.zIndex = '2147483000';
  }

  function pushCameraBehindCaptions() {
    const modal = $('videoRecordModal');
    if (!modal) return;
    if (!('capPrevZ' in modal.dataset)) {
      modal.dataset.capPrevZ = modal.style.zIndex || '';
    }
    modal.style.zIndex = '1';
    modal.classList.add('is-behind-captions');
  }

  function restoreCameraLayer() {
    if (document.body.classList.contains('sos-caption-wizard-open')) return;
    if (document.body.classList.contains('sos-caption-open')) return;
    const modal = $('videoRecordModal');
    if (!modal || !('capPrevZ' in modal.dataset)) return;
    modal.style.zIndex = modal.dataset.capPrevZ;
    delete modal.dataset.capPrevZ;
    modal.classList.remove('is-behind-captions');
  }

  function openWizard(file, mode) {
    wizardFile = file || wizardFile;
    wizardMode = mode || 'onboarding';
    const root = $('sosCaptionWizard');
    if (!root) return;
    syncWizardControls();
    showWizardStep('style');
    elevateLayer(root);
    pushCameraBehindCaptions();
    root.hidden = false;
    root.removeAttribute('hidden');
    document.body.classList.add('sos-caption-wizard-open');
  }

  function closeWizard() {
    const root = $('sosCaptionWizard');
    if (root) {
      root.hidden = true;
      root.setAttribute('hidden', '');
    }
    document.body.classList.remove('sos-caption-wizard-open');
    restoreCameraLayer();
  }

  function readWizardOptions() {
    const src = $('sosCapSourceLang');
    const tgt = $('sosCapTargetLang');
    const pos = $('sosCapPosSelect');
    opts.sourceLang = src ? String(src.value || '') : opts.sourceLang;
    // Hebrew source ASR is not reliable yet — never keep it as sourceLang | HYPER CORE TECH
    if (opts.sourceLang === 'he') opts.sourceLang = '';
    opts.targetLang = tgt ? String(tgt.value || 'he') : opts.targetLang;
    opts.position = pos ? String(pos.value || 'bottom') : opts.position;
    return Object.assign({}, opts);
  }

  async function buildCues(file, options) {
    await warmup();
    const audio = await global.CaptionsAudio.extractMono16kFromFile(file);
    const sourceLang = (options && options.sourceLang) || 'auto';
    const targetLang = (options && options.targetLang) || 'he';
    const result = await global.CaptionsAsr.transcribe(audio, { sourceLang: sourceLang });
    const duration = audio.length / 16000;
    let cues = global.CaptionsTiming.asrResultToCues(result, duration);
    if (global.CaptionsTiming.clampTrackToMedia) {
      cues = global.CaptionsTiming.clampTrackToMedia(cues, duration);
    }
    const detected = detectedCode(result);
    const fromLang = sourceLang && sourceLang !== 'auto' ? sourceLang : detected;
    const original = cloneCues(cues);
    if (targetLang && fromLang && targetLang !== fromLang && global.CaptionsTranslate && global.CaptionsTranslate.translateCues) {
      try {
        cues = await global.CaptionsTranslate.translateCues(cues, fromLang, targetLang);
      } catch (_) {}
    }
    return {
      cues: cues || [],
      originalCues: original || [],
      detected: detected,
      fromLang: fromLang,
      displayLang: targetLang
    };
  }

  function setProcessProgress(label, title, sub) {
    const pct = $('sosCapProcessPct');
    const t = $('sosCapProcessTitle');
    const s = $('sosCapProcessSub');
    if (pct) pct.textContent = label || '…';
    if (t && title) t.textContent = title;
    if (s && sub) s.textContent = sub;
  }

  function run(job) {
    setProcessProgress('…', 'מתמלל את הסרטון', 'שפת סרטון: ' + (job.options.sourceLang || 'auto') + ' · כתוביות: ' + (job.options.targetLang || 'he'));
    buildCues(job.file, job.options).then(function (out) {
      if (!out.cues.length) throw new Error('empty transcript');
      job.status = 'done';
      job.cues = out.cues;
      job.originalCues = out.originalCues;
      job.detected = out.detected;
      job.fromLang = out.fromLang;
      job.displayLang = out.displayLang;
      setProcessProgress('100%', 'הכתוביות מוכנות', 'אפשר לערוך עיצוב, גודל ותרגום');
      closeWizard();
      if (job.openOnDone === false) {
        showToast('הכתוביות מוכנות. לחצו כאן לעריכה.', function () {
          openEditor(job);
        });
        return;
      }
      showToast('הכתוביות מוכנות. אפשר לערוך אותן ולאשר לשיתוף.');
      openEditor(job);
    }).catch(function () {
      job.status = 'error';
      setProcessProgress('!', 'לא הצלחנו להכין כתוביות', 'אפשר לשתף את הסרטון גם בלי');
      showToast('לא הצלחנו להכין כתוביות הפעם. אפשר לשתף את הסרטון גם בלי.');
      closeWizard();
    });
  }

  function startJob(file, options) {
    if (!file) return null;
    const existing = byFile.get(file);
    if (existing && existing.status === 'running') {
      showToast('מכינים את הכתוביות ברקע. אפשר לחזור לפיד, ונודיע כשיהיו מוכנות.');
      return existing;
    }
    if (existing && existing.status === 'done') {
      existing.options = Object.assign({}, existing.options, options || {});
      openEditor(existing);
      return existing;
    }
    const job = {
      file: file,
      status: 'running',
      cues: [],
      originalCues: [],
      options: Object.assign({}, options || opts),
      openOnDone: true,
      url: URL.createObjectURL(file)
    };
    byFile.set(file, job);
    try { warmup(); } catch (_) {}
    run(job);
    return job;
  }

  function activeCue(cues, time) {
    const t = Number(time) || 0;
    for (let i = 0; i < cues.length; i += 1) {
      if (t >= cues[i].start && t < cues[i].end) return cues[i];
    }
    return null;
  }

  function readEdits(job) {
    const root = $('sosCaptionCues');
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
    const root = $('sosCaptionCues');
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
  }

  function paintLine(job) {
    const video = $('sosCaptionVideo');
    const line = $('sosCaptionLine');
    if (!video || !line || !job) return;
    const t = video.currentTime || 0;
    const cue = activeCue(job.cues || [], t);
    const mode = (job.options && job.options.displayMode) || opts.displayMode;
    let text = '';
    let typing = false;
    if (cue) {
      if (mode === 'typing' && global.CaptionsTiming && global.CaptionsTiming.typedTextForTime) {
        text = global.CaptionsTiming.typedTextForTime(cue, t) || '';
        typing = text.length < String(cue.text || '').length && t < cue.end;
      } else {
        text = cue.text || '';
      }
    }
    line.textContent = text;
    line.classList.toggle('is-visible', !!text);
    line.classList.toggle('is-typing', !!typing);
    line.classList.toggle('empty', !text);
  }

  function formatTime(seconds) {
    const n = Math.max(0, Math.floor(Number(seconds) || 0));
    const m = Math.floor(n / 60);
    const s = n % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function closeEditor() {
    const editor = $('sosCaptionEditor');
    const video = $('sosCaptionVideo');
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
    restoreCameraLayer();
  }

  function openEditor(job) {
    const editor = $('sosCaptionEditor');
    const video = $('sosCaptionVideo');
    const lang = $('sosCaptionLangSelect');
    if (!editor || !video || !job) return;
    activeJob = job;
    if (job.options) Object.assign(opts, job.options);
    try { global.closeVideoRecordModal && global.closeVideoRecordModal(); } catch (_) {}
    closeWizard();
    elevateLayer(editor);
    pushCameraBehindCaptions();
    video.src = job.url;
    video.currentTime = 0;
    if (lang) lang.value = job.displayLang || (job.options && job.options.targetLang) || 'he';
    applyLook(job);
    renderCues(job);
    paintLine(job);
    editor.hidden = false;
    editor.removeAttribute('hidden');
    document.body.classList.add('sos-caption-open');
    clearInterval(clockTimer);
    clockTimer = setInterval(function () { paintLine(job); }, 80);
    video.play && video.play().catch(function () {});
  }

  async function retranslate(job, targetLang) {
    if (!job || translateBusy) return;
    const from = job.fromLang || job.detected || 'en';
    const want = String(targetLang || 'he');
    if (!job.originalCues || !job.originalCues.length) return;
    translateBusy = true;
    showToast('מתרגם את הכתוביות…');
    try {
      let cues = cloneCues(job.originalCues);
      if (want !== from && global.CaptionsTranslate && global.CaptionsTranslate.translateCues) {
        cues = await global.CaptionsTranslate.translateCues(cues, from, want);
      }
      job.cues = cues;
      job.displayLang = want;
      if (!job.options) job.options = {};
      job.options.targetLang = want;
      opts.targetLang = want;
      applyLook(job);
      renderCues(job);
      paintLine(job);
    } catch (_) {
      showToast('התרגום לא הצליח הפעם. אפשר להשאיר את השפה הקודמת.');
    } finally {
      translateBusy = false;
    }
  }

  async function approve() {
    if (!activeJob || !activeJob.file) return;
    activeJob.cues = readEdits(activeJob);
    const app = global.NostrApp || {};
    if (app.composeState) {
      const source = (activeJob.originalCues && activeJob.originalCues.length)
        ? activeJob.originalCues
        : activeJob.cues;
      app.composeState.captionTrack = activeJob.cues.slice();
      app.composeState.captionSourceTrack = source.slice();
      app.composeState.captionMeta = Object.assign({}, activeJob.options || opts, {
        displayLang: activeJob.displayLang || opts.targetLang,
        targetLang: activeJob.displayLang || opts.targetLang,
        sourceLang: activeJob.fromLang || activeJob.detected || opts.sourceLang || 'he',
        detected: activeJob.detected || '',
        fromLang: activeJob.fromLang || activeJob.detected || ''
      });
    }
    const file = activeJob.file;
    closeEditor();
    if (typeof global.handleMediaInput === 'function') {
      await global.handleMediaInput({ target: { files: [file], value: '' } });
    }
    if (typeof global.openCompose === 'function') {
      global.openCompose({ step: 'editor', composeMode: 'camera' });
    }
  }

  function onCcClick() {
    const file = global.videoRecorder && global.videoRecorder.pendingFile;
    if (!file) {
      showToast('קודם מקליטים או בוחרים סרטון.');
      return;
    }
    const existing = byFile.get(file);
    if (existing && existing.status === 'running') {
      openWizard(file, 'onboarding');
      showWizardStep('process');
      setProcessProgress('…', 'ממשיכים להכין כתוביות', 'אפשר לחכות כאן או לחזור לפיד');
      return;
    }
    if (existing && existing.status === 'done') {
      openEditor(existing);
      return;
    }
    openWizard(file, 'onboarding');
  }

  function bindChips() {
    const size = $('sosCapSizeChips');
    const mode = $('sosCapModeChips');
    const style = $('sosCapStyleChips');
    size && size.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-size]');
      if (!btn) return;
      opts.fontSize = SIZES.indexOf(btn.getAttribute('data-size')) >= 0 ? btn.getAttribute('data-size') : 'md';
      syncWizardControls();
    });
    mode && mode.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-display]');
      if (!btn) return;
      opts.displayMode = btn.getAttribute('data-display') === 'typing' ? 'typing' : 'movie';
      syncWizardControls();
    });
    style && style.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-style]');
      if (!btn) return;
      const value = btn.getAttribute('data-style');
      opts.style = STYLES.indexOf(value) >= 0 ? value : 'classic';
      syncWizardControls();
    });
    const pos = $('sosCapPosSelect');
    pos && pos.addEventListener('change', function () {
      opts.position = pos.value || 'bottom';
      syncPreview();
    });
    const src = $('sosCapSourceLang');
    src && src.addEventListener('change', function () {
      opts.sourceLang = src.value || '';
      const processBtn = $('sosCapWizProcess');
      if (processBtn) processBtn.disabled = !src.value;
    });
    const tgt = $('sosCapTargetLang');
    tgt && tgt.addEventListener('change', function () {
      opts.targetLang = tgt.value || 'he';
    });
  }

  function bind() {
    bindChips();
    const info = $('videoCaptionInfo');
    const dock = $('videoCaptionDock');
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

    $('sosCapWizCloseStyle') && $('sosCapWizCloseStyle').addEventListener('click', closeWizard);
    $('sosCapWizCloseLangs') && $('sosCapWizCloseLangs').addEventListener('click', closeWizard);
    $('sosCapWizCancel') && $('sosCapWizCancel').addEventListener('click', closeWizard);
    $('sosCapWizLeave') && $('sosCapWizLeave').addEventListener('click', leaveToFeed);
    $('sosCapWizBack') && $('sosCapWizBack').addEventListener('click', function () {
      showWizardStep('style');
    });
    $('sosCapWizToLangs') && $('sosCapWizToLangs').addEventListener('click', function () {
      readWizardOptions();
      if (wizardMode === 'retouch' && activeJob) {
        activeJob.options = Object.assign({}, activeJob.options, readWizardOptions());
        Object.assign(opts, activeJob.options);
        applyLook(activeJob);
        paintLine(activeJob);
        closeWizard();
        return;
      }
      showWizardStep('langs');
      const processBtn = $('sosCapWizProcess');
      const src = $('sosCapSourceLang');
      if (processBtn) processBtn.disabled = !(src && src.value);
    });
    $('sosCapWizProcess') && $('sosCapWizProcess').addEventListener('click', function () {
      const options = readWizardOptions();
      if (!options.sourceLang) return;
      const file = wizardFile || (global.videoRecorder && global.videoRecorder.pendingFile);
      if (!file) {
        showToast('קודם מקליטים או בוחרים סרטון.');
        return;
      }
      showWizardStep('process');
      setProcessProgress('0%', 'מתמלל את הסרטון', 'שפת סרטון: ' + options.sourceLang + ' · כתוביות: ' + options.targetLang);
      startJob(file, options);
    });

    $('sosCaptionClose') && $('sosCaptionClose').addEventListener('click', closeEditor);
    $('sosCaptionApprove') && $('sosCaptionApprove').addEventListener('click', function () { approve(); });
    $('sosCaptionStyleBtn') && $('sosCaptionStyleBtn').addEventListener('click', function () {
      if (!activeJob) return;
      if (activeJob.options) Object.assign(opts, activeJob.options);
      openWizard(activeJob.file, 'retouch');
    });
    $('sosCaptionLangSelect') && $('sosCaptionLangSelect').addEventListener('change', function () {
      if (!activeJob) return;
      retranslate(activeJob, $('sosCaptionLangSelect').value);
    });
  }

  global.SosCaptions = {
    warmup: warmup,
    request: function (file) { return startJob(file, readWizardOptions()); },
    openEditor: openEditor,
    openWizard: openWizard,
    handleCcClick: onCcClick
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})(window);
