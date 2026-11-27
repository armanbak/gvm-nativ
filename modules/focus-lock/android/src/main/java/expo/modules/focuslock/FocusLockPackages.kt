package expo.modules.focuslock

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings

/**
 * Package rules shared by the app picker, the native start call and the
 * scheduled locks. Settings, installers, app stores and launchers must never be
 * allow-listed: they are the obvious ways to switch a lock off.
 */
internal object FocusLockPackages {
  fun excluded(context: Context): Set<String> {
    val manager = context.packageManager
    val excluded = FocusLockStore.alwaysAllowedPackages(context).toMutableSet()
    excluded += KNOWN_INSTALLERS
    excluded += KNOWN_STORES

    val probes = listOf(
      Intent(Settings.ACTION_SETTINGS),
      Intent(Settings.ACTION_APPLICATION_SETTINGS),
      Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS),
      Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME),
    )
    for (intent in probes) {
      addResolvedPackages(manager, intent, excluded)
      addQueriedPackages(manager, intent, excluded)
    }

    val apk = Uri.parse("file:///tmp/wortschatz-focus-lock-placeholder.apk")
    val installProbes = listOf(
      Intent(Intent.ACTION_VIEW)
        .setDataAndType(apk, "application/vnd.android.package-archive"),
      Intent("android.intent.action.INSTALL_PACKAGE").setData(apk),
    )
    for (intent in installProbes) {
      addResolvedPackages(manager, intent, excluded)
      addQueriedPackages(manager, intent, excluded)
    }
    return excluded
  }

  /** Removes forbidden and duplicate packages from a user selection. */
  fun sanitize(context: Context, packages: Collection<String>): List<String> {
    val excluded = excluded(context)
    return packages
      .map { it.trim() }
      .filter { it.isNotEmpty() && it !in excluded }
      .distinct()
  }

  private fun addResolvedPackages(
    manager: PackageManager,
    intent: Intent,
    target: MutableSet<String>,
  ) {
    try {
      manager.resolveActivity(intent, 0)?.activityInfo?.packageName?.let { target += it }
    } catch (_: Exception) {
      // A missing probe activity is fine.
    }
  }

  private fun addQueriedPackages(
    manager: PackageManager,
    intent: Intent,
    target: MutableSet<String>,
  ) {
    try {
      manager.queryIntentActivities(intent, 0).forEach {
        it.activityInfo?.packageName?.let { packageName -> target += packageName }
      }
    } catch (_: Exception) {
      // Package visibility can vary by device; known names still cover it.
    }
  }

  private val KNOWN_INSTALLERS = setOf(
    "com.android.packageinstaller",
    "com.google.android.packageinstaller",
    "com.samsung.android.packageinstaller",
    "com.miui.packageinstaller",
  )

  private val KNOWN_STORES = setOf(
    "com.android.vending",
    "org.fdroid.fdroid",
    "com.aurora.store",
    "com.aurora.adroid",
    "com.samsung.android.galaxyapps",
    "com.sec.android.app.samsungapps",
    "com.huawei.appmarket",
    "com.oppo.market",
    "com.heytap.market",
    "com.xiaomi.mipicks",
  )
}
