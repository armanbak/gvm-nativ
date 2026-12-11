package expo.modules.focuslock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Belt-and-braces companion to the accessibility service. The accessibility
 * service does the blocking; this foreground service (started with the lock,
 * `stopWithTask=false`) keeps the process alive when the task is swiped away
 * from Recents, and notices when the accessibility watchdog heartbeat goes
 * stale (process killed by a cleaner, battery killer, …). Stale heartbeats
 * raise a tap-to-resume notification instead of silently dropping the lock.
 * The lock snapshot itself lives in preferences, so it survives all of this.
 */
class FocusGuardService : Service() {
  companion object {
    private const val CHANNEL_ID = "focus_guard"
    private const val CHANNEL_NAME = "Focus lock"
    private const val NOTIFICATION_ID = 4711
    private const val ALERT_NOTIFICATION_ID = 4712
    private const val POLL_MS = 5_000L
    private const val STALE_MS = 20_000L

    fun start(context: Context) {
      try {
        val intent = Intent(context.applicationContext, FocusGuardService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.applicationContext.startForegroundService(intent)
        } else {
          context.applicationContext.startService(intent)
        }
      } catch (_: Exception) {
        // Android 12+ background-start limits (for example from the boot
        // receiver) must never break the caller; the next app foreground or
        // lock start retries from the module.
      }
    }

    fun stop(context: Context) {
      try {
        context.applicationContext.stopService(
          Intent(context.applicationContext, FocusGuardService::class.java),
        )
      } catch (_: Exception) {
        // The guard also stops itself once the snapshot reads inactive.
      }
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private var alerted = false

  private val poll = object : Runnable {
    override fun run() {
      try {
        val snapshot = FocusLockStore.snapshot(this@FocusGuardService)
        if (!snapshot.active) {
          stopForeground(STOP_FOREGROUND_REMOVE)
          stopSelf()
          return
        }
        val beat = FocusLockStore.heartbeat(this@FocusGuardService)
        val stale = beat == 0L || System.currentTimeMillis() - beat > STALE_MS
        if (stale) {
          // If the service is still bound, restart its watchdog; if it is
          // not bound this is a no-op and the alert below is the signal.
          try {
            FocusLockService.ensureRunning()
          } catch (_: Throwable) {
            // The alert still goes out.
          }
        }
        if (stale && !alerted) {
          alerted = true
          showAlert()
        } else if (!stale) {
          alerted = false
        }
      } catch (_: Throwable) {
        // Keep polling; a dead guard helps nobody.
      }
      handler.postDelayed(this, POLL_MS)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    ensureChannel()
    val notification = buildNotification(
      "Focus lock is running",
      "Wortschatz keeps blocked apps paused until the timer ends.",
      ongoing = true,
    )
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Exception) {
      // Swallowing this is fatal: the system kills an FGS that never calls
      // startForeground within seconds (and crashes the process on Android
      // 12+). Stop promptly instead — the watchdog alarm / next foreground
      // will restart the guard.
      stopSelf()
      return START_NOT_STICKY
    }
    handler.removeCallbacks(poll)
    handler.postDelayed(poll, POLL_MS)
    return START_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  private fun ensureChannel() {
    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) == null) {
        manager.createNotificationChannel(
          NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_LOW,
          ),
        )
      }
    } catch (_: Throwable) {
      // A channel failure must never crash the guard's onStartCommand.
    }
  }

  @Suppress("DEPRECATION")
  private fun buildNotification(title: String, text: String, ongoing: Boolean): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      Notification.Builder(this)
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = launch?.let { intent ->
      PendingIntent.getActivity(
        this,
        0,
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }
    return builder
      .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
      .setContentTitle(title)
      .setContentText(text)
      .setContentIntent(contentIntent)
      .setOngoing(ongoing)
      .setOnlyAlertOnce(true)
      .setAutoCancel(!ongoing)
      .build()
  }

  private fun showAlert() {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    val notification = buildNotification(
      "Focus lock paused",
      "Blocking was interrupted. Tap to resume protection.",
      ongoing = false,
    )
    try {
      manager.notify(ALERT_NOTIFICATION_ID, notification)
    } catch (_: Exception) {
      // The foreground notification remains as the recovery path.
    }
  }
}
