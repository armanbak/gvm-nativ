package expo.modules.focuslock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Fired by the repeating watchdog alarm while a lock is active. Unlike
 * [FocusGuardService] this runs even when the app process was killed —
 * the alarm delivery itself starts the process — so a silently dead
 * accessibility service (battery killer, OEM cleaner) still surfaces:
 * the guard is restarted and the reader gets a tap-to-open alert instead
 * of discovering hours later that nothing was blocked.
 */
class FocusWatchdogReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    try {
      if (!FocusLockStore.isActive(context)) return
      // Chain the next check first so a failure below cannot break the loop.
      FocusLockStore.scheduleWatchdog(context)
      val beat = FocusLockStore.heartbeat(context)
      val stale = beat == 0L || System.currentTimeMillis() - beat > STALE_MS
      if (!stale) return
      FocusGuardService.start(context)
      showAlert(context)
    } catch (_: Throwable) {
      // The next firing retries; never crash the process from a receiver.
    }
  }

  private fun showAlert(context: Context) {
    try {
      val manager =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        manager.getNotificationChannel(CHANNEL_ID) == null
      ) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_LOW),
        )
      }
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val contentIntent = launch?.let {
        PendingIntent.getActivity(
          context,
          0,
          it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        Notification.Builder(context)
      }
      val notification = builder
        .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
        .setContentTitle("Focus lock paused")
        .setContentText("Blocking was interrupted. Tap to resume protection.")
        .setContentIntent(contentIntent)
        .setAutoCancel(true)
        .build()
      manager.notify(ALERT_NOTIFICATION_ID, notification)
    } catch (_: Throwable) {
      // The guard's own alert is the fallback; POST_NOTIFICATIONS denial
      // on Android 13+ makes notify() a silent no-op, which is acceptable.
    }
  }

  private companion object {
    const val CHANNEL_ID = "focus_guard"
    const val CHANNEL_NAME = "Focus lock"
    const val ALERT_NOTIFICATION_ID = 4713
    const val STALE_MS = 60_000L
  }
}
