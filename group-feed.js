/**
 * הפוסטים של הקבוצות האחרות: קורא אותם, בודק שהקבוצה שלהם אישרה את מי שפרסם, ומעביר ל-videos.js.
 *
 * הפיד של הקבוצה עצמה נטען כרגיל ולא תלוי בקובץ הזה. קבוצה שיצאה מהאינדקס, מחבר שלא אושר בקבוצה שלו או נחסם בה,
 * ופוסט שהמחבר או מנהל הקבוצה מחקו, לא מוצגים. מה שלא ניתן לבדוק לא מוצג.
 */
(function initGroupFeed(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const CACHE_KEY = 'sos_group_feed_v1';
  const KIND = { POST: 1, DELETE: 5, SHARE: 6, CONTROL: 39001, REMOVE: 39002, MEMBER: 39003 };
  const SHARES_SEC = 3 * 24 * 60 * 60;
  const HEX64 = /^[0-9a-f]{64}$/;
  const TAGS_PER_FILTER = 100;
  const IDS_PER_FILTER = 100;
  const MEMBERS_PER_FILTER = 60;
  const GROUPS_PER_FILTER = 60;
  const FILTERS_PER_REQUEST = 8;
  const FIRST_POSTS = 200;
  const OLDER_POSTS = 100;
  const MAX_ROUNDS = 4;
  const REFRESH_MS = 10 * 60 * 1000;
  const WHOLE_READ_MS = 24 * 60 * 60 * 1000;
  const LATE_SEC = 15 * 60;
  const MAX_WAITING = 300;
  const MAX_SAVED = 1500;

  const GD = () => App.GroupDirectory;
  const nowSec = () => Math.floor(Date.now() / 1000);
  const lower = (v) => String(v || '').toLowerCase();
  const chunks = (list, n) => {
    const out = [];
    for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
    return out;
  };

  // ---------------------------------------------------------------- the groups

  let open = null; // networkTag -> entry of every other group in the index
  function groups() {
    if (!open) open = new Map(GD() ? GD().groups().slice(1).filter((g) => HEX64.test(String(g.admin || ''))).map((g) => [g.networkTag, g]) : []);
    return open;
  }

  const tagsOf = (ev) => ((ev && ev.tags) || []).filter((t) => Array.isArray(t) && t[0] === 't').map((t) => String(t[1] || ''));
  const isReply = (ev) => (ev.tags || []).some((t) => Array.isArray(t) && t[0] === 'e');

  /** The other group an event belongs to, or '' (this group, or a group that is not in the index). */
  function groupOf(ev) {
    const tags = tagsOf(ev);
    if (!tags.length || tags.indexOf(App.NETWORK_TAG) !== -1) return '';
    return tags.find((t) => groups().has(t)) || '';
  }
  const groupName = (tag) => (groups().get(tag) || {}).name || '';

  // ---------------------------------------------------------------- whom each group approved

  const controls = new Map(); // networkTag -> { at, state }
  const members = new Map(); // networkTag|pubkey -> { at, status }
  const reads = { at: 0, wholeAt: 0, tags: [] };
  const keyOf = (tag, pk) => tag + '|' + pk;

  /** Same rules as at the author's own group. Not known = not shown. */
  function allowed(pubkey, tag, createdAt) {
    const pk = lower(pubkey);
    const c = groups().has(tag) && controls.get(tag);
    if (!c || c.state.rootAdminPubkey !== groups().get(tag).admin) return false;
    if (pk === c.state.rootAdminPubkey) return true;
    const m = members.get(keyOf(tag, pk));
    if (!m || m.status === 'BLOCKED' || (c.state.blockedPubkeys || []).indexOf(pk) !== -1) return false;
    if (Number(createdAt) < App.APPROVAL_SINCE || Number(createdAt) <= (m.until || 0)) return true;
    return m.status === 'ACTIVE' || ((c.state.capabilities || {})[pk] || []).length > 0;
  }

  function save() {
    try {
      const state = ({ groupId, controlEpoch, membershipEpoch, rootAdminPubkey, capabilities, blockedPubkeys }) =>
        ({ groupId, controlEpoch, membershipEpoch, rootAdminPubkey, capabilities, blockedPubkeys, verified: true });
      window.localStorage.setItem(CACHE_KEY, JSON.stringify({
        reads,
        controls: Array.from(controls, ([tag, c]) => [tag, { at: c.at, state: state(c.state) }]),
        members: Array.from(members).slice(-MAX_SAVED),
      }));
    } catch (_e) {}
  }
  try {
    const saved = JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null');
    if (saved) {
      Object.assign(reads, saved.reads);
      (saved.controls || []).forEach(([tag, c]) => { if (c && c.state && c.state.groupId === tag) controls.set(tag, c); });
      (saved.members || []).forEach(([key, m]) => { if (m && m.status) members.set(key, m); });
    }
  } catch (_e) {}

  /** Every filter is sent; the answers of all the asked relays together. `ok` is false when nobody could be asked. */
  async function ask(filters, onlyOne) {
    const ready = App.connectedRelays(App.relayUrls);
    const relays = onlyOne && ready.length ? [ready[turn++ % ready.length]] : App.relayUrls;
    const found = new Map();
    for (const part of chunks(filters, FILTERS_PER_REQUEST)) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 9000);
        App.pool.subscribeManyEose(relays, part, {
          maxWait: 7000,
          onevent: (ev) => { if (ev && ev.id) found.set(ev.id, ev); },
          onclose: () => { clearTimeout(timer); resolve(); },
        });
      });
    }
    return { ok: App.connectedRelays(relays).length > 0, events: Array.from(found.values()) };
  }
  let turn = 0;

  /** Reads what is missing or old about these authors. `wanted`: networkTag -> Set of public keys. */
  async function learn(wanted) {
    const old = Date.now() - REFRESH_MS;
    const need = [];
    wanted.forEach((pks, tag) => {
      if (!groups().has(tag)) return;
      const admin = groups().get(tag).admin;
      const c = controls.get(tag);
      const list = Array.from(pks).map(lower).filter((pk) => pk !== admin && !((members.get(keyOf(tag, pk)) || {}).at > old));
      const staleControl = !c || c.at < old || c.state.rootAdminPubkey !== admin;
      if (staleControl || list.length) need.push({ tag, admin, list });
    });
    if (!need.length) return;
    // First the main admin's own decisions, which say who else may decide.
    // Many groups in one filter; a group that was crowded out of the answer is asked for by itself.
    const newestOf = (part, each) => ({ kinds: [KIND.CONTROL], authors: part.map((n) => n.admin), '#t': part.map((n) => n.tag), limit: part.length * each });
    const first = await ask(chunks(need, GROUPS_PER_FILTER).map((part) => newestOf(part, 4)));
    const missed = need.filter((n) => !first.events.some((ev) => ev.pubkey === n.admin && tagsOf(ev).indexOf(n.tag) !== -1));
    if (missed.length && missed.length < need.length) first.events.push(...(await ask(missed.map((n) => newestOf([n], 2)))).events);
    const GCS = App.GroupControlState;
    const MS = App.MembershipState;
    const filters = [];
    const people = [];
    need.forEach((n) => {
      n.control = first.events.filter((ev) => tagsOf(ev).indexOf(n.tag) !== -1);
      n.state = GCS.readOtherGroup(n.control, n.tag, n.admin) || (first.ok ? null : (controls.get(n.tag) || {}).state);
      if (!n.state) return;
      const helpers = Object.keys(n.state.capabilities || {});
      if (helpers.length) filters.push({ kinds: [KIND.CONTROL], authors: helpers, '#t': [n.tag], limit: 40 });
      n.list.forEach((pk) => people.push({ pk, tag: n.tag, by: [n.admin].concat(helpers) }));
    });
    const all = (list) => Array.from(new Set(list));
    chunks(people, MEMBERS_PER_FILTER).forEach((part) =>
      filters.push({ kinds: [KIND.MEMBER], authors: all([].concat(...part.map((x) => x.by))), '#t': all(part.map((x) => x.tag)), '#p': all(part.map((x) => x.pk)) }));
    const second = filters.length ? await ask(filters) : { ok: first.ok, events: [] };
    if (!first.ok || !second.ok) return;
    const at = Date.now();
    need.forEach((n) => {
      if (!n.state) return;
      const mine = second.events.filter((ev) => tagsOf(ev).indexOf(n.tag) !== -1);
      const state = GCS.readOtherGroup(n.control.concat(mine.filter((ev) => ev.kind === KIND.CONTROL)), n.tag, n.admin) || n.state;
      controls.set(n.tag, { at, state });
      const kept = new Map();
      const found = MS.readOtherGroup(mine.filter((ev) => ev.kind === KIND.MEMBER), state, kept);
      n.list.forEach((pk) => {
        members.delete(keyOf(n.tag, pk));
        members.set(keyOf(n.tag, pk), Object.assign({ at, status: found.get(pk) || 'UNKNOWN' }, kept.has(pk) ? { until: kept.get(pk) } : {}));
      });
    });
    save();
  }

  // ---------------------------------------------------------------- posts

  const waiting = new Map(); // posts whose author is not approved (yet)
  const removals = new Map(); // post id -> removals signed by admins of its group

  const has = (id) => App.hasFeedPost(id) || (App.deletedEventIds instanceof Set && App.deletedEventIds.has(id));
  function isPost(ev) {
    return ev.kind === KIND.POST && !isReply(ev) && !!groupOf(ev) && ev.created_at < nowSec() + 600 && tagsOf(ev).indexOf('game-embed') === -1;
  }

  function wantedOf(list) {
    const wanted = new Map();
    list.forEach(({ pubkey, tag }) => {
      if (!wanted.has(tag)) wanted.set(tag, new Set());
      wanted.get(tag).add(lower(pubkey));
    });
    return wanted;
  }

  function takeRemoval(ev) {
    // A deletion of something that was not read yet is asked for again together with the post.
    if (ev.kind === KIND.DELETE) return ev.tags.some((t) => t[0] === 'e' && App.eventAuthorById.has(t[1])) && App.registerDeletion(ev);
    if (tagsOf(ev).indexOf(App.NETWORK_TAG) !== -1) return App.registerModeration(ev); // hidden in this group only
    const target = (ev.tags.find((t) => t[0] === 'e') || [])[1];
    if (!target) return false;
    if (!removals.has(target)) removals.set(target, new Map());
    removals.get(target).set(ev.id, ev);
    return applyRemovals(target);
  }

  /** Only admins of the group in which the post was published remove it everywhere. */
  function applyRemovals(id) {
    const post = waiting.get(id) || (App.postsById && App.postsById.get(id));
    const c = post && controls.get(groupOf(post));
    if (!c || !removals.has(id)) return false;
    return Array.from(removals.get(id).values()).some((ev) => tagsOf(ev).indexOf(c.state.groupId) !== -1 && App.registerModeration(ev, c.state));
  }

  async function takePosts(events) {
    const fresh = events.filter((ev) => isPost(ev) && !waiting.has(ev.id) && !has(ev.id) && App.strictVerifyNostrEvent(ev));
    fresh.forEach((ev) => {
      waiting.set(ev.id, ev);
      App.eventAuthorById.set(ev.id, lower(ev.pubkey)); // a deletion counts only from the author
    });
    if (fresh.length) {
      const [gone] = await Promise.all([
        ask(chunks(fresh.map((ev) => ev.id), IDS_PER_FILTER).map((ids) => ({ kinds: [KIND.DELETE, KIND.REMOVE], '#e': ids }))),
        learn(wantedOf(fresh.map((ev) => ({ pubkey: ev.pubkey, tag: groupOf(ev) })))),
      ]);
      gone.events.forEach(takeRemoval);
    }
    await release();
  }

  // ---------------------------------------------------------------- shares

  /** Calls `then` once the group of the event's author is known to approve him; otherwise never. */
  async function whenApproved(ev, then) {
    const tag = groupOf(ev);
    if (!tag) return;
    await learnSoon([{ pubkey: ev.pubkey, tag }]);
    if (!allowed(ev.pubkey, tag, ev.created_at)) return;
    then();
    App.refreshFeedOrder();
  }

  let soon = null;
  /** Many small questions of the same moment are asked together. */
  function learnSoon(list) {
    if (!soon) {
      const batch = { list: [] };
      batch.done = new Promise((r) => setTimeout(r, 400)).then(() => {
        soon = null;
        return learn(wantedOf(batch.list)).catch(() => {});
      });
      soon = batch;
    }
    soon.list.push(...list);
    return soon.done;
  }

  /** A shared post goes up in all the groups; one that was not read yet is brought. */
  async function takeShares(events) {
    const missing = new Set();
    events.forEach((ev) => {
      if (!App.strictVerifyNostrEvent(ev)) return;
      const id = (ev.tags.find((t) => t[0] === 'e') || [])[1];
      if (!HEX64.test(String(id))) return;
      if (App.registerShare(ev)) App.refreshFeedOrder();
      if (!has(id) && !waiting.has(id)) missing.add(id);
    });
    if (!missing.size) return;
    const found = await ask(chunks(Array.from(missing), IDS_PER_FILTER).map((ids) => ({ kinds: [KIND.POST], ids })));
    await takePosts(found.events);
  }

  /** Shows the waiting posts whose author is approved. */
  async function release() {
    const ready = [];
    waiting.forEach((ev, id) => {
      applyRemovals(id);
      const tag = groupOf(ev);
      if (!tag || has(id)) waiting.delete(id);
      else if (allowed(ev.pubkey, tag, ev.created_at)) {
        waiting.delete(id);
        ready.push({ event: ev, group: tag });
      }
    });
    Array.from(waiting.keys()).slice(0, Math.max(0, waiting.size - MAX_WAITING)).forEach((id) => waiting.delete(id));
    if (ready.length) await App.showGroupPosts(ready);
  }

  const postFilters = (tags, extra) => chunks(tags, TAGS_PER_FILTER).map((part) => Object.assign({ kinds: [KIND.POST], '#t': part }, extra));

  /** Reads back from `until` until there are enough posts (comments come in the same answer) or there is nothing older. */
  async function readBack(tags, limit, until) {
    let posts = 0;
    let from = until;
    for (let i = 0; i < MAX_ROUNDS; i += 1) {
      const r = await ask(postFilters(tags, from ? { limit, until: from } : { limit }));
      if (!r.ok) return false;
      const got = r.events.filter((ev) => !from || ev.created_at <= from);
      posts += got.filter(isPost).length;
      await takePosts(got);
      const last = got.reduce((min, ev) => Math.min(min, ev.created_at), from || Infinity);
      if (got.length < limit / 2 || last === from) { oldest = 0; return true; }
      from = last;
      oldest = from;
      if (posts >= limit / 2) return true;
    }
    return true;
  }
  let oldest = 0; // where the next older posts start; 0 = everything was read

  function sharesSince(since) {
    return chunks([App.NETWORK_TAG].concat(Array.from(groups().keys())), TAGS_PER_FILTER).map((part) => ({ kinds: [KIND.SHARE], '#t': part, since, limit: 200 }));
  }

  let running = null;
  function refresh() {
    if (!running) running = doRefresh().catch((err) => console.warn('[GROUP-FEED] refresh failed', err)).then(() => { running = null; });
    return running;
  }

  let removalsAsked = false;
  /** Saved posts of other groups: what was removed while this device was away. Once in a visit. */
  async function askRemovalsOfShown() {
    if (removalsAsked) return;
    const shown = App.groupPostsShown();
    if (!shown.length) return;
    const r = await ask(chunks(shown.map((v) => v.id), IDS_PER_FILTER).map((ids) => ({ kinds: [KIND.DELETE, KIND.REMOVE], '#e': ids })));
    if (!r.ok) return;
    removalsAsked = true;
    shown.forEach((v) => { if (!App.eventAuthorById.has(v.id)) App.eventAuthorById.set(v.id, lower(v.pubkey)); });
    // The removal is checked against the signed post, which the saved feed does not keep.
    const ids = shown.map((v) => v.id);
    const missing = r.events.filter((ev) => ev.kind === KIND.REMOVE).map((ev) => (ev.tags.find((t) => t[0] === 'e') || [])[1])
      .filter((id, i, all) => ids.indexOf(id) !== -1 && all.indexOf(id) === i && App.postsById && !App.postsById.has(id));
    if (missing.length) {
      (await ask(chunks(missing, IDS_PER_FILTER).map((part) => ({ kinds: [KIND.POST], ids: part })))).events
        .forEach((ev) => { if (App.strictVerifyNostrEvent(ev)) App.postsById.set(ev.id, ev); });
    }
    r.events.filter((ev) => App.strictVerifyNostrEvent(ev)).forEach(takeRemoval);
  }

  async function doRefresh() {
    await Promise.race([GD().load(), new Promise((r) => setTimeout(r, 5000))]);
    open = null;
    const tags = Array.from(groups().keys());
    if (tags.length) {
      const startedAt = Date.now();
      const shown = App.groupPostsShown();
      const again = shown.length > 0 && Date.now() - reads.wholeAt < WHOLE_READ_MS;
      const known = again ? tags.filter((t) => reads.tags.indexOf(t) !== -1) : [];
      const isNew = tags.filter((t) => known.indexOf(t) === -1);
      let ok = true;
      if (known.length) {
        const since = Math.floor(reads.at / 1000) - LATE_SEC;
        const r = await ask(chunks(known, TAGS_PER_FILTER).map((part) => ({ kinds: [KIND.POST, KIND.DELETE, KIND.REMOVE], '#t': part, since })), live !== null);
        ok = r.ok;
        r.events.filter((ev) => ev.kind !== KIND.POST).forEach(takeRemoval);
        await takePosts(r.events.filter((ev) => ev.kind === KIND.POST));
        if (!oldest && live === null) oldest = shown.reduce((min, v) => Math.min(min, v.createdAt), Infinity);
      }
      if (isNew.length) {
        ok = (await readBack(isNew, FIRST_POSTS)) && ok;
        if (ok && !known.length) reads.wholeAt = startedAt;
      }
      const shared = await ask(sharesSince(live ? Math.floor(reads.at / 1000) - LATE_SEC : nowSec() - SHARES_SEC), true);
      await takeShares(shared.events);
      // Whoever was blocked or lost the approval since then leaves the feed.
      await learn(wantedOf(App.groupPostsShown().concat(Array.from(waiting.values(), (ev) => ({ pubkey: ev.pubkey, tag: groupOf(ev) }))).filter((x) => x.tag)));
      await askRemovalsOfShown();
      await release();
      if (ok) {
        reads.at = startedAt;
        reads.tags = tags;
        save();
      }
    }
    listen(tags);
    App.recheckFeedPosts();
  }

  let olderRunning = false;
  /** The viewer is near the end of the feed. */
  async function loadOlder() {
    if (olderRunning || !oldest || running) return;
    olderRunning = true;
    try {
      await readBack(Array.from(groups().keys()), OLDER_POSTS, oldest);
    } catch (_e) {} finally {
      olderRunning = false;
    }
  }

  // ---------------------------------------------------------------- as it happens

  let live = null;
  let queue = [];
  let queueTimer = 0;

  function listen(tags) {
    if (live && live.key === tags.join() && App.relaysServe(live.filters, App.relayUrls)) return;
    if (live) {
      try { live.sub.close(); } catch (_e) {}
      live = null;
    }
    if (!tags.length) return;
    const kinds = Object.values(KIND).filter((k) => k !== KIND.SHARE);
    const filters = chunks(tags, TAGS_PER_FILTER).map((part) => ({ kinds, '#t': part, since: nowSec() - 5 })).concat(sharesSince(nowSec() - 5));
    live = { key: tags.join(), filters, sub: App.pool.subscribeMany(App.relayUrls, filters, { onevent: hear }) };
  }

  function hear(ev) {
    if (!ev || !ev.id) return;
    queue.push(ev);
    if (!queueTimer) queueTimer = setTimeout(flush, 700);
  }

  async function flush() {
    const events = queue;
    queue = [];
    try {
      let decided = false;
      events.forEach((ev) => {
        const tag = groupOf(ev);
        if (!tag) return;
        if (ev.kind === KIND.DELETE || ev.kind === KIND.REMOVE) takeRemoval(ev);
        else if (ev.kind === KIND.CONTROL && controls.has(tag)) {
          controls.get(tag).at = 0;
          decided = true;
        } else if (ev.kind === KIND.MEMBER) {
          const m = members.get(keyOf(tag, lower((ev.tags.find((t) => t[0] === 'p') || [])[1])));
          if (m) {
            m.at = 0;
            decided = true;
          }
        }
      });
      if (decided) {
        await learn(wantedOf(App.groupPostsShown().concat(Array.from(waiting.values(), (ev) => ({ pubkey: ev.pubkey, tag: groupOf(ev) }))).filter((x) => x.tag)));
        App.recheckFeedPosts();
      }
      await takePosts(events.filter((ev) => ev.kind === KIND.POST));
      await takeShares(events.filter((ev) => ev.kind === KIND.SHARE));
    } catch (err) {
      console.warn('[GROUP-FEED] live update failed', err);
    }
    queueTimer = queue.length ? setTimeout(flush, 700) : 0;
  }

  // ---------------------------------------------------------------- comments: only how many

  const comments = new Map(); // post id -> Map(comment id -> { pubkey, tag, createdAt })
  let countTimer = 0;
  const countSoon = new Set();

  /** True when the comment was written in another group: its text is not shown here, it is only counted. */
  function countComment(ev, parentId) {
    if (!ev || !ev.id || ev.kind !== KIND.POST || !GD() || !GD().isForeignEvent(ev)) return false;
    const tag = groupOf(ev);
    if (!tag || (App.commentsByParent.get(parentId) || new Map()).has(ev.id)) return true;
    if (!comments.has(parentId)) comments.set(parentId, new Map());
    if (comments.get(parentId).has(ev.id)) return true;
    App.eventAuthorById.set(ev.id, lower(ev.pubkey));
    comments.get(parentId).set(ev.id, { pubkey: lower(ev.pubkey), tag, createdAt: ev.created_at });
    countSoon.add(parentId);
    if (!countTimer) {
      countTimer = setTimeout(async () => {
        countTimer = 0;
        const posts = Array.from(countSoon);
        countSoon.clear();
        const all = posts.reduce((out, id) => out.concat(Array.from(comments.get(id).values())), []);
        await learn(wantedOf(all)).catch(() => {});
        posts.forEach((id) => App.refreshCommentCount(id));
      }, 800);
    }
    return true;
  }

  function commentCount(postId) {
    let n = 0;
    (comments.get(postId) || new Map()).forEach((c, id) => {
      if (!App.deletedEventIds?.has(id) && allowed(c.pubkey, c.tag, c.createdAt)) n += 1;
    });
    return n;
  }

  App.GroupFeed = Object.freeze({ groupOf, groupName, allowed, whenApproved, countComment, commentCount, loadOlder, refresh });

  window.addEventListener('sos-group-index-changed', () => { open = null; refresh(); });

  function start(n) {
    const cold = window.SosCallColdBoot;
    const ready = App.pool && App.relayUrls && App.relayUrls.length && App.showGroupPosts && App.eventAuthorById instanceof Map
      && App.GroupControlState && App.MembershipState && !(cold && cold.isActive && cold.isActive());
    if (!ready) {
      if (n < 600) setTimeout(() => start(n + 1), 1000);
      return;
    }
    refresh();
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
    let seenAt = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - seenAt > 60000) refresh();
      seenAt = Date.now();
    });
  }
  setTimeout(() => start(0), 1500);
})(window);
