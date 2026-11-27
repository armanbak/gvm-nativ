package expo.modules.focuslock

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.telecom.TelecomManager
import android.view.inputmethod.InputMethodManager

/**
 * The lock is a plain SharedPreferences snapshot: once [start] returns, the
 * allowed packages cannot be changed until the timer expires or the debug-only
 * stop call arrives. The accessibility service reads this snapshot for every
 * foreground window, and an alarm clears it at the deadline even when the app
 * process is gone.
 */
object FocusLockStore {
  private const val PREFS = "wortschatz_focus_lock"
  private const val KEY_ACTIVE = "active"
  private const val KEY_STARTED_AT = "started_at"
  private const val KEY_ENDS_AT = "ends_at"
  private const val KEY_ALLOWED = "allowed"

  /** System UI that must keep working during a lock. */
  private val ALWAYS_ALLOWED = setOf(
    "android",
    "com.android.systemui",
    "com.android.permissioncontroller",
    "com.google.android.permissioncontroller",
    "com.android.intentresolver",
    "com.android.documentsui",
    "com.google.android.documentsui",
    "com.android.providers.media.module",
    "com.google.android.providers.media.module",
  )

  /** Emergency calling and the incoming-call screen. */
  private val CALL_PACKAGES = setOf(
    "com.android.dialer",
    "com.google.android.dialer",
    "com.google.android.incallui",
    "com.android.phone",
    "com.android.server.telecom",
    "com.android.incallui",
    "com.android.emergency",
    "com.samsung.android.dialer",
    "com.samsung.android.incallui",
    "com.samsung.android.telecom",
    "com.samsung.android.emergency",
    "com.miui.telecom",
    "com.coloros.telecom",
    "com.oplus.telecom",
    "com.vivo.telecom",
    "com.android.cellbroadcastreceiver",
    "com.google.android.cellbroadcastreceiver",
    "com.android.cellbroadcastreceiver.module",
    "com.google.android.cellbroadcastreceiver.module",
    "com.android.cellbroadcastservice",
    "com.google.android.cellbroadcastservice",
    "com.samsung.android.cellbroadcastreceiver",
  )

  /**
   * Clock and alarm apps. A ringing alarm must stay dismissible: covering its
   * full-screen activity with the blocker would leave the reader unable to
   * silence it until the timer ends.
   */
  private val CLOCK_PACKAGES = setOf(
    "com.android.deskclock",
    "com.google.android.deskclock",
    "com.samsung.android.app.clockpack",
    "com.sec.android.app.clockpackage",
    "com.miui.clock",
    "com.xiaomi.clock",
    "com.oneplus.deskclock",
    "com.coloros.alarmclock",
    "com.oplus.alarmclock",
    "com.vivo.alarmclock",
    "com.transsion.deskclock",
  )

  private var cachedSystemAllowed: Set<String>? = null
  private var cachedSystemAllowedAt = 0L
  private var cachedDialerPackage: String? = null
  private var cachedDialerAt = 0L
  private var cachedInputMethods: Set<String>? = null
  private var cachedInputMethodsAt = 0L

  data class Snapshot(
    val active: Boolean,
    val startedAt: Long,
    val endsAt: Long,
    val allowed: Set<String>,
  )

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Reads the snapshot, clearing it first when the deadline has passed. */
  @Synchronized
  fun snapshot(context: Context): Snapshot {
    val prefs = prefs(context)
    val active = prefs.getBoolean(KEY_ACTIVE, false)
    if (!active) return Snapshot(false, 0L, 0L, emptySet())
    val endsAt = prefs.getLong(KEY_ENDS_AT, 0L)
    if (endsAt <= System.currentTimeMillis()) {
      stop(context)
      return Snapshot(false, 0L, 0L, emptySet())
    }
    return Snapshot(
      active = true,
      startedAt = prefs.getLong(KEY_STARTED_AT, 0L),
      endsAt = endsAt,
      allowed = prefs.getStringSet(KEY_ALLOWED, emptySet<String>())?.toSet() ?: emptySet(),
    )
  }

