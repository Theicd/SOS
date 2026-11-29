/**
 * Locked NSFW policy for SOS share checks.
 * Thresholds stay in code. The share UI does not tune them.
 */
window.SosNsfwPolicy = Object.freeze({
  version: 1,
  samplePoints: Object.freeze([0.2, 0.7]),
  modelUrl: './models/nsfw/mobilenet_v2/model.json',
  modelSize: 224,
  thresholds: Object.freeze({
    Porn: Object.freeze({ enabled: true, value: 0.15 }),
    Hentai: Object.freeze({ enabled: true, value: 0.80 }),
    Sexy: Object.freeze({ enabled: true, value: 0.25 })
  })
});
