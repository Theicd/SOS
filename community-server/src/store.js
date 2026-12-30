import { isReplaced, keysOf, matches, now, placeOf, KEEP, KINDS, isLive } from './rules.js';

const LIST = 500; // the newest records of every list stay in memory, so opening the site costs almost no reading
const MEMORY = 30 * 1024 * 1024;
const PAGE = 500;
const DEEP = 6;
/** Which part of a question narrows it the most; the first that appears decides where to look. */
const PATHS = ['#d', '#x', '#h', '#e', '#r', '#p', 'authors', '#t'];
const KEPT_KINDS = [...KINDS].filter((k) => !isLive(k));

/** The records: on disk by list, and the newest of every list that was asked for also in memory. */
export class Store {
  constructor(sql) {
    this.sql = sql;
    this.lists = new Map();
    this.items = new Map();
    this.bytes = 0;
    this.read = 0;
    this.written = 0;
    this.run('CREATE TABLE IF NOT EXISTS ev (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, json TEXT NOT NULL)');
    this.run('CREATE TABLE IF NOT EXISTS list (k TEXT NOT NULL, at INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (k, at, n)) WITHOUT ROWID');
    this.run('CREATE TABLE IF NOT EXISTS ends (at INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (at, n)) WITHOUT ROWID');
    this.run('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID');
  }

