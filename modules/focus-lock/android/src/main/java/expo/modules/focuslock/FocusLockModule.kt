package expo.modules.focuslock

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Base64
import android.util.TypedValue
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.ByteArrayOutputStream
import java.text.Collator
import java.util.Locale

class FocusAppRecord : Record {
  @Field
  var packageName: String = ""

  @Field
  var label: String = ""

  /** A small PNG data URI, or null when the icon cannot be read. */
  @Field
  var icon: String? = null
}

class FocusLockStatusRecord : Record {
  @Field
  var active: Boolean = false

  @Field
  var startedAt: Double? = null

  @Field
  var endsAt: Double? = null

  @Field
  var remainingMs: Double = 0.0

  @Field
  var allowedPackages: List<String> = emptyList()

  /** "allowed" (full block) or "blocked" (selective). */
  @Field
  var mode: String = "allowed"

  @Field
  var allowQuickSettings: Boolean = true

  @Field
  var allowNotifications: Boolean = true
}

class FocusScheduleRecord : Record {
  @Field
  var id: String = ""

  @Field
  var startMinutes: Int = 0

  @Field
  var endMinutes: Int = 0

  @Field
  var days: List<Int> = emptyList()

  @Field
  var enabled: Boolean = true

  @Field
  var allowedPackages: List<String> = emptyList()
}

class FocusLockModule : Module() {
  /** Re-arm alarms once per process start, never on every status poll. */
  private var restoredAlarms = false

  private val context: Context
    get() = appContext.reactContext
      ?: throw IllegalStateException("The focus lock needs a running React context.")

