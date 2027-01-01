(function initP2PVideoSharing(window) {
  const App = window.NostrApp || (window.NostrApp = {});

  // חלק Guest P2P (p2p-video-sharing.js) – AC0: guest K via GuestP2PKeyVault only | HYPER CORE TECH
  const GUEST_KEY_STORAGE = 'p2p_guest_keys'; // legacy key name — never write plaintext again

  function guestVault() {
    return App.GuestP2PKeyVault || window.SosGuestP2PKeyVault || null;
  }

  async function ensureGuestVaultReady() {
    const v = guestVault();
    if (!v || typeof v.ensureReady !== 'function') return null;
    try {
      return await v.ensureReady();
    } catch (_e) {
      return null;
    }
  }

  function getOrCreateGuestKeys() {
    // Sync meta only — never returns privateKey (AC0)
    const v = guestVault();
    if (v && typeof v.getMetaSync === 'function') {
      const meta = v.getMetaSync();
      if (meta && meta.publicKey) {
        return { publicKey: meta.publicKey, isGuest: true, guestVault: true };
      }
    }
    // Kick async ensure; callers that need signing must await ensureGuestVaultReady / signGuestP2p
    if (v && typeof v.ensureReady === 'function') {
      Promise.resolve(v.ensureReady()).catch(function () {});
    }
    // Purge any leftover plaintext localStorage without reading K into page state
    try {
      if (v && typeof v.purgeLegacyPlaintext === 'function') v.purgeLegacyPlaintext();
      else window.localStorage.removeItem(GUEST_KEY_STORAGE);
    } catch (_e) {}
    return null;
  }

  function linkedP2pKeys() {
    const session = typeof App.getAccountSession === 'function' ? App.getAccountSession() : null;
    if (!session || session.role !== 'LINKED_DEVICE' || session.verified !== true) return null;
    if (App.SosCryptoSigner && typeof App.SosCryptoSigner.hasIdentityKey === 'function' && App.SosCryptoSigner.hasIdentityKey()) return null;
    const devicePub = String(session.deviceSignPub || '').trim().toLowerCase();
    const accountP = String(session.accountP || App.publicKey || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(devicePub) || !/^[0-9a-f]{64}$/.test(accountP)) return null;
    return { publicKey: devicePub, hasSigner: true, isGuest: false, linkedDevice: true, accountP: accountP };
  }

  function isGuestMode() {
    if (linkedP2pKeys()) return false;
    return !App.publicKey || !App.SosCryptoSigner?.hasIdentityKey();
  }

  function guestSchema() {
    return App.GuestP2PSchema || window.SosGuestP2PSchema || null;
  }

  function guestAccess() {
    return App.GuestAccessControl || window.SosGuestAccessControl || null;
  }

  function resolveP2pNetworkTag() {
    const S = guestSchema();
    if (S && typeof S.resolveNetworkTag === 'function') return S.resolveNetworkTag();
    if (typeof App.NETWORK_TAG === 'string' && App.NETWORK_TAG.trim()) return App.NETWORK_TAG.trim();
    return 'israel-network';
  }

  function withGuestNetworkTag(tags) {
    const S = guestSchema();
    if (S && typeof S.ensureNetworkTagOnTags === 'function') {
      return S.ensureNetworkTagOnTags(tags, resolveP2pNetworkTag());
    }
    const net = resolveP2pNetworkTag();
    const out = Array.isArray(tags) ? tags.slice() : [];
    out.push(['network', net]);
    return out;
  }

  function assertGroupP2PAllowed(keys, ctx) {
    const GAC = guestAccess();
    if (!GAC || typeof GAC.canUseGroupP2P !== 'function') {
      // Fail open only when V2 off and module missing; fail closed when V2 on
      if (window.SOS_ACCESS_CONTROL_V2 === true) {
        return { ok: false, code: 'GUEST_ACCESS_UNAVAILABLE' };
      }
      return { ok: true, code: 'NO_GAC_V2_OFF' };
    }
    const pk = keys && keys.publicKey ? keys.publicKey : App.publicKey;
    return GAC.canUseGroupP2P(pk, ctx || {});
  }

  function getEffectiveKeys() {
    const linked = linkedP2pKeys();
    if (linked) return linked;
    if (App.publicKey && App.SosCryptoSigner?.hasIdentityKey()) {
      return { publicKey: App.publicKey, hasSigner: true, isGuest: false };
    }
    const guest = getOrCreateGuestKeys();
    return guest || { publicKey: null, isGuest: true };
  }

  async function signLinkedDeviceP2p(event) {
    const api = window.SosWebLinkedDevices;
    const NT = window.NostrTools;
    if (!api || typeof api.withLinkedDeviceSigner !== 'function' || !NT || typeof NT.finalizeEvent !== 'function') return null;
    return api.withLinkedDeviceSigner(function (dev) {
      event.pubkey = dev.pub;
      const bytes = new Uint8Array(dev.privHex.length / 2);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(dev.privHex.substr(i * 2, 2), 16);
      return NT.finalizeEvent(event, bytes);
    });
  }

  async function signGuestOrRegisteredP2p(event, keys) {
    if (keys && keys.isGuest) {
      const v = guestVault();
      if (!v || typeof v.signP2pEvent !== 'function') return null;
      await ensureGuestVaultReady();
      return v.signP2pEvent(event);
    }
    if (App.SosCryptoSigner && typeof App.SosCryptoSigner.signP2pFile === 'function') {
      return Promise.resolve(App.SosCryptoSigner.signP2pFile(event));
    }
    return null;
  }

  // חלק P2P (p2p-video-sharing.js) – סינון ריליים בעייתיים כדי למנוע דרישות POW עודפות | HYPER CORE TECH
  function filterBlockedRelays(relays) {
    if (!Array.isArray(relays)) {
      return [];
    }
    const filtered = relays.filter((relayUrl) => relayUrl && !BLOCKED_RELAY_URLS.has(relayUrl));
    return filtered.length > 0 ? filtered : relays;
  }

  function getP2PRelays() {
    if (Array.isArray(App.p2pRelayUrls) && App.p2pRelayUrls.length) {
      return filterBlockedRelays(App.p2pRelayUrls);
    }
    if (Array.isArray(App.relayUrls) && App.relayUrls.length) {
      return filterBlockedRelays(App.relayUrls);
    }
    return [];
  }

  // חלק P2P (p2p-video-sharing.js) – הגדרות
  // משתמשים ב-Kind 30078 (NIP-78: Application-specific data) כי רוב הריליים תומכים בו
  // ה-d tag מזהה את סוג ההודעה: p2p-file, p2p-req, p2p-res
  const FILE_AVAILABILITY_KIND = 30078; // kind לפרסום זמינות קבצים (NIP-78)
  const FILE_REQUEST_KIND = 30078; // kind לבקשת קובץ (NIP-78)
  const FILE_RESPONSE_KIND = 30078; // kind לתשובה על בקשה (NIP-78)
  const P2P_VERSION = '2.15.6-chatqos1';
  const P2P_APP_TAG = 'sos-p2p-video'; // תג לזיהוי אירועי P2P של האפליקציה
  const SIGNAL_ENCRYPTION_ENABLED = window.NostrP2P_SIGNAL_ENCRYPTION === true; // legacy flag (ignored for private 30078; kept for docs/compat probes)
  // Private peer-addressed 30078 MUST use NIP-44. No plaintext outbound fallback.
  const P2P_PRIVATE_SIGNAL_FAMILY = 'sos-p2p-signal';
  const P2P_PRIVATE_SIGNAL_VERSION = 1;
  const MAX_P2P_PRIVATE_SIGNAL_PLAINTEXT_CHARS = 60000;
  const MAX_P2P_PRIVATE_SIGNAL_AGE_SEC = 300;
  const PRIVATE_P2P_SIGNAL_TYPES = new Set([
    'file-offer',
    'file-request',
    'file-response',
    'ice-candidate',
    'chunk-ack',
    'file-resend-request',
    'file-ready',
    'chunk-meta',
    'file-complete-ack',
    'ack',
    'file-resend-failed',
  ]);
  const recentPrivateSignalIds = new Map(); // eventId -> tsMs
  const MAX_RECENT_PRIVATE_SIGNAL_IDS = 400;
  const SIGNAL_RATE_WINDOW_MS = 1000;
  const MAX_SIGNALS_PER_WINDOW = 3;
  const CHUNK_SIZE = 16384; // 16KB chunks
  const BLOCKED_RELAY_URLS = new Set((window.NostrP2P_BLOCKED_RELAYS || ['wss://nos.lol', 'wss://nostr-02.uid.ovh']));
  // זיהוי מובייל להתאמת משאבים
  const IS_MOBILE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  
  const MAX_CONCURRENT_P2P_TRANSFERS =
    typeof window.NostrP2P_MAX_CONCURRENT_TRANSFERS === 'number'
      ? window.NostrP2P_MAX_CONCURRENT_TRANSFERS
      : (IS_MOBILE ? 2 : 3); // מובייל: 2, דסקטופ: 3
  const MAX_PEER_ATTEMPTS_PER_FILE =
    typeof window.NostrP2P_MAX_PEER_ATTEMPTS === 'number'
      ? window.NostrP2P_MAX_PEER_ATTEMPTS
      : 5; // ננסה עד 5 peers לפני fallback
  const MAX_DOWNLOAD_TIMEOUT = window.NostrP2P_DOWNLOAD_TIMEOUT || 45000; // בסיס; מתארך עם progress | HYPER CORE TECH
  const ANSWER_TIMEOUT = window.NostrP2P_ANSWER_TIMEOUT || 10000; // nobody waits for it: the server starts after 2 seconds. With a stuck relay the first answer takes up to 9
  const ANSWER_RETRY_LIMIT = window.NostrP2P_ANSWER_RETRY_LIMIT || 1; // ניסיון אחד בלבד - עוברים ל-peer הבא מהר
  const ANSWER_RETRY_DELAY = window.NostrP2P_ANSWER_RETRY_DELAY || 500; // חצי שנייה בין ניסיונות

  // חלק Network Tiers (p2p-video-sharing.js) – P2P קודם; Blossom = fallback/משגיח | HYPER CORE TECH
  const NETWORK_TIER_BOOTSTRAP_MAX = 0;   // nobody else is connected → Blossom
  const NETWORK_TIER_HYBRID_MAX = 10;
  const HYBRID_BLOSSOM_POSTS = 1;         // מאומת + peers: first-paint אחד מ-Blossom, אחר כך P2P | HYPER CORE TECH
  const INITIAL_LOAD_TIMEOUT = 12000;     // בסיס לפני progress; עם בתים ממתינים עד hard-cap | HYPER CORE TECH
  const AVAILABILITY_PUBLISH_DELAY = 2000;
  const PEER_COUNT_CACHE_TTL = 110000; // who holds a file is asked separately; this only says whether anybody is here
  const CONSECUTIVE_FAILURES_THRESHOLD = 5;
  const P2P_PROGRESS_STALL_MS = 15000;    // בלי בתים חדשים → timeout | HYPER CORE TECH
  const P2P_HARD_CAP_MS = 120000;         // תקרת הורדה אחת | HYPER CORE TECH
  const SLOW_DOWNLOAD_BPS = 50 * 1024;    // מתחת ל־50KB/s → pipeline + Blossom משגיח | HYPER CORE TECH
  const SLOW_PROBE_MS = 2000;             // חלון מדידת מהירות לפני פתיחת מקור נוסף | HYPER CORE TECH
  const BLOSSOM_FETCH_TIMEOUT_MS = 45000; // timeout ל-Blossom (AbortController) | HYPER CORE TECH
  const MAX_PARALLEL_PEERS_PER_FILE = 2;  // עד 2 משתמשים במקביל לאותו קובץ | HYPER CORE TECH
  // חלק Adaptive Heartbeat (p2p-video-sharing.js) – תדירות דינמית לפי גודל רשת | HYPER CORE TECH
  // שלב 2 ייעול ריליי – מרווחים מתונים בחזית; שירותי רקע לא משתנים | HYPER CORE TECH
  const HEARTBEAT_INTERVALS = {
    BOOTSTRAP: 45000,   // רשת קטנה (1-3 peers): כל 45 שניות
    HYBRID: 90000,      // רשת בינונית (4-10 peers): כל 90 שניות
    P2P_FULL: 180000    // רשת גדולה (10+ peers): כל 3 דקות
  };
  let HEARTBEAT_INTERVAL = 90000;         // ברירת מחדל HYBRID - יתעדכן דינמית
  const HEARTBEAT_LOOKBACK = 180;         // חיפוש heartbeats מ-3 דקות אחורה (מותאם ל-P2P_FULL)
  let heartbeatTimerId = null;            // טיימר דינמי לפי HEARTBEAT_INTERVAL העדכני | HYPER CORE TECH
  
  // חלק Guest P2P (p2p-video-sharing.js) – first-paint בלבד מ-Blossom; שאר P2P | HYPER CORE TECH
  const GUEST_P2P_TIMEOUT = 8000;
  const GUEST_MAX_PEER_SEARCH_TIME = 5000;
  const GUEST_MAX_PEERS_TO_TRY = 2;

  // חלק Chat DC (p2p-video-sharing.js) – מדיה פיד על sos-chat בלי PC נפרד | HYPER CORE TECH
  const FEED_PATH = {
    CHAT_DC: 'chat-dc',
    PERSISTENT: 'persistent',
    WEBRTC_NEW: 'webrtc-file-request',
  };
  const CHAT_DC_WARM_MS = IS_MOBILE ? 5000 : 6500;
  const pendingChatDcDownloads = new Map(); // peerKey -> pending download
  const chatDcDownloadChains = new Map();   // peerKey -> Promise queue
  const chatDcServeChains = new Map();      // peerKey -> Promise queue
  const liveFeedAborts = new Set();

  function isChatUiOpen() {
    try {
      if (App.chatState && typeof App.chatState.isOpen === 'boolean') return !!App.chatState.isOpen;
    } catch (_) {}
    try {
      const panel = document.getElementById('chatPanel');
      if (panel && !panel.hasAttribute('hidden')) return true;
    } catch (_) {}
    return false;
  }

  function hasChatFileTransfer(peerKey) {
    try {
      const t = App.activeP2PTransfers;
      if (!(t instanceof Map) || t.size === 0) return false;
      if (!peerKey) return true;
      const pk = String(peerKey).toLowerCase();
      for (const tr of t.values()) {
        if (String(tr.peerPubkey || '').toLowerCase() === pk) return true;
      }
    } catch (_) {}
    return false;
  }

  function isInCall() {
    try {
      if (window.__sosIncomingCallActive || document.body?.classList.contains('sos-call-active')) return true;
      return !!(App.voiceCall?.getState?.()?.currentPeer || App.videoCall?.getState?.()?.currentPeer);
    } catch (_) {
      return false;
    }
  }

  /** The closed app gives files only on Wi-Fi with enough battery. A chat file may have woken it on mobile data. */
  function notNow() {
    try { return window.__sosBackgroundPage === true && window.SosBackground?.mayWorkInBackground?.() === false; } catch (_) { return false; }
  }

  /** Files pass between users all the time, also while SO-CALL is open. Only a call and a file of the chat itself come first. */
  function shouldDeferFeedMedia(peerKey) {
    return window.__sosHistSyncActive === true || isInCall() || notNow() || hasChatFileTransfer(peerKey);
  }

  function abortFeedChatDcForPeer(peerKey, reason) {
    const key = String(peerKey || '').toLowerCase();
    const pending = pendingChatDcDownloads.get(key);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingChatDcDownloads.delete(key);
    try { pending.reject(new Error(reason || 'chat-priority')); } catch (_) {}
  }

  /** A call or a file of the chat starts: what is on its way for the feed makes room at once. */
  function pauseFeedMediaForChat(reason) {
    log('info', `[feed-session] pause for chat`, { reason: reason || 'chat' });
    pendingChatDcDownloads.forEach((_pending, key) => {
      abortFeedChatDcForPeer(key, 'chat-priority');
    });
    liveFeedAborts.forEach((ac) => {
      try { ac.abort(); } catch (_) {}
    });
    liveFeedAborts.clear();
  }


  // חלק P2P (p2p-video-sharing.js) – WebRTC config עם תמיכה מלאה ב-Safari/iOS | HYPER CORE TECH
  const RTC_CONFIG = Array.isArray(window.NostrRTC_ICE) && window.NostrRTC_ICE.length
    ? { iceServers: window.NostrRTC_ICE, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' }
    : {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun3.l.google.com:19302' },
          // TURN servers חינמיים לשיפור חיבוריות (במיוחד למובייל ו-Safari)
          {
            urls: 'turn:openrelay.metered.ca:80',
            username: 'openrelayproject',
            credential: 'openrelayproject'
          },
          {
            urls: 'turn:openrelay.metered.ca:443',
            username: 'openrelayproject',
            credential: 'openrelayproject'
          },
          // TURN עם TCP עבור רשתות מוגבלות (Safari/iOS)
          {
            urls: 'turn:openrelay.metered.ca:443?transport=tcp',
            username: 'openrelayproject',
            credential: 'openrelayproject'
          }
        ],
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle', // חלק תאימות Safari – מאחד את כל ה-streams לחיבור אחד | HYPER CORE TECH
        rtcpMuxPolicy: 'require'    // חלק תאימות Safari – דורש RTCP multiplexing | HYPER CORE TECH
      };

  // חלק P2P (p2p-video-sharing.js) – מצב המערכת
  const state = {
    availableFiles: new Map(), // hash -> { blob, mimeType, size, timestamp }
    activePeers: new Map(), // hash -> Set(pubkeys)
    activeConnections: new Map(), // connectionId -> RTCPeerConnection
    pendingConnections: new Map(), // connectionId -> { pc, timeout }
    // חלק Persistent Connections (p2p-video-sharing.js) – שמירת חיבורים פעילים לשימוש חוזר | HYPER CORE TECH
    persistentPeers: new Map(), // peerPubkey -> { pc, channel, lastUsed, filesTransferred }
    // חלק WebRTC (p2p-video-sharing.js) – ניהול תור ל-ICE candidates עד שה-remote description מוכן | HYPER CORE TECH
    pendingIceCandidates: new Map(), // connectionId -> RTCIceCandidate[]
    downloadQueue: new Map(), // hash -> Promise
    signalTimestamps: [],
    activeTransferSlots: 0,
    pendingTransferResolvers: [],
    // חלק Network Tiers (p2p-video-sharing.js) – מצב רשת ומטמון peers | HYPER CORE TECH
    networkTier: 'UNKNOWN',           // BOOTSTRAP | HYBRID | P2P_FULL | UNKNOWN
    lastPeerCount: 0,                 // ספירת peers אחרונה
    lastPeerCountTime: 0,             // זמן ספירה אחרונה
    consecutiveP2PFailures: 0,        // כשלונות P2P ברצף
    // מעקב מהירויות בזמן אמת
    activeDownload: null,             // { hash, peers, startTime, bytesReceived, speed }
    activeUpload: null,               // { hash, startTime, bytesSent, speed }
    activeUploadCount: 0,             // כמה העלאות פעילות כרגע
    peerLoadScores: new Map(),        // peer -> { downloads, bytes, lastUsed } | HYPER CORE TECH
    peerInflight: new Map(),          // peer -> מספר הורדות פעילות | HYPER CORE TECH
    pipelineWantMore: false,          // רמז לפיד: לפתוח קובץ נוסף מ-peer אחר | HYPER CORE TECH
    lastFeedProgressAt: Date.now(),   // משגיח זרימה לפיד | HYPER CORE TECH
    // מעקב העלאות ממתינות לאישור - מנורה מהבהבת עד שמישהו הוריד
    pendingUploads: new Map(),        // hash -> { timestamp, confirmed: false }
    uploadListeners: new Set(),       // callbacks לעדכון UI כשהעלאה אושרה
    // חלק Leader Election (p2p-video-sharing.js) – מניעת כפילויות בין לשוניות | HYPER CORE TECH
    isLeader: false,                  // האם הלשונית הזו היא המנהיגה
    tabId: Math.random().toString(36).substr(2, 9), // מזהה ייחודי ללשונית
  };
  
  // חלק Leader Election (p2p-video-sharing.js) – BroadcastChannel לתקשורת בין לשוניות | HYPER CORE TECH
  const LEADER_CHANNEL_NAME = 'sos-p2p-leader';
  const LEADER_HEARTBEAT_INTERVAL = 2000; // 2 שניות
  const LEADER_TIMEOUT = 5000; // 5 שניות בלי heartbeat = המנהיג מת
  let leaderChannel = null;
  let lastLeaderHeartbeat = 0;
  let leaderHeartbeatTimer = null;
  let leaderCheckTimer = null;
  
  function setupLeaderElection() {
    try {
      leaderChannel = new BroadcastChannel(LEADER_CHANNEL_NAME);
      
      leaderChannel.onmessage = (event) => {
        const { type, tabId, timestamp } = event.data;
        
        if (type === 'leader-heartbeat' && tabId !== state.tabId) {
          // יש מנהיג אחר - אנחנו לא המנהיג
          lastLeaderHeartbeat = timestamp;
          if (state.isLeader) {
            // היינו מנהיגים אבל מישהו אחר לקח - נוותר
            state.isLeader = false;
            log('info', '👑➡️ ויתרנו על מנהיגות ללשונית אחרת');
            stopLeaderDuties();
          }
        } else if (type === 'leader-claim' && tabId !== state.tabId) {
          // מישהו מנסה להיות מנהיג
          if (state.isLeader) {
            // אנחנו כבר מנהיגים - נשלח heartbeat מיידי
            sendLeaderHeartbeat();
          }
        } else if (type === 'leader-resign' && tabId !== state.tabId) {
          // המנהיג התפטר - ננסה לקחת
          setTimeout(() => tryBecomeLeader(), Math.random() * 500);
        }
      };
      
      // ניסיון ראשון להיות מנהיג
      setTimeout(() => tryBecomeLeader(), Math.random() * 1000);
      
      // בדיקה תקופתית אם המנהיג עדיין חי
      leaderCheckTimer = setInterval(() => {
        if (!state.isLeader && Date.now() - lastLeaderHeartbeat > LEADER_TIMEOUT) {
          // המנהיג מת - ננסה לקחת
          log('info', '💀 המנהיג לא מגיב - מנסה לקחת מנהיגות');
          tryBecomeLeader();
        }
      }, LEADER_TIMEOUT / 2);
      
      // כשהלשונית נסגרת - נתפטר
      window.addEventListener('beforeunload', () => {
        if (state.isLeader && leaderChannel) {
          leaderChannel.postMessage({ type: 'leader-resign', tabId: state.tabId, timestamp: Date.now() });
        }
      });
      
      log('info', '📡 Leader Election מופעל', { tabId: state.tabId });
    } catch (err) {
      // BroadcastChannel לא נתמך - נהיה מנהיג אוטומטית
      log('warn', '⚠️ BroadcastChannel לא נתמך - מפעיל P2P ללא תיאום');
      state.isLeader = true;
    }
  }
  
  function tryBecomeLeader() {
    if (state.isLeader) return;
    
    // שולחים הודעת claim
    if (leaderChannel) {
      leaderChannel.postMessage({ type: 'leader-claim', tabId: state.tabId, timestamp: Date.now() });
    }
    
    // ממתינים קצת לראות אם מישהו מתנגד
    setTimeout(() => {
      if (!state.isLeader && Date.now() - lastLeaderHeartbeat > LEADER_TIMEOUT) {
        // אף אחד לא מנהיג - אנחנו לוקחים
        state.isLeader = true;
        log('success', '👑 הלשונית הזו היא המנהיגה!', { tabId: state.tabId });
        startLeaderDuties();
      }
    }, 500);
  }
  
  function sendLeaderHeartbeat() {
    if (!state.isLeader || !leaderChannel) return;
    leaderChannel.postMessage({ type: 'leader-heartbeat', tabId: state.tabId, timestamp: Date.now() });
  }
  
  let heartbeatSentAt = 0;

  function startLeaderDuties() {
    // שליחת heartbeat תקופתי
    sendLeaderHeartbeat();
    leaderHeartbeatTimer = setInterval(sendLeaderHeartbeat, LEADER_HEARTBEAT_INTERVAL);
    // Others see this user from the start and not only after the first interval.
    sendHeartbeat();
    setTimeout(() => { if (!heartbeatSentAt) sendHeartbeat(); }, 5000);
  }
  
  function stopLeaderDuties() {
    if (leaderHeartbeatTimer) {
      clearInterval(leaderHeartbeatTimer);
      leaderHeartbeatTimer = null;
    }
  }
  
  // בדיקה אם מותר לבצע פעולות P2P (רק למנהיג)
  function isP2PAllowed() {
    return state.isLeader && !notNow();
  }

  const logState = {
    throttle: new Map(),
    downloadProgress: new Map(),
  };

  // חלק Background (p2p-video-sharing.js) – מנגנון לשמירה על פעילות ברקע | HYPER CORE TECH
  // כשהדף ברקע, הדפדפן מאט את setInterval. נשתמש ב-Web Worker לשמירה על heartbeat
  let backgroundWorker = null;
  let isPageVisible = true;
  
  // יצירת Web Worker inline לשמירה על פעילות ברקע
  function createBackgroundWorker() {
    const workerCode = `
      let heartbeatInterval = null;
      
      self.onmessage = function(e) {
        if (e.data.type === 'start') {
          if (heartbeatInterval) clearInterval(heartbeatInterval);
          heartbeatInterval = setInterval(() => {
            self.postMessage({ type: 'heartbeat' });
          }, e.data.interval || 60000);
        } else if (e.data.type === 'stop') {
          if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
          }
        }
      };
    `;
    
    try {
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const worker = new Worker(URL.createObjectURL(blob));
      
      worker.onmessage = function(e) {
        if (e.data.type === 'heartbeat' && !isPageVisible) {
          // שליחת heartbeat כשהדף ברקע
          sendHeartbeat();
        }
      };
      
      return worker;
    } catch (err) {
      console.warn('P2P: לא ניתן ליצור Web Worker לרקע', err);
      return null;
    }
  }
  
  // מעקב אחרי מצב הדף (visible/hidden)
  function setupVisibilityTracking() {
    document.addEventListener('visibilitychange', () => {
      isPageVisible = document.visibilityState === 'visible';
      
      if (isPageVisible) {
        // הדף חזר לפוקוס - נשלח heartbeat מיידי ונעצור את ה-worker
        log('info', '👁️ הדף חזר לפוקוס - שולח heartbeat');
        sendHeartbeat();
        if (backgroundWorker) {
          backgroundWorker.postMessage({ type: 'stop' });
        }
      } else {
        // הדף עבר לרקע - נפעיל את ה-worker
        log('info', '🌙 הדף ברקע - מפעיל heartbeat ברקע');
        if (!backgroundWorker) {
          backgroundWorker = createBackgroundWorker();
        }
        if (backgroundWorker) {
          backgroundWorker.postMessage({ type: 'start', interval: HEARTBEAT_INTERVAL });
        }
      }
    });
    
    // ניסיון להשתמש ב-Page Lifecycle API אם זמין
    if ('onfreeze' in document) {
      document.addEventListener('freeze', () => {
        log('info', '❄️ הדף הוקפא - שולח heartbeat אחרון');
        sendHeartbeat();
      });
      
      document.addEventListener('resume', () => {
        log('info', '🔥 הדף התעורר - שולח heartbeat');
        sendHeartbeat();
      });
    }
  }

  function runExclusiveDownload(key, factory) {
    if (!key) {
      return factory();
    }
    if (state.downloadQueue.has(key)) {
      log('info', '♻️ מצטרף להורדה קיימת', { key }, {
        throttleKey: `join-${key}`,
        throttleMs: 5000,
      });
      return state.downloadQueue.get(key);
    }
    const wrapped = (async () => {
      try {
        return await factory();
      } finally {
        state.downloadQueue.delete(key);
      }
    })();
    state.downloadQueue.set(key, wrapped);
    return wrapped;
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // פונקציה לטעינת וידאו דרך video element כדי לעקוף CORS
  // הדפדפן מאפשר ל-video element לטעון מכל מקור, גם בלי CORS headers
  function fetchViaVideoElement(url, mimeType) {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous'; // ננסה עם anonymous קודם
      video.preload = 'auto';
      video.muted = true;
      
      const timeout = setTimeout(() => {
        video.src = '';
        reject(new Error('Video element load timeout'));
      }, 30000);
      
      video.onloadeddata = async () => {
        clearTimeout(timeout);
        try {
          // ננסה לצלם frame מהוידאו כדי לוודא שהוא נטען
          // אם זה עובד, נחזיר את ה-URL כ-blob
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 360;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0);
          
          // הוידאו נטען בהצלחה - נחזיר blob ריק כסימן שהוידאו זמין
          // הוידאו יוצג ישירות מה-URL
          const blob = new Blob([], { type: mimeType || 'video/mp4' });
          blob._directUrl = url; // סימון שזה URL ישיר
          video.src = '';
          resolve(blob);
        } catch (err) {
          video.src = '';
          reject(err);
        }
      };
      
      video.onerror = () => {
        clearTimeout(timeout);
        video.src = '';
        reject(new Error('Video element failed to load'));
      };
      
      // ננסה בלי crossOrigin אם נכשל
      video.src = url;
    });
  }

  // חלק איזון עומסים (p2p-video-sharing.js) – הקצאת משבצות הורדה כדי למנוע עומס מיידי על הרשת | HYPER CORE TECH
  async function acquireDownloadSlot(label) {
    if (MAX_CONCURRENT_P2P_TRANSFERS <= 0) {
      return null;
    }
    return new Promise((resolve) => {
      const tryStart = () => {
        if (state.activeTransferSlots < MAX_CONCURRENT_P2P_TRANSFERS) {
          state.activeTransferSlots += 1;
          log('info', '🎯 הוקצתה משבצת הורדת P2P', {
            label: label?.slice?.(0, 16) || 'unknown',
            activeTransfers: state.activeTransferSlots,
          });
          resolve(() => releaseDownloadSlot(label));
          return true;
        }
        return false;
      };

      if (!tryStart()) {
        // הגבלת גודל התור - מותאם למכשיר
        const MAX_PENDING_TRANSFERS = IS_MOBILE ? 10 : 30;
        if (state.pendingTransferResolvers.length >= MAX_PENDING_TRANSFERS) {
          log('warn', '⚠️ תור הורדות מלא - דוחה בקשה', {
            label: label?.slice?.(0, 16) || 'unknown',
            queueLength: state.pendingTransferResolvers.length,
          });
          resolve(null); // מחזיר null במקום פונקציית שחרור
          return;
        }
        
        log('info', '⌛ עומס הורדות – נכנס לתור', {
          label: label?.slice?.(0, 16) || 'unknown',
          queueLength: state.pendingTransferResolvers.length + 1,
        });
        state.pendingTransferResolvers.push(() => {
          tryStart();
        });
      }
    });
  }

  function releaseDownloadSlot(label) {
    if (MAX_CONCURRENT_P2P_TRANSFERS <= 0) {
      return;
    }
    if (state.activeTransferSlots > 0) {
      state.activeTransferSlots -= 1;
    }
    log('info', '⬅️ משבצת הורדה שוחררה', {
      label: label?.slice?.(0, 16) || 'unknown',
      activeTransfers: state.activeTransferSlots,
    });
    const nextResolver = state.pendingTransferResolvers.shift();
    if (typeof nextResolver === 'function') {
      nextResolver();
    }
  }

  // חלק סיגנלים (p2p-video-sharing.js) – NIP-44 חובה ל-30078 פרטי; ללא fallback גלוי | HYPER CORE TECH
  function p2pPrivateSignalFail(code, detail) {
    const err = new Error(detail ? String(code) + ': ' + String(detail) : String(code));
    err.code = code || 'P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED';
    err.name = 'P2PPrivateSignalError';
    throw err;
  }

  function requireP2pHexPriv(hexKey) {
    if (typeof hexKey !== 'string' || !hexKey.trim()) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'empty private key');
    }
    const clean = hexKey.trim().toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{64}$/.test(clean)) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'bad private key');
    }
    const hexToBytes =
      (window.NostrTools && window.NostrTools.utils && window.NostrTools.utils.hexToBytes) ||
      (typeof App.hexToBytes === 'function' ? App.hexToBytes : null);
    if (typeof hexToBytes !== 'function') {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'hexToBytes unavailable');
    }
    const bytes = hexToBytes(clean);
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) out[i] = (bytes[i] || 0) & 0xff;
    return out;
  }

  function requireP2pHexPubkey(pk, code) {
    if (typeof pk !== 'string' || !/^[0-9a-fA-F]{64}$/.test(pk.trim())) {
      p2pPrivateSignalFail(code || 'P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'bad recipient pubkey');
    }
    return pk.trim().toLowerCase();
  }

  function getP2pNip44() {
    const NT = window.NostrTools;
    const nip44 = NT && NT.nip44;
    if (!nip44 || !nip44.v2 || typeof nip44.v2.encrypt !== 'function' || typeof nip44.v2.decrypt !== 'function') {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'NIP44 unavailable');
    }
    const getConversationKey =
      (nip44.v2.utils && nip44.v2.utils.getConversationKey) || nip44.getConversationKey;
    if (typeof getConversationKey !== 'function') {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'getConversationKey missing');
    }
    return {
      encrypt: nip44.v2.encrypt.bind(nip44.v2),
      decrypt: nip44.v2.decrypt.bind(nip44.v2),
      getConversationKey,
    };
  }

  async function linkedDeviceNip44(peerPub, mode, payload) {
    const linked = linkedP2pKeys();
    const LD = window.SosWebLinkedDevices;
    if (!linked || !LD || typeof LD.withLinkedDeviceSigner !== 'function') return null;
    const api = getP2pNip44();
    const peer = requireP2pHexPubkey(peerPub, mode === 'encrypt' ? 'P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED' : 'P2P_PRIVATE_SIGNAL_DECRYPT_FAILED');
    return LD.withLinkedDeviceSigner(function (dev) {
      if (String(dev.pub || '').toLowerCase() !== linked.publicKey) return null;
      const priv = new Uint8Array(32);
      for (let i = 0; i < 32; i += 1) priv[i] = parseInt(String(dev.privHex || '').substr(i * 2, 2), 16);
      const conversation = api.getConversationKey(priv, peer);
      return mode === 'encrypt' ? api.encrypt(payload, conversation) : api.decrypt(payload, conversation);
    });
  }

  function looksLikePrivateP2pSignalEnvelope(raw) {
    let obj = raw;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.charAt(0) !== '{') return false;
      try {
        obj = JSON.parse(trimmed);
      } catch (_e) {
        return false;
      }
    }
    return !!(
      obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      obj.family === P2P_PRIVATE_SIGNAL_FAMILY &&
      obj.v === P2P_PRIVATE_SIGNAL_VERSION &&
      obj.alg === 'nip44' &&
      typeof obj.ct === 'string' &&
      obj.ct
    );
  }

  function looksLikeLegacyPrivateP2pSignalPlaintext(raw) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.charAt(0) !== '{') return false;
    if (looksLikePrivateP2pSignalEnvelope(trimmed)) return false;
    try {
      const obj = JSON.parse(trimmed);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
      if (typeof obj.type !== 'string' || !PRIVATE_P2P_SIGNAL_TYPES.has(obj.type)) return false;
      return true;
    } catch (_e) {
      return false;
    }
  }

  async function encryptPrivateP2pSignalPayload(plaintext, recipientPubkey, senderPrivateKeyHex) {
    if (typeof plaintext !== 'string' || !plaintext) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'empty plaintext');
    }
    if (plaintext.length > MAX_P2P_PRIVATE_SIGNAL_PLAINTEXT_CHARS) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'plaintext too large');
    }
    const recipient = requireP2pHexPubkey(recipientPubkey, 'P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED');
    let ct;
    try {
      if (linkedP2pKeys()) {
        ct = await linkedDeviceNip44(recipient, 'encrypt', plaintext);
      } else {
        if (!App.SosCryptoSigner || typeof App.SosCryptoSigner.nip44P2pEncrypt !== 'function') {
          p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'signer unavailable');
        }
        ct = await Promise.resolve(App.SosCryptoSigner.nip44P2pEncrypt(plaintext, recipient));
      }
    } catch (err) {
      if (err && err.code === 'P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED') throw err;
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', err && err.message ? err.message : 'encrypt failed');
    }
    if (typeof ct !== 'string' || !ct) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'empty ciphertext');
    }
    return JSON.stringify({
      family: P2P_PRIVATE_SIGNAL_FAMILY,
      v: P2P_PRIVATE_SIGNAL_VERSION,
      alg: 'nip44',
      ct,
    });
  }

  async function decryptPrivateP2pSignalPayload(rawContent, senderPubkey, localPrivateKeyHex) {
    let env = rawContent;
    if (typeof rawContent === 'string') {
      try {
        env = JSON.parse(rawContent);
      } catch (_e) {
        p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_DECRYPT_FAILED', 'envelope JSON invalid');
      }
    }
    if (!looksLikePrivateP2pSignalEnvelope(env)) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_DECRYPT_FAILED', 'unsupported envelope');
    }
    const sender = requireP2pHexPubkey(senderPubkey, 'P2P_PRIVATE_SIGNAL_DECRYPT_FAILED');
    try {
      let plain;
      if (linkedP2pKeys()) {
        plain = await linkedDeviceNip44(sender, 'decrypt', env.ct);
      } else {
        if (!App.SosCryptoSigner || typeof App.SosCryptoSigner.nip44P2pDecrypt !== 'function') {
          p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_DECRYPT_FAILED', 'signer unavailable');
        }
        plain = await Promise.resolve(App.SosCryptoSigner.nip44P2pDecrypt(env.ct, sender));
      }
      if (typeof plain !== 'string' || !plain) {
        p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_DECRYPT_FAILED', 'empty plaintext');
      }
      return plain;
    } catch (err) {
      if (err && err.code === 'P2P_PRIVATE_SIGNAL_DECRYPT_FAILED') throw err;
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_DECRYPT_FAILED', err && err.message ? err.message : 'decrypt failed');
    }
  }

  async function prepareSignalContent(payload, peerPubkey) {
    // PRIVATE 30078 only: mandatory NIP-44. ZERO plaintext fallback.
    void SIGNAL_ENCRYPTION_ENABLED; // legacy flag intentionally unused for private path
    const keys = getEffectiveKeys();
    if (!keys || !(keys.hasSigner || App.SosCryptoSigner?.hasIdentityKey())) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'missing local private key');
    }
    if (!peerPubkey) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'missing recipient');
    }
    const wire = await encryptPrivateP2pSignalPayload(payload, peerPubkey, null);
    return { content: wire, encrypted: true };
  }

  async function extractSignalContent(rawContent, senderPubkey) {
    const keys = getEffectiveKeys();
    if (!rawContent || typeof rawContent !== 'string') {
      return null;
    }
    if (looksLikePrivateP2pSignalEnvelope(rawContent)) {
      if (!keys || !(keys.hasSigner || App.SosCryptoSigner?.hasIdentityKey())) return null;
      try {
        const plain = await decryptPrivateP2pSignalPayload(rawContent, senderPubkey, null);
        return { plaintext: plain, legacy: false, encrypted: true };
      } catch (_err) {
        try {
          console.warn(
            '[SO-CALL SECURITY] rejected private 30078 decrypt failure peer=' +
              String(senderPubkey || '').slice(0, 8),
          );
        } catch (_e) {}
        return null;
      }
    }
    // LEGACY_READ_ONLY: accept old plaintext private signals for already-deployed peers.
    if (looksLikeLegacyPrivateP2pSignalPlaintext(rawContent)) {
      try {
        console.warn(
          '[SO-CALL SECURITY] LEGACY_READ_ONLY private 30078 plaintext accepted peer=' +
            String(senderPubkey || '').slice(0, 8),
        );
      } catch (_e) {}
      return { plaintext: rawContent, legacy: true, encrypted: false };
    }
    try {
      console.warn(
        '[SO-CALL SECURITY] rejected private 30078 unsupported content peer=' +
          String(senderPubkey || '').slice(0, 8),
      );
    } catch (_e) {}
    return null;
  }

  function rememberPrivateSignalEventId(eventId) {
    if (!eventId || typeof eventId !== 'string') return false;
    const now = Date.now();
    if (recentPrivateSignalIds.has(eventId)) return true;
    recentPrivateSignalIds.set(eventId, now);
    if (recentPrivateSignalIds.size > MAX_RECENT_PRIVATE_SIGNAL_IDS) {
      const keys = Array.from(recentPrivateSignalIds.keys());
      for (let i = 0; i < Math.floor(keys.length / 2); i += 1) {
        recentPrivateSignalIds.delete(keys[i]);
      }
    }
    // AC8: also persist id in session-scoped guest replay cache (no secrets)
    try {
      const S = guestSchema();
      if (S && typeof S.rememberGuestEventId === 'function') {
        if (S.rememberGuestEventId(eventId, MAX_P2P_PRIVATE_SIGNAL_AGE_SEC)) {
          return true;
        }
      }
    } catch (_e) {}
    return false;
  }

  /** All the groups of the index hold files for each other. A group that is not in it shares only with itself. */
  function sharingGroupOf(event) {
    const own = resolveP2pNetworkTag();
    const tag = ((event.tags || []).find((t) => t[0] === 'network') || [])[1];
    if (!tag || tag === own) return own;
    return App.GroupDirectory?.groups().some((g) => g.networkTag === tag) ? tag : own;
  }

  /**
   * AC8: validate public guest/registered heartbeat & file-availability shapes.
   * V2 OFF: exact legacy shapes without network tag accepted (Package 889 compat).
   * V2 ON: missing network tag rejected (strict group binding).
   */
  function validateIncomingPublicP2p30078(event) {
    const S = guestSchema();
    if (!S || typeof S.validateGuest30078 !== 'function') return true; // schema not loaded: do not hard-break discovery
    const draft = {
      kind: event.kind,
      created_at: event.created_at,
      tags: event.tags,
      content: typeof event.content === 'string' ? event.content : '',
    };
    const FF = App.FeatureFlags;
    const v2On =
      window.SOS_ACCESS_CONTROL_V2 === true &&
      !(FF && typeof FF.accessControlV2Scope === 'function' && FF.accessControlV2Scope() === 'CONTROL_PLANE');
    const result = S.validateGuest30078(draft, {
      direction: 'receive',
      allowLegacyNoNetwork: !v2On,
      networkTag: sharingGroupOf(event),
    });
    return !!(result && result.ok);
  }

  function isPrivateSignalEventFresh(event) {
    const created = Number(event && event.created_at);
    if (!Number.isFinite(created) || !Number.isInteger(created)) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (created > nowSec + 120) return false;
    if (nowSec - created > MAX_P2P_PRIVATE_SIGNAL_AGE_SEC) return false;
    return true;
  }

  function validatePrivateP2pSignalMessage(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
    if (typeof message.type !== 'string' || !PRIVATE_P2P_SIGNAL_TYPES.has(message.type)) return false;
    return true;
  }

  // חלק אבטחה (p2p-video-sharing.js) – אימות נמען לסיגנלי 30078 פרטיים לפני פענוח | HYPER CORE TECH
  function getIncomingFileSignalRecipient(event) {
    const tags = event && Array.isArray(event.tags) ? event.tags : [];
    for (let i = 0; i < tags.length; i++) {
      const tag = tags[i];
      if (Array.isArray(tag) && tag[0] === 'p') {
        return typeof tag[1] === 'string' ? tag[1].toLowerCase() : '';
      }
    }
    return '';
  }

  function verifyIncomingFileSignalEvent(event) {
    let idLabel = '';
    try {
      idLabel = event && event.id ? String(event.id).slice(0, 8) : '';
      const AppRef = window.NostrApp || {};
      const strict = (typeof AppRef.strictVerifyNostrEvent === 'function')
        ? AppRef.strictVerifyNostrEvent
        : (window.NostrEventIntegrity && window.NostrEventIntegrity.strictVerifyNostrEvent);
      if (typeof strict !== 'function' || strict(event) !== true) {
        console.warn('[SO-CALL SECURITY] rejected invalid signed event kind=30078 id=' + idLabel);
        return false;
      }
      return true;
    } catch (_err) {
      console.warn('[SO-CALL SECURITY] rejected invalid signed event kind=30078 id=' + idLabel);
      return false;
    }
  }

  function verifyIncomingFileSignalRecipient(event) {
    let idLabel = '';
    try {
      idLabel = event && event.id ? String(event.id).slice(0, 8) : '';
      const keys = getEffectiveKeys();
      const self = (keys && keys.publicKey ? String(keys.publicKey) : '').toLowerCase();
      const sender = event && typeof event.pubkey === 'string' ? event.pubkey.toLowerCase() : '';
      if (!self || !sender) {
        console.warn('[SO-CALL SECURITY] rejected event for wrong recipient kind=30078 id=' + idLabel);
        return false;
      }
      if (sender === self) {
        return true;
      }
      const recipient = getIncomingFileSignalRecipient(event);
      if (!recipient || recipient !== self) {
        console.warn('[SO-CALL SECURITY] rejected event for wrong recipient kind=30078 id=' + idLabel);
        return false;
      }
      return true;
    } catch (_err) {
      console.warn('[SO-CALL SECURITY] rejected event for wrong recipient kind=30078 id=' + idLabel);
      return false;
    }
  }

  async function throttleSignals() {
    while (true) {
      const now = Date.now();
      state.signalTimestamps = state.signalTimestamps.filter((ts) => now - ts < SIGNAL_RATE_WINDOW_MS);
      if (state.signalTimestamps.length < MAX_SIGNALS_PER_WINDOW) {
        state.signalTimestamps.push(now);
        return;
      }
      const waitMs = Math.max(50, SIGNAL_RATE_WINDOW_MS - (now - state.signalTimestamps[0]));
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  // ---- One signed list of the files this device holds, instead of a message for every file ----
  const LIST_KEY = 'sos_p2p_file_list_v1';
  const LIST_TAG = 'p2p-files';
  const LIST_PAGE = 50;            // files in one message; a full page is not sent again until it is renewed
  const LIST_PAGES = 6;
  const LIST_FILES = LIST_PAGE * (LIST_PAGES - 1); // the newest 250 files
  const LIST_RENEW_MS = 12 * 60 * 60 * 1000;
  const LIST_VALID_SEC = 26 * 60 * 60; // others trust a list for this long
  const LIST_DELAY_MS = 3000;      // files that arrive together go out together
  const LIST_GAP_MS = 20000;
  let listTimer = null;
  let listSentAt = 0;
  let listBusy = false;

  function readFileList(pubkey) {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LIST_KEY) || 'null');
      if (saved && saved.pk === pubkey && Array.isArray(saved.pages)) return saved.pages;
    } catch (_) {}
    return [];
  }

  /** Newest first. */
  function heldFiles() {
    return Array.from(state.availableFiles.entries())
      .filter(([hash]) => isFileHash(hash))
      .sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0))
      .slice(0, LIST_FILES)
      .map(([hash]) => hash);
  }

  /** Brings the pages in line with what is held; `at: 0` marks a page that has to be sent. */
  function arrangeFileList(pages, held) {
    const have = new Set(held);
    const now = Date.now();
    pages.forEach((p) => {
      if (now - p.at < LIST_RENEW_MS) return;
      p.files = p.files.filter((h) => have.has(h));
      p.at = 0;
    });
    const listed = new Set(pages.flatMap((p) => p.files));
    held.filter((h) => !listed.has(h)).reverse().forEach((h) => {
      let page = pages.find((p) => p.files.length < LIST_PAGE);
      if (!page && pages.length < LIST_PAGES) pages.push(page = { files: [], at: 0 });
      if (!page) {
        // No room: files that are not among the newest leave. There are always fewer of those than places.
        pages.forEach((p) => {
          const keep = p.files.filter((x) => have.has(x));
          if (keep.length === p.files.length) return;
          p.files = keep;
          p.at = 0;
        });
        page = pages.find((p) => p.files.length < LIST_PAGE);
      }
      page.files.push(h);
      page.at = 0;
    });
    return pages;
  }

  async function publishFileList() {
    const keys = getEffectiveKeys();
    if (listBusy || !isP2PAllowed() || !App.pool || !keys.publicKey || (keys.isGuest && !guestCanTransfer())) return;
    if (assertGroupP2PAllowed(keys, { signalClass: 'PUBLIC_AVAILABILITY' })?.ok !== true) return;
    listBusy = true;
    try {
      const pages = arrangeFileList(readFileList(keys.publicKey), heldFiles());
      for (let i = 0; i < pages.length; i += 1) {
        const page = pages[i];
        if (page.at || !page.files.length) continue;
        const event = {
          kind: FILE_AVAILABILITY_KIND,
          pubkey: keys.publicKey,
          created_at: Math.floor(Date.now() / 1000),
          tags: withGuestNetworkTag([['d', `${P2P_APP_TAG}:files:${i}`], ['t', LIST_TAG]].concat(keys.isGuest ? [['guest', 'true']] : [], page.files.map((h) => ['x', h]))),
          content: '',
        };
        const signed = keys.linkedDevice ? await signLinkedDeviceP2p(event) : await signGuestOrRegisteredP2p(event, keys);
        if (!signed) break;
        const sent = await Promise.allSettled(getP2PRelays().map((relay) => Promise.any([].concat(App.pool.publish([relay], signed)))));
        if (!sent.some((r) => r.status === 'fulfilled')) break;
        page.at = Date.now();
        listSentAt = page.at;
        log('upload', 'רשימת הקבצים פורסמה', { files: page.files.length, page: i });
      }
      window.localStorage.setItem(LIST_KEY, JSON.stringify({ pk: keys.publicKey, pages }));
    } catch (err) {
      log('warn', 'פרסום רשימת הקבצים נכשל', { error: err.message });
    } finally {
      listBusy = false;
    }
  }

  function scheduleFileList() {
    if (listTimer) return;
    listTimer = setTimeout(() => {
      listTimer = null;
      publishFileList();
    }, Math.max(LIST_DELAY_MS, listSentAt + LIST_GAP_MS - Date.now()));
  }

  function announceFile(hash) {
    const keys = getEffectiveKeys();
    if (readFileList(keys.publicKey).some((p) => p.files.includes(hash))) return;
    markUploadPending(hash);
    scheduleFileList();
  }

  // חלק איזון עומסים (p2p-video-sharing.js) – רישום זמינות ברקע עבור קבצים שנשלפו מה-cache | HYPER CORE TECH
  function scheduleBackgroundRegistration(hash, blob, mimeType) {
    if (!hash || !blob) {
      return;
    }
    queueMicrotask(() => {
      registerFileAvailability(hash, blob, mimeType).catch((err) => {
        console.warn('Background registerFileAvailability failed', err);
      });
    });
  }

  // חלק Service Worker Coordinator (p2p-video-sharing.js) – תיאום heartbeat דרך SW | HYPER CORE TECH
  let swCoordinatorEnabled = false;
  
  async function requestHeartbeatFromSW() {
    if (!navigator.serviceWorker?.controller) return { shouldSend: true };
    
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve({ shouldSend: true }), 2000);
      
      const handler = (event) => {
        if (event.data?.type === 'p2p-heartbeat-approved') {
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener('message', handler);
          resolve(event.data);
        }
      };
      
      navigator.serviceWorker.addEventListener('message', handler);
      navigator.serviceWorker.controller.postMessage({
        type: 'p2p-heartbeat-request',
        networkTier: state.networkTier,
        heartbeatInterval: HEARTBEAT_INTERVAL,
        peerCount: state.lastPeerCount
      });
    });
  }

  function notifyHeartbeatDone(success, peerCount) {
    if (!navigator.serviceWorker?.controller) return;
    try {
      navigator.serviceWorker.controller.postMessage({
        type: 'p2p-heartbeat-done',
        success,
        peerCount
      });
    } catch {}
  }

  // חלק Adaptive Heartbeat (p2p-video-sharing.js) – תזמון חוזר לפי המרווח העדכני (לא setInterval קבוע) | HYPER CORE TECH
  function scheduleNextHeartbeat() {
    if (heartbeatTimerId != null) {
      clearTimeout(heartbeatTimerId);
      heartbeatTimerId = null;
    }
    heartbeatTimerId = setTimeout(() => {
      Promise.resolve(sendHeartbeat())
        .catch(() => {})
        .finally(() => {
          scheduleNextHeartbeat();
        });
    }, HEARTBEAT_INTERVAL);
  }

  // חלק Network Tiers (p2p-video-sharing.js) – שליחת heartbeat להודעה על נוכחות ברשת | HYPER CORE TECH
  async function sendHeartbeat() {
    // רק המנהיג שולח heartbeats לרשת
    if (!isP2PAllowed()) {
      return;
    }
    scheduleFileList(); // sends only what is new or due for renewal
    
    // חלק SW Coordinator – בדיקה מול Service Worker אם צריך לשלוח | HYPER CORE TECH
    if (swCoordinatorEnabled && navigator.serviceWorker?.controller) {
      const approval = await requestHeartbeatFromSW();
      if (!approval.shouldSend) {
        log('info', '💓 Heartbeat דולג (SW coordinator)', { waitMs: approval.waitMs });
        return;
      }
    }
    
    const relays = getP2PRelays();
    const keys = getEffectiveKeys();
    
    if (!relays.length || !App.pool || !keys.publicKey || !(keys.hasSigner || keys.guestVault || App.SosCryptoSigner?.hasIdentityKey())) {
      return;
    }

    const p2pGate = assertGroupP2PAllowed(keys, {
      signalClass: keys.isGuest ? 'PUBLIC_AVAILABILITY' : 'PUBLIC_AVAILABILITY',
    });
    if (!p2pGate || p2pGate.ok !== true) {
      log('warn', 'Heartbeat denied by group P2P policy', { code: p2pGate && p2pGate.code });
      return;
    }

    try {
      const event = {
        kind: FILE_AVAILABILITY_KIND,
        pubkey: keys.publicKey,
        created_at: Math.floor(Date.now() / 1000),
        tags: withGuestNetworkTag(
          [
            ['d', 'p2p-heartbeat'],
            ['t', 'p2p-heartbeat'],
            ['app', P2P_APP_TAG],
            ['expires', String(Date.now() + HEARTBEAT_INTERVAL * 3)], // תוקף ל-3 דקות
            keys.linkedDevice && keys.accountP ? ['account', keys.accountP] : null,
            keys.isGuest ? ['guest', 'true'] : null
          ].filter(Boolean)
        ),
        content: JSON.stringify({ online: true, files: state.availableFiles.size, isGuest: !!keys.isGuest, linkedDevice: keys.linkedDevice ? true : undefined })
      };

      // AC0: guest signs via GuestP2PKeyVault; linked device signs with D_sign; primary uses the account signer
      let signedEvent;
      if (keys.linkedDevice) {
        signedEvent = await signLinkedDeviceP2p(event);
      } else if (keys.isGuest) {
        signedEvent = await signGuestOrRegisteredP2p(event, keys);
      } else if (App.SosCryptoSigner && typeof App.SosCryptoSigner.signP2pFile === 'function') {
        signedEvent = await Promise.resolve(App.SosCryptoSigner.signP2pFile(event));
      }
      
      if (signedEvent) {
        let issued = App.pool.publish(relays, signedEvent);
        if (issued && typeof issued.then === 'function') issued = await issued;
        const pending = Array.isArray(issued) ? issued : [];
        const results = await Promise.allSettled(pending);
        const success = results.filter(r => r.status === 'fulfilled').length;
        if (success) heartbeatSentAt = Date.now();
        log('info', '💓 Heartbeat נשלח', { success, total: pending.length, files: state.availableFiles.size, isGuest: keys.isGuest });
        if (keys.linkedDevice && success > 0) log('info', 'LINKED_HEARTBEAT_RELAY_ACK', { success, device: String(keys.publicKey).slice(0, 8) });
        if (keys.linkedDevice && success < 1) log('warn', 'LINKED_HEARTBEAT_RELAY_REJECTED', { device: String(keys.publicKey).slice(0, 8) });
        // חלק SW Coordinator – עדכון ה-SW שהשליחה הושלמה | HYPER CORE TECH
        notifyHeartbeatDone(true, state.lastPeerCount);
      } else {
        log('warn', '⚠️ Heartbeat: חתימה נכשלה');
        notifyHeartbeatDone(false, state.lastPeerCount);
      }
    } catch (err) {
      log('warn', '⚠️ Heartbeat נכשל', { error: err.message });
      notifyHeartbeatDone(false, state.lastPeerCount);
    }
  }

  // חלק Network Tiers (p2p-video-sharing.js) – ספירת peers פעילים ברשת | HYPER CORE TECH
  // חלק Peer Sampling – דגימה חכמה במקום ספירה מלאה לחיסכון בעומס | HYPER CORE TECH
  const PEER_SAMPLE_SIZE = 30; // דגימה של עד 30 peers - מספיק להערכה
  const PEER_COUNT_ESTIMATION_THRESHOLD = 25; // אם יש יותר מ-25 - נעריך במקום לספור
  
  async function countActivePeers() {
    // בדיקת cache
    const now = Date.now();
    if (state.lastPeerCountTime && (now - state.lastPeerCountTime) < PEER_COUNT_CACHE_TTL) {
      // "Nobody is here" sends everything to the server, so it is asked again soon, without holding up the video.
      if (!state.lastPeerCount && now - state.lastPeerCountTime > 20000 && !recounting) {
        recounting = true;
        readPeerCount().catch(() => {}).then(() => { recounting = false; });
      }
      return state.lastPeerCount;
    }
    return readPeerCount();
  }

  let recounting = false;

  async function readPeerCount() {

    const relays = getP2PRelays();
    if (!relays.length || !App.pool) {
      return 0;
    }

    const sinceTimestamp = Math.floor(Date.now() / 1000) - HEARTBEAT_LOOKBACK;

    return new Promise((resolve) => {
      const uniquePeers = new Set();
      let finished = false;
      let totalEventsReceived = 0;

      // חלק Peer Sampling – הגבלת limit לדגימה | HYPER CORE TECH
      const filters = [
        {
          kinds: [FILE_AVAILABILITY_KIND],
          '#t': ['p2p-heartbeat'],
          since: sinceTimestamp,
          limit: PEER_SAMPLE_SIZE
        },
        {
          kinds: [FILE_AVAILABILITY_KIND],
          '#t': ['p2p-file'],
          since: sinceTimestamp,
          limit: PEER_SAMPLE_SIZE
        }
      ];

      let sub = null;
      const timeout = setTimeout(() => {
        if (!finished) {
          finished = true;
          try { if (sub && typeof sub.close === 'function') sub.close(); } catch (_close) {}
          finalize();
        }
      }, 2500); // timeout קצר יותר

      const finalize = () => {
        try { if (sub && typeof sub.close === 'function') sub.close(); } catch (_close) {}
        let count = uniquePeers.size;
        
        // חלק Peer Estimation – אם קיבלנו הרבה אירועים, נעריך שיש יותר peers | HYPER CORE TECH
        if (count >= PEER_COUNT_ESTIMATION_THRESHOLD && totalEventsReceived >= PEER_SAMPLE_SIZE * 1.5) {
          // אקסטרפולציה: אם בדגימה של 30 מצאנו 25 ייחודיים, כנראה יש יותר
          const estimatedMultiplier = Math.min(2, totalEventsReceived / PEER_SAMPLE_SIZE);
          count = Math.round(count * estimatedMultiplier);
          log('info', '📊 הערכת peers (sampling)', { sampled: uniquePeers.size, estimated: count, events: totalEventsReceived });
        } else {
          log('info', '📊 ספירת peers', { count, events: totalEventsReceived });
        }
        
        state.lastPeerCount = count;
        state.lastPeerCountTime = Date.now();
        resolve(count);
      };

      try {
        const keys = getEffectiveKeys();
        const myPubkey = keys.publicKey;
        
        sub = App.pool.subscribeMany(relays, filters, {
          onevent: (event) => {
            totalEventsReceived++;
            notePeerEvent(event);
            if (event.pubkey && event.pubkey !== myPubkey) {
              uniquePeers.add(event.pubkey);
            }
          },
          oneose: () => {
            if (!finished) {
              finished = true;
              clearTimeout(timeout);
              finalize();
            }
          }
        });
      } catch (err) {
        log('error', '❌ שגיאה בספירת peers', { error: err.message });
        try { if (sub && typeof sub.close === 'function') sub.close(); } catch (_close) {}
        if (!finished) {
          finished = true;
          clearTimeout(timeout);
          resolve(0);
        }
      }
    });
  }

  // חלק Network Tiers (p2p-video-sharing.js) – זיהוי מצב הרשת לפי כמות peers | HYPER CORE TECH
  function getNetworkTier(peerCount) {
    if (peerCount <= NETWORK_TIER_BOOTSTRAP_MAX) {
      return 'BOOTSTRAP';
    }
    if (peerCount <= NETWORK_TIER_HYBRID_MAX) {
      return 'HYBRID';
    }
    return 'P2P_FULL';
  }

  // חלק Network Tiers (p2p-video-sharing.js) – עדכון מצב הרשת | HYPER CORE TECH
  async function updateNetworkTier() {
    const peerCount = await countActivePeers();
    const tier = getNetworkTier(peerCount);
    const prevTier = state.networkTier;
    state.networkTier = tier;

    if (prevTier !== tier) {
      log('info', `🌐 מצב רשת השתנה: ${prevTier} → ${tier}`, { peers: peerCount });
      // חלק Adaptive Heartbeat – עדכון תדירות heartbeat לפי הטייר | HYPER CORE TECH
      const newInterval = HEARTBEAT_INTERVALS[tier] || 90000;
      if (HEARTBEAT_INTERVAL !== newInterval) {
        HEARTBEAT_INTERVAL = newInterval;
        log('info', `💓 תדירות heartbeat עודכנה: ${newInterval / 1000} שניות`, { tier });
        // טיימר חזית מתעדכן למרווח החדש; worker רקע נשאר כמו שהיה (רק מקבל את המרווח העדכני) | HYPER CORE TECH
        scheduleNextHeartbeat();
        if (backgroundWorker && !isPageVisible) {
          backgroundWorker.postMessage({ type: 'start', interval: HEARTBEAT_INTERVAL });
        }
      }
    }

    return { tier, peerCount };
  }

  // גילוי peers בחזית — 35 שנ׳ (בלי לגעת בשירותי רקע) | HYPER CORE TECH
  const PEER_POLLING_INTERVAL = 120000;
  let peerPollingActive = false;

  function startPeerPolling() {
    if (peerPollingActive) return;
    peerPollingActive = true;
    
    log('info', '🔄 מתחיל polling לבדיקת peers חדשים כל 35 שניות');
    
    // ספירה ראשונה אחרי 3 שניות - נותן לריליים זמן להתחבר
    setTimeout(async () => {
      state.lastPeerCountTime = 0;
      const { tier, peerCount } = await updateNetworkTier();
      log('info', '🔄 ספירת peers ראשונה', { count: peerCount, tier });
    }, 3000);
    
    setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (window.__sosPageSuspended === true || window.__sosHistSyncActive === true) return;
      const cacheAge = Date.now() - (state.lastPeerCountTime || 0);
      if (cacheAge > 25000) {
        state.lastPeerCountTime = 0;
      }
      const { tier, peerCount } = await updateNetworkTier();
      log('info', '🔄 Polling peers', { count: peerCount, tier });
    }, PEER_POLLING_INTERVAL);
  }

  // חלק Network Tiers (p2p-video-sharing.js) – פרסום קבצים עם השהייה למניעת הצפה | HYPER CORE TECH
  async function registerFilesSequentially(files) {
    if (!Array.isArray(files) || files.length === 0) {
      return { registered: 0, failed: 0 };
    }

    log('info', `📤 מתחיל פרסום ${files.length} קבצים עם השהייה...`);
    let registered = 0;
    let failed = 0;

    for (const file of files) {
      if (!file.hash || !file.blob) {
        failed++;
        continue;
      }

      try {
        await registerFileAvailability(file.hash, file.blob, file.mimeType || 'video/webm');
        registered++;
        log('success', `✅ פורסם קובץ ${registered}/${files.length}`, { hash: file.hash.slice(0, 16) });

        // המתנה בין פרסומים
        if (registered < files.length) {
          await sleep(AVAILABILITY_PUBLISH_DELAY);
        }
      } catch (err) {
        failed++;
        log('error', `❌ כשלון בפרסום קובץ`, { hash: file.hash?.slice(0, 16), error: err.message });
      }
    }

    log('info', `📊 סיכום פרסום: ${registered} הצליחו, ${failed} נכשלו`);
    return { registered, failed };
  }

  // חלק Network Tiers (p2p-video-sharing.js) – Blossom רק first-paint / אין peers | HYPER CORE TECH
  function shouldUseBlossom(postIndex, tier) {
    switch (tier) {
      case 'BOOTSTRAP':
        // אין peers ברשת — Blossom לכל הפוסטים
        return true;
      case 'HYBRID':
        // פוסט ראשון בלבד ל־first paint; השאר P2P עם fallback
        return postIndex < HYBRID_BLOSSOM_POSTS;
      case 'P2P_FULL':
        return false;
      default:
        // לא ידוע — P2P קודם (לא להציף Blossom)
        return postIndex < 1;
    }
  }

  // חלק Network Tiers (p2p-video-sharing.js) – איפוס מונה כשלונות | HYPER CORE TECH
  function resetConsecutiveFailures() {
    state.consecutiveP2PFailures = 0;
  }

  // חלק Network Tiers (p2p-video-sharing.js) – הגדלת מונה כשלונות ובדיקה אם צריך fallback | HYPER CORE TECH
  function incrementFailuresAndCheckFallback() {
    state.consecutiveP2PFailures++;
    return state.consecutiveP2PFailures >= CONSECUTIVE_FAILURES_THRESHOLD;
  }

  // חלק P2P (p2p-video-sharing.js) – לוגים צבעוניים ומסודרים | HYPER CORE TECH
  // סטטיסטיקות גלובליות לסיכום
  const p2pStats = {
    downloads: { total: 0, fromCache: 0, fromBlossom: 0, fromP2P: 0, fromTorrent: 0, failed: 0 },
    shares: { total: 0, success: 0, failed: 0, sentToPeers: 0 },
    lastSummaryTime: 0
  };
  const downloadSeen = {
    cache: new Set(),
    blossom: new Set(),
    p2p: new Set(),
    torrent: new Set(),
  };

  function log(type, message, data = null, options = {}) {
    const timestamp = new Date().toLocaleTimeString('he-IL');
    const icons = {
      upload: '📤', download: '📥', request: '📡', 
      peer: '👥', success: '✅', error: '❌', info: 'ℹ️'
    };
    const colors = {
      upload: '#4CAF50', download: '#2196F3', request: '#FF9800',
      peer: '#9C27B0', success: '#8BC34A', error: '#F44336', info: '#607D8B'
    };

    const { throttleKey, throttleMs = 3000, silent = false } = options;
    
    // Throttling
    if (throttleKey) {
      const entry = logState.throttle.get(throttleKey) || { lastLoggedAt: 0, suppressed: 0 };
      const now = Date.now();
      if (entry.lastLoggedAt && now - entry.lastLoggedAt < throttleMs) {
        entry.suppressed += 1;
        logState.throttle.set(throttleKey, entry);
        return;
      }
      if (entry.suppressed > 0) {
        data = Object.assign({}, data, { suppressed: entry.suppressed });
        entry.suppressed = 0;
      }
      entry.lastLoggedAt = now;
      logState.throttle.set(throttleKey, entry);
    }

    if (silent) return;

    const icon = icons[type] || 'ℹ️';
    const color = colors[type] || '#607D8B';
    
    // פורמט מקוצר ומסודר
    let logLine = `${icon} ${message}`;
    if (data) {
      const shortData = Object.entries(data)
        .map(([k, v]) => `${k}:${typeof v === 'string' && v.length > 20 ? v.slice(0,16)+'...' : v}`)
        .join(' | ');
      logLine += ` [${shortData}]`;
    }
    
    console.log(`%c${timestamp} ${logLine}`, `color: ${color}`);
  }

  // חלק P2P (p2p-video-sharing.js) – הדפסת סיכום סטטיסטיקות | HYPER CORE TECH
  function printP2PStats() {
    const { downloads, shares } = p2pStats;
    console.log('%c┌──────────────────────────────────────────────────┐', 'color: #673AB7; font-weight: bold');
    console.log('%c│           📊 סיכום מערכת P2P                     │', 'color: #673AB7; font-weight: bold');
    console.log('%c├──────────────────────────────────────────────────┤', 'color: #673AB7');
    console.log(`%c│ 📥 הורדות: ${downloads.total} סה"כ                              │`, 'color: #2196F3');
    console.log(`%c│    └─ קאש: ${downloads.fromCache} | Blossom: ${downloads.fromBlossom} | SOS: ${downloads.fromP2P} | טורנט: ${downloads.fromTorrent || 0}`, 'color: #2196F3');
    console.log(`%c│ 📤 נשלחו לעמיתים: ${shares.sentToPeers || 0}                     │`, 'color: #4CAF50');
    console.log('%c└──────────────────────────────────────────────────┘', 'color: #673AB7; font-weight: bold');
    p2pStats.lastSummaryTime = Date.now();
  }

  function updateDownloadProgress(connectionId, receivedSize, totalSize, extra = {}) {
    if (!connectionId || typeof totalSize !== 'number' || totalSize <= 0) {
      return;
    }
    const percent = Math.min(100, Math.floor((receivedSize / totalSize) * 100));
    const prev = logState.downloadProgress.get(connectionId);
    const now = Date.now();
    
    // חישוב מהירות
    let speed = 0;
    if (prev && prev.timestamp) {
      const timeDiff = (now - prev.timestamp) / 1000;
      const bytesDiff = receivedSize - prev.receivedSize;
      if (timeDiff > 0) {
        speed = bytesDiff / timeDiff;
      }
    }
    
    // עדכון state להצגה בטולטיפ
    state.activeDownload = {
      hash: extra.hash || connectionId,
      peers: extra.peers || 1,
      startTime: prev?.startTime || now,
      bytesReceived: receivedSize,
      totalSize,
      speed,
      percent,
    };
    
    // הדפסה רק כל 10% או בסיום
    const shouldLog = !prev || (percent >= 100) || (Math.floor(percent / 10) > Math.floor(prev.percent / 10));
    
    if (prev && percent <= prev.percent) {
      return;
    }
    logState.downloadProgress.set(connectionId, { percent, receivedSize, totalSize, timestamp: now, startTime: prev?.startTime || now });
    
    if (shouldLog) {
      const filled = Math.round(percent / 5);
      const bar = '█'.repeat(filled) + '░'.repeat(20 - filled);
      const sizeMB = (totalSize / 1024 / 1024).toFixed(1);
      console.log(`%c📥 [${bar}] ${percent}% (${sizeMB}MB)`, 'color: #FF9800');
    }

    if (percent >= 100) {
      logState.downloadProgress.delete(connectionId);
      state.activeDownload = null;
    }
  }

  // חלק P2P (p2p-video-sharing.js) – רישום קובץ כזמין עם השהייה | HYPER CORE TECH
  // תור רישום שיתופים - למניעת הצפה
  let shareQueue = [];
  let isProcessingShares = false;
  const SHARE_DELAY = 2000; // 2 שניות בין שיתופים

  async function processShareQueue() {
    if (isProcessingShares || shareQueue.length === 0) return;
    
    isProcessingShares = true;
    
    while (shareQueue.length > 0) {
      const { hash, blob, mimeType, resolve, reject } = shareQueue.shift();
      try {
        const result = await doRegisterFileAvailability(hash, blob, mimeType);
        resolve(result.success);
        
        // השהייה רק אם באמת פורסם ל-relay (לא אם דולג)
        if (result.published && shareQueue.length > 0) {
          await new Promise(r => setTimeout(r, SHARE_DELAY));
        }
      } catch (err) {
        reject(err);
      }
    }
    
    isProcessingShares = false;
  }

  async function registerFileAvailability(hash, blob, mimeType) {
    // רק המנהיג מפרסם קבצים לרשת
    if (!isP2PAllowed()) {
      if (!blob) return false;
      state.availableFiles.set(String(hash || '').toLowerCase(), {
        blob, mimeType, size: blob.size, timestamp: Date.now(),
      });
      return true;
    }
    
    // הגבלת גודל תור השיתופים - מותאם למכשיר
    const MAX_SHARE_QUEUE = IS_MOBILE ? 20 : 50;
    if (shareQueue.length >= MAX_SHARE_QUEUE) {
      log('warn', '⚠️ תור שיתופים מלא - דוחה בקשה', { hash: hash.slice(0, 12) });
      return false;
    }
    
    // הוספה לתור במקום ביצוע מיידי
    return new Promise((resolve, reject) => {
      shareQueue.push({ hash, blob, mimeType, resolve, reject });
      processShareQueue();
    });
  }

  async function doRegisterFileAvailability(hash, blob, mimeType) {
    p2pStats.shares.total++;
    const keys = getEffectiveKeys();
    
    try {
      if (!blob) {
        p2pStats.shares.failed++;
        return { success: false, published: false };
      }
      const fileHash = String(hash || '').trim().toLowerCase();
      if (!(await matchesHash(blob, fileHash))) {
        p2pStats.shares.failed++;
        return { success: false, published: false };
      }
      // שמירה מקומית
      state.availableFiles.set(fileHash, {
        blob, mimeType, size: blob.size, timestamp: Date.now(),
      });

      if (typeof App.pinCachedMedia === 'function') {
        try {
          const kept = await App.pinCachedMedia(fileHash, true);
          if (!kept && typeof App.cacheMedia === 'function') await App.cacheMedia('', fileHash, blob, mimeType || blob.type, { pinned: true });
        } catch (pinErr) { /* ignore */ }
      }

      // פרסום לרשת - תומך גם באורחים
      if (!App.pool || !keys.publicKey || !(keys.hasSigner || keys.guestVault || App.SosCryptoSigner?.hasIdentityKey())) {
        p2pStats.shares.failed++;
        return { success: false, published: false };
      }

      const availGate = assertGroupP2PAllowed(keys, { signalClass: 'PUBLIC_AVAILABILITY' });
      if (!availGate || availGate.ok !== true) {
        p2pStats.shares.failed++;
        log('warn', 'Availability publish denied by group P2P policy', { code: availGate && availGate.code });
        return { success: false, published: false };
      }

      announceFile(fileHash);
      p2pStats.shares.success++;
      return { success: true, published: false };
    } catch (err) {
      p2pStats.shares.failed++;
      log('error', `שיתוף נכשל`, { hash: hash.slice(0,12), error: err.message });
      return { success: false, published: false };
    }
  }

  // חלק P2P (p2p-video-sharing.js) – חיפוש peers עם קובץ (עם סינון לפי heartbeat) | HYPER CORE TECH
  async function findPeersWithFile(hash) {
    const key = String(hash || '').trim().toLowerCase();
    const found = await lookForPeersWithFile(key);
    return found.filter((p) => !wrongFiles.has(String(p).toLowerCase() + ':' + key));
  }

  // ---- Who is connected now, and which files they hold (from their signed messages) ----
  const ONLINE_SEC = 270;          // the longest gap between two heartbeats is 180 seconds
  const HOLDERS_LIMIT = 24;
  const online = new Map();        // pubkey -> time of the last heartbeat, oldest first
  const holders = new Map();       // file hash -> Set of pubkeys

  const guestPeers = new Set();    // connected without an account: files only, no chat connection
  const gone = new Map();          // pubkey -> when a request to him got no answer; only a newer heartbeat counts

  const isOnline = (pubkey) => {
    const at = online.get(pubkey) || 0;
    return Date.now() / 1000 - at < ONLINE_SEC && at > (gone.get(pubkey) || 0);
  };
  const onlineNow = () => Array.from(online.keys()).filter(isOnline);
  const onlineHolders = (hash) => Array.from(holders.get(hash) || []).filter(isOnline);

  function trim(map, max) {
    while (map.size > max) map.delete(map.keys().next().value);
  }

  function notePeerEvent(event) {
    const self = [getEffectiveKeys().publicKey, App.publicKey];
    const tags = (event && event.tags) || [];
    const kind = (tags.find((t) => t[0] === 't') || [])[1];
    const isGuest = tags.some((t) => t[0] === 'guest');
    if (!event || self.includes(event.pubkey) || !validateIncomingPublicP2p30078(event)) return;
    // Guests of a site that was not updated announce single files that they cannot send.
    if (isGuest && kind === 'p2p-file') return;
    if (isGuest) guestPeers.add(event.pubkey);
    if (kind === 'p2p-heartbeat') {
      const at = Math.max(event.created_at, online.get(event.pubkey) || 0);
      online.delete(event.pubkey);
      online.set(event.pubkey, at);
      trim(online, 600);
      trim(gone, 300);
    } else if (kind === LIST_TAG || kind === 'p2p-file') {
      tags.filter((t) => t[0] === 'x' && isFileHash(t[1])).forEach(([, hash]) => {
        if (!holders.has(hash)) holders.set(hash, new Set());
        holders.get(hash).add(event.pubkey);
      });
      trim(holders, 5000);
    }
  }

  /** Reads the answers of the relays. When half of them finished, a slow one is not waited for. */
  function askRelays(filters, relays = getP2PRelays(), waitMs = 2500, onevent = notePeerEvent) {
    return new Promise((resolve) => {
      const subs = [];
      let timer = null;
      let finished = 0;
      const finish = () => {
        clearTimeout(timer);
        subs.forEach((sub) => { try { sub.close(); } catch (_) {} });
        resolve();
      };
      timer = setTimeout(finish, waitMs);
      const oneose = () => {
        finished += 1;
        if (finished === relays.length) finish();
        else if (finished === Math.ceil(relays.length / 2)) {
          clearTimeout(timer);
          timer = setTimeout(finish, 250);
        }
      };
      try {
        relays.forEach((relay) => subs.push(App.pool.subscribeMany([relay], filters, { onevent, oneose })));
      } catch (err) {
        log('warn', 'חיפוש מחזיקים נכשל', { error: err.message });
        finish();
      }
    });
  }

  // One question to the relays for all the files that are needed soon, instead of one for every file.
  const ASK_AGAIN_MS = 90000;
  const ASK_FILES = 30;
  const asked = new Map();         // file hash -> { at, answer, cut }
  let nextQuestion = null;
  let askTurn = 0;

  /** Not asked lately, or somebody who had the file did not answer since then, and others may have it by now. */
  function needsAsking(hash) {
    const last = asked.get(hash);
    return !last || Date.now() - last.at > ASK_AGAIN_MS
      || Array.from(holders.get(hash) || []).some((p) => (gone.get(p) || 0) * 1000 > last.at);
  }

  function askTogether(hash) {
    if (!nextQuestion) {
      const question = nextQuestion = { files: new Set() };
      question.answer = sleep(30).then(() => {
        nextQuestion = null;
        const fresh = (h) => isFileHash(h) && !state.availableFiles.has(h) && needsAsking(h);
        let soon = [];
        try { soon = (App.upcomingFeedFiles?.() || []).filter(fresh); } catch (_) {}
        const files = Array.from(new Set([...question.files, ...soon])).slice(0, Math.max(ASK_FILES, question.files.size));
        const mark = { at: Date.now(), answer: question.answer, cut: false };
        files.forEach((h) => { asked.delete(h); asked.set(h, mark); });
        trim(asked, 2000);
        return askWhoHolds(files, mark);
      });
    }
    nextQuestion.files.add(hash);
    return nextQuestion.answer;
  }

  /** First one relay, in turn; the others only when a file has no connected holder there. */
  async function askWhoHolds(files, mark) {
    const all = getP2PRelays();
    const ready = App.connectedRelays?.(all) || [];
    const first = ready.length > 1 ? ready[askTurn++ % ready.length] : null;
    const now = Math.floor(Date.now() / 1000);
    const missing = () => files.filter((h) => !onlineHolders(h).length);
    const ask = async (relays, waitMs) => {
      const limit = files.length > 1 ? Math.max(HOLDERS_LIMIT, Math.min(60, files.length * 3)) : HOLDERS_LIMIT;
      const wanted = { kinds: [FILE_AVAILABILITY_KIND], '#x': files, limit };
      const filters = [
        { ...wanted, '#t': [LIST_TAG], since: now - LIST_VALID_SEC },
        { ...wanted, '#t': ['p2p-file'], since: now - 300 }, // sites that were not updated yet
      ];
      const connected = onlineNow().slice(-60);
      if (connected.length) filters.push({ ...filters[0], authors: connected });
      let lists = 0;
      await askRelays(filters, relays, waitMs, (event) => { lists += 1; notePeerEvent(event); });
      if (mark && lists >= limit) mark.cut = true;
      const unsure = new Set();
      missing().forEach((h) => Array.from(holders.get(h) || []).slice(-HOLDERS_LIMIT).forEach((p) => unsure.add(p)));
      if (unsure.size) {
        await askRelays([{ kinds: [FILE_AVAILABILITY_KIND], '#t': ['p2p-heartbeat'], authors: Array.from(unsure).slice(-100), since: now - ONLINE_SEC }], relays, waitMs);
      }
    };
    if (first) await ask([first], 600);
    if (!first || missing().length) await ask(all.filter((r) => r !== first), 2500);
  }

  /** Asks about many files at once; downloadFromUsers() then knows the answer. */
  function lookUpHolders(hashes) {
    const files = (hashes || []).map((h) => String(h || '').toLowerCase()).filter((h) => isFileHash(h) && needsAsking(h));
    if (files.length && isP2PAllowed()) return Promise.all(files.slice(0, ASK_FILES).map(askTogether)).catch(() => {});
    return Promise.resolve();
  }

  async function lookForPeersWithFile(hash) {
    // חלק Persistent Connections – בדיקה אם יש חיבור קיים לפני חיפוש ב-Relay | HYPER CORE TECH
    const connectedPeers = getConnectedPeersWithFile(hash);
    if (connectedPeers.length > 0) {
      log('info', `🔗 נמצאו peers מחוברים עם הקובץ`, { count: connectedPeers.length, hash: hash.slice(0, 12) });
      return connectedPeers;
    }
    
    // חלק Peer Exchange – בדיקה ב-cache מקומי קודם | HYPER CORE TECH
    if (App.PeerExchange && typeof App.PeerExchange.findPeersWithFileLocally === 'function') {
      const localPeers = App.PeerExchange.findPeersWithFileLocally(hash);
      if (localPeers && localPeers.length > 0) {
        log('info', `📋 נמצאו peers ב-cache מקומי`, { count: localPeers.length, hash: hash.slice(0, 12) });
        // העדפת peers מחוברים בראש הרשימה
        return prioritizeConnectedPeers(localPeers);
      }
    }
    
    const known = onlineHolders(hash);
    if (known.length >= 2) return known; // lists that were already read answer without asking the relays

    const last = asked.get(hash);
    if (needsAsking(hash)) await askTogether(hash);
    else await last.answer;
    // The newest lists filled the shared answer, so older holders of this file may be missing from it.
    if (asked.get(hash)?.cut && !onlineHolders(hash).length) await askWhoHolds([hash]);
    const found = onlineHolders(hash);
    log('info', 'חיפוש מחזיקים בקובץ', { hash: hash.slice(0, 12), holders: holders.has(hash) ? holders.get(hash).size : 0, online: found.length });
    return found;
  }

  // חלק Persistent Connections (p2p-video-sharing.js) – בדיקה אם יש חיבור פעיל לשימוש חוזר | HYPER CORE TECH
  function getPersistentConnection(peerPubkey) {
    const key = String(peerPubkey || '').toLowerCase();
    const conn = state.persistentPeers.get(key) || state.persistentPeers.get(peerPubkey);
    if (!conn) return null;

    // חלק Chat DC (p2p-video-sharing.js) – חיבור וירטואלי מ־sos-chat, בלי לסגור את ערוץ הצ'אט | HYPER CORE TECH
    if (conn.fromChatDc) {
      if (conn.channel && conn.channel.readyState === 'open') {
        conn.lastUsed = Date.now();
        return conn;
      }
      state.persistentPeers.delete(key);
      state.persistentPeers.delete(peerPubkey);
      return null;
    }
    
    // בדיקה שהחיבור עדיין פעיל
    if (conn.pc && conn.pc.connectionState === 'connected' && 
        conn.channel && conn.channel.readyState === 'open') {
      conn.lastUsed = Date.now();
      log('info', `🔄 משתמש בחיבור קיים`, { 
        peer: String(peerPubkey || '').slice(0, 8), 
        filesTransferred: conn.filesTransferred 
      });
      return conn;
    }
    
    // החיבור לא פעיל - מנקים אותו (לא sos-chat)
    log('info', `🧹 מנקה חיבור לא פעיל`, { peer: String(peerPubkey || '').slice(0, 8) });
    try { conn.channel?.close(); } catch (e) {}
    try { conn.pc?.close(); } catch (e) {}
    state.persistentPeers.delete(key);
    state.persistentPeers.delete(peerPubkey);
    try { App.EventSync?.detachChannel?.(key); } catch (e) {}
    return null;
  }

  // חלק אימוץ Chat DC (p2p-video-sharing.js) – סימון sos-chat כנתיב מדיה בלי PC נפרד | HYPER CORE TECH
  function adoptChatDcAsPersistent(peerPubkey, channel) {
    if (!peerPubkey || !channel || channel.readyState !== 'open') return null;
    const key = String(peerPubkey).toLowerCase();
    try { channel.binaryType = 'arraybuffer'; } catch (_) {}
    const existing = state.persistentPeers.get(key);
    if (existing && existing.fromChatDc && existing.channel === channel) {
      existing.lastUsed = Date.now();
      return existing;
    }
    if (existing && !existing.fromChatDc) {
      try { existing.channel?.close(); } catch (_) {}
      try { existing.pc?.close(); } catch (_) {}
    }
    const conn = {
      pc: { connectionState: 'connected' },
      channel,
      lastUsed: Date.now(),
      filesTransferred: existing?.filesTransferred || 0,
      busy: false,
      fromChatDc: true,
    };
    state.persistentPeers.set(key, conn);
    try { App.EventSync?.attachChannel?.(key, channel); } catch (_) {}
    return conn;
  }

  function onChatDataChannelOpen(peerPubkey, channel) {
    try {
      adoptChatDcAsPersistent(peerPubkey, channel);
      log('info', `🔗 Chat DC זמין למדיה פיד`, { peer: String(peerPubkey || '').slice(0, 8) });
    } catch (_) {}
    try {
      if (App.PeerExchange) {
        if (typeof App.PeerExchange.markPeerConnected === 'function') {
          App.PeerExchange.markPeerConnected(peerPubkey, channel);
        }
        if (typeof App.PeerExchange.sendPeerExchangeRequest === 'function') {
          App.PeerExchange.sendPeerExchangeRequest(channel);
        }
        if (typeof App.PeerExchange.pushFileInventory === 'function') {
          App.PeerExchange.pushFileInventory(channel, peerPubkey);
        }
        log('info', `🔄 Exchange על Chat DC`, { peer: String(peerPubkey || '').slice(0, 8) });
      }
    } catch (_) {}
  }

  function onChatDataChannelClosed(peerPubkey) {
    const key = String(peerPubkey || '').toLowerCase();
    const conn = state.persistentPeers.get(key);
    if (conn && conn.fromChatDc) {
      state.persistentPeers.delete(key);
    }
    const pending = pendingChatDcDownloads.get(key);
    if (pending) {
      clearTimeout(pending.timer);
      pendingChatDcDownloads.delete(key);
      try { pending.reject(new Error('Chat DC closed')); } catch (_) {}
    }
  }
  
  // חלק Persistent Connections (p2p-video-sharing.js) – שמירת חיבור לשימוש חוזר | HYPER CORE TECH
  function savePersistentConnection(peerPubkey, pc, channel) {
    // חלק binaryType fix (p2p-video-sharing.js) — חובה כדי ש-binary chunks יגיעו כ-ArrayBuffer ולא Blob | HYPER CORE TECH
    channel.binaryType = 'arraybuffer';
    const key = String(peerPubkey || '').toLowerCase();
    state.persistentPeers.set(key, {
      pc,
      channel,
      lastUsed: Date.now(),
      filesTransferred: 1,
      busy: false
    });
    log('success', `💾 חיבור נשמר לשימוש חוזר`, { 
      peer: peerPubkey.slice(0, 8),
      totalPersistent: state.persistentPeers.size
    });
    
    // חלק Peer Exchange – שליחת Exchange מיד אחרי חיבור מוצלח | HYPER CORE TECH
    if (App.PeerExchange && typeof App.PeerExchange.sendPeerExchangeRequest === 'function') {
      try {
        App.PeerExchange.markPeerConnected(peerPubkey, channel);
        App.PeerExchange.sendPeerExchangeRequest(channel);
        log('info', `🔄 שלחתי Exchange request ל-peer חדש`, { peer: peerPubkey.slice(0, 8) });
      } catch (e) {
        // לא קריטי
      }
    }

    try { App.EventSync?.attachChannel?.(peerPubkey, channel); } catch (e) {}
  }
  
  // חלק Persistent Connections (p2p-video-sharing.js) – ניקוי חיבורים ישנים | HYPER CORE TECH
  const PERSISTENT_CONNECTION_TTL = 5 * 60 * 1000; // 5 דקות
  function cleanupPersistentConnections() {
    const now = Date.now();
    let cleaned = 0;
    for (const [pubkey, conn] of state.persistentPeers) {
      const age = now - conn.lastUsed;
      const isStale = age > PERSISTENT_CONNECTION_TTL;
      const isDisconnected = conn.pc.connectionState !== 'connected' || 
                             !conn.channel || conn.channel.readyState !== 'open';
      
      if (isStale || isDisconnected) {
        if (!conn.fromChatDc) {
          try { conn.channel?.close(); } catch (e) {}
          try { conn.pc?.close(); } catch (e) {}
        }
        state.persistentPeers.delete(pubkey);
        try { App.EventSync?.detachChannel?.(pubkey); } catch (e) {}
        cleaned++;
      }
    }
    if (cleaned > 0) {
      log('info', `🧹 נוקו ${cleaned} חיבורים ישנים`, { remaining: state.persistentPeers.size });
    }
  }
  
  // ניקוי כל דקה
  setInterval(cleanupPersistentConnections, 60000);

  function isPersistentChannelOpen(conn) {
    if (!conn || !conn.channel || conn.channel.readyState !== 'open') return false;
    if (conn.fromChatDc) return true;
    return !!(conn.pc && conn.pc.connectionState === 'connected');
  }

  function isPeerMediaConnected(pubkey) {
    const key = String(pubkey || '').toLowerCase();
    if (!key) return false;
    let conn = state.persistentPeers.get(key) || state.persistentPeers.get(pubkey);
    if (!conn) {
      try {
        const chatDc = typeof App.dataChannel?.getChatDC === 'function' ? App.dataChannel.getChatDC(key) : null;
        if (chatDc && chatDc.readyState === 'open') {
          conn = adoptChatDcAsPersistent(key, chatDc);
        }
      } catch (_) {}
    }
    return isPersistentChannelOpen(conn);
  }

  // חלק Persistent Connections (p2p-video-sharing.js) – מציאת peers מחוברים שיש להם קובץ | HYPER CORE TECH
  function getConnectedPeersWithFile(hash) {
    const connectedPeers = [];
    
    // בדיקה ב-PeerExchange אם יש מידע על הקובץ
    if (App.PeerExchange && typeof App.PeerExchange.findPeersWithFileLocally === 'function') {
      const peersWithFile = App.PeerExchange.findPeersWithFileLocally(hash);
      
      for (const pubkey of peersWithFile) {
        const conn = state.persistentPeers.get(pubkey) || state.persistentPeers.get(String(pubkey).toLowerCase());
        if (isPersistentChannelOpen(conn) || isPeerMediaConnected(pubkey)) {
          connectedPeers.push(pubkey);
        }
      }
    }
    
    return connectedPeers;
  }
  
  // חלק Persistent Connections (p2p-video-sharing.js) – העדפת peers מחוברים בראש הרשימה | HYPER CORE TECH
  function prioritizeConnectedPeers(peers) {
    if (!Array.isArray(peers) || peers.length === 0) return peers;
    
    const connected = [];
    const notConnected = [];
    
    for (const pubkey of peers) {
      if (isPeerMediaConnected(pubkey)) {
        connected.push(pubkey);
      } else {
        notConnected.push(pubkey);
      }
    }
    
    if (connected.length > 0) {
      log('info', `🔗 העדפת ${connected.length} peers מחוברים`, { total: peers.length });
    }
    
    return [...connected, ...notConnected];
  }

  // חלק פיזור peers (p2p-video-sharing.js) – הוגן לפי עומס + inflight | HYPER CORE TECH
  function recordPeerDownloadUsage(peer, bytes) {
    const key = String(peer || '').toLowerCase();
    if (!key) return;
    const cur = state.peerLoadScores.get(key) || { downloads: 0, bytes: 0, lastUsed: 0 };
    cur.downloads += 1;
    cur.bytes += Math.max(0, Number(bytes) || 0);
    cur.lastUsed = Date.now();
    state.peerLoadScores.set(key, cur);
  }

  function reservePeerInflight(peer) {
    const key = String(peer || '').toLowerCase();
    if (!key) return;
    state.peerInflight.set(key, (state.peerInflight.get(key) || 0) + 1);
  }

  function releasePeerInflight(peer) {
    const key = String(peer || '').toLowerCase();
    if (!key) return;
    const n = (state.peerInflight.get(key) || 0) - 1;
    if (n <= 0) state.peerInflight.delete(key);
    else state.peerInflight.set(key, n);
  }

  function rankPeersForFairDownload(peers) {
    if (!Array.isArray(peers) || peers.length <= 1) return Array.isArray(peers) ? [...peers] : [];
    const scored = peers.map((pubkey) => {
      const key = String(pubkey || '').toLowerCase();
      const load = state.peerLoadScores.get(key) || { downloads: 0, bytes: 0 };
      const inflight = state.peerInflight.get(key) || 0;
      const connected = isPeerMediaConnected(key) ? 1 : 0;
      return {
        pubkey: key,
        downloads: load.downloads + inflight * 2,
        bytes: load.bytes,
        connected,
        jitter: Math.random(),
      };
    });
    scored.sort((a, b) => {
      if (a.downloads !== b.downloads) return a.downloads - b.downloads;
      if (a.bytes !== b.bytes) return a.bytes - b.bytes;
      if (a.connected !== b.connected) return b.connected - a.connected;
      return a.jitter - b.jitter;
    });
    return scored.map((s) => s.pubkey);
  }

  function markFeedProgress() {
    state.lastFeedProgressAt = Date.now();
    state.pipelineWantMore = false;
  }

  function refreshPipelineHint() {
    const ad = state.activeDownload;
    const speed = Number(ad?.speed) || 0;
    const bytes = Number(ad?.bytesReceived) || 0;
    const started = Number(ad?.startTime) || 0;
    const elapsed = started ? Date.now() - started : 0;
    const slow = elapsed >= SLOW_PROBE_MS && ((bytes > 0 && speed > 0 && speed < SLOW_DOWNLOAD_BPS) || (bytes === 0 && elapsed >= SLOW_PROBE_MS));
    state.pipelineWantMore = !!slow;
    return state.pipelineWantMore;
  }

  function shouldPipelineNextFeedDownload() {
    refreshPipelineHint();
    if (state.pipelineWantMore) return true;
    // משגיח זרימה: אין התקדמות בפיד → לאפשר קובץ נוסף / Blossom | HYPER CORE TECH
    if (Date.now() - (state.lastFeedProgressAt || 0) > 10000) return true;
    return false;
  }

  function isActiveDownloadSlow() {
    return refreshPipelineHint();
  }

  function hardCapForSize(sizeBytes) {
    if (!sizeBytes || sizeBytes <= 0) return P2P_HARD_CAP_MS;
    // ~50KB/s מינימום + 15ש׳ רזרבה, עד תקרה | HYPER CORE TECH
    return Math.min(P2P_HARD_CAP_MS, Math.max(MAX_DOWNLOAD_TIMEOUT, Math.ceil(sizeBytes / SLOW_DOWNLOAD_BPS) * 1000 + 15000));
  }

  function getDownloadProgressBytes(hash, peerKey) {
    const h = String(hash || '').toLowerCase();
    const pk = String(peerKey || '').toLowerCase();
    if (received.get(h) > 0) return received.get(h);
    const ad = state.activeDownload;
    if (ad && (!h || String(ad.hash || '').toLowerCase() === h) && (ad.bytesReceived || 0) > 0) {
      return ad.bytesReceived || 0;
    }
    if (pk && pendingChatDcDownloads.has(pk)) {
      const p = pendingChatDcDownloads.get(pk);
      if (p && (!h || String(p.hash || '').toLowerCase() === h)) return p.receivedSize || 0;
    }
    return 0;
  }

  function armChatDcStallTimer(pending, peerKey) {
    if (!pending) return;
    clearTimeout(pending.timer);
    const elapsed = Date.now() - (pending.startedAt || Date.now());
    const hardLeft = Math.max(1000, (pending.hardCapMs || P2P_HARD_CAP_MS) - elapsed);
    const wait = Math.min(P2P_PROGRESS_STALL_MS, hardLeft);
    pending.timer = setTimeout(() => {
      if (pendingChatDcDownloads.get(peerKey) === pending) {
        pendingChatDcDownloads.delete(peerKey);
        pending.reject(new Error(pending.metaOnly ? 'Chat DC meta timeout' : 'Chat DC download timeout'));
      }
    }, wait);
  }

  // חלק timeout חכם (p2p-video-sharing.js) – לא בורחים אם זורמים בתים; stall → abort | HYPER CORE TECH
  const LINE_WAIT_MS = 60000;
  /**
   * `notNeeded`: the file already arrived from somebody else. A request that still waits in line behind another file of
   * the same user is not a failure of that user, and when it is given up it is never sent.
   */
  async function awaitPeerDownload(peer, hash, baseTimeoutMs, part, notNeeded) {
    const peerKey = String(peer || '').toLowerCase();
    const job = { inLine: false, dropped: false };
    const isOver = () => !!notNeeded?.() || state.availableFiles.has(String(hash || '').toLowerCase());
    const downloadPromise = downloadFromPeer(peer, hash, part, job);
    const asked = Date.now();
    let start = asked;
    const base = Math.max(3000, baseTimeoutMs || INITIAL_LOAD_TIMEOUT);
    let lastBytes = 0;
    let lastProgressAt = start;
    let loggedExtend = false;

    const abortPending = () => {
      const pending = pendingChatDcDownloads.get(peerKey);
      if (!pending) return;
      if (hash && String(pending.hash || '').toLowerCase() !== String(hash).toLowerCase()) return;
      clearTimeout(pending.timer);
      pendingChatDcDownloads.delete(peerKey);
      try { pending.reject(new Error('timeout')); } catch (_) {}
    };

    while (true) {
      if (job.inLine) {
        start = lastProgressAt = Date.now();
        if (isOver() || start - asked > LINE_WAIT_MS) {
          job.dropped = true;
          downloadPromise.catch(() => {});
          throw new Error('not needed');
        }
      }
      const elapsed = Date.now() - start;
      const hardCap = hardCapForSize(state.activeDownload?.totalSize || 0);
      if (elapsed >= hardCap) {
        abortPending();
        throw new Error('timeout');
      }

      const slice = Math.min(1500, hardCap - elapsed);
      const raced = await Promise.race([
        downloadPromise.then((r) => ({ done: true, r })).catch((err) => ({ done: true, err })),
        sleep(job.inLine ? 100 : Math.max(400, slice)).then(() => ({ done: false })),
      ]);
      if (!raced.done && isInCall()) {
        job.dropped = true;
        abortPending();
        downloadPromise.catch(() => {});
        throw new Error('chat-priority');
      }
      if (raced.done) {
        if (raced.err) throw raced.err;
        markFeedProgress();
        return raced.r;
      }

      if (job.inLine) continue;
      const bytes = getDownloadProgressBytes(hash, peerKey);
      refreshPipelineHint();
      if (bytes > lastBytes) {
        lastBytes = bytes;
        lastProgressAt = Date.now();
        markFeedProgress();
        if (!loggedExtend) {
          loggedExtend = true;
          log('info', `[feed-session] keep waiting — bytes flowing`, {
            peer: peerKey.slice(0, 8),
            hash: String(hash || '').slice(0, 12),
            bytes,
          });
        }
        continue;
      }

      if (elapsed < base && bytes === 0) continue;
      if (bytes > 0 && (Date.now() - lastProgressAt) < P2P_PROGRESS_STALL_MS) continue;
      if (elapsed >= base && bytes === 0) {
        abortPending();
        throw new Error('timeout');
      }
      if ((Date.now() - lastProgressAt) >= P2P_PROGRESS_STALL_MS) {
        abortPending();
        throw new Error('timeout');
      }
    }
  }

  function blossomCandidateUrls(url) {
    const list = [];
    const push = (u) => {
      if (typeof u === 'string' && /^https?:\/\//i.test(u) && !list.includes(u)) list.push(u);
    };
    const raw = String(url || '');
    push(raw);
    const m = raw.match(/\/([0-9a-f]{64})(?:\.([a-z0-9]{2,5}))?(?:\?|#|$)/i);
    if (m && /blossom\.band/i.test(raw)) {
      const h = m[1].toLowerCase();
      const ext = (m[2] || 'mp4').toLowerCase();
      push(`https://blossom.nostr.build/${h}.${ext}`);
      push(`https://files.sovbit.host/${h}.${ext}`);
    }
    return list.length ? list : (raw ? [raw] : []);
  }

  async function fetchBlossomBlobOnce(url, mimeType, signal) {
    const controller = new AbortController();
    const onAbort = () => {
      try { controller.abort(); } catch (_) {}
    };
    if (signal) {
      if (signal.aborted) throw new Error('blossom aborted');
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), BLOSSOM_FETCH_TIMEOUT_MS);
    try {
      try {
        const response = await fetch(url, { mode: 'cors', signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.blob();
      } catch (corsErr) {
        const msg = String(corsErr && corsErr.message ? corsErr.message : corsErr);
        if (controller.signal.aborted || /HTTP 4\d\d/.test(msg)) throw corsErr;
        log('info', `CORS חסום, מנסה video element`, { url: String(url).substring(0, 30) + '...' });
        return await fetchViaVideoElement(url, mimeType);
      }
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  // חלק Blossom (p2p-video-sharing.js) – fetch עם AbortController + timeout | HYPER CORE TECH
  async function fetchBlossomBlob(url, mimeType, signal) {
    const urls = blossomCandidateUrls(url);
    let lastErr = new Error('blossom-empty-url');
    for (const candidate of urls) {
      try {
        log('info', `Blossom ניסיון`, { url: String(candidate).substring(0, 48) });
        return await fetchBlossomBlobOnce(candidate, mimeType, signal);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  async function ensureChatDcOpen(peerPubkey, waitMs) {
    const peerKey = String(peerPubkey || '').toLowerCase();
    const budget = typeof waitMs === 'number' ? waitMs : CHAT_DC_WARM_MS;
    const getDc = () => {
      try {
        return (typeof App.dataChannel?.getChatDC === 'function')
          ? App.dataChannel.getChatDC(peerKey)
          : null;
      } catch (_) {
        return null;
      }
    };
    let dc = getDc();
    if (dc && dc.readyState === 'open') return dc;
    if (!App.dataChannel) return null;
    // ערוץ הצ'אט נפתח רק בין אנשים שאישרו זה את זה; לאחרים יש מסלול נפרד לסרטונים
    if (App.ChatConsent && !App.ChatConsent.allows(peerKey)) return null;
    try {
      if (typeof App.dataChannel.init === 'function') App.dataChannel.init();
    } catch (_) {}
    try {
      log('info', `[feed-session] warming chat-dc`, { peer: peerKey.slice(0, 8), waitMs: budget });
      if (typeof App.dataChannel.connect === 'function') {
        Promise.resolve(App.dataChannel.connect(peerKey)).catch(() => {});
      }
    } catch (_) {}
    const deadline = Date.now() + budget;
    while (Date.now() < deadline) {
      if (shouldDeferFeedMedia(peerKey)) return getDc();
      await sleep(200);
      dc = getDc();
      if (dc && dc.readyState === 'open') return dc;
    }
    return getDc();
  }

  // ---- A file from another user is used only if its content is exactly the one that was asked for ----
  const isFileHash = (hash) => /^[0-9a-f]{64}$/.test(hash);
  const wrongFiles = new Set(); // peer + ':' + hash that failed the check
  const provenBlobs = new WeakMap(); // blob -> hash, so the same file is not computed again

  async function matchesHash(blob, hash) {
    if (!blob || !blob.size || blob._directUrl || !isFileHash(hash) || !window.crypto?.subtle) return false;
    if (provenBlobs.get(blob) === hash) return true;
    const digest = new Uint8Array(await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== hash) return false;
    provenBlobs.set(blob, hash);
    return true;
  }

  const opening = new Set();  // users a connection is being opened to
  const received = new Map(); // file hash -> bytes that arrived in the current attempt
  const noteBytes = (hash, data) => received.set(hash, (received.get(hash) || 0) + (data.byteLength || data.size || 0));

  /** What is asked for: the file, or the bytes `part.from`–`part.to` of it. The answer about them is kept in `part.meta`. */
  const requestFor = (hash, part) => JSON.stringify(part ? { type: 'request', hash, from: part.from, to: part.to } : { type: 'request', hash });

  /** `part`: the piece is returned as it came; the file is checked when all the pieces are together. */
  async function downloadFromPeer(peerPubkey, hash, part, job) {
    const key = String(hash || '').trim().toLowerCase();
    if (part) return fetchFromPeer(peerPubkey, key, part, job);
    received.delete(key);
    trim(received, 200);
    const result = await fetchFromPeer(peerPubkey, key, null, job);
    if (await matchesHash(result && result.blob, key)) return result;
    if (wrongFiles.size > 500) wrongFiles.clear();
    wrongFiles.add(String(peerPubkey || '').toLowerCase() + ':' + key);
    log('warn', 'קובץ שהתקבל לא תואם למקור ונזרק', { peer: String(peerPubkey).slice(0, 8), hash: key.slice(0, 12) });
    throw new Error('file does not match');
  }

  // חלק P2P (p2p-video-sharing.js) – הורדת קובץ מ-peer
  async function fetchFromPeer(peerPubkey, hash, part, job) {
    const peerKey = String(peerPubkey || '').toLowerCase();
    if (App.ChatConsent && App.ChatConsent.isBlocked(peerKey)) throw new Error('file not available');
    hash = String(hash || '').trim().toLowerCase();

    const chatDc = getEffectiveKeys().isGuest || guestPeers.has(peerKey) ? null : await ensureChatDcOpen(peerKey);
    if (chatDc && chatDc.readyState === 'open') {
      const chatConn = adoptChatDcAsPersistent(peerKey, chatDc);
      try {
        log('download', `[feed-session] download via chat-dc`, {
          path: FEED_PATH.CHAT_DC,
          peer: peerKey.slice(0, 8),
          hash: (hash || '').slice(0, 12),
        });
        const result = await downloadViaChatDc(peerKey, hash, chatDc, part, job);
        if (chatConn) chatConn.filesTransferred++;
        return result;
      } catch (err) {
        const msg = String(err?.message || '');
        log('info', `[feed-session] chat-dc download failed → fallback`, {
          path: FEED_PATH.CHAT_DC,
          error: msg,
        });
        if (/file not available|not needed|busy|chat-priority/i.test(msg)) throw err;
      }
    }

    // One connection to every user: a second file waits for its turn instead of opening another connection.
    for (let ms = 0; ms < 5000 && (opening.has(peerKey) || getPersistentConnection(peerKey)?.busy); ms += 50) await sleep(50);
    const existingConn = getPersistentConnection(peerKey);
    if (existingConn && !existingConn.busy && !existingConn.fromChatDc) {
      existingConn.busy = true;
      try {
        log('download', `[feed-session] download via persistent`, {
          path: FEED_PATH.PERSISTENT,
          peer: peerKey.slice(0, 8),
          hash: (hash || '').slice(0, 12),
        });
        const result = await downloadViaPersistentConnection(existingConn, hash, peerKey, part);
        existingConn.filesTransferred++;
        return result;
      } catch (err) {
        const msg = String(err?.message || '');
        log('info', `⚠️ חיבור קיים נכשל, יוצר חדש`, { error: msg, path: FEED_PATH.PERSISTENT });
        state.persistentPeers.delete(peerKey);
        if (/file not available/i.test(msg)) throw err;
      } finally {
        existingConn.busy = false;
      }
    }
    
    opening.add(peerKey);
    for (let attempt = 1; attempt <= ANSWER_RETRY_LIMIT; attempt++) {
      try {
        log('download', `[feed-session] download via webrtc-file-request`, {
          path: FEED_PATH.WEBRTC_NEW,
          peer: peerKey.slice(0, 8),
          attempt,
        });
        return await attemptPeerDownload(peerPubkey, hash, attempt, part).finally(() => opening.delete(peerKey));
      } catch (err) {
        const isAnswerTimeout = err && err.message === 'Answer timeout';
        if (isAnswerTimeout && attempt < ANSWER_RETRY_LIMIT) {
          log('info', `🔁 Answer timeout – מנסה שוב (${attempt + 1}/${ANSWER_RETRY_LIMIT})`, {
            peer: peerKey.slice(0, 16) + '...',
            hash: (hash || '').slice(0, 16) + '...',
            path: FEED_PATH.WEBRTC_NEW,
          });
          await sleep(ANSWER_RETRY_DELAY);
          continue;
        }
        throw err;
      }
    }
  }

  function downloadViaChatDc(peerPubkey, hash, channel, part, job = {}) {
    const peerKey = String(peerPubkey || '').toLowerCase();
    job.inLine = true;
    const run = () => {
      job.inLine = false;
      if (job.dropped || state.availableFiles.has(hash)) throw new Error('not needed');
      return downloadViaChatDcNow(peerKey, hash, channel, part);
    };
    const prev = chatDcDownloadChains.get(peerKey) || Promise.resolve();
    const next = prev.catch(() => {}).then(run);
    chatDcDownloadChains.set(peerKey, next.catch(() => {}));
    return next;
  }

  function downloadViaChatDcNow(peerKey, hash, channel, part) {
    return new Promise((resolve, reject) => {
      if (shouldDeferFeedMedia(peerKey)) {
        reject(new Error('chat-priority'));
        return;
      }
      if (!channel || channel.readyState !== 'open') {
        reject(new Error('Chat DC not open'));
        return;
      }
      const waitAndStart = async () => {
        for (let i = 0; i < 80 && pendingChatDcDownloads.has(peerKey); i++) {
          await sleep(50);
        }
        if (pendingChatDcDownloads.has(peerKey)) {
          reject(new Error('Chat DC media download already in progress'));
          return;
        }
        const entry = {
          hash,
          part,
          chunks: [],
          receivedSize: 0,
          totalSize: 0,
          mimeType: '',
          resolve,
          reject,
          channel,
          startedAt: Date.now(),
          hardCapMs: hardCapForSize(0),
        };
        armChatDcStallTimer(entry, peerKey);
        pendingChatDcDownloads.set(peerKey, entry);
        try {
          channel.send(requestFor(hash, part));
          log('request', `📤 [ChatDC] שלחתי בקשה לקובץ`, {
            path: FEED_PATH.CHAT_DC,
            hash: (hash || '').slice(0, 12),
          });
        } catch (err) {
          clearTimeout(entry.timer);
          pendingChatDcDownloads.delete(peerKey);
          reject(err);
        }
      };
      waitAndStart().catch(reject);
    });
  }

  function handleFeedMediaControlMessage(peerPubkey, msg, channel) {
    if (!msg || !msg.type) return false;
    const peerKey = String(peerPubkey || '').toLowerCase();
    const ch = channel || (typeof App.dataChannel?.getChatDC === 'function' ? App.dataChannel.getChatDC(peerKey) : null);

    if (msg.type === 'request' && msg.hash) {
      if (shouldDeferFeedMedia(peerKey)) {
        log('info', `[feed-session] media request deferred`, { reason: 'chat-priority', peer: peerKey.slice(0, 8) });
        try { if (ch && ch.readyState === 'open') ch.send(JSON.stringify({ type: 'error', message: 'busy' })); } catch (_) {}
        return true;
      }
      if (ch && ch.readyState === 'open') {
        serveMediaBlobOnChannel(ch, msg.hash, peerKey, FEED_PATH.CHAT_DC, msg);
        return true;
      }
      log('warn', `[feed-session] media request ignored`, { reason: 'no-open-chat-dc', peer: peerKey.slice(0, 8) });
      return true;
    }

    const pending = pendingChatDcDownloads.get(peerKey);
    if (!pending) return false;

    // What is still arriving of a file that was given up does not belong to the one that is awaited now.
    if ((msg.type === 'metadata' && msg.hash && msg.hash !== pending.hash) || (msg.type === 'complete' && !pending.began)) return true;
    if (msg.type === 'metadata') {
      pending.began = true;
      pending.chunks = [];
      pending.receivedSize = 0;
      pending.totalSize = msg.size || 0;
      if (pending.part) pending.part.meta = msg;
      pending.mimeType = msg.mimeType || '';
      pending.hardCapMs = hardCapForSize(pending.totalSize || 0);
      armChatDcStallTimer(pending, peerKey);
      state.activeDownload = {
        ...(state.activeDownload || {}),
        hash: pending.hash,
        peer: peerKey,
        source: 'sos',
        bytesReceived: pending.receivedSize || 0,
        totalSize: pending.totalSize || 0,
        startTime: (state.activeDownload && state.activeDownload.startTime) || Date.now(),
        percent: 0,
      };
      log('info', `📊 [ChatDC] קיבלתי metadata`, {
        path: FEED_PATH.CHAT_DC,
        size: pending.totalSize,
      });
      return true;
    }
    if (msg.type === 'complete') {
      clearTimeout(pending.timer);
      pendingChatDcDownloads.delete(peerKey);
      const blob = new Blob(pending.chunks, { type: msg.mimeType || pending.mimeType || 'application/octet-stream' });
      log('success', `✅ [ChatDC] הורדה הושלמה`, { path: FEED_PATH.CHAT_DC, size: pending.receivedSize });
      pending.resolve({
        blob,
        mimeType: msg.mimeType || pending.mimeType || 'application/octet-stream',
      });
      return true;
    }
    if (msg.type === 'error') {
      clearTimeout(pending.timer);
      pendingChatDcDownloads.delete(peerKey);
      pending.reject(new Error(msg.message || 'peer error'));
      return true;
    }
    return false;
  }

  function handleFeedMediaBinary(peerPubkey, data) {
    const peerKey = String(peerPubkey || '').toLowerCase();
    const pending = pendingChatDcDownloads.get(peerKey);
    if (!pending) return false;
    if (!pending.began) {
      armChatDcStallTimer(pending, peerKey);
      return true;
    }

    const onBytes = (byteLength) => {
      armChatDcStallTimer(pending, peerKey);
      const total = pending.totalSize || 0;
      const received = pending.receivedSize || 0;
      state.activeDownload = {
        ...(state.activeDownload || {}),
        hash: pending.hash,
        peer: peerKey,
        source: 'sos',
        bytesReceived: received,
        totalSize: total || state.activeDownload?.totalSize || 0,
        startTime: (state.activeDownload && state.activeDownload.startTime) || pending.startedAt || Date.now(),
        percent: total > 0 ? Math.min(99, Math.floor((received / total) * 100)) : (state.activeDownload?.percent || 0),
      };
      if (byteLength > 0 && total > 0) {
        try {
          updateDownloadProgress(peerKey, received, total, { hash: pending.hash, peer: peerKey, source: 'sos' });
        } catch (_) {}
      }
    };

    let buf = data;
    if (data && typeof Blob !== 'undefined' && data instanceof Blob) {
      data.arrayBuffer().then((ab) => {
        const p = pendingChatDcDownloads.get(peerKey);
        if (!p) return;
        p.chunks.push(ab);
        p.receivedSize += ab.byteLength;
        onBytes(ab.byteLength);
      }).catch(() => {});
      return true;
    }
    if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
      buf = data.buffer;
    }
    pending.chunks.push(buf);
    pending.receivedSize += (buf && buf.byteLength) || 0;
    if (buf && buf.byteLength) noteBytes(pending.hash, buf);
    onBytes((buf && buf.byteLength) || 0);
    return true;
  }

  function enqueueChatDcServe(peerKey, taskFn) {
    const key = String(peerKey || '').toLowerCase();
    const prev = chatDcServeChains.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(() => taskFn());
    chatDcServeChains.set(key, next.catch(() => {}));
    return next;
  }

  /** The bytes that were asked for, or null for the whole file. */
  function pieceOf(msg, blob) {
    const { from, to } = msg || {};
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from) return null;
    return { from, to: Math.min(to, blob.size), blob: blob.slice(from, to) };
  }

  const SEND_LOW = CHUNK_SIZE * 8;
  /**
   * Waits until the channel sent what it holds, down to `low`. By the channel's own signal and not by a timer: in a tab
   * that is not in front timers run once a second, and a video was sent to others 20 times slower.
   */
  function channelDrained(channel, low) {
    if (channel.readyState !== 'open' || channel.bufferedAmount <= low) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        ['bufferedamountlow', 'close'].forEach((name) => channel.removeEventListener(name, done));
        resolve();
      };
      const timer = setTimeout(done, 1000);
      channel.bufferedAmountLowThreshold = low;
      ['bufferedamountlow', 'close'].forEach((name) => channel.addEventListener(name, done));
    });
  }

  async function serveMediaBlobOnChannel(channel, hash, peerPubkey, path, msg) {
    const peerKey = String(peerPubkey || '').toLowerCase();
    const run = () => serveMediaBlobOnChannelInner(channel, hash, peerPubkey, path || FEED_PATH.CHAT_DC, msg);
    if (path === FEED_PATH.CHAT_DC) {
      return enqueueChatDcServe(peerKey, run);
    }
    return run();
  }

  async function serveMediaBlobOnChannelInner(channel, hash, peerPubkey, path, msg) {
    const peerKey = String(peerPubkey || '').toLowerCase();
    const fileData = await resolveAvailableFile(hash);
    if (!fileData || !fileData.blob || !channel || channel.readyState !== 'open') {
      try {
        if (channel && channel.readyState === 'open') {
          channel.send(JSON.stringify({ type: 'error', message: 'File not available' }));
        }
      } catch (_) {}
      return false;
    }

    if (shouldDeferFeedMedia(peerKey)) {
      log('info', `[feed-session] serve skipped`, { reason: 'chat-priority', peer: peerKey.slice(0, 8) });
      return false;
    }

    const fullSize = fileData.size || fileData.blob.size;
    log('upload', `[feed-session] serve START`, {
      path,
      peer: peerKey.slice(0, 8),
      hash: String(hash || '').slice(0, 12),
      size: fullSize,
    });

    try {
      let metadataMsg = {
        type: 'metadata',
        hash,
        size: fullSize,
        mimeType: fileData.mimeType,
      };
      if (App.MetadataTransfer && typeof App.MetadataTransfer.extendMetadataMessage === 'function') {
        metadataMsg = App.MetadataTransfer.extendMetadataMessage(metadataMsg, hash, fileData.eventId, { slim: true });
      }
      const piece = pieceOf(msg, fileData.blob);
      if (piece) Object.assign(metadataMsg, { from: piece.from, to: piece.to });
      channel.send(JSON.stringify(metadataMsg));

      const blob = piece ? piece.blob : fileData.blob;
      let offset = 0;
      let chunkNum = 0;
      while (offset < blob.size) {
        if (shouldDeferFeedMedia(peerKey)) throw new Error('chat-priority');
        if (!channel || channel.readyState !== 'open') throw new Error('channel closed');
        // While the chat is open little waits in the channel, so a message goes out at once.
        const low = path === FEED_PATH.CHAT_DC && isChatUiOpen() ? CHUNK_SIZE * 2 : SEND_LOW;
        while (channel.bufferedAmount > low * 2) {
          await channelDrained(channel, low);
          if (shouldDeferFeedMedia(peerKey)) throw new Error('chat-priority');
          if (!channel || channel.readyState !== 'open') throw new Error('channel closed');
        }
        const end = Math.min(offset + CHUNK_SIZE, blob.size);
        const chunk = blob.slice(offset, end);
        const buf = await chunk.arrayBuffer();
        channel.send(buf);
        offset = end;
        chunkNum += 1;
      }

      channel.send(JSON.stringify({
        type: 'complete',
        mimeType: fileData.mimeType,
      }));
      while (channel.bufferedAmount > 0) {
        await channelDrained(channel, 0);
        if (!channel || channel.readyState !== 'open') throw new Error('channel closed');
      }
      confirmUpload(hash);
      recordPeerSend(hash);
      p2pStats.shares.total++;
      p2pStats.shares.success++;
      log('success', `[feed-session] serve DONE`, { path, size: fullSize, chunks: chunkNum });
      return true;
    } catch (err) {
      p2pStats.shares.total++;
      p2pStats.shares.failed++;
      log('error', `[feed-session] serve FAIL`, { path, error: err?.message || String(err) });
      try {
        if (channel && channel.readyState === 'open') {
          channel.send(JSON.stringify({ type: 'error', message: err.message || 'serve failed' }));
        }
      } catch (_) {}
      return false;
    }
  }
  
  // חלק Persistent Connections (p2p-video-sharing.js) – הורדה דרך חיבור קיים | HYPER CORE TECH
  function downloadViaPersistentConnection(conn, hash, peerPubkey, part) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let receivedSize = 0;
      let totalSize = 0;
      
      const originalOnMessage = conn.channel.onmessage;

      const timeout = setTimeout(() => {
        try { conn.channel.onmessage = originalOnMessage; } catch (e) {}
        reject(new Error('Persistent download timeout'));
      }, MAX_DOWNLOAD_TIMEOUT);
      
      conn.channel.onmessage = async (event) => {
        try {
          if (typeof event.data === 'string') {
            const msg = JSON.parse(event.data);
            // חלק ניתוב file-transfer persistent (p2p-video-sharing.js) — הודעות file-transfer מנותבות ל-chat-p2p-file.js | HYPER CORE TECH
            const fileTypes = ['file-offer','chunk-meta','file-complete-ack','ack','chunk-ack','file-resend-request','file-ready','file-resend-failed'];
            if (msg.type && fileTypes.includes(msg.type)) {
              if (typeof App.handleP2PFileMessage === 'function') {
                App.handleP2PFileMessage(peerPubkey, event.data, event.currentTarget);
              }
              return;
            }
            if (msg.type === 'metadata') {
              totalSize = msg.size;
              if (part) part.meta = msg;
              log('info', `📊 [Persistent] קיבלתי metadata`, { size: totalSize });
            } else if (msg.type === 'complete') {
              clearTimeout(timeout);
              conn.channel.onmessage = originalOnMessage;
              const blob = new Blob(chunks, { type: msg.mimeType });
              log('success', `✅ [Persistent] הורדה הושלמה`, { size: receivedSize });
              resolve({ blob, mimeType: msg.mimeType });
            } else if (msg.type === 'error') {
              clearTimeout(timeout);
              conn.channel.onmessage = originalOnMessage;
              reject(new Error(msg.message));
            } else {
              if (App.EventSync && typeof App.EventSync.handleIncomingMessage === 'function') {
                const handled = await App.EventSync.handleIncomingMessage(msg, peerPubkey, conn.channel);
                if (handled) return;
              }
              if (App.PeerExchange && typeof App.PeerExchange.handleIncomingMessage === 'function') {
                App.PeerExchange.handleIncomingMessage(msg, peerPubkey, conn.channel);
              }
            }
          } else {
            // חלק הורדת hash (p2p-video-sharing.js) — בינארי כאן הוא גולמי מהפרוטוקול metadata/chunks, לא צ'אנק AES של צ'אט | HYPER CORE TECH
            // לא מפנים ל-chat-p2p-file (גרם ל-decryptChunk OperationError ושיבוש העברת צ'אט)
            chunks.push(event.data);
            receivedSize += event.data.byteLength || event.data.size;
            noteBytes(hash, event.data);
          }
        } catch (err) {
          clearTimeout(timeout);
          conn.channel.onmessage = originalOnMessage;
          reject(err);
        }
      };
      
      // שליחת בקשה לקובץ
      try {
        if (!conn.channel || conn.channel.readyState !== 'open') throw new Error('Persistent channel not open');
        conn.channel.send(requestFor(hash, part));
      } catch (err) {
        clearTimeout(timeout);
        try { conn.channel.onmessage = originalOnMessage; } catch (_) {}
        reject(err);
        return;
      }
      log('request', `📤 [Persistent] שלחתי בקשה לקובץ`, { hash: hash.slice(0, 12) });
    });
  }

  function attemptPeerDownload(peerPubkey, hash, attemptNumber, part) {
    const connectionId = `${peerPubkey}-${hash}-${Date.now()}-a${attemptNumber}`;
    // The check of who answers starts now and not when the answer arrives.
    window.SosAccountSession?.classifyP2pSignalAuthor?.(peerPubkey).catch(() => {});

    log('download', `📥 מנסה להוריד מ-peer (ניסיון ${attemptNumber}/${ANSWER_RETRY_LIMIT})`, {
      peer: peerPubkey.slice(0, 16) + '...',
      hash: hash.slice(0, 16) + '...',
      connectionId
    });

    return new Promise(async (resolve, reject) => {
      const timeoutMs = typeof window.NostrP2P_DOWNLOAD_TIMEOUT === 'number'
        ? window.NostrP2P_DOWNLOAD_TIMEOUT
        : MAX_DOWNLOAD_TIMEOUT;
      const timeout = setTimeout(() => {
        log('error', `⏱️ timeout בהורדה מ-peer`, { peer: peerPubkey.slice(0, 16) + '...' });
        cleanup();
        reject(new Error('Download timeout'));
      }, timeoutMs);

      let pc = null;
      let channel = null;
      const chunks = [];
      let receivedSize = 0;
      let totalSize = 0;

      function cleanup() {
        clearTimeout(timeout);
        if (channel) {
          channel.close();
        }
        if (pc) {
          pc.close();
          state.activeConnections.delete(connectionId);
        }
        const pending = state.pendingConnections.get(connectionId);
        if (pending) {
          clearTimeout(pending.timeout);
          state.pendingConnections.delete(connectionId);
        }
        state.pendingIceCandidates.delete(connectionId);
      }

      try {
        pc = new RTCPeerConnection(RTC_CONFIG);
        state.activeConnections.set(connectionId, pc);

        log('peer', `🔗 יצירת RTCPeerConnection`, { connectionId });

        channel = pc.createDataChannel('file-transfer', {
          ordered: true,
        });

        log('peer', `📡 יצירת data channel`, { connectionId });

        channel.onopen = () => {
          log('success', `✅ data channel נפתח`, { connectionId });
          channel.send(requestFor(hash, part));
          log('request', `📤 שלחתי בקשה לקובץ`, { hash: hash.slice(0, 16) + '...' });
        };

        channel.onmessage = async (event) => {
          try {
            if (typeof event.data === 'string') {
              const msg = JSON.parse(event.data);

              // חלק ניתוב file-transfer receiver (p2p-video-sharing.js) — הודעות file-transfer מנותבות ל-chat-p2p-file.js | HYPER CORE TECH
              const fileTypes = ['file-offer','chunk-meta','file-complete-ack','ack','chunk-ack','file-resend-request','file-ready','file-resend-failed'];
              if (msg.type && fileTypes.includes(msg.type)) {
                if (typeof App.handleP2PFileMessage === 'function') {
                  App.handleP2PFileMessage(peerPubkey, event.data, event.currentTarget);
                }
                return;
              }

              if (msg.type === 'metadata') {
                totalSize = msg.size;
                if (part) part.meta = msg;
                
                log('info', `📊 קיבלתי metadata`, {
                  size: totalSize,
                  mimeType: msg.mimeType,
                  extended: !!msg.postMetadata
                });
              } else if (msg.type === 'complete') {
                log('success', `✅ קיבלתי את כל הקובץ!`, {
                  chunks: chunks.length,
                  totalSize: receivedSize
                });

                const blob = new Blob(chunks, { type: msg.mimeType });
                
                // חלק Persistent Connections – שמירת חיבור לשימוש חוזר במקום סגירה | HYPER CORE TECH
                clearTimeout(timeout);
                state.pendingConnections.delete(connectionId);
                state.pendingIceCandidates.delete(connectionId);
                
                // שמירת החיבור לשימוש חוזר אם הוא עדיין פעיל
                if (pc && pc.connectionState === 'connected' && channel && channel.readyState === 'open') {
                  savePersistentConnection(peerPubkey, pc, channel);
                } else {
                  cleanup();
                }
                
                resolve({ blob, mimeType: msg.mimeType });
              } else if (msg.type === 'error') {
                log('error', `❌ שגיאה מהשרת: ${msg.message}`);
                cleanup();
                reject(new Error(msg.message));
              } else {
                if (App.EventSync && typeof App.EventSync.handleIncomingMessage === 'function') {
                  const handled = await App.EventSync.handleIncomingMessage(msg, peerPubkey, channel);
                  if (handled) return;
                }

                // חלק Peer Exchange – טיפול בהודעות נוספות | HYPER CORE TECH
                if (App.PeerExchange && typeof App.PeerExchange.handleIncomingMessage === 'function') {
                  App.PeerExchange.handleIncomingMessage(msg, peerPubkey, channel);
                }
              }
            } else {
              // חלק הורדת hash (attemptPeerDownload) — בינארי גולמי לבניית Blob; לא צ'אט מוצפן | HYPER CORE TECH
              const chunkSize = event.data.byteLength || event.data.size;
              chunks.push(event.data);
              receivedSize += chunkSize;
              noteBytes(hash, event.data);
              updateDownloadProgress(connectionId, receivedSize, totalSize, {
                chunkSize,
                chunks: chunks.length,
              });
            }
          } catch (err) {
            log('error', `❌ שגיאה בעיבוד הודעה: ${err.message}`);
          }
        };

        channel.onerror = (err) => {
          log('error', `❌ שגיאה ב-data channel: ${err}`);
          cleanup();
          reject(err);
        };

        channel.onclose = () => {
          log('info', `🔌 data channel נסגר`, { connectionId });
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            log('peer', `🧊 ICE candidate חדש`, {
              type: event.candidate.type,
              protocol: event.candidate.protocol
            });
            sendSignal(peerPubkey, 'ice-candidate', {
              candidate: event.candidate,
              hash,
              connectionId
            });
          }
        };

        pc.oniceconnectionstatechange = () => {
          log('peer', `🔄 ICE connection state: ${pc.iceConnectionState}`, { connectionId });

          if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
            log('error', `❌ חיבור נכשל`, { state: pc.iceConnectionState });
            cleanup();
            reject(new Error('Connection failed'));
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        log('peer', `📤 שולח offer ל-peer`, { peer: peerPubkey.slice(0, 16) + '...' });

        await sendSignal(peerPubkey, 'file-request', {
          offer,
          hash,
          connectionId
        });

        log('request', `✅ offer נשלח בהצלחה`, { connectionId });

        const answerTimeout = setTimeout(() => {
          log('error', '❌ לא התקבל answer בזמן', { connectionId }, {
            throttleKey: `answer-timeout-${hash}`,
            throttleMs: 5000,
          });
          state.pendingConnections.delete(connectionId);
          cleanup();
          reject(new Error('Answer timeout'));
        }, ANSWER_TIMEOUT);

        state.pendingConnections.set(connectionId, { pc, timeout: answerTimeout });

      } catch (err) {
        log('error', `❌ כשלון ביצירת חיבור: ${err.message}`);
        cleanup();
        reject(err);
      }
    });
  }

  // חלק P2P (p2p-video-sharing.js) – שליחת signal דרך Nostr
  /** A guest may ask for and send public media files; every message is encrypted to the other side by the guest key vault. */
  function guestCanTransfer() {
    const v = guestVault();
    return !!(v && typeof v.isPublicMediaFileTransferReady === 'function' && v.isPublicMediaFileTransferReady());
  }

  async function sendGuestMediaSignal(peerPubkey, type, data, keys) {
    const recipient = requireP2pHexPubkey(peerPubkey, 'P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED');
    const gate = assertGroupP2PAllowed(keys, {
      signalClass: 'GUEST_PUBLIC_MEDIA_FILE_TRANSFER',
      signalType: type,
      recipient,
      networkTag: resolveP2pNetworkTag(),
    });
    if (!App.pool || !guestCanTransfer() || !gate || gate.ok !== true) {
      p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', (gate && gate.ok !== true && gate.code) || 'GUEST_MEDIA_TRANSFER_DENIED');
    }
    await throttleSignals();
    const signed = await guestVault().signPublicMediaFileSignal({ recipient, type, data });
    await Promise.any([].concat(App.pool.publish(getP2PRelays(), signed)));
  }

  const isGuestSignal = (event) => (event.tags || []).some((t) => t[0] === 'guest');

  /** A message from a guest is accepted only when it is about a public media file, fresh and addressed to this user. */
  function acceptGuestMediaSignal(event, message) {
    const S = guestSchema();
    if (!S || typeof S.validateGuestMediaFileSignalEvent !== 'function') return false;
    const shape = S.validateGuestMediaFileSignalEvent(event, {
      direction: 'receive',
      networkTag: sharingGroupOf(event),
      recipient: String(getEffectiveKeys().publicKey || '').toLowerCase(),
      requireGuestTag: true,
    });
    const ok = shape.ok && S.validateGuestMediaFileSignalMessage(message).ok && S.GUEST_MEDIA_SIGNAL_T_TAG[message.type] === shape.tTag;
    if (ok) guestPeers.add(String(event.pubkey).toLowerCase());
    return ok;
  }

  /** The content of a private message, or null when it may not be used. */
  async function openSignal(event) {
    if (getEffectiveKeys().isGuest) {
      const message = await guestVault().decryptPublicMediaFileSignal(event, sharingGroupOf(event));
      return { message, encrypted: true, legacy: false };
    }
    const extracted = await extractSignalContent(event.content, event.pubkey);
    if (!extracted || typeof extracted.plaintext !== 'string') return null;
    const message = JSON.parse(extracted.plaintext);
    if (isGuestSignal(event) && !acceptGuestMediaSignal(event, message)) return null;
    return { message, encrypted: extracted.encrypted === true, legacy: extracted.legacy === true };
  }

  async function sendSignal(peerPubkey, type, data) {
    try {
      const keys = getEffectiveKeys();
      if (keys.isGuest) {
        await sendGuestMediaSignal(peerPubkey, type, data, keys);
        return;
      }
      // Mesh relay: intermediary peers must only ever see a recipient-bound P2pSecureV2 envelope.
      const tryRelay = async () => {
        if (!App.PeerExchange || typeof App.PeerExchange.sendRelaySignal !== 'function') return false;
        const via = typeof App.PeerExchange.findRelayPeer === 'function' ? App.PeerExchange.findRelayPeer(peerPubkey) : null;
        if (!via) return false;
        const secure = App.P2pSecureV2;
        if (!secure || typeof secure.encryptMeshSignal !== 'function' || !secure.isLocalSecureP2pV2()) {
          console.warn('[SECURITY/MESH_RELAY_BLOCKED] reason=secure_envelope_unavailable type=' + String(type));
          return false;
        }
        let wire;
        try {
          wire = await secure.encryptMeshSignal(peerPubkey, type, data);
        } catch (e) {
          console.warn('[SECURITY/MESH_RELAY_BLOCKED] reason=' + (e && e.code ? e.code : 'encrypt_failed') + ' type=' + String(type));
          return false;
        }
        if (typeof wire !== 'string' || !wire) return false;
        const ok = App.PeerExchange.sendRelaySignal(peerPubkey, wire, via);
        if (ok) {
          log('peer', `📡 signal נשלח דרך Relay Peer (מוצפן)`, {
            type,
            to: peerPubkey.slice(0, 16) + '...',
            via: via.slice(0, 16) + '...'
          });
        }
        return ok;
      };

      if (!App.pool || !keys.publicKey || !(keys.hasSigner || App.SosCryptoSigner?.hasIdentityKey())) {
        if (await tryRelay()) return;
        p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'missing local private key');
      }

      // AC8: registered private group P2P must pass membership gate when V2 on
      const privGate = assertGroupP2PAllowed(keys, {
        signalClass: 'PEER_TARGETED_PRIVATE',
        requireRegistered: true,
      });
      if (!privGate || privGate.ok !== true) {
        p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', (privGate && privGate.code) || 'MEMBERSHIP_DENIED');
      }

      await throttleSignals();

      const content = JSON.stringify({ type, data });

      const { content: wireContent, encrypted } = await prepareSignalContent(content, peerPubkey);
      if (!encrypted || typeof wireContent !== 'string' || !looksLikePrivateP2pSignalEnvelope(wireContent)) {
        p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'encrypted envelope required');
      }

      const kind = FILE_REQUEST_KIND; // כל הסיגנלים משתמשים ב-30078
      const signalType = type === 'file-request' ? 'req' : (type === 'file-response' ? 'res' : 'ice');

      const event = {
        kind,
        pubkey: keys.publicKey,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['d', `${P2P_APP_TAG}:signal:${Date.now()}`], // NIP-78: מזהה ייחודי
          ['p', peerPubkey],
          ['t', `p2p-${signalType}`], // סוג הסיגנל
          ['enc', 'nip44'],
          ['network', resolveP2pNetworkTag()],
        ],
        content: wireContent,
      };

      let signed = null;
      if (linkedP2pKeys()) signed = await signLinkedDeviceP2p(event);
      else if (App.SosCryptoSigner && typeof App.SosCryptoSigner.signP2pFile === 'function') {
        signed = await Promise.resolve(App.SosCryptoSigner.signP2pFile(event));
      }
      if (!signed || String(signed.pubkey || '').toLowerCase() !== String(keys.publicKey || '').toLowerCase()) {
        p2pPrivateSignalFail('P2P_PRIVATE_SIGNAL_ENCRYPT_FAILED', 'NO_SIGNAL_AUTHORITY');
      }
      
      const relays = getP2PRelays();
      
      // לוג מפורט לדיבוג שליחת signal
      log('info', `📤 [DEBUG] שולח signal`, {
        type,
        to: peerPubkey.slice(0, 16) + '...',
        from: keys.publicKey.slice(0, 16) + '...',
        isGuest: keys.isGuest,
        encrypted,
        relays: relays.join(', ')
      });
      
      try {
        console.log('[P2P-FILE] SIGNAL_PUBLISH_STARTED type=' + String(type) + ' id=' + String(signed.id || '').slice(0, 12));
      } catch (_start) {}
      let accepted = 0;
      let rejected = 0;
      try {
        let issued = App.pool.publish(relays, signed);
        if (issued && typeof issued.then === 'function') issued = await issued;
        const pending = Array.isArray(issued) ? issued : (issued ? [issued] : []);
        const bounded = pending.map((item) => Promise.race([
          Promise.resolve(item),
          new Promise((_, reject) => setTimeout(() => reject(new Error('RELAY_ACK_TIMEOUT')), 4000)),
        ]));
        bounded.forEach((p) => p.then(() => { accepted += 1; }, () => { rejected += 1; }));
        // One relay that took the message is enough; a stuck relay does not delay the connection.
        await Promise.any(bounded).then(() => Promise.race([Promise.allSettled(bounded), sleep(250)]), () => {});
        if (accepted < 1) {
          try { console.warn('[P2P-FILE] SIGNAL_RELAY_REJECTED type=' + String(type) + ' rejected=' + rejected); } catch (_no) {}
          throw new Error('SIGNAL_RELAY_REJECTED');
        }
      } catch (publishErr) {
        if (await tryRelay()) return { accepted: 0, rejected: rejected || relays.length, mesh: true };
        throw publishErr;
      }
      try { console.log('[P2P-FILE] SIGNAL_RELAY_ACCEPTED type=' + String(type) + ' accepted=' + accepted + ' rejected=' + rejected); } catch (_ok) {}
      log('peer', `📡 signal נשלח`, {
        type,
        to: peerPubkey.slice(0, 16) + '...',
        kind,
        relays: relays
      });
      return { accepted, rejected };

    } catch (err) {
      log('error', `❌ כשלון בשליחת signal: ${err.message}`);
      throw err;
    }
  }

  async function handleRelayedSignal(signal, senderPubkey) {
    try {
      const outer = typeof signal === 'string' ? JSON.parse(signal) : signal;
      if (!outer || outer.type !== 'p2p-secure-mesh-signal') {
        console.warn('[SECURITY/PARSE_REJECT] kind=mesh type=relay-signal reason=plaintext_relayed_signal_rejected');
        return;
      }
      if (!App.P2pSecureV2 || typeof App.P2pSecureV2.decryptMeshSignal !== 'function') {
        console.warn('[SECURITY/PARSE_REJECT] kind=mesh type=p2p-secure-mesh-signal reason=no_module');
        return;
      }
      let msg;
      try {
        msg = await App.P2pSecureV2.decryptMeshSignal(senderPubkey, outer);
      } catch (e) {
        console.warn('[SECURITY/PARSE_REJECT] kind=mesh type=p2p-secure-mesh-signal reason=' + (e && e.code ? e.code : 'decrypt_failed'));
        return;
      }
      if (!msg || !msg.type) return;

      log('request', `📬 התקבל Relay Signal`, {
        type: msg.type,
        from: senderPubkey?.slice?.(0, 16) + '...'
      });

      if (msg.type === 'file-request') {
        await handleFileRequest(senderPubkey, msg.data);
      } else if (msg.type === 'file-response') {
        await handleFileResponse(senderPubkey, msg.data);
      } else if (msg.type === 'ice-candidate') {
        await handleIceCandidate(senderPubkey, msg.data);
      } else if (msg.type === 'file-offer') {
        // חלק P2P File Transfer (p2p-video-sharing.js) – ניתוב file-offer ל-chat-p2p-file.js | HYPER CORE TECH
        log('info', `[P2P-FILE] 📥 התקבל file-offer מ-Relay`, {
          from: senderPubkey?.slice?.(0, 12) + '...',
          fileId: msg.data?.fileId || msg.fileId,
          attachmentType: msg.data?.mimeType || msg.mimeType || 'unknown',
          size: msg.data?.size || msg.size
        });
        if (typeof App.handleP2PFileOffer === 'function') {
          await App.handleP2PFileOffer(senderPubkey, msg.data || msg);
        } else {
          log('warn', '[P2P-FILE] ⚠️ App.handleP2PFileOffer לא זמין');
        }
      } else if (msg.type === 'file-resend-request' || msg.type === 'file-ready') {
        // חלק P2P File Resend (p2p-video-sharing.js) – ניתוב בקשת resend/ready ל-chat-p2p-file.js | HYPER CORE TECH
        log('info', `[P2P-FILE] 🔄 התקבל ${msg.type} מ-Relay`, {
          from: senderPubkey?.slice?.(0, 12) + '...',
          fileId: msg.data?.fileId || msg.fileId
        });
        if (typeof App.handleFileResendRequest === 'function') {
          await App.handleFileResendRequest(senderPubkey, msg.data || msg);
        } else {
          log('warn', `[P2P-FILE] ⚠️ App.handleFileResendRequest לא זמין`);
        }
      }
    } catch (err) {
      log('error', `❌ כשלון בעיבוד Relay Signal: ${err.message}`);
    }
  }

  App.handleRelayedSignal = handleRelayedSignal;

  // חלק P2P File Transfer (p2p-video-sharing.js) – עטיפה מאוחדת ל-sendP2PSignal שתומכת בשתי חתימות | HYPER CORE TECH
  // חתימה 1: sendP2PSignal(peerPubkey, payload) – payload הוא אובייקט עם type בפנים
  // חתימה 2: sendP2PSignal(peerPubkey, type, data) – type ו-data נפרדים
  async function sendP2PSignal(peerPubkey, typeOrPayload, data) {
    let type, payload;
    if (typeof typeOrPayload === 'object' && typeOrPayload !== null) {
      // חתימה 1: (peer, payload)
      payload = typeOrPayload;
      type = payload.type;
      data = payload;
    } else {
      // חתימה 2: (peer, type, data)
      type = typeOrPayload;
      payload = { type, ...data };
    }
    
    log('info', `[P2P-FILE] 📤 sendP2PSignal`, {
      to: peerPubkey?.slice?.(0, 12) + '...',
      type,
      hasData: !!data
    });
    
    return sendSignal(peerPubkey, type, data);
  }
  
  App.sendP2PSignal = sendP2PSignal;

  // חלק P2P (p2p-video-sharing.js) – האזנה לסיגנלים (בקשות, תשובות ו-ICE)
  function listenForP2PSignals() {
    const keys = getEffectiveKeys();
    if (!App.pool || !keys.publicKey) {
      log('error', '❌ לא ניתן להאזין לסיגנלים - חסרים pool או publicKey');
      return;
    }

    // שלב 3: לא לפתוח מנוי 30078 נוסף אם כבר פעיל | HYPER CORE TECH
    if (App._p2pSignalsSub) {
      log('info', '👂 מנוי סיגנלי P2P כבר פעיל — מדלג על כפילות');
      return;
    }

    log('info', '👂 מתחיל להאזין לסיגנלי P2P...', { isGuest: keys.isGuest });

    const filters = [
      {
        kinds: [FILE_REQUEST_KIND], // 30078 - כל הסיגנלים
        '#p': [keys.publicKey],
        since: Math.floor(Date.now() / 1000) - 120, // 120 שניות אחורה (הוגדל מ-60)
      }
    ];
    
    // לוג מפורט לדיבוג
    const relays = getP2PRelays();
    log('info', '🔍 [DEBUG] פרטי האזנה לסיגנלים', {
      myPubkey: keys.publicKey.slice(0, 16) + '...',
      relays: relays.join(', '),
      filterKind: FILE_REQUEST_KIND,
      since: filters[0].since,
      isGuest: keys.isGuest
    });

    try {
      const sub = App.pool.subscribeMany(relays, filters, {
        onevent: async (event) => {
          // Required order: signature → recipient → decrypt → schema → dispatch
          if (!verifyIncomingFileSignalEvent(event)) return;
          if (!verifyIncomingFileSignalRecipient(event)) return;
          if (!isPrivateSignalEventFresh(event)) {
            try {
              console.warn(
                '[SO-CALL SECURITY] rejected private 30078 stale/skew event id=' +
                  String(event && event.id ? event.id.slice(0, 8) : ''),
              );
            } catch (_e) {}
            return;
          }
          if (rememberPrivateSignalEventId(event && event.id)) {
            return;
          }
          log('request', `📬 התקבל סיגנל`, {
            kind: event.kind,
            from: event.pubkey.slice(0, 16) + '...',
            eventId: event.id.slice(0, 8) + '...',
            createdAt: new Date(event.created_at * 1000).toLocaleTimeString()
          });

          try {
            const signalSender = String(event.pubkey || '').toLowerCase();
            const signalSelf = String((getEffectiveKeys() && getEffectiveKeys().publicKey) || '').toLowerCase();
            // Messages of guests carry no account; openSignal() accepts only requests about public media files.
            if (signalSender && signalSender !== signalSelf && !getEffectiveKeys().isGuest && !isGuestSignal(event)) {
              const Session = window.SosAccountSession;
              if (!Session || typeof Session.classifyP2pSignalAuthor !== 'function') return;
              const binding = await Session.classifyP2pSignalAuthor(signalSender);
              if (!binding || binding.ok !== true) {
                try { console.warn('[P2P-FILE] SIG_DROPPED reason=' + String((binding && binding.code) || 'UNAUTHORIZED') + ' peer=' + signalSender.slice(0, 8)); } catch (_drop) {}
                return;
              }
            }
            const extracted = await openSignal(event);
            if (!extracted) return;
            const { message } = extracted;
            if (!validatePrivateP2pSignalMessage(message)) {
              try {
                console.warn(
                  '[SO-CALL SECURITY] rejected private 30078 bad schema peer=' +
                    String(event.pubkey || '').slice(0, 8),
                );
              } catch (_e) {}
              return;
            }
            
            log('info', `📨 [DEBUG] סוג סיגנל: ${message.type}`, {
              from: event.pubkey.slice(0, 8),
              hasData: !!message.data,
              encrypted: extracted.encrypted === true,
              legacy: extracted.legacy === true
            });

            if (message.type === 'file-request') {
              await handleFileRequest(event.pubkey, message.data);
            } else if (message.type === 'file-response') {
              await handleFileResponse(event.pubkey, message.data);
            } else if (message.type === 'ice-candidate') {
              await handleIceCandidate(event.pubkey, message.data);
            } else if (message.type === 'file-offer') {
              // חלק P2P File Transfer (p2p-video-sharing.js) – ניתוב file-offer ל-chat-p2p-file.js | HYPER CORE TECH
              log('info', `[P2P-FILE] 📥 התקבל file-offer מ-Nostr subscribe`, {
                from: event.pubkey?.slice?.(0, 12) + '...',
                fileId: message.data?.fileId || message.fileId,
                attachmentType: message.data?.mimeType || message.mimeType || 'unknown',
                size: message.data?.size || message.size,
                encrypted: extracted.encrypted === true
              });
              if (typeof App.handleP2PFileOffer === 'function') {
                await App.handleP2PFileOffer(event.pubkey, message.data || message);
              } else {
                log('warn', '[P2P-FILE] ⚠️ App.handleP2PFileOffer לא זמין');
              }
            } else if (message.type === 'file-resend-request' || message.type === 'file-ready') {
              // חלק P2P File Resend (p2p-video-sharing.js) – ניתוב בקשת resend/ready מ-Nostr subscribe | HYPER CORE TECH
              log('info', `[P2P-FILE] 🔄 התקבל ${message.type} מ-Nostr subscribe`, {
                from: event.pubkey?.slice?.(0, 12) + '...',
                fileId: message.data?.fileId || message.fileId
              });
              if (typeof App.handleFileResendRequest === 'function') {
                await App.handleFileResendRequest(event.pubkey, message.data || message);
              }
            }

          } catch (err) {
            log('error', `❌ כשלון בעיבוד סיגנל: ${err.message}`, { stack: err.stack?.slice(0, 200) });
          }
        },
        oneose: () => {
          log('info', '📭 [DEBUG] סיום קבלת events ישנים (EOSE)');
        }
      });

      App._p2pSignalsSub = sub;
      log('success', '✅ מאזין לסיגנלי P2P', { relays: relays.length });

    } catch (err) {
      log('error', `❌ כשלון בהאזנה לסיגנלים: ${err.message}`);
    }
  }

  async function handleFileResponse(peerPubkey, data) {
    try {
      const { answer, connectionId } = data || {};
      if (!connectionId || !answer) {
        log('error', '❌ תשובה חסרה connectionId או answer');
        return;
      }

      const pc = state.activeConnections.get(connectionId);
      if (!pc) {
        log('error', `❌ לא נמצא חיבור פעיל עבור ${connectionId}`);
        return;
      }

      const pending = state.pendingConnections.get(connectionId);
      if (pending) {
        clearTimeout(pending.timeout);
        state.pendingConnections.delete(connectionId);
      }

      log('peer', `📥 קיבלתי answer מ-peer`, {
        peer: peerPubkey.slice(0, 16) + '...',
        connectionId
      });

      await pc.setRemoteDescription(new RTCSessionDescription(answer));
      log('success', '✅ answer נוסף בהצלחה');

      // חלק WebRTC (p2p-video-sharing.js) – הוספת ICE candidates שנשמרו עד לקבלת answer | HYPER CORE TECH
      const bufferedCandidates = state.pendingIceCandidates.get(connectionId);
      if (Array.isArray(bufferedCandidates) && bufferedCandidates.length) {
        for (const buffered of bufferedCandidates) {
          try {
            await pc.addIceCandidate(buffered);
            log('success', '✅ ICE candidate שנשמר נוסף לאחר קבלת answer');
          } catch (candidateErr) {
            log('error', `❌ כשלון בהוספת ICE candidate מה-buffer: ${candidateErr.message}`);
          }
        }
        state.pendingIceCandidates.delete(connectionId);
      }
    } catch (err) {
      log('error', `❌ כשלון בעיבוד answer: ${err.message}`);
    }
  }

  async function resolveAvailableFile(hash) {
    const raw = String(hash || '').trim();
    if (!raw) return null;
    const keys = [...new Set([raw, raw.toLowerCase()])];
    for (let i = 0; i < keys.length; i++) {
      const existing = state.availableFiles.get(keys[i]);
      if (existing && existing.blob) return existing;
    }
    if (typeof App.getCachedMedia === 'function') {
      try {
        const cached = await App.getCachedMedia(raw);
        if (cached && cached.blob) {
          const data = {
            blob: cached.blob,
            mimeType: cached.mimeType || cached.blob.type,
            size: cached.size || cached.blob.size,
            timestamp: cached.timestamp || Date.now(),
          };
          state.availableFiles.set(raw.toLowerCase(), data);
          return data;
        }
      } catch (_) {}
    }
    for (let i = 0; i < keys.length; i++) {
      const existing = state.availableFiles.get(keys[i]);
      if (existing) return existing;
    }
    return null;
  }

  // חלק P2P (p2p-video-sharing.js) – טיפול בבקשת קובץ
  async function handleFileRequest(peerPubkey, data) {
    const { offer, hash, connectionId } = data;
    if ((App.ChatConsent && App.ChatConsent.isBlocked(peerPubkey)) || isInCall() || notNow()) return;

    log('request', `🔧 מטפל בבקשת קובץ`, {
      peer: peerPubkey.slice(0, 16) + '...',
      hash: hash.slice(0, 16) + '...',
      connectionId
    });

    const fileData = await resolveAvailableFile(hash);
    if (!fileData || !fileData.blob) {
      log('error', `❌ אין לי את הקובץ הזה`, { hash: hash.slice(0, 16) + '...' });
      return;
    }

    log('success', `✅ יש לי את הקובץ! מתחיל שליחה`, {
      size: fileData.size,
      mimeType: fileData.mimeType
    });

    try {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      state.activeConnections.set(connectionId, pc);

      log('peer', `🔗 יצרתי RTCPeerConnection לשליחה`, { connectionId });

      // קבלת data channel מה-peer
      pc.ondatachannel = (event) => {
        const channel = event.channel;
        
        log('peer', `📡 קיבלתי data channel`, { connectionId });

        // One file at a time; a request that comes meanwhile waits for its turn.
        let asked = false;
        let sendingNow = '';
        let sendQueue = Promise.resolve();
        const sendFileToChannel = (request) => {
          const id = request.hash + ':' + (Number.isInteger(request.from) ? request.from : '');
          if (!request.hash || id === sendingNow) return sendQueue;
          sendQueue = sendQueue.then(() => {
            sendingNow = id;
            return sendOneFile(request.hash, request);
          }).catch(() => {}).then(() => { sendingNow = ''; });
          return sendQueue;
        };
        const sendOneFile = async (hash, request) => {
          const fileData = await resolveAvailableFile(hash);
          if (!fileData || !fileData.blob) {
            if (channel && channel.readyState === 'open') {
              try {
                channel.send(JSON.stringify({ type: 'error', message: 'File not available' }));
              } catch (e) {}
            }
            return;
          }

          try {
            // שליחת metadata - עם הרחבה אם המודול זמין
            let metadataMsg = {
              type: 'metadata',
              size: fileData.size,
              mimeType: fileData.mimeType
            };
            
            // חלק P2P Metadata – הרחבת הודעה עם מידע נוסף | HYPER CORE TECH
            if (App.MetadataTransfer && typeof App.MetadataTransfer.extendMetadataMessage === 'function') {
              metadataMsg = App.MetadataTransfer.extendMetadataMessage(metadataMsg, hash, fileData.eventId);
            }
            
            const piece = pieceOf(request, fileData.blob);
            if (piece) Object.assign(metadataMsg, { from: piece.from, to: piece.to });
            channel.send(JSON.stringify(metadataMsg));

            log('upload', `📊 שלחתי metadata`, {
              size: fileData.size,
              mimeType: fileData.mimeType,
              extended: !!metadataMsg.postMetadata
            });

            // שליחת הקובץ ב-chunks
            const blob = piece ? piece.blob : fileData.blob;
            let offset = 0;
            let chunkNum = 0;
            const totalChunks = Math.ceil(blob.size / CHUNK_SIZE);

            const sizeMB = (blob.size / 1024 / 1024).toFixed(1);
            let lastLoggedPercent = -1;
            let uploadStartTime = Date.now();
            let lastSpeedCheck = uploadStartTime;
            let lastBytesSent = 0;
            
            // עדכון state להעלאה פעילה
            state.activeUploadCount++;
            state.activeUpload = {
              hash: hash,
              startTime: uploadStartTime,
              bytesSent: 0,
              totalSize: blob.size,
              speed: 0,
            };
            
            console.log(`%c📤 שליחת קובץ: ${sizeMB}MB`, 'color: #4CAF50; font-weight: bold');

            while (offset < blob.size) {
              const chunk = blob.slice(offset, offset + CHUNK_SIZE);
              const arrayBuffer = await chunk.arrayBuffer();
              
              // המתנה אם ה-buffer מלא
              while (channel.readyState === 'open' && channel.bufferedAmount > SEND_LOW * 2) {
                await channelDrained(channel, SEND_LOW);
              }
              if (isInCall()) throw new Error('busy');

              channel.send(arrayBuffer);
              chunkNum++;
              offset += CHUNK_SIZE;

              // עדכון מהירות כל 500ms
              const now = Date.now();
              if (now - lastSpeedCheck > 500) {
                const timeDiff = (now - lastSpeedCheck) / 1000;
                const bytesDiff = offset - lastBytesSent;
                state.activeUpload = {
                  ...state.activeUpload,
                  bytesSent: offset,
                  speed: bytesDiff / timeDiff,
                };
                lastSpeedCheck = now;
                lastBytesSent = offset;
              }

              // מד התקדמות - רק כל 10%
              const percent = Math.round((offset / blob.size) * 100);
              if (percent % 10 === 0 && percent !== lastLoggedPercent) {
                lastLoggedPercent = percent;
                const filled = Math.round(percent / 5);
                const bar = '█'.repeat(filled) + '░'.repeat(20 - filled);
                console.log(`%c📤 [${bar}] ${percent}%`, 'color: #2196F3');
              }
            }

            // שליחת הודעת סיום
            channel.send(JSON.stringify({
              type: 'complete',
              mimeType: fileData.mimeType
            }));
            while (channel.readyState === 'open' && channel.bufferedAmount > 0) {
              await channelDrained(channel, 0);
            }

            log('success', `✅ סיימתי לשלוח את כל הקובץ!`, {
              chunks: chunkNum,
              totalSize: blob.size
            });
            
            // עדכון סטטיסטיקות העלאות
            p2pStats.shares.total++;
            p2pStats.shares.success++;
            recordPeerSend(hash);
            
            // אישור שהקובץ הועבר למשתמש אחר - מכבה את המנורה המהבהבת
            confirmUpload(hash);
            
            // ניקוי state העלאה
            state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
            if (state.activeUploadCount === 0) state.activeUpload = null;

          } catch (err) {
            log('error', `❌ שגיאה בשליחת קובץ: ${err.message}`);
            p2pStats.shares.total++;
            p2pStats.shares.failed++;
            state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
            if (state.activeUploadCount === 0) state.activeUpload = null;
            if (channel && channel.readyState === 'open') {
              try {
                channel.send(JSON.stringify({
                  type: 'error',
                  message: err.message
                }));
              } catch (e) {}
            }
          }
        };

        channel.onopen = async () => {
          log('success', `✅ data channel נפתח - מתחיל שליחה!`);
          // The request that follows says which part is wanted.
          await sleep(1500);
          if (!asked) await sendFileToChannel({ hash });
        };

        channel.onerror = (err) => {
          // שגיאה זו נורמלית כשה-peer סוגר את החיבור אחרי קבלת הקובץ
          // לא מדפיסים כשגיאה כי זה מבלבל
        };

        channel.onmessage = async (event) => {
          try {
            if (typeof event.data === 'string') {
              const msg = JSON.parse(event.data);

              // חלק ניתוב file-transfer (p2p-video-sharing.js) — הודעות file-transfer מנותבות ל-chat-p2p-file.js | HYPER CORE TECH
              const fileTypes = ['file-offer','chunk-meta','file-complete-ack','ack','chunk-ack','file-resend-request','file-ready','file-resend-failed'];
              if (msg.type && fileTypes.includes(msg.type)) {
                if (typeof App.handleP2PFileMessage === 'function') {
                  App.handleP2PFileMessage(peerPubkey, event.data, event.currentTarget);
                }
                return;
              }

              if (msg.type === 'request' && msg.hash) {
                log('request', `📥 peer ביקש את הקובץ`, { hash: msg.hash.slice(0, 16) + '...' });
                asked = true;
                await sendFileToChannel(msg);
                return;
              }

              if (App.EventSync && typeof App.EventSync.handleIncomingMessage === 'function') {
                const handled = await App.EventSync.handleIncomingMessage(msg, peerPubkey, channel);
                if (handled) return;
              }

              if (App.PeerExchange && typeof App.PeerExchange.handleIncomingMessage === 'function') {
                const handled = App.PeerExchange.handleIncomingMessage(msg, peerPubkey, channel);
                if (handled) return;
              }
            } else {
              // חלק ניתוב binary (p2p-video-sharing.js) — binary data מנותב ל-chat-p2p-file.js | HYPER CORE TECH
              if (typeof App.handleP2PFileMessage === 'function') {
                App.handleP2PFileMessage(peerPubkey, event.data, event.currentTarget);
              }
            }
          } catch (err) {
            // לא JSON ולא binary מוכר
          }
        };
      };

      // ICE candidates
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          log('peer', `🧊 ICE candidate חדש (שליחה)`, {
            type: event.candidate.type
          });
          sendSignal(peerPubkey, 'ice-candidate', {
            candidate: event.candidate,
            hash,
            connectionId
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        log('peer', `🔄 ICE connection state (שליחה): ${pc.iceConnectionState}`);
      };

      // קבלת ה-offer ויצירת answer
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      log('peer', `📤 שולח answer ל-peer`, { peer: peerPubkey.slice(0, 16) + '...' });

      // שליחת answer
      await sendSignal(peerPubkey, 'file-response', {
        answer: answer,
        hash,
        connectionId
      });

      log('success', `✅ answer נשלח בהצלחה`);

    } catch (err) {
      log('error', `❌ כשלון בטיפול בבקשה: ${err.message}`);
    }
  }

  // חלק P2P (p2p-video-sharing.js) – טיפול ב-ICE candidate
  async function handleIceCandidate(peerPubkey, data) {
    const { candidate, connectionId } = data;
    
    log('peer', `🧊 קיבלתי ICE candidate`, {
      peer: peerPubkey.slice(0, 16) + '...',
      connectionId
    });

    const pc = state.activeConnections.get(connectionId);
    if (!pc || !candidate) {
      log('info', 'ℹ️ אין חיבור פעיל עבור ה-candidate – מתעלם');
      return;
    }

    if (pc.connectionState === 'closed' || pc.iceConnectionState === 'closed') {
      log('info', 'ℹ️ החיבור כבר נסגר – מתעלם מה-candidate', { connectionId });
      return;
    }

    const rtcCandidate = new RTCIceCandidate(candidate);

    if (!pc.currentRemoteDescription) {
      const queue = state.pendingIceCandidates.get(connectionId) || [];
      queue.push(rtcCandidate);
      state.pendingIceCandidates.set(connectionId, queue);
      log('info', '🧊 ICE candidate נשמר בהמתנה עד לקבלת answer', {
        bufferedCount: queue.length,
        connectionId
      });
      return;
    }

    try {
      await pc.addIceCandidate(rtcCandidate);
      log('success', `✅ ICE candidate נוסף בהצלחה`);
    } catch (err) {
      log('error', `❌ כשלון בהוספת ICE candidate: ${err.message}`);
    }
  }

  // חלק P2P (p2p-video-sharing.js) – הורדת וידאו עם fallback ואסטרטגיית Network Tiers | HYPER CORE TECH
  /** Only from other users: the file, or null when nobody connected has it. The caller goes to the server. */
  const PIECE_BYTES = 1024 * 1024;
  const wholeOnly = new Set();   // files whose pieces did not make the right file; taken from one user at a time

  /**
   * One file from several users at the same time, a megabyte from each; whoever is faster sends more.
   * The others join when the first one answers that he can send pieces. Returns { file, by: Map(user → bytes) } or null.
   */
  async function takePieces(peers, key, mimeType) {
    const queue = [0];
    const done = new Map();
    const running = new Map();   // piece -> how many users are sending it
    const by = new Map();
    const first = { from: 0, to: PIECE_BYTES };
    let size = 0;
    let type = '';
    let whole = null;
    let stopped = false;
    const count = () => Math.ceil(size / PIECE_BYTES);
    const complete = () => !!whole || (size > 0 && done.size === count());
    received.delete(key);

    const worker = async (peer) => {
      reservePeerInflight(peer);
      try {
        while (!stopped && !complete()) {
          let i = queue.shift();
          // Nothing is left to start: a piece that a slower user is still sending is taken too.
          if (i === undefined) i = Array.from(running.keys()).find((n) => running.get(n) < 2 && !done.has(n));
          if (i === undefined) {
            if (!running.size) return;
            await sleep(60);
            continue;
          }
          const part = i === 0 ? first : { from: i * PIECE_BYTES, to: (i + 1) * PIECE_BYTES };
          running.set(i, (running.get(i) || 0) + 1);
          try {
            const { blob, mimeType: sentType } = await awaitPeerDownload(peer, key, INITIAL_LOAD_TIMEOUT, part, () => stopped || complete() || done.has(i));
            const meta = part.meta || {};
            type = type || sentType || '';
            if (!Number.isInteger(meta.from)) {
              whole = { blob, peer }; // a site that was not updated sends the whole file
            } else {
              if (!size) {
                if (!(meta.size > 0) || meta.size > 1024 * 1024 * 1024) throw new Error('bad size');
                size = meta.size;
                for (let n = 1; n < count(); n += 1) queue.push(n);
              }
              if (meta.size !== size || meta.from !== part.from || blob.size !== Math.min(PIECE_BYTES, size - part.from)) throw new Error('bad piece');
              if (!done.has(i)) {
                done.set(i, blob);
                by.set(peer, (by.get(peer) || 0) + blob.size);
              }
            }
          } catch (err) {
            if (!done.has(i) && !queue.includes(i)) queue.unshift(i);
            if (/not needed/.test(err.message)) return;
            if (/timeout/i.test(err.message) && !received.get(key)) gone.set(peer, Date.now() / 1000);
            log('info', 'הורדה ממשתמש לא הצליחה', { peer: peer.slice(0, 8), error: err.message });
            return;
          } finally {
            const left = running.get(i) - 1;
            if (left > 0) running.set(i, left);
            else running.delete(i);
          }
        }
      } finally {
        releasePeerInflight(peer);
      }
    };

    const workers = [];
    for (const peer of peers) {
      if (complete()) break;
      let working = true;
      workers.push(worker(peer).finally(() => { working = false; }));
      // The next user joins when the first sends pieces of a larger file, or when nothing arrives within a second.
      for (let ms = 0; working && !complete(); ms += 50) {
        await sleep(50);
        const meta = first.meta;
        if (size > PIECE_BYTES || (meta && Number.isInteger(meta.from) && meta.size > PIECE_BYTES)) break;
        if (ms >= 1000 && !received.get(key)) break;
      }
    }
    const all = Promise.all(workers);
    let ended = false;
    all.then(() => { ended = true; });
    while (!ended && !complete()) await sleep(30);
    stopped = true;
    if (!complete()) return null;
    if (whole) by.clear();
    if (whole) by.set(whole.peer, whole.blob.size);
    const file = new Blob(whole ? [whole.blob] : Array.from({ length: count() }, (_, n) => done.get(n)), { type: type || mimeType });
    if (await matchesHash(file, key)) return { file, by };
    if (by.size === 1) wrongFiles.add(String(Array.from(by.keys())[0]).toLowerCase() + ':' + key);
    else wholeOnly.add(key);
    log('warn', 'קובץ שהתקבל לא תואם למקור ונזרק', { hash: key.slice(0, 12), from: by.size });
    return null;
  }

  function downloadFromUsers(hash, mimeType, url = '') {
    const key = String(hash || '').trim().toLowerCase();
    if (!isFileHash(key) || (getEffectiveKeys().isGuest && !guestCanTransfer()) || shouldDeferFeedMedia()) return Promise.resolve(null);
    return runExclusiveDownload('users:' + key, async () => {
      const keep = async (file, by) => {
        if (typeof App.cacheMedia === 'function') await App.cacheMedia(url, key, file, file.type || mimeType, { pinned: true });
        await registerFileAvailability(key, file, file.type || mimeType);
        recordP2PDownload('p2p', key);
        by.forEach((bytes, peer) => recordPeerDownloadUsage(peer, bytes));
        return file;
      };
      const peers = rankPeersForFairDownload(await findPeersWithFile(key).catch(() => [])).slice(0, 3);
      if (peers.length > 1 && !wholeOnly.has(key)) {
        const together = await takePieces(peers, key, mimeType);
        if (together) return keep(together.file, together.by);
        if (!wholeOnly.has(key)) return null;
      }
      const take = async (peer) => {
        reservePeerInflight(peer);
        try {
          const { blob, mimeType: type } = await awaitPeerDownload(peer, key, INITIAL_LOAD_TIMEOUT);
          const file = blob.type ? blob : new Blob([blob], { type: type || mimeType });
          provenBlobs.set(file, key);
          return { file, peer };
        } catch (err) {
          if (/timeout/i.test(err.message) && !received.get(key)) gone.set(peer, Date.now() / 1000);
          log('info', 'הורדה ממשתמש לא הצליחה', { peer: peer.slice(0, 8), error: err.message });
          throw err;
        } finally {
          releasePeerInflight(peer);
        }
      };
      // The next user is asked when nothing arrives from the first within a second.
      const tries = [];
      let won = null;
      for (const peer of peers) {
        const attempt = take(peer);
        attempt.then((r) => { won = won || r; }, () => {});
        tries.push(attempt);
        for (let ms = 0; ms < 1000 && !won && !received.get(key); ms += 50) await sleep(50);
        if (received.get(key) || won) break;
      }
      won = won || await Promise.any(tries).catch(() => null);
      if (won) {
        return keep(won.file, new Map([[won.peer, won.file.size]]));
      }
      return null;
    });
  }

  async function downloadVideoWithP2P(url, hash, mimeType = 'video/webm', options = {}) {
    const queueKey = hash || url;
    return runExclusiveDownload(queueKey, async () => {
      let releaseSlot;
      // חלק איזון עומסים (p2p-video-sharing.js) – הקצאת משבצת רק כשעוברים לרשת | HYPER CORE TECH
      const ensureSlot = async () => {
        if (!releaseSlot) {
          releaseSlot = await acquireDownloadSlot(hash || url);
        }
        return releaseSlot;
      };

      // קודם קאש מקומי — בלי updateNetworkTier (חוסך שניות בפתיחה) | HYPER CORE TECH
      if (hash && typeof App.getCachedMedia === 'function') {
        try {
          const cached = await App.getCachedMedia(hash);
          if (cached && cached.blob) {
            recordP2PDownload('cache', hash);
            log('success', `מ-Cache (fast-path)`, { hash: hash.slice(0,12), size: Math.round(cached.blob.size/1024)+'KB' });
            scheduleBackgroundRegistration(hash, cached.blob, cached.mimeType || mimeType);
            resetConsecutiveFailures();
            return { blob: cached.blob, source: 'cache' };
          }
        } catch (_) {}
      }

      if (shouldDeferFeedMedia()) {
        throw new Error('chat-priority');
      }

      // חלק Network Tiers (p2p-video-sharing.js) – קבלת מצב רשת ואינדקס פוסט | HYPER CORE TECH
      const postIndex = typeof options.postIndex === 'number' ? options.postIndex : 0;
      const { tier } = await updateNetworkTier();
      const keys = getEffectiveKeys();
      const isGuest = keys.isGuest;
      
      // first-paint בלבד מ-Blossom; השאר P2P קודם | HYPER CORE TECH
      const forceBlossom = (isGuest && !guestCanTransfer()) || shouldUseBlossom(postIndex, tier);

      log('download', `🎬 מתחיל הורדת וידאו`, {
        url: url.slice(0, 50) + '...',
        hash: hash ? hash.slice(0, 16) + '...' : 'אין hash',
        tier,
        postIndex,
        forceBlossom,
        isGuest
      });

      try {
        // אם אין hash - הורדה רגילה
        if (!hash) {
          await ensureSlot();
          log('info', `ℹ️ אין hash - הורדה רגילה מהלינק`);
          try {
            const blob = await fetchBlossomBlob(url, mimeType);
            log('success', `✅ הורדה מהלינק הצליחה`, { size: blob.size });
            markFeedProgress();
            recordP2PDownload('blossom');
            return { blob, source: 'url' };
          } catch (err) {
            log('error', `❌ הורדה מהלינק נכשלה: ${err.message}`);
            throw err;
          }
        }

        // בדיקת cache מקומי (גיבוי אם fast-path פספס)
        if (typeof App.getCachedMedia === 'function') {
          const cached = await App.getCachedMedia(hash);
          if (cached && cached.blob) {
            recordP2PDownload('cache', hash);
            log('success', `מ-Cache`, { hash: hash.slice(0,12), size: Math.round(cached.blob.size/1024)+'KB' });
            scheduleBackgroundRegistration(hash, cached.blob, cached.mimeType || mimeType);
            resetConsecutiveFailures();
            markFeedProgress();
            return { blob: cached.blob, source: 'cache' };
          }
        }

        await ensureSlot();

        const cacheAndReturn = async (blob, source, peer = null) => {
          if (typeof App.cacheMedia === 'function') {
            await App.cacheMedia(url, hash, blob, blob.type || mimeType, { pinned: true });
          }
          if (source === 'blossom' || source === 'blossom-fallback' || source === 'url' || source === 'blossom-watch') {
            scheduleBackgroundRegistration(hash, blob, mimeType);
            try { await registerFileAvailability(hash, blob, mimeType); } catch (_) {}
          } else {
            await registerFileAvailability(hash, blob, mimeType);
          }
          markFeedProgress();
          resetConsecutiveFailures();
          return { blob, source, peer, tier };
        };

        // חלק Network Tiers - first-paint / BOOTSTRAP בלבד מ-Blossom | HYPER CORE TECH
        if (forceBlossom) {
          const blossomCtl = new AbortController();
          liveFeedAborts.add(blossomCtl);
          try {
            if (shouldDeferFeedMedia()) throw new Error('chat-priority');
            const blob = await fetchBlossomBlob(url, mimeType, blossomCtl.signal);
            recordP2PDownload('blossom', hash);
            log('success', `מ-Blossom [${tier}]`, { post: postIndex + 1, size: Math.round(blob.size / 1024) + 'KB' });
            return await cacheAndReturn(blob, 'blossom');
          } catch (blossomErr) {
            if (/chat-priority/i.test(String(blossomErr?.message || ''))) throw blossomErr;
            log('info', `Blossom נכשל, מנסה P2P`, { error: blossomErr.message });
            const fallbackPeers = await findPeersWithFile(hash);
            if (fallbackPeers && fallbackPeers.length > 0) {
              for (const peer of rankPeersForFairDownload(fallbackPeers).slice(0, MAX_PARALLEL_PEERS_PER_FILE)) {
                try {
                  reservePeerInflight(peer);
                  const result = await awaitPeerDownload(peer, hash, INITIAL_LOAD_TIMEOUT);
                  releasePeerInflight(peer);
                  recordP2PDownload('p2p', hash);
                  recordPeerDownloadUsage(peer, result.blob?.size || 0);
                  log('success', `מ-P2P (fallback מ-Blossom)`, { peer: peer.slice(0, 8), size: Math.round(result.blob.size / 1024) + 'KB' });
                  return await cacheAndReturn(result.blob, 'p2p-fallback', peer);
                } catch (_) {
                  releasePeerInflight(peer);
                }
              }
            }
            p2pStats.downloads.failed++;
            log('error', `Blossom ו-P2P נכשלו`, { error: blossomErr.message });
            throw blossomErr;
          } finally {
            liveFeedAborts.delete(blossomCtl);
          }
        }

        // P2P קודם — עד 2 peers במקביל; Blossom משגיח ברקע אם איטי | HYPER CORE TECH
        const peerSearchTimeout = isGuest ? GUEST_MAX_PEER_SEARCH_TIME : 4000;
        const maxPeersToTry = Math.min(
          isGuest ? GUEST_MAX_PEERS_TO_TRY : MAX_PEER_ATTEMPTS_PER_FILE,
          MAX_PARALLEL_PEERS_PER_FILE
        );
        const p2pTimeout = isGuest ? GUEST_P2P_TIMEOUT : INITIAL_LOAD_TIMEOUT;

        let rawPeers = [];
        try {
          rawPeers = await Promise.race([
            findPeersWithFile(hash),
            sleep(peerSearchTimeout).then(() => [])
          ]);
        } catch (_) {
          rawPeers = [];
        }
        const peers = Array.isArray(rawPeers) ? [...rawPeers] : [];

        state.activeDownload = {
          hash,
          peers: peers.length,
          startTime: Date.now(),
          bytesReceived: 0,
          totalSize: 0,
          speed: 0,
          percent: 0,
          source: peers.length > 0 ? 'sos' : 'blossom',
        };

        if (peers.length === 0) {
          const zeroPeerAbort = new AbortController();
          liveFeedAborts.add(zeroPeerAbort);
          try {
            if (shouldDeferFeedMedia()) throw new Error('chat-priority');
            const blob = await fetchBlossomBlob(url, mimeType, zeroPeerAbort.signal);
            recordP2PDownload('blossom', hash);
            log('success', `מ-URL (0 peers)`, { size: Math.round(blob.size / 1024) + 'KB' });
            return await cacheAndReturn(blob, 'url');
          } catch (err) {
            p2pStats.downloads.failed++;
            throw err;
          } finally {
            liveFeedAborts.delete(zeroPeerAbort);
          }
        }

        const sortedPeers = rankPeersForFairDownload(prioritizeConnectedPeers(peers));
        const blossomAbort = new AbortController();
        liveFeedAborts.add(blossomAbort);
        let settled = false;

        const outcome = await new Promise((resolve, reject) => {
          let pendingP2P = 0;
          let blossomStarted = false;
          let blossomFailed = false;
          let p2pFailed = 0;
          let p2pAttempted = 0;

          const finishOk = (value) => {
            if (settled) return;
            settled = true;
            try { blossomAbort.abort(); } catch (_) {}
            resolve(value);
          };
          const maybeFailAll = () => {
            if (settled) return;
            if (pendingP2P > 0) return;
            if (blossomStarted && !blossomFailed) return;
            if (p2pFailed >= p2pAttempted && (blossomFailed || !blossomStarted)) {
              if (!blossomStarted) {
                startBlossom('last-resort');
                return;
              }
              settled = true;
              reject(new Error('All download sources failed'));
            }
          };

          const startPeer = (peer) => {
            if (!peer || settled) return;
            if (shouldDeferFeedMedia(peer)) {
              p2pFailed += 1;
              return;
            }
            p2pAttempted += 1;
            pendingP2P += 1;
            reservePeerInflight(peer);
            const transport = isPeerMediaConnected(peer) ? FEED_PATH.CHAT_DC : FEED_PATH.WEBRTC_NEW;
            try {
              console.log('[P2P-SELECT]', {
                hash: String(hash || '').slice(0, 12),
                activePeers: state.lastPeerCount,
                peersWithFile: peers.length,
                connectedCandidates: peers.filter((p) => isPeerMediaConnected(p)).length,
                selected: String(peer || '').slice(0, 8),
                transport,
              });
            } catch (_) {}
            log('info', `[feed-session] peer download START`, { peer: String(peer).slice(0, 8), hash: String(hash).slice(0, 12), transport });
            awaitPeerDownload(peer, hash, p2pTimeout)
              .then((result) => {
                pendingP2P -= 1;
                releasePeerInflight(peer);
                if (settled) return;
                finishOk({ type: 'p2p', result, peer });
              })
              .catch((err) => {
                pendingP2P -= 1;
                releasePeerInflight(peer);
                p2pFailed += 1;
                log('info', `[feed-session] peer download FAIL`, {
                  peer: peer.slice(0, 8),
                  error: err?.message || String(err),
                });
                if (!settled) {
                  startBlossom('peer-failed');
                  maybeFailAll();
                }
              });
          };

          const startBlossom = (reason) => {
            if (blossomStarted || settled) return;
            blossomStarted = true;
            state.pipelineWantMore = true;
            log('info', `[feed-session] Blossom watch START`, { reason, hash: hash.slice(0, 12) });
            fetchBlossomBlob(url, mimeType, blossomAbort.signal)
              .then((blob) => {
                if (settled) return;
                finishOk({ type: 'blossom', blob, source: reason === 'last-resort' ? 'blossom-fallback' : 'blossom-watch' });
              })
              .catch((err) => {
                blossomFailed = true;
                log('info', `[feed-session] Blossom watch FAIL`, { error: err?.message || String(err) });
                maybeFailAll();
              });
          };

          // peer ראשון מיד
          startPeer(sortedPeers[0]);

          // אחרי חלון מדידה: peer שני + Blossom אם איטי / אין בתים | HYPER CORE TECH
          setTimeout(() => {
            if (settled) return;
            const bytes = getDownloadProgressBytes(hash);
            const slow = refreshPipelineHint() || bytes <= 0;
            if (slow) {
              if (sortedPeers[1] && maxPeersToTry >= 2) startPeer(sortedPeers[1]);
              startBlossom(bytes <= 0 ? 'no-progress' : 'slow-p2p');
            }
          }, SLOW_PROBE_MS);

          // משגיח נוסף: אם אחרי timeout בסיסי עדיין אין סיום — Blossom | HYPER CORE TECH
          setTimeout(() => {
            if (settled) return;
            startBlossom('stall-watch');
          }, Math.max(p2pTimeout, SLOW_PROBE_MS + 2000));
        });
        liveFeedAborts.delete(blossomAbort);

        if (outcome?.type === 'p2p') {
          recordP2PDownload('p2p', hash);
          recordPeerDownloadUsage(outcome.peer, outcome.result.blob?.size || 0);
          log('success', `מ-P2P`, {
            peer: String(outcome.peer).slice(0, 8),
            size: Math.round(outcome.result.blob.size / 1024) + 'KB',
            isGuest,
            sources: sortedPeers.length,
          });
          return await cacheAndReturn(outcome.result.blob, 'p2p', outcome.peer);
        }

        if (outcome?.blob) {
          recordP2PDownload('blossom', hash);
          log('success', `Blossom watch/fallback`, {
            source: outcome.source,
            size: Math.round(outcome.blob.size / 1024) + 'KB',
          });
          return await cacheAndReturn(outcome.blob, outcome.source || 'blossom-fallback');
        }

        p2pStats.downloads.failed++;
        throw new Error('All download sources failed');
      } finally {
        // ניקוי state הורדה
        state.activeDownload = null;
        if (typeof releaseSlot === 'function') {
          releaseSlot();
        }
      }
    });
  }

  // פונקציית דיבוג - בדיקה אם הריליי שומר events מסוג 30078 (NIP-78)
  async function debugCheckRelayEvents() {
    const relays = getP2PRelays();
    log('info', `🔬 בדיקת דיבוג - מחפש כל events מסוג ${FILE_AVAILABILITY_KIND} בריליים`, { relays });
    
    return new Promise((resolve) => {
      const allEvents = [];
      const sinceTimestamp = Math.floor(Date.now() / 1000) - LIST_VALID_SEC;
      
      const filters = [{
        kinds: [FILE_AVAILABILITY_KIND],
        '#t': ['p2p-file'], // רק events של רישום קבצים
        since: sinceTimestamp,
        limit: 50
      }];
      
      log('info', `🔬 פילטר דיבוג (בלי hash):`, { filters: JSON.stringify(filters) });
      
      let finished = false;
      let sub = null;
      const timeout = setTimeout(() => {
        if (!finished) {
          finished = true;
          try { if (sub && typeof sub.close === 'function') sub.close(); } catch (_close) {}
          log('info', `🔬 timeout דיבוג - נמצאו ${allEvents.length} events`, { 
            events: allEvents.map(e => ({
              id: e.id?.slice(0, 16),
              pubkey: e.pubkey?.slice(0, 16),
              hash: e.tags?.find(t => t[0] === 'x')?.[1]?.slice(0, 16),
              created: new Date(e.created_at * 1000).toLocaleString('he-IL')
            }))
          });
          resolve(allEvents);
        }
      }, 10000);
      
      try {
        sub = App.pool.subscribeMany(relays, filters, {
          onevent: (event) => {
            allEvents.push(event);
            const hashTag = event.tags?.find(t => t[0] === 'x');
            log('info', `🔬 נמצא event:`, {
              id: event.id?.slice(0, 16),
              pubkey: event.pubkey?.slice(0, 16),
              hash: hashTag?.[1]?.slice(0, 16),
              created: new Date(event.created_at * 1000).toLocaleString('he-IL'),
              isMe: event.pubkey === App.publicKey
            });
          },
          oneose: () => {
            if (!finished) {
              finished = true;
              clearTimeout(timeout);
              log('info', `🔬 סיום דיבוג (EOSE) - נמצאו ${allEvents.length} events כולל`, {
                total: allEvents.length,
                myEvents: allEvents.filter(e => e.pubkey === App.publicKey).length,
                otherEvents: allEvents.filter(e => e.pubkey !== App.publicKey).length,
                uniquePubkeys: [...new Set(allEvents.map(e => e.pubkey))].map(p => p?.slice(0, 16))
              });
              if (sub && typeof sub.close === 'function') {
                sub.close();
              }
              resolve(allEvents);
            }
          }
        });
      } catch (err) {
        log('error', `🔬 שגיאת דיבוג: ${err.message}`);
        try { if (sub && typeof sub.close === 'function') sub.close(); } catch (_close) {}
        resolve([]);
      }
    });
  }

  // פונקציה לפרסום מחדש של כל הקבצים הזמינים (לדיבוג)
  async function republishAllFiles() {
    const files = state.availableFiles;
    log('info', `🔄 מפרסם מחדש ${files.size} קבצים...`);
    
    try { window.localStorage.removeItem(LIST_KEY); } catch (_) {}
    
    for (const [hash, fileData] of files) {
      await registerFileAvailability(hash, fileData.blob, fileData.mimeType);
      await new Promise(r => setTimeout(r, 500)); // המתנה קצרה בין פרסומים
    }
    
    log('success', `✅ פורסמו מחדש ${files.size} קבצים`);
    return files.size;
  }

  // חלק P2P (p2p-video-sharing.js) – טעינת קבצים זמינים מ-IndexedDB בעת אתחול
  async function loadAvailableFilesFromCache() {
    try {
      if (typeof App.whenMediaCacheReady === 'function') {
        try { await App.whenMediaCacheReady(); } catch (_) {}
      }
      let entries = [];
      if (typeof App.listCachedMediaMeta === 'function') {
        entries = await App.listCachedMediaMeta();
      } else {
        const DB_NAME = 'SOS2MediaCache';
        const STORE_NAME = 'media';
        entries = await new Promise((resolve) => {
          const request = indexedDB.open(DB_NAME, 1);
          request.onerror = () => resolve([]);
          request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              resolve([]);
              return;
            }
            const transaction = db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const getAllRequest = store.getAll();
            getAllRequest.onsuccess = () => resolve(getAllRequest.result || []);
            getAllRequest.onerror = () => resolve([]);
          };
        });
      }

      let loadedCount = 0;
      (entries || []).forEach((entry) => {
        const hash = String(entry.hash || '').toLowerCase();
        if (!hash) return;
        const existing = state.availableFiles.get(hash);
        state.availableFiles.set(hash, {
          blob: existing?.blob || null,
          mimeType: entry.mimeType || existing?.mimeType || 'video/mp4',
          size: entry.size || existing?.size || 0,
          timestamp: entry.timestamp || Date.now(),
        });
        loadedCount++;
      });

      log('success', `✅ נרשמו ${loadedCount} קבצים מהקאש לשיתוף`, {
        total: (entries || []).length,
      });
      return loadedCount;
    } catch (err) {
      log('error', `❌ שגיאה בטעינת קבצים מ-IndexedDB: ${err.message}`);
      return 0;
    }
  }

  // חלק העלאות ממתינות (p2p-video-sharing.js) – מנורה מהבהבת עד שמישהו הוריד | HYPER CORE TECH
  function markUploadPending(hash) {
    state.pendingUploads.set(hash, { timestamp: Date.now(), confirmed: false });
    notifyUploadListeners();
  }
  
  function confirmUpload(hash) {
    const pending = state.pendingUploads.get(hash);
    if (pending && !pending.confirmed) {
      pending.confirmed = true;
      log('success', `🎉 הקובץ הועבר למשתמש אחר!`, { hash: hash.slice(0, 12) });
      notifyUploadListeners();
      // הסרה אחרי 3 שניות
      setTimeout(() => {
        state.pendingUploads.delete(hash);
        notifyUploadListeners();
      }, 3000);
    }
  }
  
  function notifyUploadListeners() {
    state.uploadListeners.forEach(callback => {
      try { callback(getPendingUploadsStatus()); } catch (e) {}
    });
  }
  
  function getPendingUploadsStatus() {
    const pending = [];
    const confirmed = [];
    state.pendingUploads.forEach((data, hash) => {
      if (data.confirmed) {
        confirmed.push(hash);
      } else {
        pending.push(hash);
      }
    });
    return { pending, confirmed, hasPending: pending.length > 0 };
  }
  
  function onUploadStatusChange(callback) {
    state.uploadListeners.add(callback);
    return () => state.uploadListeners.delete(callback);
  }

  // חלק סטטיסטיקות (p2p-video-sharing.js) – API לקבלת סטטיסטיקות P2P לממשק | HYPER CORE TECH
  function getP2PStats() {
    return {
      downloads: { ...p2pStats.downloads },
      downloadSeen: {
        cache: Array.from(downloadSeen.cache),
        blossom: Array.from(downloadSeen.blossom),
        p2p: Array.from(downloadSeen.p2p),
        torrent: Array.from(downloadSeen.torrent),
      },
      shares: { ...p2pStats.shares },
      sentToPeers: p2pStats.shares.sentToPeers || 0,
      peerCount: state.lastPeerCount,
      tier: state.networkTier,
      networkTier: state.networkTier,
      activeTransfers: state.activeUploadCount,
      activeUploadCount: state.activeUploadCount,
      activeDownload: state.activeDownload ? { ...state.activeDownload } : null,
      activeUpload: state.activeUpload ? { ...state.activeUpload } : null,
      shareQueueLength: shareQueue.length,
      availableFiles: state.availableFiles.size,
      isLeader: state.isLeader,
      isGuest: isGuestMode(),
    };
  }

  function recordPeerSend(hash) {
    p2pStats.shares.sentToPeers = (p2pStats.shares.sentToPeers || 0) + 1;
    try {
      if (typeof window.syncP2PStatsUI === 'function') window.syncP2PStatsUI();
    } catch (_) {}
  }

  // רישום הורדה לפי מקור; hash מונע כפילות לאותו סרטון. קאש לא דורס Blossom/SOS/טורנט | HYPER CORE TECH
  function recordP2PDownload(source, hash) {
    const src = String(source || '').toLowerCase();
    let bucket = '';
    if (src === 'cache') bucket = 'cache';
    else if (src === 'blossom' || src === 'url' || src === 'primary' || src === 'mirror' || src === 'network' || src === 'blossom-watch' || src === 'blossom-fallback') bucket = 'blossom';
    else if (src === 'torrent' || src === 'webtorrent') bucket = 'torrent';
    else if (src === 'p2p' || src === 'p2p-fallback' || src === 'chat-dc' || src === 'sos') bucket = 'p2p';
    else if (src === 'failed') {
      p2pStats.downloads.failed++;
      return true;
    } else {
      return false;
    }
    const key = hash ? String(hash).toLowerCase() : '';
    if (bucket === 'cache' && key) {
      if (downloadSeen.blossom.has(key) || downloadSeen.p2p.has(key) || downloadSeen.torrent.has(key)) {
        return false;
      }
    }
    if (key && downloadSeen[bucket] && downloadSeen[bucket].has(key)) return false;
    if (key && downloadSeen[bucket]) downloadSeen[bucket].add(key);
    p2pStats.downloads.total++;
    if (bucket === 'cache') p2pStats.downloads.fromCache++;
    else if (bucket === 'blossom') p2pStats.downloads.fromBlossom++;
    else if (bucket === 'torrent') p2pStats.downloads.fromTorrent++;
    else p2pStats.downloads.fromP2P++;
    try {
      if (typeof window.syncP2PStatsUI === 'function') window.syncP2PStatsUI();
    } catch (_) {}
    return true;
  }

  // חשיפה ל-App
  Object.assign(App, {
    registerFileAvailability,
    findPeersWithFile,
    downloadFromPeer, // חשיפה לדיבוג
    downloadVideoWithP2P,
    downloadFromUsers,
    receivedFromUsers: (hash) => received.get(String(hash || '').toLowerCase()) || 0,
    republishAllFiles, // פרסום מחדש של כל הקבצים
    p2pGetAvailableFiles: () => state.availableFiles,
    p2pGetActiveConnections: () => state.activeConnections,
    p2pDebugCheckRelay: debugCheckRelayEvents,
    p2pReloadAvailableFiles: loadAvailableFilesFromCache, // טעינה מחדש של קבצים זמינים
    // חלק Network Tiers (p2p-video-sharing.js) – API חדש לניהול מצב רשת | HYPER CORE TECH
    countActivePeers,                    // ספירת peers פעילים
    getNetworkTier,                      // קבלת tier לפי מספר peers
    updateNetworkTier,                   // עדכון מצב הרשת
    registerFilesSequentially,           // פרסום קבצים עם השהייה
    shouldUseBlossom,                    // בדיקה אם להשתמש ב-Blossom
    startPeerPolling,                    // הפעלת polling לבדיקת peers
    sendHeartbeat,                       // שליחת heartbeat ידנית
    p2pGetNetworkState: () => ({         // קבלת מצב רשת נוכחי
      tier: state.networkTier,
      peerCount: state.lastPeerCount,
      lastUpdate: state.lastPeerCountTime,
      consecutiveFailures: state.consecutiveP2PFailures,
    }),
    // חלק העלאות ממתינות – API למעקב אחרי העלאות | HYPER CORE TECH
    markUploadPending,                   // סימון העלאה כממתינה
    confirmUpload,                       // אישור שהקובץ הועבר
    getPendingUploadsStatus,             // קבלת סטטוס העלאות
    onUploadStatusChange,                // הרשמה לעדכונים
    // חלק Leader Election – API לבדיקת מצב מנהיגות | HYPER CORE TECH
    isP2PLeader: () => state.isLeader,   // האם הלשונית הזו מנהיגה
    getTabId: () => state.tabId,         // מזהה הלשונית
    // חלק Guest P2P – API לבדיקת מצב אורח | HYPER CORE TECH
    isGuestP2P: isGuestMode,             // האם במצב אורח
    getGuestKeys: () => {
      // AC0: metadata only — never privateKey
      const meta = guestVault() && guestVault().getMetaSync ? guestVault().getMetaSync() : null;
      if (meta && meta.publicKey) return { publicKey: meta.publicKey, isGuest: true };
      return state.guestKeys || null;
    },
    clearGuestP2PKeys: () => {
      try {
        if (guestVault() && typeof guestVault().clear === 'function') guestVault().clear();
      } catch (_e) {}
      state.guestKeys = null;
    },
    // חלק סטטיסטיקות – API לקבלת סטטיסטיקות P2P | HYPER CORE TECH
    getP2PStats,                         // קבלת כל הסטטיסטיקות לממשק
    lookUpHolders,
    /** How many others are connected; 0 in a second tab, where the first one does the work. */
    connectedUsers: () => (isP2PAllowed() ? Math.max(onlineNow().length, state.lastPeerCount || 0) : 0),
    recordP2PDownload,                   // רישום cache/blossom/p2p מנתיבים חיצוניים
    shouldPipelineNextFeedDownload,      // רמז לפיד: לפתוח קובץ נוסף כשאיטי | HYPER CORE TECH
    isActiveDownloadSlow,                // האם ההורדה הפעילה מתחת ל־50KB/s | HYPER CORE TECH
    handleFeedMediaControlMessage,
    handleFeedMediaBinary,
    onChatDataChannelOpen,
    onChatDataChannelClosed,
    isPeerMediaConnected,
    pauseFeedMediaForChat,
    shouldDeferFeedMedia,
  });

  // אתחול
  async function init() {
    console.log(`%c🔧 P2P.js גרסה: ${P2P_VERSION}`, 'color: #9C27B0; font-weight: bold');
    log('info', '🚀 מערכת P2P Video Sharing מאותחלת...');

    // AC0: prepare guest vault (migrates/purges legacy plaintext) before first P2P use
    if (isGuestMode()) {
      await ensureGuestVaultReady();
    }
    // הפעלת Leader Election למניעת כפילויות בין לשוניות
    setupLeaderElection();
    
    // חלק SW Coordinator (p2p-video-sharing.js) – הפעלת תיאום heartbeat דרך Service Worker | HYPER CORE TECH
    if (navigator.serviceWorker?.controller) {
      swCoordinatorEnabled = true;
      log('info', '📡 SW Coordinator מופעל - תיאום heartbeat בין טאבים');
    }
    
    // טעינת קבצים זמינים מ-cache
    await loadAvailableFilesFromCache();
    
    // ניסיון אתחול מיידי
    function tryInit() {
      const keys = getEffectiveKeys();
      const hasPool = App.pool;
      const hasKeys =
        keys.publicKey &&
        (keys.hasSigner || keys.guestVault || App.SosCryptoSigner?.hasIdentityKey());

      if (hasPool && hasKeys) {
        // אם אורח - נשתמש במפתחות הזמניים
        if (keys.isGuest) {
          log('info', '👤 מצב אורח - משתמש במפתח זמני לשיתוף P2P');
          // AC0: store pubkey metadata only
          state.guestKeys = { publicKey: keys.publicKey, isGuest: true };
        }
        
        listenForP2PSignals();
        
        // שליחת heartbeat ראשון + תזמון דינמי (מתעדכן כש־tier משתנה) | HYPER CORE TECH
        sendHeartbeat();
        scheduleNextHeartbeat();
        scheduleFileList();
        
        // הפעלת polling לבדיקת peers חדשים
        startPeerPolling();
        
        // הפעלת מעקב visibility לעבודה ברקע
        setupVisibilityTracking();
        
        const displayKey = keys.isGuest ? 'guest_' + keys.publicKey.slice(0, 8) : String(keys.publicKey || '').slice(0, 16);
        log('success', '✅ מערכת P2P מוכנה!', {
          publicKey: displayKey + '...',
          relays: getP2PRelays().length,
          availableFiles: state.availableFiles.size,
          isLeader: state.isLeader,
          tabId: state.tabId,
          isGuest: keys.isGuest
        });
        return true;
      }
      
      // אם אין pool אבל יש מפתחות אורח - ננסה ליצור pool בסיסי
      if (!hasPool && hasKeys && keys.isGuest) {
        return tryInitGuestPool();
      }
      
      return false;
    }
    
    // ניסיון ליצור pool בסיסי לאורחים
    function tryInitGuestPool() {
      if (!window.NostrTools || !window.NostrTools.SimplePool) {
        return false;
      }
      
      try {
        // יצירת pool בסיסי לאורחים
        if (!App.pool) {
          App.pool = new window.NostrTools.SimplePool();
        }
        
        // הגדרת ריליים בסיסיים אם אין
        if (!App.relayUrls || App.relayUrls.length === 0) {
          App.relayUrls = [
            'wss://relay.snort.social',
            'wss://relay.damus.io',
            'wss://nos.lol'
          ];
        }
        
        log('info', '🌐 נוצר pool בסיסי לאורח');
        return tryInit();
      } catch (e) {
        log('warn', '⚠️ לא ניתן ליצור pool לאורח', { error: e.message });
        return false;
      }
    }
    
    // ניסיון ראשון
    if (tryInit()) return;
    
    // ניסיונות נוספים עם המתנה
    let attempts = 0;
    const maxAttempts = 10;
    const interval = setInterval(() => {
      attempts++;
      log('info', `🔄 ניסיון אתחול ${attempts}/${maxAttempts}...`);
      
      if (tryInit()) {
        clearInterval(interval);
      } else if (attempts >= maxAttempts) {
        clearInterval(interval);
        // ניסיון אחרון - אתחול כאורח
        const keys = getEffectiveKeys();
        if (keys.isGuest && keys.publicKey) {
          log('info', '👤 מנסה אתחול במצב אורח מוגבל...');
          tryInitGuestPool();
        } else {
          log('error', '❌ חסרים publicKey או pool - מערכת P2P לא פעילה');
        }
      }
    }, 1000);
  }

  // חלק SW Wake-up (p2p-video-sharing.js) – האזנה להודעות מ-Service Worker | HYPER CORE TECH
  function setupSWWakeupListener() {
    if (!navigator.serviceWorker) return;
    
    navigator.serviceWorker.addEventListener('message', (event) => {
      const { type, reason, data } = event.data || {};
      
      // התעוררות מ-Push
      if (type === 'sw-wakeup') {
        log('info', '🔔 התעוררות מ-SW Push', { reason });
        
        // הפעלת P2P מחדש אם צריך
        if (!state.isLeader) {
          tryBecomeLeader();
        }
        
        // שליחת heartbeat מיידי
        if (isP2PAllowed()) {
          sendHeartbeat();
        }
        
        // עדכון מצב רשת
        updateNetworkTier();
        
        // אם יש נתוני sync, נעביר לפיד
        if (data && (reason === 'p2p-sync' || reason === 'chat-message')) {
          if (typeof App.onP2PSyncReceived === 'function') {
            App.onP2PSyncReceived(data);
          }
        }
      }
      
      // Keep-alive מה-SW
      if (type === 'sw-keepalive') {
        // שליחת heartbeat אם עבר זמן
        const now = Date.now();
        if (isP2PAllowed() && now - (state.lastHeartbeatSent || 0) > HEARTBEAT_INTERVAL * 0.8) {
          state.lastHeartbeatSent = now;
          sendHeartbeat();
        }
      }
    });
    
    log('info', '📡 SW Wake-up listener מופעל');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      init();
      setupSWWakeupListener();
    });
  } else {
    init();
    setupSWWakeupListener();
  }

  // חלק P2P (p2p-video-sharing.js) – חשיפת API נוספת ל-App
  Object.assign(App, {
    searchForPeers: findPeersWithFile,
    setChatFileTransferActivePeer: (peer) => { state.activeChatPeer = peer; },
    _p2pSignalsSub: null,
    // חלק Peer Exchange – חשיפת קבצים זמינים | HYPER CORE TECH
    getAvailableFiles: () => state.availableFiles,
    // חלק P2P File Transfer – חשיפת persistent connections לשימוש ב-chat-p2p-file.js | HYPER CORE TECH
    getPersistentConnection: getPersistentConnection,
    savePersistentConnection: savePersistentConnection,
    handleFeedMediaControlMessage,
    handleFeedMediaBinary,
    onChatDataChannelOpen,
    onChatDataChannelClosed,
    isPeerMediaConnected,
    pauseFeedMediaForChat,
    printP2PStats,
    rebindLinkedDeviceP2P: function rebindLinkedDeviceP2P() {
      const keys = getEffectiveKeys();
      if (!keys.linkedDevice) return { ok: false, code: 'NOT_LINKED', isGuest: isGuestMode() };
      state.guestKeys = null;
      try {
        if (App._p2pSignalsSub && typeof App._p2pSignalsSub.close === 'function') App._p2pSignalsSub.close();
      } catch (_e) {}
      App._p2pSignalsSub = null;
      listenForP2PSignals();
      sendHeartbeat();
      return { ok: true, isGuest: false, device: String(keys.publicKey).slice(0, 8) };
    },
    rebindAccountP2P: function rebindAccountP2P() {
      const keys = getEffectiveKeys();
      if (!keys || !keys.publicKey || keys.isGuest) return { ok: false, code: 'NO_ACCOUNT' };
      state.guestKeys = null;
      try {
        if (App._p2pSignalsSub && typeof App._p2pSignalsSub.close === 'function') App._p2pSignalsSub.close();
      } catch (_e) {}
      App._p2pSignalsSub = null;
      listenForP2PSignals();
      return { ok: true, pub: String(keys.publicKey).slice(0, 8) };
    },
    verifyIncomingFileSignalRecipient,
    verifyIncomingFileSignalEvent,
    encryptPrivateP2pSignalPayload,
    decryptPrivateP2pSignalPayload,
    looksLikePrivateP2pSignalEnvelope,
    preparePrivateP2pSignalContent: prepareSignalContent,
    extractPrivateP2pSignalContent: extractSignalContent,
    P2P_PRIVATE_SIGNAL_FAMILY,
  });

})(window);
