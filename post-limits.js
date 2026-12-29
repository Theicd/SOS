/**
 * עד 3 פוסטים ביממה וחצי שעה לפחות בין פוסט לפוסט, ועד 3 שיתופים ביממה. לכולם, גם למנהלים.
 * פוסט שנמחק עדיין נספר. שיתוף של פוסט שלי נספר, אבל לא מעלה אותו בפיד (feed.js).
 *
 * check() עונה מיד לפי מה שידוע כאן; ensure() שואל גם את הרשת, כי אפשר לפרסם מכמה מכשירים.
 * overLimit() הוא הצד של הצופים: מה שמעבר למותר לא מוצג אצל אף אחד, גם אם האתר של המפרסם שונה.
 */
(function initPostLimits(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const MAX = 3;
  const DAY = 24 * 60 * 60;
  const GAP = 30 * 60;
  const SEEN_SINCE = 1798761600; // 2027-01-01 00:00 UTC: until then some of the sites still run the version without limits
  const FRESH_MS = 60 * 1000;
  const nowSec = () => Math.floor(Date.now() / 1000);
  const hasTag = (ev, name, value) => (ev.tags || []).some((t) => Array.isArray(t) && t[0] === name && (value === undefined || t[1] === value));

  /** 'post', 'share' or '' for anything that is not limited (comments, keys, the games' own announcements). */
  function typeOf(ev) {
    if (!ev || !Array.isArray(ev.tags)) return '';
    if (ev.kind === 6) return 'share';
    return ev.kind === 1 && !hasTag(ev, 'e') && !hasTag(ev, 't', 'sos-feed-seal') && !hasTag(ev, 't', 'game-embed') ? 'post' : '';
  }

  // ---------------------------------------------------------------- mine

  const keyOf = () => 'sos_post_times_v1:' + App.publicKey;
  let mine = { key: '', rows: new Map(), askedAt: 0 }; // event id -> { type, at }

  function rows() {
    if (mine.key !== keyOf()) {
      mine = { key: keyOf(), rows: new Map(), askedAt: 0 };
      try {
        JSON.parse(window.localStorage.getItem(mine.key) || '[]').forEach((r) => mine.rows.set(r[0], { type: r[1], at: r[2] }));
      } catch (_e) {}
    }
    return mine.rows;
  }

  function note(ev) {
    const type = typeOf(ev);
    if (!type || ev.pubkey !== App.publicKey || rows().has(ev.id)) return;
    rows().set(ev.id, { type, at: ev.created_at });
    try {
      const recent = Array.from(rows()).filter((r) => r[1].at > nowSec() - 2 * DAY);
      window.localStorage.setItem(mine.key, JSON.stringify(recent.map(([id, r]) => [id, r.type, r.at])));
    } catch (_e) {}
  }

  const clock = (sec) => {
    const d = new Date(sec * 1000);
    const time = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    return (d.toDateString() === new Date().toDateString() ? 'היום בשעה ' : 'מחר בשעה ') + time;
  };

  function check(type) {
    const now = nowSec();
    const times = Array.from(rows().values()).filter((r) => r.type === type && r.at > now - DAY).map((r) => r.at).sort((a, b) => a - b);
    const full = times.length >= MAX ? times[times.length - MAX] + DAY : 0;
    const gap = type === 'post' && times.length ? times[times.length - 1] + GAP : 0;
    const at = Math.max(full, gap);
    if (at <= now) return { ok: true };
    const verb = type === 'post' ? 'לפרסם' : 'לשתף';
    return {
      ok: false,
      at,
      title: full >= gap ? 'הגעת ל-' + MAX + (type === 'post' ? ' פוסטים' : ' שיתופים') + ' ביממה' : 'חצי שעה בין פוסט לפוסט',
      text: 'אפשר ' + verb + ' שוב ' + clock(Math.ceil(at / 60) * 60) + '.',
    };
  }

  async function ensure(type) {
    const here = check(type);
    if (!here.ok || !App.publicKey || !App.pool || typeof App.pool.querySync !== 'function') return here;
    if (Date.now() - mine.askedAt > FRESH_MS) {
      const askedAt = Date.now();
      const found = await Promise.race([
        Promise.resolve(App.pool.querySync(App.relayUrls, { kinds: [1, 6], authors: [App.publicKey], since: nowSec() - DAY })).catch(() => null),
        new Promise((r) => setTimeout(() => r(null), 5000)),
      ]);
      if (found) {
        rows();
        mine.askedAt = askedAt;
        found.forEach(note);
      }
    }
    return check(type);
  }

  function tell(result) {
    App.ApprovalGate.prompt(result.text, 'post_create', result.title);
  }

  /** true when it is allowed; otherwise explains until when and returns false. */
  async function requireRoom(type) {
    const r = await ensure(type);
    if (!r.ok) tell(r);
    return r.ok;
  }

  /** Called for everything this device publishes (approval-gate.js). Returns the refusal, or null. */
  function refuse(ev) {
    const type = typeOf(ev);
    if (!type || ev.pubkey !== App.publicKey || rows().has(ev.id)) return null;
    const r = check(type);
    if (r.ok) note(ev);
    return r.ok ? null : r;
  }

  // ---------------------------------------------------------------- everyone else's

  /** The posts that are beyond the limit of their author. `posts`: [{ id, pubkey, createdAt }]. */
  function overLimit(posts) {
    const byAuthor = new Map();
    posts.forEach((p) => {
      if (!p || !p.pubkey || !(p.createdAt >= SEEN_SINCE)) return;
      if (!byAuthor.has(p.pubkey)) byAuthor.set(p.pubkey, []);
      byAuthor.get(p.pubkey).push(p);
    });
    const over = new Set();
    byAuthor.forEach((list) => {
      const counted = [];
      list.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)).forEach((p) => {
        const last = counted[counted.length - 1];
        const third = counted[counted.length - MAX];
        // A minute of room for the difference between clicking and publishing.
        if ((last && p.createdAt - last < GAP - 60) || (third && p.createdAt - third < DAY - 60)) over.add(p.id);
        else counted.push(p.createdAt);
      });
    });
    return over;
  }

  const shares = new Map(); // sharer -> Map(share id -> time)
  /** Whether a share is one of the first three of that person in a day; the others are counted but do not raise the post. */
  function shareCounts(ev) {
    if (!shares.has(ev.pubkey)) shares.set(ev.pubkey, new Map());
    const list = shares.get(ev.pubkey);
    list.set(ev.id, ev.created_at);
    if (ev.created_at < SEEN_SINCE) return true;
    let before = 0;
    list.forEach((at, id) => { if (id !== ev.id && at <= ev.created_at && at > ev.created_at - DAY) before += 1; });
    return before < MAX;
  }

  App.PostLimits = Object.freeze({ check, ensure, tell, require: requireRoom, refuse, overLimit, shareCounts });
})(window);
