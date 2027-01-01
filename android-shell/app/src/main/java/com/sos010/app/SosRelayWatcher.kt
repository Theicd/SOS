package com.sos010.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * מאזין Nostr מקורי בתוך שירות הרקע –
 * הודעות (1050) + Gift Wrap 1059 (opaque wake) + legacy 25050 READ-ONLY.
 * P2P (25055) רק כשהכרטיס סגור: הבקשה מעירה את הדף הנסתר (SosBackgroundPage).
 */
class SosRelayWatcher(private val appContext: Context) {

    private val client = OkHttpClient.Builder()
        .pingInterval(50, TimeUnit.SECONDS)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val sockets = ConcurrentHashMap<String, WebSocket>()
    /** When each server was last heard (elapsedRealtime, which also counts the time the phone slept). */
    private val lastRx = ConcurrentHashMap<String, Long>()
    private var netCallback: ConnectivityManager.NetworkCallback? = null
    private var lastNetwork: Network? = null
    private val seenIds = ConcurrentHashMap.newKeySet<String>()
    private val running = AtomicBoolean(false)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var lastNotifyAt = 0L
    private var lastCallNotifyAt = 0L
    private var lastSecureWakeAt = 0L
    private var secureWakeWindowStart = 0L
    private var secureWakeCount = 0
    private var secureWarmInFlight = false
    private val opaqueWakeSeen = LinkedHashSet<String>()

    fun start() {
        val pubkey = SosSessionStore.getPubkey(appContext)
        if (pubkey.length != 64) {
            Log.w(TAG, "no pubkey – relay watcher idle")
            SosDebugLog.w("relay", "no pubkey – idle")
            stop()
            return
        }
        SosSecureWrapHandledStore.prune(appContext)
        watchNetwork()
        SosWakeCheckReceiver.schedule(appContext)
        // Idempotent: אם כבר רץ – רק משלימים ריליים חסרים, בלי לנתק סוקטים חיים | HYPER CORE TECH
        if (!running.compareAndSet(false, true)) {
            var missing = 0
            relays().forEach { url ->
                if (!sockets.containsKey(url) && mayTryNow(url)) {
                    missing++
                    connectRelay(url, pubkey)
                }
            }
            if (missing > 0) {
                SosDebugLog.i("relay", "ensure missing=$missing pubkey=redacted")
            }
            maybeRecoverPendingSecureWake()
            return
        }
        Log.i(TAG, "starting watcher")
        SosDebugLog.i("relay", "start watcher")
        relays().forEach { url -> connectRelay(url, pubkey) }
        maybeRecoverPendingSecureWake()
    }

    private fun relays(): List<String> = SosSessionStore.getRelays(appContext).ifEmpty { RELAYS }

