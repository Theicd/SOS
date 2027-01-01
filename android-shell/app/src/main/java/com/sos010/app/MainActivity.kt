package com.sos010.app

import android.app.ActivityManager
import android.app.NotificationManager
import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.inputmethod.InputContentInfoCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * מעטפת WebView ל-SOS – אותו ממשק ווב, עם שירות רקע + התראות מערכת.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: SosWebView
    private lateinit var sosJsBridge: SosJsBridge
    private lateinit var loading: ProgressBar
    private var filePickLoading: FrameLayout? = null
    private var soCallSplash: View? = null
    private var filePickHideRunnable: Runnable? = null
    private var filePickShownAt = 0L
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var pendingWebPermission: PermissionRequest? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var bridgePickRequestId: String? = null
    private val pickedNativeFiles = ConcurrentHashMap<String, Pair<Uri, String>>()
    private val keyboardContentInfo = ConcurrentHashMap<String, InputContentInfoCompat>()
    @Volatile private var webPageReady = false
    @Volatile private var offlineShellRetryDone = false
    private var lastMainFrameErrorAt = 0L
    private var lastShellOffline: Boolean? = null
    @Volatile private var openedFromCallIntent = false
    private var pendingDeepLinkPeer: String? = null
    private var pendingIncomingCall: String? = null
    private var pendingCallAction: String? = null
    private var pendingAutoAccept: Boolean = false
    private var warmForCallPeer: String? = null
    private var warmForCallType: String? = null
    private var warmForSecureWrapPending = false
    private var warmForP2pPeer: String? = null
    private var warmForP2pPending = false
    @Volatile private var pendingOpenChatList = false
    /** Call Answer cold-start: hold So-Call splash until Web call UI is ready (not chat-list). */
    @Volatile private var holdSoCallSplashForCall = false
    private var callSplashFallbackPosted = false
    private var suppressCallCancelUntil = 0L
    @Volatile private var pendingApkUpdateFile: java.io.File? = null
    @Volatile private var apkUpdateInFlight = false
    @Volatile private var declineKeepFrontCancelled = false
    private val keepFrontTokens = java.util.Collections.synchronizedSet(mutableSetOf<Any>())
    @Volatile private var verifyOnlyShutdownScheduled = false

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        val req = pendingWebPermission
        pendingWebPermission = null
        if (req != null) {
            grantWebPermissionIfAllowed(req)
        }
        notifyJsPermissionsUpdated()
    }

    // חלק File Chooser – OpenDocument הוא ה-API היציב ביותר לבחירת קבצים | HYPER CORE TECH
    private val openDocumentLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        finishFilePick(if (uri != null) arrayOf(uri) else null)
    }

    private val openMultipleDocumentsLauncher = registerForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        finishFilePick(if (uris.isNullOrEmpty()) null else uris.toTypedArray())
    }

    private val getContentLauncher = registerForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri ->
        finishFilePick(if (uri != null) arrayOf(uri) else null)
    }

    private val legacyChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val uris = parseChooserResult(result.resultCode, result.data)
        finishFilePick(uris)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        hostRef = java.lang.ref.WeakReference(this)
        isActivityAlive = true
        SosBackgroundPage.stop()
        val warmBg = isBackgroundWarmIntent(intent)
        // חימום ברקע – isHostAlive נשאר false כדי ש-FCM/Relay/צלצול ימשיכו | HYPER CORE TECH
        isHostAlive = !warmBg
        SosDebugLog.i("life", "onCreate warmBg=$warmBg")
        SosDebugLog.snapshotFlags("onCreate")
        if (!warmBg) {
            SosP2pStandby.onHostForeground()
        }
        WindowCompat.setDecorFitsSystemWindows(window, true)
        setContentView(R.layout.activity_main)
        // F6G: bind trusted confirmation UI to this Activity (minimal hook).
        SosNativeAdminConfirmationOrchestrator.attachActivity(this)
        if (savedInstanceState != null) {
            SosNativeAdminConfirmationOrchestrator.onActivityRecreation()
        }

        webView = findViewById(R.id.webView)
        loading = findViewById(R.id.loading)
        filePickLoading = findViewById(R.id.filePickLoading)
        soCallSplash = findViewById(R.id.soCallSplash)

        NotificationHelper.ensureChannels(this)
        requestRuntimePermissions()
        maybeRequestFullScreenIntentPermission()
        maybeRequestBatteryOptimizationExemption()
        startKeepAliveService()

        captureEmergencyLaunchFromIntent(intent)
        if (isLauncherHomeIntent(intent) || wantsOpenChatList(intent)) {
            SosEmergencyState.offlineShellRequested = false
        }
        setupWebView()
        captureDeepLinkFromIntent(intent)
        captureCallActionFromIntent(intent)
        captureWarmForCallFromIntent(intent)
        captureWarmForP2pFromIntent(intent)
        captureOpenChatListFromIntent(intent)
        if (pendingOpenChatList) {
            showSoCallSplash()
        }
        if (holdSoCallSplashForCall || pendingCallAction == CALL_ACTION_ANSWER
            || SosIncomingCallSession.isAnsweredPhase(this)
        ) {
            beginSoCallSplashForCall("onCreate")
        }
        logColdFromAnswer("CALL_COLD_MAIN_CREATE")
        if (savedInstanceState == null && wantsEmergencyLaunch(intent)) {
            openEmergencyHardwareScreen()
        }
        val startUrl = resolveStartUrl(intent)
        webView.loadUrl(offlineAwareStartUrl(startUrl))

        maybeDeferBackgroundStart(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)

        // אייקון SOS חירום – קאש מקומי + מסך חומרה, בלי לגעת בזרימת SOS הרגילה | HYPER CORE TECH
        if (wantsEmergencyLaunch(intent)) {
            openedFromCallIntent = false
            pendingOpenChatList = false
            CallSoundHelper.stopAll()
            hideSoCallSplash(force = true)
            captureEmergencyLaunchFromIntent(intent)
            applyOfflineShellMode()
            openEmergencyHardwareScreen()
            if (this::webView.isInitialized && !webPageReady) {
                webView.loadUrl(emergencySiteUrl())
            }
            return
        }

        // אייקון So-Call – פתיחה לרשימת שיחות (לא פיד) | HYPER CORE TECH
        if (wantsOpenChatList(intent)) {
            openedFromCallIntent = false
            pendingDeepLinkPeer = null
            pendingIncomingCall = null
            pendingCallAction = null
            pendingAutoAccept = false
            SosEmergencyState.offlineShellRequested = false
            applyOfflineShellMode()
            CallSoundHelper.stopAll()
            captureOpenChatListFromIntent(intent)
            showSoCallSplash()
            if (webPageReady && isWarmSosPage()) {
                flushOpenChatList()
            } else if (this::webView.isInitialized) {
                webPageReady = false
                webView.loadUrl(offlineAwareStartUrl(SosCommunity.startUrl))
            }
            return
        }

        // לחיצה על אייקון SOS – תמיד חזרה לפיד הבית, לא לשיחה האחרונה מהתרעה | HYPER CORE TECH
        if (isLauncherHomeIntent(intent)) {
            openedFromCallIntent = false
            pendingDeepLinkPeer = null
            pendingIncomingCall = null
            pendingCallAction = null
            pendingAutoAccept = false
            pendingOpenChatList = false
            SosEmergencyState.offlineShellRequested = false
            applyOfflineShellMode()
            CallSoundHelper.stopAll()
            hideSoCallSplash(force = true)
            SosSessionStore.clearLastUrl(applicationContext)
            SosSessionStore.setLastUrl(applicationContext, SosCommunity.startUrl)
            returnToHomeFeed()
            if (intent.getBooleanExtra(EXTRA_START_IN_BACKGROUND, false)) {
                moveTaskToBack(true)
            }
            return
        }

        captureDeepLinkFromIntent(intent)
        captureCallActionFromIntent(intent)
        captureWarmForCallFromIntent(intent)
        captureWarmForSecureWrapFromIntent(intent)
        captureWarmForP2pFromIntent(intent)
        captureOpenChatListFromIntent(intent)
        // שיחה נכנסת – לא עוצרים צלצול מיד; Web יקבל deeplink בלי reload | HYPER CORE TECH
        if (!openedFromCallIntent && pendingCallAction != CALL_ACTION_ANSWER && warmForCallPeer.isNullOrBlank() && !warmForSecureWrapPending) {
            CallSoundHelper.stopAll()
        }
        if (webPageReady && isWarmSosPage()) {
            injectPendingDeepLink()
            injectPendingCallAction()
            injectWarmForCall()
            injectSecureWrapProcessing()
            injectWarmForP2p()
        } else {
            val url = resolveStartUrl(intent)
            if (this::webView.isInitialized) {
                webPageReady = false
                webView.loadUrl(offlineAwareStartUrl(url))
            }
        }
        maybeDeferBackgroundStart(intent)
    }

    override fun onResume() {
        super.onResume()
        logColdFromAnswer("CALL_COLD_MAIN_RESUME")
        hostRef = java.lang.ref.WeakReference(this)
        isActivityAlive = true

        // חימום ברקע (כרטיסייה סגורה / מסך כבוי) – לא חוסמים התראות וצלצול Native | HYPER CORE TECH
        if (isBackgroundWarmIntent(intent)) {
            isHostAlive = false
            SosDebugLog.i("life", "onResume background-warm")
            SosDebugLog.snapshotFlags("onResume-warm")
            startKeepAliveService()
            maybeResumePendingApkInstall()
            if (this::webView.isInitialized) {
                try {
                    webView.onResume()
                    webView.resumeTimers()
                } catch (_: Exception) {
                }
                if (webPageReady) {
                    injectPendingDeepLink()
                    injectPendingCallAction()
                    injectWarmForCall()
                    injectSecureWrapProcessing()
                    injectWarmForP2p()
                }
                injectNativeFilePickScript()
                injectNativeVideoFixScript()
            }
            return
        }

        isHostAlive = true
        SosDebugLog.i("life", "onResume foreground")
        SosDebugLog.snapshotFlags("onResume")
        mainHandler.postDelayed({ checkWakePermissions() }, 2_500L)
        if (openedFromCallIntent ||
            pendingCallAction == CALL_ACTION_ANSWER ||
            SosIncomingCallSession.isAnsweredPhase(this)
        ) {
            pulseKeepCallInFront("onResume")
        }
        SosP2pStandby.onHostForeground()
        // חוסם צליל חוזר כשה-WebView מתעורר ומקבל אירועים ישנים | HYPER CORE TECH
        NotificationHelper.suppressAlertsFor(3000L)
        NotificationHelper.clearMessageNotifications(this)
        // רק בשלב צלצול – אחרי markAnswered לא מזריקים שוב incomingCall (מונע מסך ענה באמצע שיחה) | HYPER CORE TECH
        val ringingPeer = SosIncomingCallSession.ringingPeer(this)
        if (!ringingPeer.isNullOrBlank() && !openedFromCallIntent) {
            // פתיחת מסך בזמן צלצול – מעבירים ל-UI שיחה בלי לעצור את הצלצול | HYPER CORE TECH
            pendingDeepLinkPeer = ringingPeer
            pendingIncomingCall = SosIncomingCallSession.activeCallType(this)
            openedFromCallIntent = true
            suppressCallCancelUntil = System.currentTimeMillis() + 8000L
        } else if (SosIncomingCallSession.isAnsweredPhase(this) && !openedFromCallIntent) {
            // בשיחה פעילה – עוצרים צלצול שבור אם נשאר, בלי deeplink של ענה | HYPER CORE TECH
            CallSoundHelper.stopRingtone()
        } else if (!openedFromCallIntent && System.currentTimeMillis() >= suppressCallCancelUntil) {
            CallSoundHelper.stopAll()
            NotificationHelper.cancelIncomingCall(this)
        } else if (openedFromCallIntent) {
            // נותנים ל-Web להרים UI שיחה; מסירים כרטיס התראה בלי לעצור צלצול | HYPER CORE TECH
            suppressCallCancelUntil = System.currentTimeMillis() + 8000L
            mainHandler.postDelayed({
                NotificationHelper.cancelIncomingCall(this@MainActivity, stopSound = false)
                openedFromCallIntent = false
            }, 2500L)
        }
        startKeepAliveService()
        maybeResumePendingApkInstall()
        if (this::webView.isInitialized) {
            try {
                webView.onResume()
                webView.resumeTimers()
            } catch (_: Exception) {
            }
            webView.evaluateJavascript(
                "window.dispatchEvent(new Event('sos-native-resume'));",
                null
            )
            if (webPageReady) {
                injectPendingDeepLink()
                injectPendingCallAction()
                injectWarmForCall()
                injectSecureWrapProcessing()
                injectLiveSecurePendingReconcile("resume")
                injectWarmForP2p()
            }
            injectNativeFilePickScript()
            injectNativeVideoFixScript()
            applyOfflineShellMode()
            recoverEmergencyShellIfDead()
        }
    }

    override fun onStop() {
        // רקע / מסך כבוי – ה-WebView נשאר; לא מפעילים Native (מונע תחרות על DC) | HYPER CORE TECH
        isHostAlive = false
        SosDebugLog.i("life", "onStop")
        SosDebugLog.snapshotFlags("onStop")
        startKeepAliveService()
        super.onStop()
    }

    override fun onPause() {
        // ברקע מיד – כדי ש-JS/Relay ידעו להתראות ולא לסמן נצפה | HYPER CORE TECH
        isHostAlive = false
        SosDebugLog.i("life", "onPause")
        SosDebugLog.snapshotFlags("onPause")
        try {
            SosNativeAdminConfirmationOrchestrator.onPause()
        } catch (_: Exception) {
        }
        if (this::webView.isInitialized) {
            try {
                webView.resumeTimers()
            } catch (_: Exception) {
            }
            try {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('sos-native-pause'));",
                    null
                )
            } catch (_: Exception) {
            }
        }
        startKeepAliveService()
        if (openedFromCallIntent ||
            pendingCallAction == CALL_ACTION_ANSWER ||
            SosIncomingCallSession.isAnsweredPhase(this)
        ) {
            mainHandler.postDelayed({
                if (isFinishing) return@postDelayed
                if (!isHostAlive && SosIncomingCallSession.isAnsweredPhase(this)) {
                    pulseKeepCallInFront("onPause-reclaim")
                }
            }, 200L)
        }
        super.onPause()
    }

    /** Intent של חימום ברקע – בלי UI מלא ובלי דיכוי התראות | HYPER CORE TECH */
    private fun isBackgroundWarmIntent(intent: Intent?): Boolean {
        // Answer must be foreground. Decline/hangup must stay BACKGROUND — never steal WhatsApp.
        if (pendingCallAction == CALL_ACTION_ANSWER || pendingAutoAccept) {
            return false
        }
        if (intent == null) return false
        if (intent.getStringExtra(EXTRA_CALL_ACTION) == CALL_ACTION_ANSWER) return false
        // Decline/hangup with START_IN_BACKGROUND stay warm/background.
        if (pendingCallAction == CALL_ACTION_DECLINE ||
            pendingCallAction == CALL_ACTION_HANGUP ||
            intent.getStringExtra(EXTRA_CALL_ACTION) == CALL_ACTION_DECLINE ||
            intent.getStringExtra(EXTRA_CALL_ACTION) == CALL_ACTION_HANGUP
        ) {
            return intent.getBooleanExtra(EXTRA_START_IN_BACKGROUND, false) ||
                intent.getBooleanExtra(EXTRA_WARM_FOR_SECURE_WRAP, false)
        }
        if (intent.getBooleanExtra(EXTRA_START_IN_BACKGROUND, false)) return true
        if (intent.getBooleanExtra(EXTRA_WARM_FOR_CALL, false)) return true
        if (intent.getBooleanExtra(EXTRA_WARM_FOR_SECURE_WRAP, false)) return true
        if (intent.getBooleanExtra(EXTRA_WARM_FOR_P2P, false)) return true
        if (warmForSecureWrapPending) return true
        if (warmForP2pPending) return true
        return false
    }

    /** מנקה מצב חימום שיחה – מונע sos-call-active תקוע ודף שיחות/פרופיל ריק | HYPER CORE TECH */
    fun clearWarmCallState(reason: String = "") {
        warmForCallPeer = null
        warmForCallType = null
        warmForSecureWrapPending = false
        try {
            intent?.removeExtra(EXTRA_WARM_FOR_CALL)
            intent?.putExtra(EXTRA_WARM_FOR_CALL, false)
            intent?.removeExtra(EXTRA_WARM_FOR_SECURE_WRAP)
            intent?.putExtra(EXTRA_WARM_FOR_SECURE_WRAP, false)
            intent?.removeExtra(EXTRA_START_IN_BACKGROUND)
            intent?.putExtra(EXTRA_START_IN_BACKGROUND, false)
        } catch (_: Exception) {
        }
        SosDebugLog.i("call", "clearWarm reason=${reason.ifBlank { "n/a" }}")
    }

    override fun onUserLeaveHint() {
        startKeepAliveService()
        super.onUserLeaveHint()
    }

    override fun onDestroy() {
        isHostAlive = false
        isActivityAlive = false
        SosDebugLog.i("life", "onDestroy")
        SosDebugLog.snapshotFlags("onDestroy")
        if (hostRef?.get() === this) hostRef = null
        try {
            filePathCallback?.onReceiveValue(null)
        } catch (_: Exception) {
        }
        filePathCallback = null
        if (bridgePickRequestId != null) {
            deliverBridgeFiles(bridgePickRequestId!!, null)
            bridgePickRequestId = null
        }
        // שמירת peers מחוברים לפני הריסת WebView | HYPER CORE TECH
        try {
            if (this::webView.isInitialized) {
                webView.evaluateJavascript(
                    """
                    (function(){
                      try {
                        if (typeof window.NostrApp !== 'undefined' &&
                            window.NostrApp.syncP2pPeersToNative) {
                          window.NostrApp.syncP2pPeersToNative();
                        }
                      } catch (e) {}
                    })();
                    """.trimIndent(),
                    null
                )
            }
        } catch (_: Exception) {
        }
        startKeepAliveService()
        // כרטיסייה נסגרה – התראות דרך FGS/Relay; P2P רק on-demand | HYPER CORE TECH
        SosP2pStandby.onActivityDestroyed(applicationContext)
        SosForegroundService.scheduleRestart(applicationContext, 800L)
        SosBackgroundPage.update(applicationContext)
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!this::webView.isInitialized) {
            startKeepAliveService()
            moveTaskToBack(true)
            return
        }
        // JS מטפל בהיררכיית מסכים (שיחה→רשימה→בית→יציאה כפולה) | HYPER CORE TECH
        webView.evaluateJavascript(
            "(function(){try{var h=window.__sosHandleSystemBack;if(typeof h==='function'){return !!h();}return false;}catch(e){return false;}})()"
        ) { raw ->
            mainHandler.post {
                val normalized = raw?.trim()?.removeSurrounding("\"")?.lowercase()
                val handled = normalized == "true"
                if (handled) return@post
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    startKeepAliveService()
                    moveTaskToBack(true)
                }
            }
        }
    }

    fun moveAppToBackgroundFromJs() {
        startKeepAliveService()
        moveTaskToBack(true)
    }

    private fun resolveStartUrl(intent: Intent?): String {
        val data = intent?.data
        if (data != null && data.scheme == "https" && SosCommunity.isOwnHost(data.host)) {
            return stripChatParam(data.toString())
        }
        val openUrl = intent?.getStringExtra(EXTRA_OPEN_URL)
        if (!openUrl.isNullOrBlank()) {
            // במענה/חימום – בלי chat= כדי לא לפתוח פאנל הודעות | HYPER CORE TECH
            val action = intent.getStringExtra(EXTRA_CALL_ACTION)
            if (action == CALL_ACTION_ANSWER || intent.getBooleanExtra(EXTRA_WARM_FOR_CALL, false)) {
                return stripChatParam(openUrl)
            }
            return openUrl
        }

        // פתיחה מאייקון Sos-Call – דף בית + פתיחת שיחות אחרי טעינה | HYPER CORE TECH
        if (wantsOpenChatList(intent)) {
            SosSessionStore.clearLastUrl(applicationContext)
            return SosCommunity.startUrl
        }

        // פתיחה מאייקון / MAIN – תמיד דף הבית, בלי sticky chat מהתרעה קודמת | HYPER CORE TECH
        if (isLauncherHomeIntent(intent)) {
            SosSessionStore.clearLastUrl(applicationContext)
            return SosCommunity.startUrl
        }

        if (intent?.getBooleanExtra(EXTRA_WARM_FOR_CALL, false) == true) {
            return SosCallUrls.warmPage()
        }

        val remembered = SosSessionStore.getLastUrl(this)
        if (remembered.isNotBlank()) return remembered
        return SosCommunity.startUrl
    }

    private fun stripChatParam(url: String): String {
        return try {
            val uri = Uri.parse(url)
            val b = uri.buildUpon().clearQuery()
            val names = uri.queryParameterNames
            for (name in names) {
                if (name.equals("chat", ignoreCase = true)) continue
                uri.getQueryParameters(name).forEach { value ->
                    b.appendQueryParameter(name, value)
                }
            }
            b.build().toString()
        } catch (_: Exception) {
            url.replace(Regex("([?&])chat=[^&#]*"), "$1").replace("?&", "?").trimEnd('?', '&')
        }
    }

    /** Intent של לחיצה על האייקון (לא התרעה / לא deep-link / לא ענה-דחה) */
    private fun isLauncherHomeIntent(intent: Intent?): Boolean {
        if (intent == null) return true
        if (wantsOpenChatList(intent)) return false
        if (wantsEmergencyLaunch(intent)) return false
        val callAction = intent.getStringExtra(EXTRA_CALL_ACTION)
        if (!callAction.isNullOrBlank()) return false
        if (intent.action == CallActionReceiver.ACTION_ANSWER ||
            intent.action == CallActionReceiver.ACTION_DECLINE
        ) return false
        if (!intent.getStringExtra(EXTRA_OPEN_URL).isNullOrBlank()) return false
        val data = intent.data
        if (data != null && data.scheme == "https") return false
        val action = intent.action
        if (action == Intent.ACTION_VIEW) return false
        // MAIN / null / ברירת מחדל של launcher
        if (action == Intent.ACTION_MAIN || action.isNullOrBlank()) return true
        val cats = intent.categories
        return cats != null && cats.contains(Intent.CATEGORY_LAUNCHER)
    }

    /** אייקון So-Call או EXTRA_OPEN_CHAT_LIST | HYPER CORE TECH */
    private fun wantsOpenChatList(intent: Intent?): Boolean {
        if (intent == null) return false
        if (intent.getBooleanExtra(EXTRA_OPEN_CHAT_LIST, false)) return true
        val cn = intent.component?.className ?: return false
        return cn.endsWith(".SosCallLauncherAlias") || cn.endsWith("SosCallLauncherAlias")
    }

    /** אייקון SOS חירום או EXTRA_EMERGENCY_LAUNCH | HYPER CORE TECH */
    private fun wantsEmergencyLaunch(intent: Intent?): Boolean {
        if (intent == null) return false
        if (intent.getBooleanExtra(EXTRA_EMERGENCY_LAUNCH, false)) return true
        val cn = intent.component?.className ?: return false
        return cn.endsWith(".SosEmergencyLauncherAlias") || cn.endsWith("SosEmergencyLauncherAlias")
    }

    private fun captureEmergencyLaunchFromIntent(intent: Intent?) {
        if (wantsEmergencyLaunch(intent)) {
            SosEmergencyState.offlineShellRequested = true
            SosNetProbe.refreshAsync(this)
            try {
                intent?.putExtra(EXTRA_EMERGENCY_LAUNCH, true)
            } catch (_: Exception) {
            }
        }
    }

    private fun openEmergencyHardwareScreen() {
        startActivity(Intent(this, SosEmergencyActivity::class.java))
    }

    private fun captureOpenChatListFromIntent(intent: Intent?) {
        if (wantsOpenChatList(intent)) {
            pendingOpenChatList = true
            try {
                intent?.putExtra(EXTRA_OPEN_CHAT_LIST, true)
            } catch (_: Exception) {
            }
        }
    }

    private fun showSoCallSplash() {
        if (holdSoCallSplashForCall) showCallConnecting() else showSoCallLogo()
    }

    private fun showSoCallLogo() {
        soCallSplash?.visibility = View.VISIBLE
        soCallSplash?.bringToFront()
        if (this::loading.isInitialized) loading.visibility = View.GONE
    }

    /** After Answer the caller stays on the screen with "connecting", as on the ringing screen. */
    private fun showCallConnecting() {
        val panel = findViewById<View>(R.id.callConnecting) ?: return showSoCallLogo()
        val peer = (intent?.getStringExtra(EXTRA_CALL_PEER) ?: SosIncomingCallSession.activePeer(this))
            ?.trim()?.lowercase().orEmpty()
        if (peer.length != 64) return showSoCallLogo()
        val video = SosIncomingCallSession.activeCallType(this) == "video"
        val name = SosContactCache.displayName(this, peer, getString(R.string.call_someone))
        panel.findViewById<android.widget.TextView>(R.id.incomingCallerName).text = name
        panel.findViewById<android.widget.TextView>(R.id.incomingCallLabel).text =
            getString(if (video) R.string.incoming_video_call else R.string.incoming_voice_call)
        panel.findViewById<android.widget.TextView>(R.id.incomingCallSub).text = getString(R.string.call_connecting)
        panel.findViewById<View>(R.id.ringingActions).visibility = View.INVISIBLE
        panel.findViewById<View>(R.id.inCallActions).visibility = View.GONE
        val letter = panel.findViewById<android.widget.TextView>(R.id.incomingAvatarLetter)
        val image = panel.findViewById<android.widget.ImageView>(R.id.incomingAvatarImage)
        val frame = panel.findViewById<View>(R.id.incomingAvatarFrame)
        frame.outlineProvider = object : android.view.ViewOutlineProvider() {
            override fun getOutline(view: View, outline: android.graphics.Outline) {
                outline.setOval(0, 0, view.width, view.height)
            }
        }
        frame.clipToOutline = true
        letter.text = name.take(1).ifBlank { "S" }.uppercase()
        val url = SosContactCache.get(this, peer)?.picture.orEmpty()
        val picture = if (url.isBlank()) null else SosContactCache.getCachedBitmap(url)
        image.setImageBitmap(picture)
        image.visibility = if (picture != null) View.VISIBLE else View.GONE
        letter.visibility = if (picture != null) View.GONE else View.VISIBLE
        panel.visibility = View.VISIBLE
        panel.bringToFront()
        if (this::loading.isInitialized) loading.visibility = View.GONE
    }

    /** Call Answer cold-start: keep splash until Web notifies call UI ready. */
    private fun beginSoCallSplashForCall(reason: String) {
        holdSoCallSplashForCall = true
        showCallConnecting()
        SosDebugLog.i("call", "CALL_COLD_SPLASH_HOLD reason=$reason")
        if (!callSplashFallbackPosted) {
            callSplashFallbackPosted = true
            mainHandler.postDelayed({
                if (holdSoCallSplashForCall) {
                    SosDebugLog.i("call", "CALL_COLD_SPLASH_HIDE reason=timeout")
                    holdSoCallSplashForCall = false
                    hideSoCallSplash(force = true)
                }
                callSplashFallbackPosted = false
            }, 15000L)
        }
    }

    fun hideSoCallSplashFromJs() {
        // Chat-list So-Call ready must not tear down an active call cold-start splash.
        if (holdSoCallSplashForCall) return
        pendingOpenChatList = false
        hideSoCallSplash(force = true)
    }

    fun hideSoCallSplashForCallFromJs() {
        if (!holdSoCallSplashForCall && soCallSplash?.visibility != View.VISIBLE) return
        holdSoCallSplashForCall = false
        hideSoCallSplash(force = true)
        SosDebugLog.i("call", "CALL_COLD_SPLASH_HIDE reason=call-ui-ready")
    }

    private fun hideSoCallSplash(force: Boolean = false) {
        findViewById<View>(R.id.callConnecting)?.visibility = View.GONE
        val splash = soCallSplash ?: return
        if (splash.visibility != View.VISIBLE && !force) return
        splash.visibility = View.GONE
    }

    private fun logColdFromAnswer(marker: String) {
        val ms = msFromColdAnswerClick()
        if (ms < 0L) return
        SosDebugLog.i("call", "$marker msFromAnswer=$ms")
    }

    private fun msFromColdAnswerClick(): Long {
        val t0 = coldAnswerClickElapsed
        if (t0 <= 0L) return -1L
        return android.os.SystemClock.elapsedRealtime() - t0
    }

    private fun flushOpenChatList() {
        if (!pendingOpenChatList) return
        if (!this::webView.isInitialized || !webPageReady) return
        // משאירים pending עד notifySoCallReady / timeout – כדי לא לחשוף פיד מוקדם | HYPER CORE TECH
        showSoCallSplash()
        listOf(0L, 300L, 800L, 1600L, 2800L, 4500L).forEach { delay ->
            mainHandler.postDelayed({ injectOpenChatList() }, delay)
        }
        // גיבוי: אם Web לא דיווח מוכן – מסתירים splash אחרי כמה שניות | HYPER CORE TECH
        mainHandler.postDelayed({
            if (soCallSplash?.visibility == View.VISIBLE) {
                hideSoCallSplash(force = true)
                pendingOpenChatList = false
            }
        }, 8000L)
    }

    /** סוגר שיחה/overlays ומחזיר לפיד – בלי לרענן את כל ה-SPA אם כבר חם | HYPER CORE TECH */
    private fun returnToHomeFeed() {
        if (!this::webView.isInitialized) return
        if (webPageReady && isWarmSosPage()) {
            val js = """
                (function(){
                  try {
                    var App = window.NostrApp || {};
                    if (typeof App.clearSosDeepLinkFlags === 'function') App.clearSosDeepLinkFlags();
                    if (typeof App.closeChatPanel === 'function') App.closeChatPanel();
                    if (typeof App.closeAllOverlays === 'function') App.closeAllOverlays();
                    if (typeof App.closeNotificationsPanel === 'function') App.closeNotificationsPanel();
                    document.documentElement.removeAttribute('data-sos-deeplink');
                    document.body.classList.remove('sos-deeplink-chat');
                    try {
                      var u = new URL(window.location.href);
                      u.searchParams.delete('chat');
                      u.searchParams.delete('incomingCall');
                      history.replaceState(null, '', u.pathname + (u.searchParams.toString() ? ('?' + u.searchParams) : '') + u.hash);
                    } catch (e) {}
                  } catch (e) {}
                })();
            """.trimIndent()
            try {
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
            }
        } else {
            webPageReady = false
            webView.loadUrl(offlineAwareStartUrl(SosCommunity.startUrl))
        }
    }

    /** מחזיר את משימת SOS לחזית אחרי מענה מכרטיסיית CallStyle (שיאומי מחזיר לשולחן) | HYPER CORE TECH */
    fun pulseKeepCallInFront(reason: String) {
        if (declineKeepFrontCancelled) {
            SosDebugLog.i("call", "DECLINE_CANCEL_KEEPFRONT")
            return
        }
        if (pendingCallAction == CALL_ACTION_DECLINE) {
            SosDebugLog.i("call", "DECLINE_CANCEL_KEEPFRONT")
            return
        }
        keepCallTaskInFront(reason)
        listOf(250L, 700L, 1600L).forEach { delay ->
            val token = Any()
            keepFrontTokens.add(token)
            mainHandler.postDelayed({
                keepFrontTokens.remove(token)
                if (declineKeepFrontCancelled) return@postDelayed
                if (isFinishing) return@postDelayed
                if (pendingCallAction == CALL_ACTION_DECLINE) return@postDelayed
                if (!openedFromCallIntent &&
                    pendingCallAction != CALL_ACTION_ANSWER &&
                    !SosIncomingCallSession.isAnsweredPhase(this)
                ) return@postDelayed
                keepCallTaskInFront("$reason-$delay")
            }, delay)
        }
    }

    private fun cancelPendingKeepFrontCallbacks() {
        declineKeepFrontCancelled = true
        // Handler has no remove-by-token list; flag gates all delayed keepFront.
        SosDebugLog.i("call", "DECLINE_CANCEL_KEEPFRONT")
    }

    private fun keepCallTaskInFront(reason: String) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true)
                setTurnScreenOn(true)
            }
            val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            am.moveTaskToFront(taskId, ActivityManager.MOVE_TASK_NO_USER_ACTION)
            SosDebugLog.i("call", "keepFront $reason task=$taskId")
        } catch (err: Exception) {
            SosDebugLog.i("call", "keepFront fail $reason ${err.message}")
        }
    }

    /** בדחייה – משאירים את ה-WebView פעיל כמה שניות כדי לשלוח disconnect | HYPER CORE TECH */
    private fun maybeDeferBackgroundStart(intent: Intent?) {
        if (pendingCallAction == CALL_ACTION_ANSWER || pendingAutoAccept) return
        if (SosIncomingCallSession.isAnsweredPhase(this)) return
        if (intent?.getBooleanExtra(EXTRA_START_IN_BACKGROUND, false) != true) return
        val action = intent.getStringExtra(EXTRA_CALL_ACTION)
            ?: when (intent.action) {
                CallActionReceiver.ACTION_DECLINE -> CALL_ACTION_DECLINE
                else -> null
            }
        if (action == CALL_ACTION_DECLINE) {
            // Decline: move back immediately — never leave SOS flashing over WhatsApp.
            mainHandler.post {
                try {
                    moveTaskToBack(true)
                } catch (_: Exception) {
                }
            }
        } else {
            moveTaskToBack(true)
        }
    }

    private fun captureDeepLinkFromIntent(intent: Intent?) {
        val url = intent?.getStringExtra(EXTRA_OPEN_URL)
            ?: intent?.data?.toString()
            ?: ""
        val peerFromExtra = intent?.getStringExtra(EXTRA_CALL_PEER)
            ?.trim()
            ?.lowercase()
            ?.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
        val peer = peerFromExtra
            ?: extractQueryParam(url, "chat")
                ?.trim()
                ?.lowercase()
                ?.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
        val callFromExtra = intent?.getStringExtra(EXTRA_CALL_TYPE)?.trim()?.lowercase()
        val call = when {
            callFromExtra == "video" || callFromExtra == "v" || callFromExtra?.startsWith("v-") == true -> "video"
            !callFromExtra.isNullOrBlank() -> "voice"
            else -> extractQueryParam(url, "incomingCall")
                ?.trim()
                ?.lowercase()
                ?.let { raw ->
                    when {
                        raw == "video" || raw == "v" || raw.startsWith("v-") -> "video"
                        raw.isNotEmpty() -> "voice"
                        else -> null
                    }
                }
        }
        if (!peer.isNullOrBlank()) pendingDeepLinkPeer = peer
        if (!call.isNullOrBlank()) {
            pendingIncomingCall = call
            openedFromCallIntent = true
        }
    }

    private fun captureCallActionFromIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.getStringExtra(EXTRA_CALL_ACTION)
            ?: when (intent.action) {
                CallActionReceiver.ACTION_ANSWER -> CALL_ACTION_ANSWER
                CallActionReceiver.ACTION_DECLINE -> CALL_ACTION_DECLINE
                else -> null
            }
        if (action.isNullOrBlank()) return
        pendingCallAction = action
        if (action == CALL_ACTION_ANSWER) {
            pendingAutoAccept = true
            openedFromCallIntent = true
            // ענה = חזית אמיתית; מבטלים מצב warm שנשאר ושובר שיחות/פרופיל | HYPER CORE TECH
            clearWarmCallState("answer")
            NotificationHelper.cancelIncomingCall(applicationContext, stopSound = false, dismissUi = false)
            // מסתירים loading מיד במענה + So-Call splash עד Web call UI | HYPER CORE TECH
            if (this::loading.isInitialized) loading.visibility = View.GONE
            beginSoCallSplashForCall("intent-answer")
            pulseKeepCallInFront("intent-answer")
        }
        if (action == CALL_ACTION_DECLINE) {
            pendingAutoAccept = false
            declineKeepFrontCancelled = true
            cancelPendingKeepFrontCallbacks()
            clearWarmCallState("decline")
            val peer = intent.getStringExtra(EXTRA_CALL_PEER) ?: pendingDeepLinkPeer
            SosSecureCallSessionStore.markActiveDeclined(applicationContext)
            SosIncomingCallSession.markDeclined(applicationContext, peer)
            SosPendingCallStore.clear(applicationContext)
            NotificationHelper.cancelIncomingCall(applicationContext, stopSound = true, dismissUi = true)
            NotificationHelper.cancelSecureVerifierWake(applicationContext)
            CallSoundHelper.stopAll()
            SosDebugLog.i("call", "DECLINE_CANCEL_KEEPFRONT")
            // Stay background — do not steal WhatsApp foreground.
            mainHandler.post {
                try { moveTaskToBack(true) } catch (_: Exception) {}
            }
        }
        if (action == CALL_ACTION_HANGUP) {
            pendingAutoAccept = false
            clearWarmCallState("hangup")
            NotificationHelper.cancelIncomingCall(applicationContext, stopSound = true, dismissUi = false)
            CallSoundHelper.stopAll()
        }
    }

    /** חימום WebView בזמן צלצול – בלי לבטל התראה ובלי לפתוח UI שיחה | HYPER CORE TECH */
    private fun captureWarmForCallFromIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_WARM_FOR_CALL, false) != true) return
        val peer = intent.getStringExtra(EXTRA_CALL_PEER)
            ?.trim()
            ?.lowercase()
            ?.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
        val type = when (intent.getStringExtra(EXTRA_CALL_TYPE)?.trim()?.lowercase()) {
            "video", "v", "v-offer" -> "video"
            else -> "voice"
        }
        if (!peer.isNullOrBlank()) {
            warmForCallPeer = peer
            warmForCallType = type
            if (pendingDeepLinkPeer.isNullOrBlank()) pendingDeepLinkPeer = peer
        }
        if (this::loading.isInitialized) loading.visibility = View.GONE
    }

    /** Opaque Gift Wrap wake — no peer/media until JS authenticates. */
    private fun captureWarmForSecureWrapFromIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_WARM_FOR_SECURE_WRAP, false) != true) return
        warmForSecureWrapPending = true
        if (this::loading.isInitialized) loading.visibility = View.GONE
    }

    private fun injectSecureWrapProcessing() {
        if (!warmForSecureWrapPending) return
        if (!this::webView.isInitialized) return
        // PEEK — do not drain/clear queue; ACK removes individual wraps.
        val queueJson = SosPendingCallStore.peekSecureWraps(applicationContext).toString()
        if (queueJson == "[]") {
            val legacy = SosPendingCallStore.getRawEventJson(applicationContext)
            if (legacy.isBlank()) return
        }
        val rawEventJs = JSONObject.quote(
            if (queueJson != "[]") queueJson
            else SosPendingCallStore.getRawEventJson(applicationContext)
        )
        if (rawEventJs == "\"\"" || rawEventJs == "null" || rawEventJs == "\"[]\"") return
        val js = """
            (function(){
              try {
                var App = window.NostrApp || {};
                if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
                if (typeof App.initVideoCall === 'function') App.initVideoCall({});
                if (App.CallSignalE2ee && typeof App.CallSignalE2ee.ensureSecureCallSubscription === 'function') {
                  App.CallSignalE2ee.ensureSecureCallSubscription();
                }
                if (typeof App.reconcilePendingSecureCallSignals === 'function') {
                  App.reconcilePendingSecureCallSignals('secure-wrap-inject', $rawEventJs);
                } else if (typeof App.prepareSecureCallEventFromNative === 'function') {
                  App.prepareSecureCallEventFromNative($rawEventJs);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
            Log.i(TAG, "SECURE_WRAP inject")
            SosDebugLog.i("call", "SECURE_WRAP_AUTH_PIPELINE")
            warmForSecureWrapPending = false
            SosRelayWatcher.clearSecureWarmInFlight()
            SecureCallWakeActivity.clearLaunchInFlight()
            NotificationHelper.cancelSecureVerifierWake(applicationContext)
        } catch (err: Exception) {
            Log.w(TAG, "secure wrap inject failed: ${err.message}")
        }
        mainHandler.postDelayed({
            if (!this::webView.isInitialized) return@postDelayed
            injectLiveSecurePendingReconcile("secure-wrap-retry")
        }, 1200L)
    }

    /**
     * Live host: Native already queued encrypted 1059 — tell JS to peek/drain.
     * Never rings by itself; only offer auth in JS may ring.
     */
    private fun injectLiveSecurePendingReconcile(reason: String) {
        if (!this::webView.isInitialized) return
        if (!webPageReady) {
            warmForSecureWrapPending = true
            return
        }
        val count = try {
            SosPendingCallStore.peekSecureWrapCount(applicationContext)
        } catch (_: Exception) {
            0
        }
        if (count <= 0) return
        val reasonJs = JSONObject.quote(reason)
        val js = """
            (function(){
              try {
                var App = window.NostrApp || {};
                if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
                if (typeof App.initVideoCall === 'function') App.initVideoCall({});
                if (typeof App.reconcilePendingSecureCallSignals === 'function') {
                  App.reconcilePendingSecureCallSignals($reasonJs);
                } else if (typeof App.prepareSecureCallEventFromNative === 'function') {
                  App.prepareSecureCallEventFromNative();
                }
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
            Log.i(TAG, "CALL_NATIVE_PENDING_INJECT reason=$reason count=$count")
            SosDebugLog.i("call", "CALL_NATIVE_PENDING_INJECT reason=$reason count=$count")
        } catch (err: Exception) {
            Log.w(TAG, "secure pending reconcile inject failed: ${err.message}")
        }
    }

    private fun injectWarmForCall() {
        val peer = warmForCallPeer ?: return
        // אחרי ענה/ניתוק או בלי צלצול פעיל – לא מזריקים warm (שובר שיחות/פרופיל) | HYPER CORE TECH
        if (pendingCallAction == CALL_ACTION_ANSWER ||
            pendingCallAction == CALL_ACTION_HANGUP ||
            pendingCallAction == CALL_ACTION_DECLINE ||
            pendingAutoAccept
        ) {
            clearWarmCallState("inject-skip-action")
            return
        }
        if (SosIncomingCallSession.activePeer(applicationContext).isNullOrBlank()) {
            clearWarmCallState("inject-skip-idle")
            return
        }
        if (!this::webView.isInitialized) return
        val type = warmForCallType ?: "voice"
        val peerJs = JSONObject.quote(peer)
        val typeJs = JSONObject.quote(type)
        val rawEventJs = JSONObject.quote(SosPendingCallStore.getRawEventJson(applicationContext))
        val js = """
            (function(){
              try {
                var peer = $peerJs;
                if (window.__sosAcceptSucceededPeer === peer) return;
                if (window.__sosAcceptInFlight && window.__sosAcceptInFlightPeer === peer) return;
                if (window.__sosWarmPreparedPeer === peer && (Date.now() - (window.__sosWarmPreparedAt || 0)) < 45000) return;
                window.__sosIncomingCallActive = true;
                document.documentElement.setAttribute('data-sos-deeplink', '1');
                document.body.classList.add('sos-call-active');
                var App = window.NostrApp || {};
                if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
                if (typeof App.initVideoCall === 'function') App.initVideoCall({});
                if (typeof App.prepareIncomingCallFromNative === 'function') {
                  App.prepareIncomingCallFromNative(peer, $typeJs, $rawEventJs);
                } else if (typeof App.nativeRequestMediaPermissions === 'function') {
                  App.nativeRequestMediaPermissions($typeJs === 'video');
                }
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
            Log.i(TAG, "warm-for-call type=redacted")
        } catch (err: Exception) {
            Log.w(TAG, "warm inject failed: ${err.message}")
        }
        mainHandler.postDelayed({
            if (!this::webView.isInitialized) return@postDelayed
            if (warmForCallPeer.isNullOrBlank()) return@postDelayed
            if (pendingCallAction == CALL_ACTION_ANSWER || pendingAutoAccept) return@postDelayed
            try {
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
            }
        }, 1200L)
    }

    /** חימום WebView לשמירת P2P במצב המתנה – בלי UI | HYPER CORE TECH */
    private fun captureWarmForP2pFromIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_WARM_FOR_P2P, false) != true) return
        warmForP2pPending = true
        warmForP2pPeer = intent.getStringExtra(EXTRA_CALL_PEER)
            ?.trim()
            ?.lowercase()
            ?.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
        if (this::loading.isInitialized) loading.visibility = View.GONE
        try {
            if (this::webView.isInitialized) {
                webView.onResume()
                webView.resumeTimers()
            }
        } catch (_: Exception) {
        }
    }

    private fun injectWarmForP2p() {
        if (!warmForP2pPending) return
        if (!this::webView.isInitialized) return
        val peerJs = JSONObject.quote(warmForP2pPeer.orEmpty())
        val js = """
            (function(){
              try {
                window.__sosP2pStandbyWarm = true;
                var App = window.NostrApp || {};
                var dc = App.dataChannel;
                if (dc && typeof dc.resumeStandby === 'function') {
                  dc.resumeStandby($peerJs || null);
                } else if (dc && typeof dc.init === 'function') {
                  dc.init();
                }
                window.dispatchEvent(new CustomEvent('sos-native-p2p-warm', { detail: { peer: $peerJs } }));
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
            Log.i(TAG, "warm-for-p2p peer=redacted")
        } catch (err: Exception) {
            Log.w(TAG, "p2p warm inject failed: ${err.message}")
        }
        listOf(800L, 2200L, 5000L).forEach { delay ->
            mainHandler.postDelayed({
                if (!this::webView.isInitialized) return@postDelayed
                try {
                    webView.evaluateJavascript(js, null)
                } catch (_: Exception) {
                }
            }, delay)
        }
        mainHandler.postDelayed({
            warmForP2pPending = false
        }, 6000L)
    }

    private fun extractQueryParam(url: String, key: String): String? {
        if (url.isBlank()) return null
        return try {
            Uri.parse(url).getQueryParameter(key)
        } catch (_: Exception) {
            val match = Regex("[?&]$key=([^&#]+)").find(url) ?: return null
            Uri.decode(match.groupValues[1])
        }
    }

    private fun isWarmSosPage(): Boolean {
        if (!this::webView.isInitialized || !webPageReady) return false
        val current = webView.url?.lowercase().orEmpty()
        if (current.isBlank() || current.startsWith("about:")) return false
        return SosCommunity.isOwnHost(Uri.parse(current).host) || current.contains("videos.html")
    }

    private fun injectPendingDeepLink() {
        val peer = pendingDeepLinkPeer
        val call = pendingIncomingCall
        if (peer.isNullOrBlank() && call.isNullOrBlank()) return
        if (!this::webView.isInitialized) return
        val answeredAlready = !peer.isNullOrBlank()
            && SosIncomingCallSession.isAnsweredPhase(this)
            && SosIncomingCallSession.isSameActiveCall(this, peer)
        val autoAccept = (pendingAutoAccept && pendingCallAction == CALL_ACTION_ANSWER) || answeredAlready
        val peerJs = JSONObject.quote(peer ?: "")
        val callJs = JSONObject.quote(call ?: "")
        val pendingOfferRaw = SosPendingCallStore.getJson(applicationContext)
        val pendingRawEvent = SosPendingCallStore.getRawEventJson(applicationContext)
        val offerJs = JSONObject.quote(pendingOfferRaw)
        val rawEventJs = JSONObject.quote(pendingRawEvent)
        val js = """
            (function(){
              try {
                window.__sosIncomingCallActive = true;
                window.dispatchEvent(new CustomEvent('sos-native-deeplink', {
                  detail: {
                    chat: $peerJs,
                    incomingCall: $callJs,
                    pendingOffer: $offerJs,
                    pendingRawEvent: $rawEventJs,
                    autoAccept: ${if (autoAccept) "true" else "false"},
                    ts: Date.now()
                  }
                }));
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
            Log.i(TAG, "injected deeplink call=redacted autoAccept=$autoAccept")
        } catch (err: Exception) {
            Log.w(TAG, "deeplink inject failed: ${err.message}")
        }
        pendingDeepLinkPeer = null
        pendingIncomingCall = null
        // לא מנקים pendingCallAction כאן – injectPendingCallAction חייב להריץ accept ישיר | HYPER CORE TECH
        if (autoAccept) {
            SosIncomingCallSession.markAnswered(applicationContext, peer)
        }
    }

    private fun injectPendingCallAction() {
        val action = pendingCallAction ?: return
        if (action == CALL_ACTION_ANSWER) {
            // אם deeplink כבר נוקה – accept ישיר
            val peer = intent?.getStringExtra(EXTRA_CALL_PEER)?.lowercase().orEmpty()
            val type = intent?.getStringExtra(EXTRA_CALL_TYPE)?.lowercase() ?: "voice"
            if (peer.isNotBlank()) injectNativeAccept(peer, type)
            pendingCallAction = null
            pendingAutoAccept = false
            return
        }
        if (action == CALL_ACTION_HANGUP) {
            val peer = intent?.getStringExtra(EXTRA_CALL_PEER)?.lowercase().orEmpty()
            val type = intent?.getStringExtra(EXTRA_CALL_TYPE)?.lowercase() ?: "voice"
            injectNativeHangup(peer, type)
            pendingCallAction = null
            return
        }
        if (action != CALL_ACTION_DECLINE) return
        val peer = intent?.getStringExtra(EXTRA_CALL_PEER)
            ?.trim()
            ?.lowercase()
            .orEmpty()
        val type = intent?.getStringExtra(EXTRA_CALL_TYPE)?.lowercase() ?: "voice"
        injectNativeDecline(peer, type)
        pendingCallAction = null
    }

    private fun injectNativeAccept(peer: String, callType: String) {
        if (!this::webView.isInitialized || peer.isBlank()) return
        clearWarmCallState("accept")
        val peerJs = JSONObject.quote(peer)
        val typeJs = JSONObject.quote(callType)
        val rawEventJs = JSONObject.quote(SosPendingCallStore.getRawEventJson(applicationContext))
        val js = """
            (function(){
              try {
                window.__sosNativeInCallUi = false;
                if (window.__sosAcceptSucceededPeer === $peerJs) return;
                if (window.__sosAcceptInFlight && window.__sosAcceptInFlightPeer === $peerJs) return;
                var App = window.NostrApp || {};
                if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
                if (typeof App.acceptIncomingCallFromNative === 'function') {
                  App.acceptIncomingCallFromNative($peerJs, $typeJs, $rawEventJs);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
        } catch (_: Exception) {
        }
        // retries קצרים בלבד – אחרי הצלחה JS חוסם חזרות | HYPER CORE TECH
        listOf(400L, 1200L, 3000L).forEach { delay ->
            mainHandler.postDelayed({
                if (!this::webView.isInitialized) return@postDelayed
                try {
                    webView.evaluateJavascript(js, null)
                } catch (_: Exception) {
                }
            }, delay)
        }
    }

    private fun injectNativeDecline(peer: String, callType: String) {
        if (!this::webView.isInitialized) return
        declineKeepFrontCancelled = true
        cancelPendingKeepFrontCallbacks()
        val peerJs = JSONObject.quote(peer)
        val typeJs = JSONObject.quote(callType)
        val js = """
            (function(){
              try {
                var App = window.NostrApp || {};
                if (typeof App.initVoiceCall === 'function') App.initVoiceCall({});
                if (typeof App.initVideoCall === 'function') App.initVideoCall({});
                if (typeof App.declineIncomingCallFromNative === 'function') {
                  App.declineIncomingCallFromNative($peerJs, $typeJs);
                } else if ($typeJs === 'video' && typeof App.endVideoCall === 'function') {
                  App.endVideoCall();
                } else if (typeof App.endVoiceCall === 'function') {
                  App.endVoiceCall();
                }
                window.__sosIncomingCallActive = false;
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
            Log.i(TAG, "injected decline")
        } catch (_: Exception) {
        }
        // At most one retry — session terminal guard makes further ends no-ops.
        mainHandler.postDelayed({
            if (!this::webView.isInitialized) return@postDelayed
            if (pendingCallAction == CALL_ACTION_ANSWER) return@postDelayed
            try {
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
            }
            // After decline processing, stay in background / finish warm host if unused.
            mainHandler.postDelayed({
                try { moveTaskToBack(true) } catch (_: Exception) {}
            }, 800L)
        }, 700L)
    }

    private fun injectNativeHangup(peer: String, callType: String) {
        if (!this::webView.isInitialized) return
        val peerJs = JSONObject.quote(peer)
        val typeJs = JSONObject.quote(callType)
        val js = """
            (function(){
              try {
                window.__sosNativeInCallUi = false;
                var App = window.NostrApp || {};
                if ($typeJs === 'video' && typeof App.endVideoCall === 'function') {
                  App.endVideoCall();
                } else if (App.voiceCall && typeof App.voiceCall.end === 'function') {
                  App.voiceCall.end();
                } else if (typeof App.declineIncomingCallFromNative === 'function') {
                  App.declineIncomingCallFromNative($peerJs, $typeJs);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
        } catch (_: Exception) {
        }
        listOf(200L, 800L, 2000L).forEach { delay ->
            mainHandler.postDelayed({
                if (!this::webView.isInitialized) return@postDelayed
                try {
                    webView.evaluateJavascript(js, null)
                } catch (_: Exception) {
                }
            }, delay)
        }
    }

    private fun injectOpenChatList() {
        if (!this::webView.isInitialized) return
        val js = """
            (function(){
              try {
                var App = window.NostrApp || {};
                try {
                  document.documentElement.setAttribute('data-sos-deeplink', '1');
                  document.body.classList.add('sos-deeplink-chat');
                } catch (e1) {}
                // משהים רק תור וידאו — מיזוג פוסטים ממשיך ברקע | HYPER CORE TECH
                if (typeof App.setFeedWarmupPaused === 'function') {
                  App.setFeedWarmupPaused(true);
                }
                if (typeof App.releaseBootForDeepLink === 'function') {
                  App.releaseBootForDeepLink('apk-so-call');
                }
                if (typeof App.closeNotificationsPanel === 'function') {
                  try { App.closeNotificationsPanel(); } catch (e2) {}
                }
                if (typeof App.openChatList === 'function') {
                  App.openChatList();
                } else if (typeof App.toggleChatPanel === 'function') {
                  App.toggleChatPanel(true);
                } else {
                  var btn = document.getElementById('messagesToggle');
                  if (btn) btn.click();
                }
                var panel = document.getElementById('chatPanel');
                var ready = !!(panel && !panel.hasAttribute('hidden'));
                if (ready && window.SosNativeShell && typeof SosNativeShell.notifySoCallReady === 'function') {
                  SosNativeShell.notifySoCallReady();
                }
              } catch (e) {}
            })();
        """.trimIndent()
        try {
            webView.evaluateJavascript(js, null)
        } catch (_: Exception) {
        }
    }

    /**
     * אייקון חירום בלבד: אין אינטרנט → כל האתר מהקאש.
     * יש אינטרנט → טעינה רגילה. SOS / So-Call לא נכנסים לכאן. | HYPER CORE TECH
     */
    private fun applyOfflineShellMode(force: Boolean = false) {
        if (!this::webView.isInitialized) return
        val emergency = SosEmergencyState.offlineShellRequested
        val noInternet = force || !SosNetProbe.hasExternalInternet(this)
        val useCache = emergency && noInternet
        val settings = webView.settings
        if (useCache) {
            settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
            settings.blockNetworkLoads = false
        } else {
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.blockNetworkLoads = false
        }
        if (lastShellOffline != useCache) {
            lastShellOffline = useCache
            SosDebugLog.i(
                "shell",
                if (useCache) "emergency shell: full site from cache"
                else "online shell: network default"
            )
        }
    }

    /** חזרה ממסך החומרה — טוענים את האתר מהקאש אם עדיין לא עלה | HYPER CORE TECH */
    private fun recoverEmergencyShellIfDead() {
        if (!SosEmergencyState.offlineShellRequested) return
        if (!this::webView.isInitialized) return
        if (webPageReady && !isChromeErrorUrl(webView.url)) return
        applyOfflineShellMode(force = true)
        offlineShellRetryDone = false
        SosDebugLog.i("shell", "resume: load emergency UI from cache")
        webView.loadUrl(emergencySiteUrl())
    }

    private fun isChromeErrorUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val u = url.lowercase()
        return u.startsWith("chrome-error://") || u.startsWith("about:neterror")
    }

    private fun handleMainFrameLoadError(view: WebView?, failedUrl: String?, description: String?) {
        if (view == null) return
        if (!SosEmergencyState.offlineShellRequested) return
        val now = System.currentTimeMillis()
        if (now - lastMainFrameErrorAt < 800L) return
        lastMainFrameErrorAt = now
        SosDebugLog.w(
            "shell",
            "main-frame error url=$failedUrl desc=$description retryDone=$offlineShellRetryDone"
        )
        if (!offlineShellRetryDone) {
            offlineShellRetryDone = true
            applyOfflineShellMode(force = true)
            SosDebugLog.i("shell", "retry same start URL from cache")
            view.loadUrl(emergencySiteUrl())
            return
        }
        SosDebugLog.w("shell", "cache miss for emergency site")
    }

    /** הכתובת שכבר בקאש — לא כתובת חדשה עם ?shell= אחר | HYPER CORE TECH */
    private fun emergencySiteUrl(): String {
        val remembered = SosSessionStore.getLastUrl(this)
        return if (SosCommunity.isOwnHost(Uri.parse(remembered).host) && remembered.contains("videos")) {
            remembered
        } else {
            SosCommunity.startUrl
        }
    }

    private fun offlineAwareStartUrl(url: String): String {
        return url
    }

    /** ניקוי deep-link ממתינים – נקרא מה-Web אחרי סגירת שיחה / חזרה לפיד */
    fun clearPendingDeepLinkFromJs() {
        pendingDeepLinkPeer = null
        pendingIncomingCall = null
        pendingCallAction = null
        pendingAutoAccept = false
        // מונע reload/resolveStartUrl שמחזיר שוב ל־?chat= מהתרעה | HYPER CORE TECH
        try {
            intent?.removeExtra(EXTRA_OPEN_URL)
            intent?.data = null
        } catch (_: Exception) {
        }
    }

    private fun setupWebView() {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        applyOfflineShellMode()
        settings.userAgentString = settings.userAgentString + " SOSNativeShell/${BuildConfig.VERSION_NAME}"
        settings.setSupportMultipleWindows(false)
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.safeBrowsingEnabled = true
        }
        // לא מורידים עדיפות renderer ברקע – קריטי ל-P2P/קבצים במסך כבוי | HYPER CORE TECH
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            } catch (_: Exception) {
            }
        }

        // רקע שחור במעטפת — מונע הבזק לבן לפני טעינת וידאו/פוסטר | HYPER CORE TECH
        webView.setBackgroundColor(Color.BLACK)
        webView.setBackgroundResource(android.R.color.black)

        sosJsBridge = SosJsBridge(this, webView)
        webView.addJavascriptInterface(sosJsBridge, "SosNativeShell")
        webView.addJavascriptInterface(SosEmergencyBridge(this, webView), "AndroidBridge")
        webView.richContentListener = SosWebView.RichContentListener { info, mime ->
            onKeyboardRichContent(info, mime)
        }

        // הורדות מ־WebView (a[download] / Content-Disposition) → תיקיית Downloads | HYPER CORE TECH
        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            try {
                val guessed = android.webkit.URLUtil.guessFileName(url, contentDisposition, mimeType)
                val request = android.app.DownloadManager.Request(android.net.Uri.parse(url))
                    .setMimeType(mimeType)
                    .setTitle(guessed)
                    .setDescription("SOS download")
                    .setNotificationVisibility(
                        android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                    )
                    .setDestinationInExternalPublicDir(
                        android.os.Environment.DIRECTORY_DOWNLOADS,
                        guessed
                    )
                val dm = getSystemService(DOWNLOAD_SERVICE) as android.app.DownloadManager
                dm.enqueue(request)
                toast("ההורדה התחילה…")
            } catch (e: Exception) {
                SosDebugLog.e("dl", "DownloadListener failed: ${e.message}")
                toast("ההורדה נכשלה")
            }
        }

        webView.webViewClient = object : WebViewClient() {
            /**
             * Android took the memory of the page. Without this the whole app is killed with it,
             * also the service that listens for calls.
             */
            override fun onRenderProcessGone(
                view: WebView?,
                detail: android.webkit.RenderProcessGoneDetail?
            ): Boolean {
                Log.w(TAG, "PAGE_PROCESS_GONE crash=${detail?.didCrash()} visible=$isHostAlive")
                SosDebugLog.w("webview", "page process gone crash=${detail?.didCrash()} visible=$isHostAlive")
                webPageReady = false
                // The call lived in this page. Closed in the middle of it, the next call has to ring and not open by itself.
                if (!isHostAlive && SosIncomingCallSession.isAnsweredPhase(this@MainActivity)) {
                    SosIncomingCallSession.markRemoteEnded(
                        applicationContext,
                        SosIncomingCallSession.activePeer(this@MainActivity)
                    )
                }
                try {
                    (webView.parent as? android.view.ViewGroup)?.removeView(webView)
                    webView.destroy()
                } catch (_: Exception) {
                }
                if (isHostAlive && !isFinishing) recreate() else finish()
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                if (isAllowedAppHost(url.host)) return false
                if (url.host == NATIVE_FILE_HOST) return true
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (_: Exception) {
                    true
                }
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return super.shouldInterceptRequest(view, request)
                if (url.scheme == "https" && url.host == NATIVE_FILE_HOST) {
                    // preflight ל-fetch חוצה-מקור מתוך העמוד
                    if (request.method.equals("OPTIONS", ignoreCase = true)) {
                        val headers = mapOf(
                            "Access-Control-Allow-Origin" to "*",
                            "Access-Control-Allow-Methods" to "GET, OPTIONS",
                            "Access-Control-Allow-Headers" to "*",
                            "Access-Control-Max-Age" to "86400"
                        )
                        return WebResourceResponse(
                            "text/plain",
                            "UTF-8",
                            200,
                            "OK",
                            headers,
                            java.io.ByteArrayInputStream(ByteArray(0))
                        )
                    }
                    val segments = url.pathSegments
                    if (segments.size >= 2 && segments[0] == "file") {
                        val id = segments[1]
                        val entry = pickedNativeFiles[id]
                        if (entry != null) {
                            val (uri, mime) = entry
                            return try {
                                val stream = contentResolver.openInputStream(uri) ?: return null
                                val safeMime = mime.ifBlank { "application/octet-stream" }
                                // חלק CORS (MainActivity.kt) – בלי הכותרות fetch() מהעמוד נחסם ב-WebView | HYPER CORE TECH
                                val headers = mapOf(
                                    "Access-Control-Allow-Origin" to "*",
                                    "Access-Control-Allow-Methods" to "GET, OPTIONS",
                                    "Content-Type" to safeMime,
                                    "Cache-Control" to "no-store"
                                )
                                WebResourceResponse(
                                    safeMime,
                                    "UTF-8",
                                    200,
                                    "OK",
                                    headers,
                                    stream
                                )
                            } catch (e: Exception) {
                                Log.e(TAG, "shouldInterceptRequest file failed", e)
                                null
                            }
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (!request.isForMainFrame) return
                handleMainFrameLoadError(
                    view,
                    request.url?.toString(),
                    error.description?.toString()
                )
            }

            @Deprecated("Deprecated in Java")
            override fun onReceivedError(
                view: WebView?,
                errorCode: Int,
                description: String?,
                failingUrl: String?
            ) {
                handleMainFrameLoadError(view, failingUrl, description)
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                webPageReady = false
                logColdFromAnswer("CALL_COLD_PAGE_START")
                // בנתיב שיחה/חימום – בלי מסך טעינה מעל | HYPER CORE TECH
                val callCold = holdSoCallSplashForCall ||
                    pendingCallAction == CALL_ACTION_ANSWER ||
                    SosIncomingCallSession.isAnsweredPhase(this@MainActivity)
                val quiet = !pendingDeepLinkPeer.isNullOrBlank() ||
                    !pendingIncomingCall.isNullOrBlank() ||
                    callCold ||
                    !warmForCallPeer.isNullOrBlank() ||
                    warmForP2pPending ||
                    pendingOpenChatList
                if (pendingOpenChatList || callCold) {
                    showSoCallSplash()
                }
                if (quiet) {
                    loading.visibility = View.GONE
                } else {
                    loading.visibility = View.VISIBLE
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                if (isChromeErrorUrl(url)) {
                    webPageReady = false
                    handleMainFrameLoadError(view, url, "chrome-error")
                    return
                }
                logColdFromAnswer("CALL_COLD_PAGE_FINISHED")
                if (!pendingOpenChatList && !holdSoCallSplashForCall) {
                    loading.visibility = View.GONE
                } else {
                    loading.visibility = View.GONE
                    showSoCallSplash()
                }
                webPageReady = true
                if (!url.isNullOrBlank()) {
                    // לא שומרים sticky chat= — רק כתובת בית נקייה | HYPER CORE TECH
                    SosSessionStore.setLastUrl(applicationContext, url)
                    if (::sosJsBridge.isInitialized) {
                        sosJsBridge.noteCommittedPageUrl(url)
                    }
                }
                injectNativeFlag()
                injectNativeFilePickScript()
                injectNativeVideoFixScript()
                injectWarmForCall()
                injectWarmForP2p()
                injectPendingDeepLink()
                injectPendingCallAction()
                flushOpenChatList()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                if (consoleMessage != null) {
                    Log.i(
                        TAG,
                        "JS ${consoleMessage.messageLevel()} ${consoleMessage.sourceId()}:${consoleMessage.lineNumber()} ${consoleMessage.message()}"
                    )
                }
                return super.onConsoleMessage(consoleMessage)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread { handleWebPermissionRequest(request) }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                Log.i(TAG, "onShowFileChooser accept=${fileChooserParams?.acceptTypes?.joinToString()}")
                try {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                } catch (_: Exception) {
                }
                this@MainActivity.filePathCallback = filePathCallback
                bridgePickRequestId = null
                val accept = fileChooserParams?.acceptTypes?.joinToString(",") ?: "*/*"
                val multiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                toast("פותח בחירת קבצים…")
                scheduleOpenPicker(accept, multiple)
                return true
            }
        }
    }

    /** נקרא מ-SosNativeShell.openFilePicker */
    fun openFilePickerFromJs(requestId: String, accept: String) {
        // JavascriptInterface רץ על thread רקע – חובה להעלות ל-UI עם השהייה קצרה אחרי gesture
        mainHandler.post {
            Log.i(TAG, "openFilePickerFromJs id=$requestId accept=$accept")
            toast("פותח בחירת קבצים…")
            try {
                filePathCallback?.onReceiveValue(null)
            } catch (_: Exception) {
            }
            filePathCallback = null
            bridgePickRequestId = requestId
            scheduleOpenPicker(accept, multiple = false)
        }
    }

    private fun scheduleOpenPicker(accept: String, multiple: Boolean) {
        // השהייה קצרה – WebView לפעמים בולע startActivity אם קוראים מיד מתוך gesture/JS bridge
        mainHandler.postDelayed({
            openPickerNow(accept, multiple)
        }, 120L)
    }

    private fun openPickerNow(accept: String, multiple: Boolean) {
        val mimes = normalizeMimeArray(accept)
        Log.i(TAG, "openPickerNow mimes=${mimes.joinToString()} multiple=$multiple")
        try {
            if (multiple) {
                openMultipleDocumentsLauncher.launch(mimes)
                return
            }
            openDocumentLauncher.launch(mimes)
        } catch (e: Exception) {
            Log.e(TAG, "OpenDocument failed, trying GetContent", e)
            try {
                getContentLauncher.launch("*/*")
            } catch (e2: Exception) {
                Log.e(TAG, "GetContent failed, trying legacy chooser", e2)
                try {
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    legacyChooserLauncher.launch(Intent.createChooser(intent, "בחר קובץ"))
                } catch (e3: Exception) {
                    Log.e(TAG, "All file pickers failed", e3)
                    toast("לא ניתן לפתוח את מנהל הקבצים")
                    finishFilePick(null)
                }
            }
        }
    }

    private fun normalizeMimeArray(accept: String): Array<String> {
        val parts = accept.split(',', ';')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .filter { it == "*/*" || (it.contains('/') && !it.contains(',') && it.length < 100) }
            .distinct()
        if (parts.isEmpty() || parts.contains("*/*")) return arrayOf("*/*")
        return parts.toTypedArray()
    }

    /** חיווי בחירת קובץ נייטיב – מופיע מיד במרכז, לא תלוי ב-WebView | HYPER CORE TECH */
    fun showNativeFilePickLoading(label: String = "טוען...") {
        runOnUiThread {
            filePickHideRunnable?.let { mainHandler.removeCallbacks(it) }
            filePickHideRunnable = null
            val overlay = filePickLoading ?: findViewById(R.id.filePickLoading)
            filePickLoading = overlay
            overlay?.findViewById<TextView>(R.id.filePickLoadingText)?.text = label
            overlay?.visibility = View.VISIBLE
            filePickShownAt = System.currentTimeMillis()
            // רק DOM ישיר – בלי App.showChatFilePickLoading (מונע לולאת show↔bridge) | HYPER CORE TECH
            showWebFilePickLoadingDomOnly(label)
        }
    }

    /** הסתרה מיידית כשהתצוגה המקדימה עלתה / ביטול | HYPER CORE TECH */
    fun hideNativeFilePickLoadingImmediate() {
        runOnUiThread {
            filePickHideRunnable?.let { mainHandler.removeCallbacks(it) }
            filePickHideRunnable = null
            filePickLoading?.visibility = View.GONE
            hideWebFilePickLoading()
        }
    }

    fun hideNativeFilePickLoading() {
        hideNativeFilePickLoadingImmediate()
    }

    private fun finishFilePick(uris: Array<Uri>?) {
        val webCallback = filePathCallback
        filePathCallback = null
        val bridgeId = bridgePickRequestId
        bridgePickRequestId = null

        if (!uris.isNullOrEmpty()) {
            showNativeFilePickLoading("טוען...")
        } else {
            hideNativeFilePickLoadingImmediate()
        }

        if (webCallback != null) {
            try {
                webCallback.onReceiveValue(uris)
            } catch (e: Exception) {
                Log.w(TAG, "filePathCallback failed", e)
            }
        }
        if (bridgeId != null) {
            deliverBridgeFiles(bridgeId, uris)
        }
    }

    /** עדכון שכבת Web בלי לקרוא חזרה ל-bridge | HYPER CORE TECH */
    private fun showWebFilePickLoadingDomOnly(label: String = "טוען...") {
        if (!this::webView.isInitialized) return
        val safe = label.replace("\\", "\\\\").replace("'", "\\'")
        val js = (
            "(function(){try{" +
                "var el=document.getElementById('chatFilePickLoading');" +
                "if(!el){el=document.createElement('div');el.id='chatFilePickLoading';el.className='chat-file-pick-loading is-visible';el.setAttribute('role','status');" +
                "el.innerHTML='<div class=\"chat-file-pick-loading__card\"><i class=\"fa-solid fa-spinner fa-spin chat-file-pick-loading__icon\" aria-hidden=\"true\"></i><span class=\"chat-file-pick-loading__text\"></span></div>';" +
                "document.body.appendChild(el);}" +
                "el.hidden=false;el.classList.add('is-visible');" +
                "var t=el.querySelector('.chat-file-pick-loading__text');if(t)t.textContent='$safe';" +
                "}catch(e){}})();"
            )
        try {
            webView.evaluateJavascript(js, null)
        } catch (_: Exception) {
        }
    }

    /** רק DOM – בלי App.hide (מונע לולאת hide↔bridge) | HYPER CORE TECH */
    private fun hideWebFilePickLoading() {
        if (!this::webView.isInitialized) return
        try {
            webView.evaluateJavascript(
                "(function(){try{var el=document.getElementById('chatFilePickLoading');if(el){el.classList.remove('is-visible');el.hidden=true;}}catch(e){}})();",
                null
            )
        } catch (_: Exception) {
        }
    }

    private fun parseChooserResult(resultCode: Int, data: Intent?): Array<Uri>? {
        if (resultCode != RESULT_OK || data == null) return null
        val clip = data.clipData
        if (clip != null && clip.itemCount > 0) {
            val list = ArrayList<Uri>(clip.itemCount)
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { list.add(it) }
            }
            if (list.isNotEmpty()) return list.toTypedArray()
        }
        data.data?.let { return arrayOf(it) }
        return null
    }

    private fun queryDisplayName(uri: Uri): String {
        var name: String? = null
        var cursor: Cursor? = null
        try {
            cursor = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            if (cursor != null && cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) name = cursor.getString(idx)
            }
        } catch (_: Exception) {
        } finally {
            try {
                cursor?.close()
            } catch (_: Exception) {
            }
        }
        if (!name.isNullOrBlank()) return name
        return uri.lastPathSegment?.substringAfterLast('/') ?: "file"
    }

    private fun querySize(uri: Uri): Long {
        var cursor: Cursor? = null
        try {
            cursor = contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)
            if (cursor != null && cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (idx >= 0 && !cursor.isNull(idx)) return cursor.getLong(idx)
            }
        } catch (_: Exception) {
        } finally {
            try {
                cursor?.close()
            } catch (_: Exception) {
            }
        }
        return -1L
    }

    private fun guessMime(name: String, fallback: String): String {
        val lower = name.lowercase()
        return when {
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".gif") -> "image/gif"
            lower.endsWith(".heic") || lower.endsWith(".heif") -> "image/heic"
            lower.endsWith(".mp4") -> "video/mp4"
            lower.endsWith(".webm") -> "video/webm"
            lower.endsWith(".mov") -> "video/quicktime"
            lower.endsWith(".mkv") -> "video/x-matroska"
            lower.endsWith(".3gp") -> "video/3gpp"
            else -> fallback.ifBlank { "application/octet-stream" }
        }
    }

    private fun deliverBridgeFiles(requestId: String, uris: Array<Uri>?) {
        if (!this::webView.isInitialized) return
        if (uris.isNullOrEmpty()) {
            hideNativeFilePickLoadingImmediate()
            val payload = JSONObject()
                .put("requestId", requestId)
                .put("files", JSONArray())
            val js = "window.dispatchEvent(new CustomEvent('sos-native-file-pick',{detail:$payload}));"
            webView.evaluateJavascript(js, null)
            return
        }

        // מחזקים תצוגת טעינה, נותנים ל-WebView לצייר, ורק אז קוראים/מקודדים ברקע | HYPER CORE TECH
        showNativeFilePickLoading("טוען...")
        val uriList = uris.toList()
        mainHandler.postDelayed({
            Thread {
                val filesJson = JSONArray()
                for (uri in uriList) {
                    try {
                        try {
                            contentResolver.takePersistableUriPermission(
                                uri,
                                Intent.FLAG_GRANT_READ_URI_PERMISSION
                            )
                        } catch (_: SecurityException) {
                        }
                        val id = UUID.randomUUID().toString()
                        val name = queryDisplayName(uri)
                        val rawMime = contentResolver.getType(uri) ?: ""
                        val mime = guessMime(name, rawMime)
                        val size = querySize(uri)
                        pickedNativeFiles[id] = uri to mime
                        val item = JSONObject()
                            .put("id", id)
                            .put("name", name)
                            .put("type", mime)
                            .put("size", size)
                            .put("url", "https://$NATIVE_FILE_HOST/file/$id")

                        // קבצים עד 16MB גם כ-base64 (fetch חוצה-מקור נכשל בלי CORS) | HYPER CORE TECH
                        val inlineLimit = 16L * 1024L * 1024L
                        if (size in 1..inlineLimit) {
                            try {
                                val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                                if (bytes != null && bytes.size <= inlineLimit.toInt()) {
                                    item.put(
                                        "base64",
                                        android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
                                    )
                                    item.put("size", bytes.size)
                                }
                            } catch (e: Exception) {
                                Log.w(TAG, "inline base64 failed, will use url fetch", e)
                            }
                        }
                        filesJson.put(item)
                    } catch (e: Exception) {
                        Log.e(TAG, "deliverBridgeFiles item failed", e)
                    }
                }
                val payload = JSONObject()
                    .put("requestId", requestId)
                    .put("files", filesJson)
                val js = "window.dispatchEvent(new CustomEvent('sos-native-file-pick',{detail:$payload}));"
                Log.i(
                    TAG,
                    "deliverBridgeFiles requestId=$requestId count=${filesJson.length()} hasBase64=${filesJson.length() > 0 && filesJson.optJSONObject(0)?.has("base64") == true}"
                )
                mainHandler.post {
                    try {
                        webView.evaluateJavascript(js, null)
                    } catch (e: Exception) {
                        Log.e(TAG, "deliverBridgeFiles dispatch failed", e)
                        hideNativeFilePickLoadingImmediate()
                    }
                }
            }.start()
        }, 60L)
    }

    /** GIF/תמונה מהמקלדת המובנית (Commit Content) → צינור קבצי הצ'אט | HYPER CORE TECH */
    private fun onKeyboardRichContent(info: InputContentInfoCompat, mime: String) {
        mainHandler.post {
            try {
                deliverKeyboardMedia(info, mime)
            } catch (e: Exception) {
                Log.e(TAG, "onKeyboardRichContent failed", e)
                toast("לא ניתן לטעון את ה-GIF")
                try {
                    info.releasePermission()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun deliverKeyboardMedia(info: InputContentInfoCompat, mimeHint: String) {
        if (!this::webView.isInitialized) return
        showNativeFilePickLoading("טוען...")
        val uri = info.contentUri
        val id = UUID.randomUUID().toString()
        val nameGuess = uri.lastPathSegment?.substringAfterLast('/') ?: "keyboard-gif.gif"
        val rawMime = contentResolver.getType(uri) ?: mimeHint
        val mime = guessMime(nameGuess, rawMime.ifBlank { "image/gif" })
        val safeName = when {
            nameGuess.contains('.') -> nameGuess
            mime == "image/gif" -> "keyboard.gif"
            mime == "image/png" -> "keyboard.png"
            mime == "image/webp" -> "keyboard.webp"
            mime.startsWith("image/") -> "keyboard.jpg"
            else -> "keyboard-media.bin"
        }
        pickedNativeFiles[id] = uri to mime
        keyboardContentInfo[id] = info

        val item = JSONObject()
            .put("id", id)
            .put("name", safeName)
            .put("type", mime)
            .put("url", "https://$NATIVE_FILE_HOST/file/$id")

        val inlineLimit = 16L * 1024L * 1024L
        try {
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
            if (bytes != null && bytes.isNotEmpty() && bytes.size <= inlineLimit.toInt()) {
                item.put("base64", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))
                item.put("size", bytes.size)
            } else if (bytes != null) {
                item.put("size", bytes.size)
            } else {
                item.put("size", querySize(uri))
            }
        } catch (e: Exception) {
            Log.w(TAG, "keyboard media read failed, falling back to url", e)
            item.put("size", querySize(uri))
        }

        val payload = JSONObject().put("file", item)
        val js = "window.dispatchEvent(new CustomEvent('sos-native-keyboard-media',{detail:$payload}));"
        Log.i(TAG, "deliverKeyboardMedia id=$id mime=$mime size=${item.opt("size")}")
        toast("מצרף GIF…")
        webView.evaluateJavascript(js, null)

        mainHandler.postDelayed({
            try {
                keyboardContentInfo.remove(id)?.releasePermission()
            } catch (_: Exception) {
            }
        }, 30_000L)
    }

    private fun handleWebPermissionRequest(request: PermissionRequest) {
        val need = mutableListOf<String>()
        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED
                    ) {
                        need += Manifest.permission.RECORD_AUDIO
                    }
                }
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                        != PackageManager.PERMISSION_GRANTED
                    ) {
                        need += Manifest.permission.CAMERA
                    }
                }
            }
        }
        if (need.isEmpty()) {
            grantWebPermissionIfAllowed(request)
            return
        }
        pendingWebPermission = request
        permissionLauncher.launch(need.distinct().toTypedArray())
    }

    private fun grantWebPermissionIfAllowed(request: PermissionRequest) {
        val granted = mutableListOf<String>()
        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        granted += resource
                    }
                }
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        granted += resource
                    }
                }
                else -> granted += resource
            }
        }
        try {
            if (granted.isNotEmpty()) {
                request.grant(granted.toTypedArray())
            } else {
                request.deny()
            }
        } catch (_: Exception) {
        }
    }

    private fun notifyJsPermissionsUpdated() {
        if (!this::webView.isInitialized) return
        val mic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val cam = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('sos-native-permissions',{detail:{mic:$mic,camera:$cam}}));",
            null
        )
    }

    private fun injectNativeFlag() {
        val js = """
            (function(){
              try {
                window.SOS_NATIVE_SHELL = true;
                window.SOS_NATIVE_HAS_FCM = ${BuildConfig.HAS_FCM};
                window.SOS_NATIVE_SHELL_VERSION = ${JSONObject.quote(BuildConfig.VERSION_NAME)};
                document.documentElement.setAttribute('data-sos-native','1');
                window.dispatchEvent(new Event('sos-native-ready'));
              } catch (e) {}
            })();
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    private fun injectNativeFilePickScript() {
        if (!this::webView.isInitialized) return
        try {
            val script = assets.open("sos-native-file-pick.js").bufferedReader().use { it.readText() }
            webView.evaluateJavascript(script, null)
            Log.i(TAG, "injected sos-native-file-pick.js")
        } catch (e: Exception) {
            Log.e(TAG, "failed to inject sos-native-file-pick.js", e)
            toast("שגיאת טעינת בוחר קבצים")
        }
    }

    /** מזריק תיקון פליי לבן של WebView על וידאו בצ'אט / תצוגה מקדימה | HYPER CORE TECH */
    private fun injectNativeVideoFixScript() {
        if (!this::webView.isInitialized) return
        try {
            val script = assets.open("sos-native-video-fix.js").bufferedReader().use { it.readText() }
            webView.evaluateJavascript(script, null)
            Log.i(TAG, "injected sos-native-video-fix.js")
        } catch (e: Exception) {
            Log.e(TAG, "failed to inject sos-native-video-fix.js", e)
            SosDebugLog.e("webview", "video-fix inject failed: ${e.message}")
        }
    }

    private fun isAllowedAppHost(host: String?): Boolean {
        return SosCommunity.isOwnHost(host)
    }

    private fun isAllowedApkUpdateHost(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        val h = host.lowercase()
        return SosCommunity.isOwnHost(h) ||
            h == "github.com" ||
            h == "raw.githubusercontent.com" ||
            h.endsWith(".github.com")
    }

    private fun toast(msg: String) {
        try {
            Toast.makeText(applicationContext, msg, Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
        }
    }

    private fun requestRuntimePermissions() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                needed += Manifest.permission.POST_NOTIFICATIONS
            }
        }
        listOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ).forEach { perm ->
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                needed += perm
            }
        }
        if (Build.VERSION.SDK_INT >= 31) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                != PackageManager.PERMISSION_GRANTED
            ) {
                needed += Manifest.permission.BLUETOOTH_CONNECT
            }
        }
        if (needed.isNotEmpty()) {
            permissionLauncher.launch(needed.toTypedArray())
        }
    }

    fun requestMediaPermissionsFromJs(needCamera: Boolean) {
        runOnUiThread {
            val needed = mutableListOf<String>()
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED
            ) {
                needed += Manifest.permission.RECORD_AUDIO
            }
            if (needCamera && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                != PackageManager.PERMISSION_GRANTED
            ) {
                needed += Manifest.permission.CAMERA
            }
            if (needed.isEmpty()) {
                notifyJsPermissionsUpdated()
                return@runOnUiThread
            }
            permissionLauncher.launch(needed.toTypedArray())
        }
    }

    private fun maybeRequestFullScreenIntentPermission() {
        if (Build.VERSION.SDK_INT < 34) return
        try {
            val prefs = getSharedPreferences("sos_native_session", MODE_PRIVATE)
            if (prefs.getBoolean("fsi_prompted_v1", false)) return
            val nm = getSystemService(NotificationManager::class.java) ?: return
            if (nm.canUseFullScreenIntent()) {
                prefs.edit().putBoolean("fsi_prompted_v1", true).apply()
                return
            }
            prefs.edit().putBoolean("fsi_prompted_v1", true).apply()
            val intent = Intent(
                Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
            Toast.makeText(
                this,
                "אפשר ל-SOS התראות מסך מלא לשיחות נכנסות",
                Toast.LENGTH_LONG
            ).show()
        } catch (_: Exception) {
        }
    }

    private fun maybeRequestBatteryOptimizationExemption() {
        try {
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
            }
        } catch (_: Exception) {
        }
    }

    /** Xiaomi keeps its own list of permissions, outside Android's. @return null when it cannot be read */
    private fun miuiAllowed(op: Int): Boolean? = try {
        val ops = getSystemService(APP_OPS_SERVICE) as android.app.AppOpsManager
        val m = android.app.AppOpsManager::class.java.getMethod(
            "checkOpNoThrow", Integer.TYPE, Integer.TYPE, String::class.java
        )
        (m.invoke(ops, op, android.os.Process.myUid(), packageName) as Int) == android.app.AppOpsManager.MODE_ALLOWED
    } catch (_: Throwable) {
        null
    }

    private var wakePermissionDialog: androidx.appcompat.app.AlertDialog? = null

    /**
     * Xiaomi, Oppo, Vivo, Huawei and others stop apps in the background, and do not let a call open its
     * screen on a locked phone, unless the owner allows it. Android has no dialog for that, so the right
     * settings screen is opened, one after the other, until everything a call needs is allowed.
     */
    private fun checkWakePermissions() {
        try {
            if (isFinishing || !isHostAlive || wakePermissionDialog?.isShowing == true) return
            if (openedFromCallIntent || SosIncomingCallSession.isAnsweredPhase(this)) return
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            // One question at a time: the battery question comes first.
            if (!pm.isIgnoringBatteryOptimizations(packageName)) return
            val prefs = getSharedPreferences("sos_native_session", MODE_PRIVATE)
            if (System.currentTimeMillis() < prefs.getLong("wake_perm_later", 0L)) return

            fun screen(pkg: String, cls: String): Intent? =
                Intent().setClassName(pkg, cls).takeIf { packageManager.resolveActivity(it, 0) != null }

            val miuiAutostart = screen(
                "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"
            )
            val hebrew = java.util.Locale.getDefault().language in listOf("iw", "he")
            var target: Intent? = null
            var text = ""
            if (miuiAutostart != null) {
                val auto = miuiAllowed(10008)
                val lock = miuiAllowed(10020)
                val popup = miuiAllowed(10021)
                SosDebugLog.i("perm", "miui autostart=$auto lockscreen=$lock popup=$popup")
                val askedOnce = prefs.getBoolean("autostart_asked_v1", false)
                if (auto == false || (auto == null && !askedOnce)) {
                    target = miuiAutostart
                    text = if (hebrew) "כדי ששיחות יצלצלו גם כשהמסך כבוי, הפעילו את SOS ברשימה שתיפתח."
                    else "To let calls ring while the screen is off, turn on SOS in the list that opens."
                } else if (lock == false || popup == false) {
                    target = screen(
                        "com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity"
                    )?.putExtra("extra_pkgname", packageName)
                    text = if (hebrew) "כדי ששיחה תיפתח על מסך נעול, אשרו במסך שייפתח:\n\n• הצגה במסך הנעילה\n• פתיחת חלונות חדשים בזמן ריצה ברקע"
                    else "To let a call open on a locked screen, allow in the next screen:\n\n• Show on Lock screen\n• Open new windows while running in the background"
                }
            } else if (!prefs.getBoolean("autostart_asked_v1", false)) {
                target = listOf(
                    "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
                    "com.oplus.safecenter" to "com.oplus.safecenter.permission.startup.StartupAppListActivity",
                    "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
                    "com.huawei.systemmanager" to "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
                    "com.hihonor.systemmanager" to "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
                ).mapNotNull { (p, c) -> screen(p, c) }.firstOrNull()
                text = if (hebrew) "כדי ששיחות יצלצלו גם כשהמסך כבוי, הפעילו את SOS ברשימה שתיפתח."
                else "To let calls ring while the screen is off, turn on SOS in the list that opens."
            }
            val open = target ?: return
            wakePermissionDialog = androidx.appcompat.app.AlertDialog.Builder(this)
                .setMessage(text)
                .setPositiveButton(if (hebrew) "המשך" else "Continue") { _, _ ->
                    prefs.edit().putBoolean("autostart_asked_v1", true).apply()
                    try {
                        startActivity(open)
                    } catch (err: Exception) {
                        SosDebugLog.w("perm", "settings screen failed: ${err.message}")
                    }
                }
                .setNegativeButton(if (hebrew) "אחר כך" else "Later") { _, _ ->
                    prefs.edit().putLong("wake_perm_later", System.currentTimeMillis() + 3L * 86_400_000L).apply()
                }
                .show()
        } catch (err: Exception) {
            SosDebugLog.w("perm", "wake permissions check failed: ${err.message}")
        }
    }

    private fun startKeepAliveService() {
        SosForegroundService.start(this)
    }

    /** חלק עדכון APK – הורדה לקאש + התקנה מעל הקיימת | HYPER CORE TECH */
    fun startApkUpdateInstall(apkUrl: String) {
        if (apkUpdateInFlight) {
            toast("העדכון כבר בהורדה…")
            return
        }
        val parsed = try {
            Uri.parse(apkUrl.trim())
        } catch (_: Exception) {
            null
        }
        if (parsed == null || parsed.scheme != "https" || !isAllowedApkUpdateHost(parsed.host)) {
            SosDebugLog.e("apk", "rejected update host")
            toast("כתובת עדכון לא מורשית")
            return
        }
        apkUpdateInFlight = true
        toast("מוריד עדכון לאפליקציה…")
        Thread({
            try {
                val resolvedUrl = normalizeApkDownloadUrl(apkUrl)
                val resolved = Uri.parse(resolvedUrl)
                if (resolved.scheme != "https" || !isAllowedApkUpdateHost(resolved.host)) {
                    throw IllegalStateException("apk host not allowed")
                }
                SosDebugLog.i("apk", "download start host=${resolved.host}")
                val client = okhttp3.OkHttpClient.Builder()
                    .followRedirects(true)
                    .followSslRedirects(true)
                    .connectTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
                    .readTimeout(10, java.util.concurrent.TimeUnit.MINUTES)
                    .writeTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
                    .callTimeout(0, java.util.concurrent.TimeUnit.SECONDS)
                    .build()
                val req = okhttp3.Request.Builder()
                    .url(resolvedUrl)
                    .header("User-Agent", "SOSNativeShell/${BuildConfig.VERSION_NAME}")
                    .header("Accept", "application/octet-stream,*/*")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        throw IllegalStateException("HTTP ${resp.code}")
                    }
                    val body = resp.body ?: throw IllegalStateException("empty body")
                    val declared = body.contentLength()
                    val outDir = java.io.File(cacheDir, "updates").apply { mkdirs() }
                    val outFile = java.io.File(outDir, "sos-update.apk")
                    body.byteStream().use { input ->
                        outFile.outputStream().use { output -> input.copyTo(output) }
                    }
                    val size = outFile.length()
                    SosDebugLog.i("apk", "download done bytes=$size declared=$declared")
                    if (!outFile.exists() || size < 50_000L) {
                        throw IllegalStateException("apk too small ($size)")
                    }
                    // דף HTML/שגיאה מ-GitHub במקום APK | HYPER CORE TECH
                    outFile.inputStream().use { peek ->
                        val magic = ByteArray(4)
                        val n = peek.read(magic)
                        val isZip = n >= 2 && magic[0] == 0x50.toByte() && magic[1] == 0x4B.toByte()
                        if (!isZip) {
                            throw IllegalStateException("not an apk/zip payload")
                        }
                    }
                    pendingApkUpdateFile = outFile
                    mainHandler.post {
                        apkUpdateInFlight = false
                        launchApkInstaller(outFile)
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "startApkUpdateInstall failed", e)
                SosDebugLog.e("apk", "download failed: ${e.message}")
                mainHandler.post {
                    apkUpdateInFlight = false
                    toast("הורדת העדכון נכשלה")
                }
            }
        }, "sos-apk-update").start()
    }

    /** github.com/.../raw/... → raw.githubusercontent.com ליציבות הורדה | HYPER CORE TECH */
    private fun normalizeApkDownloadUrl(url: String): String {
        val trimmed = url.trim()
        val rawHost = Regex(
            """^https?://github\.com/([^/]+)/([^/]+)/raw/([^/]+)/(.+)$""",
            RegexOption.IGNORE_CASE
        ).matchEntire(trimmed)
        if (rawHost != null) {
            val user = rawHost.groupValues[1]
            val repo = rawHost.groupValues[2]
            val ref = rawHost.groupValues[3]
            val path = rawHost.groupValues[4]
            return "https://raw.githubusercontent.com/$user/$repo/$ref/$path"
        }
        return trimmed
    }

    private fun maybeResumePendingApkInstall() {
        val file = pendingApkUpdateFile ?: return
        if (!file.exists()) {
            pendingApkUpdateFile = null
            return
        }
        if (Build.VERSION.SDK_INT >= 26 && !packageManager.canRequestPackageInstalls()) {
            return
        }
        launchApkInstaller(file)
    }

    private fun launchApkInstaller(file: java.io.File) {
        try {
            if (Build.VERSION.SDK_INT >= 26 && !packageManager.canRequestPackageInstalls()) {
                pendingApkUpdateFile = file
                toast("אפשר התקנת עדכונים עבור SOS")
                val settings = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                )
                startActivity(settings)
                return
            }
            val uri = androidx.core.content.FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                file
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            toast("אשר את עדכון האפליקציה")
        } catch (e: Exception) {
            Log.e(TAG, "launchApkInstaller failed", e)
            toast("לא ניתן לפתוח את מתקין העדכון")
        }
    }

    companion object {
        private const val TAG = "SosMain"
        const val NATIVE_FILE_HOST = "sos-native.app"

        const val EXTRA_OPEN_URL = "open_url"
        const val EXTRA_START_IN_BACKGROUND = "start_in_background"
        const val EXTRA_CALL_ACTION = "call_action"
        const val EXTRA_CALL_PEER = "call_peer"
        const val EXTRA_CALL_TYPE = "call_type"
        const val EXTRA_WARM_FOR_CALL = "warm_for_call"
        const val EXTRA_WARM_FOR_SECURE_WRAP = "warm_for_secure_wrap"
        const val EXTRA_WARM_FOR_P2P = "warm_for_p2p"
        const val CALL_ACTION_ANSWER = "answer"
        const val CALL_ACTION_DECLINE = "decline"
        const val CALL_ACTION_HANGUP = "hangup"
        const val EXTRA_NATIVE_INCALL_UI = "native_incall_ui"
        const val EXTRA_OPEN_CHAT_LIST = "open_chat_list"
        const val EXTRA_EMERGENCY_LAUNCH = "open_emergency"

        @JvmField
        @Volatile
        var isHostAlive: Boolean = false

        /** Activity עדיין קיימת (גם ברקע) – WebView מנהל P2P. Native רק אחרי onDestroy | HYPER CORE TECH */
        @JvmField
        @Volatile
        var isActivityAlive: Boolean = false

        /** The app's own page exists, also when it is only hidden behind another app. */
        fun hasOpenPage(): Boolean = hostRef?.get()?.let { !it.isFinishing && !it.isDestroyed } == true


        /** elapsedRealtime at Native Answer click — for CALL_COLD_* msFromAnswer markers. */
        @JvmField
        @Volatile
        var coldAnswerClickElapsed: Long = 0L

        fun noteColdAnswerClick() {
            coldAnswerClickElapsed = android.os.SystemClock.elapsedRealtime()
            SosDebugLog.i("call", "CALL_COLD_ANSWER_CLICK")
        }

        @Volatile
        private var hostRef: java.lang.ref.WeakReference<MainActivity>? = null

        /** מעיר טיימרים/WebView בזמן העברת קובץ ברקע | HYPER CORE TECH */
        fun pumpWebViewKeepAlive() {
            val act = hostRef?.get() ?: return
            act.runOnUiThread {
                try {
                    if (!act::webView.isInitialized) return@runOnUiThread
                    act.webView.resumeTimers()
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        act.webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
                    }
                } catch (_: Exception) {
                }
            }
        }

        /** פותח את ה-WebView בחזית אחרי מענה מכרטיסיית CallStyle | HYPER CORE TECH */
        fun bringHostToFront(
            context: Context,
            peer: String,
            callType: String,
            openUrl: String? = null
        ) {
            val app = context.applicationContext
            val pk = peer.trim().lowercase()
            val type = when (callType.trim().lowercase()) {
                "video", "v", "v-offer" -> "video"
                else -> "voice"
            }
            val intent = Intent(app, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                putExtra(EXTRA_OPEN_URL, openUrl?.ifBlank { null } ?: SosCallUrls.acceptPage(type))
                putExtra(EXTRA_CALL_ACTION, CALL_ACTION_ANSWER)
                putExtra(EXTRA_CALL_PEER, pk)
                putExtra(EXTRA_CALL_TYPE, type)
            }
            try {
                val opts = IncomingCallActivity.backgroundStartOptions()
                if (opts != null) app.startActivity(intent, opts) else app.startActivity(intent)
            } catch (err: Exception) {
                SosDebugLog.i("call", "bringHost start fail ${err.message}")
            }
            hostRef?.get()?.runOnUiThread {
                hostRef?.get()?.pulseKeepCallInFront("bringHost")
            }
        }

        /** מנקה warm שיחה מה־Activity החי – אחרי ענה/ניתוק | HYPER CORE TECH */
        fun clearWarmOnHost(reason: String = "bridge") {
            val act = hostRef?.get() ?: return
            act.runOnUiThread {
                try {
                    act.clearWarmCallState(reason)
                } catch (_: Exception) {
                }
            }
        }

        fun cancelKeepFrontAfterDecline() {
            val act = hostRef?.get()
            if (act != null) {
                act.runOnUiThread {
                    try {
                        act.declineKeepFrontCancelled = true
                        act.cancelPendingKeepFrontCallbacks()
                        act.moveTaskToBack(true)
                    } catch (_: Exception) {
                    }
                }
            }
            SosDebugLog.i("call", "DECLINE_CANCEL_KEEPFRONT")
        }

        /**
         * After opaque verifier processes backlog with no fresh authenticated ring,
         * release background WebView ownership so feed/P2P do not keep running.
         */
        fun verifyOnlyIdleShutdown() {
            val act = hostRef?.get() ?: return
            act.runOnUiThread {
                try {
                    if (act.verifyOnlyShutdownScheduled) return@runOnUiThread
                    if (isHostAlive && !act.isBackgroundWarmIntent(act.intent)) return@runOnUiThread
                    if (SosIncomingCallSession.isAnsweredPhase(act)) return@runOnUiThread
                    if (!SosIncomingCallSession.ringingPeer(act).isNullOrBlank()) return@runOnUiThread
                    act.verifyOnlyShutdownScheduled = true
                    SosDebugLog.i("call", "VERIFY_ONLY_IDLE_SHUTDOWN")
                    android.util.Log.i(TAG, "VERIFY_ONLY_IDLE_SHUTDOWN")
                    act.clearWarmCallState("verify-only-idle")
                    SosRelayWatcher.clearSecureWarmInFlight()
                    NotificationHelper.cancelSecureVerifierWake(act)
                    try {
                        SosP2pOwner.onActivityGone(SosSessionStore.isP2pStandbyEnabled(act))
                    } catch (_: Exception) {
                    }
                    act.mainHandler.postDelayed({
                        try {
                            if (isHostAlive && !act.isBackgroundWarmIntent(act.intent)) return@postDelayed
                            if (!SosIncomingCallSession.ringingPeer(act).isNullOrBlank()) return@postDelayed
                            act.moveTaskToBack(true)
                            act.finishAndRemoveTask()
                        } catch (_: Exception) {
                            try { act.finish() } catch (_: Exception) {}
                        }
                    }, 2500L)
                } catch (_: Exception) {
                }
            }
        }

        /** Opaque 1059 wake — minimal verifier Activity (NOT videos.html). */
        fun warmHostForSecureWrap(context: Context, recovery: Boolean = false) {
            val app = context.applicationContext
            // If a live host already exists, only inject — never ring from Native alone.
            hostRef?.get()?.runOnUiThread {
                try {
                    hostRef?.get()?.let { act ->
                        act.warmForSecureWrapPending = true
                        if (act.webPageReady) act.injectSecureWrapProcessing()
                    }
                } catch (_: Exception) {
                }
            }
            if (isHostAlive) {
                SosDebugLog.i("call", "SECURE_WAKE hostAlive inject")
                return
            }
            try {
                NotificationHelper.showSecureVerifierWake(app, recovery = recovery)
            } catch (err: Exception) {
                SosDebugLog.i("call", "warmSecureWrap fail ${err.message}")
                SecureCallWakeActivity.clearLaunchInFlight()
                SosRelayWatcher.clearSecureWarmInFlight()
            }
        }

        /**
         * Live MainActivity already up: encrypted pending wraps are available.
         * Notify WebView to peek → dispatch → ACK. Never ring for answer/candidate.
         * Retries: correctness must not depend on a single evaluateJavascript delivery.
         */
        fun notifySecurePendingAvailable(context: Context) {
            val app = context.applicationContext
            val count = try {
                SosPendingCallStore.peekSecureWrapCount(app)
            } catch (_: Exception) {
                0
            }
            android.util.Log.i(TAG, "CALL_NATIVE_HANDOFF_REV=2")
            SosDebugLog.i("call", "CALL_NATIVE_HANDOFF_REV=2")
            android.util.Log.i(TAG, "CALL_NATIVE_PENDING_AVAILABLE count=$count")
            SosDebugLog.i("call", "CALL_NATIVE_PENDING_AVAILABLE count=$count")
            if (count <= 0) return
            val delays = longArrayOf(0L, 400L, 1000L, 2000L)
            delays.forEach { delayMs ->
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    try {
                        hostRef?.get()?.injectLiveSecurePendingReconcile(
                            if (delayMs == 0L) "native-pending" else "native-pending-retry"
                        )
                    } catch (_: Exception) {
                    }
                }, delayMs)
            }
        }

        /** מעיר/מחמם את ה-WebView ברקע בזמן צלצול כדי שענה יהיה מיידי | HYPER CORE TECH */
        fun warmHostForIncomingCall(context: Context, peer: String, callType: String) {
            val app = context.applicationContext
            val pk = peer.trim().lowercase()
            if (pk.length != 64) return
            val type = when (callType.trim().lowercase()) {
                "video", "v", "v-offer" -> "video"
                else -> "voice"
            }
            val intent = Intent(app, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_NO_USER_ACTION
                putExtra(EXTRA_START_IN_BACKGROUND, true)
                putExtra(EXTRA_WARM_FOR_CALL, true)
                putExtra(EXTRA_CALL_PEER, pk)
                putExtra(EXTRA_CALL_TYPE, type)
                putExtra(EXTRA_OPEN_URL, SosCallUrls.warmPage())
            }
            try {
                app.startActivity(intent)
            } catch (_: Exception) {
            }
        }

        fun startBackgroundCallAccept(
            context: Context,
            peer: String,
            callType: String,
            openUrl: String? = null
        ) {
            val app = context.applicationContext
            val pk = peer.trim().lowercase()
            if (pk.length != 64) return
            val type = when (callType.trim().lowercase()) {
                "video", "v", "v-offer" -> "video"
                else -> "voice"
            }
            val intent = Intent(app, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_NO_USER_ACTION
                putExtra(EXTRA_START_IN_BACKGROUND, true)
                putExtra(EXTRA_NATIVE_INCALL_UI, true)
                putExtra(EXTRA_CALL_ACTION, CALL_ACTION_ANSWER)
                putExtra(EXTRA_CALL_PEER, pk)
                putExtra(EXTRA_CALL_TYPE, type)
                putExtra(EXTRA_OPEN_URL, openUrl?.ifBlank { null } ?: SosCallUrls.acceptPage(type))
            }
            try {
                app.startActivity(intent)
            } catch (_: Exception) {
            }
        }

        fun startBackgroundCallDecline(context: Context, peer: String, callType: String) {
            val app = context.applicationContext
            SosNativeCallVerifier.sendDecline(app, peer, callType)
            // The page behind the ring screen shows the same call. Close it there too, without a second message to the caller.
            val act = hostRef?.get() ?: return
            val peerJs = JSONObject.quote(peer.trim().lowercase())
            act.runOnUiThread {
                try {
                    act.webView.evaluateJavascript(
                        "try{window.NostrApp&&NostrApp.closeDeclinedCallFromNative&&NostrApp.closeDeclinedCallFromNative($peerJs)}catch(e){}",
                        null
                    )
                } catch (_: Exception) {
                }
            }
        }

        fun startBackgroundCallHangup(context: Context, peer: String, callType: String) {
            val app = context.applicationContext
            val intent = Intent(app, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_NO_USER_ACTION
                putExtra(EXTRA_START_IN_BACKGROUND, true)
                putExtra(EXTRA_CALL_ACTION, CALL_ACTION_HANGUP)
                putExtra(EXTRA_CALL_PEER, peer.trim().lowercase())
                putExtra(EXTRA_CALL_TYPE, callType)
            }
            try {
                app.startActivity(intent)
            } catch (_: Exception) {
            }
        }

        fun bringToFrontChatList(context: Context) {
            val app = context.applicationContext
            val intent = Intent(app, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                putExtra(EXTRA_OPEN_CHAT_LIST, true)
                putExtra(EXTRA_OPEN_URL, SosCallUrls.warmPage())
            }
            try {
                app.startActivity(intent)
                hostRef?.get()?.runOnUiThread {
                    hostRef?.get()?.injectOpenChatList()
                }
            } catch (_: Exception) {
            }
        }

        /** מחמם WebView ברקע לשימור / חידוש P2P DataChannel | HYPER CORE TECH */
        fun warmHostForP2p(context: Context, peer: String?) {
            val app = context.applicationContext
            if (isHostAlive) return
            val pk = peer?.trim()?.lowercase()?.takeIf { it.matches(Regex("^[0-9a-f]{64}$")) }
            val intent = Intent(app, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_NO_USER_ACTION
                putExtra(EXTRA_START_IN_BACKGROUND, true)
                putExtra(EXTRA_WARM_FOR_P2P, true)
                if (!pk.isNullOrBlank()) putExtra(EXTRA_CALL_PEER, pk)
                putExtra(EXTRA_OPEN_URL, SosCallUrls.warmPage())
            }
            try {
                app.startActivity(intent)
            } catch (_: Exception) {
            }
        }
    }
}
