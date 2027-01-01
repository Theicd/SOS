/**
 * The Android app while its card is closed: when a person in the contact list asks for a direct link or sends a file,
 * the app wakes this page, which answers, receives the file straight from that person and puts it in the conversation.
 * The chat code is loaded only at the first request. Nothing is sent from here on its own: no "read", no "online", no calls.
 */
(function () {
  const shell = window.SosBackground;
  if (window.__sosBackgroundPage !== true || typeof shell?.takeSignals !== 'function') return;
  const App = window.NostrApp || (window.NostrApp = {});
  const REST_MS = 3 * 60 * 1000;   // a link that nobody uses is closed, so the phone can sleep
  const ANSWER_MS = 40 * 1000;     // time for the other side to answer after it woke the phone
  const LOOK_MS = 5000;
  const log = (...a) => console.log('[CHAT-BG]', ...a);

  let chat = null;
  let askedAt = 0;
  let looking = null;
  let reading = false;
  let busy = false;

  async function until(ok, ms) {
    const end = Date.now() + ms;
    while (!ok()) {
      if (Date.now() > end) return false;
      await new Promise((r) => setTimeout(r, 150));
    }
    return true;
  }

  function load(tag) {
    return new Promise((done) => {
      const s = document.createElement('script');
      s.async = false;
      s.onload = s.onerror = done;
      s.src = tag.getAttribute('src');
      document.body.appendChild(s);
    });
  }

  async function openChat() {
    await until(() => App.pool && App.publicKey && App.SosCryptoSigner?.hasIdentityKey?.() && window.SosAccountSession, 30000);
    await Promise.all([...document.getElementById('chatScripts').content.querySelectorAll('script')].map(load));
    await App.chatStateReady;
    App.subscribeChat?.('message', arrived);
    App.dataChannel.init();
    log('ready');
  }

  /** A file that came straight from a person is not on any server, so nobody else tells the user about it. */
  async function arrived(change) {
    const m = change?.message;
    if (!m || m.direction !== 'incoming' || !String(m.id || '').startsWith('p2p-recv-')) return;
    await App.flushChatPersist?.();
    const type = String(m.attachment?.type || '');
    const text = type.startsWith('image/') ? 'תמונה' : type.startsWith('video/') ? 'סרטון' : type.startsWith('audio/') ? 'הודעה קולית' : 'קובץ';
    log('file received');
    try { shell.fileArrived(String(change.peer || m.from), text, String(m.id)); } catch (_) {}
  }

  function links() {
    return [...(App.dataChannel?._peers || new Map())].filter(([, s]) => s.dc || s.pc || s.passiveT);
  }

  function look() {
    const now = Date.now();
    links().forEach(([peer, s]) => {
      if (s.dc?.readyState !== 'open' || App.hasActiveChatFileTransfer?.(peer)) return;
      if (now - Math.max(s.openAt || 0, s.usedAt || 0) > REST_MS) {
        log('nobody uses the link, closed');
        App.dataChannel.rest(peer);
      }
    });
    const on = now - askedAt < ANSWER_MS || links().length > 0 || App.hasActiveChatFileTransfer?.() === true;
    if (on || busy) try { shell.linkBusy(on); } catch (_) {}
    busy = on;
    if (!on) {
      clearInterval(looking);
      looking = null;
    }
  }

  /** The app calls this when a signal waits. */
  window.sosBackgroundSignal = async function () {
    if (reading) return;
    reading = true;
    try {
      for (;;) {
        const list = JSON.parse(shell.takeSignals() || '[]');
        if (!list.length) return;
        askedAt = Date.now();
        busy = true;
        if (!looking) looking = setInterval(look, LOOK_MS);
        if (!chat) chat = openChat();
        await chat;
        for (const signal of list) {
          const peer = String(signal?.pubkey || '');
          if (await App.ChatConsent.allowsAsync(peer)) await App.dataChannel.ingestRelaySignal(signal);
          else shell.refuse(peer); // not a contact: the phone does not wake for it again today
        }
      }
    } catch (err) {
      log('failed', err?.message || err);
    } finally {
      reading = false;
    }
  };
  window.addEventListener('load', () => window.sosBackgroundSignal());
})();
