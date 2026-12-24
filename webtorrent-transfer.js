// חלק WebTorrent (webtorrent-transfer.js) – מערכת העברת קבצים גדולים P2P בין מחשבים | HYPER CORE TECH
(function initWebTorrentTransfer(window) {
  const App = window.NostrApp || (window.NostrApp = {});

  // חלק הגדרות (webtorrent-transfer.js) – קונפיגורציה של WebTorrent | HYPER CORE TECH
  const CONFIG = {
    // רשימת trackers מעודכנת - רק openwebtorrent עובד טוב בדפדפן
    trackers: [
      'wss://tracker.openwebtorrent.com',
      'wss://tracker.btorrent.xyz'
    ],
    maxConnections: 50,
    uploadRateLimitKB: 0, // 0 = unlimited
    downloadRateLimitKB: 0
  };

  // חלק מצב (webtorrent-transfer.js) – ניהול מצב העברות | HYPER CORE TECH
  let client = null;
  const activeTransfers = new Map(); // transferId -> { torrent, type, peer, status, progress }
  const pendingRequests = new Map(); // transferId -> { magnetURI, fileName, fileSize, fromPeer }
  const progressListeners = new Set();
  const recentIncomingMagnets = new Map(); // magnet|peer -> timestamp (anti-loop guard)
  const INCOMING_MAGNET_COOLDOWN_MS = 120000; // avoid duplicate auto-download loops for 2 min
  
  // שמירת בקשות שטופלו ב-localStorage למניעת קפיצות חוזרות
  const PROCESSED_STORAGE_KEY = 'torrent_processed_requests';
  function getProcessedRequests() {
    try {
      const stored = localStorage.getItem(PROCESSED_STORAGE_KEY);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch { return new Set(); }
  }
  function saveProcessedRequest(key) {
    try {
      const processed = getProcessedRequests();
      processed.add(key);
      // שמירה רק של 1000 הבקשות האחרונות
      const arr = Array.from(processed).slice(-1000);
      localStorage.setItem(PROCESSED_STORAGE_KEY, JSON.stringify(arr));
    } catch {}
  }
  function isRequestProcessed(key) {
    return getProcessedRequests().has(key);
  }

  // חלק dedup העברה פעילה (webtorrent-transfer.js) – איתור הורדה פעילה לפי magnet כדי למנוע פתיחה כפולה | HYPER CORE TECH
  function findActiveTransferByMagnet(magnetURI) {
    if (!magnetURI) return null;
    for (const [transferId, transfer] of activeTransfers.entries()) {
      if (transfer?.type !== 'receive') continue;
      if (transfer?.status === 'error' || transfer?.status === 'cancelled' || transfer?.status === 'completed') continue;
      if (transfer?.magnetURI === magnetURI) {
        return transferId;
      }
    }
    return null;
  }

  function hasPendingRequestByMagnet(magnetURI, fromPeer) {
    if (!magnetURI) return false;
    const peerKey = (fromPeer || '').toLowerCase();
    for (const req of pendingRequests.values()) {
      if (!req?.magnetURI) continue;
      if (req.magnetURI !== magnetURI) continue;
      if ((req.fromPeer || '').toLowerCase() !== peerKey) continue;
      return true;
    }
    return false;
  }

  function shouldSkipIncomingMagnet(magnetURI, fromPeer) {
    if (!magnetURI) return false;
    const key = `${magnetURI}|${(fromPeer || '').toLowerCase()}`;
    const now = Date.now();
    const lastSeen = recentIncomingMagnets.get(key) || 0;
    if (now - lastSeen < INCOMING_MAGNET_COOLDOWN_MS) {
      return true;
    }
    recentIncomingMagnets.set(key, now);
    if (recentIncomingMagnets.size > 400) {
      const entries = Array.from(recentIncomingMagnets.entries());
      for (let i = 0; i < entries.length - 200; i += 1) {
        recentIncomingMagnets.delete(entries[i][0]);
      }
    }
    return false;
  }

  // חלק ניקוי auto-start (webtorrent-transfer.js) – שחרור מגנט מסומן כדי למנוע כפתור "מוריד..." תקוע אחרי סיום/כשל | HYPER CORE TECH
  function clearAutoStartedMagnet(magnetURI, reason) {
    if (!magnetURI) {
      return;
    }

    let removed = false;
    if (App._autoStartedTorrentMagnets instanceof Set) {
      removed = App._autoStartedTorrentMagnets.delete(magnetURI);
    }

    if (removed) {
      const magnetLabel = typeof magnetURI === 'string' ? `${magnetURI.slice(0, 48)}...` : 'unknown-magnet';
      console.log('[TORRENT] 🧹 Cleared auto-start magnet:', reason || 'completed', magnetLabel);
    }

    // חלק סנכרון UI (webtorrent-transfer.js) – מרענן מצב כפתורים גם אם המגנט לא נמצא בסט כדי לשחרר כפתורים תקועים | HYPER CORE TECH
    if (typeof App.syncTorrentDownloadButtons === 'function') {
      App.syncTorrentDownloadButtons();
    }
  }

  // חלק אתחול (webtorrent-transfer.js) – יצירת WebTorrent client | HYPER CORE TECH
  let webtorrentColdDeferred = false;
  function initClient() {
    if (client) return client;

    try {
      const cold = window.SosCallColdBoot;
      if (cold && typeof cold.shouldDefer === 'function' && cold.shouldDefer('webtorrent')) {
        if (!webtorrentColdDeferred && typeof cold.defer === 'function') {
          webtorrentColdDeferred = true;
          cold.defer('webtorrent', () => {
            webtorrentColdDeferred = false;
            initClient();
          });
        }
        return null;
      }
      if (cold && typeof cold.markEntry === 'function' && !cold.markEntry('webtorrent')) {
        return client;
      }
    } catch (_) {}
    
    if (typeof WebTorrent === 'undefined') {
      console.error('[TORRENT] WebTorrent library not loaded');
      return null;
    }

    try {
      client = new WebTorrent({
        maxConns: CONFIG.maxConnections,
        tracker: {
          rtcConfig: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' }
            ]
          }
        }
      });

      client.on('error', (err) => {
        console.error('[TORRENT] ❌ Client error:', err);
      });

      client.on('warning', (err) => {
        console.warn('[TORRENT] ⚠️ Client warning:', err);
      });

      console.log('[TORRENT] ✅ WebTorrent client initialized, peerId:', client.peerId);
      return client;
    } catch (err) {
      console.error('[TORRENT] Failed to init client:', err);
      return null;
    }
  }

  // חלק פורמט גודל (webtorrent-transfer.js) – המרת bytes לפורמט קריא | HYPER CORE TECH
  function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  // חלק פורמט זמן (webtorrent-transfer.js) – המרת שניות לפורמט קריא | HYPER CORE TECH
  function formatTime(seconds) {
    if (!seconds || seconds === Infinity) return '--:--';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  // חלק עזר טורנט (webtorrent-transfer.js) – חילוץ infoHash מ-magnetURI כדי לתמוך בבקשות ללא infoHash מפורש | HYPER CORE TECH
  function extractInfoHashFromMagnet(magnetURI) {
    if (!magnetURI || typeof magnetURI !== 'string') return '';
    const match = magnetURI.match(/\bxt=urn:btih:([a-zA-Z0-9]+)/i);
    return match?.[1] ? match[1].toLowerCase() : '';
  }

  // חלק התקדמות (webtorrent-transfer.js) – עדכון מאזינים על התקדמות | HYPER CORE TECH
  function notifyProgress(transferId, data) {
    const payload = { transferId, ...data };
    progressListeners.forEach((cb) => {
      try {
        cb(payload);
      } catch (err) {
        console.warn('[TORRENT] Progress listener error:', err);
      }
    });
  }

  // חלק שליחה (webtorrent-transfer.js) – יצירת טורנט משליחת קובץ | HYPER CORE TECH
  async function seedFile(file, peerPubkey) {
    if (App.ChatConsent && peerPubkey && !App.ChatConsent.allows(peerPubkey)) return { success: false, error: 'consent-required' };
    if (App.FileSafety && !(await App.FileSafety.checkSend(file))) return { success: false, error: 'blocked-file' };
    const wt = initClient();
    if (!wt) {
      return { success: false, error: 'WebTorrent not available' };
    }

    return new Promise((resolve) => {
      const transferId = `send_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      console.log('[TORRENT] 📤 Starting to seed file size:', formatFileSize(file.size), 'type:', file.type || 'unknown');
      console.log('[TORRENT] 🔗 Using trackers:', CONFIG.trackers);

      try {
        wt.seed(file, {
          name: file.name,
          announce: CONFIG.trackers
        }, (torrent) => {
          console.log('[TORRENT] ✅ Torrent created!');
          console.log('[TORRENT] 🧲 Magnet URI:', typeof App.diagSafeMagnet === 'function' ? App.diagSafeMagnet(torrent.magnetURI) : { infoHash: String(torrent.infoHash || '').slice(0, 12) });
          console.log('[TORRENT] 🔑 InfoHash:', torrent.infoHash);

          // לוגים על trackers
          torrent.on('warning', (err) => {
            console.warn('[TORRENT] ⚠️ Torrent warning:', err.message || err);
          });

          torrent.on('wire', (wire) => {
            console.log('[TORRENT] 🔌 New peer connected:', wire.peerId);
          });

          torrent.on('upload', (bytes) => {
            console.log('[TORRENT] ⬆️ Uploaded', formatFileSize(bytes), '- Total:', formatFileSize(torrent.uploaded), '- Peers:', torrent.numPeers);
          });

          // שמירת מצב העברה
          activeTransfers.set(transferId, {
            torrent,
            type: 'send',
            peer: peerPubkey,
            status: 'seeding',
            fileName: file.name,
            fileSize: file.size,
            fileMime: file.type || '',
            previewUrl: (/^(image|video)\//i.test(file.type || '') || /\.(jpe?g|png|gif|webp|mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(file.name || ''))
              ? URL.createObjectURL(file)
              : '',
            progress: 0,
            uploadSpeed: 0,
            downloadSpeed: 0,
            peers: 0
          });

          // מעקב התקדמות
          const progressInterval = setInterval(() => {
            const transfer = activeTransfers.get(transferId);
            if (!transfer || transfer.status === 'completed' || transfer.status === 'cancelled') {
              clearInterval(progressInterval);
              return;
            }

            const uploaded = torrent.uploaded || 0;
            const progress = file.size > 0 ? Math.min(100, (uploaded / file.size) * 100) : 0;
            const peers = torrent.numPeers || 0;

            transfer.progress = progress;
            transfer.uploadSpeed = torrent.uploadSpeed || 0;
            transfer.peers = peers;

            // חלק המתנה לעמית (webtorrent-transfer.js) – כשאין peers מציגים המתנה במקום "מעלה" תקוע | HYPER CORE TECH
            const seedStatus = (peers === 0 && uploaded === 0) ? 'waiting-peer' : 'seeding';

            notifyProgress(transferId, {
              type: 'send',
              status: seedStatus,
              fileName: file.name,
              fileSize: file.size,
              uploaded,
              progress,
              uploadSpeed: torrent.uploadSpeed,
              peers,
              magnetURI: torrent.magnetURI
            });

            // אם הועלה לפחות פעם אחת - סיום
            if (uploaded >= file.size) {
              transfer.status = 'completed';
              clearInterval(progressInterval);
              notifyProgress(transferId, {
                type: 'send',
                status: 'completed',
                fileName: file.name,
                fileSize: file.size
              });
            }
          }, 1000);

          torrent.on('error', (err) => {
            console.error('[TORRENT] ❌ Seed error:', err);
            const transfer = activeTransfers.get(transferId);
            if (transfer) transfer.status = 'error';
            notifyProgress(transferId, { type: 'send', status: 'error', error: err.message });
          });

          resolve({
            success: true,
            transferId,
            magnetURI: torrent.magnetURI,
            infoHash: torrent.infoHash,
            fileName: file.name,
            fileSize: file.size
          });
        });
      } catch (err) {
        console.error('[TORRENT] Seed failed:', err);
        resolve({ success: false, error: err.message });
      }
    });
  }

  // חלק בקשת העברה (webtorrent-transfer.js) – שליחת בקשת העברה לצד השני | HYPER CORE TECH
  async function requestFileTransfer(peerPubkey, file) {
    console.log('[TORRENT] 📨 requestFileTransfer called for peer:', peerPubkey?.slice(0, 8));
    
    // קודם יוצרים את הטורנט
    const seedResult = await seedFile(file, peerPubkey);
    if (!seedResult.success) {
      console.error('[TORRENT] ❌ Seed failed:', seedResult.error);
      return seedResult;
    }

    console.log('[TORRENT] ✅ Seed successful, preparing transfer request...');
    
    // הצגת בועת התקדמות בצד השולח מיד אחרי יצירת הטורנט
    showTransferProgressUI(seedResult.transferId);

    // שליחת הודעת בקשה לצד השני דרך הצ'אט
    const transferRequest = {
      type: 'torrent-transfer-request',
      transferId: seedResult.transferId,
      magnetURI: seedResult.magnetURI,
      infoHash: seedResult.infoHash,
      fileName: seedResult.fileName,
      fileSize: seedResult.fileSize,
      timestamp: Date.now()
    };

    console.log('[TORRENT] 📦 Transfer request object:', transferRequest);

    // שליחה דרך מערכת הצ'אט הקיימת
    console.log('[TORRENT] 📬 Checking messaging function availability...');
    console.log('[TORRENT] publishChatMessage exists:', typeof App.publishChatMessage === 'function');
    
    let messageSent = false;
    
    // שליחה דרך publishChatMessage (הפונקציה הנכונה במערכת)
    if (typeof App.publishChatMessage === 'function') {
      try {
        console.log('[TORRENT] 📤 Sending via publishChatMessage to peer:', peerPubkey?.slice(0, 8));
        const result = await App.publishChatMessage(peerPubkey, JSON.stringify(transferRequest));
        if (result?.ok) {
          console.log('[TORRENT] ✅ Transfer request sent successfully!');
          messageSent = true;
        } else {
          console.warn('[TORRENT] ⚠️ publishChatMessage returned error:', result?.error);
        }
      } catch (err) {
        console.warn('[TORRENT] ⚠️ publishChatMessage failed:', err);
      }
    }
    
    if (!messageSent) {
      console.error('[TORRENT] ❌ Could not send transfer request - publishChatMessage not available or failed');
    }

    return seedResult;
  }

  // חלק קבלת בקשה (webtorrent-transfer.js) – טיפול בבקשת העברה נכנסת | HYPER CORE TECH
  function handleIncomingTransferRequest(fromPeer, request) {
    console.log('[TORRENT] 📥 handleIncomingTransferRequest called');
    console.log('[TORRENT] From peer:', fromPeer?.slice(0, 8));
    
    if (!request || request.type !== 'torrent-transfer-request') {
      console.log('[TORRENT] Not a torrent request, ignoring');
      return false;
    }

    if (!request.magnetURI) {
      console.warn('[TORRENT] ❌ Request missing magnetURI, cannot auto-download');
      return false;
    }
    if (!extractInfoHashFromMagnet(request.magnetURI)) {
      console.warn('[SO-CALL SECURITY] rejected malformed torrent magnet');
      return false;
    }

    // קובץ שיכול להזיק לא יורד לבד. הכרטיס שלו מופיע בשיחה, וההורדה רק בלחיצה ואחרי אזהרה.
    if (App.FileSafety && App.FileSafety.classify(request.fileName || '', '').level !== 'ok') {
      console.log('[TORRENT] risky file type, waiting for a manual download');
      return true;
    }

    if (shouldSkipIncomingMagnet(request.magnetURI, fromPeer)) {
      console.log('[TORRENT] ⏭️ Incoming magnet ignored by cooldown guard');
      return true;
    }

    if (hasPendingRequestByMagnet(request.magnetURI, fromPeer)) {
      console.log('[TORRENT] ⏭️ Pending request already exists for this magnet/peer');
      return true;
    }

    const existingMagnetTransferId = findActiveTransferByMagnet(request.magnetURI);
    if (existingMagnetTransferId) {
      console.log('[TORRENT] ⏭️ Active download already exists for this magnet:', existingMagnetTransferId);
      showTransferProgressUI(existingMagnetTransferId);
      return true;
    }
    
    // בדיקה אם זה השולח עצמו - לא מציגים דיאלוג אישור לעצמו
    const myPubkey = App.chatState?.myPubkey || App.pubkey || App.publicKey || window.nostr?.getPublicKey?.() || '';
    if (fromPeer && myPubkey && fromPeer.toLowerCase() === myPubkey.toLowerCase()) {
      console.log('[TORRENT] ⏭️ Skipping - this is my own transfer request');
      return false;
    }

    // אם כבר קיימת העברת שליחה עם אותו transferId (השולח), אין צורך ליצור הורדה בצד הזה
    if (request.transferId && activeTransfers.has(request.transferId)) {
      const transfer = activeTransfers.get(request.transferId);
      if (transfer?.type === 'send') {
        console.log('[TORRENT] ⏭️ Ignoring mirrored download bubble for outgoing transfer:', request.transferId);
        return true;
      }
    }

    // חלק normalize request (webtorrent-transfer.js) – השלמת infoHash ומפתח dedup יציב לבקשות attachment/JSON | HYPER CORE TECH
    const normalizedInfoHash = (request.infoHash || extractInfoHashFromMagnet(request.magnetURI) || '').toLowerCase();
    const dedupBase = normalizedInfoHash || request.transferId || request.magnetURI || `${request.fileName || 'file'}_${request.fileSize || 0}`;

    // בדיקת כפילויות - אם כבר טיפלנו בבקשה הזו, לא מתחילים הורדה חדשה
    // אבל ההודעה עדיין תוצג ב-renderMessages כי היא נשמרת בהיסטוריית ההודעות
    const requestKey = `${dedupBase}_${(fromPeer || '').toLowerCase()}`;
    const alreadyProcessed = isRequestProcessed(requestKey);
    
    if (alreadyProcessed) {
      console.log('[TORRENT] ⏭️ Request already processed, skipping download (message will still show in chat):', String(dedupBase).slice(0, 24));
      clearAutoStartedMagnet(request.magnetURI, 'request-already-processed');
      return true; // מחזירים true כי ההודעה תקינה, רק לא מתחילים הורדה חדשה
    }
    
    // סימון הבקשה כמטופלת ושמירה ב-localStorage
    saveProcessedRequest(requestKey);
    console.log('[TORRENT] ✅ New transfer request received!');
    console.log('[TORRENT] 📁 File size:', formatFileSize(request.fileSize));
    console.log('[TORRENT] 🧲 Magnet:', typeof App.diagSafeMagnet === 'function' ? App.diagSafeMagnet(request.magnetURI) : { magnetLength: String(request.magnetURI || '').length });

    const transferId = `recv_${normalizedInfoHash || 'nohash'}_${Date.now()}`;
    
    pendingRequests.set(transferId, {
      magnetURI: request.magnetURI,
      infoHash: normalizedInfoHash,
      fileName: request.fileName,
      fileSize: request.fileSize,
      fromPeer,
      timestamp: request.timestamp,
      originalTransferId: request.transferId
    });

    // הודעה ל-UI על התחלת הורדה אוטומטית (כמו וואטסאפ)
    notifyProgress(transferId, {
      type: 'receive',
      status: 'downloading',
      fileName: request.fileName,
      fileSize: request.fileSize,
      fromPeer,
      needsApproval: false
    });

    // התחלת הורדה אוטומטית ללא אישור (כמו וואטסאפ)
    console.log('[TORRENT] 🚀 Starting automatic download (WhatsApp style)...');
    
    const chatPanel = document.getElementById('chatPanel');
    
    // פתיחת השיחה ורענון ההודעות
    if (chatPanel && !chatPanel.classList.contains('chat-panel--open')) {
      chatPanel.classList.add('chat-panel--open');
    }
    
    // פותחים את השיחה כדי להציג את ההודעה
    if (fromPeer && typeof App.showChatConversation === 'function') {
      App.showChatConversation(fromPeer);
      console.log('[TORRENT] 💬 Opened conversation with sender:', fromPeer?.slice(0, 8));
    }
    
    // התחלת הורדה אוטומטית אחרי שהשיחה נפתחה
    setTimeout(() => {
      console.log('[TORRENT] 🔄 Starting download for transfer:', transferId);
      approveTransfer(transferId);
      // הצגת בועת התקדמות
      setTimeout(() => {
        showTransferProgressUI(transferId);
      }, 200);
    }, 800);
    
    return true;
  }
  
  // חלק הודעת צ'אט (webtorrent-transfer.js) – הזרקת בועת הודעה לאישור העברה | HYPER CORE TECH
  function injectTransferRequestMessage(transferId, fileName, fileSize, fromPeer) {
    // מציאת קונטיינר ההודעות - נסיון מספר סלקטורים
    const chatList = document.getElementById('chatMessages') || 
                     document.querySelector('.chat-conversation__messages') || 
                     document.querySelector('.chat-conversation__list') || 
                     document.getElementById('chatConversationList');
    
    console.log('[TORRENT] 🔍 Looking for chat container...');
    console.log('[TORRENT] chatMessages:', document.getElementById('chatMessages'));
    console.log('[TORRENT] chatList found:', chatList);
    
    // תמיד מציגים דיאלוג צף כגיבוי אמין
    if (!chatList) {
      console.warn('[TORRENT] ⚠️ Chat list not found, showing floating dialog');
      showTransferApprovalDialog(transferId, fileName, fileSize, fromPeer);
      return;
    }
    
    // יצירת אלמנט הודעה
    const msgDiv = document.createElement('div');
    msgDiv.className = 'chat-message chat-message--incoming chat-message--torrent-request';
    msgDiv.dataset.transferId = transferId;
    
    msgDiv.innerHTML = `
      <div class="chat-message__content" style="background: linear-gradient(145deg, #1e2a38, #151d27); border: 1px solid rgba(37, 211, 102, 0.3); max-width: 300px;">
        <div class="chat-message__torrent-header" style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px;">
          <i class="fa-solid fa-cloud-arrow-down" style="color: #25D366;"></i>
          <span style="font-weight: bold; color: #fff;">בקשת העברת קובץ</span>
        </div>
        
        <div class="chat-message__torrent-info" style="margin-bottom: 12px;">
          <div style="color: #fff; font-weight: 500; margin-bottom: 4px; word-break: break-all;">${fileName}</div>
          <div style="color: #b0b8c1; font-size: 12px;">${formatFileSize(fileSize)} • P2P</div>
        </div>
        
        <div class="chat-message__torrent-actions" style="display: flex; gap: 8px;">
          <button type="button" class="btn-approve" style="flex: 1; background: #25D366; color: white; border: none; padding: 6px; border-radius: 4px; cursor: pointer; font-size: 13px;">
            <i class="fa-solid fa-download"></i> הורד
          </button>
          <button type="button" class="btn-reject" style="flex: 1; background: rgba(255,255,255,0.1); color: #fff; border: none; padding: 6px; border-radius: 4px; cursor: pointer; font-size: 13px;">
            דחה
          </button>
        </div>
        
        <div class="chat-message__time" style="margin-top: 6px; text-align: right; font-size: 11px; color: rgba(255,255,255,0.5);">
          ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    `;
    
    // הוספה לצ'אט
    chatList.appendChild(msgDiv);
    chatList.scrollTop = chatList.scrollHeight;
    
    // אירועים
    const approveBtn = msgDiv.querySelector('.btn-approve');
    const rejectBtn = msgDiv.querySelector('.btn-reject');
    
    approveBtn.addEventListener('click', () => {
      msgDiv.style.opacity = '0.5';
      msgDiv.style.pointerEvents = 'none';
      approveTransfer(transferId);
      // מחיקת ההודעה אחרי אישור כדי למנוע לחיצות כפולות או החלפתה בסטטוס
      msgDiv.querySelector('.chat-message__torrent-actions').innerHTML = '<div style="color: #25D366; text-align: center;"><i class="fa-solid fa-check"></i> ההורדה החלה</div>';
      showTransferProgressUI(transferId);
    });
    
    rejectBtn.addEventListener('click', () => {
      msgDiv.style.opacity = '0.5';
      rejectTransfer(transferId);
      msgDiv.remove();
    });
    
    console.log('[TORRENT] 💬 Chat message injected successfully');
  }

  // חלק אישור (webtorrent-transfer.js) – אישור והתחלת הורדה | HYPER CORE TECH
  function approveTransfer(transferId) {
    console.log('[TORRENT] 👍 approveTransfer called for:', transferId);
    
    const pending = pendingRequests.get(transferId);
    if (!pending) {
      console.warn('[TORRENT] ❌ Transfer not found:', transferId);
      return false;
    }

    console.log('[TORRENT] 📋 Pending transfer details:');
    console.log('[TORRENT]   - Size:', formatFileSize(pending.fileSize));
    console.log('[TORRENT]   - From:', pending.fromPeer?.slice(0, 8));
    console.log('[TORRENT]   - Magnet:', typeof App.diagSafeMagnet === 'function' ? App.diagSafeMagnet(pending.magnetURI) : { magnetLength: String(pending.magnetURI || '').length });

    const existingMagnetTransferId = findActiveTransferByMagnet(pending.magnetURI);
    if (existingMagnetTransferId) {
      console.log('[TORRENT] ⏭️ approveTransfer skipped, active magnet transfer exists:', existingMagnetTransferId);
      pendingRequests.delete(transferId);
      showTransferProgressUI(existingMagnetTransferId);
      return true;
    }

    const wt = initClient();
    if (!wt) {
      console.error('[TORRENT] ❌ WebTorrent client not available');
      notifyProgress(transferId, { type: 'receive', status: 'error', error: 'WebTorrent not available' });
      clearAutoStartedMagnet(pending.magnetURI, 'approveTransfer-no-client');
      return false;
    }

    console.log('[TORRENT] 🔗 Adding torrent with trackers:', CONFIG.trackers);

    try {
      if (typeof App.isValidIncomingMagnetURI === 'function' && !App.isValidIncomingMagnetURI(pending.magnetURI)) {
        console.warn('[SECURITY/PARSE_REJECT] kind=magnet reason=invalid_magnet');
        notifyProgress(transferId, { type: 'receive', status: 'error', error: 'invalid magnet' });
        clearAutoStartedMagnet(pending.magnetURI, 'approveTransfer-bad-magnet');
        return false;
      }
      wt.add(pending.magnetURI, {
        announce: CONFIG.trackers
      }, (torrent) => {
        console.log('[TORRENT] ✅ Torrent added successfully!');
        console.log('[TORRENT] 📥 Starting download, size:', formatFileSize(pending.fileSize));
        console.log('[TORRENT] 🔑 InfoHash:', torrent.infoHash);

        // לוגים על trackers וחיבורים
        torrent.on('warning', (err) => {
          console.warn('[TORRENT] ⚠️ Download warning:', err.message || err);
        });

        torrent.on('wire', (wire) => {
          console.log('[TORRENT] 🔌 Connected to peer:', wire.peerId);
        });

        activeTransfers.set(transferId, {
          torrent,
          type: 'receive',
          peer: pending.fromPeer,
          status: 'downloading',
          magnetURI: pending.magnetURI,
          fileName: pending.fileName,
          fileSize: pending.fileSize,
          progress: 0,
          downloadSpeed: 0,
          peers: 0
        });

        pendingRequests.delete(transferId);

        // מעקב התקדמות
        torrent.on('download', (bytes) => {
          const progress = Math.round(torrent.progress * 100);
          const transfer = activeTransfers.get(transferId);
          if (transfer) {
            transfer.progress = progress;
            transfer.downloadSpeed = torrent.downloadSpeed;
            transfer.peers = torrent.numPeers;
          }

          console.log('[TORRENT] ⬇️ Downloaded', formatFileSize(bytes), '- Progress:', progress + '%', '- Peers:', torrent.numPeers);

          notifyProgress(transferId, {
            type: 'receive',
            status: 'downloading',
            fileName: pending.fileName,
            fileSize: pending.fileSize,
            downloaded: torrent.downloaded,
            progress,
            downloadSpeed: torrent.downloadSpeed,
            timeRemaining: torrent.timeRemaining,
            peers: torrent.numPeers
          });
        });

        torrent.on('done', () => {
          console.log('[TORRENT] 🎉 Download complete, size:', formatFileSize(pending.fileSize));
          const transfer = activeTransfers.get(transferId);
          if (transfer) transfer.status = 'completed';

          notifyProgress(transferId, {
            type: 'receive',
            status: 'completed',
            fileName: pending.fileName,
            fileSize: pending.fileSize
          });

          // שמירת blob מקומי לכפתור הורדה — בלי הורדה אוטומטית למכשיר (כמו מדיה) | HYPER CORE TECH
          torrent.files.forEach((file) => {
            file.getBlobURL((err, url) => {
              if (err) {
                console.error('[TORRENT] Failed to get blob URL:', err);
                return;
              }
              const t = activeTransfers.get(transferId);
              if (t) t.blobUrl = url;
              registerTorrentBlob(pending.magnetURI, url, file.name || pending.fileName);
              notifyProgress(transferId, {
                type: 'receive',
                status: 'completed',
                fileName: pending.fileName,
                fileSize: pending.fileSize,
                progress: 100,
                blobUrl: url,
                magnetURI: pending.magnetURI,
              });
            });
          });

          // חלק ניקוי מצב הורדה (webtorrent-transfer.js) – מנקה רשומת transfer ומגנט auto-start אחרי השלמה | HYPER CORE TECH
          setTimeout(() => {
            const doneTransfer = activeTransfers.get(transferId);
            if (doneTransfer?.torrent) {
              try {
                doneTransfer.torrent.destroy();
              } catch {}
            }
            activeTransfers.delete(transferId);
            clearAutoStartedMagnet(pending.magnetURI, 'approveTransfer-completed');
          }, 5000);
        });

        torrent.on('error', (err) => {
          console.error('[TORRENT] Download error:', err);
          const transfer = activeTransfers.get(transferId);
          if (transfer) {
            transfer.status = 'error';
            if (transfer.torrent) {
              try {
                transfer.torrent.destroy();
              } catch {}
            }
          }
          activeTransfers.delete(transferId);
          clearAutoStartedMagnet(pending.magnetURI, 'approveTransfer-error');
          notifyProgress(transferId, { type: 'receive', status: 'error', error: err.message });
        });
      });

      return true;
    } catch (err) {
      console.error('[TORRENT] Add torrent failed:', err);
      notifyProgress(transferId, { type: 'receive', status: 'error', error: err.message });
      clearAutoStartedMagnet(pending.magnetURI, 'approveTransfer-add-failed');
      return false;
    }
  }

  // חלק דחייה (webtorrent-transfer.js) – דחיית בקשת העברה | HYPER CORE TECH
  function rejectTransfer(transferId) {
    const pending = pendingRequests.get(transferId);
    if (pending) {
      pendingRequests.delete(transferId);
      clearAutoStartedMagnet(pending.magnetURI, 'rejectTransfer');
      notifyProgress(transferId, {
        type: 'receive',
        status: 'rejected',
        fileName: pending.fileName
      });
    }
    return true;
  }

  // חלק ביטול (webtorrent-transfer.js) – ביטול העברה פעילה | HYPER CORE TECH
  function cancelTransfer(transferId) {
    const transfer = activeTransfers.get(transferId);
    if (!transfer) return false;

    try {
      const magnetURI = transfer.magnetURI || '';
      if (transfer.torrent) {
        transfer.torrent.destroy();
      }
      transfer.status = 'cancelled';
      activeTransfers.delete(transferId);
      clearAutoStartedMagnet(magnetURI, 'cancelTransfer');

      notifyProgress(transferId, {
        type: transfer.type,
        status: 'cancelled',
        fileName: transfer.fileName
      });

      return true;
    } catch (err) {
      console.error('[TORRENT] Cancel failed:', err);
      return false;
    }
  }

  // חלק הורדה (webtorrent-transfer.js) – שמירת קובץ למחשב | HYPER CORE TECH
  function downloadFile(url, fileName) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  // חלק דיאלוג אישור (webtorrent-transfer.js) – הצגת חלון אישור להעברה נכנסת | HYPER CORE TECH
  function showTransferApprovalDialog(transferId, fileName, fileSize, fromPeer) {
    console.log('[TORRENT] 🔔 showTransferApprovalDialog called!');
    console.log('[TORRENT]   - transferId:', transferId);
    console.log('[TORRENT]   - fileSize:', formatFileSize(fileSize));
    console.log('[TORRENT]   - fileSize:', formatFileSize(fileSize));
    console.log('[TORRENT]   - fromPeer:', fromPeer?.slice(0, 8));
    
    // הסרת דיאלוג קיים
    const existing = document.getElementById('torrentApprovalDialog');
    if (existing) existing.remove();

    // קבלת שם השולח
    let senderName = 'משתמש';
    if (App.chatState?.contacts) {
      const contact = App.chatState.contacts.get(fromPeer?.toLowerCase());
      if (contact?.name) senderName = contact.name;
    }

    const dialog = document.createElement('div');
    dialog.id = 'torrentApprovalDialog';
    dialog.className = 'torrent-dialog torrent-dialog--approval';
    dialog.innerHTML = `
      <div class="torrent-dialog__backdrop"></div>
      <div class="torrent-dialog__content">
        <div class="torrent-dialog__header">
          <i class="fa-solid fa-download"></i>
          <h3>בקשת העברת קובץ</h3>
        </div>
        <div class="torrent-dialog__body">
          <p class="torrent-dialog__sender"><strong>${senderName}</strong> רוצה לשלוח לך קובץ:</p>
          <div class="torrent-dialog__file-info">
            <i class="fa-solid fa-file"></i>
            <div>
              <div class="torrent-dialog__file-name">${fileName}</div>
              <div class="torrent-dialog__file-size">${formatFileSize(fileSize)}</div>
            </div>
          </div>
          <p class="torrent-dialog__warning">
            <i class="fa-solid fa-shield-halved"></i>
            הקובץ יועבר ישירות ממחשב למחשב (P2P) ללא שרת ביניים
          </p>
        </div>
        <div class="torrent-dialog__actions">
          <button type="button" class="torrent-dialog__btn torrent-dialog__btn--reject" data-action="reject">
            <i class="fa-solid fa-xmark"></i> דחה
          </button>
          <button type="button" class="torrent-dialog__btn torrent-dialog__btn--approve" data-action="approve">
            <i class="fa-solid fa-check"></i> אשר והורד
          </button>
        </div>
      </div>
    `;

    // פתיחת השיחה עם השולח והוספת הדיאלוג לתוכה
    const chatPanel = document.getElementById('chatPanel');
    
    // פתיחת הצ'אט אם סגור
    if (chatPanel && !chatPanel.classList.contains('chat-panel--open')) {
      chatPanel.classList.add('chat-panel--open');
    }
    
    // פתיחת השיחה עם השולח
    if (fromPeer && typeof App.showChatConversation === 'function') {
      App.showChatConversation(fromPeer);
      console.log('[TORRENT] 💬 Opened conversation with sender:', fromPeer?.slice(0, 8));
    }
    
    // המתנה קצרה לפתיחת השיחה ואז הוספת הדיאלוג
    setTimeout(() => {
      const panel = document.getElementById('chatPanel');
      if (panel) {
        panel.appendChild(dialog);
        console.log('[TORRENT] 📌 Dialog appended to chatPanel');
      } else {
        document.body.appendChild(dialog);
        console.log('[TORRENT] 📌 Dialog appended to body (chatPanel not found)');
      }
    }, 100);
    console.log('[TORRENT] Dialog element:', document.getElementById('torrentApprovalDialog'));
    
    // מניעת סגירת הצ'אט בלחיצה על הדיאלוג
    dialog.addEventListener('click', (e) => e.stopPropagation());

    // אירועים
    const approveBtn = dialog.querySelector('[data-action="approve"]');
    const rejectBtn = dialog.querySelector('[data-action="reject"]');
    const backdrop = dialog.querySelector('.torrent-dialog__backdrop');

    approveBtn?.addEventListener('click', () => {
      dialog.remove();
      approveTransfer(transferId);
      showTransferProgressUI(transferId);
    });

    rejectBtn?.addEventListener('click', () => {
      dialog.remove();
      rejectTransfer(transferId);
    });

    backdrop?.addEventListener('click', () => {
      dialog.remove();
      rejectTransfer(transferId);
    });
  }

  // חלק מדיה וואטסאפ (webtorrent-transfer.js) – שליחת תמונה/וידאו דרך בועת מדיה ב-chat-ui במקום torrent-bubble | HYPER CORE TECH
  function isVisualMediaTransfer(transfer) {
    if (!transfer) return false;
    const mime = transfer.fileMime || '';
    const name = transfer.fileName || '';
    return /^(image|video)\//i.test(mime) ||
      /\.(jpe?g|png|gif|webp|bmp|heic|mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(name);
  }

  // חלק Blob להורדה (webtorrent-transfer.js) – שמירת URL מקומי אחרי קבלה כדי שכפתור הורדה לא יפעיל טורנט מחדש | HYPER CORE TECH
  const torrentBlobByMagnet = new Map();

  function registerTorrentBlob(magnetURI, blobUrl, fileName) {
    const key = String(magnetURI || '').trim();
    if (!key || !blobUrl) return;
    const prev = torrentBlobByMagnet.get(key);
    if (prev?.url && prev.url !== blobUrl) {
      try { URL.revokeObjectURL(prev.url); } catch (_) {}
    }
    torrentBlobByMagnet.set(key, { url: blobUrl, name: fileName || prev?.name || 'file' });
    if (typeof App.syncTorrentDownloadButtons === 'function') {
      try { App.syncTorrentDownloadButtons(); } catch (_) {}
    }
    try {
      document.querySelectorAll('.torrent-bubble__download-btn, .chat-file-bubble__download').forEach((btn) => {
        const m = btn.getAttribute('data-magnet') || '';
        if (m && m === key) {
          btn.setAttribute('data-download-url', blobUrl);
          btn.disabled = false;
          btn.removeAttribute('aria-busy');
          if (btn.dataset.defaultHtml) btn.innerHTML = btn.dataset.defaultHtml;
          else btn.innerHTML = '<i class="fa-solid fa-download" aria-hidden="true"></i>';
          btn.title = 'הורד';
        }
      });
    } catch (_) {}
    // רענון שיחה אחרי שהקובץ מוכן — ההודעה מופיעה במקומה לפי createdAt | HYPER CORE TECH
    if (typeof App.handleP2PProgressUpdate === 'function') {
      try {
        App.handleP2PProgressUpdate({
          fileId: `mag:${key}`,
          magnetURI: key,
          progress: 1,
          status: 'complete-torrent',
          direction: 'receive',
          name: fileName || prev?.name || 'file',
          blobUrl,
        });
      } catch (_) {}
    }
  }

  function getTorrentBlob(magnetURI) {
    const key = String(magnetURI || '').trim();
    if (!key) return null;
    return torrentBlobByMagnet.get(key) || null;
  }
  App.getTorrentBlob = getTorrentBlob;
  App.registerTorrentBlob = registerTorrentBlob;

  function bridgeChatTransferProgress(transferId, data) {
    const transfer = activeTransfers.get(transferId) || pendingRequests.get(transferId);
    if (!transfer) return false;
    if (typeof App.handleP2PProgressUpdate !== 'function') return false;

    const type = data?.type || transfer.type || (pendingRequests.has(transferId) ? 'receive' : 'send');
    const isSend = type === 'send';
    const name = transfer.fileName || data?.fileName || 'קובץ';
    const size = transfer.fileSize || data?.fileSize || 0;
    const mime = transfer.fileMime || data?.fileMime || '';
    const rawPct = typeof data?.progress === 'number' ? data.progress : (transfer.progress || 0);
    const normalized = rawPct > 1 ? rawPct / 100 : rawPct;
    const statusMap = {
      seeding: 'sending',
      uploading: 'sending',
      'waiting-peer': 'waiting-peer',
      downloading: 'sending',
      completed: 'complete-torrent',
      cancelled: 'cancelled',
      error: 'failed',
    };
    const rawStatus = data?.status || transfer.status || (isSend ? 'sending' : 'downloading');
    const st = statusMap[rawStatus] || 'sending';
    const magnetURI = transfer.magnetURI || data?.magnetURI || '';
    const blobUrl = data?.blobUrl || transfer.blobUrl || getTorrentBlob(magnetURI)?.url || '';

    App.handleP2PProgressUpdate({
      fileId: transferId,
      torrentTransferId: transferId,
      progress: Math.max(0, Math.min(1, normalized)),
      status: st,
      direction: isSend ? 'send' : 'receive',
      name,
      size,
      mimeType: mime || undefined,
      previewUrl: transfer.previewUrl || undefined,
      blobUrl: blobUrl || undefined,
      magnetURI,
      peerPubkey: transfer.peer || transfer.fromPeer || data?.fromPeer,
      messageSent: isSend && st === 'complete-torrent',
      error: data?.error,
      isFileCard: !isVisualMediaTransfer({ fileMime: mime, fileName: name }),
    });
    if (transfer.previewUrl && typeof App.registerChatTransferPreview === 'function') {
      App.registerChatTransferPreview(transferId, {
        url: transfer.previewUrl,
        mime: mime || '',
        name,
        size: size || 0,
      });
    }
    return true;
  }

  function bridgeOutgoingMediaProgress(transferId, data) {
    const transfer = activeTransfers.get(transferId);
    if (!transfer || transfer.type !== 'send' || !isVisualMediaTransfer(transfer)) return false;
    return bridgeChatTransferProgress(transferId, { ...data, type: 'send' });
  }

  // חלק UI התקדמות (webtorrent-transfer.js) – הצגת בועת הודעה עם התקדמות בשיחה (כמו וואטסאפ) | HYPER CORE TECH
  function showTransferProgressUI(transferId) {
    const transfer = activeTransfers.get(transferId);
    if (!transfer) {
      console.warn('[TORRENT] ⚠️ Transfer not found for UI:', transferId);
      return;
    }

    console.log('[TORRENT] 🎨 showTransferProgressUI called for:', transferId, 'type:', transfer.type);

    // מקבל: בלי בועת "מוריד..." — הורדה ברקע; ההודעה תופיע רק כשמוכנה | HYPER CORE TECH
    if (transfer.type === 'receive') {
      return;
    }

    // שליחת מדיה – בועת תמונה/וידאו כמו וואטסאפ דרך chat-ui | HYPER CORE TECH
    if (transfer.type === 'send' && isVisualMediaTransfer(transfer)) {
      bridgeOutgoingMediaProgress(transferId, {
        status: transfer.status || 'seeding',
        progress: transfer.progress || 0,
      });
      const updateMedia = (data) => {
        if (data.transferId !== transferId) return;
        bridgeOutgoingMediaProgress(transferId, data);
        if (data.status === 'completed' || data.status === 'cancelled' || data.status === 'error') {
          progressListeners.delete(updateMedia);
        }
      };
      progressListeners.add(updateMedia);
      return;
    }

    // ZIP/קבצים כלליים (שליחה+קבלה) – כרטיס סופי + מד עגול ב-chat-ui, בלי כרטיסיית המתנה | HYPER CORE TECH
    if (!isVisualMediaTransfer(transfer)) {
      bridgeChatTransferProgress(transferId, {
        type: transfer.type,
        status: transfer.status || (transfer.type === 'receive' ? 'downloading' : 'seeding'),
        progress: transfer.progress || 0,
        fileName: transfer.fileName,
        fileSize: transfer.fileSize,
        fromPeer: transfer.peer || transfer.fromPeer,
        magnetURI: transfer.magnetURI,
        blobUrl: transfer.blobUrl,
      });
      const updateFile = (data) => {
        if (data.transferId !== transferId) return;
        bridgeChatTransferProgress(transferId, data);
        if (data.status === 'completed' || data.status === 'cancelled' || data.status === 'error') {
          progressListeners.delete(updateFile);
        }
      };
      progressListeners.add(updateFile);
      return;
    }

    // מציאת קונטיינר ההודעות בשיחה
    const messagesContainer = document.getElementById('chatMessages') || 
                              document.querySelector('.chat-conversation__messages') || 
                              document.querySelector('.chat-conversation__list') || 
                              document.getElementById('chatConversationList');
    
    if (!messagesContainer) {
      console.warn('[TORRENT] ⚠️ Messages container not found, will retry...');
      // ניסיון נוסף אחרי השהייה
      setTimeout(() => showTransferProgressUI(transferId), 500);
      return;
    }

    // האם זו העלאה (שליחה) או הורדה (קבלה)
    const isOutgoing = transfer.type === 'send';
    const directionClass = isOutgoing ? 'chat-message--outgoing' : 'chat-message--incoming';
    const actionIcon = isOutgoing ? 'fa-cloud-arrow-up' : 'fa-cloud-arrow-down';
    const actionText = isOutgoing ? 'מעלה...' : 'מוריד...';
    
    // זיהוי סוג קובץ לאייקון מתאים
    const fileName = transfer.fileName || 'קובץ';
    const fileExt = fileName.split('.').pop()?.toLowerCase() || '';
    let fileIcon = 'fa-file';
    if (['mp4', 'webm', 'avi', 'mov', 'mkv'].includes(fileExt)) fileIcon = 'fa-file-video';
    else if (['mp3', 'm4a', 'wav', 'ogg', 'flac'].includes(fileExt)) fileIcon = 'fa-file-audio';
    else if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(fileExt)) fileIcon = 'fa-file-image';
    else if (['zip', 'rar', '7z', 'tar', 'gz'].includes(fileExt)) fileIcon = 'fa-file-zipper';
    else if (['pdf'].includes(fileExt)) fileIcon = 'fa-file-pdf';

    // בודקים אם כבר קיימת בועה רלוונטית (למשל מהודעת הצ'אט עצמה)
    let bubble = messagesContainer.querySelector(`[data-torrent-transfer="${transferId}"]`);
    let createdBubble = false;

    const ensureProgressSection = (container) => {
      if (!container.querySelector('.torrent-bubble__progress')) {
        const progress = document.createElement('div');
        progress.className = 'torrent-bubble__progress';
        progress.innerHTML = `
          <div class="torrent-bubble__bar">
            <div class="torrent-bubble__bar-inner" style="width: 0%"></div>
          </div>
          <div class="torrent-bubble__stats">
            <span class="torrent-bubble__percent">0%</span>
            <span class="torrent-bubble__speed">ממתין לחיבור...</span>
          </div>
        `;
        container.appendChild(progress);
      }
    };

    if (bubble) {
      console.log('[TORRENT] 🧷 Attaching progress to existing message bubble:', transferId);
      if (!bubble.classList.contains('chat-message')) {
        bubble = bubble.closest('.chat-message') || bubble;
      }
      bubble.classList.add('chat-message--torrent-transfer', directionClass, 'chat-message--torrent-active');
      bubble.classList.remove('chat-message--torrent-completed', 'chat-message--torrent-error');
      const torrentBubble = bubble.querySelector('.torrent-bubble');
      if (torrentBubble) {
        torrentBubble.querySelector('.torrent-bubble__header i')?.classList?.remove('fa-cloud-arrow-up', 'fa-cloud-arrow-down');
        torrentBubble.querySelector('.torrent-bubble__header i')?.classList?.add(actionIcon);
        const actionSpanEl = torrentBubble.querySelector('.torrent-bubble__action');
        if (actionSpanEl) actionSpanEl.textContent = actionText;
        const fileIconEl = torrentBubble.querySelector('.torrent-bubble__file-row > i, .torrent-bubble__file > i');
        if (fileIconEl) fileIconEl.className = `fa-solid ${fileIcon}`;
        ensureProgressSection(torrentBubble);
        if (isOutgoing && !torrentBubble.querySelector('.torrent-bubble__cancel')) {
          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'torrent-bubble__cancel';
          cancelBtn.title = 'בטל';
          cancelBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
          cancelBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            cancelTransfer(transferId);
            bubble.remove();
          });
          torrentBubble.appendChild(cancelBtn);
        }
      }
    } else {
      // אין הודעה קיימת – יוצרים אחת עצמאית (מצב השולח)
      bubble = document.createElement('div');
      createdBubble = true;
      bubble.className = `chat-message ${directionClass} chat-message--torrent-transfer chat-message--torrent-active`;
      bubble.setAttribute('data-torrent-transfer', transferId);
      bubble.innerHTML = `
        <div class="chat-message__content chat-message__content--torrent">
          <div class="torrent-bubble">
            <div class="torrent-bubble__header">
              <i class="fa-solid ${actionIcon}"></i>
              <span class="torrent-bubble__action">${actionText}</span>
            </div>
            <div class="torrent-bubble__file">
              <div class="torrent-bubble__file-row">
                <i class="fa-solid ${fileIcon}"></i>
                <div class="torrent-bubble__file-info">
                  <span class="torrent-bubble__file-name">${fileName}</span>
                  <span class="torrent-bubble__file-size">${formatFileSize(transfer.fileSize || 0)}</span>
                </div>
              </div>
            </div>
            <div class="torrent-bubble__progress">
              <div class="torrent-bubble__bar">
                <div class="torrent-bubble__bar-inner" style="width: 0%"></div>
              </div>
              <div class="torrent-bubble__stats">
                <span class="torrent-bubble__percent">0%</span>
                <span class="torrent-bubble__speed">ממתין לחיבור...</span>
              </div>
            </div>
            ${isOutgoing ? '<button type="button" class="torrent-bubble__cancel" title="בטל"><i class="fa-solid fa-xmark"></i></button>' : ''}
          </div>
          <div class="chat-message__time">${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      `;

      messagesContainer.appendChild(bubble);
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
      console.log('[TORRENT] ✅ Transfer bubble created:', transferId, 'isOutgoing:', isOutgoing);

      if (isOutgoing) {
        bubble.querySelector('.torrent-bubble__cancel')?.addEventListener('click', (e) => {
          e.stopPropagation();
          cancelTransfer(transferId);
          bubble.remove();
        });
      }
    }

    // עדכון התקדמות בבועה
    const updateBubble = (data) => {
      if (data.transferId !== transferId) return;
      
      // בדיקה שהבועה עדיין קיימת ב-DOM
      if (!document.body.contains(bubble)) {
        progressListeners.delete(updateBubble);
        console.log('[TORRENT] ♻️ Bubble removed during rerender, recreating:', transferId);
        // מייצרים מחדש את הבועה וממשיכים לקבל עדכונים
        setTimeout(() => showTransferProgressUI(transferId), 50);
        return;
      }

      const barInner = bubble.querySelector('.torrent-bubble__bar-inner');
      const percent = bubble.querySelector('.torrent-bubble__percent');
      const speed = bubble.querySelector('.torrent-bubble__speed');
      const actionSpan = bubble.querySelector('.torrent-bubble__action');

      // עדכון אחוזים ופס התקדמות
      const progressVal = data.progress || 0;
      if (barInner) barInner.style.width = `${progressVal}%`;
      if (percent) percent.textContent = `${Math.round(progressVal)}%`;
      
      // עדכון מהירות / סטטוס המתנה
      if (speed) {
        const speedVal = data.type === 'send' ? data.uploadSpeed : data.downloadSpeed;
        if (data.status === 'waiting-peer' || (data.type === 'send' && (!data.peers || data.peers === 0) && (!speedVal || speedVal <= 0) && (data.progress || 0) < 1)) {
          speed.textContent = 'ממתין לצד השני...';
          speed.style.color = '#f0b90b';
          speed.style.fontStyle = 'italic';
          bubble.classList.add('chat-message--torrent-active');
        } else if (speedVal && speedVal > 0) {
          speed.textContent = `${formatFileSize(speedVal)}/s`;
          speed.style.color = '';
          speed.style.fontStyle = '';
          // הסרת מצב "ממתין" כשיש התקדמות
          bubble.classList.remove('chat-message--torrent-active');
        } else if (data.peers > 0) {
          speed.textContent = `${data.peers} עמיתים`;
          speed.style.color = '';
          speed.style.fontStyle = '';
        } else if (data.type === 'receive' && (data.progress || 0) > 0 && (data.progress || 0) < 100) {
          speed.textContent = 'מוריד...';
        }
      }
      
      // עדכון טקסט הפעולה
      if (actionSpan) {
        if (data.status === 'downloading') {
          actionSpan.textContent = 'מוריד...';
        } else if (data.status === 'waiting-peer') {
          actionSpan.textContent = isOutgoing ? 'ממתין לצד השני...' : 'ממתין לחיבור...';
        } else if (data.status === 'seeding' || data.status === 'uploading') {
          actionSpan.textContent = 'מעלה...';
        } else if (data.status === 'cancelled') {
          actionSpan.textContent = 'בוטל';
        }
      }

        // סיום מוצלח
      if (data.status === 'completed') {
        bubble.classList.remove('chat-message--torrent-active');
        bubble.classList.add('chat-message--torrent-completed');
        if (actionSpan) actionSpan.textContent = isOutgoing ? 'נשלח ✓' : 'הושלם ✓';
        
        // הסתרת פס ההתקדמות וכפתור הביטול
        const progressDiv = bubble.querySelector('.torrent-bubble__progress');
        const cancelBtn = bubble.querySelector('.torrent-bubble__cancel');
        if (progressDiv) progressDiv.style.display = 'none';
        if (cancelBtn) cancelBtn.style.display = 'none';

        // הוספת כפתור שמירה אם זו הורדה
        if (!isOutgoing) {
          const fileDiv = bubble.querySelector('.torrent-bubble__file');
          const existingBtn = fileDiv?.querySelector('.torrent-bubble__download-btn');
          if (fileDiv && !existingBtn) {
            const magnetURI = transfer.magnetURI || activeTransfers.get(transferId)?.torrent?.magnetURI || '';
            if (magnetURI) {
              const downloadBtn = document.createElement('button');
              downloadBtn.type = 'button';
              downloadBtn.className = 'torrent-bubble__download-btn';
              downloadBtn.setAttribute('data-magnet', magnetURI);
              downloadBtn.setAttribute('data-filename', transfer.fileName || 'file');
              downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i> שמור';
              fileDiv.appendChild(downloadBtn);
            }
          }
        }

        // הסרת הליסנר אחרי השלמה
        progressListeners.delete(updateBubble);
      }

      // ביטול
      if (data.status === 'cancelled') {
        bubble.classList.remove('chat-message--torrent-active');
        bubble.classList.add('chat-message--torrent-cancelled');
        if (actionSpan) actionSpan.textContent = 'בוטל';
        const progressDiv = bubble.querySelector('.torrent-bubble__progress');
        const cancelBtn = bubble.querySelector('.torrent-bubble__cancel');
        if (progressDiv) progressDiv.style.display = 'none';
        if (cancelBtn) cancelBtn.style.display = 'none';
        progressListeners.delete(updateBubble);
        setTimeout(() => { if (bubble.isConnected) bubble.remove(); }, 800);
      }

      // שגיאה
      if (data.status === 'error') {
        bubble.classList.remove('chat-message--torrent-active');
        bubble.classList.add('chat-message--torrent-error');
        if (actionSpan) actionSpan.textContent = 'שגיאה';
        if (speed) {
          speed.textContent = data.error || 'שגיאה בהעברה';
          speed.style.color = '#FF3B30';
          speed.style.fontStyle = '';
        }
        progressListeners.delete(updateBubble);
      }
    };

    progressListeners.add(updateBubble);
    console.log('[TORRENT] 📊 Progress listener added for:', transferId);
  }

  // חלק UI שליחה (webtorrent-transfer.js) – דיאלוג בחירת קובץ לשליחה | HYPER CORE TECH
  function showSendFileDialog(peerPubkey) {
    const existing = document.getElementById('torrentSendDialog');
    if (existing) existing.remove();

    // קבלת שם הנמען
    let recipientName = 'המשתמש';
    if (App.chatState?.contacts) {
      const contact = App.chatState.contacts.get(peerPubkey?.toLowerCase());
      if (contact?.name) recipientName = contact.name;
    }

    const dialog = document.createElement('div');
    dialog.id = 'torrentSendDialog';
    dialog.className = 'torrent-dialog torrent-dialog--send';
    dialog.innerHTML = `
      <div class="torrent-dialog__backdrop"></div>
      <div class="torrent-dialog__content">
        <div class="torrent-dialog__header">
          <i class="fa-solid fa-upload"></i>
          <h3>שליחת קובץ גדול</h3>
        </div>
        <div class="torrent-dialog__body">
          <p>שלח קובץ ישירות אל <strong>${recipientName}</strong></p>
          <div class="torrent-dialog__dropzone" id="torrentDropzone">
            <i class="fa-solid fa-cloud-arrow-up"></i>
            <p>גרור קובץ לכאן או לחץ לבחירה</p>
            <p class="torrent-dialog__dropzone-hint">תומך בקבצים בכל גודל (עד 100GB+)</p>
            <input type="file" id="torrentFileInput" hidden>
          </div>
          <div class="torrent-dialog__selected-file" id="torrentSelectedFile" hidden>
            <i class="fa-solid fa-file"></i>
            <div class="torrent-dialog__selected-info">
              <span class="torrent-dialog__selected-name"></span>
              <span class="torrent-dialog__selected-size"></span>
            </div>
            <button type="button" class="torrent-dialog__selected-remove">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>
        <div class="torrent-dialog__actions">
          <button type="button" class="torrent-dialog__btn torrent-dialog__btn--cancel" data-action="cancel">
            ביטול
          </button>
          <button type="button" class="torrent-dialog__btn torrent-dialog__btn--send" data-action="send" disabled>
            <i class="fa-solid fa-paper-plane"></i> שלח
          </button>
        </div>
      </div>
    `;

    // הוספה לתוך chatPanel כדי לשמור על הצ'אט פתוח
    const chatPanel = document.getElementById('chatPanel');
    if (chatPanel) {
      chatPanel.appendChild(dialog);
    } else {
      document.body.appendChild(dialog);
    }
    
    // מניעת סגירת הצ'אט בלחיצה על הדיאלוג
    dialog.addEventListener('click', (e) => e.stopPropagation());

    const dropzone = dialog.querySelector('#torrentDropzone');
    const fileInput = dialog.querySelector('#torrentFileInput');
    const selectedFileDiv = dialog.querySelector('#torrentSelectedFile');
    const sendBtn = dialog.querySelector('[data-action="send"]');
    const cancelBtn = dialog.querySelector('[data-action="cancel"]');
    const backdrop = dialog.querySelector('.torrent-dialog__backdrop');
    const removeBtn = dialog.querySelector('.torrent-dialog__selected-remove');

    let selectedFile = null;

    // בחירת קובץ
    dropzone?.addEventListener('click', () => fileInput?.click());
    
    fileInput?.addEventListener('change', (e) => {
      if (e.target.files?.[0]) {
        selectFile(e.target.files[0]);
      }
    });

    // גרירה
    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('torrent-dialog__dropzone--dragover');
    });

    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('torrent-dialog__dropzone--dragover');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('torrent-dialog__dropzone--dragover');
      if (e.dataTransfer?.files?.[0]) {
        selectFile(e.dataTransfer.files[0]);
      }
    });

    function selectFile(file) {
      selectedFile = file;
      dropzone.hidden = true;
      selectedFileDiv.hidden = false;
      selectedFileDiv.querySelector('.torrent-dialog__selected-name').textContent = file.name;
      selectedFileDiv.querySelector('.torrent-dialog__selected-size').textContent = formatFileSize(file.size);
      sendBtn.disabled = false;
    }

    removeBtn?.addEventListener('click', () => {
      selectedFile = null;
      dropzone.hidden = false;
      selectedFileDiv.hidden = true;
      sendBtn.disabled = true;
      fileInput.value = '';
    });

    // שליחה
    sendBtn?.addEventListener('click', async () => {
      if (!selectedFile) return;
      
      dialog.remove();
      
      const result = await requestFileTransfer(peerPubkey, selectedFile);
      if (result.success) {
        showTransferProgressUI(result.transferId);
      } else {
        alert('שגיאה בשליחת הקובץ: ' + (result.error || 'Unknown error'));
      }
    });

    // ביטול
    cancelBtn?.addEventListener('click', () => dialog.remove());
    backdrop?.addEventListener('click', () => dialog.remove());
  }

  // חלק הרשמה (webtorrent-transfer.js) – הרשמה לעדכוני התקדמות | HYPER CORE TECH
  function subscribeProgress(callback) {
    progressListeners.add(callback);
    return () => progressListeners.delete(callback);
  }

  // חלק מצב (webtorrent-transfer.js) – קבלת מצב העברות | HYPER CORE TECH
  function getActiveTransfers() {
    return Array.from(activeTransfers.entries()).map(([id, t]) => ({
      transferId: id,
      type: t.type,
      status: t.status,
      fileName: t.fileName,
      fileSize: t.fileSize,
      progress: t.progress,
      magnetURI: t.magnetURI || '',
      peer: t.peer
    }));
  }

  function getPendingRequests() {
    return Array.from(pendingRequests.entries()).map(([id, r]) => ({
      transferId: id,
      fileName: r.fileName,
      fileSize: r.fileSize,
      fromPeer: r.fromPeer
    }));
  }

  // חלק ניקוי (webtorrent-transfer.js) – ניקוי משאבים | HYPER CORE TECH
  function cleanup() {
    activeTransfers.forEach((transfer) => {
      if (transfer.torrent) {
        try {
          transfer.torrent.destroy();
        } catch {}
      }
    });
    activeTransfers.clear();
    pendingRequests.clear();

    // חלק ניקוי UI טורנט (webtorrent-transfer.js) – איפוס מגנטים מסומנים אחרי cleanup כדי לשחרר כפתורי "מוריד..." | HYPER CORE TECH
    if (App._autoStartedTorrentMagnets instanceof Set && App._autoStartedTorrentMagnets.size > 0) {
      App._autoStartedTorrentMagnets.clear();
      if (typeof App.syncTorrentDownloadButtons === 'function') {
        App.syncTorrentDownloadButtons();
      }
    }
    
    if (client) {
      try {
        client.destroy();
      } catch {}
      client = null;
    }
  }

  // חלק זיהוי הודעות (webtorrent-transfer.js) – זיהוי הודעות העברה בצ'אט | HYPER CORE TECH
  function parseTransferMessage(content, fromPeer) {
    try {
      const data = JSON.parse(content);
      if (data?.type === 'torrent-transfer-request') {
        return handleIncomingTransferRequest(fromPeer, data);
      }
    } catch {
      // Not a transfer message
    }
    return false;
  }

  // חלק הורדת קובץ מטורנט (webtorrent-transfer.js) – הורדת קובץ מ-magnet URI עם retry אוטומטי | HYPER CORE TECH
  const DL_MAX_RETRIES = 3;          // מספר ניסיונות הורדה מקסימלי
  const DL_RETRY_DELAY_MS = 3000;    // השהייה בין ניסיונות (ms)
  const DL_CONNECT_TIMEOUT_MS = 30000; // timeout לחיבור ראשוני לפני retry (ms)

  async function downloadTorrentFile(magnetURI, fileName, _attempt) {
    const attempt = _attempt || 1;
    if (attempt === 1 && App.FileSafety && !(await App.FileSafety.confirmDownload(fileName || 'file', ''))) {
      App.syncTorrentDownloadButtons?.();
      return;
    }
    if (!magnetURI) {
      console.error('[TORRENT] No magnet URI provided');
      return;
    }

    // חלק מניעת פתיחה כפולה (webtorrent-transfer.js) – אם כבר יש הורדה פעילה לאותו magnet, לא מתחילים שוב | HYPER CORE TECH
    if (attempt === 1) {
      if (!(App._autoStartedTorrentMagnets instanceof Set)) {
        App._autoStartedTorrentMagnets = new Set();
      }
      App._autoStartedTorrentMagnets.add(magnetURI);
      if (typeof App.syncTorrentDownloadButtons === 'function') {
        App.syncTorrentDownloadButtons();
      }
      const existingTransferId = findActiveTransferByMagnet(magnetURI);
      if (existingTransferId) {
        console.log('[TORRENT] ⏭️ Download already active for magnet, reusing transfer:', existingTransferId);
        showTransferProgressUI(existingTransferId);
        return existingTransferId;
      }
    }

    initClient();
    if (!client) {
      console.error('[TORRENT] Failed to init WebTorrent client');
      clearAutoStartedMagnet(magnetURI, 'download-init-failed');
      return;
    }

    const attemptLabel = DL_MAX_RETRIES > 1 ? ` (${attempt}/${DL_MAX_RETRIES})` : '';
    console.log(`[TORRENT] 📥 הורדה${attemptLabel}:`, typeof App.diagSafeMagnet === 'function' ? App.diagSafeMagnet(magnetURI) : { magnetLength: String(magnetURI || '').length });

    const transferId = 'download_' + Date.now() + '_' + attempt;

    // חלק timeout חיבור (webtorrent-transfer.js) – אם אין peers אחרי X שניות, retry אוטומטי | HYPER CORE TECH
    let connected = false;
    let completed = false;
    const connectTimer = setTimeout(() => {
      if (connected || completed) return;
      console.warn(`[TORRENT] ⏱️ Timeout — לא נמצאו peers אחרי ${DL_CONNECT_TIMEOUT_MS / 1000}s${attemptLabel}`);
      // הריסת הטורנט הנוכחי וניסיון חוזר
      const t = activeTransfers.get(transferId);
      if (t?.torrent) { try { t.torrent.destroy(); } catch {} }
      activeTransfers.delete(transferId);
      if (attempt < DL_MAX_RETRIES) {
        notifyProgress(transferId, { type: 'receive', status: 'retrying', fileName, attempt, maxRetries: DL_MAX_RETRIES });
        setTimeout(() => downloadTorrentFile(magnetURI, fileName, attempt + 1), DL_RETRY_DELAY_MS);
      } else {
        // חלק כשלון הורדה סופי (webtorrent-transfer.js) – הצגת בועת כשלון עם כפתור ניסיון שוב | HYPER CORE TECH
        console.error('[TORRENT] ❌ הורדה נכשלה אחרי', DL_MAX_RETRIES, 'ניסיונות');
        clearAutoStartedMagnet(magnetURI, 'download-timeout-final-fail');
        _showDownloadFailedBubble(magnetURI, fileName);
      }
    }, DL_CONNECT_TIMEOUT_MS);

    // הוספת הטורנט
    if (typeof App.isValidIncomingMagnetURI === 'function' && !App.isValidIncomingMagnetURI(magnetURI)) {
      console.warn('[SECURITY/PARSE_REJECT] kind=magnet reason=invalid_magnet');
      clearTimeout(connectTimer);
      clearAutoStartedMagnet(magnetURI, 'download-bad-magnet');
      _showDownloadFailedBubble(magnetURI, fileName);
      return;
    }
    client.add(magnetURI, {
      announce: CONFIG.trackers,
      maxWebConns: CONFIG.maxConnections
    }, (torrent) => {
      connected = true;
      clearTimeout(connectTimer);
      console.log(`[TORRENT] ✅ Torrent added${attemptLabel}, files:`, torrent.files.length);

      activeTransfers.set(transferId, {
        torrent,
        type: 'receive',
        magnetURI,
        fileName: fileName || torrent.files[0]?.name || 'file',
        fileSize: torrent.length,
        status: 'downloading'
      });

      // הצגת התקדמות בבועת הודעה
      showTransferProgressUI(transferId);

      // עדכון התקדמות
      torrent.on('download', () => {
        const progress = Math.round(torrent.progress * 100);
        notifyProgress(transferId, {
          type: 'receive',
          status: 'downloading',
          progress,
          downloadSpeed: torrent.downloadSpeed,
          peers: torrent.numPeers,
          timeRemaining: torrent.timeRemaining,
          downloaded: torrent.downloaded,
          total: torrent.length
        });
      });

      // סיום הורדה
      torrent.on('done', () => {
        completed = true;
        console.log('[TORRENT] ✅ הורדה הושלמה!');

        const file = torrent.files[0];
        if (file) {
          file.getBlobURL((err, url) => {
            if (err) {
              console.error('[TORRENT] Failed to get blob URL:', err);
              return;
            }
            const t = activeTransfers.get(transferId);
            if (t) t.blobUrl = url;
            registerTorrentBlob(magnetURI, url, fileName || file.name);
            // שמירה למכשיר רק בלחיצה ידנית על כפתור — כאן רק רושמים blob; אם זו בקשת כפתור נשמור פעם אחת | HYPER CORE TECH
            if (typeof App.downloadChatMedia === 'function') {
              App.downloadChatMedia(url, fileName || file.name);
            } else {
              downloadFile(url, fileName || file.name);
            }
            notifyProgress(transferId, {
              type: 'receive',
              status: 'completed',
              progress: 100,
              fileName,
              blobUrl: url,
              magnetURI,
            });
          });
        } else {
          notifyProgress(transferId, { type: 'receive', status: 'completed', progress: 100, fileName });
        }

        setTimeout(() => {
          activeTransfers.delete(transferId);
          try { torrent.destroy(); } catch (_) {}
          clearAutoStartedMagnet(magnetURI, 'download-completed');
        }, 5000);
      });

      torrent.on('error', (err) => {
        console.error(`[TORRENT] ❌ שגיאת הורדה${attemptLabel}:`, err);
        clearTimeout(connectTimer);
        const t = activeTransfers.get(transferId);
        if (t?.torrent) { try { t.torrent.destroy(); } catch {} }
        activeTransfers.delete(transferId);
        if (attempt < DL_MAX_RETRIES) {
          notifyProgress(transferId, { type: 'receive', status: 'retrying', fileName, attempt, maxRetries: DL_MAX_RETRIES, error: err.message });
          setTimeout(() => downloadTorrentFile(magnetURI, fileName, attempt + 1), DL_RETRY_DELAY_MS);
        } else {
          clearAutoStartedMagnet(magnetURI, 'download-error-final-fail');
          _showDownloadFailedBubble(magnetURI, fileName);
        }
      });
    });
  }

  // חלק בועת כשלון הורדה (webtorrent-transfer.js) – הצגת בועה עם כפתור 'ניסיון שוב' בצד המקבל | HYPER CORE TECH
  function _showDownloadFailedBubble(magnetURI, fileName) {
    const container = document.getElementById('chatMessages');
    if (!container) return;
    const bubble = document.createElement('div');
    bubble.className = 'chat-message chat-message--incoming chat-message--torrent-failed';
    const safeName = typeof App.escapeHtml === 'function' ? App.escapeHtml(fileName || 'קובץ') : (fileName || 'קובץ');
    const safeMagnet = typeof App.escapeHtml === 'function' ? App.escapeHtml(magnetURI) : magnetURI;
    bubble.innerHTML = `
      <div class="chat-message__content chat-message__content--torrent">
        <div class="torrent-bubble torrent-bubble--failed">
          <div class="torrent-bubble__header"><i class="fa-solid fa-triangle-exclamation"></i> <span class="torrent-bubble__action">ההורדה נכשלה</span></div>
          <div class="torrent-bubble__file">
            <div class="torrent-bubble__file-row">
              <i class="fa-solid fa-file"></i>
              <div class="torrent-bubble__file-info">
                <span class="torrent-bubble__file-name">${safeName}</span>
                <span class="torrent-bubble__file-size" style="color:#e74c3c;">לא ניתן להוריד כרגע</span>
              </div>
            </div>
          </div>
          <button type="button" class="torrent-bubble__retry-btn" data-retry-magnet="${safeMagnet}" data-retry-filename="${safeName}">
            <i class="fa-solid fa-rotate-right"></i> ניסיון שוב
          </button>
        </div>
        <div class="chat-message__time">${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
    `;
    container.appendChild(bubble);
    container.scrollTop = container.scrollHeight;
  }

  // חשיפה גלובלית לשימוש מ-chat-ui.js
  App.downloadTorrentFile = downloadTorrentFile;

  // חלק ייצוא (webtorrent-transfer.js) – ייצוא API | HYPER CORE TECH
  App.torrentTransfer = {
    init: initClient,
    sendFile: showSendFileDialog,
    requestTransfer: requestFileTransfer,
    seedOnly: seedFile,              // seed בלבד — ללא UI ובלי שליחת הודעה (לשימוש fallbackToTorrent)
    approveTransfer,
    rejectTransfer,
    cancelTransfer,
    subscribeProgress,
    getActiveTransfers,
    getPendingRequests,
    parseTransferMessage,
    handleIncomingRequest: handleIncomingTransferRequest,
    cleanup,
    formatFileSize,
    formatTime
  };

  // אתחול בטעינת הדף
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initClient);
  } else {
    initClient();
  }

  console.log('[TORRENT] WebTorrent transfer module loaded');
})(window);
