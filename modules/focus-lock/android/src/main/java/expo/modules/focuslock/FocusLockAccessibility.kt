package expo.modules.focuslock

import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.text.TextUtils

/** Reads whether Android has the Wortschatz accessibility service enabled. */
internal object FocusLockAccessibility {
  fun isEnabled(context: Context): Boolean {
    val master = Settings.Secure.getInt(
      context.contentResolver,
      Settings.Secure.ACCESSIBILITY_ENABLED,
      0,
    )
    if (master != 1) return false
    val enabled = Settings.Secure.getString(
      context.contentResolver,
      Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
    ) ?: return false
    val expected = ComponentName(context, FocusLockService::class.java)
    val splitter = TextUtils.SimpleStringSplitter(':')
    splitter.setString(enabled)
    for (entry in splitter) {
      if (ComponentName.unflattenFromString(entry) == expected) return true
    }
    return false
  }
}
