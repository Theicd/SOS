/**
 * Locked content policy for everything that is shared: posts, links, profile and cover pictures, group logos.
 * The same for every group. No screen changes it.
 */
window.SosNsfwPolicy = Object.freeze({
  version: 4,
  /** Three looks at a video: no part longer than a quarter of it can sit between them. */
  samplePoints: Object.freeze([0.25, 0.5, 0.75]),
  modelUrl: './models/nsfw/mobilenet_v2/model.json',
  modelSize: 224,
  /** Porn + Hentai together. "Sexy" alone does not count: the model gives it to women in ordinary clothes. */
  explicitTotal: 0.15,
  /** A live picture is looked at again and again while it moves, so its limit is higher and two looks in a row must agree. */
  live: Object.freeze({ explicitTotal: 0.30, everyMs: 4000, againMs: 1000 })
});
