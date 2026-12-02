/**
 * Pure image policy — no DOM / Canvas dependency (Node-testable).
 *
 * SOS is a social app: photos come from phones (often 3–10 MB, 12 MP) and are shown
 * in a feed on phones AND in a desktop viewer. So each upload gets several renditions,
 * and each one is sized for where it is shown:
 *   feed     → phone list / small grid
 *   desktop  → desktop viewer / large phone full-screen / retina
 *   full     → full-screen desktop / 2x monitors
 */

/** Single optimal target: sharp on desktop (Full HD) and mobile, never upscales. */
export const IMAGE_TARGET = Object.freeze({
  maxEdge: 1920,
  budgetBytes: 800 * 1024
});

/** Quality search ranges (0..1). Graphics (screenshots, text, memes) need more quality. */
export const QUALITY_RANGE = Object.freeze({
  photo: Object.freeze([0.72, 0.9]),
  graphic: Object.freeze([0.88, 0.95])
});

/** Graphics get a larger byte budget: flat color + text compresses badly as photos. */
export const GRAPHIC_BUDGET_MULTIPLIER = 1.6;

/** Share of exact-flat neighbour pairs at which a sample counts as graphic (photos ≤ ~0.11, UI ≥ ~0.28). */
export const GRAPHIC_FLAT_RATIO = 0.2;
/** A sample with this few distinct exact colors is an icon / checker / flat graphic. */
export const GRAPHIC_MAX_PALETTE = 256;

/** IJG standard luminance quantization table (quality 50), natural (row-major) order. */
const STD_LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99
];

/** JPEG zigzag order → natural index. DQT segments store values in zigzag order. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63
];

/** Even integer ≥ 2 (video/encoders and tidy sizes). */
export function even(n) {
  const v = Math.max(2, Math.round(n));
  return v % 2 === 0 ? v : v - 1;
}

/** Libjpeg-style quantization table for a given IJG quality (1..100), natural order. */
function scaledLumaTable(quality) {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? 5000 / q : 200 - q * 2;
  return STD_LUMA.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

function fitQuality(zigzagValues) {
  let best = 75;
  let bestErr = Infinity;
  for (let q = 1; q <= 100; q++) {
    const t = scaledLumaTable(q);
    let err = 0;
    for (let k = 0; k < 64; k++) err += Math.abs(zigzagValues[k] - t[ZIGZAG[k]]);
    if (err < bestErr) {
      bestErr = err;
      best = q;
      if (err === 0) break;
    }
  }
  return best;
}

/**
 * Estimate the IJG quality of a JPEG from its luminance quantization table (DQT).
 * Returns 1..100, or null if this isn't a readable JPEG.
 * @param {Uint8Array} bytes
 */
export function estimateJpegQuality(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i < bytes.length - 3) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break; // EOI / start of scan: tables are before this
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xdb) {
      let p = i + 4;
      const end = i + 2 + len;
      while (p < end) {
        const precision = bytes[p] >> 4;
        const tableId = bytes[p] & 15;
        p++;
        const vals = new Array(64);
        if (precision === 0) {
          for (let k = 0; k < 64; k++) vals[k] = bytes[p + k];
          p += 64;
        } else {
          for (let k = 0; k < 64; k++) vals[k] = (bytes[p + 2 * k] << 8) | bytes[p + 2 * k + 1];
          p += 128;
        }
        if (tableId === 0) return fitQuality(vals);
      }
      return null;
    }
    i += 2 + len;
  }
  return null;
}

/** True if the file carries an EXIF block (GPS, device model, timestamps…). */
export function hasExif(bytes) {
  const n = Math.min(bytes.length, 65536) - 6;
  for (let i = 0; i < n; i++) {
    if (
      bytes[i] === 0x45 &&
      bytes[i + 1] === 0x78 &&
      bytes[i + 2] === 0x69 &&
      bytes[i + 3] === 0x66 &&
      bytes[i + 4] === 0 &&
      bytes[i + 5] === 0
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Measure a downscaled RGBA sample (w×h):
 * - flat: share of horizontal neighbour pairs with the exact same color
 *   (screenshots, UI, text and flat graphics are full of these; photos and their sensor noise are not)
 * - palette: number of distinct exact colors
 * Measured on real samples: photos 0.04–0.11 flat, screenshots 0.33+ flat, PNG UI 0.86.
 * @param {Uint8Array|Uint8ClampedArray} rgba
 */
export function contentStats(rgba, w, h) {
  const n = w * h;
  if (!n || w < 2) return { flat: 0, palette: n };
  const palette = new Set();
  let flatPairs = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      palette.add((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
      if (x + 1 < w) {
        const j = i + 4;
        if (rgba[j] === rgba[i] && rgba[j + 1] === rgba[i + 1] && rgba[j + 2] === rgba[i + 2]) flatPairs++;
      }
    }
  }
  return { flat: flatPairs / (h * (w - 1)), palette: palette.size };
}

/**
 * Classify a downscaled RGBA sample as a photo or as graphic content (screenshot, UI, text, flat art).
 * Graphic = tiny palette (icons, checkers) OR many exact flat neighbours.
 * @param {Uint8Array|Uint8ClampedArray} rgba
 * @param {number} w
 * @param {number} h
 * @returns {'photo'|'graphic'}
 */
export function classifyContent(rgba, w, h) {
  const s = contentStats(rgba, w, h);
  if (s.palette <= GRAPHIC_MAX_PALETTE) return 'graphic';
  return s.flat >= GRAPHIC_FLAT_RATIO ? 'graphic' : 'photo';
}

/**
 * Plan compression for one image (single target size, output as WebP + JPG).
 * action 'keep' = source is already a lossy file within budget, same size, no EXIF.
 * action 'encode' = resize and/or re-encode within budget.
 */
export function planImage({ width, height, bytes, mime, jpegQuality, contentType, hasExif: exif }) {
  const long = Math.max(width, height);
  const isLossy = mime === 'image/jpeg' || mime === 'image/webp';
  const graphic = contentType === 'graphic';
  const [loRaw, hiRaw] = QUALITY_RANGE[graphic ? 'graphic' : 'photo'];
  // Don't push a JPEG above what it already was: its own quality is the ceiling.
  // The floor drops with it so low-quality sources still get a real search range.
  let loQ = loRaw;
  let hiQ = hiRaw;
  if (jpegQuality) {
    hiQ = Math.max(0.4, Math.min(hiRaw, jpegQuality / 100 + 0.05));
    loQ = Math.max(0.4, Math.min(loRaw, hiQ - 0.15));
  }
  const budgetMul = graphic ? GRAPHIC_BUDGET_MULTIPLIER : 1;
  const scale = Math.min(1, IMAGE_TARGET.maxEdge / long);
  const outW = scale < 1 ? even(width * scale) : width;
  const outH = scale < 1 ? even(height * scale) : height;
  const budgetBytes = Math.round(IMAGE_TARGET.budgetBytes * budgetMul);
  const keep = scale === 1 && isLossy && bytes <= budgetBytes && !exif;

  return {
    contentType,
    jpegQuality: jpegQuality ?? null,
    sourceWidth: width,
    sourceHeight: height,
    width: outW,
    height: outH,
    budgetBytes,
    action: keep ? 'keep' : 'encode',
    qualityRange: [loQ, hiQ],
    hasExif: !!exif
  };
}
