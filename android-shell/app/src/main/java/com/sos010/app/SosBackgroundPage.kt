package com.sos010.app

import android.annotation.SuppressLint
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * While the app is closed: a page without a screen that brings the next posts to the device and gives them to other users.
 * That runs only on Wi-Fi, with enough battery, and never together with the app's own page.
 * The same page answers a contact who sends a file or asks for a direct link, on any network, for as long as that takes.
 */
object SosBackgroundPage {
    private const val TAG = "SosBackground"
    private const val START_AFTER_MS = 15_000L
    private const val WORK_LOCK_MS = 3 * 60_000L
    private const val MIN_BATTERY = 30
    private const val CHAT_MS = 60_000L
    private const val CHAT_BUSY_MS = 150_000L
    private const val MAX_STARTS_PER_HOUR = 30
    private const val REFUSED_MS = 24 * 3600_000L
    private val FILE_PATH = Regex("/[0-9a-f]{64}(\\.[a-z0-9]{1,5})?$")

    private val main = Handler(Looper.getMainLooper())
    private var page: WebView? = null
    private var starting: Runnable? = null
    private var lock: PowerManager.WakeLock? = null

    private val signals = ArrayDeque<String>()
    private val refused = java.util.concurrent.ConcurrentHashMap<String, Long>()
    private val chatStarts = ArrayDeque<Long>()
    private var chatUntil = 0L
    private var chatLock: PowerManager.WakeLock? = null
    private var appContext: Context? = null
    private val chatOver = Runnable { appContext?.let { if (page != null && !wanted(it)) stopNow("chat-done") } }

