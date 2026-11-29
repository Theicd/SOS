/**
 * Whisper ASR on a dedicated worker so the UI thread stays responsive.
 * Multilingual whisper-base + language detection (same logic as former asr-main).
 */
// IMPORTANT: do NOT use dist/transformers.web.js here — it relies on document
// import maps for onnxruntime-web, which Workers do not get. +esm resolves deps.
import {
  env,
  pipeline,
  Tensor
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.0/+esm';

try {
  if (typeof navigator !== 'undefined' && navigator.gpu) {
    Object.defineProperty(navigator, 'gpu', {
      get: function () {
        return undefined;
      },
      configurable: true
    });
  }
} catch (_) {
  /* ignore */
}

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.cacheKey = 'sos-captions-transformers-v1';
// Default off until probed — LAN http://IP often has Cache API that throws and can hang loads.
env.useBrowserCache = false;
env.useWasmCache = false;

/** @type {any} */
let recognizer = null;
let activeModel = '';
let envReady = null;

async function ensureEnv() {
  if (envReady) return envReady;
  envReady = (async function () {
    let cacheOk = false;
    try {
      if (typeof caches !== 'undefined' && caches.open) {
        await caches.open('sos-captions-probe');
        cacheOk = true;
      }
    } catch (_) {
      cacheOk = false;
    }
    env.useBrowserCache = cacheOk;
    env.useWasmCache = cacheOk;
    log('worker: cache ' + (cacheOk ? 'on' : 'off (use http://127.0.0.1 for persistence)'));
    return { cacheOk: cacheOk };
  })();
  return envReady;
}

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
  dutch: 'nl',
  arabic: 'ar',
  italian: 'it',
  hindi: 'hi',
  hebrew: 'he',
  ukrainian: 'uk',
  persian: 'fa',
  yiddish: 'yi'
};

function post(msg, transfer) {
  self.postMessage(msg, transfer || []);
}

function log(message) {
  post({ type: 'log', message: String(message) });
}

function whisperTokenToAppCode(tokenOrCode) {
  const raw = String(tokenOrCode || '')
    .toLowerCase()
    .replace(/[<>|]/g, '')
    .trim();
  if (!raw) return '';
  if (NAME_TO_CODE[raw]) return NAME_TO_CODE[raw];
  const short = raw.slice(0, 2);
  const aliases = { iw: 'he', ji: 'yi', nb: 'no', nn: 'no', cm: 'zh', zh: 'zh' };
  return aliases[short] || short;
}

function resolveWhisperLanguage(appCode, whisperLanguages) {
  const map = whisperLanguages || {};
  if (!appCode || appCode === 'auto') return null;
  return map[appCode] || null;
}

async function ensureModel(modelId, id) {
  const model = modelId || 'Xenova/whisper-base';
  if (recognizer && activeModel === model) return recognizer;
  const cfg = await ensureEnv();
  log('worker: loading ' + model + ' wasm/fp32 · cache ' + (cfg.cacheOk ? 'on' : 'off'));
  // Heartbeat so UI knows the worker is alive during long CDN/HF fetches.
  const beat = setInterval(function () {
    post({
      type: 'progress',
      id: id,
      payload: { status: 'download', progress: 0, file: model }
    });
  }, 4000);
  try {
    recognizer = await pipeline('automatic-speech-recognition', model, {
      dtype: 'fp32',
      progress_callback: function (p) {
        post({ type: 'progress', id: id, payload: p || {} });
      }
    });
  } finally {
    clearInterval(beat);
  }
  activeModel = model;
  log('worker: model ready');
  return recognizer;
}

async function detectLanguage(audio) {
  const model = recognizer.model;
  const processor = recognizer.processor;
  const gc = model.generation_config;
  if (!gc || !gc.is_multilingual || !gc.lang_to_id) {
    return { appCode: 'en', whisperCode: 'en', tokenId: -1 };
  }

  const maxSamples = 16000 * 30;
  const clip = audio.length > maxSamples ? audio.subarray(0, maxSamples) : audio;
  log('detect: encoding audio for language…');
  post({ type: 'phase', phase: 'detect' });

  const feats = await processor(clip);
  const input_features = feats.input_features;
  const sot = gc.decoder_start_token_id;
  const decoder_input_ids = new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1]);

  const outputs = await model({
    input_features: input_features,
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
    log('detect: logits unavailable → en');
    return { appCode: 'en', whisperCode: 'en', tokenId: -1 };
  }
  const offset = (seqLen - 1) * vocab;
  const langIds = new Set(Object.values(gc.lang_to_id).map(Number));
  let best = -Infinity;
  let bestId = -1;
  for (const lid of langIds) {
    const score = Number(flat[offset + lid]);
    if (score > best) {
      best = score;
      bestId = lid;
    }
  }

  const idToLang = {};
  Object.keys(gc.lang_to_id).forEach(function (k) {
    idToLang[gc.lang_to_id[k]] = k;
  });
  const token = idToLang[bestId] || '<|en|>';
  const whisperCode = String(token).replace(/^<\|/, '').replace(/\|>$/, '');
  const appCode = whisperTokenToAppCode(whisperCode);
  log('detect: language=' + whisperCode + ' → ' + appCode);
  return { appCode: appCode || 'en', whisperCode: whisperCode || 'en', tokenId: bestId };
}

self.onmessage = async function (event) {
  const data = event.data || {};
  const id = data.id;
  const type = data.type;
  try {
    if (type === 'ensure') {
      await ensureModel(data.model, id);
      post({ id: id, type: 'done', result: { ready: true, model: activeModel } });
      return;
    }

    if (type === 'transcribe') {
      const audio = data.audio;
      if (!audio || !(audio instanceof Float32Array)) {
        throw new Error('transcribe requires Float32Array audio');
      }
      await ensureModel(data.model, id);

      let sourceApp = data.sourceLang;
      let detected = null;
      if (!sourceApp || sourceApp === 'auto') {
        detected = await detectLanguage(audio);
        sourceApp = detected.appCode;
      }

      const whisperLang =
        resolveWhisperLanguage(sourceApp, data.whisperLanguages) ||
        (detected && detected.whisperCode) ||
        sourceApp;

      post({ type: 'phase', phase: 'transcribe' });
      log('worker: transcribing frames=' + audio.length + ' lang=' + whisperLang);

      const result = await recognizer(audio, {
        return_timestamps: 'word',
        chunk_length_s: 30,
        stride_length_s: 5,
        task: 'transcribe',
        language: whisperLang
      });

      result.detected_language = sourceApp;
      result.detected_whisper = whisperLang;
      result.language = sourceApp;
      log(
        'worker: done text_len=' + String(result && result.text ? result.text.length : 0)
      );
      post({ id: id, type: 'done', result: result });
      return;
    }

    post({ id: id, type: 'error', error: 'unknown type: ' + type });
  } catch (err) {
    post({
      id: id,
      type: 'error',
      error: String(err && err.message ? err.message : err)
    });
  }
};
