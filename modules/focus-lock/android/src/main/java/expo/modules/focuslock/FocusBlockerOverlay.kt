package expo.modules.focuslock

import android.content.Context
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager

/**
 * Full-screen accessibility overlay used as the primary focus blocker.
 *
 * An activity can be pushed to the background by Home or Recents. An
 * accessibility overlay is not part of the task stack, so those actions leave
 * it on screen. It is removed only when the lock ends or an allowed app (the
 * dialer, an alarm, Wortschatz) takes over.
 */
class FocusBlockerOverlay(
  private val context: Context,
  onOpenWortschatz: () -> Unit,
  onFreeMemory: () -> Unit,
  onEmergencyCall: () -> Unit,
  onOpenApp: (String) -> Unit,
) {
  private val windowManager =
    context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val handler = Handler(Looper.getMainLooper())
  private val ui = FocusBlockerUi(context, onOpenWortschatz, onFreeMemory, onEmergencyCall, onOpenApp)
  private var root: View? = null

  var isShowing = false
    private set

  init {
    // If the system detaches the overlay (for example during an OEM task
    // transition), stop claiming it is visible so the watchdog re-adds it.
    ui.root.addOnAttachStateChangeListener(
      object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(view: View) {
          isShowing = true
        }

        override fun onViewDetachedFromWindow(view: View) {
          isShowing = false
        }
      },
    )
  }

  private val ticker = object : Runnable {
    override fun run() {
      try {
        val snapshot = FocusLockStore.snapshot(context)
        if (!snapshot.active) {
          hide()
          return
        }
        ui.updateCountdown(snapshot.endsAt)
        handler.postDelayed(this, 1_000L)
      } catch (_: Throwable) {
        // Never let a text update crash the accessibility service; Android
        // would disable it and force a manual toggle.
        handler.postDelayed(this, 1_000L)
      }
    }
  }

  fun show(packageName: String?, recents: Boolean): Boolean {
    if (isShowing) {
      ui.apply(packageName, recents)
      return true
    }
    ui.apply(packageName, recents)
    val snapshot = FocusLockStore.snapshot(context)
    if (!snapshot.active) return false
    ui.showCountdown(snapshot.endsAt)

    // The window starts BELOW the status bar instead of covering it. A
    // full-screen accessibility overlay sits above the status bar window,
    // so it swallowed the swipe-down gesture at the top edge: the shade
    // could never open over the blocker, even when the lock explicitly
    // allowed quick settings. Leaving the strip to SystemUI restores the
    // gesture; the service's shade gate then decides whether an opened
    // shade may stay or is collapsed again.
    val topInset = statusBarHeightPx(context)
    val screenHeight = context.resources.displayMetrics.heightPixels
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      (screenHeight - topInset).coerceAtLeast(0),
      WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
        WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      y = topInset
      title = "Focus lock"
    }
    return try {
      windowManager.addView(ui.root, params)
      root = ui.root
      isShowing = true
      handler.removeCallbacks(ticker)
      handler.post(ticker)
      true
    } catch (_: Exception) {
      root = null
      isShowing = false
      false
    }
  }

  fun hide() {
    isShowing = false
    handler.removeCallbacks(ticker)
    root?.let {
      try {
        windowManager.removeView(it)
      } catch (_: Exception) {
        // The window may already be gone.
      }
    }
    root = null
  }

  private fun statusBarHeightPx(context: Context): Int {
    val id = context.resources.getIdentifier("status_bar_height", "dimen", "android")
    return if (id > 0) context.resources.getDimensionPixelSize(id) else 0
  }
}
