/**
 * Content check of a live picture, for the broadcaster and for every viewer.
 * A first bad look hides the picture at once; a second one, a moment later, ends it. What cannot be checked is not shown.
 */
(function initLiveGuard(global) {
  const FRAME_MS = 1000; // waiting for a picture that has not arrived yet
  const DARK_MS = 400; // a second chance after hiding also darkened the picture that is being checked
  const MAX_ERRORS = 3;

  /**
   * options: getStream(), own (the picture of this device: hiding it must not blind the check),
   *          hide(on), clear() after every good look, stop(result) when it has to end.
   */
  function start(options) {
    const o = options || {};
    let active = true;
    let bad = 0;
    let errors = 0;
    let dark = 0;
    let shown = null;
    let sourceTrack = null;
    let probe = null;
    let wake = null;
    let timer = null;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1;';
    document.body.appendChild(video);

    function hide(on) {
      if (shown === on && !on) return;
      shown = on;
      if (o.hide) o.hide(on);
    }

    function dropProbe() {
      if (probe) {
        try { probe.stop(); } catch (_) {}
      }
      probe = null;
    }

    /** Points the hidden player at the picture as it is now (the camera or the connection can be replaced). */
    function follow() {
      const stream = o.getStream();
      const track = stream && stream.getVideoTracks ? stream.getVideoTracks().find((t) => t.readyState !== 'ended') : null;
      if (!track) return false;
      if (track !== sourceTrack) {
        dropProbe();
        sourceTrack = track;
        probe = o.own ? track.clone() : null;
        if (probe) probe.enabled = true;
        video.srcObject = new MediaStream([probe || track]);
      }
      if (video.paused) video.play().catch(() => {});
      return video.readyState >= 2 && video.videoWidth > 0;
    }

    function pause(ms) {
      return new Promise((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, ms);
      }).then(() => {
        clearTimeout(timer);
        wake = null;
      });
    }

    function stop() {
      active = false;
      clearTimeout(timer);
      if (wake) wake();
      dropProbe();
      try { video.srcObject = null; } catch (_) {}
      video.remove();
    }

    function finish(result) {
      stop();
      if (o.stop) o.stop(result);
    }

    async function run() {
      while (active) {
        let ready = false;
        try { ready = follow(); } catch (_) {}
        if (!ready) {
          await pause(FRAME_MS);
          continue;
        }
        const Check = global.SosNsfwCheck;
        const r = Check ? await Check.checkFrame(video) : { ok: false, error: true };
        if (!active) return;
        const every = (global.SosNsfwPolicy && global.SosNsfwPolicy.live) || { everyMs: 4000, againMs: 1000 };
        if (r.error) {
          errors += 1;
          if (errors >= MAX_ERRORS) {
            finish(r);
            return;
          }
          await pause(FRAME_MS);
        } else if (r.ok && r.blank && bad && dark < 1) {
          dark += 1;
          errors = 0;
          hide(false);
          await pause(DARK_MS);
        } else if (r.ok) {
          bad = 0;
          dark = 0;
          errors = 0;
          hide(false);
          if (o.clear) o.clear();
          if (active) await pause(every.everyMs);
        } else {
          errors = 0;
          bad += 1;
          hide(true);
          if (bad >= 2) {
            finish(r);
            return;
          }
          await pause(every.againMs);
        }
      }
    }

    run().catch((err) => {
      if (active) finish({ ok: false, error: true, message: String((err && err.message) || err) });
    });
    return {
      stop,
      /** The picture was replaced: look at the new one now, hidden until it is found clean. */
      restart() {
        if (!active) return;
        hide(true);
        if (wake) wake();
      }
    };
  }

  /** One answer about a picture before it goes out. */
  function check(getStream) {
    return new Promise((resolve) => {
      let guard = null;
      const done = (result) => {
        clearTimeout(limit);
        if (guard) guard.stop();
        resolve(result);
      };
      const limit = setTimeout(() => done({ ok: false, error: true }), 45000);
      guard = start({ getStream, clear: () => done({ ok: true }), stop: done });
    });
  }

  global.SosLiveGuard = { start, check };
})(window);
