/**
 * פוסט נעוץ: מנהל הקבוצה בוחר אחד מהפוסטים שלו, וכל מי שנכנס לקבוצה רואה אותו ראשון.
 * הבחירה חתומה במפתח של המנהל הראשי של הקבוצה ותקפה רק בקבוצה שלו. videos.js מסדר את הפיד לפיה.
 */
(function initPinnedPost(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const KIND = 30078;
  const HEX64 = /^[0-9a-f]{64}$/;
  const tag = () => String(App.NETWORK_TAG || '');
  const dTag = () => 'sos-pin:' + tag();
  const cacheKey = () => 'sos_pin_v1:' + tag();
  const admin = () => String((App.adminSourceKeys || [])[0] || '').toLowerCase();

  let current = { at: 0, id: '' };

  function accept(ev) {
    if (!ev || ev.kind !== KIND || !admin() || ev.pubkey !== admin() || ev.created_at <= current.at) return false;
    if (!(ev.tags || []).some((t) => t[0] === 'd' && t[1] === dTag()) || !App.strictVerifyNostrEvent(ev)) return false;
    let post = '';
    try {
      post = String(JSON.parse(ev.content).post || '');
    } catch (_e) {}
    current = { at: ev.created_at, id: HEX64.test(post) ? post : '' };
    try {
      window.localStorage.setItem(cacheKey(), JSON.stringify(ev));
    } catch (_e) {}
    return true;
  }

  const canPin = (post) => !!post && HEX64.test(String(post.id || '')) && !post.groupTag && !post.p2pLive && !!admin() && App.guestMode !== true
    && App.publicKey === admin() && String(post.pubkey || '').toLowerCase() === admin();

  /** `id`: the post, or '' to take the pin off. */
  async function set(id) {
    if (App.publicKey !== admin()) return false;
    const ev = await App.SosCryptoSigner.signP2pFile({
      kind: KIND,
      pubkey: App.publicKey,
      created_at: Math.max(Math.floor(Date.now() / 1000), current.at + 1),
      tags: [['d', dTag()], ['t', 'sos-pin']],
      content: JSON.stringify({ post: id }),
    });
    const sent = await Promise.allSettled([].concat(App.pool.publish(App.relayUrls, ev)));
    if (!sent.some((r) => r.status === 'fulfilled') || !accept(ev)) return false;
    App.refreshFeedOrder?.();
    return true;
  }

  /** The pinned post may be older than the posts that were read. */
  async function show() {
    if (current.id && !App.hasFeedPost(current.id) && !App.deletedEventIds?.has(current.id)) {
      const found = await App.pool.querySync(App.relayUrls, { ids: [current.id] });
      const post = (found || []).find((ev) => ev.id === current.id && ev.kind === 1 && ev.pubkey === admin()
        && (ev.tags || []).some((t) => t[0] === 't' && t[1] === tag()) && App.strictVerifyNostrEvent(ev));
      if (post) await App.showGroupPosts([{ event: post, group: '' }]);
    }
    App.refreshFeedOrder?.();
  }

  async function load() {
    // The address of the community's own server is asked for in the same request.
    const server = App.CommunityServer;
    const found = await App.pool.querySync(App.relayUrls, { kinds: [KIND], authors: [admin()], '#d': server ? [dTag(), server.dTag] : [dTag()], limit: server ? 2 : 1 });
    (found || []).sort((a, b) => b.created_at - a.created_at).forEach((ev) => accept(ev) || (server && server.accept(ev)));
    await show();
  }

  App.PinnedPost = Object.freeze({ id: () => current.id, canPin, set });

  function start(n) {
    if (!(App.pool && App.relayUrls && App.relayUrls.length && App.showGroupPosts && admin())) {
      if (n < 60) setTimeout(() => start(n + 1), 1000);
      return;
    }
    load().catch(() => {});
  }
  try {
    accept(JSON.parse(window.localStorage.getItem(cacheKey()) || 'null'));
  } catch (_e) {}
  setTimeout(() => start(0), 1500);
})(window);
