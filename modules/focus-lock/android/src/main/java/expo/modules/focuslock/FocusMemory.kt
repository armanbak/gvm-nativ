package expo.modules.focuslock

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo

/**
 * Frees memory without touching the running lock.
 *
 * Only background processes of ordinary user apps are killed. Wortschatz, the
 * lock's allowed apps, the launcher and system packages (keyboard, dialer,
 * system UI, settings) are left alone so the phone stays usable and the
 * accessibility service cannot be destabilised.
 */
internal object FocusMemory {
  fun freeBackgroundProcesses(context: Context): Int {
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      ?: return 0
    val keep = FocusLockStore.alwaysAllowedPackages(context).toMutableSet()
    keep += context.packageName
    keep += FocusLockStore.snapshot(context).allowed
    homePackages(context).let { keep += it }

    var closed = 0
    val apps = try {
      context.packageManager.getInstalledApplications(0)
    } catch (_: Exception) {
      emptyList()
    }
    for (app in apps) {
      val packageName = app.packageName
      if (packageName in keep) continue
      if ((app.flags and ApplicationInfo.FLAG_SYSTEM) != 0) continue
      try {
        manager.killBackgroundProcesses(packageName)
        closed += 1
      } catch (_: Exception) {
        // A package can disappear between listing and killing it.
      }
    }
    return closed
  }

  private fun homePackages(context: Context): Set<String> {
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    return try {
      context.packageManager.queryIntentActivities(intent, 0)
        .mapNotNull { it.activityInfo?.packageName }
        .toSet()
    } catch (_: Exception) {
      emptySet()
    }
  }
}