    /** A new network (Wi-Fi to mobile, back from flight mode): the old connections are dead, open new ones now. */
    private fun watchNetwork() {
        if (netCallback != null) return
        try {
            val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    val changed = lastNetwork != null && lastNetwork != network
                    lastNetwork = network
                    mainHandler.post { reconnectNow(if (changed) "network-changed" else "network", dropAll = changed) }
                    // A moment later the phone knows whether this network is Wi-Fi and really works
                    mainHandler.postDelayed({ SosBackgroundPage.update(appContext) }, 3_000L)
                }

                override fun onLost(network: Network) {
                    SosBackgroundPage.update(appContext)
                }
            }
            cm.registerDefaultNetworkCallback(cb)
            netCallback = cb
        } catch (err: Exception) {
            SosDebugLog.w("relay", "network watch failed: ${err.message}")
        }
    }

    private fun reconnectNow(reason: String, dropAll: Boolean) {
        if (!running.get()) return
        val pubkey = SosSessionStore.getPubkey(appContext)
        if (pubkey.length != 64) return
        if (reason != "wake-check") {
            failCounts.clear()
            nextTryAt.clear()
        }
        val wanted = relays()
        val old = if (dropAll) sockets.keys.toList() else sockets.keys.filter { it !in wanted }
        old.forEach { url -> sockets.remove(url)?.let { ws -> runCatching { ws.cancel() } } }
        val missing = wanted.filter { !sockets.containsKey(it) && mayTryNow(it) }
        missing.forEach { connectRelay(it, pubkey) }
        if (missing.isNotEmpty()) {
            SosDebugLog.i("relay", "reconnect $reason n=${missing.size}")
            Log.i(TAG, "RECONNECT $reason n=${missing.size}")
        }
    }

    /**
     * Called by the alarm while the phone sleeps. Every server is asked a tiny question; one that does not
     * answer in time is replaced by a new connection. A connection can die in sleep without any notice.
     */
    fun wakeCheck(done: () -> Unit) {
        mainHandler.post {
            if (!running.get()) {
                start()
                mainHandler.postDelayed(done, 8_000L)
                return@post
            }
            reconnectNow("wake-check", dropAll = false)
            val askedAt = SystemClock.elapsedRealtime()
            val asked = HashMap(sockets)
            val probe = JSONArray().put("REQ").put("sos-bg-check")
                .put(JSONObject().put("kinds", JSONArray().put(GIFT_WRAP_KIND)).put("limit", 1).put("since", System.currentTimeMillis() / 1000L + 3600L))
                .toString()
            asked.values.forEach { ws -> runCatching { ws.send(probe) } }
            mainHandler.postDelayed({
                var dead = 0
                asked.forEach { (url, ws) ->
                    if ((lastRx[url] ?: 0L) < askedAt && sockets[url] === ws) {
                        dead++
                        sockets.remove(url)
                        runCatching { ws.cancel() }
                    }
                }
                if (dead > 0) reconnectNow("no-answer", dropAll = false)
                SosDebugLog.i("relay", "wake check asked=${asked.size} dead=$dead")
                Log.i(TAG, "WAKE_CHECK asked=${asked.size} dead=$dead")
                mainHandler.postDelayed(done, if (dead > 0) 8_000L else 500L)
            }, 8_000L)
        }
    }

    fun stop() {
        SosWakeCheckReceiver.cancel(appContext)
        running.set(false)
        stopSocketsOnly()
        CallSoundHelper.stopAll()
    }

    private fun stopSocketsOnly() {
        sockets.values.forEach { runCatching { it.close(1000, "stop") } }
        sockets.clear()
    }

    private fun connectRelay(url: String, pubkey: String) {
        if (!running.get()) return
        val request = Request.Builder().url(url).build()
        val ws = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                sockets[url] = webSocket
                failCounts[url] = 0
                nextTryAt.remove(url)
                val nowSec = System.currentTimeMillis() / 1000L
                // Everything since this phone was last connected, up to a day: a message that was sent
                // while it was offline must still sound. markAnnounced keeps old ones silent.
                val heard = SosSessionStore.getLastHeard(appContext)
                val sinceChat = if (heard <= 0L) nowSec - 30 else minOf(nowSec - 30, maxOf(heard - 60, nowSec - 86_400L))
                // Gift-wrap outer created_at is privacy-randomized up to ~2 days past.
                val sinceSecure = nowSec - (2L * 24L * 60L * 60L) - 120L
                val filterYala = JSONObject()
                    .put("kinds", JSONArray().put(CHAT_KIND))
                    .put("#p", JSONArray().put(pubkey))
                    .put("#t", JSONArray().put(CHAT_TAG))
                    .put("since", sinceChat)
                val filterNet = JSONObject()
                    .put("kinds", JSONArray().put(CHAT_KIND))
                    .put("#p", JSONArray().put(pubkey))
                    .put("#t", JSONArray().put(NETWORK_TAG).also { if (SosCommunity.networkTag.isNotEmpty()) it.put(SosCommunity.networkTag) })
                    .put("since", sinceChat)
                val filterSecureCalls = JSONObject()
                    .put("kinds", JSONArray().put(GIFT_WRAP_KIND))
                    .put("#p", JSONArray().put(pubkey))
                    .put("since", sinceSecure)
                // LEGACY_READ_ONLY: direct kind 25050 from already-deployed clients.
                val filterLegacyCalls = JSONObject()
                    .put("kinds", JSONArray().put(CALL_KIND))
                    .put("#p", JSONArray().put(pubkey))
                    .put("since", sinceChat)
                // Subscription id must NOT embed pubkey prefix (relay-visible).
                val req = JSONArray()
                    .put("REQ")
                    .put("sos-bg-secure")
                    .put(filterYala)
                    .put(filterNet)
                    .put(filterSecureCalls)
                    .put(filterLegacyCalls)
                webSocket.send(req.toString())
                linksLive.remove(url)
                if (linksWatched) webSocket.send(linksRequest(pubkey))
                Log.i(TAG, "subscribed chat+secure-calls on $url")
                SosDebugLog.i("relay", "subscribed $url")
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                lastRx[url] = SystemClock.elapsedRealtime()
                if (text.startsWith("[\"EVENT\"")) holdAwake()
                handleMessage(text, pubkey, url)
                if (text.startsWith("[\"EOSE\"")) {
                    if (text.contains(LINKS_SUB)) linksLive.add(url)
                    noteHeard()
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                // A connection that was already replaced must not take the new one down with it.
                if (!sockets.remove(url, webSocket)) return
                scheduleReconnect(url, pubkey)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                Log.w(TAG, "relay fail $url: ${t.message}")
                SosDebugLog.w("relay", "fail $url: ${t.message}")
                if (!sockets.remove(url, webSocket)) return
                scheduleReconnect(url, pubkey)
            }
        })
        sockets[url] = ws
    }

    private var heardSavedAt = 0L

    private fun noteHeard() {
        val now = System.currentTimeMillis()
        if (now - heardSavedAt < 20_000L) return
        heardSavedAt = now
        SosSessionStore.setLastHeard(appContext, now / 1000L)
    }

    private var eventLock: PowerManager.WakeLock? = null

    /** The phone may fall asleep again right after a message arrived, before it was shown. */
    private fun holdAwake() {
        try {
            val lock = eventLock ?: (appContext.getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sos:incoming")
                .also { it.setReferenceCounted(false); eventLock = it }
            lock.acquire(10_000L)
        } catch (_: Exception) {
        }
    }

    private val failCounts = ConcurrentHashMap<String, Int>()
    private val BACKOFF_MS = longArrayOf(2_000L, 5_000L, 15_000L, 30_000L, 60_000L)
    private val nextTryAt = ConcurrentHashMap<String, Long>()

    private fun mayTryNow(url: String): Boolean = SystemClock.elapsedRealtime() >= (nextTryAt[url] ?: 0L)

    /** Another server answered lately, so the network is fine and it is this server that is down. */
    private fun othersWork(url: String): Boolean {
        val now = SystemClock.elapsedRealtime()
        return lastRx.any { (u, at) -> u != url && sockets.containsKey(u) && now - at < 15 * 60_000L }
    }

    private fun scheduleReconnect(url: String, pubkey: String) {
        if (!running.get()) return
        val n = failCounts.getOrDefault(url, 0)
        val base = if (n >= BACKOFF_MS.size && othersWork(url)) 30 * 60_000L
            else BACKOFF_MS[n.coerceAtMost(BACKOFF_MS.lastIndex)]
        val jitter = (Math.random() * 400).toLong()
        failCounts[url] = n + 1
        nextTryAt[url] = SystemClock.elapsedRealtime() + base
        mainHandler.postDelayed({
            if (running.get() && !sockets.containsKey(url)) {
                connectRelay(url, pubkey)
            }
        }, base + jitter)
    }

    /** Servers where the old signals were already told, so what comes now is new. */
    private val linksLive = ConcurrentHashMap.newKeySet<String>()

    /** Only what is addressed to this user. The app's own page asks for it by itself, so it is asked here only while the app is closed. */
    private fun linksRequest(pubkey: String): String = JSONArray().put("REQ").put(LINKS_SUB)
        .put(
            JSONObject()
                .put("kinds", JSONArray().put(P2P_KIND))
                .put("#p", JSONArray().put(pubkey))
                .put("since", System.currentTimeMillis() / 1000L - 3600L)
        ).toString()

    private fun linksChanged(on: Boolean) {
        val pubkey = SosSessionStore.getPubkey(appContext)
        if (pubkey.length != 64) return
        val text = if (on) linksRequest(pubkey) else JSONArray().put("CLOSE").put(LINKS_SUB).toString()
        linksLive.clear()
        sockets.values.forEach { ws -> runCatching { ws.send(text) } }
    }

    /** Somebody asks for a direct link or sends a file while the app is closed. */
    private fun handleLinkSignal(author: String, signalType: String, event: JSONObject, url: String) {
        if (!linksWatched || !signalType.startsWith("dc-")) return
        val age = System.currentTimeMillis() / 1000L - event.optLong("created_at")
        if (!linksLive.contains(url) && age > 60L) return
        if (event.toString().length > 200_000) return
        SosBackgroundPage.signal(appContext, author, event.toString())
    }

    private fun handleMessage(text: String, selfPubkey: String, url: String) {
        try {
            val arr = JSONArray(text)
            if (arr.length() < 3) return
            if (arr.optString(0) != "EVENT") return
            val event = arr.optJSONObject(2) ?: return
            val id = event.optString("id")
            val author = event.optString("pubkey").lowercase()
            val kind = event.optInt("kind")
            if (author.isBlank()) return
            if (id.isNotBlank() && !seenIds.add(id)) return
            trimSeen()

            // פרופיל kind:0 – שמירה לקאש ועדכון כרטיס התראה | HYPER CORE TECH
            if (kind == 0) {
                handleProfileEvent(author, event.optString("content").orEmpty())
                return
            }

            if (author == selfPubkey) return

            val tags = event.optJSONArray("tags") ?: return
            var addressedToMe = false
            var signalType = ""
            for (i in 0 until tags.length()) {
                val tag = tags.optJSONArray(i) ?: continue
                val k = tag.optString(0)
                val v = tag.optString(1)
                if (k == "p" && v.equals(selfPubkey, true)) addressedToMe = true
                if (k == "type") signalType = v
            }
            if (!addressedToMe) return

            when (kind) {
                CHAT_KIND -> notifyChat(author, event.optString("content").orEmpty(), id)
                GIFT_WRAP_KIND -> handleSecureGiftWrap(event, id)
                CALL_KIND -> handleCallSignal(author, signalType, event) // LEGACY_READ_ONLY
                P2P_KIND -> handleLinkSignal(author, signalType, event, url)
            }
        } catch (err: Exception) {
            Log.w(TAG, "parse fail: ${err.message}")
        }
    }

    private fun handleProfileEvent(author: String, content: String) {
        if (content.isBlank()) return
        try {
            val meta = JSONObject(content)
            val name = meta.optString("display_name").ifBlank { meta.optString("name") }.trim()
            val picture = meta.optString("picture").trim()
            if (name.isEmpty() && picture.isEmpty()) return
            SosContactCache.put(appContext, author, name, picture)
            NotificationHelper.updatePeerProfile(appContext, author, name, picture)
            Log.i(TAG, "profile cached redacted nameLen=${name.length}")
        } catch (err: Exception) {
            Log.w(TAG, "profile parse fail: ${err.message}")
        }
    }

    private fun requestProfile(author: String) {
        if (author.length != 64) return
        val filter = JSONObject()
            .put("kinds", JSONArray().put(0))
            .put("authors", JSONArray().put(author))
            .put("limit", 1)
        val req = JSONArray()
            .put("REQ")
            .put("sos-prof-req")
            .put(filter)
            .toString()
        sockets.values.forEach { ws ->
            runCatching { ws.send(req) }
        }
    }

    private fun notifyChat(author: String, rawContent: String, eventId: String) {
        if (!SosSessionStore.markAnnounced(appContext, eventId)) return
        // כשהממשק פתוח – ה-Web מטפל בהתראות (מונע כפילות צליל/כרטיס)
        if (MainActivity.isHostAlive) {
            SosDebugLog.i("relay", "chat skip hostAlive id=${eventId.take(10)} from=redacted")
            return
        }

        val raw = rawContent.trim()
        val preview = when {
            raw.isBlank() -> "הודעה חדשה"
            raw.startsWith("{") -> "הודעה / קובץ"
            // An encrypted message: nobody can read it here
            raw.length > 40 && !raw.contains(' ') -> "הודעה חדשה"
            raw.length > 120 -> raw.take(117) + "…"
            else -> raw
        }
        val cached = SosContactCache.get(appContext, author)
        val senderLabel = when {
            !cached?.name.isNullOrBlank() && !cached!!.name.startsWith("משתמש ") -> cached.name
            else -> "משתמש"
        }

        SosDebugLog.i("relay", "chat NOTIFY redacted")
        NotificationHelper.showMessage(
            appContext,
            senderLabel,
            preview,
            SosCommunity.page("videos.html?chat=$author"),
            "chat-$author",
            eventId = eventId,
            peerKey = author,
            pictureUrl = cached?.picture
        )
        // לא מרימים Native WebRTC על הודעת צ'אט – שומרים את תהליך ההתראות חי | HYPER CORE TECH
        // אם אין שם אמיתי בקאש – מבקשים kind:0 מהריליי ומעדכנים את הכרטיס | HYPER CORE TECH
        if (cached?.name.isNullOrBlank() || cached!!.name.startsWith("משתמש ")) {
            requestProfile(author)
        } else if (cached.picture.isBlank()) {
            requestProfile(author)
        }
        lastNotifyAt = System.currentTimeMillis()
        Log.i(TAG, "chat notify from redacted as $senderLabel")
    }

    fun publish(event: JSONObject) {
        val msg = JSONArray().put("EVENT").put(event).toString()
        sockets.values.forEach { ws ->
            runCatching { ws.send(msg) }
        }
    }

    /**
     * Opaque kind 1059 wake ONLY.
     * Must NOT ring / show call UI until JS authenticates sos-call-signal + offer.
     * Always enqueue (bounded); Activity wake is rate-limited separately so stale
     * historical wraps cannot starve a fresh offer sitting in the queue.
     */
    private fun handleSecureGiftWrap(event: JSONObject, eventId: String) {
        val id = eventId.ifBlank { event.optString("id") }.trim().lowercase()
        if (id.length < 8) return

        // Durable HANDLED — Relay replay after process restart must not wake WebView.
        if (SosSecureWrapHandledStore.isHandled(appContext, id)) {
            rememberOpaqueWakeId(id)
            Log.i(TAG, "SECURE_WAKE_REPLAY_DROP")
            SosDebugLog.i("relay", "SECURE_WAKE_REPLAY_DROP")
            return
        }

        // Already queued (pending, not yet drained) — no second wake.
        if (SosPendingCallStore.containsSecureWrap(appContext, id) || opaqueWakeSeen.contains(id)) {
            rememberOpaqueWakeId(id)
            Log.i(TAG, "SECURE_WAKE_PENDING_DUP")
            SosDebugLog.i("relay", "SECURE_WAKE_PENDING_DUP")
            return
        }

        val queued = try {
            SosPendingCallStore.enqueueSecureWrap(appContext, event.toString())
        } catch (err: Exception) {
            Log.w(TAG, "enqueue secure wrap failed: ${err.message}")
            false
        }
        if (!queued) {
            // Race: became handled or pending between checks.
            if (SosSecureWrapHandledStore.isHandled(appContext, id)) {
                Log.i(TAG, "SECURE_WAKE_REPLAY_DROP")
                SosDebugLog.i("relay", "SECURE_WAKE_REPLAY_DROP")
            } else {
                Log.i(TAG, "SECURE_WAKE_PENDING_DUP")
                SosDebugLog.i("relay", "SECURE_WAKE_PENDING_DUP")
            }
            return
        }
        rememberOpaqueWakeId(id)
        Log.i(TAG, "SECURE_WAKE_NEW")
        SosDebugLog.i("relay", "SECURE_WAKE_NEW")
        Log.i(TAG, "SECURE_WAKE_QUEUED")
        SosDebugLog.i("relay", "SECURE_WAKE_QUEUED")
        verifySecureWrapsNative()
    }

    /**
     * Process restart recovery: pending encrypted wraps must not depend on
     * Relay replaying a duplicate as the only wake trigger.
     */
    private fun maybeRecoverPendingSecureWake() {
        mainHandler.post {
            try {
                val pending = SosPendingCallStore.peekSecureWrapCount(appContext)
                if (pending <= 0) return@post
                if (MainActivity.isHostAlive) return@post
                if (secureWarmInFlight || SecureCallWakeActivity.isLaunchInFlight()) return@post
                Log.i(TAG, "SECURE_WAKE_RECOVERY_PENDING")
                SosDebugLog.i("relay", "SECURE_WAKE_RECOVERY_PENDING")
                verifySecureWrapsNative()
            } catch (err: Exception) {
                Log.w(TAG, "secure recovery wake failed: ${err.message}")
            }
        }
    }

    private fun verifySecureWrapsNative() {
        // Offer ring must NOT wait for onPause / hostAlive=false / recovery.
        // A live WebView does not prove the JS 1059 subscription processed this wrap.
        Log.i(TAG, "CALL_NATIVE_OFFER_FASTPATH_START")
        SosDebugLog.i("relay", "CALL_NATIVE_OFFER_FASTPATH_START")
        try {
            SosNativeCallVerifier.processPending(appContext)
            Log.i(TAG, "CALL_NATIVE_OFFER_FASTPATH_OK")
            SosDebugLog.i("relay", "CALL_NATIVE_OFFER_FASTPATH_OK")
        } catch (err: Exception) {
            Log.w(TAG, "native verifier failed: ${err.message}")
        }
        // Live WebView still drains answer/candidate via the same pending queue.
        if (MainActivity.isHostAlive) {
            Log.i(TAG, "CALL_NATIVE_HANDOFF_REV=2")
            SosDebugLog.i("relay", "CALL_NATIVE_HANDOFF_REV=2")
            MainActivity.notifySecurePendingAvailable(appContext)
        }
    }

    private fun rememberOpaqueWakeId(id: String) {
        opaqueWakeSeen.add(id)
        while (opaqueWakeSeen.size > 200) {
            val first = opaqueWakeSeen.iterator().next()
            opaqueWakeSeen.remove(first)
        }
    }

    /** Max ~6 Activity wakes / minute. Queue enqueue is NOT gated by this. */
    private fun allowSecureWake(): Boolean {
        val now = System.currentTimeMillis()
        if (now - secureWakeWindowStart > 60_000L) {
            secureWakeWindowStart = now
            secureWakeCount = 0
        }
        if (secureWakeCount >= 6) return false
        if (now - lastSecureWakeAt < 800L) return false
        secureWakeCount++
        return true
    }

    private fun handleCallSignal(author: String, signalType: String, event: JSONObject) {
        when (signalType) {
            "offer", "v-offer" -> {
                val now = System.currentTimeMillis()
                val eventId = event.optString("id")
                val createdAt = event.optLong("created_at", 0L)
                if (SosIncomingCallSession.isOfferTooOld(createdAt)) {
                    Log.i(TAG, "stale offer from redacted age>${SosIncomingCallSession.MAX_OFFER_AGE_SEC}s")
                    SosIncomingCallSession.rememberHandledOffer(appContext, eventId)
                    return
                }
                if (SosIncomingCallSession.isHandledOffer(appContext, eventId)) {
                    Log.i(TAG, "already-handled offer redacted")
                    return
                }
                if (SosIncomingCallSession.isReplayOfEndedCall(appContext, author, createdAt)) {
                    SosIncomingCallSession.rememberHandledOffer(appContext, eventId)
                    Log.i(TAG, "replay after hangup redacted")
                    SosDebugLog.i("relay", "call skip ended-replay from=redacted")
                    return
                }
                // אותה שיחה כבר מצלצלת/בשיחה – לא לפתוח התראה שוב | HYPER CORE TECH
                val isVideo = signalType == "v-offer"
                val callType = if (isVideo) "video" else "voice"
                try {
                    SosPendingCallStore.saveRawEvent(appContext, author, callType, event.toString())
                } catch (err: Exception) {
                    Log.w(TAG, "save raw offer failed: ${err.message}")
                }
                if (SosIncomingCallSession.isSameActiveCall(appContext, author)) {
                    SosIncomingCallSession.rememberHandledOffer(appContext, eventId)
                    Log.i(TAG, "duplicate active offer from redacted (raw refreshed)")
                    return
                }
                if (now - lastCallNotifyAt < 1500L) return
                lastCallNotifyAt = now
                val title = if (isVideo) "שיחת וידאו נכנסת" else "שיחה קולית נכנסת"
                val caller = SosContactCache.displayName(appContext, author, "מישהו")
                val openUrl = SosCallUrls.acceptPage(callType)

                // גם כשהממשק פתוח – אם המסך כבוי/ברקע isHostAlive=false.
                // כשהממשק בחזית: Web מציג דיאלוג; לא מסמנים handled כאן כדי לא לחסום FSI אם עוברים לרקע בזמן צלצול | HYPER CORE TECH
                if (MainActivity.isHostAlive) {
                    Log.i(TAG, "host alive – web handles UI, raw offer cached")
                    SosDebugLog.i("relay", "call skip hostAlive from=redacted")
                    return
                }

                // מסמנים את ה-offer כדי שריליי/reconnect אחרי ניתוק לא יצלצלו שוב | HYPER CORE TECH
                SosIncomingCallSession.rememberHandledOffer(appContext, eventId)

                // מחממים WebView ברקע בזמן צלצול – ענה יהיה מהיר | HYPER CORE TECH
                SosDebugLog.i("relay", "incoming $callType from=redacted → notify+warm")
                MainActivity.warmHostForIncomingCall(appContext, author, callType)

                NotificationHelper.showIncomingCall(
                    appContext,
                    title,
                    "$caller מתקשר אליך ב-SOS",
                    openUrl,
                    callType,
                    peerPubkey = author,
                    callerName = caller
                )
                if (caller == "מישהו") requestProfile(author)
                Log.i(TAG, "incoming $callType from redacted")
            }
            "disconnect", "v-disconnect" -> {
                val offerId = SosPendingCallStore.extractEventId(appContext)
                SosIncomingCallSession.rememberHandledOffer(appContext, offerId)
                SosIncomingCallSession.markRemoteEnded(appContext, author)
                SosPendingCallStore.clear(appContext)
                NotificationHelper.cancelIncomingCall(appContext)
                CallSoundHelper.stopAll()
                IncomingCallActivity.dismiss(appContext, author)
                Log.i(TAG, "remote hangup from redacted")
            }
        }
    }

    private fun trimSeen() {
        if (seenIds.size <= 300) return
        val extra = seenIds.size - 200
        val it = seenIds.iterator()
        var removed = 0
        while (it.hasNext() && removed < extra) {
            it.next()
            it.remove()
            removed++
        }
    }

    companion object {
        private const val TAG = "SosRelayWatcher"
        private const val CHAT_KIND = 1050
        private const val P2P_KIND = 25055
        private const val LINKS_SUB = "sos-bg-link"
        private const val CALL_KIND = 25050 // LEGACY_READ_ONLY
        private const val GIFT_WRAP_KIND = 1059
        private const val CHAT_TAG = "yalachat"
        private const val NETWORK_TAG = "israel-network"

        private val RELAYS = listOf(
            "wss://relay.snort.social",
            "wss://nos.lol",
            "wss://nostr-relay.xbytez.io",
            "wss://nostr.satsmonitor.org",
        )

        @Volatile
        private var instance: SosRelayWatcher? = null

        fun ensureStarted(context: Context) {
            val app = context.applicationContext
            val watcher = instance ?: SosRelayWatcher(app).also { instance = it }
            watcher.start()
        }

        @Volatile
        private var linksWatched = false

        fun watchLinks(on: Boolean) {
            if (linksWatched == on) return
            linksWatched = on
            val w = instance ?: return
            w.mainHandler.post { w.linksChanged(on) }
        }

        fun relaysChanged(context: Context) {
            ensureStarted(context)
            val w = instance ?: return
            w.mainHandler.post { w.reconnectNow("server-list", dropAll = false) }
        }

        fun runWakeCheck(context: Context, done: () -> Unit) {
            ensureStarted(context)
            val w = instance
            if (w == null) done() else w.wakeCheck(done)
        }

        fun clearSecureWarmInFlight() {
            instance?.secureWarmInFlight = false
            SecureCallWakeActivity.clearLaunchInFlight()
        }

        fun stopAll() {
            instance?.stop()
        }

        fun publishEvent(context: Context, event: JSONObject) {
            ensureStarted(context)
            instance?.publish(event)
        }
    }
}
