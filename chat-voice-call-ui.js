/* __F2B_AWAIT_WRAPPED__ */
// חלק שיחות קול (chat-voice-call-ui.js) – ממשק משתמש לשיחות קוליות בסגנון וואטסאפ
(function initChatVoiceCallUI(window) {
  const App = window.NostrApp || (window.NostrApp = {});
  const doc = window.document;

  let callDialog = null;
  let remoteAudioElement = null;
  let callTimer = null;
  let timerInterval = null;
  // חלק שיחות קול (chat-voice-call-ui.js) – קבצי צלילי שיחה (MP3): חיוג למחייג + צלצול למקבל | HYPER CORE TECH
  const DIALTONE_MP3_URL = 'https://npub1hwja2gw0m3kmehwp22rtfu7larrt8tnx4lyqhxp4nzu7jxzzj3wqwl9uc9.blossom.band/61924ef011f5b03e4ec49f0f9c9ac32361419607bd5c52f879bc8d0dd4938107.mp3';
  const RINGTONE_MP3_URL = 'https://npub1hwja2gw0m3kmehwp22rtfu7larrt8tnx4lyqhxp4nzu7jxzzj3wqwl9uc9.blossom.band/2c9aa92402a15e51f2a9dc542f5ce6a7c11e36065eb223f343e0d0bfe07de34d.mp3';
  const WAITING_TONE_MP3_URL = 'https://assets.mixkit.co/sfx/download/mixkit-correct-answer-tone-2870.wav'; // צליל קצר לשיחה ממתינה
  // חלק שיחות קול (chat-voice-call-ui.js) – אובייקטי אודיו לצלילים + priming ל-autoplay | HYPER CORE TECH
  let dialtoneAudio = null;
  let ringtoneAudio = null;
  let audioStoppedSession = '';

  function callSessionId() {
    try {
      const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
      return st && st.callSessionId ? String(st.callSessionId) : '';
    } catch (_e) {
      return '';
    }
  }

  function callIsConnected() {
    try {
      const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
      return !!(st && (st.callPhase === 'CONNECTED' || st.rtpBothWays === true));
    } catch (_e) {
      return false;
    }
  }

  function displayAccountPeer(peerPubkey) {
    const pk = String(peerPubkey || '').toLowerCase();
    const Session = window.SosAccountSession;
    if (Session && typeof Session.verifiedAccountOf === 'function') {
      const owner = String(Session.verifiedAccountOf(pk) || '').toLowerCase();
      if (/^[0-9a-f]{64}$/.test(owner)) return owner;
    }
    return pk;
  }

  function callDisplayName(contact) {
    const name = contact && contact.name ? String(contact.name).trim() : '';
    if (!name || name === 'משתמש' || /^משתמש\s+[0-9a-f]{6,}$/i.test(name)) return 'SOS';
    return name;
  }

  function displayCallContact(peerPubkey) {
    const account = displayAccountPeer(peerPubkey);
    const contacts = App.chatState && App.chatState.contacts;
    if (!contacts || typeof contacts.get !== 'function') return null;
    return contacts.get(account) || contacts.get(String(peerPubkey || '').toLowerCase()) || null;
  }
  let tonePrimerAudio = null;
  let toneAudioPrimed = false;
  let waitingToneAudio = null;
  // חלק שיחות קול (chat-voice-call-ui.js) – התראות מערכת לשיחה נכנסת (Notification API) | HYPER CORE TECH
  let incomingCallNotification = null;
  let notificationPermissionLastRequestedAt = 0;
  // חלק שיחות קול (chat-voice-call-ui.js) – רישום Service Worker להתראות שיחה נכנסת עם פעולות | HYPER CORE TECH
  let voiceCallServiceWorkerRegisterAttempted = false;
  // חלק שיחות קול (chat-voice-call-ui.js) – בחירת התקן פלט לשיחת קול (setSinkId/selectAudioOutput) | HYPER CORE TECH
  let selectedOutputDeviceId = null;
  // חלק שיחות קול (chat-voice-call-ui.js) – שמירת offer נכנס מקומית לתהליך קבלה
  let incomingOffer = null;
  let incomingOfferPeer = null;
  /** Peer whose authenticated ring intent is showing before its offer arrived. */
  let ringOnlyPeer = null;
  const RING_ACCEPT_OFFER_WAIT_MS = 15000;
  // חלק שיחות קול (chat-voice-call-ui.js) – שומר את ה-peer הפעיל כדי לסגור UI בצורה מדויקת בעת ניתוק/ביטול | HYPER CORE TECH
  let activePeerPubkey = null;
  // חלק שיחות קול (chat-voice-call-ui.js) – דגל: המשתמש דחה את השיחה באופן יזום (לא לרשום כ-missed) | HYPER CORE TECH
  let userDeclinedCall = false;
  // חלק שיחות קול (chat-voice-call-ui.js) – שמירת מצב פאנל הצ'אט לפני פתיחת שיחה כדי להחזיר אותו בסיום | HYPER CORE TECH
  let chatPanelWasOpen = false;
  let chatActiveContactBeforeCall = null;

  // חלק שיחות קול (chat-voice-call-ui.js) – יצירת אלמנט אודיו מרוחק
  function createRemoteAudioElement() {
    if (remoteAudioElement) return remoteAudioElement;

    const audio = doc.createElement('audio');
    audio.id = 'voiceCallRemoteAudio';
    audio.autoplay = true;
    // חלק שיחות קול (chat-voice-call-ui.js) – playsinline לתאימות מובייל/‏PWA | HYPER CORE TECH
    audio.playsInline = true;
    audio.setAttribute('playsinline', '');
    audio.style.display = 'none';
    doc.body.appendChild(audio);
    remoteAudioElement = audio;
    return audio;
  }

  // חלק שיחה ממתינה (chat-voice-call-ui.js) – צליל קצר במקום צלצול בעת שיחה פעילה | HYPER CORE TECH
  function playWaitingTone() {
    try {
      if (!waitingToneAudio) {
        waitingToneAudio = new Audio(WAITING_TONE_MP3_URL);
        waitingToneAudio.preload = 'auto';
        waitingToneAudio.volume = 0.55;
      }
      waitingToneAudio.currentTime = 0;
      waitingToneAudio.play()?.catch(() => {});
    } catch (_) {}
  }
  function stopWaitingTone() {
    try {
      if (waitingToneAudio) {
        waitingToneAudio.pause();
        waitingToneAudio.currentTime = 0;
      }
    } catch (_) {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – פורמט זמן שיחה
  function formatCallDuration(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  function markCallUiActive(active) {
    try {
      if (active) {
        doc.body.classList.add('sos-call-active');
        window.__sosIncomingCallActive = true;
        pauseFeedQueueLikeChat();
      } else {
        clearCallOverlayFlags();
      }
    } catch (_) {}
  }

  /** ניקוי דגלים שמסתירים את דף השיחות אחרי שיחה | HYPER CORE TECH */
  function clearCallOverlayFlags() {
    try {
      doc.body.classList.remove('sos-call-active', 'sos-deeplink-chat');
      window.__sosIncomingCallActive = false;
      document.documentElement.removeAttribute('data-sos-deeplink');
    } catch (_) {}
    try {
      if (typeof App.clearSosDeepLinkFlags === 'function') App.clearSosDeepLinkFlags();
    } catch (_) {}
  }

  // An offer kept on the phone is usable only with the session it belongs to, while that call is alive,
  // and only when no newer signal is still waiting to be read.
  function keptOfferIsUsable(offer) {
    if (!window.SosNativeShell) return true;
    const sid = String(offer?.sessionId || '');
    if (sid.length < 16) return false;
    try { if (typeof App.isCallSessionTerminal === 'function' && App.isCallSessionTerminal(sid)) return false; } catch (_) {}
    try { if (Number(window.SosNativeShell.peekPendingSecureWrapCount?.()) > 0) return false; } catch (_) {}
    return true;
  }

  function persistIncomingOffer(peerPubkey, offer) {
    try {
      const hit = App.CallSignalE2ee?.getCachedSecureOffer?.(String(peerPubkey || '').toLowerCase());
      if (hit && hit.sessionId && hit.offer?.sdp && hit.offer.sdp === offer?.sdp) offer = Object.assign({}, offer, { sessionId: String(hit.sessionId) });
    } catch (_) {}
    try {
      const peer = String(peerPubkey || '').toLowerCase();
      sessionStorage.setItem('sos_pending_voice_offer', JSON.stringify({
        peer, callType: 'voice', offer, savedAt: Date.now()
      }));
    } catch (_) {}
    try {
      if (typeof App.nativeCacheIncomingCallOffer === 'function') {
        App.nativeCacheIncomingCallOffer(peerPubkey, 'voice', offer);
      }
    } catch (_) {}
  }

  function clearPersistedIncomingOffer() {
    try { sessionStorage.removeItem('sos_pending_voice_offer'); } catch (_) {}
    try {
      if (typeof App.nativeClearIncomingCallOffer === 'function') App.nativeClearIncomingCallOffer();
    } catch (_) {}
  }

  function restoreIncomingOffer(peerPubkey, pendingOfferDetail) {
    if (incomingOffer && incomingOffer.type && incomingOffer.sdp) return incomingOffer;
    const tryParse = (parsed) => {
      if (!parsed) return null;
      try {
        const offerRaw = parsed.offer != null ? parsed.offer : parsed;
        const offer = typeof offerRaw === 'string' ? JSON.parse(offerRaw) : offerRaw;
        const peer = String(parsed.peer || peerPubkey || '').toLowerCase();
        if (!offer?.type || !offer?.sdp) return null;
        if (peerPubkey && peer && peer !== String(peerPubkey).toLowerCase()) return null;
        if (!keptOfferIsUsable(offer)) return null;
        incomingOffer = offer;
        incomingOfferPeer = peer || String(peerPubkey || '').toLowerCase() || incomingOfferPeer;
        return offer;
      } catch (_) {
        return null;
      }
    };
    try {
      if (pendingOfferDetail) {
        const parsed = typeof pendingOfferDetail === 'string' ? JSON.parse(pendingOfferDetail) : pendingOfferDetail;
        const ok = tryParse(parsed);
        if (ok) return ok;
      }
    } catch (_) {}
    try {
      if (typeof App.nativeGetIncomingCallOffer === 'function') {
        const ok = tryParse(App.nativeGetIncomingCallOffer());
        if (ok) return ok;
      }
    } catch (_) {}
    try {
      const raw = sessionStorage.getItem('sos_pending_voice_offer');
      if (raw) {
        const ok = tryParse(JSON.parse(raw));
        if (ok) return ok;
      }
    } catch (_) {}
    return null;
  }

  // חלק APK – פענוח EVENT גולמי שנשמר ב-native כשהמסך היה כבוי | HYPER CORE TECH
  async function hydrateOfferFromNativeRawEvent(peerPubkey, pendingRawEventDetail) {
    if (incomingOffer && incomingOffer.type && incomingOffer.sdp) {
      try {
        const api = App.CallSignalE2ee;
        const cached = api && typeof api.getCachedSecureOffer === 'function'
          ? api.getCachedSecureOffer(String(peerPubkey || '').toLowerCase())
          : null;
        const sid = cached && cached.sessionId ? String(cached.sessionId) : '';
        if (sid && typeof App.isCallSessionTerminal === 'function' && App.isCallSessionTerminal(sid)) {
          incomingOffer = null;
          incomingOfferPeer = null;
          console.log('CALL_STALE_OFFER_APPLY_BLOCK reason=tombstoned');
          return null;
        }
      } catch (_) {}
      return incomingOffer;
    }
    const peerWanted = String(peerPubkey || '').toLowerCase();
    // The verified offer of this person may have arrived while Answer was already running.
    try {
      const api = App.CallSignalE2ee;
      const hit = api && typeof api.getCachedSecureOffer === 'function' ? api.getCachedSecureOffer(peerWanted) : null;
      if (hit && hit.media === 'voice' && hit.offer?.type && hit.offer?.sdp && String(hit.sessionId || '').length >= 16) {
        incomingOffer = hit.offer;
        incomingOfferPeer = peerWanted;
        console.log('CALL_HYDRATE_SECURE');
        return incomingOffer;
      }
    } catch (_) {}

    const trySecureUnwrap = async (eventObj) => {
      if (!eventObj || eventObj.kind !== 1059) return null;
      const api = App.CallSignalE2ee;
      if (!api) return null;
      // Prefer cache from authoritative dispatch (avoids second unwrap / replay race).
      try {
        if (typeof api.getCachedSecureOffer === 'function') {
          const cached = api.getCachedSecureOffer(peerWanted);
          if (cached && cached.media === 'voice' && cached.offer?.type && cached.offer?.sdp) {
            if (cached.sessionId && typeof App.isCallSessionTerminal === 'function'
              && App.isCallSessionTerminal(cached.sessionId)) {
              console.log('CALL_STALE_OFFER_APPLY_BLOCK reason=tombstoned');
              return null;
            }
            incomingOffer = cached.offer;
            incomingOfferPeer = peerWanted || incomingOfferPeer;
            persistIncomingOffer(incomingOfferPeer, cached.offer);
            console.log('CALL_HYDRATE_SECURE');
            return { offer: cached.offer, peer: peerWanted, media: 'voice', sessionId: cached.sessionId };
          }
        }
      } catch (_) {}
      if (!App.SosCryptoSigner?.hasIdentityKey() || !App.publicKey) return null;
      if (typeof api.dispatchGiftWrappedCallSignal === 'function') {
        const r = await api.dispatchGiftWrappedCallSignal(eventObj);
        if (r && (r.status === 'invalid_offer' || r.action === 'tombstone_drop')) return null;
        const cached = typeof api.getCachedSecureOffer === 'function' ? api.getCachedSecureOffer(peerWanted) : null;
        if (cached && cached.media === 'voice' && cached.offer?.type && cached.offer?.sdp) {
          if (cached.sessionId && typeof App.isCallSessionTerminal === 'function'
            && App.isCallSessionTerminal(cached.sessionId)) {
            console.log('CALL_STALE_OFFER_APPLY_BLOCK reason=tombstoned');
            return null;
          }
          incomingOffer = cached.offer;
          incomingOfferPeer = peerWanted || incomingOfferPeer;
          persistIncomingOffer(incomingOfferPeer, cached.offer);
          console.log('CALL_HYDRATE_SECURE');
          return { offer: cached.offer, peer: peerWanted, media: 'voice', sessionId: cached.sessionId };
        }
      }
      return null;
    };

    const tryDecryptEvent = async (eventObj) => {
      if (!eventObj || typeof eventObj !== 'object') return null;
      // Prefer Gift Wrap path for kind 1059.
      const secure = await trySecureUnwrap(eventObj);
      if (secure) return secure.offer;
      // LEGACY_READ_ONLY: NIP-04 direct 25050
      const peer = String(eventObj.pubkey || '').toLowerCase();
      if (peerWanted && peer && peer !== peerWanted) return null;
      if (!eventObj.content || !App.SosCryptoSigner?.hasIdentityKey() || !window.NostrTools?.nip04) return null;
      try {
        const decrypted = await await Promise.resolve(App.SosCryptoSigner.nip04Decrypt(
          peer,
          eventObj.content
        ));
        let offer = decrypted ? JSON.parse(decrypted) : null;
        if (offer && offer.offer && !offer.type && !offer.sdp) offer = offer.offer;
        if (!offer?.type || !offer?.sdp) return null;
        incomingOffer = offer;
        incomingOfferPeer = peer || peerWanted || incomingOfferPeer;
        persistIncomingOffer(incomingOfferPeer, offer);
        console.log('CALL_HYDRATE_LEGACY');
        try {
          if (eventObj.id && App.voiceCall && typeof App.voiceCall.markEventProcessed === 'function') {
            App.voiceCall.markEventProcessed(eventObj.id);
          }
        } catch (_) {}
        return offer;
      } catch (err) {
        console.warn('CALL_HYDRATE_FAIL');
        return null;
      }
    };

    const unwrap = (raw) => {
      if (!raw) return null;
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed?.event) {
          const ev = typeof parsed.event === 'string' ? JSON.parse(parsed.event) : parsed.event;
          return { meta: parsed, event: ev };
        }
        if (parsed?.pubkey && parsed?.content) return { meta: null, event: parsed };
      } catch (_) {}
      return null;
    };

    try {
      if (pendingRawEventDetail) {
        const pack = unwrap(pendingRawEventDetail);
        if (pack) {
          const ok = await tryDecryptEvent(pack.event);
          if (ok) return ok;
        }
      }
    } catch (_) {}

    try {
      let pack = null;
      if (typeof App.nativeGetIncomingCallRawEvent === 'function') {
        pack = unwrap(App.nativeGetIncomingCallRawEvent());
      } else {
        const bridge = window.SosNativeShell;
        if (bridge && typeof bridge.getIncomingCallRawEvent === 'function') {
          pack = unwrap(bridge.getIncomingCallRawEvent());
        }
      }
      if (pack) {
        const ok = await tryDecryptEvent(pack.event);
        if (ok) return ok;
      }
    } catch (_) {}

    return null;
  }

  async function ensureMicReady() {
    try {
      if (typeof App.nativeRequestMediaPermissions === 'function') {
        App.nativeRequestMediaPermissions(false);
      } else {
        const bridge = window.SosNativeShell;
        if (bridge && typeof bridge.requestMediaPermissions === 'function') {
          bridge.requestMediaPermissions(false);
        }
      }
    } catch (_) {}
    // Allowed already: a page that is just coming to the front can turn this short wait into 2 seconds.
    try {
      const shell = window.SosNativeShell;
      if (shell && typeof shell.hasMicPermission === 'function' && shell.hasMicPermission()) return;
    } catch (_) {}
    // קצר מאוד – הרשאות אמורות להיות מוכנות מחימום בזמן צלצול | HYPER CORE TECH
    await new Promise((r) => setTimeout(r, 40));
  }

  function pauseFeedQueueLikeChat() {
    try {
      if (typeof App.setFeedWarmupPaused === 'function') App.setFeedWarmupPaused(true);
    } catch (_) {}
  }

  function hideChatBehindCall() {
    try {
      document.documentElement.setAttribute('data-sos-deeplink', '1');
      document.body.classList.add('sos-call-active');
      window.__sosIncomingCallActive = true;
      document.body.classList.remove('videos-boot-loading', 'sos-deeplink-chat');
    } catch (_) {}
    pauseFeedQueueLikeChat();
    try {
      if (typeof App.closeChatPanel === 'function') App.closeChatPanel();
    } catch (_) {}
    try {
      if (typeof App.releaseBootForDeepLink === 'function') {
        App.releaseBootForDeepLink('incoming-call');
      }
    } catch (_) {}
  }

  function bindCallIdentity(peerPubkey, root) {
    const pk = String(peerPubkey || '').toLowerCase();
    const paint = () => {
      if (!root || String(activePeerPubkey || '').toLowerCase() !== pk) return;
      const contact = App.chatState && App.chatState.contacts && App.chatState.contacts.get(pk);
      if (contact && typeof App.paintCallContact === 'function') App.paintCallContact(root, contact);
    };
    if (typeof App.subscribeChat === 'function') {
      try { App.subscribeChat('contacts', paint); } catch (_e) {}
    }
    if (typeof App.resolveCallContact === 'function') {
      Promise.resolve(App.resolveCallContact(pk)).then((contact) => {
        if (!root || String(activePeerPubkey || '').toLowerCase() !== pk) return;
        if (contact && typeof App.paintCallContact === 'function') App.paintCallContact(root, contact);
      }).catch(() => {});
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – יצירת דיאלוג שיחה
  function createCallDialog(peerPubkey, isIncoming, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const autoAnswering = !!opts.autoAnswering;
    // הסרת דיאלוג קיים
    if (callDialog) {
      callDialog.remove();
    }

    activePeerPubkey = peerPubkey;
    markCallUiActive(true);
    if (autoAnswering) hideChatBehindCall();

    const contact = displayCallContact(peerPubkey);
    const name = callDisplayName(contact);
    const initials = contact?.initials || 'מש';
    const picture = contact?.picture || '';
    const showAccept = isIncoming && !autoAnswering;
    const topTitle = autoAnswering ? 'מתחבר לשיחה' : (isIncoming ? 'שיחה נכנסת' : 'מתחיל שיחת קול');
    const topSub = autoAnswering ? 'מקבל את השיחה...' : (isIncoming ? 'לחץ ענה כדי להתחבר' : 'ממתין לתשובה...');
    const statusText = autoAnswering ? 'מתחבר...' : (isIncoming ? 'מחייג אליך...' : 'מחייג...');

    // חלק שיחות קול (chat-voice-call-ui.js) – עיצוב מסך מלא כמו שיחת וידיאו עם כותרת עליונה | HYPER CORE TECH
    callDialog = doc.createElement('div');
    callDialog.id = 'voiceCallDialog';
    callDialog.className = isIncoming || autoAnswering
      ? 'voice-call-dialog voice-call-dialog--incoming'
      : 'voice-call-dialog';
    if (autoAnswering) callDialog.classList.add('voice-call-dialog--auto-answer');
    callDialog.innerHTML = `
      <div class="voice-call-dialog__backdrop"></div>
      <div class="voice-call-dialog__content">
        <div class="voice-call-dialog__topbar">
          <h2 class="voice-call-dialog__topbar-title">${topTitle}</h2>
          <p class="voice-call-dialog__topbar-sub">${topSub}</p>
        </div>
        <div class="voice-call-dialog__header">
          <div class="voice-call-dialog__avatar">
            ${picture ? `<img src="${App.escapeHtml(String(picture))}" alt="${App.escapeHtml(String(name))}">` : `<span>${initials}</span>`}
          </div>
          <h3 class="voice-call-dialog__name">${App.escapeHtml(String(name))}</h3>
          <p class="voice-call-dialog__status">${statusText}</p>
          <p class="voice-call-dialog__timer" hidden>0:00</p>
        </div>
        <div class="voice-call-dialog__actions">
          ${showAccept ? `
            <button type="button" class="voice-call-dialog__btn voice-call-dialog__btn--accept" data-action="accept">
              <i class="fa-solid fa-phone"></i>
              <span>ענה</span>
            </button>
          ` : ''}
          <button type="button" class="voice-call-dialog__btn voice-call-dialog__btn--mute" data-action="mute">
            <i class="fa-solid fa-microphone"></i>
            <span>השתק</span>
          </button>
          <button type="button" class="voice-call-dialog__btn voice-call-dialog__btn--speaker" data-action="speaker">
            <i class="fa-solid fa-volume-high"></i>
            <span>רמקול</span>
          </button>
          <button type="button" class="voice-call-dialog__btn voice-call-dialog__btn--end" data-action="end">
            <i class="fa-solid fa-phone-slash"></i>
            <span>${isIncoming && !autoAnswering ? 'דחה' : 'נתק'}</span>
          </button>
        </div>
      </div>
    `;

    doc.body.appendChild(callDialog);

    // חיבור אירועים
    const acceptBtn = callDialog.querySelector('[data-action="accept"]');
    const muteBtn = callDialog.querySelector('[data-action="mute"]');
    const speakerBtn = callDialog.querySelector('[data-action="speaker"]');
    const endBtn = callDialog.querySelector('[data-action="end"]');

    if (acceptBtn) {
      acceptBtn.addEventListener('click', () => handleAcceptCall(peerPubkey));
    }

    if (muteBtn) {
      muteBtn.addEventListener('click', handleToggleMute);
    }

    if (speakerBtn) {
      speakerBtn.addEventListener('click', handleSelectOutputDevice);
    }

    if (endBtn) {
      endBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleEndCall();
      });
    }

    bindCallIdentity(peerPubkey, callDialog);

    callTimer = callDialog.querySelector('.voice-call-dialog__timer');

    return callDialog;
  }

  function markUiAutoAnswering() {
    if (!callDialog) return;
    try {
      const acceptBtn = callDialog.querySelector('[data-action="accept"]');
      if (acceptBtn) acceptBtn.remove();
      const endSpan = callDialog.querySelector('[data-action="end"] span');
      if (endSpan) endSpan.textContent = 'נתק';
      const topTitle = callDialog.querySelector('.voice-call-dialog__topbar-title');
      if (topTitle) topTitle.textContent = 'מתחבר לשיחה';
      const topSub = callDialog.querySelector('.voice-call-dialog__topbar-sub');
      if (topSub) topSub.textContent = 'מקבל את השיחה...';
      updateCallStatus('מתחבר...');
      callDialog.classList.add('voice-call-dialog--auto-answer');
    } catch (_) {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – עדכון סטטוס שיחה והסתרת כותרת עליונה בעת חיבור | HYPER CORE TECH
  function updateCallStatus(status) {
    if (!callDialog) return;
    // Setup steps that finish after the line is up must not take the status back
    try { if (status === 'מתחבר...' && App.voiceCall?.getState?.()?.isCallActive) return; } catch (_) {}

    const statusEl = callDialog.querySelector('.voice-call-dialog__status');
    if (statusEl) {
      const other = status === 'מחובר' && window.SosLang && window.SosLang.lang !== 'he';
      statusEl.textContent = other ? window.SosLang.t('השיחה מחוברת') : status;
    }

    // הסתרת הכותרת העליונה כשהשיחה מתחברת
    const topbar = callDialog.querySelector('.voice-call-dialog__topbar');
    if (topbar) {
      if (status === 'מחובר') {
        topbar.setAttribute('hidden', '');
      } else {
        topbar.removeAttribute('hidden');
        // עדכון טקסט הכותרת בהתאם לסטטוס
        const topbarSub = topbar.querySelector('.voice-call-dialog__topbar-sub');
        if (topbarSub) {
          if (status === 'מתחבר...') {
            topbarSub.textContent = 'מתחבר...';
          } else if (status === 'מחייג...') {
            topbarSub.textContent = 'ממתין לתשובה...';
          }
        }
      }
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – התחלת טיימר שיחה
  function startCallTimer() {
    if (!callDialog || !callTimer) return;

    const state = App.voiceCall?.getState();
    if (!state || !state.callStartTime) return;

    callTimer.removeAttribute('hidden');
    
    if (timerInterval) {
      clearInterval(timerInterval);
    }

    timerInterval = setInterval(() => {
      const elapsed = Date.now() - state.callStartTime;
      callTimer.textContent = formatCallDuration(elapsed);
    }, 1000);
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – עצירת טיימר
  function stopCallTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – הצגת כפתור השתקה
  function showMuteButton() {
    if (!callDialog) return;

    const muteBtn = callDialog.querySelector('[data-action="mute"]');
    if (muteBtn) {
      muteBtn.removeAttribute('hidden');
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – הצגת כפתור רמקול/בחירת פלט רק כשנתמך (בלי הפעלה אוטומטית) | HYPER CORE TECH
  function isOutputDeviceSelectionSupported() {
    const audio = remoteAudioElement || createRemoteAudioElement();
    const canSetSinkId = !!(audio && typeof audio.setSinkId === 'function');
    const canSelectOutput = !!(navigator.mediaDevices && typeof navigator.mediaDevices.selectAudioOutput === 'function');
    const canEnumerate = !!(navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function');
    return canSetSinkId && (canSelectOutput || canEnumerate);
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – AudioSession (בעיקר iOS Safari) להחלפת רמקול/אפרכסת כשאין setSinkId | HYPER CORE TECH
  function isAudioSessionTypeSupported() {
    try {
      const session = navigator && navigator.audioSession ? navigator.audioSession : null;
      return !!(session && ('type' in session));
    } catch {
      return false;
    }
  }

  function getAudioSessionTypeSafely() {
    try {
      if (!isAudioSessionTypeSupported()) return null;
      return navigator.audioSession.type || null;
    } catch {
      return null;
    }
  }

  function setAudioSessionTypeSafely(type) {
    try {
      if (!isAudioSessionTypeSupported()) return;
      navigator.audioSession.type = type;
    } catch {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – החלפת מצב רמקול/אפרכסת עם AudioSession (iOS) או setSinkId (Desktop) | HYPER CORE TECH
  function toggleSpeakerMode() {
    speakerModeActive = !speakerModeActive;
    const audio = remoteAudioElement || createRemoteAudioElement();

    // ניסיון עם AudioSession (iOS Safari)
    if (isAudioSessionTypeSupported()) {
      const next = speakerModeActive ? 'playback' : 'play-and-record';
      setAudioSessionTypeSafely(next);
      return;
    }

    // ניסיון עם setSinkId (Chrome/Edge Desktop)
    if (audio && typeof audio.setSinkId === 'function') {
      try {
        const targetId = speakerModeActive ? 'default' : 'communications';
        const p = audio.setSinkId(targetId);
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
  }

  function showSpeakerButton() {
    if (!callDialog) return;
    const speakerBtn = callDialog.querySelector('[data-action="speaker"]');
    if (!speakerBtn) return;
    speakerBtn.removeAttribute('hidden');
    updateSpeakerButtonUI();
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – עדכון UI כפתור רמקול לפי מצב נוכחי | HYPER CORE TECH
  function updateSpeakerButtonUI() {
    if (!callDialog) return;
    const speakerBtn = callDialog.querySelector('[data-action="speaker"]');
    if (!speakerBtn) return;

    const icon = speakerBtn.querySelector('i');
    const text = speakerBtn.querySelector('span');
    if (!text) return;

    if (selectedOutputDeviceId) {
      text.textContent = 'פלט נבחר';
      return;
    }

    // עדכון טקסט ואייקון לפי מצב רמקול
    if (speakerModeActive) {
      text.textContent = 'אפרכסת';
      if (icon) icon.className = 'fa-solid fa-volume-high';
      speakerBtn.classList.add('is-speaker-on');
    } else {
      text.textContent = 'רמקול';
      if (icon) icon.className = 'fa-solid fa-volume-low';
      speakerBtn.classList.remove('is-speaker-on');
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – מצב רמקול פעיל (true = רמקול, false = אפרכסת) | HYPER CORE TECH
  let speakerModeActive = false;

  function applyOutputDeviceIdToMediaElement(el, deviceId) {
    if (!el || typeof el.setSinkId !== 'function') return;
    try {
      const targetId = deviceId || 'default';
      const p = el.setSinkId(targetId);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – הגדרת ברירת מחדל לאפרכסת בתחילת שיחה (setSinkId או AudioSession) | HYPER CORE TECH
  function setDefaultEarpieceOutput() {
    speakerModeActive = false;
    const audio = remoteAudioElement || createRemoteAudioElement();
    // ניסיון להגדיר communications (אפרכסת) בדפדפנים שתומכים
    if (audio && typeof audio.setSinkId === 'function') {
      try {
        const p = audio.setSinkId('communications');
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // אם communications לא נתמך, נשאר ב-default
            try { audio.setSinkId('default'); } catch {}
          });
        }
      } catch {}
    }
  }

  function applySelectedOutputDeviceToAllMediaElements() {
    const audioEls = [
      remoteAudioElement,
      dialtoneAudio,
      ringtoneAudio,
      tonePrimerAudio
    ].filter(Boolean);

    audioEls.forEach((el) => applyOutputDeviceIdToMediaElement(el, selectedOutputDeviceId));
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – איפוס בחירת פלט ומצב רמקול בסיום שיחה | HYPER CORE TECH
  function resetOutputDeviceSelection() {
    selectedOutputDeviceId = null;
    speakerModeActive = false;
    applySelectedOutputDeviceToAllMediaElements();
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – טיפול בלחיצה על כפתור רמקול: החלפת מצב פשוטה | HYPER CORE TECH
  function handleSelectOutputDevice() {
    toggleSpeakerMode();
    updateSpeakerButtonUI();
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – סגירת דיאלוג
  function closeCallDialog() {
    stopCallTimer();

    // חלק שיחות קול (chat-voice-call-ui.js) – סגירת התראת מערכת (אם קיימת) בעת סגירת ה-UI | HYPER CORE TECH
    closeIncomingCallNotification();

    // חלק שיחות קול (chat-voice-call-ui.js) – איפוס בחירת פלט כדי ששיחה הבאה תתחיל בברירת מחדל (לא רמקול אוטומטי) | HYPER CORE TECH
    resetOutputDeviceSelection();

    // חלק שיחות קול (chat-voice-call-ui.js) – ניקוי offer ו-peer ודגל דחייה כדי למנוע קבלה של הצעה ישנה לאחר סגירה | HYPER CORE TECH
    incomingOffer = null;
    incomingOfferPeer = null;
    ringOnlyPeer = null;
    activePeerPubkey = null;
    userDeclinedCall = false;
    clearPersistedIncomingOffer();
    markCallUiActive(false);
    try {
      window.__sosWarmPreparedPeer = '';
      window.__sosAcceptInFlight = false;
      window.__sosAcceptInFlightPeer = '';
      window.__sosAcceptSucceededPeer = '';
      window.__sosNativePendingAnswer = null;
    } catch (_) {}

    if (callDialog) {
      callDialog.remove();
      callDialog = null;
    }

    callTimer = null;

    // חלק שיחות קול (chat-voice-call-ui.js) – החזרת מצב פאנל הצ'אט לאחר סיום השיחה | HYPER CORE TECH
    restoreChatPanelState();
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – שמירת מצב פאנל הצ'אט לפני פתיחת שיחה | HYPER CORE TECH
  function saveChatPanelState() {
    const chatPanel = doc.getElementById('chatPanel');
    chatPanelWasOpen = chatPanel && !chatPanel.hasAttribute('hidden');
    chatActiveContactBeforeCall = App.chatState?.activeContact || App.getActiveChatContact?.() || null;
    console.log('[VOICE] Saved chat panel state:', { open: chatPanelWasOpen, contact: chatActiveContactBeforeCall?.slice?.(0, 8) });
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – החזרת מצב פאנל הצ'אט לאחר סיום השיחה | HYPER CORE TECH
  function restoreChatPanelState() {
    // קודם מנקים דגלי שיחה – בלי זה #chatPanel נשאר display:none | HYPER CORE TECH
    clearCallOverlayFlags();

    const contactToRestore = chatActiveContactBeforeCall;
    chatPanelWasOpen = false;
    chatActiveContactBeforeCall = null;

    console.log('[VOICE] restoreChatPanelState → open chats list', {
      contact: contactToRestore ? String(contactToRestore).slice(0, 8) : null
    });

    // תמיד חוזרים לדף שיחות (כמו כפתור שיחות) – מונע מסך ריק אחרי שיחה נכנסת | HYPER CORE TECH
    setTimeout(() => {
      clearCallOverlayFlags();

      const chatPanel = doc.getElementById('chatPanel');
      if (typeof App.toggleChatPanel === 'function') {
        App.toggleChatPanel(true);
      } else if (chatPanel) {
        chatPanel.removeAttribute('hidden');
        doc.body.classList.add('chat-overlay-open');
      }

      if (contactToRestore && typeof App.showChatConversation === 'function') {
        console.log('[VOICE] Showing conversation:', String(contactToRestore).slice(0, 8));
        App.showChatConversation(contactToRestore);
      } else if (typeof App.resetChatConversationView === 'function') {
        App.resetChatConversationView();
      }

      // מכינים את הפיד מחדש (LoadNug תקוע / כרטיסים מוסתרים) – play בלחיצת בית | HYPER CORE TECH
      try {
        if (typeof App.recoverFeedUiAfterCall === 'function') App.recoverFeedUiAfterCall('voice-restore');
        else if (typeof window.recoverFeedUiAfterCall === 'function') window.recoverFeedUiAfterCall('voice-restore');
      } catch (_) {}
    }, 150);
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – התראות מערכת לשיחה נכנסת (Notification API) | HYPER CORE TECH
  // חלק שיחות קול (chat-voice-call-ui.js) – רישום Service Worker כדי לאפשר פתיחת מסך שיחה מתוך ההתראה (ללא מענה אוטומטי) | HYPER CORE TECH
  function registerVoiceCallServiceWorkerIfSupported() {
    if (!('serviceWorker' in navigator)) return;
    if (!window.isSecureContext) return;
    if (voiceCallServiceWorkerRegisterAttempted) return;
    voiceCallServiceWorkerRegisterAttempted = true;
    try {
      const owner = window.SOSServiceWorker;
      if (!owner || typeof owner.register !== 'function') return;
      const p = owner.register();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  function getVoiceCallServiceWorkerRegistration() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    if (!window.isSecureContext) return Promise.resolve(null);
    try {
      return navigator.serviceWorker.getRegistration().catch(() => null);
    } catch {
      return Promise.resolve(null);
    }
  }

  function requestNotificationPermissionIfNeeded() {
    if (!('Notification' in window)) return;
    registerVoiceCallServiceWorkerIfSupported();
    try {
      if (window.Notification.permission !== 'default') return;

      const now = Date.now();
      if (notificationPermissionLastRequestedAt && (now - notificationPermissionLastRequestedAt) < 60000) return;
      notificationPermissionLastRequestedAt = now;

      if (window.Notification.permission === 'default') {
        const p = window.Notification.requestPermission();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch {}
  }

  function closeIncomingCallNotification() {
    if (incomingCallNotification) {
      try { incomingCallNotification.close(); } catch {}
      incomingCallNotification = null;
    }

    getVoiceCallServiceWorkerRegistration().then((reg) => {
      if (!reg || typeof reg.getNotifications !== 'function') return;
      return reg.getNotifications({ tag: 'voice-call-incoming' }).then((items) => {
        (items || []).forEach((n) => {
          try { n.close(); } catch {}
        });
      }).catch(() => {});
    }).catch(() => {});
  }

  function showIncomingCallNotification(peerPubkey) {
    try {
      const isHidden = !!doc.hidden || doc.visibilityState === 'hidden';
      const hasFocus = typeof doc.hasFocus === 'function' ? doc.hasFocus() : true;
      if (!isHidden && hasFocus) return;
      if (!('Notification' in window)) {
        try { console.log('CALL_BG_NOTIFY_SKIP media=voice reason=unsupported'); } catch (_) {}
        return;
      }
      if (window.Notification.permission !== 'granted') {
        try { console.log('CALL_BG_NOTIFY_SKIP media=voice reason=permission-' + window.Notification.permission); } catch (_) {}
        return;
      }

      closeIncomingCallNotification();
      registerVoiceCallServiceWorkerIfSupported();

      const contact = displayCallContact(peerPubkey);
      const name = callDisplayName(contact);
      const picture = contact?.picture || '';

      const baseOptions = {
        body: name,
        tag: 'voice-call-incoming',
        renotify: true
      };
      if (picture) baseOptions.icon = picture;
      try { baseOptions.requireInteraction = true; } catch {}

      const openUrl = `${window.location.origin}/videos.html?chat=${encodeURIComponent(peerPubkey)}&incomingCall=voice`;
      const swOptions = Object.assign({}, baseOptions, {
        vibrate: [400, 200, 400, 200, 400],
        actions: [
          { action: 'open', title: 'ענה / פתח שיחה' }
        ],
        data: {
          type: 'voice-call-incoming',
          peerPubkey: peerPubkey,
          incomingCall: 'voice',
          url: openUrl
        }
      });

      getVoiceCallServiceWorkerRegistration().then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          try {
            const p = reg.showNotification('שיחה נכנסת', swOptions);
            if (p && typeof p.then === 'function') {
              p.then(() => { try { console.log('CALL_BG_NOTIFY_SHOWN media=voice via=sw'); } catch (_) {} })
                .catch((e) => { try { console.log('CALL_BG_NOTIFY_FAIL media=voice via=sw err=' + ((e && e.name) || 'error')); } catch (_) {} });
            }
          } catch (e) {
            try { console.log('CALL_BG_NOTIFY_FAIL media=voice via=sw err=' + ((e && e.name) || 'error')); } catch (_) {}
          }
          return;
        }
        try { console.log('CALL_BG_NOTIFY_NO_SW media=voice'); } catch (_) {}

        incomingCallNotification = new window.Notification('שיחה נכנסת', baseOptions);
        incomingCallNotification.onclick = () => {
          try { window.focus(); } catch {}
          closeIncomingCallNotification();
          if (typeof App.resumeIncomingVoiceCallFromDeepLink === 'function') {
            App.resumeIncomingVoiceCallFromDeepLink(peerPubkey);
          } else if (!callDialog) {
            createCallDialog(peerPubkey, true);
          }
        };
      }).catch((e) => {
        try { console.log('CALL_BG_NOTIFY_FAIL media=voice via=page err=' + ((e && e.name) || 'error')); } catch (_) {}
        try {
          incomingCallNotification = new window.Notification('שיחה נכנסת', baseOptions);
          incomingCallNotification.onclick = () => {
            try { window.focus(); } catch {}
            closeIncomingCallNotification();
            if (typeof App.resumeIncomingVoiceCallFromDeepLink === 'function') {
              App.resumeIncomingVoiceCallFromDeepLink(peerPubkey);
            } else if (!callDialog) {
              createCallDialog(peerPubkey, true);
            }
          };
        } catch {}
      });
    } catch (err) {
      console.warn('Failed to show incoming call notification', err);
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – קבלת פעולה מהתראת Service Worker (פתיחת מסך שיחה ללא מענה אוטומטי) | HYPER CORE TECH
  function handleVoiceCallServiceWorkerMessage(event) {
    const data = event && event.data ? event.data : null;
    if (!data) return;
    if (data.type !== 'voice-call-notification-action' && !(data.type === 'sos-deeplink' && data.incomingCall === 'voice')) {
      return;
    }

    const peerPubkey = data.peerPubkey || data.chat || activePeerPubkey || incomingOfferPeer;
    if (!peerPubkey) return;

    closeIncomingCallNotification();
    try { window.focus(); } catch {}
    if (typeof App.resumeIncomingVoiceCallFromDeepLink === 'function') {
      App.resumeIncomingVoiceCallFromDeepLink(peerPubkey);
      return;
    }
    if (!callDialog) {
      createCallDialog(peerPubkey, true);
    }
  }

  function initVoiceCallServiceWorkerMessageHandling() {
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.addEventListener('message', handleVoiceCallServiceWorkerMessage);
    } catch {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – טיפול בלחיצה על כפתור שיחה
  async function handleStartCall(peerPubkey) {
    if (!App.voiceCall?.isSupported()) {
      alert('הדפדפן שלך לא תומך בשיחות קוליות');
      return;
    }

    // חלק שיחות קול (chat-voice-call-ui.js) – שמירת מצב פאנל הצ'אט לפני פתיחת שיחה | HYPER CORE TECH
    saveChatPanelState();

    // חלק שיחות קול (chat-voice-call-ui.js) – עצירת וידיאו ברקע כדי לא להפריע לשיחה | HYPER CORE TECH
    if (typeof App.pauseAllFeedVideos === 'function') {
      App.pauseAllFeedVideos();
    }

    // חלק שיחות קול (chat-voice-call-ui.js) – שיחה יוצאת: יצירת UI והתחלת טון חיוג בתוך מחוות המשתמש (autoplay) | HYPER CORE TECH
    if (!callDialog) {
      createCallDialog(peerPubkey, false);
    }

    updateCallStatus('מחייג...');
    resumeAudioIfNeeded();
    playDialtone();

    try {
      await App.voiceCall.start(peerPubkey);
    } catch (err) {
      console.error('Failed to start call', err);
      alert(err.message || 'שגיאה בהתחלת השיחה');
      stopRingtone();
      stopDialtone();
      closeCallDialog();
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – טיפול בקבלת שיחה
  async function handleAcceptCall(peerPubkey, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const silent = !!opts.silent;
    const peer = String(peerPubkey || '').toLowerCase();
    const flowT0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const flowMs = () => Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - flowT0);
    try {
      try { console.log('CALL_ACCEPT_FLOW_START'); } catch (_) {}
      // Terminal / cancelled autoAccept — never resurrect.
      try {
        const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
        const sid = (st && st.callSessionId) || window.__sosAcceptCancelSession || '';
        if (sid && typeof App.isCallSessionTerminal === 'function' && App.isCallSessionTerminal(sid)) {
          console.log('CALL_AUTO_ACCEPT_CANCEL reason=terminal session=' + String(sid).slice(0, 8));
          return false;
        }
        if (window.__sosAcceptCancelSession && window.__sosAcceptCancelPeer === peer) {
          console.log('CALL_AUTO_ACCEPT_CANCEL reason=terminal session='
            + String(window.__sosAcceptCancelSession).slice(0, 8));
          return false;
        }
      } catch (_) {}
      // כבר בשיחה – לא מאפסים | HYPER CORE TECH
      try {
        const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
        const same = st && st.currentPeer && String(st.currentPeer).toLowerCase() === peer;
        const pc = st && st.peerConnection;
        const cs = pc && (pc.connectionState || pc.iceConnectionState);
        if (same && (st.isCallActive || cs === 'connected' || cs === 'connecting' || cs === 'checking')) {
          window.__sosAcceptSucceededPeer = peer;
          return true;
        }
      } catch (_) {}
      closeIncomingCallNotification();
      stopRingtone();
      try {
        if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
      } catch (_) {}
      if (!window.__sosNativeInCallUi) markUiAutoAnswering();
      await ensureMicReady();
      try { console.log('CALL_ACCEPT_MIC_READY ms=' + flowMs()); } catch (_) {}
      try { console.log('CALL_ACCEPT_HYDRATE_START'); } catch (_) {}
      const hadOffer = !!(incomingOffer && incomingOffer.type && incomingOffer.sdp);
      await hydrateOfferFromNativeRawEvent(peerPubkey, opts.pendingRawEvent);
      restoreIncomingOffer(peerPubkey, null);
      let hydrateSource = 'other';
      try {
        if (hadOffer) hydrateSource = 'pending';
        else if (incomingOffer && incomingOffer.type && incomingOffer.sdp) {
          const api = App.CallSignalE2ee;
          const cached = api && typeof api.getCachedSecureOffer === 'function'
            ? api.getCachedSecureOffer(peer) : null;
          hydrateSource = (cached && cached.offer) ? 'cache' : (opts.pendingRawEvent ? 'native' : 'other');
        }
      } catch (_) {}
      try { console.log('CALL_ACCEPT_HYDRATE_OK source=' + hydrateSource + ' ms=' + flowMs()); } catch (_) {}
      if ((!incomingOffer || !incomingOffer.sdp) && ringOnlyPeer === peer) {
        if (!window.__sosNativeInCallUi) updateCallStatus('מתחבר...');
        try {
          if (App.CallSignalE2ee && typeof App.CallSignalE2ee.runWebSecureCallRecovery === 'function') {
            await App.CallSignalE2ee.runWebSecureCallRecovery('ring-accept-offer');
          }
        } catch (_pull) {}
        const waitUntil = Date.now() + RING_ACCEPT_OFFER_WAIT_MS;
        let pulledAgain = false;
        while ((!incomingOffer || !incomingOffer.sdp) && ringOnlyPeer === peer && Date.now() < waitUntil) {
          await new Promise((r) => setTimeout(r, 100));
          try {
            const api = App.CallSignalE2ee;
            const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
            let cached = api && typeof api.getCachedSecureOffer === 'function' ? api.getCachedSecureOffer(peer) : null;
            if ((!cached || !cached.offer) && st && st.callSessionId && api && typeof api.getCachedSecureOfferForSession === 'function') {
              cached = api.getCachedSecureOfferForSession(st.callSessionId);
            }
            const sidOk = !!(cached && st && st.callSessionId && cached.sessionId === st.callSessionId);
            if (sidOk && cached.media === 'voice' && cached.offer && cached.offer.sdp) {
              incomingOffer = cached.offer;
              incomingOfferPeer = peer;
              try { console.log('CALL_DEVICE_OFFER_HYDRATED session=' + String(st.callSessionId).slice(0, 8)); } catch (_hyd) {}
            } else if (!pulledAgain && Date.now() + 8000 > waitUntil && api && typeof api.runWebSecureCallRecovery === 'function') {
              pulledAgain = true;
              await api.runWebSecureCallRecovery('ring-accept-offer-retry');
            }
          } catch (_) {}
        }
        try { console.log('CALL_RING_ACCEPT_OFFER_WAIT ms=' + flowMs() + ' ok=' + !!(incomingOffer && incomingOffer.sdp)); } catch (_) {}
      }
      const offer = incomingOffer;
      if (!offer || !offer.type || !offer.sdp) {
        if (!window.__sosNativeInCallUi) updateCallStatus('ממתין להצעת שיחה...');
        if (!silent) alert('עדיין אין הצעת שיחה תקינה. המתן שנייה ונסה שוב.');
        return false;
      }
      // Re-check terminal after hydrate (cache must not revive dead sessions).
      try {
        const api = App.CallSignalE2ee;
        const cached = api && typeof api.getCachedSecureOffer === 'function' ? api.getCachedSecureOffer(peer) : null;
        const sid = cached && cached.sessionId ? String(cached.sessionId) : '';
        if (sid && typeof App.isCallSessionTerminal === 'function' && App.isCallSessionTerminal(sid)) {
          console.log('CALL_STALE_OFFER_APPLY_BLOCK reason=tombstoned');
          incomingOffer = null;
          incomingOfferPeer = null;
          return false;
        }
      } catch (_) {}
      await App.voiceCall.accept(peerPubkey, offer);
      incomingOffer = null;
      incomingOfferPeer = null;
      ringOnlyPeer = null;
      try { window.__sosNativePendingDecline = null; } catch (_) {}
      clearPersistedIncomingOffer();
      if (!window.__sosNativeInCallUi) {
        updateCallStatus('מתחבר...');
        try {
          const endBtn = callDialog?.querySelector('[data-action="end"] span');
          if (endBtn) endBtn.textContent = 'נתק';
        } catch (_) {}
      }
      return true;
    } catch (err) {
      console.error('Failed to accept call', err);
      try {
        const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
        const sid = (st && st.callSessionId) || '';
        window.__sosAcceptCancelSession = sid || window.__sosAcceptCancelSession || 'dead';
        window.__sosAcceptCancelPeer = peer;
        window.__sosAcceptCancelAt = Date.now();
        window.__sosNativePendingAnswer = null;
        window.__sosAcceptInFlight = false;
        incomingOffer = null;
        incomingOfferPeer = null;
        clearPersistedIncomingOffer();
        if (typeof App.clearSecureOfferCache === 'function') App.clearSecureOfferCache(sid, peer);
      } catch (_) {}
      if (!silent) {
        alert(err.message || 'שגיאה בקבלת השיחה');
        closeCallDialog();
      }
      return false;
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – טיפול בניתוק/דחייה | HYPER CORE TECH
  function handleEndCall() {
    const stillRinging = !!incomingOffer || !!ringOnlyPeer;
    const peer = incomingOfferPeer || ringOnlyPeer || '';
    if (stillRinging) {
      userDeclinedCall = true;
    } else {
      try { window.__sosNativePendingDecline = null; } catch (_) {}
    }
    try {
      const bridge = window.SosNativeShell;
      if (stillRinging && bridge && typeof bridge.markIncomingCallDeclined === 'function') {
        bridge.markIncomingCallDeclined(peer);
      } else if (bridge && typeof bridge.markIncomingCallEnded === 'function') {
        bridge.markIncomingCallEnded(peer);
      } else if (typeof App.nativeStopCallSounds === 'function') {
        App.nativeStopCallSounds();
      }
    } catch (_) {}
    // סגירה מיידית של ה-UI כדי לא להיתקע אם יש השהייה ברשת
    closeCallDialog();
    stopRingtone();
    stopDialtone();
    if (App.voiceCall) {
      App.voiceCall.end(stillRinging
        ? { declined: true, reason: 'decline' }
        : { reason: 'user_end' });
    }
    // בטיחות: אם מסיבה כלשהי לא נסגר – נסה שוב אחרי 1.5 שניות
    setTimeout(() => { closeCallDialog(); }, 1500);
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – טיפול בהשתקה
  function handleToggleMute() {
    if (!App.voiceCall) return;

    const isMuted = App.voiceCall.toggleMute();
    
    if (!callDialog) return;

    const muteBtn = callDialog.querySelector('[data-action="mute"]');
    if (muteBtn) {
      const icon = muteBtn.querySelector('i');
      const text = muteBtn.querySelector('span');
      
      if (isMuted) {
        icon.className = 'fa-solid fa-microphone-slash';
        text.textContent = 'בטל השתקה';
        muteBtn.classList.add('is-muted');
      } else {
        icon.className = 'fa-solid fa-microphone';
        text.textContent = 'השתק';
        muteBtn.classList.remove('is-muted');
      }
    }
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – האם כבר בשיחה/חיבור עם אותו peer (גם לפני ICE connected) | HYPER CORE TECH
  function isAlreadyInVoiceCallWith(peerPubkey) {
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : '';
    if (!peer) return false;
    try {
      if (window.__sosAcceptInFlight && String(window.__sosAcceptInFlightPeer || '').toLowerCase() === peer) {
        return true;
      }
      if (String(window.__sosAcceptSucceededPeer || '').toLowerCase() === peer) {
        return true;
      }
      const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
      if (!st) {
        return !!(window.__sosNativeInCallUi && activePeerPubkey && String(activePeerPubkey).toLowerCase() === peer);
      }
      const same = st.currentPeer && String(st.currentPeer).toLowerCase() === peer;
      if (st.isCallActive && same) return true;
      if (st.isCallActive && !same) return true;
      if (same && st.isIncoming && st.peerConnection) {
        const cs = String(st.peerConnection.connectionState || st.peerConnection.iceConnectionState || '');
        if (cs === 'connected' || cs === 'connecting' || cs === 'checking' || cs === 'completed') {
          return true;
        }
      }
      if (window.__sosNativeInCallUi && same) return true;
      if (callDialog && document.body.contains(callDialog) && same && !st.isIncoming) return true;
    } catch (_) {}
    return false;
  }

  function isNativeIncomingAnswered(peerPubkey) {
    const peer = String(peerPubkey || '').toLowerCase();
    if (!peer) return false;
    try {
      const bridge = window.SosNativeShell;
      if (bridge && typeof bridge.isIncomingCallAnsweredForPeer === 'function') {
        return !!bridge.isIncomingCallAnsweredForPeer(peer);
      }
    } catch (_) {}
    return false;
  }

  function notifyNativeCallUiReady() {
    try {
      const bridge = window.SosNativeShell;
      if (bridge && typeof bridge.notifySoCallCallUiReady === 'function') {
        bridge.notifySoCallCallUiReady();
      }
    } catch (_) {}
  }

  function shouldSkipIncomingRingUi(peerPubkey) {
    const peer = String(peerPubkey || '').toLowerCase();
    if (!peer) return false;
    if (isNativeIncomingAnswered(peer)) return true;
    try {
      if (window.__sosAcceptInFlight && String(window.__sosAcceptInFlightPeer || '').toLowerCase() === peer) return true;
      if (window.__sosAcceptSucceededPeer === peer) return true;
      if (isAlreadyInVoiceCallWith(peer)) return true;
    } catch (_) {}
    return false;
  }

  // Authenticated 1059 ring intent (no SDP yet): ring now, accept waits for the offer.
  App.onVoiceCallRinging = function(peerPubkey) {
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : '';
    if (!/^[0-9a-f]{64}$/.test(peer)) return;
    if (window.__sosAcceptInFlight || shouldSkipIncomingRingUi(peer)) return;
    if (callDialog && document.body.contains(callDialog)) return;
    ringOnlyPeer = peer;
    incomingOfferPeer = peer;
    try { console.log('CALL_RING_UI_SHOW'); } catch (_) {}
    saveChatPanelState();
    if (typeof App.pauseAllFeedVideos === 'function') App.pauseAllFeedVideos();
    createCallDialog(peerPubkey, true);
    showIncomingCallNotification(peerPubkey);
    resumeOnUserGestureOnce(() => playRingtone());
  };

  App.onVoiceCallOfferReady = function(peerPubkey, offer) {
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : '';
    if (!peer || ringOnlyPeer !== peer || !offer || !offer.type || !offer.sdp) return;
    incomingOffer = offer;
    incomingOfferPeer = peer;
    persistIncomingOffer(peer, offer);
    try { console.log('CALL_RING_OFFER_READY'); } catch (_) {}
  };

  /** An answer that failed blocks its own call only. A new call from the same person can be answered. */
  function forgetCancelOfOlderCall(peer) {
    try {
      if (!window.__sosAcceptCancelSession && !window.__sosAcceptCancelPeer) return;
      // The app repeats one Answer within 3 seconds. Later than that it is a new call, maybe before its offer is here.
      const old = Date.now() - (Number(window.__sosAcceptCancelAt) || 0) > 8000;
      const api = App.CallSignalE2ee;
      const hit = api && typeof api.getCachedSecureOffer === 'function' ? api.getCachedSecureOffer(peer) : null;
      const sid = hit && hit.media === 'voice' ? String(hit.sessionId || '') : '';
      if (sid ? sid === window.__sosAcceptCancelSession : !old) return;
      window.__sosAcceptCancelSession = '';
      window.__sosAcceptCancelPeer = '';
    } catch (_) {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – callbacks מהמודול הראשי
  App.onVoiceCallIncoming = function(peerPubkey, offer) {
    console.log('Incoming call from', peerPubkey.slice(0, 8));
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : '';
    forgetCancelOfOlderCall(peer);
    try { console.log('CALL_COLD_JS_READY'); } catch (_) {}

    // דחייה ממתינה מ-APK – שולחים disconnect בלי לפתוח UI | HYPER CORE TECH
    try {
      const pendingDecline = window.__sosNativePendingDecline;
      if (pendingDecline && pendingDecline.peer === peer && Date.now() < (pendingDecline.until || 0)) {
        console.log('Incoming voice auto-rejected by native pending decline');
        incomingOffer = offer;
        incomingOfferPeer = peer;
        userDeclinedCall = true;
        if (App.voiceCall && typeof App.voiceCall.rejectIncoming === 'function') {
          App.voiceCall.rejectIncoming(peer);
        } else if (App.voiceCall) {
          App.voiceCall.end({ declined: true, reason: 'decline' });
        }
        window.__sosNativePendingDecline = null;
        return;
      }
    } catch (_) {}

    try {
      const bridge = window.SosNativeShell;
      // דיכוי peer הוסר – שיחה חדשה תמיד מותרת; נשאר רק לבדיקת תאימות
      if (bridge && typeof bridge.isIncomingCallSuppressed === 'function') {
        if (bridge.isIncomingCallSuppressed(String(peerPubkey || ''))) {
          console.log('Incoming voice suppressed by native (legacy)');
          return;
        }
      }
    } catch (_) {}

    // כבר בשיחה / דיאלוג פתוח / Accept בתהליך – לא לפתוח חלון שני | HYPER CORE TECH
    try {
      if (window.__sosAcceptInFlight) {
        console.log('Incoming voice ignored – accept in flight');
        incomingOffer = offer;
        incomingOfferPeer = peer;
        persistIncomingOffer(peerPubkey, offer);
        return;
      }
      if (isAlreadyInVoiceCallWith(peer)) {
        console.log('Incoming voice ignored – already in call with', peer.slice(0, 8));
        return;
      }
      const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
      if (st && st.isCallActive) {
        console.log('Incoming voice ignored – call already active');
        return;
      }
    } catch (_) {}

    // שמירת ה-offer באופן מקומי
    incomingOffer = offer;
    incomingOfferPeer = peer;
    persistIncomingOffer(peerPubkey, offer);

    // Native already answered (cold start) — adopt offer, skip ring/manual Answer UI.
    try {
      if (isNativeIncomingAnswered(peer)) {
        try {
          const api = App.CallSignalE2ee;
          const cached = api && typeof api.getCachedSecureOffer === 'function' ? api.getCachedSecureOffer(peer) : null;
          const sid = cached && cached.sessionId ? String(cached.sessionId) : '';
          if (sid && typeof App.isCallSessionTerminal === 'function' && App.isCallSessionTerminal(sid)) {
            console.log('CALL_STALE_OFFER_APPLY_BLOCK reason=tombstoned');
            incomingOffer = null;
            incomingOfferPeer = null;
            return;
          }
        } catch (_) {}
        console.log('CALL_NATIVE_ANSWER_ADOPT peer=' + peer.slice(0, 8));
        console.log('CALL_NATIVE_ANSWER_SUPPRESS_RING');
        console.log('CALL_COLD_OFFER_ADOPT');
        console.log('CALL_NATIVE_ANSWER_AUTO_ACCEPT_START');
        console.log('CALL_COLD_AUTO_ACCEPT_START');
        stopRingtone();
        try {
          if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
        } catch (_) {}
        closeIncomingCallNotification();
        // acceptIncomingCallFromNative notifies call-UI-ready exactly once
        App.acceptIncomingCallFromNative(peer, 'voice', null);
        return;
      }
    } catch (_) {}

    // מענה ממתין מ-APK – מקבלים ברגע שיש offer | HYPER CORE TECH
    try {
      const pendingAnswer = window.__sosNativePendingAnswer;
      if (pendingAnswer && pendingAnswer.peer === peer && Date.now() < (pendingAnswer.until || 0)) {
        saveChatPanelState();
        if (typeof App.pauseAllFeedVideos === 'function') App.pauseAllFeedVideos();
        createCallDialog(peerPubkey, true, { autoAnswering: true });
        stopRingtone();
        notifyNativeCallUiReady();
        // לא מנקים pending כאן – acceptIncomingCallFromNative / tryAccept מסיימים
        setTimeout(() => {
          handleAcceptCall(peer, { silent: true }).then((ok) => {
            if (ok) window.__sosNativePendingAnswer = null;
          });
        }, 80);
        return;
      }
    } catch (_) {}

    // חלק שיחות קול (chat-voice-call-ui.js) – שמירת מצב פאנל הצ'אט לפני פתיחת שיחה נכנסת | HYPER CORE TECH
    saveChatPanelState();

    // חלק שיחות קול (chat-voice-call-ui.js) – עצירת וידיאו ברקע כדי לא להפריע לשיחה נכנסת | HYPER CORE TECH
    if (typeof App.pauseAllFeedVideos === 'function') {
      App.pauseAllFeedVideos();
    }

    createCallDialog(peerPubkey, true);
    // חלק שיחות קול (chat-voice-call-ui.js) – התראת מערכת לשיחה נכנסת כשהטאב/דפדפן ברקע | HYPER CORE TECH
    showIncomingCallNotification(peerPubkey);
    // חלק שיחות קול (chat-voice-call-ui.js) – ניגון צלצול בצורה autoplay-safe (מחווה ראשונה אם צריך) | HYPER CORE TECH
    resumeOnUserGestureOnce(() => playRingtone());
    try {
      if (typeof App.nativeStartCallRingtone === 'function') App.nativeStartCallRingtone();
    } catch (_) {}
  };

  // Opaque Native wake: drain pending queue through THE SAME authoritative dispatcher.
  App.reconcilePendingSecureCallSignals = async function reconcilePendingSecureCallSignals(reason, optionalQueue) {
    try {
      if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
      if (typeof App.initVideoCall === 'function') App.initVideoCall({});
    } catch (_) {}
    const api = App.CallSignalE2ee;
    if (!api) {
      try { console.log('CALL_NATIVE_PENDING_DRAIN_DEFER reason=not-ready'); } catch (_) {}
      return { deferred: true, reason: 'not-ready' };
    }
    try {
      if (api.ensureSecureCallSubscription) api.ensureSecureCallSubscription();
    } catch (_) {}
    if (typeof api.reconcilePendingSecureCallSignals === 'function') {
      return api.reconcilePendingSecureCallSignals(reason, optionalQueue);
    }
    // Fallback for older helper builds.
    return App.prepareSecureCallEventFromNative(optionalQueue);
  };

  App.startOutgoingAnswerDrainWatchdog = function startOutgoingAnswerDrainWatchdog(options) {
    const api = App.CallSignalE2ee;
    if (api && typeof api.startOutgoingAnswerDrainWatchdog === 'function') {
      return api.startOutgoingAnswerDrainWatchdog(options);
    }
  };

  App.stopOutgoingAnswerDrainWatchdog = function stopOutgoingAnswerDrainWatchdog(reason) {
    const api = App.CallSignalE2ee;
    if (api && typeof api.stopOutgoingAnswerDrainWatchdog === 'function') {
      return api.stopOutgoingAnswerDrainWatchdog(reason);
    }
  };

  try {
    const rev = (App.CallSignalE2ee && App.CallSignalE2ee.NATIVE_HANDOFF_REV) || App.NATIVE_HANDOFF_REV || 2;
    console.log('CALL_NATIVE_HANDOFF_REV=' + rev);
  } catch (_) {}

  App.prepareSecureCallEventFromNative = async function prepareSecureCallEventFromNative(pendingRawEvent) {
    try {
      if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
      if (typeof App.initVideoCall === 'function') App.initVideoCall({});
    } catch (_) {}

    const api = App.CallSignalE2ee;
    if (!api || typeof api.dispatchGiftWrappedCallSignal !== 'function') return false;
    if (!App.SosCryptoSigner?.hasIdentityKey() || !App.publicKey) return false;

    try {
      if (api.ensureSecureCallSubscription) api.ensureSecureCallSubscription();
    } catch (_) {}

    if (typeof api.reconcilePendingSecureCallSignals === 'function') {
      const result = await api.reconcilePendingSecureCallSignals('native-prepare', pendingRawEvent);
      const any = !!(result && (result.handled > 0 || result.ok));
      if (any) console.log('CALL_SECURE_WAKE drained');
      return any;
    }

    const parseQueue = (raw) => {
      const out = [];
      if (!raw) return out;
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) {
          for (let i = 0; i < parsed.length; i += 1) out.push(parsed[i]);
          return out;
        }
        if (parsed && parsed.event) {
          out.push(parsed);
          return out;
        }
        if (parsed && parsed.kind === 1059) {
          out.push(parsed);
          return out;
        }
      } catch (_) {}
      return out;
    };

    let items = parseQueue(pendingRawEvent);
    if (!items.length) {
      try {
        const bridge = window.SosNativeShell;
        if (bridge && typeof bridge.peekPendingSecureWraps === 'function') {
          items = parseQueue(bridge.peekPendingSecureWraps());
        } else if (bridge && typeof bridge.drainPendingSecureWraps === 'function') {
          items = parseQueue(bridge.drainPendingSecureWraps());
        } else if (bridge && typeof bridge.getIncomingCallRawEvent === 'function') {
          items = parseQueue(bridge.getIncomingCallRawEvent());
        }
      } catch (_) {}
    }

    if (!items.length) return false;

    let any = false;
    if (typeof api.drainPendingSecureWrapsFromNative === 'function') {
      const results = await api.drainPendingSecureWrapsFromNative(items);
      any = Array.isArray(results) && results.some((r) => r && (r.status === 'dispatched' || r.status === 'duplicate'));
    } else {
      for (let i = 0; i < items.length; i += 1) {
        let ev = items[i];
        if (ev && ev.event) {
          try {
            ev = typeof ev.event === 'string' ? JSON.parse(ev.event) : ev.event;
          } catch (_) {
            continue;
          }
        }
        const r = await api.dispatchGiftWrappedCallSignal(ev);
        if (r && (r.status === 'dispatched' || r.status === 'duplicate')) any = true;
      }
    }
    if (any) console.log('CALL_SECURE_WAKE drained');
    return any;
  };

  // חלק APK (chat-voice-call-ui.js) – חימום בזמן צלצול: מפתח/offer/מיקרופון בלי UI | HYPER CORE TECH
  App.prepareIncomingCallFromNative = async function prepareIncomingCallFromNative(peerPubkey, callType, pendingRawEvent) {
    if (callType && String(callType).toLowerCase() === 'video') {
      pauseFeedQueueLikeChat();
      try {
        if (typeof App.initVideoCall === 'function') App.initVideoCall({ lookbackSec: 90 });
      } catch (_) {}
      try {
        if (typeof App.nativeRequestMediaPermissions === 'function') App.nativeRequestMediaPermissions(true);
      } catch (_) {}
      return true;
    }
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : '';
    if (!peer) return false;
    // חימום פעם אחת לאותו peer – מונע סופת force-init מה־APK | HYPER CORE TECH
    if (window.__sosWarmPreparedPeer === peer && (Date.now() - (window.__sosWarmPreparedAt || 0)) < 45000) {
      return true;
    }
    window.__sosWarmPreparedPeer = peer;
    window.__sosWarmPreparedAt = Date.now();
    try {
      document.documentElement.setAttribute('data-sos-deeplink', '1');
      document.body.classList.add('sos-call-active');
      window.__sosIncomingCallActive = true;
    } catch (_) {}
    pauseFeedQueueLikeChat();
    try {
      if (typeof App.initVoiceCall === 'function') {
        App.initVoiceCall({});
      }
    } catch (_) {}
    try {
      await ensureMicReady();
    } catch (_) {}
    try {
      await hydrateOfferFromNativeRawEvent(peer, pendingRawEvent);
      restoreIncomingOffer(peer, null);
    } catch (_) {}
    return true;
  };

  // חלק APK (chat-voice-call-ui.js) – ענה מהתראת CallStyle | HYPER CORE TECH
  App.acceptIncomingCallFromNative = function acceptIncomingCallFromNative(peerPubkey, callType, pendingRawEvent) {
    if (callType && String(callType).toLowerCase() === 'video') {
      if (typeof App.acceptIncomingVideoCallFromNative === 'function') {
        return App.acceptIncomingVideoCallFromNative(peerPubkey, pendingRawEvent);
      }
      return false;
    }
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : (incomingOfferPeer || '');
    if (!peer) return false;
    forgetCancelOfOlderCall(peer);

    // אחרי הצלחה – retries מ-MainActivity לא יריצו accept שוב | HYPER CORE TECH
    if (window.__sosAcceptSucceededPeer === peer) {
      try {
        const bridge = window.SosNativeShell;
        if (bridge && typeof bridge.notifyNativeCallConnected === 'function') {
          bridge.notifyNativeCallConnected(peer);
        }
      } catch (_) {}
      return true;
    }

    // מונע הפעלה כפולה מ־inject retries ב-MainActivity | HYPER CORE TECH
    if (window.__sosAcceptInFlight && window.__sosAcceptInFlightPeer === peer) {
      return true;
    }

    pauseFeedQueueLikeChat();
    try {
      window.__sosIncomingCallActive = true;
      doc.body.classList.add('sos-call-active');
    } catch (_) {}

    // כבר מחוברים – רק מסנכרנים UI נייטיבי | HYPER CORE TECH
    try {
      const st = App.voiceCall && typeof App.voiceCall.getState === 'function' ? App.voiceCall.getState() : null;
      const same = st && st.currentPeer && String(st.currentPeer).toLowerCase() === peer;
      const pc = st && st.peerConnection;
      const cs = pc && (pc.connectionState || pc.iceConnectionState);
      if (same && (st.isCallActive || cs === 'connected' || cs === 'connecting')) {
        window.__sosAcceptSucceededPeer = peer;
        window.__sosAcceptInFlight = false;
        try {
          const bridge = window.SosNativeShell;
          if (bridge && typeof bridge.notifyNativeCallConnected === 'function') {
            bridge.notifyNativeCallConnected(peer);
          }
        } catch (_) {}
        return true;
      }
    } catch (_) {}

    window.__sosAcceptInFlight = true;
    window.__sosAcceptInFlightPeer = peer;
    try { console.log('CALL_ACCEPT_FLOW_START'); } catch (_) {}

    try {
      if (typeof App.initVoiceCall === 'function') {
        // בלי force/lookback ארוך – מונע replay של offer ישן אחרי חיבור | HYPER CORE TECH
        App.initVoiceCall({});
      }
    } catch (_) {}

    window.__sosNativePendingAnswer = {
      peer,
      callType: 'voice',
      until: Date.now() + 60000,
      pendingRawEvent: pendingRawEvent || null,
    };
    window.__sosNativePendingDecline = null;

    try {
      const bridge = window.SosNativeShell;
      if (bridge && typeof bridge.markIncomingCallAnswered === 'function') {
        bridge.markIncomingCallAnswered(peer);
      }
    } catch (_) {}

    // מסך נייטיבי פעיל – בלי דיאלוג ווב כפול | HYPER CORE TECH
    const nativeUi = !!window.__sosNativeInCallUi;
    if (!nativeUi) {
      hideChatBehindCall();
      saveChatPanelState();
      if (typeof App.pauseAllFeedVideos === 'function') {
        try { App.pauseAllFeedVideos(); } catch (_) {}
      }
      createCallDialog(peer, true, { autoAnswering: true });
      markUiAutoAnswering();
      notifyNativeCallUiReady();
    } else {
      if (typeof App.pauseAllFeedVideos === 'function') {
        try { App.pauseAllFeedVideos(); } catch (_) {}
      }
      notifyNativeCallUiReady();
    }
    stopRingtone();
    try {
      if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
    } catch (_) {}

    let attempts = 0;
    const maxAttempts = 40;
    const tryAccept = async () => {
      attempts += 1;
      try {
        if (window.__sosAcceptSucceededPeer === peer) return;
        if (window.__sosAcceptCancelPeer === peer) {
          console.log('CALL_AUTO_ACCEPT_CANCEL reason=terminal session='
            + String(window.__sosAcceptCancelSession || '').slice(0, 8));
          return;
        }
        try {
          const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
          const sid = (st && st.callSessionId) || '';
          if (sid && typeof App.isCallSessionTerminal === 'function' && App.isCallSessionTerminal(sid)) {
            console.log('CALL_AUTO_ACCEPT_CANCEL reason=terminal session=' + sid.slice(0, 8));
            window.__sosAcceptCancelPeer = peer;
            window.__sosAcceptCancelAt = Date.now();
            window.__sosAcceptCancelSession = sid;
            window.__sosNativePendingAnswer = null;
            window.__sosAcceptInFlight = false;
            return;
          }
        } catch (_) {}
        if (!App.SosCryptoSigner?.hasIdentityKey() || !window.NostrTools?.nip04 || !App.pool) {
          if (!nativeUi) updateCallStatus('מתחבר...');
          if (attempts < maxAttempts) {
            setTimeout(tryAccept, 250);
            return;
          }
        }
        const ok = await handleAcceptCall(peer, {
          silent: true,
          pendingRawEvent: pendingRawEvent || window.__sosNativePendingAnswer?.pendingRawEvent,
        });
        if (ok) {
          window.__sosNativePendingAnswer = null;
          window.__sosAcceptInFlight = false;
          window.__sosAcceptInFlightPeer = '';
          window.__sosAcceptSucceededPeer = peer;
          try {
            const bridge = window.SosNativeShell;
            if (bridge && typeof bridge.notifyNativeCallConnected === 'function') {
              // חיבור מלא יגיע מ-onVoiceCallConnected; כאן רק אם כבר מחובר
              const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
              const pc = st && st.peerConnection;
              const cs = pc && (pc.connectionState || pc.iceConnectionState);
              if (cs === 'connected') bridge.notifyNativeCallConnected(peer);
            }
          } catch (_) {}
          return;
        }
        // Failed accept that marked terminal — stop forever.
        if (window.__sosAcceptCancelPeer === peer) {
          console.log('CALL_AUTO_ACCEPT_CANCEL reason=terminal session='
            + String(window.__sosAcceptCancelSession || '').slice(0, 8));
          return;
        }
      } catch (err) {
        console.warn('[APK] accept attempt failed', err);
        if (window.__sosAcceptCancelPeer === peer) return;
      }
      if (attempts >= maxAttempts) {
        console.warn('[APK] accept timed out waiting for offer');
        window.__sosNativePendingAnswer = null;
        window.__sosAcceptInFlight = false;
        window.__sosAcceptInFlightPeer = '';
        if (!nativeUi) {
          updateCallStatus('לא התקבלה הצעת שיחה – לחץ ענה');
          try {
            if (callDialog && !callDialog.querySelector('[data-action="accept"]')) {
              createCallDialog(peer, true);
            }
          } catch (_) {}
        }
        return;
      }
      setTimeout(tryAccept, 250);
    };
    tryAccept();
    return true;
  };

  // חלק APK (chat-voice-call-ui.js) – דחייה מהתראת CallStyle / ניתוק מרחוק | HYPER CORE TECH
  App.declineIncomingCallFromNative = async function declineIncomingCallFromNative(peerPubkey, callType) {
    if (callType && String(callType).toLowerCase() === 'video') {
      if (typeof App.declineIncomingVideoCallFromNative === 'function') {
        return App.declineIncomingVideoCallFromNative(peerPubkey);
      }
    }
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : (incomingOfferPeer || '');
    // Idempotent: second inject must not re-ring / re-end.
    if (window.__sosDeclineTerminalPeer === peer && Date.now() < (window.__sosDeclineTerminalUntil || 0)) {
      return true;
    }
    window.__sosDeclineTerminalPeer = peer;
    window.__sosDeclineTerminalUntil = Date.now() + 120000;
    window.__sosNativePendingDecline = { peer, until: Date.now() + 45000 };
    window.__sosNativePendingAnswer = null;
    userDeclinedCall = true;
    window.__sosIncomingCallActive = false;
    try { clearCallOverlayFlags(); } catch (_) {}

    try {
      if (typeof App.initVoiceCall === 'function') {
        App.initVoiceCall({});
      }
    } catch (_) {}

    // FIRST: mark session tombstone + stop all sounds + dismiss UI.
    try {
      const bridge = window.SosNativeShell;
      if (bridge && typeof bridge.markIncomingCallDeclined === 'function') {
        bridge.markIncomingCallDeclined(peer);
      }
      if (bridge && typeof bridge.stopCallSounds === 'function') {
        bridge.stopCallSounds();
      }
    } catch (_) {}

    closeIncomingCallNotification();
    closeCallDialog();
    stopRingtone();
    stopDialtone();
    try {
      if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
    } catch (_) {}

    let ok = false;
    try {
      if (App.voiceCall && typeof App.voiceCall.rejectIncoming === 'function' && peer) {
        ok = await App.voiceCall.rejectIncoming(peer);
      } else if (App.voiceCall) {
        // fallback: קיבוע peer ואז end
        try {
          const st = App.voiceCall.getState && App.voiceCall.getState();
          if (st) st.currentPeer = peer;
        } catch (_) {}
        await App.voiceCall.end({ declined: true });
        ok = true;
      }
    } catch (err) {
      console.warn('[APK] decline failed', err);
    }

    // Single short retry only if first failed (pool not ready).
    if (!ok && peer) {
      setTimeout(async () => {
        try {
          if (typeof App.initVoiceCall === 'function') App.initVoiceCall({ force: true, lookbackSec: 120 });
          if (App.voiceCall && typeof App.voiceCall.rejectIncoming === 'function') {
            await App.voiceCall.rejectIncoming(peer);
          }
        } catch (_) {}
        window.__sosNativePendingDecline = null;
      }, 500);
    } else {
      window.__sosNativePendingDecline = null;
    }
    return true;
  };

  // חלק Deep Link (chat-voice-call-ui.js) – חזרה לשיחה נכנסת מלחיצה על התראת מערכת | HYPER CORE TECH
  App.resumeIncomingVoiceCallFromDeepLink = function resumeIncomingVoiceCallFromDeepLink(peerPubkey, pendingOfferDetail, opts) {
    const peer = peerPubkey ? String(peerPubkey).toLowerCase() : (incomingOfferPeer || '');
    window.__sosIncomingCallActive = true;
    pauseFeedQueueLikeChat();
    restoreIncomingOffer(peer, pendingOfferDetail);
    const target = incomingOfferPeer || peer;
    if (!target) return false;

    // Native already answered / accept in flight — never resurrect ringing UI.
    if (shouldSkipIncomingRingUi(String(target).toLowerCase())) {
      console.log('CALL_DEEPLINK_SKIP reason=native-already-answered');
      stopRingtone();
      try {
        if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
      } catch (_) {}
      const t = String(target).toLowerCase();
      if (!window.__sosAcceptInFlight && window.__sosAcceptSucceededPeer !== t) {
        // acceptIncomingCallFromNative notifies call-UI-ready exactly once
        App.acceptIncomingCallFromNative(t, 'voice', opts && opts.pendingRawEvent);
      } else {
        notifyNativeCallUiReady();
      }
      return true;
    }

    // כבר בשיחה עם אותו peer – לא צלצול ולא מסך ענה מחדש | HYPER CORE TECH
    if (isAlreadyInVoiceCallWith(String(target).toLowerCase())) {
      console.log('Deep link resume skipped – already in call with', String(target).slice(0, 8));
      stopRingtone();
      try {
        if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
      } catch (_) {}
      return true;
    }
    const autoAnswering = !!(opts && opts.autoAnswering) || !!(
      window.__sosNativePendingAnswer &&
      window.__sosNativePendingAnswer.peer === String(target).toLowerCase()
    );
    saveChatPanelState();
    createCallDialog(target, true, autoAnswering ? { autoAnswering: true } : undefined);
    if (autoAnswering) {
      stopRingtone();
      try {
        if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
      } catch (_) {}
      markUiAutoAnswering();
      notifyNativeCallUiReady();
    } else {
      resumeOnUserGestureOnce(() => playRingtone());
      try {
        if (typeof App.nativeStartCallRingtone === 'function') App.nativeStartCallRingtone();
      } catch (_) {}
    }
    return true;
  };

  // חלק שיחה ממתינה (chat-voice-call-ui.js) – התראה קצרה ללא צלצול מלא בזמן שיחה פעילה | HYPER CORE TECH
  App.onVoiceCallWaiting = function(peerPubkey, offer) {
    console.log('Call waiting from', peerPubkey.slice(0, 8));
    const contact = displayCallContact(peerPubkey);
    const name = callDisplayName(contact);
    const initials = contact?.initials || 'מש';
    const picture = contact?.picture || '';

    // צליל קצר
    playWaitingTone();

    // בנר/טוסט – הודעה קצרה
    try {
      const container = document.body;
      const toast = document.createElement('div');
      toast.className = 'voice-call-waiting-toast';
      toast.innerHTML = `
        <div class="voice-call-waiting-toast__avatar">
          ${picture ? `<img src="${App.escapeHtml(String(picture))}" alt="${App.escapeHtml(String(name))}">` : `<span>${initials}</span>`}
        </div>
        <div class="voice-call-waiting-toast__text">
          <strong>שיחה ממתינה</strong>
          <span>${App.escapeHtml(String(name))}</span>
        </div>
      `;
      container.appendChild(toast);
      requestAnimationFrame(() => toast.classList.add('is-visible'));
      setTimeout(() => {
        toast.classList.remove('is-visible');
        setTimeout(() => toast.remove(), 250);
      }, 3200);
    } catch (err) {
      console.warn('call waiting toast failed', err);
    }
  };

  App.onVoiceCallStarted = function(peerPubkey, isIncoming) {
    console.log('Call started', isIncoming ? 'incoming' : 'outgoing');
    
    if (!callDialog) {
      createCallDialog(peerPubkey, isIncoming);
    }

    if (isIncoming) {
      // מקבל – כבר היה צלצול, לאחר התחלת תהליך החיבור מחליפים סטטוס
      updateCallStatus('מתחבר...');
      stopRingtone();
      closeIncomingCallNotification();
    } else {
      // מחייג – הפעל חיוג עד חיבור
      updateCallStatus('מחייג...');
      playDialtone();
    }
  };

  // חלק שיחות קול – answer SDP התקבל; עוצרים חיוג לפני ICE connected | HYPER CORE TECH
  App.onVoiceCallAnswerReceived = function onVoiceCallAnswerReceived(peerPubkey) {
    console.log('Call answer received', String(peerPubkey || '').slice(0, 8));
    updateCallStatus('מתחבר...');
    sealCallAudio();
    stopDialtone();
    stopRingtone();
  };

  App.onVoiceCallConnected = function(peerPubkey) {
    console.log('Call connected');
    try {
      const p = String(peerPubkey || activePeerPubkey || '').toLowerCase();
      if (p) window.__sosAcceptSucceededPeer = p;
    } catch (_) {}
    
    // חלק שיחות קול (chat-voice-call-ui.js) – הגדרת ברירת מחדל לאפרכסת בעת חיבור השיחה | HYPER CORE TECH
    setDefaultEarpieceOutput();
    updateCallStatus('מחובר');
    showMuteButton();
    showSpeakerButton();
    startCallTimer();
    sealCallAudio();
    stopRingtone();
    stopDialtone();
    closeIncomingCallNotification();
    try {
      const bridge = window.SosNativeShell;
      if (bridge && typeof bridge.notifyNativeCallConnected === 'function') {
        bridge.notifyNativeCallConnected(String(peerPubkey || activePeerPubkey || ''));
      }
    } catch (_) {}
  };

  App.onVoiceCallRemoteStream = function(stream) {
    console.log('Received remote stream');
    
    const audio = createRemoteAudioElement();
    audio.srcObject = stream;
  };
  App.onVoiceCallMuteToggle = function(isMuted) {
    console.log('Mute toggled:', isMuted);
  };

  // חלק שיחות קול (chat-voice-call-ui.js) – סגירת UI בעת ניתוק/ביטול מהצד השני | HYPER CORE TECH
  App.onVoiceCallEnded = function(peerPubkey) {
    sealCallAudio();
    const peer = peerPubkey || activePeerPubkey;
    if (peer && activePeerPubkey && peer !== activePeerPubkey) {
      return;
    }
    stopRingtone();
    stopDialtone();
    closeCallDialog();
    try {
      clearCallOverlayFlags();
    } catch (_) {}
    try {
      const bridge = window.SosNativeShell;
      if (bridge && typeof bridge.markIncomingCallEnded === 'function') {
        bridge.markIncomingCallEnded(String(peer || ''));
      } else if (bridge && typeof bridge.notifyNativeCallEnded === 'function') {
        bridge.notifyNativeCallEnded(String(peer || ''));
      }
    } catch (_) {}
    try { window.__sosNativeInCallUi = false; } catch (_) {}
    try {
      window.__sosAcceptSucceededPeer = '';
      window.__sosAcceptInFlight = false;
      window.__sosAcceptInFlightPeer = '';
      window.__sosWarmPreparedPeer = '';
    } catch (_) {}
  };

  // חלק שיחות קול (chat-voice-call-ui.js) – רישום שיחה שלא נענתה בהיסטוריית הצ'אט ועדכון מונה לא נקראו | HYPER CORE TECH
  App.onVoiceCallMissed = function(peerPubkey) {
    // אם המשתמש דחה את השיחה באופן יזום – לא לרשום כ-missed
    if (userDeclinedCall) {
      userDeclinedCall = false;
      return;
    }

    if (!peerPubkey) return;
    console.log('Missed call from', peerPubkey.slice(0, 8));

    // יצירת הודעת "שיחה שלא נענתה" מיוחדת
    const missedCallMessage = {
      id: 'missed-call-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      from: peerPubkey,
      to: App.publicKey,
      content: '📞 שיחה שלא נענתה',
      createdAt: Math.floor(Date.now() / 1000),
      created_at: Math.floor(Date.now() / 1000),
      direction: 'incoming',
      type: 'missed_call'
    };

    // הוספה להיסטוריית השיחה דרך chat-state (משתמש ב-API הנכון)
    if (typeof App.appendChatMessage === 'function') {
      App.appendChatMessage(missedCallMessage);
    }
  };

  // חלק שיחות קול (chat-voice-call-ui.js) – צלילי חיוג/צלצול באמצעות קבצי MP3 | HYPER CORE TECH
  function ensureToneAudioElements() {
    if (!dialtoneAudio) {
      dialtoneAudio = new window.Audio(DIALTONE_MP3_URL);
      dialtoneAudio.loop = true;
      dialtoneAudio.preload = 'auto';
      dialtoneAudio.playsInline = true;
      try { dialtoneAudio.setAttribute('playsinline', ''); } catch {}
    }
    if (!ringtoneAudio) {
      ringtoneAudio = new window.Audio(RINGTONE_MP3_URL);
      ringtoneAudio.loop = true;
      ringtoneAudio.preload = 'auto';
      ringtoneAudio.playsInline = true;
      try { ringtoneAudio.setAttribute('playsinline', ''); } catch {}
    }
    if (!tonePrimerAudio) {
      tonePrimerAudio = new window.Audio(RINGTONE_MP3_URL);
      tonePrimerAudio.loop = false;
      tonePrimerAudio.preload = 'auto';
      tonePrimerAudio.playsInline = true;
      try { tonePrimerAudio.setAttribute('playsinline', ''); } catch {}
    }
  }

  function silenceTonePrimer() {
    if (!tonePrimerAudio) return;
    try { tonePrimerAudio.pause(); } catch {}
    try { tonePrimerAudio.currentTime = 0; } catch {}
    // נשאר muted – הפריים לא אמור להישמע אף פעם | HYPER CORE TECH
    try { tonePrimerAudio.muted = true; } catch {}
  }

  function primeToneAudioOnce() {
    if (toneAudioPrimed) return;
    // באפליקציית APK הצלילים מגיעים מ-CallSoundHelper – בלי priming HTML | HYPER CORE TECH
    if (typeof App.isNativeShell === 'function' && App.isNativeShell()) {
      toneAudioPrimed = true;
      return;
    }
    ensureToneAudioElements();

    try {
      tonePrimerAudio.muted = true;
      const p = tonePrimerAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          silenceTonePrimer();
          toneAudioPrimed = true;
        }).catch(() => {
          // AbortError מנגן וידאו/מדיה אחר – חובה לעצור בלי unmute | HYPER CORE TECH
          silenceTonePrimer();
        });
      } else {
        silenceTonePrimer();
        toneAudioPrimed = true;
      }
    } catch {
      silenceTonePrimer();
    }
  }

  function resumeAudioIfNeeded() {
    requestNotificationPermissionIfNeeded();
    primeToneAudioOnce();
  }

  function resumeOnUserGestureOnce(next) {
    if (toneAudioPrimed) {
      try { next && next(); } catch {}
      return;
    }
    const handler = () => {
      requestNotificationPermissionIfNeeded();
      primeToneAudioOnce();
      try { next && next(); } catch {}
      doc.removeEventListener('pointerdown', handler, true);
      doc.removeEventListener('click', handler, true);
      doc.removeEventListener('touchstart', handler, true);
    };
    doc.addEventListener('pointerdown', handler, true);
    doc.addEventListener('click', handler, true);
    doc.addEventListener('touchstart', handler, true);
  }

  function sealCallAudio() {
    const sid = callSessionId();
    if (sid) audioStoppedSession = sid;
  }

  function stopRingtone() {
    const sid = callSessionId();
    try { console.log('CALL_AUDIO_STOP kind=ringtone session=' + sid.slice(0, 8)); } catch (_log) {}
    try {
      if (typeof App.nativeStopCallRingtone === 'function') App.nativeStopCallRingtone();
    } catch {}
    if (!ringtoneAudio) {
      try { console.log('CALL_AUDIO_STOP_VERIFIED kind=ringtone'); } catch (_v) {}
      return;
    }
    try { ringtoneAudio.pause(); } catch {}
    try { ringtoneAudio.currentTime = 0; } catch {}
    if (ringtoneAudio.paused) {
      try { console.log('CALL_AUDIO_STOP_VERIFIED kind=ringtone'); } catch (_v2) {}
    }
  }

  function stopDialtone() {
    const sid = callSessionId();
    try { console.log('CALL_AUDIO_STOP kind=dialtone session=' + sid.slice(0, 8)); } catch (_log) {}
    try {
      if (typeof App.nativeStopCallDialtone === 'function') App.nativeStopCallDialtone();
    } catch {}
    if (!dialtoneAudio) {
      try { console.log('CALL_AUDIO_STOP_VERIFIED kind=dialtone'); } catch (_v) {}
      return;
    }
    try { dialtoneAudio.pause(); } catch {}
    try { dialtoneAudio.currentTime = 0; } catch {}
    if (dialtoneAudio.paused) {
      try { console.log('CALL_AUDIO_STOP_VERIFIED kind=dialtone'); } catch (_v2) {}
    }
  }

  function playRingtone() {
    const sid = callSessionId();
    if (callIsConnected() || (sid && audioStoppedSession === sid)) {
      stopRingtone();
      return;
    }
    try { console.log('CALL_AUDIO_START kind=ringtone session=' + sid.slice(0, 8)); } catch (_log) {}
    stopDialtone();
    // באפליקציה המקורית – צלצול מה-APK (לא תלוי ברשת)
    if (typeof App.isNativeShell === 'function' && App.isNativeShell() && typeof App.nativeStartCallRingtone === 'function') {
      if (App.nativeStartCallRingtone()) return;
    }
    ensureToneAudioElements();
    if (ringtoneAudio && !ringtoneAudio.paused) return;
    try { ringtoneAudio.currentTime = 0; } catch {}
    try {
      const p = ringtoneAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  function playDialtone() {
    const sid = callSessionId();
    if (callIsConnected() || (sid && audioStoppedSession === sid)) {
      stopDialtone();
      return;
    }
    try { console.log('CALL_AUDIO_START kind=dialtone session=' + sid.slice(0, 8)); } catch (_log) {}
    stopRingtone();
    if (typeof App.isNativeShell === 'function' && App.isNativeShell() && typeof App.nativeStartCallDialtone === 'function') {
      if (App.nativeStartCallDialtone()) return;
    }
    ensureToneAudioElements();
    if (dialtoneAudio && !dialtoneAudio.paused) return;
    try { dialtoneAudio.currentTime = 0; } catch {}
    try {
      const p = dialtoneAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – חיבור לכפתור שיחת קול בכותרת
  function initCallButton() {
    // המתנה לטעינת הממשק
    const tryInit = () => {
      const chatPanel = doc.getElementById('chatPanel');
      if (!chatPanel) {
        setTimeout(tryInit, 500);
        return;
      }

      // חיפוש כפתור טלפון בכותרת השיחה
      const callButtons = chatPanel.querySelectorAll('.chat-conversation__icon');
      let phoneButton = null;

      callButtons.forEach(btn => {
        const icon = btn.querySelector('i');
        if (
          btn.classList.contains('chat-conversation__icon--voice') ||
          btn.getAttribute('aria-label') === 'שיחת קול' ||
          (icon && icon.classList.contains('fa-phone'))
        ) {
          phoneButton = btn;
        }
      });

      if (!phoneButton) {
        // ניסיון נוסף אחרי טעינה
        setTimeout(tryInit, 1000);
        return;
      }

      // הסרת מאזינים קיימים
      const newButton = phoneButton.cloneNode(true);
      phoneButton.parentNode.replaceChild(newButton, phoneButton);

      newButton.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        // קבלת ה-peer הפעיל מהפונקציה החשופה
        const activePeer = typeof App.getActiveChatContact === 'function' 
          ? App.getActiveChatContact() 
          : null;

        if (!activePeer) {
          alert('אנא בחר שיחה תחילה');
          return;
        }
        const selfKey = String((App && App.publicKey) || '').trim().toLowerCase();
        if (/^[0-9a-f]{64}$/.test(selfKey) && String(activePeer).trim().toLowerCase() === selfKey) return;

        // חלק שיחות קול (chat-voice-call-ui.js) – priming לצלילי MP3 + בקשת הרשאת Notification בעקבות המחווה הזו | HYPER CORE TECH
        resumeAudioIfNeeded();
        console.log('Starting call to:', activePeer.slice(0, 8));
        handleStartCall(activePeer);
      });

      console.log('Voice call button initialized successfully');
    };

    tryInit();
  }

  // חלק שיחות קול (chat-voice-call-ui.js) – אתחול
  function init() {
    createRemoteAudioElement();
    // חלק שיחות קול (chat-voice-call-ui.js) – רישום Service Worker להתראות שיחה נכנסת + האזנה לפעולות מהתראה | HYPER CORE TECH
    registerVoiceCallServiceWorkerIfSupported();
    initVoiceCallServiceWorkerMessageHandling();
    initCallButton();
    console.log('Voice call UI initialized');
    // priming רק בלחיצת שיחה / שיחה נכנסת – לא על כל מחווה בדף (מונע צלצול ב-compose) | HYPER CORE TECH
    // סגירת בטיחות כשעוזבים את הדף
    window.addEventListener('beforeunload', () => {
      stopRingtone();
      stopDialtone();
      closeCallDialog();
    });
    const ensureLiveCallUiVisible = () => {
      try {
        if (document.hidden) return;
        const st = App.voiceCall && App.voiceCall.getState ? App.voiceCall.getState() : null;
        const peer = (st && st.currentPeer) || activePeerPubkey || window.__sosAcceptSucceededPeer || '';
        if (!peer) return;
        const pc = st && st.peerConnection;
        const cs = pc && String(pc.connectionState || pc.iceConnectionState || '');
        const inCall = !!(st && (st.isCallActive || cs === 'connected' || cs === 'connecting' || cs === 'checking'));
        if (!inCall) return;
        if (callDialog && document.body.contains(callDialog)) return;
        window.__sosNativeInCallUi = false;
        hideChatBehindCall();
        createCallDialog(peer, false);
        updateCallStatus('מחובר');
        showMuteButton();
        showSpeakerButton();
        startCallTimer();
      } catch (_) {}
    };
    document.addEventListener('visibilitychange', ensureLiveCallUiVisible);
    window.addEventListener('sos-native-resume', () => {
      try {
        if (typeof App.reconcilePendingSecureCallSignals === 'function') {
          App.reconcilePendingSecureCallSignals('resume');
        }
      } catch (_) {}
      try {
        if (typeof App.runWebSecureCallRecovery === 'function') {
          App.runWebSecureCallRecovery('resume');
        } else if (App.CallSignalE2ee && typeof App.CallSignalE2ee.runWebSecureCallRecovery === 'function') {
          App.CallSignalE2ee.runWebSecureCallRecovery('resume');
        }
      } catch (_) {}
      ensureLiveCallUiVisible();
    });
  }

  // אתחול כשהדף נטען
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // חשיפת פונקציות
  Object.assign(App, {
    startVoiceCall: handleStartCall,
    endVoiceCall: handleEndCall,
    closeVoiceCallUI: closeCallDialog
  });
})(window);
