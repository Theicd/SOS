/**
 * SOS image squash — browser pipeline (Canvas + createImageBitmap).
 * Policy lives in squash-image-policy.js (pure, tested in Node).
 *
 * Output: several renditions (feed / desktop / full) per photo, each within its byte budget.
 * Re-encoding through Canvas also strips EXIF (GPS, device info) and bakes in orientation.
 *
 * HEIC (iPhone default): Chrome/Edge cannot decode it. It is decoded with libheif (WebAssembly,
 * vendor/libheif-bundle.mjs, loaded only when a HEIC file arrives) straight to a canvas.
 * We do not use heic2any: its output came out with a wrong tone curve (contrast crushed).
 */
import {
  planImage,
  estimateJpegQuality,
  hasExif,
  classifyContent
} from './squash-image-policy.js';

export { planImage, estimateJpegQuality, hasExif, classifyContent };

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('encode failed: ' + type))),
      type,
      quality
    );
  });
}

let webpOk = null;
async function webpSupported() {
  if (webpOk !== null) return webpOk;
  try {
    const b = await toBlob(makeCanvas(2, 2), 'image/webp', 0.8);
    webpOk = b.type === 'image/webp';
  } catch {
    webpOk = false;
  }
  return webpOk;
}

/** Resize with step-down (halve until close) for sharper results than one big jump. */
function drawScaled(src, w, h, fillWhite) {
  let source = src;
  let sw = src.width;
  let sh = src.height;
  while (sw / 2 >= w && sh / 2 >= h) {
    sw = Math.max(w, Math.round(sw / 2));
    sh = Math.max(h, Math.round(sh / 2));
    const step = makeCanvas(sw, sh);
    const sctx = step.getContext('2d');
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(source, 0, 0, sw, sh);
    source = step;
  }
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  if (fillWhite) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return out;
}

/** Largest quality within budget (binary search); if even the floor is too big, return floor. */
async function encodeWithinBudget(canvas, type, [lo, hi], budget) {
  const enc = async (q) => ({ blob: await toBlob(canvas, type, q), quality: q });
  const top = await enc(hi);
  if (top.blob.size <= budget) return { ...top, overBudget: false };
  const low = await enc(lo);
  if (low.blob.size > budget) return { ...low, overBudget: true };
  let best = low;
  let a = lo;
  let b = hi;
  for (let k = 0; k < 6; k++) {
    const m = Math.round(((a + b) / 2) * 100) / 100;
    const cur = await enc(m);
    if (cur.blob.size <= budget) {
      best = cur;
      a = m;
    } else {
      b = m;
    }
  }
  return { ...best, overBudget: false };
}

function sampleRgba(source) {
  const sw = 256;
  const sh = Math.max(1, Math.round((256 * source.height) / source.width));
  const c = makeCanvas(sw, sh);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, sw, sh);
  return { data: ctx.getImageData(0, 0, sw, sh).data, w: sw, h: sh };
}

/** ISO-BMFF 'ftyp' brands that mean HEIC/HEIF (iPhone uses 'heic' or 'mif1'). AVIF is not HEIC. */
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

function ascii(bytes, start, len) {
  let s = '';
  for (let i = start; i < start + len && i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/** Detect HEIC/HEIF by file signature first (names and MIME types are often missing or wrong). */
export function isHeic(bytes, file) {
  if (bytes && bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    // major brand at 8, compatible brands follow (scan a small window)
    const window = ascii(bytes, 8, 40);
    return HEIF_BRANDS.some((b) => window.includes(b));
  }
  return /heic|heif/i.test((file && file.type) || '') || /\.hei[cf]$/i.test((file && file.name) || '');
}

let libheifPromise = null;
/** Load the vendored libheif WebAssembly module once. */
function loadLibheif() {
  if (!libheifPromise) {
    const url = new URL('./vendor/libheif-bundle.mjs', import.meta.url).href;
    libheifPromise = import(url).then((m) => m.default());
  }
  return libheifPromise;
}

/** HEIC → canvas (first image in the file). Canvas holds sRGB pixels with orientation applied by libheif. */
async function decodeHeicToCanvas(file) {
  const lib = await loadLibheif();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(bytes);
  if (!images || !images.length) throw new Error('הקובץ לא מכיל תמונה');
  const img = images[0];
  const w = img.get_width();
  const h = img.get_height();
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(w, h);
  await new Promise((resolve, reject) =>
    img.display(pixels, (out) => (out ? resolve() : reject(new Error('פענוח HEIC נכשל'))))
  );
  ctx.putImageData(pixels, 0, 0);
  if (typeof img.free === 'function') img.free();
  return canvas;
}

/**
 * HEIC decode: the browser's own decoder first (Safari/iOS and macOS handle HEIC with proper
 * color management), libheif as fallback (Chrome/Edge on Windows cannot decode HEIC).
 */
async function decodeHeic(file) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, decoder: 'native' };
  } catch {
    // not decodable natively: fall through to libheif
  }
  try {
    return { source: await decodeHeicToCanvas(file), decoder: 'libheif' };
  } catch (err) {
    throw new Error('לא הצלחנו לפענח את תמונת ה-HEIC: ' + ((err && err.message) || err));
  }
}

