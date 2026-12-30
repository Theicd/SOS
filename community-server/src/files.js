import { DurableObject } from 'cloudflare:workers';
import { MB, now } from './rules.js';

const PIECE = MB;
export const MAX_FILE = 60 * MB;
const TYPES = /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime)|audio\/[a-z0-9.+-]{2,30})$/;
export const typeOf = (v) => { const t = String(v || '').split(';')[0].trim().toLowerCase(); return TYPES.test(t) ? t : 'application/octet-stream'; };

/** Files, cut into pieces. The files of a community are spread over a few of these; when one is full its oldest go. */
export class Files extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.room = Number(env.SHARD_MB || 780) * MB;
    this.run('CREATE TABLE IF NOT EXISTS file (hash TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL, ready INTEGER NOT NULL) WITHOUT ROWID');
    this.run('CREATE TABLE IF NOT EXISTS piece (hash TEXT NOT NULL, i INTEGER NOT NULL, data BLOB NOT NULL, UNIQUE (hash, i))');
    this.busy = new Map();
  }
  run(text, ...args) { return this.sql.exec(text, ...args).toArray(); }

  drop(hash) {
    this.run('DELETE FROM piece WHERE hash = ?', hash);
    this.run('DELETE FROM file WHERE hash = ?', hash);
  }
  stats() {
    const r = this.run('SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes, MIN(at) AS oldest FROM file WHERE ready = 1')[0];
    return { files: r.files, bytes: r.bytes, oldest: r.oldest || 0, room: this.room };
  }
  has(hash) { return this.run('SELECT type, size FROM file WHERE hash = ? AND ready = 1', hash)[0] || null; }
  remove(hash) { this.drop(hash); }

  makeRoom(size) {
    this.run('SELECT hash FROM file WHERE ready = 0').forEach((r) => { if (!this.busy.has(r.hash)) this.drop(r.hash); }); // cut off in the middle
    const rows = this.run('SELECT hash, size FROM file ORDER BY at, hash');
    let used = rows.reduce((s, r) => s + r.size, 0);
    for (const r of rows) {
      if (used + size <= this.room) break;
      if (this.busy.has(r.hash)) continue;
      this.drop(r.hash);
      used -= r.size;
    }
  }

  /** Writes a file while it arrives. It exists only if its content is what its name says. */
  async write(hash, type, size, stream, at) {
    if (this.has(hash)) return { ok: true, already: true };
    if (this.busy.has(hash)) return this.busy.get(hash);
    const job = this.receive(hash, type, size, stream, at || now()).finally(() => this.busy.delete(hash));
    this.busy.set(hash, job);
    return job;
  }
  async receive(hash, type, size, stream, since) {
    if (size > MAX_FILE) return { ok: false, code: 'TOO_LARGE' };
    this.drop(hash);
    this.makeRoom(Math.max(size, MB));
    this.run('INSERT INTO file (hash, type, size, at, ready) VALUES (?, ?, ?, ?, 0)', hash, type, size, since);
    const digest = new crypto.DigestStream('SHA-256');
    const sum = digest.getWriter();
    const reader = stream.getReader();
    let piece = new Uint8Array(PIECE);
    let fill = 0;
    let i = 0;
    let total = 0;
    const flush = () => {
      this.run('INSERT INTO piece (hash, i, data) VALUES (?, ?, ?)', hash, i, piece.slice(0, fill).buffer);
      i += 1;
      fill = 0;
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_FILE) throw new Error('TOO_LARGE');
        await sum.write(value);
        for (let at = 0; at < value.length;) {
          const n = Math.min(PIECE - fill, value.length - at);
          piece.set(value.subarray(at, at + n), fill);
          fill += n;
          at += n;
          if (fill === PIECE) flush();
        }
      }
      if (fill) flush();
      await sum.close();
      const got = Array.from(new Uint8Array(await digest.digest), (b) => b.toString(16).padStart(2, '0')).join('');
      if (got !== hash || !total) throw new Error('WRONG_CONTENT');
      this.run('UPDATE file SET ready = 1, size = ? WHERE hash = ?', total, hash);
      return { ok: true };
    } catch (e) {
      this.drop(hash);
      await reader.cancel().catch(() => {});
      return { ok: false, code: e && /TOO_LARGE|WRONG_CONTENT/.test(e.message) ? e.message : 'CUT' };
    }
  }

  /** Takes a copy from the address the file was published at. */
  async copy(hash, url, at) {
    if (this.has(hash)) return { ok: true, already: true };
    let res;
    try {
      res = await fetch(url, { headers: { Accept: '*/*' }, signal: AbortSignal.timeout(60000) });
    } catch (_e) {
      return { ok: false, code: 'NO_ANSWER' };
    }
    if (!res.ok || !res.body) return { ok: false, code: 'HTTP_' + res.status };
    return this.write(hash, typeOf(res.headers.get('Content-Type')), Number(res.headers.get('Content-Length')) || 0, res.body, at);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const hash = url.pathname.slice(1);
    if (request.method === 'PUT') {
      return Response.json(await this.write(hash, typeOf(request.headers.get('Content-Type')), Number(request.headers.get('Content-Length')) || 0, request.body));
    }
    const f = this.has(hash);
    if (!f) return new Response(null, { status: 404 });
    let from = 0;
    let to = f.size - 1;
    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
    const part = !!m && (m[1] !== '' || m[2] !== '');
    if (part) {
      if (m[1] === '') from = Math.max(0, f.size - Number(m[2]));
      else {
        from = Number(m[1]);
        if (m[2] !== '') to = Math.min(to, Number(m[2]));
      }
      if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + f.size } });
    }
    const headers = { 'Content-Type': f.type, 'Content-Length': String(to - from + 1), 'Accept-Ranges': 'bytes' };
    if (part) headers['Content-Range'] = 'bytes ' + from + '-' + to + '/' + f.size;
    let at = from;
    const body = request.method === 'HEAD' ? null : new ReadableStream({
      type: 'bytes',
      pull: (out) => {
        if (at > to) return out.close();
        const i = Math.floor(at / PIECE);
        const row = this.run('SELECT data FROM piece WHERE hash = ? AND i = ?', hash, i)[0];
        if (!row) return out.error(new Error('gone'));
        const begin = at - i * PIECE;
        const chunk = new Uint8Array(row.data).subarray(begin, Math.min(PIECE, to - i * PIECE + 1));
        at += chunk.length;
        out.enqueue(chunk);
        if (at > to) out.close();
      },
    });
    return new Response(body, { status: part ? 206 : 200, headers });
  }
}
