/**
 * Pure classification / skip policy — no Mediabunny / WebCodecs dependency.
 *
 * Learned from qa-videos:
 *   fat 1080p+ (v01/v04)     → downscale + encode (big, fast wins)
 *   medium portrait (v02/v03) → re-encode at source size
 *   long WA 480p big (v05)    → re-encode (size win, file already large)
 *   1080 portrait (v07)       → downscale to 720 + encode
 *   ultra-lean (v06/v08)      → skip (already efficient)
 *   tiny WA clips (SMALL/)    → scan: skip if already hard-compressed,
 *                               else gentle bitrate encode (avoid cubes)
 */

/** Squash quality buttons → Mediabunny quality level. */
export const QUALITY_LEVELS = Object.freeze({
  tiny: 'very-low',
  web: 'low',
  social: 'medium',
  high: 'high',
  max: 'very-high'
});

/** Mediabunny qualitative quality → 0..1 (must match vendor QUALITY_LEVELS). */
const QUALITY_NUMERIC = Object.freeze({
  'very-low': 0,
  low: 0.25,
  medium: 0.5,
  high: 0.75,
  'very-high': 1
});

/**
 * Same curve as Mediabunny computeVideoBitrate for AVC — used to predict whether
 * a quality preset would target a *higher* bitrate than the source (growth risk).
 */
export function estimateTargetVideoBitrate(width, height, qualityKey) {
  const level = QUALITY_LEVELS[qualityKey] || qualityKey;
  const q = QUALITY_NUMERIC[level];
  if (q == null || !width || !height) return null;
  const factor = 0.3 * Math.exp(2.5538 * q);
  const pixels = width * height;
  const scale = Math.pow(pixels / (1920 * 1080), 0.95);
  return Math.ceil((3_000_000 * scale * factor) / 1000) * 1000;
}

/** Sharpness floor for small clips: ~0.05 bpp (min 400 kbps) so WebCodecs doesn't paint cubes. */
export function sharpnessFloorBitrate(width, height, fps) {
  if (!width || !height) return 400000;
  const f = Math.min(fps || 30, 30);
  return Math.max(400000, Math.round(0.05 * width * height * f));
}

/** Gentle target: trim ~25% bitrate, never below the sharpness floor for small clips. */
export function gentleBitrateFor(srcBr, width, height, fps) {
  if (!(srcBr > 0)) return null;
  const floor = sharpnessFloorBitrate(width, height, fps);
  const aim = Math.round(srcBr * 0.75);
  // Must stay above the floor; must stay below source to actually shrink.
  const gentle = Math.max(floor, Math.min(aim, Math.round(srcBr * 0.92)));
  return gentle;
}

function metrics(input) {
  const {
    inW,
    inH,
    outW,
    outH,
    inFps,
    outFps,
    duration,
    fileSize,
    sourceVideoBitrate,
    codec,
    quality
  } = input;

  let srcBr = sourceVideoBitrate;
  if (!(srcBr > 0) && duration > 0 && fileSize > 0) {
    srcBr = Math.max(0, (fileSize * 8) / duration - 128000);
  }
  const containerBr = duration > 0 ? (fileSize * 8) / duration : 0;
  const fps = inFps || outFps || 30;
  const bpp = srcBr > 0 && inW && inH ? srcBr / (inW * inH * fps) : 0;
  const avcOk = !codec || codec === 'avc' || codec === 'avc1' || codec === 'h264';
  const mbPerMin = duration > 0 ? fileSize / 1048576 / (duration / 60) : 0;
  const shortSide = Math.min(inW || 0, inH || 0);
  const resDownscale = !!(outW && outH && (outW < inW * 0.92 || outH < inH * 0.92));
  const fpsDrop = !!(inFps && outFps && outFps < inFps * 0.9);
  const targetAtSource = estimateTargetVideoBitrate(inW, inH, quality);
  const targetBr = estimateTargetVideoBitrate(outW || inW, outH || inH, quality);

  return {
    srcBr,
    containerBr,
    bpp,
    avcOk,
    mbPerMin,
    shortSide,
    resDownscale,
    fpsDrop,
    targetAtSource,
    targetBr
  };
}

function isUltraLean(m) {
  return (
    m.avcOk &&
    m.bpp > 0 &&
    m.bpp <= 0.03 &&
    m.srcBr > 0 &&
    m.srcBr <= 500000 &&
    m.containerBr <= 700000 &&
    m.mbPerMin <= 4
  );
}

