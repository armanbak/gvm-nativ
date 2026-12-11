package expo.modules.focuslock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * AlarmManager does not keep alarms across reboots, time changes or app
 * updates. Re-arm the lock deadline and every schedule so they still fire when
 * the app is not running.
 */
class FocusLockBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    FocusLockStore.restore(context)
    FocusScheduleStore.restore(context)
    if (FocusLockStore.isActive(context)) {
      FocusLockService.onLockStarted()
      FocusGuardService.start(context)
    }
  }
}