  @Synchronized
  fun start(context: Context, durationMinutes: Int, allowedPackages: Collection<String>): Snapshot {
    require(durationMinutes in 1..1440) { "A focus lock must last between 1 minute and 24 hours." }
    if (snapshot(context).active) {
      throw IllegalStateException("A focus lock is already running. It cannot be changed.")
    }
    val now = System.currentTimeMillis()
    val endsAt = now + durationMinutes * 60_000L
    prefs(context).edit()
      .putBoolean(KEY_ACTIVE, true)
      .putLong(KEY_STARTED_AT, now)
      .putLong(KEY_ENDS_AT, endsAt)
      .putStringSet(KEY_ALLOWED, allowedPackages.toSet())
      .commit()
    scheduleExpiry(context, endsAt)
    return Snapshot(true, now, endsAt, allowedPackages.toSet())
  }

  @Synchronized
  fun stop(context: Context) {
    prefs(context).edit().clear().commit()
    cancelExpiry(context)
  }

  fun isActive(context: Context): Boolean = snapshot(context).active

  fun allowedPackages(context: Context): Set<String> = snapshot(context).allowed

  /** Re-arms the expiry alarm after a reboot or an app update. */
  @Synchronized
  fun restore(context: Context) {
    val snapshot = snapshot(context)
    if (snapshot.active) scheduleExpiry(context, snapshot.endsAt)
  }

  /**
   * The app itself, system dialogs, the keyboard, emergency calling and the
   * system UI are never blocked. The keyboard matters: its window belongs to a
   * package the reader never selected, and blocking it would trap every input.
   */
  fun isAlwaysAllowed(context: Context, packageName: String): Boolean {
    if (packageName == context.packageName) return true
    if (packageName in ALWAYS_ALLOWED) return true
    return packageName in systemPackages(context)
  }

  /** Packages hidden from the picker because they are always available. */
  fun alwaysAllowedPackages(context: Context): Set<String> {
    val result = mutableSetOf(context.packageName, "android")
    result += ALWAYS_ALLOWED
    result += systemPackages(context)
    return result
  }

  /** The dialer, in-call UI and alarm apps may replace the blocker. */
  fun isCallOrClockPackage(context: Context, packageName: String): Boolean {
    if (packageName in CALL_PACKAGES || packageName in CLOCK_PACKAGES) return true
    return packageName == defaultDialerPackage(context)
  }

  /** The keyboard is a system surface, not an app the reader opened. */
  fun isInputMethodPackage(context: Context, packageName: String): Boolean =
    packageName in inputMethodPackages(context)

  /** Surfaces that may legitimately sit above the blocker. */
  fun isSystemUiPackage(packageName: String): Boolean = packageName in ALWAYS_ALLOWED

  private fun systemPackages(context: Context): Set<String> {
    val now = SystemClock.elapsedRealtime()
    val cached = cachedSystemAllowed
    if (cached != null && now - cachedSystemAllowedAt < 30_000L) return cached

    val packages = mutableSetOf<String>()
    packages += CALL_PACKAGES
    packages += CLOCK_PACKAGES
    defaultDialerPackage(context)?.let { packages += it }
    packages += inputMethodPackages(context)
    cachedSystemAllowed = packages
    cachedSystemAllowedAt = now
    return packages
  }

  private fun defaultDialerPackage(context: Context): String? {
    val now = SystemClock.elapsedRealtime()
    val cached = cachedDialerPackage
    if (cached != null && now - cachedDialerAt < 30_000L) return cached
    val dialer = try {
      val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
      telecom?.defaultDialerPackage
    } catch (_: Exception) {
      null
    }
    cachedDialerPackage = dialer
    cachedDialerAt = now
    return dialer
  }

  private fun inputMethodPackages(context: Context): Set<String> {
    val now = SystemClock.elapsedRealtime()
    val cached = cachedInputMethods
    if (cached != null && now - cachedInputMethodsAt < 30_000L) return cached
    val packages = mutableSetOf<String>()
    try {
      val input = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
      input?.enabledInputMethodList?.forEach { packages += it.packageName }
    } catch (_: Exception) {
      // Best effort; known system packages still work.
    }
    cachedInputMethods = packages
    cachedInputMethodsAt = now
    return packages
  }

  private fun expiryIntent(context: Context): PendingIntent =
    PendingIntent.getBroadcast(
      context.applicationContext,
      71,
      Intent(context.applicationContext, FocusLockExpiryReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  private fun scheduleExpiry(context: Context, endsAt: Long) {
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val pending = expiryIntent(context)
    alarm.cancel(pending)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endsAt, pending)
    } else {
      alarm.set(AlarmManager.RTC_WAKEUP, endsAt, pending)
    }
  }

  private fun cancelExpiry(context: Context) {
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    alarm.cancel(expiryIntent(context))
  }
}
