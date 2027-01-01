/**
 * The Android app while nobody looks at it: brings the next posts to the device before they are asked for, so the feed opens
 * at once, and keeps them there for other users (p2p-video-sharing.js serves them). Works only when the app allows it:
 * on Wi-Fi, with enough battery, and not during a call.
 * In a browser, and in the app while it is on the screen (the feed or SO-CALL): the next posts are brought from other
 * users only, never from a server, so the feed moves between the users and everybody who is connected holds more of it.
 */
(function () {
  const App = window.NostrApp || (window.NostrApp = {});
  const shell = window.SosBackground || window.SosNativeShell;
  const HIDDEN_PAGE = window.__sosBackgroundPage === true;
  const MAX_BYTES = (shell ? 900 : 500) * 1024 * 1024;
  const ROOM_BYTES = 700 * 1024 * 1024;
  const LOOK_EVERY_MS = 15 * 60 * 1000;
  const TRY_USERS_MS = 10 * 60 * 1000;
  const TRY_SERVERS_MS = 60 * 60 * 1000;

  const noUser = new Map();   // file -> when no user could give it
  const failedAt = new Map(); // file -> when the servers could not give it either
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

  /** 'all': the app says that the phone is free, servers are asked too. 'users': only from other users. '' : not now. */
  function mode() {
    try {
      if (App.voiceCall?.getState?.()?.currentPeer || App.videoCall?.getState?.()?.currentPeer) return '';
    } catch (_) {}
    if (HIDDEN_PAGE || (shell && document.visibilityState === 'hidden')) {
      try { return shell.mayWorkInBackground() === true ? 'all' : ''; } catch (_) { return ''; }
    }
    return !App.feedKeeper.busy() && App.connectedUsers?.() && freeNetwork() ? 'users' : '';
  }

  function working(on) {
    try { shell?.backgroundWorking?.(on); } catch (_) {}
  }

  async function makeRoom() {
    if (used < 0) used = (await App.listCachedMediaMeta()).reduce((sum, f) => sum + f.size, 0);
    if (used < MAX_BYTES || !shell) return used < MAX_BYTES;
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
    const how = !busy && App.feedKeeper ? mode() : '';
    if (!how) return;
    const usersOnly = how === 'users';
    const posts = usersOnly ? 30 : 200;
    const waiting = (f) => Date.now() - ((usersOnly ? noUser : failedAt).get(f.hash) || 0) < (usersOnly ? TRY_USERS_MS : TRY_SERVERS_MS);
    busy = true;
    if (!usersOnly) working(true);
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
      if (!usersOnly && Date.now() - lookedAt > LOOK_EVERY_MS) {
        lookedAt = Date.now();
        await App.feedKeeper.refresh();
      }
      const wanted = App.feedKeeper.unseen(posts);
      if (usersOnly) {
        const files = wanted.flatMap((p) => App.feedKeeper.missingFiles(p)).filter((f) => !waiting(f));
        if (!files.length) return;
        await App.feedKeeper.whoHolds(files);
      }
      for (const post of wanted) {
        for (const file of App.feedKeeper.missingFiles(post)) {
          if (mode() !== how || !await makeRoom()) return;
          if (waiting(file)) continue;
          if (!usersOnly) working(true);
          const size = await App.feedKeeper.keep(file, usersOnly);
          if (size) {
            used += size;
            kept += 1;
          } else {
            (usersOnly ? noUser : failedAt).set(file.hash, Date.now());
            missed += 1;
            if (!usersOnly) console.log(`[KEEPER] not kept ${String(file.url).slice(0, 60)} ${file.hash.slice(0, 8)}`);
          }
        }
      }
    } catch (err) {
      console.warn('[KEEPER] stopped', err?.message || err);
    } finally {
      const list = App.feedKeeper.unseen(posts);
      const ready = list.filter((p) => !App.feedKeeper.missingFiles(p).length).length;
      if (!usersOnly || kept) console.log(`[KEEPER] kept=${kept} missed=${missed} ready=${ready}/${list.length} mb=${Math.round(Math.max(0, used) / 1048576)}`);
      busy = false;
      if (!usersOnly) working(false);
    }
  }

  function next() {
    clearTimeout(timer);
    timer = setTimeout(() => work().finally(next), 60000);
  }

  /** The app calls this when it wakes the phone for a moment. */
  App.backgroundKeeperTick = (lookNow) => {
    if (lookNow === true) lookedAt = 0;
    work().finally(next);
  };

  window.addEventListener('load', () => setTimeout(() => App.backgroundKeeperTick(), HIDDEN_PAGE ? 2000 : 30000));
})();