/**
 * Classify a source into an action profile (skip vs squash path).
 * @returns {{ profile:string, skip:boolean, reason:string, gentleBitrate?:number, ... }}
 */
export function classifyVideo(input) {
  const m = metrics(input);
  const base = {
    srcBr: m.srcBr > 0 ? Math.round(m.srcBr) : null,
    targetBr: m.targetBr,
    bpp: m.bpp > 0 ? +m.bpp.toFixed(4) : null,
    mbPerMin: m.mbPerMin > 0 ? +m.mbPerMin.toFixed(2) : null,
    shortSide: m.shortSide || null,
    resDownscale: m.resDownscale,
    fpsDrop: m.fpsDrop,
    codec: input.codec || null
  };

  if (!input.skipAlreadyCompressed) {
    return {
      ...base,
      profile: m.resDownscale ? 'squash-downscale' : 'squash-reencode',
      skip: false,
      reason: 'force-encode'
    };
  }
  if (!input.duration || input.duration <= 0 || !input.fileSize) {
    return { ...base, profile: 'squash-reencode', skip: false, reason: 'unknown' };
  }

  // v06 / v08 — already ultra-efficient.
  if (isUltraLean(m)) {
    return {
      ...base,
      profile: 'skip-lean',
      skip: true,
      reason: 'tiktok-like-efficiency',
      targetBr: m.targetAtSource
    };
  }

  // Sharpness guard for already-H.264 clips without a resolution downscale (duration-independent):
  // Never crush a clip that is already at/near the sharpness floor (e.g. 576x864 60s @935kbps / 0.063 bpp
  // like MACVAR.mp4 — 1-pass WebCodecs with 0 B-frames would halve it to ~460kbps and paint heavy motion cubes).
  if (m.avcOk && !m.resDownscale && m.srcBr > 0) {
    const fps = input.outFps || input.inFps || 30;
    const floor = sharpnessFloorBitrate(input.inW, input.inH, fps);
    if (m.srcBr <= floor * 1.3) {
      return {
        ...base,
        profile: 'skip-lean',
        skip: true,
        reason: 'already-hard-compressed',
        targetBr: floor
      };
    }

    // Small clips (≤5MB): gentle trim (~25%, never below sharpness floor).
    if (input.fileSize <= 5 * 1048576) {
      const gentle = gentleBitrateFor(m.srcBr, input.inW, input.inH, fps);
      const alreadyHard =
        !gentle || gentle >= m.srcBr * 0.9 || m.srcBr - gentle < m.srcBr * 0.1;
      if (alreadyHard) {
        return {
          ...base,
          profile: 'skip-lean',
          skip: true,
          reason: 'already-hard-compressed',
          targetBr: floor,
          gentleBitrate: gentle
        };
      }
      return {
        ...base,
        profile: 'squash-gentle',
        skip: false,
        reason: 'gentle-small-clip',
        targetBr: floor,
        gentleBitrate: gentle
      };
    }
  }

  // Growth guard: source already at/under the encoder bitrate for this quality
  // (e.g. Social/High on an already-lean TikTok) — only when not downscaling.
  if (!m.resDownscale && m.srcBr > 0 && m.targetBr > 0 && m.srcBr <= m.targetBr * 1.05) {
    return {
      ...base,
      profile: 'skip-lean',
      skip: true,
      reason: 'already-leaner-than-target'
    };
  }

  if (m.resDownscale) {
    return {
      ...base,
      profile: 'squash-downscale',
      skip: false,
      reason: 'will-downscale'
    };
  }

  return {
    ...base,
    profile: 'squash-reencode',
    skip: false,
    reason: m.fpsDrop ? 'fps-cap-ok' : 'worth-encoding'
  };
}

/** Back-compat wrapper used by squash-core.js */
export function assessAlreadyCompressed(input) {
  const c = classifyVideo(input);
  return {
    skip: c.skip,
    reason: c.reason,
    profile: c.profile,
    srcBr: c.srcBr,
    targetBr: c.targetBr,
    bpp: c.bpp,
    mbPerMin: c.mbPerMin,
    shortSide: c.shortSide,
    codec: c.codec,
    downscaling: c.resDownscale,
    fpsDrop: c.fpsDrop,
    gentleBitrate: c.gentleBitrate || null
  };
}
