/**
 * Web MD2 Initiator (desktop destination) — sos-pair-v1.
 * Pure JS X25519 (RFC 7748) + AES-GCM + HKDF matching Android SosPairingCrypto / SosX25519.
 * Transport: Nostr kind 25060 envelopes (opaque ciphertext after hello).
 * Desktop initiator + Mobile Web phone responder (MD3W-W1B).
 * MD3 root signing remains outside this module (Android PhoneIssuer or Web AUTHORIZE_LINKED_DEVICE).
 * ROOT K / nsec never appear in QR or outbound pairing messages.
 */
(function initSosMd2PairingSession(window) {
  'use strict';

  const App = window.NostrApp || (window.NostrApp = {});
  const PROTOCOL_VERSION = 'sos-pair-v1';
  const KIND = 25060;
  const TAG = 'sos-pair-v1';
  const HKDF_INFO = 'SOS|pair|v1';
  // Prefer relays that accept browser/mobile WSS; snort kept as secondary.
  const DEFAULT_RELAYS = ['wss://nos.lol', 'wss://relay.snort.social', 'wss://nostr.satsmonitor.org'];

  /**
   * Dedicated NIP-01 WebSocket transport for MD2 kind 25060.
   * App.pool / nostr-tools SimplePool does not reliably deliver ephemeral 25060
   * across browser contexts (verified: raw WSS OK, SimplePool onevent=0).
   * Subscribe first (REQ), then publish (EVENT) and require ≥1 OK.
   */
  function openMd2Transport(relays, pairingId, onEvent) {
    const list = (Array.isArray(relays) && relays.length ? relays : DEFAULT_RELAYS).slice();
    const subId = 'md2' + Math.random().toString(36).slice(2, 10);
    const filter = { kinds: [KIND], '#t': [TAG], '#d': [String(pairingId).toLowerCase()], limit: 50 };
    const entries = [];

    function connect(url) {
      return new Promise((resolve) => {
        let ws;
        try {
          ws = new WebSocket(url);
        } catch (_e) {
          resolve(null);
          return;
        }
        const entry = { url, ws, ready: false, okWaiters: new Map() };
        const failTimer = setTimeout(() => {
          if (!entry.ready) {
            try {
              ws.close();
            } catch (_c) {}
            resolve(null);
          }
        }, 6000);
        ws.onopen = function () {
          entry.ready = true;
          clearTimeout(failTimer);
          try {
            ws.send(JSON.stringify(['REQ', subId, filter]));
          } catch (_s) {}
          resolve(entry);
        };
        ws.onmessage = function (ev) {
          let msg;
          try {
            msg = JSON.parse(ev.data);
          } catch (_p) {
            return;
          }
          if (msg[0] === 'EVENT' && msg[2] && typeof onEvent === 'function') {
            try {
              onEvent(msg[2], url);
            } catch (_o) {}
          }
          if (msg[0] === 'OK' && entry.okWaiters.has(msg[1])) {
            const w = entry.okWaiters.get(msg[1]);
            entry.okWaiters.delete(msg[1]);
            w({ ok: msg[2] === true, reason: String(msg[3] || '') });
          }
        };
        ws.onerror = function () {
          /* settle via timeout if never opened */
        };
        entries.push(entry);
      });
    }

    const ready = Promise.all(list.map(connect)).then((rows) => rows.filter(Boolean));

    return {
      ready,
      async publish(ev, dbg) {
        if (typeof dbg === 'function') dbg('PUBLISH_ATTEMPTED');
        const live = await ready;
        if (!live.length) throw new Error('NO_RELAY_WS');
        const settled = await Promise.all(
          live.map(function (entry) {
            return new Promise(function (resolve) {
              if (!entry.ready || entry.ws.readyState !== 1) {
                resolve({ status: 'rejected', reason: 'NOT_OPEN' });
                return;
              }
              const t = setTimeout(function () {
                entry.okWaiters.delete(ev.id);
                resolve({ status: 'rejected', reason: 'OK_TIMEOUT' });
              }, 7000);
              entry.okWaiters.set(ev.id, function (r) {
                clearTimeout(t);
                resolve({
                  status: r.ok ? 'fulfilled' : 'rejected',
                  value: r.reason,
                  reason: r.reason,
                });
              });
              try {
                entry.ws.send(JSON.stringify(['EVENT', ev]));
              } catch (e) {
                clearTimeout(t);
                entry.okWaiters.delete(ev.id);
                resolve({ status: 'rejected', reason: String((e && e.message) || e) });
              }
            });
          }),
        );
        const okCount = settled.filter((s) => s.status === 'fulfilled').length;
        const muteCount = settled.filter((s) => /mute:|no one was listening/i.test(String(s.reason || ''))).length;
        if (typeof dbg === 'function') {
          dbg(okCount > 0 ? 'RELAY_ACCEPTED' : 'RELAY_PUBLISH_FAIL', {
            okCount,
            muteCount,
            settled: settled.length,
          });
        }
        if (okCount === 0) throw new Error('PUBLISH_NO_RELAY_OK');
        return { okCount, muteCount, settled };
      },
      close() {
        entries.forEach(function (e) {
          try {
            if (e.ws) e.ws.close();
          } catch (_c) {}
        });
      },
    };
  }

  function hexFromBuf(buf) {
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  function bufFromHex(hex) {
    const h = String(hex || '')
      .toLowerCase()
      .replace(/^0x/, '');
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function b64(buf) {
    let s = '';
    const a = new Uint8Array(buf);
    for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s);
  }
  function b64dec(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function sha256(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  }

  async function hmacSha256(keyBytes, data) {
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
  }

  async function hkdfExtract(salt, ikm) {
    return hmacSha256(salt, ikm);
  }

  async function hkdfExpand(prk, info, length) {
    const okm = new Uint8Array(length);
    let previous = new Uint8Array(0);
    let offset = 0;
    let counter = 1;
    while (offset < length) {
      const input = new Uint8Array(previous.length + info.length + 1);
      input.set(previous, 0);
      input.set(info, previous.length);
      input[previous.length + info.length] = counter;
      previous = await hmacSha256(prk, input);
      const n = Math.min(previous.length, length - offset);
      okm.set(previous.subarray(0, n), offset);
      offset += n;
      counter += 1;
    }
    return okm;
  }

  /* —— RFC 7748 X25519 (matches Android SosX25519) —— */
  const X25519_P = (1n << 255n) - 19n;
  const X25519_A24 = 121665n;
  const X25519_NINE = new Uint8Array(32);
  X25519_NINE[0] = 9;

  function x25519Clamp(k) {
    k[0] &= 248;
    k[31] &= 127;
    k[31] |= 64;
  }

  function x25519DecodeScalar(k) {
    let n = 0n;
    for (let i = 31; i >= 0; i--) n = (n << 8n) | BigInt(k[i]);
    return n;
  }

  function x25519DecodeU(uBytes) {
    const t = uBytes.slice();
    t[31] &= 127;
    let n = 0n;
    for (let i = 31; i >= 0; i--) n = (n << 8n) | BigInt(t[i]);
    return n % X25519_P;
  }

  function x25519EncodeU(n) {
    const out = new Uint8Array(32);
    let x = ((n % X25519_P) + X25519_P) % X25519_P;
    for (let i = 0; i < 32; i++) {
      out[i] = Number(x & 0xffn);
      x >>= 8n;
    }
    return out;
  }

  function x25519ScalarMult(privClamped, uBytes) {
    const k = x25519DecodeScalar(privClamped);
    const u = x25519DecodeU(uBytes);
    const x1 = u;
    let x2 = 1n;
    let z2 = 0n;
    let x3 = u;
    let z3 = 1n;
    let swap = 0;
    for (let t = 254; t >= 0; t--) {
      const kt = Number((k >> BigInt(t)) & 1n);
      const s = swap ^ kt;
      if (s !== 0) {
        const tx = x2;
        x2 = x3;
        x3 = tx;
        const tz = z2;
        z2 = z3;
        z3 = tz;
      }
      swap = kt;
      const a = (x2 + z2) % X25519_P;
      const aa = (a * a) % X25519_P;
      const b = (x2 - z2 + X25519_P) % X25519_P;
      const bb = (b * b) % X25519_P;
      const e = (aa - bb + X25519_P) % X25519_P;
      const c = (x3 + z3) % X25519_P;
      const d = (x3 - z3 + X25519_P) % X25519_P;
      const da = (d * a) % X25519_P;
      const cb = (c * b) % X25519_P;
      const sum = (da + cb) % X25519_P;
      x3 = (sum * sum) % X25519_P;
      const dif = (da - cb + X25519_P) % X25519_P;
      z3 = (x1 * ((dif * dif) % X25519_P)) % X25519_P;
      x2 = (aa * bb) % X25519_P;
      z2 = (e * ((aa + X25519_A24 * e) % X25519_P)) % X25519_P;
    }
    if (swap !== 0) {
      const tx = x2;
      x2 = x3;
      x3 = tx;
      const tz = z2;
      z2 = z3;
      z3 = tz;
    }
    // modInverse via Fermat: z2^(p-2)
    let invZ = 1n;
    let base = z2 % X25519_P;
    let exp = X25519_P - 2n;
    while (exp > 0n) {
      if (exp & 1n) invZ = (invZ * base) % X25519_P;
      base = (base * base) % X25519_P;
      exp >>= 1n;
    }
    return x25519EncodeU((x2 * invZ) % X25519_P);
  }

  function x25519Generate() {
    const priv = crypto.getRandomValues(new Uint8Array(32));
    x25519Clamp(priv);
    const pub = x25519ScalarMult(priv, X25519_NINE);
    return { priv, pub };
  }

  function x25519Shared(privRaw, peerPubHex) {
    const s = privRaw.slice();
    x25519Clamp(s);
    try {
      return x25519ScalarMult(s, bufFromHex(peerPubHex));
    } finally {
      s.fill(0);
    }
  }

  function concatUtf8Parts(parts) {
    const enc = new TextEncoder();
    const all = [];
    for (const p of parts) {
      if (typeof p === 'string') all.push(enc.encode(p));
      else all.push(p);
    }
    let len = 0;
    all.forEach((a) => (len += a.length));
    const out = new Uint8Array(len);
    let o = 0;
    all.forEach((a) => {
      out.set(a, o);
      o += a.length;
    });
    return out;
  }

  async function transcript(fields) {
    const parts = [
      fields.protocolVersion,
      fields.pairingId,
      fields.dSignPub,
      fields.dEncPub,
      fields.eDesktopPub,
      fields.ePhonePub,
      fields.nonce,
      String(fields.expiresAt),
    ];
    if (fields.rendezvous) parts.push(fields.rendezvous);
    return sha256(concatUtf8Parts(parts));
  }

  async function sessionKey(ecdh, tr) {
    const prk = await hkdfExtract(tr, ecdh);
    const info = new TextEncoder().encode(HKDF_INFO);
    return hkdfExpand(prk, info, 32);
  }

  async function seal(sk, tr, plaintext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', sk, { name: 'AES-GCM' }, false, ['encrypt']);
    const ct = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: tr, tagLength: 128 }, key, plaintext),
    );
    return { ivB64: b64(iv), ctB64: b64(ct) };
  }

  async function open(sk, tr, sealed) {
    try {
      const iv = b64dec(sealed.ivB64);
      const ct = b64dec(sealed.ctB64);
      const key = await crypto.subtle.importKey('raw', sk, { name: 'AES-GCM' }, false, ['decrypt']);
      return new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: tr, tagLength: 128 }, key, ct),
      );
    } catch (_e) {
      return null;
    }
  }

  async function domainHashPop(tr) {
    const enc = new TextEncoder();
    const prefix = enc.encode('SOS|pair|pop');
    const all = new Uint8Array(prefix.length + tr.length);
    all.set(prefix, 0);
    all.set(tr, prefix.length);
    return sha256(all);
  }

  /** Minimal sync SHA-256 for noble secp utils.sha256Sync (BIP340 tagged hash). */
  function sha256SyncBytes(...messages) {
    // FIPS 180-4 compact implementation — only used to satisfy noble utils hook.
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ]);
    let total = 0;
    for (let i = 0; i < messages.length; i++) total += messages[i].length;
    const bitLen = total * 8;
    const withPad = total + 1 + 8;
    const blocks = Math.ceil(withPad / 64);
    const buf = new Uint8Array(blocks * 64);
    let o = 0;
    for (let i = 0; i < messages.length; i++) {
      buf.set(messages[i], o);
      o += messages[i].length;
    }
    buf[o] = 0x80;
    const view = new DataView(buf.buffer);
    view.setUint32(buf.length - 4, bitLen >>> 0, false);
    // high 32 bits of length: always 0 for our message sizes
    let h0 = 0x6a09e667,
      h1 = 0xbb67ae85,
      h2 = 0x3c6ef372,
      h3 = 0xa54ff53a,
      h4 = 0x510e527f,
      h5 = 0x9b05688c,
      h6 = 0x1f83d9ab,
      h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < blocks; i++) {
      const off = i * 64;
      for (let j = 0; j < 16; j++) w[j] = view.getUint32(off + j * 4, false);
      for (let j = 16; j < 64; j++) {
        const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      let a = h0,
        b = h1,
        c = h2,
        d = h3,
        e = h4,
        f = h5,
        g = h6,
        h = h7;
      for (let j = 0; j < 64; j++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    ov.setUint32(0, h0, false);
    ov.setUint32(4, h1, false);
    ov.setUint32(8, h2, false);
    ov.setUint32(12, h3, false);
    ov.setUint32(16, h4, false);
    ov.setUint32(20, h5, false);
    ov.setUint32(24, h6, false);
    ov.setUint32(28, h7, false);
    return out;
  }

  function ensureNobleSha256Hooks(secpRoot) {
    try {
      const utils = secpRoot && secpRoot.utils;
      if (!utils) return;
      if (typeof utils.sha256Sync !== 'function') {
        utils.sha256Sync = (...msgs) => sha256SyncBytes(...msgs.map((m) => (m instanceof Uint8Array ? m : new Uint8Array(m))));
      }
    } catch (_e) {}
  }

  /**
   * BIP340 schnorr over an arbitrary 32-byte message.
   * nostr-tools@2.7.2 CDN bundle does NOT export schnorr (confirmed: zero "schnorr" in bundle).
   * Production Desktop PoP therefore requires noble secp256k1 schnorr (or a test bridge).
   */
  function getNobleSchnorr() {
    const NT = window.NostrTools;
    if (NT && NT.schnorr && typeof NT.schnorr.sign === 'function') return NT.schnorr;
    if (window.SosNobleSecp) ensureNobleSha256Hooks(window.SosNobleSecp);
    if (window.__sosNobleSchnorr && typeof window.__sosNobleSchnorr.sign === 'function') {
      return window.__sosNobleSchnorr;
    }
    // vendor/sos-noble-schnorr.js IIFE global (loaded before this module on videos.html)
    if (window.SosNobleSecp && window.SosNobleSecp.schnorr && typeof window.SosNobleSecp.schnorr.sign === 'function') {
      window.__sosNobleSchnorr = window.SosNobleSecp.schnorr;
      return window.__sosNobleSchnorr;
    }
    return null;
  }

  async function signSchnorrRaw(msg32, sk) {
    const msg = msg32 instanceof Uint8Array ? msg32 : bufFromHex(msg32);
    const skBytes = sk instanceof Uint8Array ? sk : bufFromHex(sk);
    // Prefer vendored noble (videos.html). Playwright __sosSchnorrSignHex is fallback only.
    const schnorr = getNobleSchnorr();
    if (schnorr) {
      // Prefer sync BIP340 when available (noble v1 signSync); async sign uses WebCrypto sha256.
      let resolved;
      if (typeof schnorr.signSync === 'function') {
        resolved = schnorr.signSync(msg, skBytes);
      } else {
        const sig = schnorr.sign(msg, skBytes);
        resolved = typeof sig?.then === 'function' ? await sig : sig;
      }
      return typeof resolved === 'string' ? String(resolved).toLowerCase() : hexFromBuf(resolved);
    }
    if (typeof window.__sosSchnorrSignHex === 'function') {
      const sigHex = await window.__sosSchnorrSignHex(hexFromBuf(msg), hexFromBuf(skBytes));
      return String(sigHex || '').toLowerCase();
    }
    throw new Error('SCHNORR_SIGN_UNAVAILABLE');
  }

  function verifySchnorrRaw(sigHex, msg32, pubHex) {
    const schnorr = getNobleSchnorr();
    if (schnorr && typeof schnorr.verify === 'function') {
      try {
        const msg = msg32 instanceof Uint8Array ? msg32 : bufFromHex(msg32);
        const sig = bufFromHex(sigHex);
        const pub = bufFromHex(pubHex);
        return !!schnorr.verify(sig, msg, pub);
      } catch (_e) {
        return false;
      }
    }
    return null; // caller may await async bridge
  }

  async function verifySchnorrRawAsync(sigHex, msg32, pubHex) {
    const sync = verifySchnorrRaw(sigHex, msg32, pubHex);
    if (sync !== null) return !!sync;
    if (typeof window.__sosSchnorrVerifyHex === 'function') {
      try {
        const msg = msg32 instanceof Uint8Array ? msg32 : bufFromHex(msg32);
        return !!(await window.__sosSchnorrVerifyHex(String(sigHex).toLowerCase(), hexFromBuf(msg), String(pubHex).toLowerCase()));
      } catch (_e) {
        return false;
      }
    }
    return false;
  }

  /**
   * Start desktop initiator: returns { qrText, handleInbound, stop, waitLinked, ... }
   */
  async function beginDesktopInitiator(opts) {
    const o = opts || {};
    const NT = window.NostrTools;
    if (!NT || typeof NT.generateSecretKey !== 'function') throw new Error('NOSTR_TOOLS_MISSING');
    const dSignSk = o.dSignSk || NT.generateSecretKey();
    const dSignPub = NT.getPublicKey(dSignSk);
    const dEnc = x25519Generate();
    const eph = x25519Generate();
    const deviceId = hexFromBuf(crypto.getRandomValues(new Uint8Array(32)));
    const pairingId = hexFromBuf(crypto.getRandomValues(new Uint8Array(32)));
    const nonce = hexFromBuf(crypto.getRandomValues(new Uint8Array(32)));
    const expiresAt = Date.now() + (o.ttlMs || 120000);
    const rendezvous = o.rendezvous || DEFAULT_RELAYS[0];
    const payload = {
      protocolVersion: PROTOCOL_VERSION,
      pairingId,
      D_sign_pub: dSignPub,
      D_enc_pub: hexFromBuf(dEnc.pub),
      E_ephemeral_pub: hexFromBuf(eph.pub),
      nonce,
      expiresAt,
      purpose: 'LINK',
      deviceId,
      storageClass: 'SOFTWARE_ONLY',
      recoveryEligible: false,
      hardwareBacked: false,
      deviceType: 'DESKTOP',
      deviceLabel: o.deviceLabel || 'דפדפן',
      rendezvous,
    };
    const Md2 = App.Md2PairingQr;
    if (!Md2) throw new Error('MD2_MODULE_MISSING');
    const qrText = Md2.encodeQr(payload);

    let sk = null;
    let tr = null;
    let ePhonePub = null;
    let state = 'QR_SHOWN';
    let linkedAuth = null;
    const waiters = [];

    const relays = o.relays || DEFAULT_RELAYS;
    let transport = null;
    const seen = new Set();

    function dbgPhase(phase, extra) {
      try {
        window.__sosMd3DbgPhases = window.__sosMd3DbgPhases || [];
        const row = { t: Date.now(), phase: String(phase) };
        if (extra && typeof extra === 'object') {
          Object.keys(extra).forEach((k) => {
            row[k] = extra[k];
          });
        }
        window.__sosMd3DbgPhases.push(row);
        const fp = String(row.pairingFp || pairingId || '').slice(0, 12);
        console.info('[SOS-LD] ' + row.phase + (fp ? ' pairingFp=' + fp : ''));
      } catch (_e) {}
    }

    async function publish(content, role) {
      const draft = {
        kind: KIND,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['t', TAG],
          ['d', pairingId],
          ['role', role || 'desktop'],
        ],
        content,
      };
      const transportSk = NT.generateSecretKey();
      const ev = NT.finalizeEvent(draft, transportSk);
      if (!transport) throw new Error('NO_MD2_TRANSPORT');
      await transport.publish(ev, function (phase, extra) {
        dbgPhase(phase, Object.assign({ role: role || 'desktop', pairingFp: pairingId.slice(0, 12) }, extra || {}));
      });
      return ev.id;
    }

    function onTransportEvent(ev) {
      if (!ev || seen.has(ev.id)) return;
      const Auth = App.Md4DeviceAuth || window.SosMd4DeviceAuth;
      if (Auth && typeof Auth.assertMd2MayAcceptEvent === 'function') {
        const gate = Auth.assertMd2MayAcceptEvent(ev);
        if (!gate.ok) {
          try {
            window.__sosMd2ProtocolRejects = window.__sosMd2ProtocolRejects || [];
            window.__sosMd2ProtocolRejects.push({ id: ev.id, code: gate.code, protocol: gate.protocol || null });
          } catch (_r) {}
          return;
        }
      } else {
        const tTag = (ev.tags || []).find((t) => t[0] === 't');
        if (!tTag || tTag[1] !== TAG) return;
      }
      seen.add(ev.id);
      const role = (ev.tags || []).find((t) => t[0] === 'role');
      if (role && role[1] === 'desktop') return;
      dbgPhase('INBOUND_EVENT', { pairingFp: pairingId.slice(0, 12) });
      handleInbound(ev.content).catch((err) => {
        try {
          window.__sosMd3HandleInboundErr = String((err && err.message) || err).slice(0, 240);
        } catch (_e) {}
      });
    }

    transport = openMd2Transport(relays, pairingId, onTransportEvent);
    await transport.ready;

    async function handleInbound(content) {
      let msg;
      try {
        msg = JSON.parse(content);
      } catch (_e) {
        return;
      }
      if (msg.type === 'hello' && state === 'QR_SHOWN') {
        const inboundPid = String(msg.pairingId || '').toLowerCase();
        if (inboundPid !== pairingId) {
          dbgPhase('HELLO_PAIRING_MISMATCH', {
            inboundFp: inboundPid.slice(0, 12),
            expectFp: String(pairingId).slice(0, 12),
          });
          return;
        }
        dbgPhase('HELLO_ACCEPTED', { pairingFp: pairingId.slice(0, 12) });
        ePhonePub = String(msg.E_phone_pub || '').toLowerCase();
        const shared = x25519Shared(eph.priv, ePhonePub);
        tr = await transcript({
          protocolVersion: PROTOCOL_VERSION,
          pairingId,
          dSignPub,
          dEncPub: hexFromBuf(dEnc.pub),
          eDesktopPub: hexFromBuf(eph.pub),
          ePhonePub,
          nonce,
          expiresAt,
          rendezvous,
        });
        sk = await sessionKey(shared, tr);
        shared.fill(0);
        const popMsg = await domainHashPop(tr);
        const via = getNobleSchnorr()
          ? 'noble'
          : typeof window.__sosSchnorrSignHex === 'function'
            ? 'bridge'
            : 'none';
        dbgPhase('POP_SIGN_BEGIN', { via: via, pairingFp: pairingId.slice(0, 12) });
        let sigHex;
        try {
          sigHex = await signSchnorrRaw(popMsg, dSignSk);
        } catch (signErr) {
          const code = String((signErr && signErr.message) || signErr || 'SCHNORR_SIGN_FAIL').slice(0, 80);
          dbgPhase('POP_SIGN_FAIL', { code: code, pairingFp: pairingId.slice(0, 12) });
          try {
            window.__sosMd3HandleInboundErr = code;
          } catch (_e) {}
          return;
        }
        const body = new TextEncoder().encode(JSON.stringify({ type: 'pop', pairingId, sig: sigHex }));
        const sealed = await seal(sk, tr, body);
        // Advance before publish: phone can ACK within the publish await window.
        // If state stayed QR_SHOWN, inbound ACK was dropped after seen.add(id) and never retried.
        state = 'POP_SENT';
        dbgPhase('POP_SENT', { pairingFp: pairingId.slice(0, 12) });
        await publish(JSON.stringify({ type: 'aead', pairingId, iv: sealed.ivB64, ct: sealed.ctB64 }), 'desktop');
        return;
      }
      if (msg.type === 'aead' && (state === 'POP_SENT' || state === 'CHANNEL_READY' || state === 'AUTH_WAIT')) {
        if (String(msg.pairingId || '').toLowerCase() !== pairingId || !sk || !tr) return;
        const plain = await open(sk, tr, { ivB64: msg.iv, ctB64: msg.ct });
        if (!plain) {
          dbgPhase('AEAD_OPEN_FAIL', { state });
          return;
        }
        const body = JSON.parse(new TextDecoder().decode(plain));
        if (body.type === 'ack' && state === 'POP_SENT') {
          state = 'CHANNEL_READY';
          dbgPhase('CHANNEL_READY', { pairingFp: pairingId.slice(0, 12) });
          return;
        }
        if (body.type === 'device_authorization' && body.authorization) {
          if (state === 'LINKED' || state === 'AUTH_WAIT') return;
          linkedAuth = body.authorization;
          state = 'AUTH_WAIT';
          dbgPhase('AUTH_RECEIVED', { pairingFp: pairingId.slice(0, 12) });
          waiters.splice(0).forEach((w) => w(linkedAuth));
        }
      }
    }

    let secretsExported = false;
    return {
      qrText,
      payload,
      deviceId,
      dSignPub,
      dEncPub: hexFromBuf(dEnc.pub),
      state: () => state,
      /** One-shot export for MD4 durable store — does not include root K. */
      exportDeviceSecrets() {
        if (secretsExported) return { ok: false, code: 'ALREADY_EXPORTED' };
        secretsExported = true;
        return {
          ok: true,
          deviceId,
          D_sign_pub: dSignPub,
          D_enc_pub: hexFromBuf(dEnc.pub),
          dSignSk: new Uint8Array(dSignSk),
          dEncPriv: new Uint8Array(dEnc.priv),
        };
      },
      /** Publish the desktop ack only after verifyStrict and durable persist have succeeded. */
      async acknowledgeLinked(auth) {
        if (state !== 'AUTH_WAIT' || !sk || !tr || !auth) return { ok: false, code: 'NOT_READY_TO_ACK' };
        const ackBody = new TextEncoder().encode(JSON.stringify({
          type: 'device_auth_ack',
          verified: true,
          authorizationId: auth.authorizationId,
          deviceId: auth.deviceId,
          accountP: auth.accountP,
        }));
        const sealedAck = await seal(sk, tr, ackBody);
        await publish(JSON.stringify({ type: 'aead', pairingId, iv: sealedAck.ivB64, ct: sealedAck.ctB64 }), 'desktop');
        state = 'LINKED';
        dbgPhase('DESKTOP_VERIFY_STRICT', { pairingFp: pairingId.slice(0, 12) });
        return { ok: true };
      },
      stop() {
        try {
          if (transport && typeof transport.close === 'function') transport.close();
        } catch (_e) {}
        try {
          eph.priv.fill(0);
          if (!secretsExported) dEnc.priv.fill(0);
        } catch (_z) {}
      },
      waitLinked(timeoutMs) {
        if (linkedAuth) return Promise.resolve(linkedAuth);
        return new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('TIMEOUT')), timeoutMs || 120000);
          waiters.push((auth) => {
            clearTimeout(t);
            resolve(auth);
          });
        });
      },
      ROOT_K_SENT_TO_DESKTOP: false,
      NSEC_SENT_TO_DESKTOP: false,
    };
  }

  /**
   * Mobile Web phone responder — HELLO → verify PoP → ACK → CHANNEL_READY → deliver auth.
   * Optical QR scanning is out of scope (W2); caller supplies QR text (paste/QA).
   */
  async function beginPhoneResponder(qrText, opts) {
    const o = opts || {};
    const NT = window.NostrTools;
    const Qr = App.Md2PairingQr || window.SosMd2PairingQr;
    if (!NT || typeof NT.finalizeEvent !== 'function') {
      return { ok: false, code: 'NOSTR_TOOLS_MISSING' };
    }
    if (!Qr || typeof Qr.parseQr !== 'function') return { ok: false, code: 'MD2_QR_MISSING' };
    const parsed = Qr.parseQr(qrText);
    if (!parsed.ok) return { ok: false, code: parsed.error || 'BAD_QR' };
    const payload = parsed.payload;
    const pairingId = String(payload.pairingId || '').toLowerCase();
    const dSignPub = String(payload.D_sign_pub || '').toLowerCase();
    const dEncPub = String(payload.D_enc_pub || '').toLowerCase();
    const eDesktopPub = String(payload.E_ephemeral_pub || '').toLowerCase();
    const deviceId = String(payload.deviceId || '').toLowerCase();
    if (!pairingId || !dSignPub || !dEncPub || !eDesktopPub) {
      return { ok: false, code: 'BAD_QR_FIELDS' };
    }

    const eph = x25519Generate();
    const ePhonePub = hexFromBuf(eph.pub);
    let sk = null;
    let tr = null;
    let state = 'HELLO_SENT';
    let bound = null;
    let authAck = null;
    const channelWaiters = [];
    const ackWaiters = [];
    const relays = o.relays || DEFAULT_RELAYS;
    const seen = new Set();
    let transport = null;

    function phoneDbg(phase, extra) {
      try {
        window.__sosMd3DbgPhases = window.__sosMd3DbgPhases || [];
        const fp = pairingId.slice(0, 12);
        window.__sosMd3DbgPhases.push(
          Object.assign({ t: Date.now(), phase: String(phase), pairingFp: fp }, extra || {}),
        );
        console.info('[SOS-LD] ' + String(phase) + ' pairingFp=' + fp);
      } catch (_e) {}
    }

    async function publish(content, role) {
      if (typeof o.publishSigned === 'function') {
        return o.publishSigned(content, role || 'phone', pairingId);
      }
      const draft = {
        kind: KIND,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['t', TAG],
          ['d', pairingId],
          ['role', role || 'phone'],
        ],
        content,
      };
      const transportSk = NT.generateSecretKey();
      const ev = NT.finalizeEvent(draft, transportSk);
      if (!transport) throw new Error('NO_MD2_TRANSPORT');
      await transport.publish(ev, function (phase, extra) {
        phoneDbg(phase, Object.assign({ role: role || 'phone' }, extra || {}));
      });
      return ev.id;
    }

    async function handleInbound(content) {
      let msg;
      try {
        msg = JSON.parse(content);
      } catch (_e) {
        return;
      }
      if (msg.type === 'aead' && state === 'HELLO_SENT') {
        if (String(msg.pairingId || '').toLowerCase() !== pairingId) return;
        const shared = x25519Shared(eph.priv, eDesktopPub);
        tr = await transcript({
          protocolVersion: payload.protocolVersion || PROTOCOL_VERSION,
          pairingId,
          dSignPub,
          dEncPub,
          eDesktopPub,
          ePhonePub,
          nonce: payload.nonce,
          expiresAt: payload.expiresAt,
          rendezvous: payload.rendezvous,
        });
        sk = await sessionKey(shared, tr);
        shared.fill(0);
        const plain = await open(sk, tr, { ivB64: msg.iv, ctB64: msg.ct });
        if (!plain) {
          state = 'FAILED';
          return;
        }
        let body;
        try {
          body = JSON.parse(new TextDecoder().decode(plain));
        } catch (_e) {
          state = 'FAILED';
          return;
        }
        if (body.type !== 'pop') {
          state = 'FAILED';
          return;
        }
        const popMsg = await domainHashPop(tr);
        const popOk = await verifySchnorrRawAsync(body.sig, popMsg, dSignPub);
        if (!popOk) {
          phoneDbg('POP_VERIFY_FAIL');
          state = 'FAILED';
          return;
        }
        phoneDbg('PHONE_POP_VERIFIED');
        const ackBody = new TextEncoder().encode(
          JSON.stringify({
            type: 'ack',
            pairingId,
            boundDSignPub: dSignPub,
            boundDEncPub: dEncPub,
            deviceId,
            storageClass: payload.storageClass || 'SOFTWARE_ONLY',
            recoveryEligible: !!payload.recoveryEligible,
            hardwareBacked: !!payload.hardwareBacked,
          }),
        );
        const sealed = await seal(sk, tr, ackBody);
        await publish(JSON.stringify({ type: 'aead', pairingId, iv: sealed.ivB64, ct: sealed.ctB64 }), 'phone');
        bound = {
          pairingId,
          deviceId,
          dSignPub,
          dEncPub,
          transcriptHex: hexFromBuf(tr),
          purpose: payload.purpose || 'LINK',
          storageClass: payload.storageClass || 'SOFTWARE_ONLY',
          recoveryEligible: !!payload.recoveryEligible,
        };
        state = 'CHANNEL_READY';
        phoneDbg('AEAD_CHANNEL_READY');
        channelWaiters.splice(0).forEach((w) => w(bound));
        return;
      }
      if (msg.type === 'aead' && (state === 'CHANNEL_READY' || state === 'AUTH_SENT')) {
        if (String(msg.pairingId || '').toLowerCase() !== pairingId || !sk || !tr) return;
        const plain = await open(sk, tr, { ivB64: msg.iv, ctB64: msg.ct });
        if (!plain) return;
        let body;
        try {
          body = JSON.parse(new TextDecoder().decode(plain));
        } catch (_e) {
          return;
        }
        if (body.type === 'device_auth_ack') {
          authAck = {
            ok: true,
            verified: body.verified === true,
            authorizationId: String(body.authorizationId || '').toLowerCase(),
            deviceId: String(body.deviceId || '').toLowerCase(),
            accountP: String(body.accountP || '').toLowerCase(),
          };
          state = 'ACKED';
          ackWaiters.splice(0).forEach((w) => w(authAck));
        }
      }
    }

    transport = openMd2Transport(relays, pairingId, function (ev) {
      if (!ev || seen.has(ev.id)) return;
      const Auth = App.Md4DeviceAuth || window.SosMd4DeviceAuth;
      if (Auth && typeof Auth.assertMd2MayAcceptEvent === 'function') {
        const gate = Auth.assertMd2MayAcceptEvent(ev);
        if (!gate.ok) return;
      }
      seen.add(ev.id);
      const role = (ev.tags || []).find((t) => t[0] === 'role');
      if (role && role[1] === 'phone') return;
      handleInbound(ev.content).catch(function () {});
    });
    await transport.ready;

    // Send HELLO
    try {
      await publish(JSON.stringify({ type: 'hello', pairingId, E_phone_pub: ePhonePub }), 'phone');
      phoneDbg('HELLO_RELAY_ACCEPTED_PHASE', { note: 'see RELAY_ACCEPTED publish dbg' });
    } catch (_e) {
      try {
        transport.close();
      } catch (_c) {}
      return { ok: false, code: 'HELLO_PUBLISH_FAIL' };
    }

    return {
      ok: true,
      state: function () {
        return state;
      },
      waitChannelReady: function (timeoutMs) {
        if (bound) return Promise.resolve(bound);
        return new Promise(function (resolve, reject) {
          const t = setTimeout(function () {
            reject(new Error('TIMEOUT'));
          }, timeoutMs || 120000);
          channelWaiters.push(function (b) {
            clearTimeout(t);
            resolve(b);
          });
        });
      },
      deliverDeviceAuthorization: async function (authorization) {
        if (state !== 'CHANNEL_READY' || !sk || !tr) return { ok: false, code: 'NOT_CHANNEL_READY' };
        const body = new TextEncoder().encode(
          JSON.stringify({ type: 'device_authorization', authorization: authorization }),
        );
        const sealed = await seal(sk, tr, body);
        await publish(JSON.stringify({ type: 'aead', pairingId, iv: sealed.ivB64, ct: sealed.ctB64 }), 'phone');
        state = 'AUTH_SENT';
        return { ok: true };
      },
      waitAuthAck: function (timeoutMs) {
        if (authAck) return Promise.resolve(authAck);
        return new Promise(function (resolve, reject) {
          const t = setTimeout(function () {
            reject(new Error('TIMEOUT'));
          }, timeoutMs || 60000);
          ackWaiters.push(function (a) {
            clearTimeout(t);
            resolve(a);
          });
        });
      },
      stop: function () {
        try {
          if (transport && typeof transport.close === 'function') transport.close();
        } catch (_e) {}
        try {
          eph.priv.fill(0);
          if (sk) sk.fill(0);
        } catch (_z) {}
      },
      /**
       * Pairing AEAD key only (not Root K). Same-origin resume across the signer navigation.
       * Caller must keep it in sessionStorage with a short TTL and delete it after one use.
       */
      exportChannelResume: function () {
        if (state !== 'CHANNEL_READY' || !sk || sk.length !== 32 || !tr || tr.length !== 32 || !bound) return null;
        return {
          v: 1,
          pairingId: bound.pairingId,
          deviceId: bound.deviceId,
          dSignPub: bound.dSignPub,
          dEncPub: bound.dEncPub,
          transcriptHex: hexFromBuf(tr),
          purpose: bound.purpose,
          storageClass: bound.storageClass,
          recoveryEligible: !!bound.recoveryEligible,
          skHex: hexFromBuf(sk),
          relays: (relays || []).slice(),
        };
      },
      ROOT_K_SENT_TO_DESKTOP: false,
      NSEC_SENT_TO_DESKTOP: false,
    };
  }

  /**
   * Re-open the phone side of an already-ready MD2 channel after a same-tab signer round trip.
   * The blob holds the pairing AEAD key, never Root K.
   */
  async function resumePhoneChannel(blob, opts) {
    const o = opts || {};
    const b = blob && typeof blob === 'object' ? blob : null;
    if (!b || b.v !== 1) return { ok: false, code: 'BAD_RESUME' };
    const pairingId = String(b.pairingId || '').toLowerCase();
    const sk = bufFromHex(b.skHex);
    const tr = bufFromHex(b.transcriptHex);
    if (!/^[0-9a-f]{64}$/.test(pairingId) || sk.length !== 32 || tr.length !== 32) {
      try { sk.fill(0); } catch (_z) {}
      return { ok: false, code: 'BAD_RESUME' };
    }
    const NT = window.NostrTools;
    if (!NT || typeof NT.finalizeEvent !== 'function') return { ok: false, code: 'NOSTR_TOOLS_MISSING' };
    const relays = Array.isArray(b.relays) && b.relays.length ? b.relays : DEFAULT_RELAYS;
    let state = 'CHANNEL_READY';
    let authAck = null;
    const ackWaiters = [];
    const seen = new Set();
    let transport = null;
    const bound = {
      pairingId: pairingId,
      deviceId: String(b.deviceId || '').toLowerCase(),
      dSignPub: String(b.dSignPub || '').toLowerCase(),
      dEncPub: String(b.dEncPub || '').toLowerCase(),
      transcriptHex: hexFromBuf(tr),
      purpose: b.purpose || 'LINK',
      storageClass: b.storageClass || 'SOFTWARE_ONLY',
      recoveryEligible: !!b.recoveryEligible,
    };
    try { b.skHex = ''; } catch (_c) {}

    function phoneDbg(phase) {
      try {
        console.info('[SOS-LD] ' + String(phase) + ' pairingFp=' + pairingId.slice(0, 12));
      } catch (_e) {}
    }

    async function publish(content, role) {
      if (typeof o.publishSigned === 'function') {
        return o.publishSigned(content, role || 'phone', pairingId);
      }
      const draft = {
        kind: KIND,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['t', TAG],
          ['d', pairingId],
          ['role', role || 'phone'],
        ],
        content: content,
      };
      const transportSk = NT.generateSecretKey();
      const ev = NT.finalizeEvent(draft, transportSk);
      if (!transport) throw new Error('NO_MD2_TRANSPORT');
      await transport.publish(ev, function () {
        phoneDbg('RELAY_ACCEPTED');
      });
      return ev.id;
    }

    async function handleInbound(content) {
      let msg;
      try {
        msg = JSON.parse(content);
      } catch (_e) {
        return;
      }
      if (msg.type !== 'aead' || state !== 'AUTH_SENT') return;
      if (String(msg.pairingId || '').toLowerCase() !== pairingId) return;
      const plain = await open(sk, tr, { ivB64: msg.iv, ctB64: msg.ct });
      if (!plain) return;
      let body;
      try {
        body = JSON.parse(new TextDecoder().decode(plain));
      } catch (_e) {
        return;
      }
      if (body.type !== 'device_auth_ack') return;
      authAck = {
        ok: true,
        verified: body.verified === true,
        authorizationId: String(body.authorizationId || '').toLowerCase(),
        deviceId: String(body.deviceId || '').toLowerCase(),
        accountP: String(body.accountP || '').toLowerCase(),
      };
      state = 'ACKED';
      ackWaiters.splice(0).forEach(function (w) { w(authAck); });
    }

    transport = openMd2Transport(relays, pairingId, function (ev) {
      if (!ev || seen.has(ev.id)) return;
      const Auth = App.Md4DeviceAuth || window.SosMd4DeviceAuth;
      if (Auth && typeof Auth.assertMd2MayAcceptEvent === 'function') {
        const gate = Auth.assertMd2MayAcceptEvent(ev);
        if (!gate.ok) return;
      }
      seen.add(ev.id);
      const role = (ev.tags || []).find(function (t) { return t[0] === 'role'; });
      if (role && role[1] === 'phone') return;
      handleInbound(ev.content).catch(function () {});
    });
    await transport.ready;
    phoneDbg('CHANNEL_RESUMED');

    return {
      ok: true,
      state: function () { return state; },
      bound: bound,
      deliverDeviceAuthorization: async function (authorization) {
        if (state !== 'CHANNEL_READY') return { ok: false, code: 'NOT_CHANNEL_READY' };
        const body = new TextEncoder().encode(JSON.stringify({ type: 'device_authorization', authorization: authorization }));
        const sealed = await seal(sk, tr, body);
        await publish(JSON.stringify({ type: 'aead', pairingId, iv: sealed.ivB64, ct: sealed.ctB64 }), 'phone');
        state = 'AUTH_SENT';
        return { ok: true };
      },
      waitAuthAck: function (timeoutMs) {
        if (authAck) return Promise.resolve(authAck);
        return new Promise(function (resolve, reject) {
          const t = setTimeout(function () { reject(new Error('TIMEOUT')); }, timeoutMs || 60000);
          ackWaiters.push(function (a) {
            clearTimeout(t);
            resolve(a);
          });
        });
      },
      stop: function () {
        try { if (transport && typeof transport.close === 'function') transport.close(); } catch (_e) {}
        try { sk.fill(0); } catch (_z) {}
      },
      ROOT_K_SENT_TO_DESKTOP: false,
      NSEC_SENT_TO_DESKTOP: false,
    };
  }

  App.Md2PairingSession = {
    KIND,
    TAG,
    HIST_TAG: 'sos-hist-v1',
    beginDesktopInitiator,
    beginPhoneResponder,
    resumePhoneChannel,
    signSchnorrRaw,
    verifySchnorrRaw,
    verifySchnorrRawAsync,
    x25519Generate,
    x25519Shared,
    sessionKey,
    aeadSeal: seal,
    aeadOpen: open,
    DEFAULT_RELAYS,
  };
  window.SosMd2PairingSession = App.Md2PairingSession;
})(window);
