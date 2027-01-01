// חלק גשר דחיסה (media-squash/sos-squash-bridge.js) – חיבור lazy ל-SOS Squash (WebCodecs + Image/HEIC) | HYPER CORE TECH
(function initSosSquashBridge(window) {
  'use strict';

  const BASE_URL = new URL('./media-squash/', document.baseURI || window.location.href).href;
  const VER = '20270101sq4';

  let videoModPromise = null;
  let imageModPromise = null;
  let capsPromise = null;

  function loadVideoModule() {
    if (!videoModPromise) {
      videoModPromise = import(BASE_URL + 'squash-core.js?v=' + VER);
    }
    return videoModPromise;
  }

  function loadImageModule() {
    if (!imageModPromise) {
      imageModPromise = import(BASE_URL + 'squash-image.js?v=' + VER);
    }
    return imageModPromise;
  }

  async function probeCapabilities() {
    if (!capsPromise) {
      capsPromise = loadVideoModule()
        .then((mod) => (typeof mod.probeCapabilities === 'function' ? mod.probeCapabilities() : { supported: false }))
        .catch(() => ({ supported: false, avc: false, aac: false }));
    }
    return capsPromise;
  }

  /** The engine's own names of its stages, in the words the publishing screen knows. */
  const STAGES = { reading: 'analyzing', planning: 'analyzing', encoding: 'compressing', skipped: 'finalizing', done: 'finalizing' };

  async function compressVideo(file, onProgress, overrides) {
    const mod = await loadVideoModule();
    const caps = await probeCapabilities();
    if (!caps || !caps.supported) {
      throw new Error('webcodecs-unsupported');
    }
    const opts = Object.assign({}, mod.SOS_FAST_DEFAULTS, overrides || {});
    return mod.squashVideo(file, opts, (p) => {
      if (typeof onProgress === 'function') {
        const pct = Math.max(0, Math.min(100, Number(p && p.pct) || 0));
        onProgress({ stage: STAGES[p && p.stage] || 'compressing', percent: pct });
      }
    });
  }

  function pickBestImageVariant(res) {
    if (!res) return null;
    const webp = res.webp && res.webp.blob ? res.webp : null;
    const jpeg = res.jpeg && res.jpeg.blob ? res.jpeg : null;
    if (webp && jpeg) {
      return webp.bytes <= jpeg.bytes ? webp : jpeg;
    }
    return webp || jpeg || null;
  }

  async function compressImage(file, opts) {
    const mod = await loadImageModule();
    const res = await mod.squashImage(file, opts || {});
    return Object.assign({}, res, { best: pickBestImageVariant(res) });
  }

  function looksLikeHeic(file) {
    if (!file) return false;
    return /heic|heif/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '');
  }

  window.SosSquash = {
    version: VER,
    probeCapabilities,
    compressVideo,
    compressImage,
    pickBestImageVariant,
    looksLikeHeic,
  };
})(window);
