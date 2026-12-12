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

  /** Top strip height the window was last laid out with; -1 while hidden. */
  private var shownTopInset = -1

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
          shownTopInset = -1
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
    val snapshot = FocusLockStore.snapshot(context)
    if (isShowing) {
      ui.apply(packageName, recents)
      // The lock's shade toggles are frozen for its whole run, so the layout
      // normally cannot change; keep it in sync anyway (rotation, or a new
      // lock shown without an intervening hide) instead of trusting that.
      val topInset = topStripPx(snapshot)
      if (topInset != shownTopInset) {
        try {
          windowManager.updateViewLayout(root ?: ui.root, overlayParams(topInset))
          shownTopInset = topInset
        } catch (_: Exception) {
          // A failed relayout keeps the old window; the next show retries.
        }
      }
      return true
    }
    ui.apply(packageName, recents)
    if (!snapshot.active) return false
    ui.showCountdown(snapshot.endsAt)

    val topInset = topStripPx(snapshot)
    val params = overlayParams(topInset)
    return try {
      windowManager.addView(ui.root, params)
      root = ui.root
      shownTopInset = topInset
      isShowing = true
      handler.removeCallbacks(ticker)
      handler.post(ticker)
      true
    } catch (_: Exception) {
      root = null
      shownTopInset = -1
      isShowing = false
      false
    }
  }

  /**
   * Full-screen layout. The window is MATCH_PARENT tall from the top strip
   * to the bottom of the *real* display, so it also covers the navigation
   * bar area. (Sizing from displayMetrics.heightPixels stopped above the
   * navigation bar: that metric excludes it, so the buttons stayed visible
   * and tappable under the blocker.)
   *
   * The only strip left to SystemUI is the status bar, and only when this
   * lock lets the shade open: an overlay covering the top edge swallows the
   * swipe-down gesture, so the shade could never open over the blocker even
   * when quick settings were allowed. Leaving that strip to SystemUI
   * restores the gesture; the service's shade gate then decides whether an
   * opened shade may stay or is collapsed again. When the shade is not
   * allowed the strip is 0 and the blocker covers the whole screen.
   */
  private fun overlayParams(topInset: Int): WindowManager.LayoutParams =
    WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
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

  private fun topStripPx(snapshot: FocusLockStore.Snapshot): Int =
    if (
      snapshot.mode == FocusLockStore.MODE_BLOCKED ||
      snapshot.allowQuickSettings ||
      snapshot.allowNotifications
    ) {
      statusBarHeightPx(context)
    } else {
      0
    }

  /** Progress line shown in place of the message during a clearing run. */
  fun setMessage(text: String) {
    ui.body.text = text
  }

  /** Restores the normal per-app message on the next [show]. */
  fun resetMessage() {
    ui.invalidateMessage()
    ui.body.text = ""
  }

  fun hide() {
    isShowing = false
    shownTopInset = -1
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
