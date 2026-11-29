/**
 * Multilingual Whisper ASR bridge.
 * Prefers a Web Worker so WASM inference does not freeze the UI / Chrome "page stuck".
 * Falls back to main-thread pipeline if the worker fails to start.
 */
(function (global) {
  'use strict';

  const MODEL = (global.CaptionsPolicy && global.CaptionsPolicy.whisperModel) || 'Xenova/whisper-base';

  let worker = null;
  let workerReady = false;
  let workerFailed = false;
  let seq = 0;
  /** @type {Map<number, {resolve:Function, reject:Function, hooks:any}>} */
  const pending = new Map();
  let activeHooks = null;

  // --- main-thread fallback state ---
  let recognizer = null;
  let ensurePromise = null;
  let hfMod = null;

  function resolveWhisperLanguage(appCode) {
    const map = (global.CaptionsPolicy && global.CaptionsPolicy.whisperLanguages) || {};
    if (!appCode || appCode === 'auto') return null;
    return map[appCode] || null;
  }

  function whisperTokenToAppCode(tokenOrCode) {
    const raw = String(tokenOrCode || '')
      .toLowerCase()
      .replace(/[<>|]/g, '')
      .trim();
    if (!raw) return '';
    const NAME_TO_CODE = {
      english: 'en',
      chinese: 'zh',
      german: 'de',
      spanish: 'es',
      russian: 'ru',
      korean: 'ko',
      french: 'fr',
      japanese: 'ja',
      portuguese: 'pt',
      turkish: 'tr',
      polish: 'pl',
      catalan: 'ca',
      dutch: 'nl',
      arabic: 'ar',
      swedish: 'sv',
      italian: 'it',
      indonesian: 'id',
      hindi: 'hi',
      finnish: 'fi',
      vietnamese: 'vi',
      hebrew: 'he',
      ukrainian: 'uk',
      greek: 'el',
      malay: 'ms',
      czech: 'cs',
      romanian: 'ro',
      danish: 'da',
      hungarian: 'hu',
      tamil: 'ta',
      norwegian: 'no',
      thai: 'th',
      urdu: 'ur',
      croatian: 'hr',
      bulgarian: 'bg',
      lithuanian: 'lt',
      persian: 'fa',
      yiddish: 'yi'
    };
    if (NAME_TO_CODE[raw]) return NAME_TO_CODE[raw];
    const short = raw.slice(0, 2);
    const aliases = { iw: 'he', ji: 'yi', nb: 'no', nn: 'no', cm: 'zh', zh: 'zh' };
    return aliases[short] || short;
  }

  function workerSupported() {
    return typeof Worker !== 'undefined' && !workerFailed;
  }

  function routeWorkerMessage(data) {
    if (!data) return;
    const hooks = (data.id != null && pending.get(data.id) && pending.get(data.id).hooks) || activeHooks;

    if (data.type === 'log') {
      hooks && hooks.onLog && hooks.onLog(data.message);
      return;
    }
    if (data.type === 'progress') {
      hooks && hooks.onProgress && hooks.onProgress(data.payload);
      return;
    }
    if (data.type === 'phase') {
      hooks && hooks.onPhase && hooks.onPhase(data.phase);
      return;
    }
    if (data.id == null || !pending.has(data.id)) return;
    const entry = pending.get(data.id);
    if (data.type === 'done') {
      pending.delete(data.id);
      entry.resolve(data.result);
    } else if (data.type === 'error') {
      pending.delete(data.id);
      entry.reject(new Error(data.error || 'worker error'));
    }
  }

  function getWorker() {
    if (worker) return worker;
    const url = new URL('captions/whisper.worker.js', global.location.href);
    worker = new Worker(url.href, { type: 'module' });
    worker.onmessage = function (ev) {
      routeWorkerMessage(ev.data);
    };
    worker.onerror = function (err) {
      workerFailed = true;
      const msg = (err && err.message) || 'worker crashed';
      pending.forEach(function (entry) {
        entry.reject(new Error(msg));
      });
      pending.clear();
      try {
        worker.terminate();
      } catch (_) {}
      worker = null;
      workerReady = false;
    };
    return worker;
  }

  function callWorker(type, payload, hooks, transferList) {
    return new Promise(function (resolve, reject) {
      const id = ++seq;
      pending.set(id, { resolve: resolve, reject: reject, hooks: hooks || null });
      activeHooks = hooks || activeHooks;
      try {
        getWorker().postMessage(
          Object.assign({ id: id, type: type, model: MODEL }, payload || {}),
          transferList || []
        );
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }

  async function ensurePipelineMain(onProgress, onLog) {
    if (recognizer) return recognizer;
    if (ensurePromise) return ensurePromise;

    ensurePromise = (async function () {
      hfMod = await import('@huggingface/transformers');
      const hfEnv = global.CaptionsHfEnv;
      const configured = hfEnv ? await hfEnv.configure(hfMod) : { cacheOk: false };
      onLog &&
        onLog(
          'main: loading ' +
            MODEL +
            ' wasm/fp32' +
            (configured.cacheOk ? ' · cache on' : ' · cache off')
        );
      if (global.CaptionsHfEnv && global.CaptionsHfEnv.hideWebGpu) {
        global.CaptionsHfEnv.hideWebGpu();
      }
      const opts = hfEnv
        ? hfEnv.pipelineOptions(function (p) {
            onProgress && onProgress(p);
          })
        : { dtype: 'fp32', progress_callback: onProgress };
      recognizer = await hfMod.pipeline('automatic-speech-recognition', MODEL, opts);
      onLog && onLog('main: model ready');
      return recognizer;
    })();

    try {
      return await ensurePromise;
    } catch (err) {
      ensurePromise = null;
      throw err;
    }
  }

  async function detectLanguageMain(audio, hooks) {
    const asr = await ensurePipelineMain(hooks && hooks.onProgress, hooks && hooks.onLog);
    const model = asr.model;
    const processor = asr.processor;
    const gc = model.generation_config;
    if (!gc || !gc.is_multilingual || !gc.lang_to_id) {
      return { appCode: 'en', whisperCode: 'en', tokenId: -1 };
    }
    const Tensor = hfMod.Tensor;
    const maxSamples = 16000 * 30;
    const clip = audio.length > maxSamples ? audio.subarray(0, maxSamples) : audio;
    hooks && hooks.onLog && hooks.onLog('detect: encoding audio for language…');
    hooks && hooks.onPhase && hooks.onPhase('detect');

    const feats = await processor(clip);
    const decoder_input_ids = new Tensor(
      'int64',
      BigInt64Array.from([BigInt(gc.decoder_start_token_id)]),
      [1, 1]
    );
    const outputs = await model({
      input_features: feats.input_features,
      decoder_input_ids: decoder_input_ids
    });
    const logits = outputs.logits;
    const dims = logits.dims || [];
    const seqLen = dims[1] || 1;
    const vocab = dims[2] || 0;
    let flat = logits.data;
    if (logits.ort_tensor && typeof logits.ort_tensor.getData === 'function') {
      flat = await logits.ort_tensor.getData();
    }
    if (!flat || !vocab) {
      return { appCode: 'en', whisperCode: 'en', tokenId: -1 };
    }
    const offset = (seqLen - 1) * vocab;
    const langIds = new Set(Object.values(gc.lang_to_id).map(Number));
    let best = -Infinity;
    let bestId = -1;
    langIds.forEach(function (lid) {
      const score = Number(flat[offset + lid]);
      if (score > best) {
        best = score;
        bestId = lid;
      }
    });
    const idToLang = {};
    Object.keys(gc.lang_to_id).forEach(function (k) {
      idToLang[gc.lang_to_id[k]] = k;
    });
    const token = idToLang[bestId] || '<|en|>';
    const whisperCode = String(token).replace(/^<\|/, '').replace(/\|>$/, '');
    const appCode = whisperTokenToAppCode(whisperCode);
    hooks && hooks.onLog && hooks.onLog('detect: language=' + whisperCode + ' → ' + appCode);
    return { appCode: appCode || 'en', whisperCode: whisperCode || 'en', tokenId: bestId };
  }

  async function transcribeMain(audio, hooks) {
    const asr = await ensurePipelineMain(hooks && hooks.onProgress, hooks && hooks.onLog);
    let sourceApp = hooks && hooks.sourceLang;
    let detected = null;
    if (!sourceApp || sourceApp === 'auto') {
      detected = await detectLanguageMain(audio, hooks);
      sourceApp = detected.appCode;
    }
    const whisperLang =
      resolveWhisperLanguage(sourceApp) || (detected && detected.whisperCode) || sourceApp;
    hooks && hooks.onPhase && hooks.onPhase('transcribe');
    hooks &&
      hooks.onLog &&
      hooks.onLog('main: transcribing frames=' + audio.length + ' lang=' + whisperLang);
    const result = await asr(audio, {
      return_timestamps: 'word',
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
      language: whisperLang
    });
    result.detected_language = sourceApp;
    result.detected_whisper = whisperLang;
    result.language = sourceApp;
    return result;
  }

  function killWorker() {
    if (!worker) return;
    try {
      worker.terminate();
    } catch (_) {}
    worker = null;
    workerReady = false;
  }

  async function ensure(hooks) {
    if (workerSupported()) {
      try {
        hooks && hooks.onLog && hooks.onLog('asr: using Web Worker (UI stays responsive)');
        const host = (global.location && global.location.hostname) || '';
        if (host && host !== 'localhost' && host !== '127.0.0.1') {
          hooks &&
            hooks.onLog &&
            hooks.onLog(
              'asr: tip — open via http://127.0.0.1 for model cache reuse (LAN IP = cold download)'
            );
        }
        await Promise.race([
          callWorker('ensure', {}, hooks),
          new Promise(function (_, reject) {
            setTimeout(function () {
              reject(new Error('worker ensure timeout 600s'));
            }, 600000);
          })
        ]);
        workerReady = true;
        return true;
      } catch (err) {
        workerFailed = true;
        killWorker();
        hooks &&
          hooks.onLog &&
          hooks.onLog(
            'asr: worker failed → main thread: ' + (err && err.message ? err.message : err)
          );
      }
    }
    await ensurePipelineMain(hooks && hooks.onProgress, hooks && hooks.onLog);
    return recognizer;
  }

  /**
   * @param {Float32Array} audio
   * @param {{onProgress?:Function,onLog?:Function,onPhase?:Function,sourceLang?:string}} hooks
   */
  async function transcribe(audio, hooks) {
    if (workerSupported()) {
      try {
        // Copy so we can transfer the buffer without detaching caller's view if shared.
        const copy = audio instanceof Float32Array ? audio.slice() : new Float32Array(audio);
        const whisperLanguages =
          (global.CaptionsPolicy && global.CaptionsPolicy.whisperLanguages) || {};
        const result = await callWorker(
          'transcribe',
          {
            audio: copy,
            sourceLang: (hooks && hooks.sourceLang) || 'auto',
            whisperLanguages: whisperLanguages
          },
          hooks,
          [copy.buffer]
        );
        workerReady = true;
        return result;
      } catch (err) {
        workerFailed = true;
        hooks &&
          hooks.onLog &&
          hooks.onLog(
            'asr: worker transcribe fail → main: ' + (err && err.message ? err.message : err)
          );
      }
    }
    return transcribeMain(audio, hooks);
  }

  async function detectLanguage(audio, hooks) {
    // Public helper — main path only (tests); production detect runs inside worker transcribe.
    return detectLanguageMain(audio, hooks);
  }

  global.CaptionsAsr = {
    transcribe: transcribe,
    detectLanguage: detectLanguage,
    ensure: ensure,
    isReady: function () {
      return workerReady || !!recognizer;
    },
    usesWorker: function () {
      return workerSupported() && !workerFailed;
    },
    modelId: MODEL,
    resolveWhisperLanguage: resolveWhisperLanguage,
    whisperTokenToAppCode: whisperTokenToAppCode
  };
})(typeof window !== 'undefined' ? window : globalThis);
