/* Feed privacy: group posts, comments, live chat text, and Blossom media.
   The relay and Blossom store ciphertext. Members open it with the seal key
   already wrapped to their existing SOS key. SO-CALL chat crypto is not used
   as a transport and is not modified here. */
(function initFeedSeal(root) {
  const App = root.NostrApp || (root.NostrApp = {});
  const PREFIX = 'enc.feed.v1.';
  const SEAL_TAG = 'sos-feed-seal';
  const STORE = 'sos.feedSeal.v1';
  const REGISTRY_KIND = 37377;

  const keys = new Map();
  let currentId = '';
  let readyPromise = null;
  let registryReady = false;
  const knownAuthors = new Set();

  function network() {
    return (typeof App.NETWORK_TAG === 'string' && App.NETWORK_TAG.trim()) || 'israel-network';
  }

  function norm(pk) {
    const s = String(pk || '').trim().toLowerCase();
    return /^[0-9a-f]{64}$/.test(s) ? s : '';
  }

  function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function b64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  function tagValue(event, name) {
    const tags = event && event.tags;
    if (!Array.isArray(tags)) return '';
    for (let i = 0; i < tags.length; i += 1) {
      const t = tags[i];
      if (Array.isArray(t) && t[0] === name && t[1]) return String(t[1]);
    }
    return '';
  }

  function hasTag(event, name, value) {
    const tags = event && event.tags;
    if (!Array.isArray(tags)) return false;
    for (let i = 0; i < tags.length; i += 1) {
      const t = tags[i];
      if (Array.isArray(t) && t[0] === name && t[1] === value) return true;
    }
    return false;
  }

  function isCarrier(event) {
    return !!(event && event.kind === 1 && hasTag(event, 't', SEAL_TAG));
  }

  function isSealed(content) {
    return typeof content === 'string' && content.indexOf(PREFIX) === 0;
  }

  function loadStore() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(STORE);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const bag = parsed && parsed.keys;
      if (!bag || typeof bag !== 'object') return;
      Object.keys(bag).forEach((id) => {
        if (typeof bag[id] === 'string' && bag[id]) keys.set(id, bag[id]);
      });
      if (parsed.current && keys.has(parsed.current)) currentId = parsed.current;
    } catch (_) {}
  }

  function saveStore() {
    try {
      const bag = {};
      keys.forEach((v, id) => { bag[id] = v; });
      root.localStorage.setItem(STORE, JSON.stringify({ keys: bag, current: currentId }));
    } catch (_) {}
  }

  async function sha16(raw) {
    const dig = await crypto.subtle.digest('SHA-256', raw);
    const bytes = new Uint8Array(dig).slice(0, 8);
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function importAes(b64) {
    const raw = b64ToBytes(b64);
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  async function remember(b64, prefer) {
    const raw = b64ToBytes(b64);
    if (raw.length !== 32) return '';
    const id = await sha16(raw);
    keys.set(id, bytesToB64(raw));
    if (!currentId || prefer) currentId = id;
    saveStore();
    return id;
  }

  async function aesEncrypt(b64, plainBytes) {
    const key = await importAes(b64);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes));
    const out = new Uint8Array(iv.length + ct.length);
    out.set(iv, 0);
    out.set(ct, iv.length);
    return out;
  }

  async function aesDecrypt(b64, packed) {
    const key = await importAes(b64);
    const iv = packed.slice(0, 12);
    const ct = packed.slice(12);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
  }

  function signer() {
    return App.SosCryptoSigner || null;
  }

  async function wrapKey(b64, recipient) {
    const s = signer();
    if (!s || typeof s.fileKeyWrap !== 'function') return '';
    const ct = await Promise.resolve(s.fileKeyWrap(b64, recipient));
    return typeof ct === 'string' ? ct : '';
  }

  async function unwrapKey(ct, sender) {
    const s = signer();
    if (!s || typeof s.fileKeyUnwrap !== 'function') return '';
    const plain = await Promise.resolve(s.fileKeyUnwrap(ct, sender));
    return typeof plain === 'string' ? plain : '';
  }

  async function listRegistered() {
    const out = new Set();
    const me = norm(App.publicKey);
    if (me) {
      out.add(me);
      knownAuthors.add(me);
    }
    if (!App.pool || typeof App.pool.list !== 'function' || !Array.isArray(App.relayUrls)) {
      return Array.from(out);
    }
    let evs = [];
    let listed = false;
    try {
      evs = await App.pool.list(App.relayUrls, [{ kinds: [REGISTRY_KIND], '#t': ['email-registry'], limit: 300 }]);
      listed = true;
    } catch (_) {
      evs = [];
    }
    (evs || []).forEach((ev) => {
      if (!ev || ev.kind !== REGISTRY_KIND) return;
      const tags = (ev.tags || []).filter((t) => Array.isArray(t) && t[0] === 't').map((t) => t[1]);
      if (tags.indexOf('email-registry') === -1 || tags.indexOf(network()) === -1) return;
      if (typeof App.strictVerifyNostrEvent === 'function' && App.strictVerifyNostrEvent(ev) !== true) return;
      const pk = norm(ev.pubkey);
      if (pk) {
        out.add(pk);
        knownAuthors.add(pk);
      }
    });
    if (listed && out.size > 1) registryReady = true;
    return Array.from(out);
  }

  async function publishCarrierChunk(id, b64, recipients) {
    const s = signer();
    if (!s || typeof s.signFeedEvent !== 'function' || !App.pool) return;
    const tags = [['t', SEAL_TAG], ['t', network()], ['d', id]];
    for (let i = 0; i < recipients.length; i += 1) {
      try {
        const ct = await wrapKey(b64, recipients[i]);
        if (ct) tags.push(['w', recipients[i], ct]);
      } catch (_) {}
    }
    if (tags.length < 4) return;
    const draft = {
      kind: 1,
      pubkey: App.publicKey,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: '',
    };
    try {
      const event = await Promise.resolve(s.signFeedEvent(draft));
      await App.pool.publish(App.relayUrls, event);
    } catch (err) {
      try { console.warn('[feed-seal] carrier publish failed', err); } catch (_) {}
    }
  }

  async function publishCarrier(id, b64, recipients) {
    const list = Array.isArray(recipients) ? recipients.filter(Boolean) : [];
    const size = 30;
    for (let start = 0; start < list.length; start += size) {
      await publishCarrierChunk(id, b64, list.slice(start, start + size));
    }
  }

  async function ingestCarrier(event) {
    if (!isCarrier(event)) return;
    const id = tagValue(event, 'd');
    const me = norm(App.publicKey);
    if (!id || !me) return;
    const tags = event.tags || [];
    for (let i = 0; i < tags.length; i += 1) {
      const t = tags[i];
      if (!Array.isArray(t) || t[0] !== 'w' || norm(t[1]) !== me || !t[2]) continue;
      try {
        const b64 = await unwrapKey(t[2], event.pubkey);
        if (b64) {
          await remember(b64, !currentId);
          flushPendingComments();
        }
      } catch (_) {}
    }
  }

  async function pullCarriers() {
    if (!App.pool || typeof App.pool.list !== 'function' || !Array.isArray(App.relayUrls)) return;
    let evs = [];
    try {
      evs = await App.pool.list(App.relayUrls, [{ kinds: [1], '#t': [SEAL_TAG], limit: 40 }]);
    } catch (_) {
      evs = [];
    }
    const list = (evs || []).slice().sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
    for (let i = 0; i < list.length; i += 1) {
      await ingestCarrier(list[i]);
    }
  }

  async function ensureKey() {
    loadStore();
    await pullCarriers();
    if (currentId && keys.has(currentId)) {
      if (!ensureKey.announced && norm(App.publicKey)) {
        ensureKey.announced = true;
        const id = currentId;
        const b64 = keys.get(id);
        listRegistered().then((recipients) => publishCarrier(id, b64, recipients)).catch(() => {});
      }
      return currentId;
    }
    const s = signer();
    if (!s || typeof s.fileKeyWrap !== 'function' || !norm(App.publicKey)) return '';
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const b64 = bytesToB64(raw);
    const id = await remember(b64, true);
    listRegistered().then((recipients) => publishCarrier(id, keys.get(id), recipients)).catch(() => {});
    return id;
  }

  function ready() {
    if (!readyPromise) {
      readyPromise = ensureKey().catch(() => '');
    }
    return readyPromise;
  }

  async function sealJson(obj) {
    const id = currentId || await ensureKey();
    const b64 = id && keys.get(id);
    if (!b64) return '';
    const packed = await aesEncrypt(b64, new TextEncoder().encode(JSON.stringify(obj)));
    return PREFIX + id + '.' + bytesToB64(packed);
  }

  function sealKeyId(content) {
    if (!isSealed(content)) return '';
    const rest = content.slice(PREFIX.length);
    const dot = rest.indexOf('.');
    return dot > 0 ? rest.slice(0, dot) : '';
  }

  const pendingComments = new Map();
  let pullingKey = false;
  let flushingComments = false;

  async function pullCarrierFor(keyId) {
    if (!keyId || keys.has(keyId) || pullingKey) return;
    if (!App.pool || typeof App.pool.list !== 'function' || !Array.isArray(App.relayUrls)) return;
    pullingKey = true;
    let evs = [];
    try {
      evs = await App.pool.list(App.relayUrls, [{ kinds: [1], '#t': [SEAL_TAG], '#d': [keyId], limit: 8 }]);
    } catch (_) {
      evs = [];
    }
    const list = evs || [];
    for (let i = 0; i < list.length; i += 1) {
      await ingestCarrier(list[i]);
    }
    pullingKey = false;
  }

  function holdComment(event, parentId) {
    if (!event || !event.id || !parentId || !isSealed(event.content)) return;
    pendingComments.set(event.id, { event, parentId });
    if (keys.has(sealKeyId(event.content))) flushPendingComments();
  }

  async function flushPendingComments() {
    if (flushingComments || !pendingComments.size) return;
    flushingComments = true;
    const batch = Array.from(pendingComments.values());
    for (let i = 0; i < batch.length; i += 1) {
      const item = batch[i];
      const opened = await openJson(item.event.content);
      if (!opened || !opened.body) continue;
      pendingComments.delete(item.event.id);
      const text = typeof opened.body.text === 'string' ? opened.body.text : '';
      const view = Object.assign({}, item.event, { content: text });
      if (typeof App.registerComment === 'function') {
        try { await App.registerComment(view, item.parentId, { opened: true }); } catch (_) {}
      }
    }
    flushingComments = false;
  }

  async function openJson(content) {
    if (!isSealed(content)) return null;
    const rest = content.slice(PREFIX.length);
    const dot = rest.indexOf('.');
    if (dot < 1) return null;
    const id = rest.slice(0, dot);
    const b64 = keys.get(id);
    if (!b64) return null;
    try {
      const packed = b64ToBytes(rest.slice(dot + 1));
      const plain = await aesDecrypt(b64, packed);
      return { id, body: JSON.parse(new TextDecoder().decode(plain)) };
    } catch (_) {
      return null;
    }
  }

  async function sealText(text, kind) {
    const sealed = await sealJson({ v: 1, kind: kind || 'text', text: String(text || '') });
    return sealed || '';
  }

  async function sealPost(payload) {
    const media = payload && payload.media;
    let mime = (media && media.mimeType) || '';
    if (!mime && media && media.type === 'image') mime = 'image/webp';
    if (!mime && media && media.type === 'video') mime = 'video/mp4';
    if (!mime) mime = 'application/octet-stream';
    const urls = [];
    if (media && typeof media.url === 'string') urls.push(media.url);
    if (media && Array.isArray(media.album)) {
      media.album.forEach((u) => { if (typeof u === 'string') urls.push(u); });
    }
    const files = [];
    const seen = new Set();
    urls.forEach((url) => {
      if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
      seen.add(url);
      files.push({ url, mime });
    });
    return sealJson({
      v: 1,
      kind: 'post',
      text: String((payload && payload.text) || ''),
      files,
      sealedMedia: false,
    });
  }

  async function sealUploadBlob(blob) {
    const id = currentId || await ensureKey();
    const b64 = id && keys.get(id);
    if (!b64 || !blob) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const packed = await aesEncrypt(b64, bytes);
    return new Blob([packed], { type: 'application/octet-stream' });
  }

  async function materializeUrl(url, keyId, mime) {
    const b64 = keyId && keys.get(keyId);
    if (!url || !/^https?:\/\//i.test(url) || !b64) return '';
    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) return '';
      const packed = new Uint8Array(await res.arrayBuffer());
      if (packed.length < 13) return '';
      const plain = await aesDecrypt(b64, packed);
      return URL.createObjectURL(new Blob([plain], { type: mime || 'application/octet-stream' }));
    } catch (_) {
      return '';
    }
  }

  async function displayFromBody(body, keyId) {
    const text = body && typeof body.text === 'string' ? body.text : '';
    const tags = [];
    if (body && body.sealedMedia !== true && Array.isArray(body.files)) {
      let content = text;
      body.files.forEach((file) => {
        const url = file && file.url;
        if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
        content += (content ? '\n' : '') + url;
        tags.push(['media', (file && file.mime) || 'application/octet-stream', url]);
      });
      return { content, tags };
    }
    if (!body || !body.sealedMedia || !Array.isArray(body.files)) return { content: text, tags };
    let content = text;
    for (let i = 0; i < body.files.length; i += 1) {
      const file = body.files[i];
      const opened = await materializeUrl(file && file.url, keyId, file && file.mime);
      if (!opened) continue;
      const mime = (file && file.mime) || 'application/octet-stream';
      tags.push(['media', mime, opened]);
      if (mime.indexOf('video/') === 0) content += (content ? '\n' : '') + opened;
    }
    return { content, tags };
  }

  async function admitAuthor(pubkey) {
    const pk = norm(pubkey);
    if (!pk) return false;
    if (pk === norm(App.publicKey)) return true;
    if (!registryReady) return true;
    return knownAuthors.has(pk);
  }

  async function presentComment(event) {
    if (!event || isCarrier(event)) return null;
    if (!hasTag(event, 't', network())) return null;
    if (!(await admitAuthor(event.pubkey))) return null;
    if (!isSealed(event.content)) return event;
    let opened = await openJson(event.content);
    if (!opened) {
      await pullCarrierFor(sealKeyId(event.content));
      opened = await openJson(event.content);
    }
    if (!opened || !opened.body) return null;
    const text = typeof opened.body.text === 'string' ? opened.body.text : '';
    return Object.assign({}, event, { content: text });
  }

  async function presentPost(event) {
    if (!event) return null;
    if (isCarrier(event)) {
      await ingestCarrier(event);
      return null;
    }
    if (!isSealed(event.content)) return event;
    const opened = await openJson(event.content);
    if (!opened || !opened.body) return null;
    const shown = await displayFromBody(opened.body, opened.id);
    let tags = Array.isArray(event.tags) ? event.tags : [];
    if (shown.tags.length) {
      tags = tags.filter((t) => !Array.isArray(t) || t[0] !== 'media').concat(shown.tags);
    }
    return Object.assign({}, event, { content: shown.content, tags });
  }

  async function recheckComments() {
    if (!(App.commentsByParent instanceof Map)) return;
    const parents = [];
    const maps = [];
    App.commentsByParent.forEach((map, parentId) => {
      if (map instanceof Map) maps.push([parentId, map]);
    });
    for (let i = 0; i < maps.length; i += 1) {
      const parentId = maps[i][0];
      const map = maps[i][1];
      const ids = Array.from(map.keys());
      for (let j = 0; j < ids.length; j += 1) {
        const c = map.get(ids[j]);
        const drop = !c || !hasTag(c, 't', network()) || isSealed(c.content) || !(await admitAuthor(c.pubkey));
        if (drop) {
          map.delete(ids[j]);
          parents.push(parentId);
        }
      }
    }
    parents.forEach((id) => {
      if (typeof App.updateCommentsForParent === 'function') App.updateCommentsForParent(id);
    });
  }

  App.feedSeal = {
    ready,
    isCarrier,
    isSealed,
    ingestCarrier,
    sealText,
    sealPost,
    sealUploadBlob,
    presentComment,
    holdComment,
    presentPost,
    admitAuthor,
    recheckComments,
  };
})(typeof window !== 'undefined' ? window : self);
