/** The records SOS sends. Anything else is not for this server. */
export const KINDS = new Set([0, 1, 5, 6, 7, 1050, 1051, 1054, 1059, 25051, 25055, 25056, 25060, 30078, 33051, 33052, 33201, 33202, 33203, 33211, 37377, 39001, 39002, 39003, 39004, 39010, 40001, 40010]);
/** What keeps the community itself: never removed to make room. */
export const KEEP = new Set([0, 30078, 37377, 39001, 39002, 39003, 39004]);
/** Only an approved member may add these. */
export const MEMBERS_ONLY = new Set([1, 6]);
/** Tags the site searches by. */
const SEARCHED = new Set(['t', 'p', 'e', 'd', 'h', 'r', 'x']);

export const MB = 1024 * 1024;
export const MAX_EVENT = 256 * 1024;
export const SHARDS = 5;
export const isHash = (v) => /^[0-9a-f]{64}$/.test(String(v || ''));
export const now = () => Math.floor(Date.now() / 1000);

export const isLive = (k) => k >= 20000 && k < 30000; // passed on, never kept
export const isReplaced = (k) => k === 0 || k === 3 || (k >= 10000 && k < 20000) || (k >= 30000 && k < 40000);
export const tag = (ev, name) => { const t = ev.tags.find((x) => x[0] === name); return t ? String(t[1] || '') : ''; };
export const tags = (ev, name) => ev.tags.filter((x) => x[0] === name).map((x) => String(x[1] || ''));
export const slot = (ev) => (ev.kind >= 30000 && ev.kind < 40000 ? tag(ev, 'd') : '');

export function wellFormed(ev) {
  return !!ev && typeof ev === 'object' && isHash(ev.id) && isHash(ev.pubkey) && /^[0-9a-f]{128}$/.test(ev.sig || '') &&
    Number.isInteger(ev.kind) && Number.isInteger(ev.created_at) && typeof ev.content === 'string' &&
    Array.isArray(ev.tags) && ev.tags.length <= 400 && ev.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === 'string')) && slot(ev).length <= 200;
}

/** A record of this kind has one place, and a newer one takes it. */
export const placeOf = (ev) => ev.kind + '|=|' + ev.pubkey + ':' + slot(ev);

/** The lists one record belongs to: its author's, its place, and one for each tag. */
export function keysOf(ev) {
  // A sealed message is signed by a key made for it alone; nobody searches by that.
  const out = new Set(ev.kind === 1059 ? [] : [ev.kind + '|a|' + ev.pubkey]);
  if (isReplaced(ev.kind)) out.add(placeOf(ev));
  ev.tags.forEach((t) => {
    if (SEARCHED.has(t[0]) && t[1] && t[1].length <= 200 && out.size < 24) out.add(ev.kind + '|' + t[0] + '|' + t[1]);
  });
  return [...out];
}

export function matches(ev, f) {
  if (f.ids && !f.ids.includes(ev.id)) return false;
  if (f.kinds && !f.kinds.includes(ev.kind)) return false;
  if (f.authors && !f.authors.includes(ev.pubkey)) return false;
  if (f.since && ev.created_at < f.since) return false;
  if (f.until && ev.created_at > f.until) return false;
  for (const k in f) {
    if (k[0] === '#' && !ev.tags.some((t) => t[0] === k[1] && f[k].includes(t[1]))) return false;
  }
  if (f.search && !ev.content.toLowerCase().includes(f.search)) return false;
  return true;
}

/** A filter as this server understands it, or null when it asks for nothing we could have. */
export function cleanFilter(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const f = {};
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 1000) : []);
  if (raw.ids) f.ids = strings(raw.ids).filter(isHash);
  if (raw.authors) f.authors = strings(raw.authors).filter(isHash);
  if (raw.kinds) f.kinds = (Array.isArray(raw.kinds) ? raw.kinds : []).filter((k) => KINDS.has(k));
  for (const k of Object.keys(raw)) if (/^#[a-zA-Z]$/.test(k)) f[k] = strings(raw[k]);
  for (const k in f) if (!f[k].length) return null;
  if (Number.isFinite(raw.since)) f.since = Math.floor(raw.since);
  if (Number.isFinite(raw.until)) f.until = Math.floor(raw.until);
  if (typeof raw.search === 'string' && raw.search.trim()) f.search = raw.search.trim().toLowerCase().slice(0, 100);
  f.limit = Number.isFinite(raw.limit) ? Math.max(0, Math.min(500, Math.floor(raw.limit))) : 500;
  return f;
}
