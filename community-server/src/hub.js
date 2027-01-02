import { DurableObject } from 'cloudflare:workers';
import { ATTESTATION, CONTROL, MEMBERSHIP, MODERATION, rebuild, removes, verify } from './authority.js';
import { cleanFilter, isHash, isLive, KINDS, matches, MAX_EVENT, MB, MEMBERS_ONLY, now, SHARDS, tag, tags, wellFormed } from './rules.js';
import { Store } from './store.js';
import { Files } from './files.js';
import { readFrom } from './import.js';

const AUTHORITY = [CONTROL, MEMBERSHIP, ATTESTATION];
const HOUR = 3600 * 1000;
const FILE_URL = /https:\/\/[^\s"'<>\\]+\/([0-9a-f]{64})(?:\.[a-z0-9]{2,5})?(?=[\s"'<>?#]|$)/gi;
const MAX_SUBS = 80;
const SAVED_WITH_SOCKET = 15000;

/** Everything that is said in the community passes here. One of these serves the whole community. */
export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.tag = String(env.GROUP_TAG);
    this.store = new Store(ctx.storage.sql);
    this.room = Number(env.HUB_MB || 800) * MB;
    this.store.run('CREATE TABLE IF NOT EXISTS want (hash TEXT PRIMARY KEY, url TEXT NOT NULL, at INTEGER NOT NULL, tries INTEGER NOT NULL) WITHOUT ROWID');
    const nobody = { verified: false, admins: [String(env.ADMIN)], members: [String(env.ADMIN)], blocked: [] };
    const who = this.store.meta('who') || nobody;
    // The admin key of the community was replaced: nobody is approved by the old one any more, and what the new one
    // signed is read again from the public servers. The records and the files that are here stay.
    const newAdmin = !who.admins.includes(String(env.ADMIN));
    if (newAdmin) {
      this.store.setMeta('history', null);
      this.store.setMeta('stale', 1);
      this.store.setMeta('who', nobody);
    }
    this.setWho(newAdmin ? nobody : who);
    this.stale = !!this.store.meta('stale');
    this.rebuiltAt = 0;
    this.loaded = false; // the signed rules are in memory
    this.rates = new Map();
    this.subs = new Map();
    this.messages = 0;
    ctx.getWebSockets().forEach((ws) => this.subs.set(ws, this.savedSubs(ws)));
    ctx.blockConcurrencyWhile(async () => {
      if (newAdmin || await ctx.storage.getAlarm() == null) await ctx.storage.setAlarm(Date.now() + 1000);
    });
  }

  // -------------------------------------------------------------- who is who

  setWho(w) {
    this.who = w;
    this.members = new Set(w.members);
    this.blocked = new Set(w.blocked);
  }
  authority() {
    return AUTHORITY.flatMap((kind) => this.store.run('SELECT ev.json FROM list JOIN ev ON ev.n = list.n WHERE list.k = ?', kind + '|t|' + this.tag).map((r) => JSON.parse(r.json)));
  }
  refresh(force) {
    if (!force && (!this.stale || Date.now() - this.rebuiltAt < 3000)) return;
    this.rebuiltAt = Date.now();
    this.loaded = true;
    const w = rebuild(this.env, this.authority());
    if (JSON.stringify(w) !== JSON.stringify(this.who)) {
      this.setWho(w);
      this.store.setMeta('who', w);
    }
    if (this.stale) this.store.setMeta('stale', null);
    this.stale = false;
    this.store.query({ kinds: [MODERATION], '#t': [this.tag], limit: 500 }).forEach((it) => this.moderate(it.ev));
  }
  isMember(pk) {
    this.refresh(false);
    return this.members.has(pk);
  }
  /** Someone of this community: approved, or signed up and waiting. */
  isKnown(pk) {
    return this.isMember(pk) || this.store.list('0|a|' + pk).items.length > 0;
  }
  refusal(ev) {
    const pk = ev.pubkey;
    if (this.isMember(pk)) return '';
    if (this.blocked.has(pk)) return 'blocked: this account is blocked in the community';
    if (MEMBERS_ONLY.has(ev.kind)) return 'restricted: waiting for the approval of the community admin';
    if (tags(ev, 't').includes(this.tag)) return '';
    if (tags(ev, 'p').slice(0, 20).some((p) => this.isKnown(p)) || this.isKnown(pk)) return '';
    return 'blocked: not a part of this community';
  }

  // -------------------------------------------------------------- one record arrives

  /** Returns [accepted, reason]. */
  take(ev, quiet) {
    if (!wellFormed(ev)) return [false, 'invalid: malformed'];
    if (!KINDS.has(ev.kind)) return [false, 'blocked: this kind is not used here'];
    if (ev.created_at > now() + 900) return [false, 'invalid: the time is in the future'];
    const end = Number(tag(ev, 'expiration')) || 0;
    if (end && end <= now()) return [false, 'invalid: expired'];
    const no = this.refusal(ev);
    if (no) return [false, no];
    const live = isLive(ev.kind);
    if (!live && this.store.byId(ev.id)) return [true, 'duplicate: already here'];
    if (!verify(ev)) return [false, 'invalid: bad signature'];
    if (!live) {
      if (MEMBERS_ONLY.has(ev.kind) && this.wasRemoved(ev)) return [false, 'blocked: removed'];
      if (!this.store.add(ev)) return [true, 'duplicate: a newer one is here'];
    }
    if (!quiet) this.pass(ev);
    if (ev.kind === 5) tags(ev, 'e').forEach((id) => this.erase(id, (t) => t.pubkey === ev.pubkey));
    if (ev.kind === 1) this.wantFiles(ev);
    if (AUTHORITY.includes(ev.kind) && !this.stale) {
      this.stale = true;
      this.store.setMeta('stale', 1);
    }
    if (ev.kind === MODERATION) {
      if (!this.loaded) this.refresh(true);
      this.moderate(ev);
    }
    return [true, ''];
  }
  wasRemoved(ev) {
    return this.store.list('5|e|' + ev.id).items.some((it) => it.ev.pubkey === ev.pubkey) || this.store.list(MODERATION + '|d|' + ev.id).items.some((it) => this.loadedRemoves(it.ev, ev));
  }
  loadedRemoves(mod, ev) {
    if (!this.loaded) this.refresh(true);
    return removes(mod, ev);
  }
  moderate(mod) {
    this.erase(tag(mod, 'd'), (t) => removes(mod, t));
  }
  /** Really removes a record, and the files that were published with it. */
  erase(id, allowed) {
    const it = isHash(id) ? this.store.byId(id) : null;
    if (!it || !allowed(it.ev)) return;
    this.store.remove(it);
    if (it.ev.kind !== 1) return;
    filesOf(it.ev).forEach((f) => {
      this.store.run('DELETE FROM want WHERE hash = ?', f.hash);
      this.ctx.waitUntil(this.shard(f.hash).remove(f.hash).catch(() => {}));
    });
  }

  // -------------------------------------------------------------- files

  shard(hash) { return this.env.FILES.get(this.env.FILES.idFromName('files-' + (parseInt(hash.slice(0, 4), 16) % SHARDS))); }
  /** The files of a new post are copied here by the server itself, from where they were published. */
  wantFiles(ev) {
    const list = filesOf(ev);
    list.forEach((f) => this.store.run('INSERT OR IGNORE INTO want (hash, url, at, tries) VALUES (?, ?, ?, 0)', f.hash, f.url, ev.created_at));
    if (list.length) this.wake(3000);
  }
  async copyFiles() {
    const rows = this.store.run('SELECT hash, url, tries, at FROM want ORDER BY tries, at DESC LIMIT 3');
    await Promise.all(rows.map(async (r) => {
      const res = await this.shard(r.hash).copy(r.hash, r.url, r.at).catch(() => ({ ok: false }));
      if (res.ok || r.tries >= 3 || res.code === 'TOO_LARGE' || res.code === 'WRONG_CONTENT') this.store.run('DELETE FROM want WHERE hash = ?', r.hash);
      else this.store.run('UPDATE want SET tries = tries + 1 WHERE hash = ?', r.hash);
    }));
    const left = this.store.run('SELECT MIN(tries) AS t FROM want')[0].t;
    return left == null ? 0 : left ? 60000 * 5 * left : 1500;
  }
  /** May the signer of this request put this file here? */
  async mayStore(header, hash) {
    let ev = null;
    try { ev = JSON.parse(atob(String(header || '').replace(/^Nostr\s+/i, ''))); } catch (_e) {}
    if (!wellFormed(ev) || ev.kind !== 24242) return { ok: false, status: 401 };
    if (tag(ev, 't') !== 'upload' || (Number(tag(ev, 'expiration')) || 0) <= now() || ev.created_at > now() + 900) return { ok: false, status: 401 };
    if (!tags(ev, 'x').includes(hash)) return { ok: false, status: 401 };
    if (!verify(ev)) return { ok: false, status: 401 };
    return this.isMember(ev.pubkey) ? { ok: true } : { ok: false, status: 403 };
  }

  // -------------------------------------------------------------- connections

  async fetch(request) {
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const open = this.ctx.getWebSockets().length;
    if (open >= 2500 || (ip && this.ctx.getWebSockets(ip).length >= 60)) return new Response('too many connections', { status: 429 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ip ? [ip.slice(0, 200)] : []);
    pair[1].serializeAttachment({ ip, big: '', subs: [] });
    this.subs.set(pair[1], new Map());
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  savedSubs(ws) {
    const a = ws.deserializeAttachment() || {};
    return new Map((a.big && this.store.meta('subs:' + a.big)) || a.subs || []);
  }
  saveSubs(ws) {
    const a = ws.deserializeAttachment() || {};
    const subs = [...this.subs.get(ws)];
    if (JSON.stringify(subs).length < SAVED_WITH_SOCKET) {
      if (a.big) this.store.setMeta('subs:' + a.big, null);
      ws.serializeAttachment({ ip: a.ip, big: '', subs });
    } else {
      const big = a.big || crypto.randomUUID();
      this.store.setMeta('subs:' + big, subs);
      ws.serializeAttachment({ ip: a.ip, big, subs: [] });
    }
  }
  webSocketClose(ws) { this.forget(ws); }
  webSocketError(ws) { this.forget(ws); }
  forget(ws) {
    const a = ws.deserializeAttachment() || {};
    if (a.big) this.store.setMeta('subs:' + a.big, null);
    this.subs.delete(ws);
    try { ws.close(1000); } catch (_e) {}
  }

  /** A burst when the site opens is fine; an endless stream from one address is not. */
  within(ip, what, burst, perSecond) {
    const k = ip + what;
    const t = Date.now();
    const r = this.rates.get(k) || { left: burst, at: t };
    r.left = Math.min(burst, r.left + ((t - r.at) / 1000) * perSecond) - 1;
    r.at = t;
    if (this.rates.size > 5000) this.rates.clear();
    this.rates.set(k, r);
    return r.left >= 0;
  }

  webSocketMessage(ws, data) {
    this.messages += 1;
    const say = (m) => { try { ws.send(JSON.stringify(m)); } catch (_e) {} };
    if (typeof data !== 'string' || data.length > MAX_EVENT) return say(['NOTICE', 'invalid: too large']);
    let m;
    try { m = JSON.parse(data); } catch (_e) { return say(['NOTICE', 'invalid: not JSON']); }
    if (!Array.isArray(m)) return;
    const subs = this.subs.get(ws) || new Map();
    this.subs.set(ws, subs);
    const ip = (ws.deserializeAttachment() || {}).ip || '';
    if (m[0] === 'EVENT') {
      const id = m[1] && typeof m[1].id === 'string' ? m[1].id : '';
      if (!this.within(ip, 'e', 300, 5)) return say(['OK', id, false, 'rate-limited: slow down']);
      const [ok, why] = this.take(m[1]);
      return say(['OK', id, ok, why]);
    }
    const sid = typeof m[1] === 'string' ? m[1].slice(0, 80) : '';
    if (m[0] === 'CLOSE') {
      if (subs.delete(sid)) this.saveSubs(ws);
      return;
    }
    if (m[0] !== 'REQ' || !sid) return;
    if (!this.within(ip, 'q', 1200, 10)) return say(['CLOSED', sid, 'rate-limited: slow down']);
    if (!subs.has(sid) && subs.size >= MAX_SUBS) return say(['CLOSED', sid, 'error: too many open requests']);
    const filters = m.slice(2, 14).map(cleanFilter).filter(Boolean);
    const sent = new Set();
    filters.forEach((f) => this.store.query(f).forEach((it) => {
      if (sent.has(it.n)) return;
      sent.add(it.n);
      try { ws.send('["EVENT",' + JSON.stringify(sid) + ',' + it.json + ']'); } catch (_e) {}
    }));
    say(['EOSE', sid]);
    const had = subs.has(sid);
    if (filters.length) subs.set(sid, filters);
    else subs.delete(sid);
    if (had || filters.length) this.saveSubs(ws);
  }

  pass(ev) {
    const json = JSON.stringify(ev);
    this.subs.forEach((subs, ws) => {
      subs.forEach((filters, sid) => {
        if (!filters.some((f) => matches(ev, f))) return;
        try { ws.send('["EVENT",' + JSON.stringify(sid) + ',' + json + ']'); } catch (_e) { this.subs.delete(ws); }
      });
    });
  }

  // -------------------------------------------------------------- in the background

  async wake(ms) {
    const at = await this.ctx.storage.getAlarm();
    if (at == null || at > Date.now() + ms) await this.ctx.storage.setAlarm(Date.now() + ms);
  }
  async alarm() {
    let next = HOUR;
    try {
      const old = await this.bringHistory();
      const files = old ? 0 : await this.copyFiles();
      if (old || files) next = Math.min(next, old || files);
      if (this.store.removeEnded() === 500) next = Math.min(next, 5000);
      if (this.ctx.storage.sql.databaseSize > this.room && this.store.makeRoom((pk) => this.members.has(pk))) next = Math.min(next, 5000);
      this.refresh(false);
    } catch (e) {
      console.warn('alarm', e && e.message);
      next = 60000;
    }
    await this.ctx.storage.setAlarm(Date.now() + next);
  }

  /** Once, when the server is new: what the community already published, from the public servers, a portion at a time. */
  async bringHistory() {
    const s = this.store.meta('history') || { step: 0, until: 0, got: 0, tries: 0 };
    const relays = String(this.env.RELAYS || '').split(',').filter((u) => /^wss?:\/\//.test(u));
    const parts = [[CONTROL], [ATTESTATION], [MEMBERSHIP], [0], [37377], [MODERATION], [5], [1], [6]].flatMap((kinds) => relays.map((url) => ({ url, kinds })));
    const part = parts[s.step];
    if (!part) {
      if (!s.done) {
        this.store.setMeta('history', Object.assign(s, { done: now() }));
        // Of what was published before, only the newest files are copied.
        this.store.run('DELETE FROM want WHERE hash NOT IN (SELECT hash FROM want ORDER BY at DESC LIMIT 200)');
      }
      return 0;
    }
    const f = { kinds: part.kinds, '#t': [this.tag], limit: 500 };
    if (s.until) f.until = s.until;
    if ((s.silent || []).includes(part.url)) {
      this.store.setMeta('history', Object.assign(s, { step: s.step + 1, until: 0, tries: 0 }));
      return 50;
    }
    const r = await readFrom(part.url, f, 15000);
    if (!r.ok && !r.events.length && (s.fails = (s.fails || 0) + 1) > 2) s.silent = (s.silent || []).concat(part.url);
    if (r.ok) s.fails = 0;
    let fresh = 0;
    r.events.sort((a, b) => a.created_at - b.created_at).forEach((ev) => {
      if (!wellFormed(ev) || ev.kind !== part.kinds[0]) return;
      const [ok, why] = this.take(ev, true);
      if (ok && !why) fresh += 1;
    });
    s.got += fresh;
    const oldest = r.events.reduce((m, ev) => Math.min(m, Number(ev && ev.created_at) || m), Infinity);
    // A whole page inside one second would repeat for ever; step below it.
    const until = oldest === s.until ? oldest - 1 : oldest;
    if (r.ok && r.events.length >= 50 && s.tries < 60) Object.assign(s, { until, tries: s.tries + 1 });
    else Object.assign(s, { step: s.step + 1, until: 0, tries: 0 });
    if (AUTHORITY.includes(part.kinds[0])) this.refresh(true);
    this.store.setMeta('history', s);
    return 300;
  }

  /** For the storage page. */
  async info() {
    const shards = await Promise.all(Array.from({ length: SHARDS }, (_v, i) => this.env.FILES.get(this.env.FILES.idFromName('files-' + i)).stats().catch(() => null)));
    const files = shards.filter(Boolean);
    const history = this.store.meta('history') || {};
    this.refresh(false);
    return {
      sos: 1,
      v: this.env.VERSION,
      tag: this.tag,
      admin: this.env.ADMIN,
      members: this.members.size,
      verified: this.who.verified,
      ready: !!history.done,
      history: history.got || 0,
      online: this.subs.size,
      records: { bytes: this.ctx.storage.sql.databaseSize, room: this.room },
      files: {
        count: files.reduce((s, f) => s + f.files, 0),
        bytes: files.reduce((s, f) => s + f.bytes, 0),
        room: files.reduce((s, f) => s + f.room, 0),
        waiting: this.store.run('SELECT COUNT(*) AS n FROM want')[0].n,
      },
      awake: { messages: this.messages, read: this.store.read, written: this.store.written },
    };
  }
}

function filesOf(ev) {
  const out = new Map();
  for (const m of ev.content.matchAll(FILE_URL)) if (out.size < 12) out.set(m[1].toLowerCase(), m[0]);
  ev.tags.forEach((t) => {
    // A mirror tag: [mirror, the address here, hash, where it was published].
    const text = t[0] === 'mirror' ? String(t[3] || '') : t[0] === 'media' ? t.slice(1).join(' ') : '';
    for (const m of text.matchAll(FILE_URL)) if (out.size < 12 && !out.has(m[1].toLowerCase())) out.set(m[1].toLowerCase(), m[0]);
  });
  return [...out].map(([hash, url]) => ({ hash, url }));
}
export { Files };