  override fun definition() = ModuleDefinition {
    Name("FocusLock")

    Function("isAccessibilityEnabled") {
      FocusLockAccessibility.isEnabled(context)
    }

    /** True when Android currently has the accessibility service bound. */
    Function("isServiceConnected") {
      FocusLockService.isConnected()
    }

    Function("canScheduleExactAlarms") {
      canScheduleExactAlarms(context)
    }

    /** True when aggressive battery savers are told to leave the lock alone. */
    Function("isIgnoringBatteryOptimizations") {
      val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
      power?.isIgnoringBatteryOptimizations(context.packageName) ?: true
    }

    Function("openBatteryOptimizationSettings") {
      val intent = try {
        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
          data = Uri.fromParts("package", context.packageName, null)
        }
      } catch (_: Exception) {
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      }
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    Function("openAccessibilitySettings") {
      context.startActivity(
        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    /** Android 13+ needs this page for "Allow restricted settings" on a sideloaded APK. */
    Function("openAppSettings") {
      context.startActivity(
        Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.fromParts("package", context.packageName, null),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    Function("openExactAlarmSettings") {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        Intent(
          Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
          Uri.fromParts("package", context.packageName, null),
        )
      } else {
        Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.fromParts("package", context.packageName, null),
        )
      }
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    AsyncFunction("getStatusAsync") {
      if (!restoredAlarms) {
        // Re-arm after a force-stop or process restart; alarms are the only
        // thing that ends a lock or starts a schedule when the UI is gone.
        // The flag is set only after success so a failed restore retries on
        // the next poll instead of never again in this process.
        try {
          FocusLockStore.restore(context)
          FocusScheduleStore.restore(context)
          restoredAlarms = true
        } catch (_: Throwable) {
          // Retry on the next status poll.
        }
      }
      val snapshot = FocusLockStore.snapshot(context)
      // Self-heal a watchdog that was torn down while a lock is still running.
      if (snapshot.active) {
        FocusLockService.ensureRunning()
        FocusGuardService.start(context)
      }
      snapshot.toRecord()
    }

    AsyncFunction("startLockAsync") {
      durationMinutes: Int,
      packages: List<String>,
      mode: String?,
      allowQuickSettings: Boolean?,
      allowNotifications: Boolean?,
      ->
      if (!FocusLockAccessibility.isEnabled(context)) {
        throw IllegalStateException(
          "Turn on the Wortschatz accessibility service before starting a focus lock.",
        )
      }
      // The secure setting can be on while Android has not bound the service
      // yet (for example right after the process was recreated). Give the
      // system a short moment, then start anyway: the service picks up the
      // stored lock as soon as Android reconnects, and the Focus screen shows
      // a warning while blocking is paused.
      awaitServiceConnection(500L)
      // Defence in depth: the picker already hides these, but the native start
      // call must never be able to whitelist Settings, a store or an installer.
      val safePackages = FocusLockPackages.sanitize(context, packages)
      val safeMode = if (mode == FocusLockStore.MODE_BLOCKED) {
        FocusLockStore.MODE_BLOCKED
      } else {
        FocusLockStore.MODE_ALLOWED
      }
      val snapshot = FocusLockStore.start(
        context,
        durationMinutes,
        safeMode,
        safePackages,
        allowQuickSettings ?: true,
        allowNotifications ?: true,
      )
      FocusLockService.ensureRunning()
      FocusGuardService.start(context)
      snapshot.toRecord()
    }

    AsyncFunction("stopLockAsync") {
      // The JS debug control is compiled out of release builds. Refuse the
      // native call too, so an active lock can only end when its timer does.
      if (FocusLockStore.isActive(context) && !isDebuggable(context)) {
        throw IllegalStateException("A focus lock can only end when its timer expires.")
      }
      FocusLockStore.stop(context)
      FocusLockService.onLockEnded()
      FocusGuardService.stop(context)
      FocusLockStore.snapshot(context).toRecord()
    }

    AsyncFunction("listAppsAsync") {
      listInstalledApps(context)
    }

    AsyncFunction("getSchedulesAsync") {
      FocusScheduleStore.read(context).map { it.toRecord() }
    }

    AsyncFunction("setSchedulesAsync") { schedules: List<FocusScheduleRecord> ->
      val normalized = schedules
        .mapNotNull { it.toSchedule(context) }
        .filter { it.days.isNotEmpty() }
      // [FocusScheduleStore.write] already arms the next occurrence of every
      // schedule. Do not restore here: saving during a window must not start
      // it immediately.
      FocusScheduleStore.write(context, normalized)
      FocusScheduleStore.read(context).map { it.toRecord() }
    }
  }

  private fun FocusLockStore.Snapshot.toRecord(): FocusLockStatusRecord =
    FocusLockStatusRecord().apply {
      active = this@toRecord.active
      if (this@toRecord.active) {
        startedAt = this@toRecord.startedAt.toDouble()
        endsAt = this@toRecord.endsAt.toDouble()
        remainingMs =
          (this@toRecord.endsAt - System.currentTimeMillis()).coerceAtLeast(0L).toDouble()
        allowedPackages = this@toRecord.allowed.sorted()
        mode = this@toRecord.mode
        allowQuickSettings = this@toRecord.allowQuickSettings
        allowNotifications = this@toRecord.allowNotifications
      }
    }

  private fun FocusSchedule.toRecord(): FocusScheduleRecord =
    FocusScheduleRecord().apply {
      id = this@toRecord.id
      startMinutes = this@toRecord.startMinutes
      endMinutes = this@toRecord.endMinutes
      days = this@toRecord.days
      enabled = this@toRecord.enabled
      allowedPackages = this@toRecord.allowedPackages
    }

  private fun FocusScheduleRecord.toSchedule(context: Context): FocusSchedule? {
    val safeDays = days.filter { it in 1..7 }.distinct().sorted()
    if (safeDays.isEmpty()) return null
    val safeId = id.trim().ifEmpty {
      "schedule-${System.currentTimeMillis().toString(36)}-${(0..999).random()}"
    }
    return FocusSchedule(
      id = safeId,
      startMinutes = startMinutes.coerceIn(0, 1_439),
      endMinutes = endMinutes.coerceIn(0, 1_439),
      days = safeDays,
      enabled = enabled,
      allowedPackages = FocusLockPackages.sanitize(context, allowedPackages),
    )
  }

  /**
   * The accessibility setting can be on while the system has not bound the
   * service yet. Poll briefly; if it never connects the caller shows a clear
   * message instead of silently starting a lock that cannot block.
   */
  private fun awaitServiceConnection(timeoutMs: Long = 1_200L): Boolean {
    if (FocusLockService.isConnected()) return true
    val deadline = System.currentTimeMillis() + timeoutMs
    while (System.currentTimeMillis() < deadline) {
      try {
        Thread.sleep(50L)
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
        return FocusLockService.isConnected()
      }
      if (FocusLockService.isConnected()) return true
    }
    return false
  }

  private fun canScheduleExactAlarms(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      ?: return false
    return alarm.canScheduleExactAlarms()
  }

  private fun isDebuggable(context: Context): Boolean =
    (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

  private fun listInstalledApps(context: Context): List<FocusAppRecord> {
    val manager = context.packageManager
    val excluded = FocusLockPackages.excluded(context)
    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val resolved = try {
      manager.queryIntentActivities(launcher, 0)
    } catch (_: Exception) {
      emptyList()
    }

    val seen = mutableSetOf<String>()
    val apps = mutableListOf<FocusAppRecord>()
    for (info in resolved) {
      val packageName = info.activityInfo?.packageName ?: continue
      if (packageName in excluded) continue
      if (!seen.add(packageName)) continue
      val label = info.loadLabel(manager)?.toString()?.trim().orEmpty()
        .ifEmpty { packageName }
      apps += FocusAppRecord().apply {
        this.packageName = packageName
        this.label = label
        icon = iconDataUri(context, packageName)
      }
    }
    val collator = Collator.getInstance(Locale.getDefault())
    apps.sortWith(compareBy(collator) { it.label })
    return apps
  }

  /**
   * Settings, installers, app stores, launchers and always-allowed surfaces are
   * hidden from the picker by [FocusLockPackages].
   */
  private fun iconDataUri(context: Context, packageName: String): String? {
    return try {
      val drawable = context.packageManager.getApplicationIcon(packageName)
      val size = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        44f,
        context.resources.displayMetrics,
      ).toInt().coerceIn(48, 160)
      val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      drawable.setBounds(0, 0, size, size)
      drawable.draw(canvas)
      val stream = ByteArrayOutputStream()
      bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
      bitmap.recycle()
      "data:image/png;base64," +
        Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
    } catch (_: Throwable) {
      null
    }
  }
}