  run(text, ...args) {
    const c = this.sql.exec(text, ...args);
    const rows = c.toArray();
    this.read += c.rowsRead;
    this.written += c.rowsWritten;
    return rows;
  }
  meta(k) {
    const r = this.run('SELECT v FROM meta WHERE k = ?', k)[0];
    return r ? JSON.parse(r.v) : null;
  }
  setMeta(k, v) {
    if (v == null) this.run('DELETE FROM meta WHERE k = ?', k);
    else this.run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v));
  }

  item(row) {
    let it = this.items.get(row.n);
    if (!it) {
      const ev = JSON.parse(row.json);
      it = { n: row.n, ev, json: row.json, end: ends(ev) };
      this.items.set(row.n, it);
      this.bytes += row.json.length * 3;
    }
    return it;
  }
  /** Newest first, continuing below one record (or below a time). */
  page(key, at, n, count) {
    return this.run('SELECT ev.n, ev.json FROM list JOIN ev ON ev.n = list.n WHERE list.k = ? AND (list.at, list.n) < (?, ?) ORDER BY list.at DESC, list.n DESC LIMIT ?', key, at, n, count).map((r) => this.item(r));
  }
  list(key) {
    let l = this.lists.get(key);
    if (!l) {
      if (this.bytes > MEMORY || this.lists.size > 20000) {
        this.lists.clear();
        this.items.clear();
        this.bytes = 0;
      }
      const items = this.page(key, 1e12, 0, LIST);
      l = { items, all: items.length < LIST };
      this.lists.set(key, l);
      this.bytes += key.length + 200;
    }
    return l;
  }

  byId(id) {
    const r = this.run('SELECT n, json FROM ev WHERE id = ?', id)[0];
    return r ? this.item(r) : null;
  }

  query(f) {
    const t = now();
    const ok = (it) => (!it.end || it.end > t) && matches(it.ev, f);
    if (f.ids) return f.ids.slice(0, 500).map((id) => this.byId(id)).filter((it) => it && ok(it)).slice(0, f.limit);
    const path = PATHS.find((p) => f[p]);
    if (!path || !f.limit) return [];
    const name = path === 'authors' ? 'a' : path[1];
    const out = new Map();
    let left = 3000;
    for (const kind of f.kinds || KEPT_KINDS) {
      if (isLive(kind)) continue;
      for (const value of f[path]) {
        if (!(left -= 1)) break;
        const key = kind + '|' + name + '|' + value;
        const l = this.list(key);
        let got = 0;
        const take = (it) => { if (got < f.limit && ok(it)) { got += 1; out.set(it.n, it); } };
        l.items.forEach(take);
        // Older than what is in memory: read on from the disk, a few pages at most.
        let last = l.items[l.items.length - 1];
        for (let i = 0; !l.all && last && i < DEEP && got < f.limit && (!f.since || f.since <= last.ev.created_at); i += 1) {
          const skip = f.until && f.until < last.ev.created_at;
          const older = this.page(key, skip ? f.until + 1 : last.ev.created_at, skip ? 0 : last.n, Math.min(PAGE, f.limit - got + 20));
          older.forEach(take);
          if (!older.length) break;
          last = older[older.length - 1];
        }
      }
    }
    return [...out.values()].sort((a, b) => b.ev.created_at - a.ev.created_at || (a.ev.id < b.ev.id ? -1 : 1)).slice(0, f.limit);
  }

  /** The records that this one takes the place of; null when a newer one is already here. */
  older(ev) {
    if (!isReplaced(ev.kind)) return [];
    const same = this.page(placeOf(ev), 1e12, 0, 5);
    return same.some((it) => it.ev.created_at > ev.created_at || (it.ev.created_at === ev.created_at && it.ev.id < ev.id)) ? null : same;
  }

  add(ev) {
    const old = this.older(ev);
    if (!old) return false;
    old.forEach((it) => this.remove(it));
    const json = JSON.stringify({ id: ev.id, pubkey: ev.pubkey, created_at: ev.created_at, kind: ev.kind, tags: ev.tags, content: ev.content, sig: ev.sig });
    const n = this.run('INSERT INTO ev (id, json) VALUES (?, ?) RETURNING n', ev.id, json)[0].n;
    const it = this.item({ n, json });
    keysOf(ev).forEach((k) => {
      this.run('INSERT INTO list (k, at, n) VALUES (?, ?, ?)', k, ev.created_at, n);
      const l = this.lists.get(k);
      if (!l) return;
      let i = l.items.findIndex((x) => x.ev.created_at <= ev.created_at);
      if (i < 0) i = l.items.length;
      if (i === l.items.length && !l.all) return; // older than what is in memory; it stays on the disk
      l.items.splice(i, 0, it);
      if (l.items.length > LIST) {
        l.items.pop();
        l.all = false;
      }
    });
    if (it.end) this.run('INSERT INTO ends (at, n) VALUES (?, ?)', it.end, n);
    return true;
  }

  remove(it) {
    keysOf(it.ev).forEach((k) => {
      this.run('DELETE FROM list WHERE k = ? AND at = ? AND n = ?', k, it.ev.created_at, it.n);
      const l = this.lists.get(k);
      const i = l ? l.items.indexOf(it) : -1;
      if (i >= 0) l.items.splice(i, 1);
      else if (l) this.lists.delete(k);
    });
    if (it.end) this.run('DELETE FROM ends WHERE at = ? AND n = ?', it.end, it.n);
    this.run('DELETE FROM ev WHERE n = ?', it.n);
    if (this.items.delete(it.n)) this.bytes -= it.json.length * 3;
  }

  /** Records that said when they end. */
  removeEnded() {
    const rows = this.run('SELECT ev.n, ev.json FROM ends JOIN ev ON ev.n = ends.n WHERE ends.at <= ? ORDER BY ends.at LIMIT 500', now());
    rows.forEach((r) => this.remove(this.item(r)));
    return rows.length;
  }

  /** Makes room: first what outsiders left, then the oldest of what does not hold the community together. */
  makeRoom(isMember) {
    for (const mayGo of [(ev) => !isMember(ev.pubkey) && (ev.kind < 39001 || ev.kind > 39004), (ev) => !KEEP.has(ev.kind)]) {
      let after = 0;
      let gone = 0;
      for (let i = 0; i < 20 && gone < 2000; i += 1) {
        const rows = this.run('SELECT n, json FROM ev WHERE n > ? ORDER BY n LIMIT 500', after);
        if (!rows.length) break;
        after = rows[rows.length - 1].n;
        rows.forEach((r) => {
          if (!mayGo(JSON.parse(r.json))) return;
          this.remove(this.item(r));
          gone += 1;
        });
      }
      if (gone) return gone;
    }
    return 0;
  }
}

function ends(ev) {
  const t = ev.tags.find((x) => x[0] === 'expiration');
  const at = t ? Number(t[1]) : 0;
  return Number.isInteger(at) && at > 0 ? at : 0;
}
