/**
 * רשימת הקהילות לדפים שאין בהם פיד (דף הבית ודף פתיחת הקהילה): אותו אינדקס חתום של group-directory.js, בחיבור קצר אחד.
 * נטען אחרי nostr.bundle, config.js, group-names.js ו-group-directory.js.
 */
(function initCommunityIndex(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  let asked = null;

  /** Reads the signed index once, then closes the connections. Without an answer: what this browser already knew. */
  function load() {
    if (!asked) {
      asked = (async () => {
        const pool = new window.NostrTools.SimplePool();
        App.pool = pool;
        const ok = await App.GroupDirectory.load(true).catch(() => false);
        App.pool = null;
        setTimeout(() => { try { pool.close(App.relayUrls); } catch (_e) {} }, 500);
        if (!ok) asked = null;
        return ok;
      })();
    }
    return asked;
  }

  window.SosCommunityIndex = Object.freeze({ load, list: () => App.GroupDirectory.groups(), home: () => App.GroupDirectory.HOME });
})(window);