/**
 * @param {File|Blob} file
 * @param {{ onProgress?: (p:{pct:number,stage:string})=>void }} [opts]
 */
export async function squashImage(file, opts = {}) {
  const onProgress = opts.onProgress;
  const t0 = performance.now();
  const report = (pct, stage) => onProgress && onProgress({ pct, stage });
  report(0, 'reading');

  const head = new Uint8Array(await file.arrayBuffer());
  const heicSource = isHeic(head, file);
  const mime = heicSource
    ? 'image/heic'
    : file.type || (/\.png$/i.test(file.name) ? 'image/png' : /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg');

  // `source` is a decoded image (ImageBitmap or canvas). Original HEIC bytes are never returned.
  let source;
  let decoder = 'native';
  if (heicSource) {
    report(5, 'decoding HEIC');
    const heic = await decodeHeic(file);
    source = heic.source;
    decoder = heic.decoder;
  } else {
    try {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      throw new Error('הדפדפן לא מצליח לפענח את התמונה (' + (file.type || file.name) + ')');
    }
  }

  const sample = sampleRgba(source);
  const contentType = classifyContent(sample.data, sample.w, sample.h);
  const plan = planImage({
    width: source.width,
    height: source.height,
    bytes: file.size,
    mime,
    jpegQuality: mime === 'image/jpeg' ? estimateJpegQuality(head) : null,
    contentType,
    hasExif: hasExif(head)
  });

  const webpOkNow = await webpSupported();
  const srcW = source.width;
  const srcH = source.height;
  const sameSize = plan.width === srcW && plan.height === srcH;

  async function produceFormat(targetType, fillWhite) {
    if (plan.action === 'keep' && mime === targetType && !heicSource) {
      return {
        blob: file,
        bytes: file.size,
        format: targetType,
        action: 'keep',
        quality: null,
        overBudget: false,
        budgetBytes: plan.budgetBytes
      };
    }
    const canvas = drawScaled(source, plan.width, plan.height, fillWhite);
    const enc = await encodeWithinBudget(canvas, targetType, plan.qualityRange, plan.budgetBytes);
    let blob = enc.blob;
    let action = 'encode';
    if (!heicSource && mime === targetType && sameSize && !plan.hasExif && blob.size >= file.size) {
      blob = file;
      action = 'keep-smaller-original';
    }
    return {
      blob,
      bytes: blob.size,
      format: targetType,
      action,
      quality: enc.quality,
      overBudget: enc.overBudget,
      budgetBytes: plan.budgetBytes
    };
  }

  report(35, 'encoding');
  const webp = webpOkNow ? await produceFormat('image/webp', false) : null;
  report(70, 'encoding');
  const jpeg = await produceFormat('image/jpeg', true);

  source.close && source.close();
  report(100, 'done');
  return {
    width: plan.width,
    height: plan.height,
    webp,
    jpeg,
    plan,
    source: {
      width: srcW,
      height: srcH,
      bytes: file.size,
      mime,
      converted: heicSource,
      decoder,
      contentType,
      jpegQuality: plan.jpegQuality,
      hasExif: plan.hasExif
    },
    ms: Math.round(performance.now() - t0)
  };
}
