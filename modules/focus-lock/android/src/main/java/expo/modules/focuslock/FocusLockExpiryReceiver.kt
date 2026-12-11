package expo.modules.focuslock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Clears the snapshot at the deadline, even when no UI is open. */
class FocusLockExpiryReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    FocusLockStore.stop(context)
    FocusLockService.onLockEnded()
    FocusGuardService.stop(context)
  }
}
