package expo.modules.focuslock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

/** Starts a scheduled focus window and arms the next occurrence. */
class FocusScheduleReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent == null) return
    val id = intent.getStringExtra("expo.modules.focuslock.SCHEDULE_ID")
      ?: intent.data?.lastPathSegment?.let(Uri::decode)
      ?: return
    FocusScheduleStore.onStartAlarm(context, id)
  }
}
