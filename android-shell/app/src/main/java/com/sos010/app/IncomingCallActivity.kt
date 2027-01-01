package com.sos010.app

import android.app.ActivityOptions
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Outline
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.Executors

/**
 * מסך צלצול נכנס – ענה פותח את MainActivity בחזית (WebRTC/מיקרופון דורשים Activity גלויה).
 * חימום WebView מתחיל כבר במסך הצלצול (לא כ־start ברקע שמערכת אנדרואיד מעכבת).
 */
class IncomingCallActivity : AppCompatActivity() {

    private var peer: String = ""
    private var callType: String = "voice"
    private var openUrl: String = ""
    private var handled = false
    private var avatarLoadToken = 0
    private var warmed = false

    private val dismissReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != ACTION_DISMISS) return
            val p = intent.getStringExtra(EXTRA_PEER)?.lowercase().orEmpty()
            if (p.isBlank() || p == peer || peer.isBlank()) {
                if (handled) return
                finishAndRemoveTaskSafe()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableLockScreenFlags()
        setContentView(R.layout.activity_incoming_call)
        clipAvatarFrame()
        bindFromIntent(intent)
        wireButtons()
        registerDismissReceiver()
        // חימום מיידי כל עוד מסך הצלצול בחזית – עוקף עיכוב startActivity ברקע | HYPER CORE TECH
        warmWebViewNow()
        if (intent?.getBooleanExtra(EXTRA_AUTO_ANSWER, false) == true) {
            findViewById<View>(R.id.incomingRoot)?.post { onAnswer() }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handled = false
        bindFromIntent(intent)
        warmWebViewNow()
        if (intent.getBooleanExtra(EXTRA_AUTO_ANSWER, false)) {
            findViewById<View>(R.id.incomingRoot)?.post { onAnswer() }
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(dismissReceiver)
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    private fun enableLockScreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
            try {
                val kg = getSystemService(KeyguardManager::class.java)
                kg?.requestDismissKeyguard(this, null)
            } catch (_: Exception) {
            }
        }
        @Suppress("DEPRECATION")
        window.addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_ALLOW_LOCK_WHILE_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
        )
    }

    private fun clipAvatarFrame() {
        val frame = findViewById<View>(R.id.incomingAvatarFrame) ?: return
        frame.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setOval(0, 0, view.width, view.height)
            }
        }
        frame.clipToOutline = true
    }

    private fun bindFromIntent(intent: Intent?) {
        peer = intent?.getStringExtra(EXTRA_PEER)?.trim()?.lowercase().orEmpty()
        callType = when (intent?.getStringExtra(EXTRA_CALL_TYPE)?.trim()?.lowercase()) {
            "video", "v", "v-offer" -> "video"
            else -> "voice"
        }
        openUrl = intent?.getStringExtra(EXTRA_OPEN_URL).orEmpty().ifBlank {
            SosCallUrls.acceptPage(callType)
        }
        val name = intent?.getStringExtra(EXTRA_CALLER_NAME)?.trim().orEmpty().ifBlank {
            SosContactCache.displayName(this, peer, getString(R.string.call_someone))
        }
        val pictureUrl = intent?.getStringExtra(EXTRA_CALLER_PICTURE)?.trim().orEmpty().ifBlank {
            SosContactCache.get(this, peer)?.picture.orEmpty()
        }

        findViewById<TextView>(R.id.incomingCallerName).text = name
        findViewById<TextView>(R.id.incomingCallLabel).text =
            if (callType == "video") getString(R.string.incoming_video_call)
            else getString(R.string.incoming_voice_call)
        findViewById<TextView>(R.id.incomingCallSub).text =
            getString(R.string.incoming_call_tap_answer)
        findViewById<View>(R.id.ringingActions)?.visibility = View.VISIBLE
        findViewById<View>(R.id.inCallActions)?.visibility = View.GONE
        bindAvatar(name, pictureUrl)
    }

    private fun bindAvatar(name: String, pictureUrl: String?) {
        val letterView = findViewById<TextView>(R.id.incomingAvatarLetter)
        val imageView = findViewById<ImageView>(R.id.incomingAvatarImage)
        letterView.visibility = View.VISIBLE
        letterView.text = name.take(1).ifBlank { "S" }.uppercase()
        imageView.visibility = View.GONE
        imageView.setImageDrawable(null)

        val url = pictureUrl?.trim().orEmpty()
        if (url.isBlank()) return

        val token = ++avatarLoadToken
        val cached = SosContactCache.getCachedBitmap(url)
        if (cached != null) {
            imageView.setImageBitmap(cached)
            imageView.visibility = View.VISIBLE
            letterView.visibility = View.GONE
            return
        }

        avatarExecutor.execute {
            val bmp = try {
                SosContactCache.loadBitmap(this@IncomingCallActivity, url)
            } catch (_: Exception) {
                null
            } ?: return@execute
            runOnUiThread {
                if (isFinishing || token != avatarLoadToken) return@runOnUiThread
                imageView.setImageBitmap(bmp)
                imageView.visibility = View.VISIBLE
                letterView.visibility = View.GONE
            }
        }
    }

    private fun wireButtons() {
        findViewById<ImageButton>(R.id.btnAnswer).setOnClickListener { onAnswer() }
        findViewById<ImageButton>(R.id.btnDecline).setOnClickListener { onDecline() }
    }

    /** מחמם WebView בזמן צלצול – במהלך fastwake לא טוענים videos.html לפני Answer */
    private fun warmWebViewNow() {
        if (warmed || peer.length != 64) return
        warmed = true
        SosDebugLog.i("call", "ring UI warm peer=redacted (defer full UI until answer)")
        // PART G: RING before full Home. Do NOT boot videos.html until Answer.
        // Only the empty web engine is started, so that the page opens faster after Answer.
        prewarmEngine(applicationContext)
    }

    private fun onAnswer() {
        if (handled) return
        handled = true
        MainActivity.noteColdAnswerClick()
        SosIncomingCallSession.markAnswered(applicationContext, peer)
        SosDebugLog.i("call", "ANSWER_CLEARS_PENDING_DECLINE")
        android.util.Log.i("IncomingCall", "ANSWER_CLEARS_PENDING_DECLINE")
        rememberPendingOfferHandled()
        NotificationHelper.cancelIncomingCall(applicationContext, stopSound = true, dismissUi = false)
        CallSoundHelper.stopRingtone()
        findViewById<TextView>(R.id.incomingCallSub)?.text = getString(R.string.call_connecting)
        SosDebugLog.i("call", "answer → MainActivity peer=redacted type=$callType")

        // בחזית – Android נותן מיקרופון/WebRTC רק כש־Activity גלויה | HYPER CORE TECH
        val launch = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            putExtra(MainActivity.EXTRA_OPEN_URL, openUrl)
            putExtra(MainActivity.EXTRA_CALL_ACTION, MainActivity.CALL_ACTION_ANSWER)
            putExtra(MainActivity.EXTRA_CALL_PEER, peer)
            putExtra(MainActivity.EXTRA_CALL_TYPE, callType)
        }
        try {
            startActivity(launch)
        } catch (err: Exception) {
            SosDebugLog.i("call", "answer start Main failed ${err.message}")
        }
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
        MainActivity.bringHostToFront(applicationContext, peer, callType, openUrl)
        // לא finish מיד – בשיאומי כרטיסיית CallStyle מחזירה לשולחן אם המסך נעלם מהר | HYPER CORE TECH
        Handler(Looper.getMainLooper()).postDelayed({
            if (!isFinishing) finishAndRemoveTaskSafe()
        }, 900L)
    }

    private fun onDecline() {
        if (handled) return
        handled = true
        SosSecureCallSessionStore.markActiveDeclined(applicationContext)
        SosIncomingCallSession.markDeclined(applicationContext, peer)
        rememberPendingOfferHandled()
        // Prefer verifier disconnect; do not clear entire queue before ACK path runs.
        NotificationHelper.cancelIncomingCall(applicationContext, stopSound = true, dismissUi = false)
        NotificationHelper.cancelSecureVerifierWake(applicationContext)
        CallSoundHelper.stopAll()
        MainActivity.cancelKeepFrontAfterDecline()
        MainActivity.startBackgroundCallDecline(applicationContext, peer, callType)
        finishAndRemoveTaskSafe()
    }

    private fun rememberPendingOfferHandled() {
        try {
            val id = SosPendingCallStore.extractEventId(applicationContext)
            SosIncomingCallSession.rememberHandledOffer(applicationContext, id)
        } catch (_: Exception) {
        }
    }

    private fun finishAndRemoveTaskSafe() {
        try {
            finishAndRemoveTask()
        } catch (_: Exception) {
            finish()
        }
    }

    private fun registerDismissReceiver() {
        val filter = IntentFilter(ACTION_DISMISS)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(dismissReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(dismissReceiver, filter)
        }
    }

    companion object {
        const val ACTION_DISMISS = "com.sos010.app.ACTION_DISMISS_INCOMING_CALL"
        const val ACTION_CALL_CONNECTED = "com.sos010.app.ACTION_NATIVE_CALL_CONNECTED"
        const val ACTION_CALL_ENDED = "com.sos010.app.ACTION_NATIVE_CALL_ENDED"
        const val EXTRA_PEER = "call_peer"
        const val EXTRA_CALL_TYPE = "call_type"
        const val EXTRA_CALLER_NAME = "caller_name"
        const val EXTRA_CALLER_PICTURE = "caller_picture"
        const val EXTRA_OPEN_URL = "open_url"
        const val EXTRA_AUTO_ANSWER = "auto_answer"

        private val avatarExecutor = Executors.newSingleThreadExecutor()
        private var engine: android.webkit.WebView? = null

        private fun prewarmEngine(app: Context) {
            if (engine != null) return
            try {
                engine = android.webkit.WebView(app).also {
                    // Without this the whole app falls, also the service that listens for calls, when Android frees the page process
                    it.webViewClient = object : android.webkit.WebViewClient() {
                        override fun onRenderProcessGone(
                            view: android.webkit.WebView?,
                            detail: android.webkit.RenderProcessGoneDetail?
                        ): Boolean {
                            try { view?.destroy() } catch (_: Exception) {}
                            if (engine === view) engine = null
                            return true
                        }
                    }
                    it.loadUrl("about:blank")
                }
                Handler(Looper.getMainLooper()).postDelayed({
                    try { engine?.destroy() } catch (_: Exception) {}
                    engine = null
                }, 60_000L)
            } catch (_: Exception) {
                engine = null
            }
        }

        fun launch(
            context: Context,
            peer: String,
            callType: String,
            callerName: String,
            openUrl: String,
            callerPicture: String = ""
        ) {
            val app = context.applicationContext
            val pk = peer.trim().lowercase()
            val picture = callerPicture.trim().ifBlank {
                SosContactCache.get(app, peer)?.picture.orEmpty()
            }
            val intent = ringIntent(
                app, pk, callType, callerName, openUrl, picture,
                autoAnswer = false,
                noUserAction = true
            )
            try {
                val opts = backgroundStartOptions()
                if (opts != null) app.startActivity(intent, opts) else app.startActivity(intent)
                SosDebugLog.i("call", "launch IncomingCall peer=redacted")
            } catch (err: Exception) {
                SosDebugLog.i("call", "launch IncomingCall fail ${err.message}")
            }
        }

        fun lockScreenIntent(
            context: Context,
            peer: String,
            callType: String,
            callerName: String,
            openUrl: String,
            callerPicture: String = ""
        ): Intent {
            return ringIntent(
                context.applicationContext,
                peer,
                callType,
                callerName,
                openUrl,
                callerPicture,
                autoAnswer = false,
                noUserAction = true
            )
        }

        fun answerIntent(
            context: Context,
            peer: String,
            callType: String,
            callerName: String,
            openUrl: String,
            callerPicture: String = ""
        ): Intent {
            return ringIntent(
                context.applicationContext,
                peer,
                callType,
                callerName,
                openUrl,
                callerPicture,
                autoAnswer = true,
                noUserAction = false
            )
        }

        private fun ringIntent(
            app: Context,
            peer: String,
            callType: String,
            callerName: String,
            openUrl: String,
            callerPicture: String,
            autoAnswer: Boolean,
            noUserAction: Boolean = false
        ): Intent {
            return Intent(app, IncomingCallActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
                if (noUserAction) addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION)
                putExtra(EXTRA_PEER, peer)
                putExtra(EXTRA_CALL_TYPE, callType)
                putExtra(EXTRA_CALLER_NAME, callerName)
                putExtra(EXTRA_CALLER_PICTURE, callerPicture)
                putExtra(EXTRA_OPEN_URL, openUrl.ifBlank { SosCallUrls.acceptPage(callType) })
                if (autoAnswer) putExtra(EXTRA_AUTO_ANSWER, true)
            }
        }

        fun backgroundStartOptions(): android.os.Bundle? {
            if (Build.VERSION.SDK_INT < 34) return null
            return try {
                ActivityOptions.makeBasic().apply {
                    pendingIntentBackgroundActivityStartMode =
                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                    // System (FSI) is the sender. Creator must opt in or the launch is dropped.
                    setPendingIntentCreatorBackgroundActivityStartMode(
                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                    )
                }.toBundle()
            } catch (_: Exception) {
                null
            }
        }

        fun dismiss(context: Context, peer: String? = null) {
            val intent = Intent(ACTION_DISMISS).apply {
                setPackage(context.packageName)
                if (!peer.isNullOrBlank()) putExtra(EXTRA_PEER, peer)
            }
            try {
                context.applicationContext.sendBroadcast(intent)
            } catch (_: Exception) {
            }
        }

        fun notifyCallConnected(context: Context, peer: String?) {
            // נשאר לתאימות גשר JS – אחרי פישוט המענה ה־UI הוא הווב בחזית
            SosDebugLog.i("call", "connected peer=redacted")
        }

        fun notifyCallEnded(context: Context, peer: String?) {
            dismiss(context, peer)
        }
    }
}
