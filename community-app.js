/**
 * The Android app of a community: the SOS package with the community's name, logo and address, signed with the community's
 * own key. Everything happens in the browser of whoever opens or updates the community; nothing is sent anywhere from here.
 */
(function (window) {
  'use strict';

  const ICONS = { 'mdpi-v4': 48, 'hdpi-v4': 72, 'xhdpi-v4': 96, 'xxhdpi-v4': 144, 'xxxhdpi-v4': 192 };
  const BASE_PACKAGE = 'com.sos010.app';
  const BASE_HOST = 'sos010.com';
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const u8 = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  function join(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  const le32 = (n) => { const b = new Uint8Array(4); view(b).setUint32(0, n, true); return b; };
  const withLength = (...parts) => { const body = join(parts); return join([le32(body.length), body]); };
  const sha256 = async (b) => u8(await crypto.subtle.digest('SHA-256', b));
  const toB64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  // ---------------------------------------------------------------- zip

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i += 1) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  function readZip(file) {
    const v = view(file);
    let end = file.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end -= 1;
    if (end < 0) throw new Error('not a package');
    const entries = [];
    let at = v.getUint32(end + 16, true);
    for (let i = 0; i < v.getUint16(end + 10, true); i += 1) {
      if (v.getUint32(at, true) !== 0x02014b50) throw new Error('bad package');
      const nameLen = v.getUint16(at + 28, true);
      const local = v.getUint32(at + 42, true);
      const size = v.getUint32(at + 20, true);
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      entries.push({
        name: dec.decode(file.subarray(at + 46, at + 46 + nameLen)),
        flags: v.getUint16(at + 8, true) & ~8,
        method: v.getUint16(at + 10, true),
        crc: v.getUint32(at + 16, true),
        size: v.getUint32(at + 24, true),
        data: file.subarray(start, start + size),
      });
      at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return entries;
  }

  async function inflate(e) {
    if (e.method === 0) return e.data;
    return u8(await new Response(new Blob([e.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  const stored = (name, data) => ({ name, flags: 0, method: 0, crc: crc32(data), size: data.length, data });

  /** The files one after another (what is not compressed starts on an even place, as Android asks) and the list of them. */
  function writeZip(entries) {
    const body = [];
    const list = [];
    let at = 0;
    for (const e of entries) {
      const name = enc.encode(e.name);
      const step = e.method !== 0 ? 1 : e.name.endsWith('.so') ? 16384 : 4;
      const extra = new Uint8Array((step - ((at + 30 + name.length) % step)) % step);
      const head = new Uint8Array(30);
      const h = view(head);
      const common = (d, o) => {
        d.setUint16(o, 20, true); d.setUint16(o + 2, e.flags, true); d.setUint16(o + 4, e.method, true);
        d.setUint16(o + 6, 0, true); d.setUint16(o + 8, 0x21, true); d.setUint32(o + 10, e.crc, true);
        d.setUint32(o + 14, e.data.length, true); d.setUint32(o + 18, e.size, true); d.setUint16(o + 22, name.length, true);
      };
      h.setUint32(0, 0x04034b50, true); common(h, 4); h.setUint16(28, extra.length, true);
      const row = new Uint8Array(46);
      const r = view(row);
      r.setUint32(0, 0x02014b50, true); r.setUint16(4, 20, true); common(r, 6); r.setUint32(42, at, true);
      body.push(head, name, extra, e.data);
      list.push(row, name);
      at += 30 + name.length + extra.length + e.data.length;
    }
    const directory = join(list);
    const tail = new Uint8Array(22);
    const t = view(tail);
    t.setUint32(0, 0x06054b50, true); t.setUint16(8, entries.length, true); t.setUint16(10, entries.length, true);
    t.setUint32(12, directory.length, true);
    return { body: join(body), directory, tail };
  }

  // ---------------------------------------------------------------- the manifest (Android's binary XML)

  function brandManifest(file, pkg, host, label) {
    const v = view(file);
    const pool = 8;
    if (v.getUint16(0, true) !== 3 || v.getUint16(pool, true) !== 1) throw new Error('manifest');
    const poolSize = v.getUint32(pool + 4, true);
    const count = v.getUint32(pool + 8, true);
    if (v.getUint32(pool + 12, true) !== 0 || v.getUint32(pool + 16, true) & 0x100) throw new Error('manifest text');
    const textAt = pool + v.getUint32(pool + 20, true);
    const utf16 = new TextDecoder('utf-16le');
    const texts = [];
    for (let i = 0; i < count; i += 1) {
      const at = textAt + v.getUint32(pool + 28 + i * 4, true);
      const len = v.getUint16(at, true);
      if (len & 0x8000) throw new Error('manifest text');
      texts.push(utf16.decode(file.subarray(at + 2, at + 2 + len * 2)));
    }
    // Names of classes stay as they are; only what must be different for every app on the phone is changed.
    const own = ['.fileprovider', '.androidx-startup', '.firebaseinitprovider', '.mlkitinitprovider', '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'];
    let renamed = 0;
    let hosts = 0;
    for (let i = 0; i < count; i += 1) {
      if (texts[i] === BASE_PACKAGE || own.some((s) => texts[i] === BASE_PACKAGE + s)) { texts[i] = pkg + texts[i].slice(BASE_PACKAGE.length); renamed += 1; }
      else if (texts[i] === BASE_HOST) { texts[i] = host; hosts += 1; }
    }
    if (renamed !== own.length + 1 || hosts !== 1) throw new Error('manifest names');
    const labelText = texts.push(label) - 1;

    const rest = file.slice(pool + poolSize);
    const r = view(rest);
    let app = 0;
    for (let at = 0; at < rest.length; at += r.getUint32(at + 4, true)) {
      if (r.getUint16(at, true) !== 0x0102) continue;
      const first = at + 16 + r.getUint16(at + 24, true);
      const step = r.getUint16(at + 26, true);
      for (let i = 0; i < r.getUint16(at + 28, true); i += 1) {
        const a = first + i * step;
        if (texts[r.getUint32(a + 4, true)] !== 'label' || rest[a + 15] !== 1) continue;
        const ref = r.getUint32(a + 16, true);
        if (!app && texts[r.getUint32(at + 20, true)] === 'application') app = ref;
        if (ref !== app || !app) continue;
        r.setUint32(a + 8, labelText, true);
        rest[a + 15] = 3;
        r.setUint32(a + 16, labelText, true);
      }
    }
    if (!app) throw new Error('manifest label');

    const offsets = new Uint8Array(texts.length * 4);
    const body = [];
    let size = 0;
    texts.forEach((t, i) => {
      view(offsets).setUint32(i * 4, size, true);
      const b = new Uint8Array(4 + t.length * 2);
      const d = view(b);
      d.setUint16(0, t.length, true);
      for (let c = 0; c < t.length; c += 1) d.setUint16(2 + c * 2, t.charCodeAt(c), true);
      body.push(b);
      size += b.length;
    });
    body.push(new Uint8Array((4 - (size % 4)) % 4));
    const head = file.slice(pool, pool + 28);
    const textBody = join(body);
    view(head).setUint32(4, 28 + offsets.length + textBody.length, true);
    view(head).setUint32(8, texts.length, true);
    view(head).setUint32(20, 28 + offsets.length, true);
    const out = join([file.slice(0, 8), head, offsets, textBody, rest]);
    view(out).setUint32(4, out.length, true);
    return out;
  }

  // ---------------------------------------------------------------- pictures

  function picture(src) {
    return new Promise((done, fail) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => fail(new Error('logo'));
      img.src = src;
    });
  }
  async function png(img, letter, size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    if (img) {
      const k = size / Math.max(img.naturalWidth, img.naturalHeight);
      const w = img.naturalWidth * k;
      const h = img.naturalHeight * k;
      x.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    } else {
      x.fillStyle = '#2d88ff';
      x.fillRect(0, 0, size, size);
      x.fillStyle = '#fff';
      x.font = '700 ' + Math.round(size * 0.55) + 'px Rubik,Assistant,Arial,sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(letter, size / 2, size * 0.53);
    }
    const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
    return u8(await blob.arrayBuffer());
  }

  // ---------------------------------------------------------------- the key and the signature (APK Signature Scheme v2)

  const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const RSA_SHA256 = 0x0103;

  function der(tag, ...parts) {
    const body = join(parts);
    const n = body.length;
    const len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
    return join([Uint8Array.from([tag, ...len]), body]);
  }
  const SHA256_RSA = der(0x30, Uint8Array.from([0x06, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 1, 0x0b, 5, 0]));

  /** A key that belongs to one community. Only a package signed with the same key can update its app. */
  async function makeKey(tag) {
    const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: Uint8Array.from([1, 0, 1]) }, true, ['sign', 'verify']);
    const spki = u8(await crypto.subtle.exportKey('spki', pair.publicKey));
    const name = der(0x30, der(0x31, der(0x30, Uint8Array.from([0x06, 3, 0x55, 4, 3]), der(0x0c, enc.encode(tag)))));
    const serial = crypto.getRandomValues(new Uint8Array(8));
    serial[0] = (serial[0] & 0x3f) | 0x40;
    const when = (t) => der(0x18, enc.encode(t));
    const info = der(0x30, der(0x02, serial), SHA256_RSA, name, der(0x30, when('20260101000000Z'), when('20760101000000Z')), name, spki);
    const sign = u8(await crypto.subtle.sign(RSA, pair.privateKey, info));
    const cert = der(0x30, info, SHA256_RSA, der(0x03, Uint8Array.of(0), sign));
    return { v: 1, tag, key: toB64(u8(await crypto.subtle.exportKey('pkcs8', pair.privateKey))), pub: toB64(spki), cert: toB64(cert) };
  }

  async function signed(zip, key) {
    const secret = await crypto.subtle.importKey('pkcs8', fromB64(key.key), RSA, false, ['sign']);
    view(zip.tail).setUint32(16, zip.body.length, true); // the digest sees the list as if it came right after the files
    const pieces = [];
    for (const part of [zip.body, zip.directory, zip.tail]) {
      for (let at = 0; at < part.length; at += 1048576) {
        const chunk = part.subarray(at, at + 1048576);
        pieces.push(await sha256(join([Uint8Array.of(0xa5), le32(chunk.length), chunk])));
      }
    }
    const digest = await sha256(join([Uint8Array.of(0x5a), le32(pieces.length), ...pieces]));
    const data = join([
      withLength(withLength(le32(RSA_SHA256), withLength(digest))),
      withLength(withLength(fromB64(key.cert))),
      withLength(),
    ]);
    const mark = u8(await crypto.subtle.sign(RSA, secret, data));
    const signer = withLength(withLength(data), withLength(withLength(le32(RSA_SHA256), withLength(mark))), withLength(fromB64(key.pub)));
    const value = withLength(signer);
    const size = 12 + value.length + 24;
    const long = (n) => join([le32(n), le32(0)]);
    const block = join([long(size), long(value.length + 4), le32(0x7109871a), value, long(size), enc.encode('APK Sig Block 42')]);
    view(zip.tail).setUint32(16, zip.body.length + block.length, true);
    return join([zip.body, block, zip.directory, zip.tail]);
  }

  // ----------------------------------------------------------------

  /** `logo`: a data: address or ''. `key`: what an earlier call returned, or nothing for a new app. */
  async function make({ base, name, tag, url, logo, key }) {
    if (!/^sos-[0-9a-f]{16}$/.test(tag)) throw new Error('tag');
    const site = new URL(url);
    if (site.protocol !== 'https:' || site.port || site.search || site.hash || !site.pathname.endsWith('/')) throw new Error('address');
    const pkg = 'com.sos010.c' + tag.slice(4);
    const label = String(name).trim().slice(0, 40);
    if (!label) throw new Error('name');
    const files = readZip(u8(base)).filter((e) => !/^META-INF\/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF)$/i.test(e.name) && e.name !== 'assets/sos-community.json');
    const put = (path, data) => {
      const i = files.findIndex((e) => e.name === path);
      if (i < 0) throw new Error('missing ' + path);
      files[i] = stored(path, data);
    };
    const manifest = files.find((e) => e.name === 'AndroidManifest.xml');
    put('AndroidManifest.xml', brandManifest(await inflate(manifest), pkg, site.hostname, label));
    const img = logo ? await picture(logo) : null;
    const letter = (Array.from(label)[0] || '•').toUpperCase();
    for (const d of Object.keys(ICONS)) put('res/mipmap-' + d + '/ic_launcher.png', await png(img, letter, ICONS[d]));
    put('res/drawable/sos_logo.png', await png(img, letter, 256));
    files.push(stored('assets/sos-community.json', enc.encode(JSON.stringify({ name: label, networkTag: tag, url: site.href }))));
    const mine = key || await makeKey(tag);
    return { apk: await signed(writeZip(files), mine), key: mine, pkg };
  }

  window.SosCommunityApp = Object.freeze({ make, toB64, sha256: async (b) => Array.from(await sha256(b), (x) => x.toString(16).padStart(2, '0')).join('') });
})(window);
