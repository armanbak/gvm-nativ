package expo.modules.focuslock

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import android.widget.Toast

/**
 * Fallback blocker used only when the accessibility overlay cannot be added.
 *
 * The overlay is preferred because Home and Recents cannot dismiss it. This
 * activity still exists for devices or OEMs where TYPE_ACCESSIBILITY_OVERLAY
 * is rejected, and it re-checks the foreground as soon as it pauses so the
 * service can bring it straight back.
 */
class FocusBlockerActivity : Activity() {
  companion object {
    const val EXTRA_BLOCKED_PACKAGE = "expo.modules.focuslock.BLOCKED_PACKAGE"
    const val EXTRA_BLOCKED_LABEL = "expo.modules.focuslock.BLOCKED_LABEL"
    const val EXTRA_BLOCKED_RECENTS = "expo.modules.focuslock.BLOCKED_RECENTS"

    /**
     * True while the blocker is the resumed screen. The accessibility service
     * uses it to ignore stale window events from the app underneath.
     */
    @Volatile
    var isShowing = false
      private set
  }

  private val handler = Handler(Looper.getMainLooper())
  private lateinit var ui: FocusBlockerUi

  private val ticker = object : Runnable {
    override fun run() {
      // Unguarded, a ticker throw would crash the shared process and Android
      // would disable the accessibility service with it. Keep ticking instead.
      try {
        val snapshot = FocusLockStore.snapshot(this@FocusBlockerActivity)
        if (!snapshot.active) {
          finishAndRemoveTask()
          return
        }
        ui.updateCountdown(snapshot.endsAt)
      } catch (_: Throwable) {
        // Fall through to the repost below.
      }
      handler.postDelayed(this, 1_000L)
    }
  }

  /** A failed Toast must never crash the blocker (and the a11y service). */
  private fun safeToast(message: String, length: Int = Toast.LENGTH_LONG) {
    try {
      Toast.makeText(this, message, length).show()
    } catch (_: Throwable) {
      // The watchdog retries the underlying action anyway.
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // This activity shares its process with the accessibility service: a
    // crash here would disable the service too. Fail closed (finish) instead.
    try {
      if (!FocusLockStore.snapshot(this).active) {
        finish()
        return
      }
      ui = FocusBlockerUi(this, { openWortschatz() }, { freeMemory() }, { openDialer() }, { openApp(it) })
      setContentView(ui.root)
      configureWindow()
      applyIntent(intent)
    } catch (_: Throwable) {
      finish()
    }
  }

  override fun onNewIntent(intent: Intent?) {
    super.onNewIntent(intent)
    if (intent != null) {
      setIntent(intent)
      if (::ui.isInitialized) applyIntent(intent)
    }
  }

  override fun onResume() {
    super.onResume()
    try {
      val snapshot = FocusLockStore.snapshot(this)
      if (!snapshot.active) {
        finishAndRemoveTask()
        return
      }
      if (!::ui.isInitialized) return
      isShowing = true
      ui.showCountdown(snapshot.endsAt)
      handler.removeCallbacks(ticker)
      handler.post(ticker)
    } catch (_: Throwable) {
      // Never crash the shared process from a lifecycle callback.
    }
  }

  override fun onPause() {
    isShowing = false
    handler.removeCallbacks(ticker)
    super.onPause()
    if (FocusLockStore.isActive(this) && !isFinishing) {
      FocusLockService.requestEvaluation(150L)
    }
  }

  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (FocusLockStore.isActive(this)) {
      FocusLockService.requestEvaluation(100L)
    }
  }

  override fun onDestroy() {
    isShowing = false
    handler.removeCallbacks(ticker)
    super.onDestroy()
  }

  /** Back must not dismiss the blocker. */
  @Suppress("DEPRECATION")
  override fun onBackPressed() {
    // Deliberately empty.
  }

  private fun configureWindow() {
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
    window.statusBarColor = 0xFF0D0F15.toInt()
    window.navigationBarColor = 0xFF0D0F15.toInt()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.decorView.windowInsetsController?.setSystemBarsAppearance(
        0,
        android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
          android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
      )
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = 0
    }
  }

  private fun applyIntent(intent: Intent) {
    ui.apply(
      intent.getStringExtra(EXTRA_BLOCKED_PACKAGE),
      intent.getBooleanExtra(EXTRA_BLOCKED_RECENTS, false),
    )
  }

  private fun openWortschatz() {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch == null) {
      safeToast("Open Wortschatz from the app drawer.")
      return
    }
    FocusLockService.allowTransition(packageName, false)
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    try {
      startActivity(launch)
      finishAndRemoveTask()
    } catch (_: Exception) {
      FocusLockService.clearTransition()
      safeToast("Wortschatz could not be opened.")
    }
  }

  /**
   * Closes background work of ordinary apps, then brings Wortschatz forward.
   * The lock itself is untouched: its store, timer and service keep running.
   */
  private fun freeMemory() {
    Thread {
      val closed = FocusMemory.freeBackgroundProcesses(applicationContext)
      runOnUiThread {
        safeToast(
          if (closed > 0) "Background apps closed." else "Nothing else was running.",
          Toast.LENGTH_SHORT,
        )
        openWortschatz()
      }
    }.start()
  }

  private fun openApp(packageName: String) {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch == null) {
      safeToast("This app could not be opened.")
      return
    }
    FocusLockService.allowTransition(packageName, false)
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    try {
      startActivity(launch)
      finishAndRemoveTask()
    } catch (_: Exception) {
      FocusLockService.clearTransition()
      safeToast("This app could not be opened.")
    }
  }

  private fun openDialer() {
    FocusLockService.allowTransition(null, true)
    try {
      startActivity(
        Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    } catch (_: Exception) {
      FocusLockService.clearTransition()
      safeToast("No phone app is available.")
    }
  }
}
