package expo.modules.focuslock

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * A recurring focus window. Minutes are wall-clock minutes after midnight, and
 * days use ISO weekdays (1 = Monday … 7 = Sunday). An end at or before the
 * start means the window runs overnight.
 */
data class FocusSchedule(
  val id: String,
  val startMinutes: Int,
  val endMinutes: Int,
  val days: List<Int>,
  val enabled: Boolean,
  val allowedPackages: List<String>,
) {
  val durationMinutes: Int
    get() {
      val raw = ((endMinutes - startMinutes) % 1_440 + 1_440) % 1_440
      return if (raw == 0) 1_440 else raw
    }
}

/**
 * Persists recurring windows and arms one AlarmManager alarm per window. The
 * receiver starts a strict lock at the window's start and the lock's own
 * expiry alarm ends it, so the app does not need to be running.
 */
object FocusScheduleStore {
  private const val PREFS = "wortschatz_focus_schedules"
  private const val KEY_SCHEDULES = "schedules"
  private const val EXTRA_ID = "expo.modules.focuslock.SCHEDULE_ID"
  private const val ACTION_START = "expo.modules.focuslock.SCHEDULE_START"
  private const val ALARM_REQUEST_CODE = 82

  @Synchronized
  fun read(context: Context): List<FocusSchedule> {
    val raw = prefs(context).getString(KEY_SCHEDULES, null) ?: return emptyList()
    return try {
      val array = JSONArray(raw)
      buildList {
        for (index in 0 until array.length()) {
          val item = array.optJSONObject(index) ?: continue
          val schedule = decode(item) ?: continue
          add(schedule)
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  /** Replaces the saved list and cancels the alarms of removed schedules. */
  @Synchronized
  fun write(context: Context, schedules: List<FocusSchedule>) {
    read(context).forEach { cancelStart(context, it.id) }
    prefs(context).edit().putString(KEY_SCHEDULES, encode(schedules)).commit()
    schedules.forEach { scheduleNext(context, it) }
  }

  /**
   * Re-arms every alarm after a reboot, a time change or an app update. If a
   * window is already running and no lock is active, it is started for the
   * remaining part of the window.
   */
  @Synchronized
  fun restore(context: Context) {
    val schedules = read(context)
    schedules.forEach { cancelStart(context, it.id) }
    val now = System.currentTimeMillis()
    for (schedule in schedules) {
      if (!schedule.enabled || schedule.days.isEmpty()) continue
      if (FocusLockStore.isActive(context)) break
      val window = currentWindow(schedule, now) ?: continue
      startWindow(context, window.first, window.second, schedule)
      break
    }
    schedules.forEach { scheduleNext(context, it) }
  }

  /** Called by the start alarm. Always arms the next occurrence afterwards. */
  @Synchronized
  fun onStartAlarm(context: Context, id: String) {
    val schedule = read(context).find { it.id == id } ?: return
    if (schedule.enabled && schedule.days.isNotEmpty() && !FocusLockStore.isActive(context)) {
      val now = System.currentTimeMillis()
      val window = currentWindow(schedule, now)
      if (window != null) startWindow(context, window.first, window.second, schedule)
    }
    scheduleNext(context, schedule)
  }

  private fun startWindow(
    context: Context,
    start: Long,
    end: Long,
    schedule: FocusSchedule,
  ) {
    // Without the accessibility service a scheduled lock cannot block anything
    // and would only stop the reader from starting a manual session. Skip it;
    // the next occurrence is armed either way.
    if (!FocusLockAccessibility.isEnabled(context)) return
    val remainingMinutes =
      ((end - System.currentTimeMillis() + 59_999L) / 60_000L).coerceAtLeast(1L).toInt()
    val allowed = FocusLockPackages.sanitize(context, schedule.allowedPackages)
    try {
      // Scheduled locks keep the legacy full-block behaviour (shade reachable).
      FocusLockStore.start(
        context,
        remainingMinutes,
        FocusLockStore.MODE_ALLOWED,
        allowed,
        allowQuickSettings = true,
        allowNotifications = true,
      )
      FocusLockService.onLockStarted()
      FocusGuardService.start(context)
    } catch (_: Exception) {
      // A manual lock already runs, or the window is too short to matter.
    }
  }

  /**
   * Returns the start and end of the window that contains [now], checking both
   * today's start and an overnight window that began yesterday.
   */
  private fun currentWindow(schedule: FocusSchedule, now: Long): Pair<Long, Long>? {
    val durationMs = schedule.durationMinutes * 60_000L
    for (offset in 0 downTo -1) {
      val candidate = Calendar.getInstance().apply {
        timeInMillis = now
        add(Calendar.DAY_OF_YEAR, offset)
        set(Calendar.HOUR_OF_DAY, schedule.startMinutes / 60)
        set(Calendar.MINUTE, schedule.startMinutes % 60)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      if (isoWeekday(candidate) !in schedule.days) continue
      val start = candidate.timeInMillis
      val end = start + durationMs
      if (now in start until end) return start to end
    }
    return null
  }

  private fun scheduleNext(context: Context, schedule: FocusSchedule) {
    cancelStart(context, schedule.id)
    if (!schedule.enabled || schedule.days.isEmpty()) return
    val at = nextStart(schedule, System.currentTimeMillis()) ?: return
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val pending = startIntent(context, schedule.id)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && alarm.canScheduleExactAlarms()) {
        alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      } else {
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      }
    } catch (_: SecurityException) {
      // Exact-alarm access was revoked between the check and the call.
      try {
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      } catch (_: Exception) {
        // The next restore will try again.
      }
    } catch (_: Exception) {
      // The next restore will try again.
    }
  }

  private fun nextStart(schedule: FocusSchedule, from: Long): Long? {
    for (offset in 0..7) {
      val candidate = Calendar.getInstance().apply {
        timeInMillis = from
        add(Calendar.DAY_OF_YEAR, offset)
        set(Calendar.HOUR_OF_DAY, schedule.startMinutes / 60)
        set(Calendar.MINUTE, schedule.startMinutes % 60)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      if (candidate.timeInMillis <= from) continue
      if (isoWeekday(candidate) !in schedule.days) continue
      return candidate.timeInMillis
    }
    return null
  }

  private fun isoWeekday(calendar: Calendar): Int {
    val day = calendar.get(Calendar.DAY_OF_WEEK)
    return if (day == Calendar.SUNDAY) 7 else day - 1
  }

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun startIntent(context: Context, id: String): PendingIntent {
    val intent = Intent(context.applicationContext, FocusScheduleReceiver::class.java)
      .setAction(ACTION_START)
      .setData(Uri.parse("wortschatz://focus-schedule/${Uri.encode(id)}"))
      .putExtra(EXTRA_ID, id)
    return PendingIntent.getBroadcast(
      context.applicationContext,
      ALARM_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun cancelStart(context: Context, id: String) {
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    try {
      alarm.cancel(startIntent(context, id))
    } catch (_: Exception) {
      // Nothing to cancel.
    }
  }

  private fun encode(schedules: List<FocusSchedule>): String {
    val array = JSONArray()
    schedules.forEach { schedule ->
      array.put(
        JSONObject().apply {
          put("id", schedule.id)
          put("startMinutes", schedule.startMinutes)
          put("endMinutes", schedule.endMinutes)
          put("days", JSONArray(schedule.days))
          put("enabled", schedule.enabled)
          put("allowedPackages", JSONArray(schedule.allowedPackages))
        },
      )
    }
    return array.toString()
  }

  private fun decode(item: JSONObject): FocusSchedule? {
    val id = item.optString("id").trim()
    if (id.isEmpty()) return null
    val start = item.optInt("startMinutes", -1)
    val end = item.optInt("endMinutes", -1)
    if (start !in 0..1_439 || end !in 0..1_439) return null
    val days = mutableListOf<Int>()
    val daysArray = item.optJSONArray("days")
    if (daysArray != null) {
      for (index in 0 until daysArray.length()) {
        val day = daysArray.optInt(index, -1)
        if (day in 1..7 && day !in days) days += day
      }
    }
    val allowed = mutableListOf<String>()
    val allowedArray = item.optJSONArray("allowedPackages")
    if (allowedArray != null) {
      for (index in 0 until allowedArray.length()) {
        val packageName = allowedArray.optString(index).trim()
        if (packageName.isNotEmpty() && packageName !in allowed) allowed += packageName
      }
    }
    return FocusSchedule(
      id = id,
      startMinutes = start,
      endMinutes = end,
      days = days.sorted(),
      enabled = item.optBoolean("enabled", true),
      allowedPackages = allowed,
    )
  }
}
