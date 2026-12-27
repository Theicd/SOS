/**
 * Locked content policy for everything that is shared: posts, links, profile and cover pictures, group logos.
 * The same for every group. No screen changes it.
 */
window.SosNsfwPolicy = Object.freeze({
  version: 3,
  /** Three looks at a video: no part longer than a quarter of it can sit between them. */
  samplePoints: Object.freeze([0.25, 0.5, 0.75]),
  modelUrl: './models/nsfw/mobilenet_v2/model.json',
  modelSize: 224,
  /** Each limit stands on its own: an explicit picture is often split between two classes, so none has to be the highest. */
  thresholds: Object.freeze({
    Porn: 0.30,
    Hentai: 0.60
  }),
  /** Porn + Hentai + Sexy together. */
  sexualTotal: 0.70
});
