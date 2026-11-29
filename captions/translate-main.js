/**
 * Online translation for caption cues (no local NLLB download).
 * Primary: Google Translate free endpoint (same pattern as PIXEL-ISR / Theicd).
 * Fallback: MyMemory.
 * Optional NLLB only if CaptionsPolicy.nllbEnabled === true.
 */
(function (global) {
  'use strict';

  let translator = null;
  let ensurePromise = null;
  let nllbFailed = false;
  const MODEL =
    (global.CaptionsPolicy && global.CaptionsPolicy.nllbModel) || 'Xenova/nllb-200-distilled-600M';

  function nllbAllowed() {
    return !!(global.CaptionsPolicy && global.CaptionsPolicy.nllbEnabled);
  }

  /** Google Translate free client codes (PIXEL-ISR uses iw for Hebrew). */
  const GOOGLE_LANG = Object.freeze({
    en: 'en',
    he: 'iw',
    ar: 'ar',
    ru: 'ru',
    es: 'es',
    fr: 'fr',
    de: 'de',
    uk: 'uk',
    it: 'it',
    pt: 'pt',
    pl: 'pl',
    tr: 'tr',
    nl: 'nl',
    zh: 'zh-CN',
    ja: 'ja',
    ko: 'ko',
    hi: 'hi',
    fa: 'fa',
    yi: 'yi'
  });

  function googleLang(appCode) {
    const c = String(appCode || '').toLowerCase();
    return GOOGLE_LANG[c] || c;
  }

  function nllbCode(appLang) {
    const map = (global.CaptionsPolicy && global.CaptionsPolicy.nllbCodes) || {};
    return map[appLang] || null;
  }

  function appLangOk(code) {
    return /^[a-z]{2}$/i.test(String(code || ''));
  }

  async function ensurePipeline(onProgress, onLog) {
    if (!nllbAllowed()) throw new Error('nllb disabled');
    if (translator) return translator;
    if (nllbFailed) throw new Error('nllb unavailable');
    if (ensurePromise) return ensurePromise;

    ensurePromise = (async function () {
      onLog && onLog('nllb: loading ' + MODEL);
      const mod = await import('@huggingface/transformers');
      if (global.CaptionsHfEnv) await global.CaptionsHfEnv.configure(mod);
      const opts = global.CaptionsHfEnv
        ? global.CaptionsHfEnv.pipelineOptions(function (p) {
            onProgress && onProgress(p);
          })
        : {
            dtype: 'fp32',
            progress_callback: onProgress
          };
      translator = await mod.pipeline('translation', MODEL, opts);
      onLog && onLog('nllb: model ready');
      return translator;
    })();

    try {
      return await ensurePromise;
    } catch (err) {
      ensurePromise = null;
      nllbFailed = true;
      throw err;
    }
  }

  /**
   * PIXEL-ISR style: no API key, browser hits Google Translate gtx endpoint.
   */
  async function translateViaGoogle(text, srcApp, tgtApp, hooks) {
    const q = String(text || '').trim();
    if (!q) return '';
    const sl = googleLang(srcApp);
    const tl = googleLang(tgtApp);
    if (!sl || !tl) throw new Error('unsupported lang pair ' + srcApp + '→' + tgtApp);
    hooks && hooks.onLog && hooks.onLog('google: ' + srcApp + '→' + tgtApp);
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' +
      encodeURIComponent(sl) +
      '&tl=' +
      encodeURIComponent(tl) +
      '&dt=t&q=' +
      encodeURIComponent(q.slice(0, 4500));
    const res = await fetch(url);
    if (!res.ok) throw new Error('google HTTP ' + res.status);
    const data = await res.json();
    let translated = '';
    if (data && data[0] && Array.isArray(data[0])) {
      data[0].forEach(function (item) {
        if (item && item[0]) translated += item[0];
      });
    }
    translated = String(translated || '').trim();
    if (!translated) throw new Error('google empty');
    return translated;
  }

  async function translateViaMyMemory(text, srcApp, tgtApp, hooks) {
    const q = String(text || '').trim();
    if (!q) return '';
    if (!appLangOk(srcApp) || !appLangOk(tgtApp)) {
      throw new Error('unsupported lang pair ' + srcApp + '→' + tgtApp);
    }
    hooks && hooks.onLog && hooks.onLog('mymemory: ' + srcApp + '→' + tgtApp);
    const url =
      'https://api.mymemory.translated.net/get?q=' +
      encodeURIComponent(q.slice(0, 450)) +
      '&langpair=' +
      encodeURIComponent(srcApp + '|' + tgtApp);
    const res = await fetch(url);
    if (!res.ok) throw new Error('mymemory HTTP ' + res.status);
    const data = await res.json();
    const out =
      (data && data.responseData && data.responseData.translatedText) ||
      (data && data.matches && data.matches[0] && data.matches[0].translation) ||
      '';
    const translated = String(out || '').trim();
    if (!translated || /MYMEMORY WARNING/i.test(translated)) {
      throw new Error('mymemory empty/limit');
    }
    return translated;
  }

  async function translateViaNllb(text, srcApp, tgtApp, hooks) {
    if (!nllbAllowed()) throw new Error('nllb disabled');
    const src = nllbCode(srcApp);
    const tgt = nllbCode(tgtApp);
    if (!src || !tgt) throw new Error('unsupported lang pair ' + srcApp + '→' + tgtApp);
    const pipe = await ensurePipeline(hooks && hooks.onProgress, hooks && hooks.onLog);
    const out = await pipe(String(text || ''), { src_lang: src, tgt_lang: tgt });
    const row = Array.isArray(out) ? out[0] : out;
    return String((row && (row.translation_text || row.translationText)) || '').trim();
  }

  async function translateText(text, srcApp, tgtApp, hooks) {
    if (srcApp === tgtApp) return String(text || '');
    // 1) Google (PIXEL-ISR)  2) MyMemory  3) optional NLLB if policy allows
    try {
      return await translateViaGoogle(text, srcApp, tgtApp, hooks);
    } catch (gErr) {
      hooks &&
        hooks.onLog &&
        hooks.onLog('google fail → mymemory: ' + (gErr && gErr.message ? gErr.message : gErr));
    }
    try {
      return await translateViaMyMemory(text, srcApp, tgtApp, hooks);
    } catch (mmErr) {
      if (nllbAllowed() && !nllbFailed) {
        try {
          return await translateViaNllb(text, srcApp, tgtApp, hooks);
        } catch (nllbErr) {
          /* fall through */
        }
      }
      throw new Error(
        'תרגום נכשל: ' + (mmErr && mmErr.message ? mmErr.message : mmErr)
      );
    }
  }

  /** Soft ceiling under Google gtx ~4500; leave room for markers. */
  const CONTEXT_MAX_CHARS = 4000;
  const CUE_MARK = /⟦\s*(\d+)\s*⟧\s*([\s\S]*?)(?=⟦\s*\d+\s*⟧|$)/g;

  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  function reportCueProgress(hooks, part, total) {
    if (!hooks || !hooks.onCueProgress) return;
    const pct = Math.min(96, Math.round(10 + (part / Math.max(1, total)) * 85));
    hooks.onCueProgress({ part: part, total: total, pct: pct });
  }

  /** Pack cue indices into batches that fit one Google request. */
  function buildContextBatches(cues) {
    const batches = [];
    let cur = [];
    let curLen = 0;
    for (let i = 0; i < cues.length; i++) {
      const line = '⟦' + i + '⟧ ' + String((cues[i] && cues[i].text) || '').trim();
      const add = line.length + (cur.length ? 1 : 0);
      if (cur.length && curLen + add > CONTEXT_MAX_CHARS) {
        batches.push(cur);
        cur = [];
        curLen = 0;
      }
      cur.push(i);
      curLen += line.length + (cur.length > 1 ? 1 : 0);
    }
    if (cur.length) batches.push(cur);
    return batches;
  }

  function buildMarkedBlock(cues, idxs) {
    return idxs
      .map(function (i) {
        return '⟦' + i + '⟧ ' + String((cues[i] && cues[i].text) || '').trim();
      })
      .join('\n');
  }

  /**
   * Remap marked translation back to cue indices.
   * Returns null if any expected cue is missing (caller falls back per-cue).
   */
  function parseMarkedBlock(translated, idxs) {
    const map = Object.create(null);
    const src = String(translated || '');
    CUE_MARK.lastIndex = 0;
    let m;
    while ((m = CUE_MARK.exec(src))) {
      const idx = Number(m[1]);
      if (!isFinite(idx)) continue;
      map[idx] = String(m[2] || '')
        .replace(/^\s+|\s+$/g, '')
        .replace(/\n+/g, ' ')
        .trim();
    }
    for (let k = 0; k < idxs.length; k++) {
      const i = idxs[k];
      // Missing marker → fail (empty string is ok for blank cues).
      if (!Object.prototype.hasOwnProperty.call(map, i)) return null;
    }
    return map;
  }

  /** Line-count fallback when markers were stripped but line count still matches. */
  function parseByLineCount(translated, idxs) {
    const lines = String(translated || '')
      .split(/\n+/)
      .map(function (s) {
        return s
          .replace(/^\s*⟦\s*\d+\s*⟧\s*/, '')
          .replace(/^\s*\[\s*\d+\s*\]\s*/, '')
          .trim();
      })
      .filter(Boolean);
    if (lines.length !== idxs.length) return null;
    const map = Object.create(null);
    for (let k = 0; k < idxs.length; k++) {
      map[idxs[k]] = lines[k];
    }
    return map;
  }

  async function translateCues(cues, srcApp, tgtApp, hooks) {
    const list = cues || [];
    if (srcApp === tgtApp) {
      return list.map(function (c) {
        return Object.assign({}, c, {
          words: (c.words && c.words.slice()) || [{ text: c.text, start: c.start, end: c.end }]
        });
      });
    }

    hooks &&
      hooks.onLog &&
      hooks.onLog('translate provider=google→mymemory · context-batch');

    const batches = buildContextBatches(list);
    hooks &&
      hooks.onLog &&
      hooks.onLog(
        'translate context cues=' + list.length + ' batches=' + batches.length
      );

    const texts = new Array(list.length);
    let done = 0;

    for (let b = 0; b < batches.length; b++) {
      const idxs = batches[b];
      reportCueProgress(hooks, done, list.length);
      const block = buildMarkedBlock(list, idxs);
      let mapped = null;

      // Full-context pass via Google only (MyMemory truncates ~450 chars).
      try {
        hooks &&
          hooks.onLog &&
          hooks.onLog(
            'translate batch ' + (b + 1) + '/' + batches.length + ' cues=' + idxs.length
          );
        const translated = await translateViaGoogle(block, srcApp, tgtApp, hooks);
        mapped = parseMarkedBlock(translated, idxs) || parseByLineCount(translated, idxs);
        if (!mapped) throw new Error('remap failed');
      } catch (batchErr) {
        hooks &&
          hooks.onLog &&
          hooks.onLog(
            'context batch fail → per-cue: ' +
              (batchErr && batchErr.message ? batchErr.message : batchErr)
          );
        mapped = null;
      }

      if (mapped) {
        for (let k = 0; k < idxs.length; k++) {
          const i = idxs[k];
          texts[i] = mapped[i];
        }
        done += idxs.length;
        reportCueProgress(hooks, done, list.length);
      } else {
        for (let k = 0; k < idxs.length; k++) {
          const i = idxs[k];
          reportCueProgress(hooks, done, list.length);
          hooks &&
            hooks.onLog &&
            hooks.onLog('translate cue ' + (i + 1) + '/' + list.length);
          texts[i] = await translateText(list[i].text, srcApp, tgtApp, hooks);
          done += 1;
          reportCueProgress(hooks, done, list.length);
          if (k + 1 < idxs.length) await sleep(80);
        }
      }

      if (b + 1 < batches.length) await sleep(80);
    }

    return list.map(function (c, i) {
      const text = texts[i] || c.text;
      return {
        id: c.id,
        start: c.start,
        end: c.end,
        text: text,
        words: evenlyWords(text, c.start, c.end),
        manual: false
      };
    });
  }

  function evenlyWords(text, start, end) {
    const parts = String(text || '')
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return [{ text: text || '', start: start, end: end }];
    const dur = Math.max(0.2, end - start);
    return parts.map(function (p, i) {
      const s = start + (i / parts.length) * dur;
      const e = start + ((i + 1) / parts.length) * dur;
      return { text: p, start: s, end: e };
    });
  }

  global.CaptionsTranslate = {
    ensure: function (hooks) {
      if (!nllbAllowed()) return Promise.resolve(null);
      return ensurePipeline(hooks && hooks.onProgress, hooks && hooks.onLog).catch(function (err) {
        nllbFailed = true;
        throw err;
      });
    },
    translateText: translateText,
    translateCues: translateCues,
    nllbCode: nllbCode,
    isReady: function () {
      return true;
    },
    modelId: 'google-gtx+mymemory',
    /** Test helpers for context remap */
    _parseMarkedBlock: parseMarkedBlock,
    _buildContextBatches: buildContextBatches
  };
})(typeof window !== 'undefined' ? window : globalThis);