    /** Wi-Fi (not counted data), battery above 30% or charging, no power saving, no call. */
    fun mayWork(context: Context): Boolean {
        return try {
            val app = context.applicationContext
            val cm = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) return false
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return false
            if ((app.getSystemService(Context.POWER_SERVICE) as PowerManager).isPowerSaveMode) return false
            val battery = app.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            if (!battery.isCharging && battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) < MIN_BATTERY) return false
            !SosIncomingCallSession.isAnsweredPhase(app)
        } catch (_: Exception) {
            false
        }
    }

    /** Called whenever something changed: the app was closed, the network changed, or the phone woke for a moment. */
    fun update(context: Context) {
        val app = context.applicationContext
        main.post {
            SosRelayWatcher.watchLinks(appClosed(app))
            if (!wanted(app)) {
                stopNow("not-now")
            } else if (page != null) {
                page?.evaluateJavascript("try{NostrApp.backgroundKeeperTick()}catch(e){}", null)
            } else if (starting == null) {
                val task = Runnable {
                    starting = null
                    if (page == null && wanted(app)) startNow(app)
                }
                starting = task
                main.postDelayed(task, START_AFTER_MS)
            }
        }
    }

    /** The app is opened: its own page takes over. Runs on the main thread, before that page is loaded. */
    fun stop() {
        SosRelayWatcher.watchLinks(false)
        if (Looper.myLooper() == Looper.getMainLooper()) stopNow("app-opened") else main.post { stopNow("app-opened") }
    }

    private fun appClosed(app: Context): Boolean =
        !MainActivity.isActivityAlive && !MainActivity.hasOpenPage() &&
            SosSessionStore.isP2pStandbyEnabled(app) &&
            SosSessionStore.getPubkey(app).length == 64

    private fun wanted(app: Context): Boolean = appClosed(app) && (chatting(app) || mayWork(app))

    private fun chatting(app: Context): Boolean =
        SystemClock.elapsedRealtime() < chatUntil && !SosIncomingCallSession.isAnsweredPhase(app)

    /**
     * A signal for a direct link arrived while the app is closed. The page checks who signed it and answers only contacts;
     * whoever is not one is not listened to for a day.
     */
    fun signal(context: Context, author: String, event: String) {
        val app = context.applicationContext
        val now = SystemClock.elapsedRealtime()
        if (now - (refused[author] ?: -REFUSED_MS) < REFUSED_MS) return
        chatAwake(app, 15_000L)
        main.post {
            if (!appClosed(app) || SosIncomingCallSession.isAnsweredPhase(app)) return@post
            if (page == null) {
                while (chatStarts.isNotEmpty() && now - chatStarts.first() > 3600_000L) chatStarts.removeFirst()
                if (chatStarts.size >= MAX_STARTS_PER_HOUR) return@post
                chatStarts.addLast(now)
            }
            synchronized(signals) {
                signals.addLast(event)
                while (signals.size > 60) signals.removeFirst()
            }
            if (page == null) {
                starting?.let { main.removeCallbacks(it) }
                starting = null
                chatFor(app, CHAT_MS)
                startNow(app)
            } else {
                chatFor(app, CHAT_MS)
                page?.evaluateJavascript("try{sosBackgroundSignal()}catch(e){}", null)
            }
        }
    }

    /** Runs on the main thread. */
    private fun chatFor(app: Context, ms: Long) {
        appContext = app
        chatUntil = maxOf(chatUntil, SystemClock.elapsedRealtime() + ms)
        chatAwake(app, ms)
        main.removeCallbacks(chatOver)
        main.postDelayed(chatOver, chatUntil - SystemClock.elapsedRealtime() + 500L)
    }

    private fun chatAwake(app: Context, ms: Long) {
        synchronized(this) {
            val held = chatLock ?: (app.getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sos:background-chat")
                .also {
                    it.setReferenceCounted(false)
                    chatLock = it
                }
            held.acquire(ms)
        }
    }

    private fun chatRest() {
        synchronized(this) {
            try {
                chatLock?.let { if (it.isHeld) it.release() }
            } catch (_: Exception) {
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun startNow(app: Context) {
        try {
            val web = WebView(app)
            web.settings.javaScriptEnabled = true
            web.settings.domStorageEnabled = true
            web.settings.databaseEnabled = true
            web.settings.allowFileAccess = false
            web.settings.allowContentAccess = false
            web.settings.setSupportMultipleWindows(false)
            web.settings.userAgentString = web.settings.userAgentString + " SOSNativeShell/${BuildConfig.VERSION_NAME}"
            web.addJavascriptInterface(Bridge(app), "SosBackground")
            web.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = true

                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? =
                    request?.let { fetchFile(it) }

                override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) =
                    failed(view, request, "error=${error?.errorCode}")

                override fun onReceivedHttpError(view: WebView?, request: WebResourceRequest?, response: WebResourceResponse?) =
                    failed(view, request, "http=${response?.statusCode}")

                /** The page itself did not open: closed now and tried again at the next check. */
                private fun failed(view: WebView?, request: WebResourceRequest?, why: String) {
                    if (request?.isForMainFrame == true && page === view) main.post { if (page === view) stopNow(why) }
                }

                override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                    Log.i(TAG, "BACKGROUND_PAGE_GONE crash=${detail?.didCrash()}")
                    if (page === view) stopNow("page-gone")
                    return true
                }
            }
            web.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage?): Boolean {
                    val text = message?.message().orEmpty()
                    if (text.startsWith("[KEEPER]") || text.startsWith("[CHAT-BG]") || text.startsWith("[P2P-DC]") || message?.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                        Log.i(TAG, text.take(200))
                    }
                    return true
                }
            }
            page = web
            // The phone stays awake while the page opens; the page itself says when it is done
            working(app, true)
            web.loadUrl(SosCommunity.page("background.html"))
            Log.i(TAG, "BACKGROUND_PAGE_START")
            SosDebugLog.i("p2p", "background page start")
        } catch (err: Exception) {
            Log.w(TAG, "start failed: ${err.message}")
            stopNow("start-failed")
        }
    }

    private fun stopNow(reason: String) {
        starting?.let { main.removeCallbacks(it) }
        starting = null
        release()
        chatRest()
        chatUntil = 0L
        main.removeCallbacks(chatOver)
        synchronized(signals) { signals.clear() }
        val web = page ?: return
        page = null
        try {
            web.stopLoading()
            web.removeJavascriptInterface("SosBackground")
            web.destroy()
        } catch (_: Exception) {
        }
        Log.i(TAG, "BACKGROUND_PAGE_STOP $reason")
        SosDebugLog.i("p2p", "background page stop $reason")
    }

    /**
     * Some file servers do not let a web page keep the file, only show it. The app brings it instead.
     * Only addresses that carry the file's SHA-256, which the page checks before it keeps the file.
     */
    private fun fetchFile(request: WebResourceRequest): WebResourceResponse? {
        val url = request.url
        if (request.isForMainFrame || request.method != "GET" || url.scheme != "https") return null
        if (!FILE_PATH.containsMatchIn(url.path.orEmpty()) || url.host.orEmpty().none { it.isLetter() }) return null
        return try {
            val conn = java.net.URL(url.toString()).openConnection() as java.net.HttpURLConnection
            conn.connectTimeout = 15_000
            conn.readTimeout = 30_000
            request.requestHeaders?.forEach { (name, value) -> conn.setRequestProperty(name, value) }
            val code = conn.responseCode
            if (code !in 200..299 && code !in 400..599) {
                conn.disconnect()
                return null
            }
            val headers = mutableMapOf("Access-Control-Allow-Origin" to "*", "Access-Control-Expose-Headers" to "Content-Length")
            conn.getHeaderField("Content-Length")?.let { headers["Content-Length"] = it }
            val type = conn.contentType?.substringBefore(';')?.trim().orEmpty().ifBlank { "application/octet-stream" }
            val body = if (code < 400) conn.inputStream else conn.errorStream ?: java.io.ByteArrayInputStream(ByteArray(0))
            WebResourceResponse(type, null, code, conn.responseMessage.orEmpty().ifBlank { "HTTP $code" }, headers, body)
        } catch (_: Exception) {
            null
        }
    }

    /** Keeps the phone awake only while a file is on its way. */
    fun working(context: Context, on: Boolean) {
        if (!on) {
            release()
            return
        }
        synchronized(this) {
            val held = lock ?: (context.applicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sos:background-posts")
                .also {
                    it.setReferenceCounted(false)
                    lock = it
                }
            held.acquire(WORK_LOCK_MS)
        }
    }

    private fun release() {
        synchronized(this) {
            try {
                lock?.let { if (it.isHeld) it.release() }
            } catch (_: Exception) {
            }
        }
    }

    private class Bridge(private val app: Context) {
        @JavascriptInterface
        fun mayWorkInBackground(): Boolean = mayWork(app)

        /** The page may ask for files also from servers that allow only showing them. */
        @JavascriptInterface
        fun fetchesFiles(): Boolean = true

        @JavascriptInterface
        fun backgroundWorking(on: Boolean) = working(app, on)

        /** What arrived from people who ask for a direct link, oldest first. */
        @JavascriptInterface
        fun takeSignals(): String = synchronized(signals) {
            val all = signals.joinToString(",", "[", "]")
            signals.clear()
            all
        }

        /** True while a link with a person is open or a file is on its way; false when the phone may sleep. */
        @JavascriptInterface
        fun linkBusy(on: Boolean) {
            main.post {
                if (page == null) return@post
                if (on) {
                    chatFor(app, CHAT_BUSY_MS)
                } else {
                    chatUntil = 0L
                    chatRest()
                    if (!wanted(app)) stopNow("chat-done")
                }
            }
        }

        /** Not a contact of this user. */
        @JavascriptInterface
        fun refuse(peer: String?) {
            val key = SosSessionStore.normalizeHexPubkey(peer)
            if (key.isEmpty()) return
            if (refused.size > 2000) refused.clear()
            refused[key] = SystemClock.elapsedRealtime()
        }

        /** A file came straight from a person, so no server message tells about it. */
        @JavascriptInterface
        fun fileArrived(peer: String?, text: String?, eventId: String?) {
            val key = SosSessionStore.normalizeHexPubkey(peer)
            if (key.isEmpty()) return
            val contact = SosContactCache.get(app, key)
            NotificationHelper.showMessage(
                app,
                contact?.name.orEmpty().ifBlank { "משתמש" },
                text.orEmpty().take(40).ifBlank { "קובץ" },
                SosCommunity.page("videos.html?chat=$key"),
                "chat-$key",
                eventId = eventId.orEmpty().take(128).ifBlank { null },
                peerKey = key,
                pictureUrl = contact?.picture
            )
        }
    }
}
