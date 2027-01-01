/**
 * The Android app while nobody looks at it: brings the next posts to the device before they are asked for, so the feed opens
 * at once, and keeps them there for other users (p2p-video-sharing.js serves them). Works only when the app allows it:
 * on Wi-Fi, with enough battery, and not during a call.
 * In a browser: while the page is open the next posts are brought from other users only, never from a server, so the feed
 * moves between the users and everybody who is connected holds more of it.
 */
(function () {
  const App = window.NostrApp || (window.NostrApp = {});
  const shell = window.SosBackground || window.SosNativeShell;
  const BROWSER = !shell;
  if (shell && typeof shell.mayWorkInBackground !== 'function') return;
  const HIDDEN_PAGE = window.__sosBackgroundPage === true;
  const POSTS = BROWSER ? 30 : 200;
  const MAX_BYTES = (BROWSER ? 500 : 900) * 1024 * 1024;
  const ROOM_BYTES = 700 * 1024 * 1024;
  const LOOK_EVERY_MS = 15 * 60 * 1000;
  const TRY_AGAIN_MS = (BROWSER ? 10 : 60) * 60 * 1000;

  const failedAt = new Map();
  let busy = false;
  let opened = !HIDDEN_PAGE;
  let lookedAt = 0;
  let used = -1;
  let timer = null;

  /** A phone's browser that does not say it is on Wi-Fi is left alone. */
  function freeNetwork() {
    const net = navigator.connection || {};
    if (net.saveData) return false;
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? net.type === 'wifi' : net.type !== 'cellular';
  }

  function allowed() {
    if (BROWSER && (App.feedKeeper.busy() || !App.connectedUsers?.() || !freeNetwork())) return false;
    if (!BROWSER && !HIDDEN_PAGE && document.visibilityState !== 'hidden') return false;
    try {
      if (App.voiceCall?.getState?.()?.currentPeer || App.videoCall?.getState?.()?.currentPeer) return false;
    } catch (_) {}
    if (BROWSER) return true;
    try { return shell.mayWorkInBackground() === true; } catch (_) { return false; }
  }

  function working(on) {
    try { shell?.backgroundWorking?.(on); } catch (_) {}
  }

  async function makeRoom() {
    if (used < 0) used = (await App.listCachedMediaMeta()).reduce((sum, f) => sum + f.size, 0);
    if (used < MAX_BYTES || BROWSER) return used < MAX_BYTES;
    const seen = App.feedKeeper.seenFiles();
    const old = (await App.listCachedMediaMeta()).sort((a, b) => a.timestamp - b.timestamp);
    used = old.reduce((sum, f) => sum + f.size, 0);
    for (const f of old) {
      if (used < ROOM_BYTES) break;
      if (seen.has(f.hash) && await App.deleteCachedMedia(f.hash)) used -= f.size;
    }
    return used < MAX_BYTES;
  }

  async function work() {
    if (busy || !App.feedKeeper || !allowed()) return;
    busy = true;
    working(true);
    let kept = 0;
    let missed = 0;
    try {
      if (!opened) {
        // Only posts of members who are approved are brought, so the community's list comes first.
        App.FirstGroupNetworkAuthority?.start?.();
        const until = Date.now() + 40000;
        while (App.ModerationPolicy?.approvalKnown?.() !== true) {
          if (Date.now() > until) return;
          await new Promise((r) => setTimeout(r, 300));
        }
        await App.feedKeeper.open();
        opened = true;
      }
      if (!BROWSER && Date.now() - lookedAt > LOOK_EVERY_MS) {
        lookedAt = Date.now();
        await App.feedKeeper.refresh();
      }
      const wanted = App.feedKeeper.unseen(POSTS);
      if (BROWSER) {
        const files = wanted.flatMap((p) => App.feedKeeper.missingFiles(p)).filter((f) => Date.now() - (failedAt.get(f.hash) || 0) >= TRY_AGAIN_MS);
        if (!files.length) return;
        await App.feedKeeper.whoHolds(files);
      }
      for (const post of wanted) {
        for (const file of App.feedKeeper.missingFiles(post)) {
          if (!allowed() || !await makeRoom()) return;
          if (Date.now() - (failedAt.get(file.hash) || 0) < TRY_AGAIN_MS) continue;
          working(true);
          const size = await App.feedKeeper.keep(file, BROWSER);
          if (size) {
            used += size;
            kept += 1;
          } else {
            failedAt.set(file.hash, Date.now());
            missed += 1;
            if (!BROWSER) console.log(`[KEEPER] not kept ${String(file.url).slice(0, 60)} ${file.hash.slice(0, 8)}`);
          }
        }
      }
    } catch (err) {
      console.warn('[KEEPER] stopped', err?.message || err);
    } finally {
      const list = App.feedKeeper.unseen(POSTS);
      const ready = list.filter((p) => !App.feedKeeper.missingFiles(p).length).length;
      if (!BROWSER || kept) console.log(`[KEEPER] kept=${kept} missed=${missed} ready=${ready}/${list.length} mb=${Math.round(Math.max(0, used) / 1048576)}`);
      busy = false;
      working(false);
    }
  }

  function next() {
    clearTimeout(timer);
    timer = setTimeout(() => work().finally(next), BROWSER || HIDDEN_PAGE ? 60000 : 30000);
  }

  /** The app calls this when it wakes the phone for a moment. */
  App.backgroundKeeperTick = (lookNow) => {
    if (lookNow === true) lookedAt = 0;
    work().finally(next);
  };

  window.addEventListener('load', () => setTimeout(() => App.backgroundKeeperTick(), HIDDEN_PAGE ? 2000 : 30000));
})();
