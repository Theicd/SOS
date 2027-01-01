package com.sos010.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock

/**
 * While the phone sleeps, ordinary timers stop and a dead connection stays unnoticed for hours.
 * This alarm also fires in sleep: it checks the connections and sets the next alarm.
 */
class SosWakeCheckReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        schedule(app, force = true)
        if (SosSessionStore.getPubkey(app).length != 64) return
        val lock = (app.getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sos:wake-check")
        lock.setReferenceCounted(false)
        lock.acquire(30_000L)
        try {
            SosForegroundService.start(app)
        } catch (err: Exception) {
            SosDebugLog.w("relay", "wake check service: ${err.message}")
        }
        SosBackgroundPage.update(app)
        val release = { if (lock.isHeld) lock.release() }
        try {
            SosRelayWatcher.runWakeCheck(app) { release() }
        } catch (err: Exception) {
            SosDebugLog.w("relay", "wake check failed: ${err.message}")
            Handler(Looper.getMainLooper()).postDelayed({ release() }, 2_000L)
        }
    }

    companion object {
        private const val EVERY_MS = 10 * 60_000L
        @Volatile
        private var scheduledAt = 0L

        private fun pending(context: Context): PendingIntent = PendingIntent.getBroadcast(
            context,
            9912,
            Intent(context, SosWakeCheckReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        fun schedule(context: Context, force: Boolean = false) {
            val now = SystemClock.elapsedRealtime()
            if (!force && scheduledAt != 0L && now - scheduledAt < EVERY_MS) return
            scheduledAt = now
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, now + EVERY_MS, pending(context))
            } catch (_: SecurityException) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, now + EVERY_MS, pending(context))
            }
        }

        fun cancel(context: Context) {
            scheduledAt = 0L
            try {
                (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending(context))
            } catch (_: Exception) {
            }
        }
    }
}
