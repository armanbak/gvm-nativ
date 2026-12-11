package expo.modules.focuslock

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Toast
import java.util.Locale

/**
 * Watches which package owns the foreground window. When the lock is active
 * and that package is neither Wortschatz, an always-allowed app, nor one the
 * reader picked, the full-screen blocker is brought forward.
 *
 * The blocker is an accessibility overlay, not an activity. Home, Recents and
 * "clear all" cannot push it into the background, so hammering the minimize
 * button no longer exposes the launcher. An activity fallback is kept for
 * devices that reject the overlay.
 *
 * A watchdog re-reads the active window several times a second while the lock
 * runs. Window events are hints, not the only trigger: they can be coalesced,
 * dropped, or arrive while the blocker is mid-transition. The watchdog is what
 * makes those races uninteresting.
 *
 * The service only reads the foreground window's package and class names. It
 * never reads screen text.
 */
class FocusLockService : AccessibilityService() {
  companion object {
    /** Let a window transition settle before judging the foreground app. */
    private const val SETTLE_MS = 50L

    /** A blocker launch takes a moment; retry after it instead of dropping. */
    private const val LAUNCH_GRACE_MS = 800L

    /** Wait for the accessibility stack before the first connect check. */
    private const val STARTUP_DELAY_MS = 500L

    /** Poll quickly while the lock is running. */
    private const val WATCHDOG_ACTIVE_MS = 150L

    /** The screen is off; there is nothing to block. */
    private const val WATCHDOG_IDLE_MS = 2_000L

    /** Give the dialer or Wortschatz time to take over after a button tap. */
    private const val TRANSITION_GRACE_MS = 1_200L

    /** Re-check during the transition without waiting for the full grace. */
    private const val TRANSITION_RECHECK_MS = 100L

    @Volatile
    private var instance: FocusLockService? = null

    fun isConnected(): Boolean = instance != null

    fun allowTransition(targetPackage: String? = null, allowCall: Boolean = false) {
      instance?.allowTransitionInternal(targetPackage, allowCall)
    }

    fun clearTransition() {
      instance?.clearTransitionInternal()
    }

    /** Opens one of the lock's allowed apps from the blocker itself. */
    fun openApp(packageName: String) {
      instance?.openAppInternal(packageName)
    }

    fun requestEvaluation(delayMs: Long) {
      instance?.scheduleEvaluation(delayMs)
    }

    /** Called when the JS side starts a lock; the service may be idle. */
    fun onLockStarted() {
      instance?.apply {
        handler.post {
          if (instance !== this) return@post
          ensureWatchdog()
          scheduleEvaluation(0L)
        }
      }
    }

    /**
     * Keeps the watchdog alive while a lock is active. The JS poll calls this
     * once a second, so a watchdog stopped by a stale teardown (or by a
     * service reconnection) is restarted without user action.
     */
    fun ensureRunning() {
      instance?.apply {
        handler.post {
          if (instance !== this) return@post
          if (!FocusLockStore.isActive(this)) return@post
          ensureWatchdog()
          scheduleEvaluation(0L)
        }
      }
    }

    /** Called when the lock expires or is stopped, so the blocker goes away now. */
    fun onLockEnded() {
      instance?.apply {
        handler.post {
          if (instance !== this) return@post
          // A new lock can start before this posted cleanup runs. Never tear
          // down the watchdog of a lock that is already active again.
          if (FocusLockStore.isActive(this)) {
            ensureWatchdog()
            scheduleEvaluation(0L)
            return@post
          }
          transitionUntil = 0L
          transitionTarget = null
          transitionAllowCall = false
          evaluationDueAt = 0L
          handler.removeCallbacks(evaluate)
          handler.removeCallbacks(watchdog)
          watchdogRunning = false
          hideBlocker()
          overlay?.hide()
        }
      }
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private var foregroundPackage: String? = null
  private var foregroundClass: String? = null
  private var foregroundWindowId = -1
  private var blockerWindowId = -1
  private var blockerLaunchedAt = 0L
  private var evaluationDueAt = 0L
  private var transitionUntil = 0L
  private var transitionTarget: String? = null
  private var transitionAllowCall = false
  private var watchdogRunning = false
  private var lastHeartbeatAt = 0L
  private var lastShadeCloseAt = 0L
  private var useOverlay = true
  private var overlay: FocusBlockerOverlay? = null

  private val evaluate = Runnable {
    evaluationDueAt = 0L
    try {
      evaluateForeground()
    } catch (_: Throwable) {
      // An OEM window race must never crash the accessibility service: a
      // crashed service is disabled by Android and needs a manual toggle.
      scheduleEvaluation(TRANSITION_RECHECK_MS)
    }
  }

  private val watchdog = object : Runnable {
    override fun run() {
      try {
        if (!FocusLockStore.isActive(this@FocusLockService)) {
          watchdogRunning = false
          hideBlocker()
          return
        }
        val interactive = isInteractive()
        // Liveness stamp for the guard service: if this process dies, the
        // heartbeat goes stale and the guard raises the recovery notification.
        val elapsed = SystemClock.elapsedRealtime()
        if (elapsed - lastHeartbeatAt >= 4_000L) {
          lastHeartbeatAt = elapsed
          FocusLockStore.touchHeartbeat(this@FocusLockService)
        }
        if (interactive) scheduleEvaluation(0L)
        handler.postDelayed(
          this,
          if (interactive) WATCHDOG_ACTIVE_MS else WATCHDOG_IDLE_MS,
        )
      } catch (_: Throwable) {
        // Keep polling rather than leaving the service dead.
        handler.postDelayed(this, WATCHDOG_IDLE_MS)
      }
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    setupConnected()
  }

  /**
   * The system unbound us and wants us back (see [onUnbind] returning true).
   * The watchdog was torn down in onUnbind, so run the full connect setup
   * again — without this, a rebind left the service connected but polling
   * nothing, and only an accessibility toggle revived it.
   */
  override fun onRebind(intent: Intent?) {
    super.onRebind(intent)
    setupConnected()
  }

  private fun setupConnected() {
    // A throw out of onServiceConnected/onRebind makes Android disable the
    // accessibility service until the reader toggles it off and on — the
    // exact failure this hardening exists to prevent. Nothing here may escape.
    try {
      instance = this
      foregroundPackage = null
      foregroundClass = null
      foregroundWindowId = -1
      blockerWindowId = -1
      blockerLaunchedAt = 0L
      evaluationDueAt = 0L
      transitionUntil = 0L
      transitionTarget = null
      transitionAllowCall = false
      // Callbacks from a previous binding were removed in onUnbind; never let a
      // stale `true` suppress the watchdog restart below.
      watchdogRunning = false
      // A transient overlay rejection earlier in this process must not stick
      // forever: every (re)connect retries the overlay before the activity.
      useOverlay = true
      if (overlay == null) {
        overlay = try {
          FocusBlockerOverlay(
            this,
            { openWortschatz() },
            { freeMemory() },
            { openDialer() },
            { openAppInternal(it) },
          )
        } catch (_: Throwable) {
          useOverlay = false
          null
        }
      }
      // Re-arm the deadline (and any schedule alarms) in case the process was
      // recreated between the start and the original expiry alarm.
      try {
        FocusLockStore.restore(this)
      } catch (_: Throwable) {
        // The next status poll or boot restores it again.
      }
      try {
        FocusScheduleStore.restore(this)
      } catch (_: Throwable) {
        // The next status poll or boot restores it again.
      }
      ensureWatchdog()
      // Block as soon as the service is connected. The first window list can be
      // empty while the accessibility stack settles, so retry once shortly after.
      scheduleEvaluation(0L)
      handler.postDelayed({ scheduleEvaluation(0L) }, STARTUP_DELAY_MS)
    } catch (_: Throwable) {
      try {
        instance = this
        ensureWatchdog()
        scheduleEvaluation(0L)
      } catch (_: Throwable) {
        // Last resort: the next event/poll re-runs ensureWatchdog.
      }
    }
  }

  /** A failed Toast must never take the accessibility service down with it. */
  private fun safeToast(message: String, length: Int = Toast.LENGTH_LONG) {
    try {
      Toast.makeText(this, message, length).show()
    } catch (_: Throwable) {
      // The blocker watchdog retries the underlying action anyway.
    }
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    try {
      handleAccessibilityEvent(event)
    } catch (_: Throwable) {
      // Never let a window race crash the service.
    }
  }

  private fun handleAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null) return
    if (!FocusLockStore.isActive(this)) return
    ensureWatchdog()
    val packageName = event.packageName?.toString() ?: return

    when (event.eventType) {
      AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> {
        // The blocker's own window is not an app the reader opened. Its
        // pause event can arrive after the launcher's event and would
        // otherwise overwrite the real foreground package.
        if (isOwnWindowEvent(event, packageName)) return
        foregroundPackage = packageName
        foregroundClass = event.className?.toString()
        foregroundWindowId = event.windowId
        scheduleEvaluation(SETTLE_MS)
      }

      AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED -> {
        // The blocker is on top; the app underneath updating its content is
        // irrelevant and would only cause busy re-checks.
        if (isBlockerVisible()) return
        // Background windows also send content events. Only the window that
        // last became the foreground window may trigger another check.
        if (event.windowId != foregroundWindowId) return
        scheduleEvaluation(SETTLE_MS)
      }
    }
  }

  /** The blocker lives in this app but is not an app the reader opened. */
  private fun isOwnWindowEvent(event: AccessibilityEvent, packageName: String): Boolean {
    if (packageName != this.packageName) return false
    if (useOverlay && overlay?.isShowing == true) {
      val overlayId = overlayWindowId()
      if (overlayId != -1) {
        blockerWindowId = overlayId
        return event.windowId == overlayId
      }
      // Window list unavailable: stay conservative and treat our own window
      // as the blocker.
      blockerWindowId = event.windowId
      return true
    }
    if (FocusBlockerActivity.isShowing) {
      blockerWindowId = event.windowId
      return true
    }
    return event.windowId == blockerWindowId
  }

  /** Finds the overlay's own window id in the accessibility window list. */
  private fun overlayWindowId(): Int {
    val list = try {
      windows
    } catch (_: Exception) {
      return -1
    }
    for (window in list) {
      if (window.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) continue
      val root = try {
        window.root
      } catch (_: Exception) {
        null
      } ?: continue
      try {
        if (root.packageName?.toString() == this.packageName) return window.id
      } finally {
        root.recycle()
      }
    }
    return -1
  }

  private fun isBlockerVisible(): Boolean =
    (useOverlay && overlay?.isShowing == true) || FocusBlockerActivity.isShowing

  /**
   * Events may move an evaluation earlier, never later. The old implementation
   * removed and re-posted the runnable on every window event, so a burst of
   * Home/Recents events could postpone the check indefinitely.
   */
  private fun scheduleEvaluation(delayMs: Long) {
    val delay = delayMs.coerceAtLeast(0L)
    val dueAt = SystemClock.elapsedRealtime() + delay
    val scheduled = evaluationDueAt
    if (scheduled != 0L && scheduled <= dueAt) return
    evaluationDueAt = dueAt
    handler.removeCallbacks(evaluate)
    handler.postDelayed(evaluate, delay)
  }

  private fun evaluateForeground() {
    if (!isInteractive()) return
    val snapshot = FocusLockStore.snapshot(this)
    if (!snapshot.active) {
      hideBlocker()
      return
    }

    val now = SystemClock.elapsedRealtime()
    val active = activeWindow()

    if (now < transitionUntil) {
      // A blocker button was tapped. Keep the blocker until the target app is
      // actually in front: hiding it first is what exposed the launcher when
      // Home was pressed during the hand-off.
      if (active == null || !isTransitionTarget(active)) {
        scheduleEvaluation(TRANSITION_RECHECK_MS)
        return
      }
      transitionUntil = 0L
      transitionTarget = null
      transitionAllowCall = false
    }

    val chosen = active
    if (chosen == null) {
      // The window list was not ready. Keep whatever blocker is up and look
      // again shortly.
      if (isBlockerVisible()) scheduleEvaluation(TRANSITION_RECHECK_MS)
      return
    }

    var recents = false
    if (snapshot.mode == FocusLockStore.MODE_BLOCKED) {
      // Selective block: only the chosen apps (plus the always-blocked set)
      // are paused. Recents, the shade and every other app stay usable.
      if (!shouldBlockInSelectiveMode(chosen, snapshot)) {
        hideBlocker()
        return
      }
    } else {
      applyShadeGate(snapshot)
      recents = isRecents(chosen, snapshot.allowed)
      if (!recents && isAllowedApp(chosen, snapshot.allowed)) {
        hideBlocker()
        return
      }
      if (!recents && isSystemSurface(chosen)) {
        // The shade, keyboard, keyguard and system dialogs may sit above the
        // blocker. Leave it in place and wait for the surface to go away.
        return
      }
    }

    if (isBlockerVisible()) {
      if (useOverlay && overlay?.isShowing == true) {
        // The overlay covers the app; just keep its message current.
        overlay?.show(chosen.packageName, recents)
        return
      }
      // Activity fallback: if another app is active, the blocker was pushed
      // away, so fall through and bring it back.
      if (chosen.packageName == this.packageName) return
    }

    val sinceLaunch = now - blockerLaunchedAt
    if (sinceLaunch < LAUNCH_GRACE_MS) {
      scheduleEvaluation(LAUNCH_GRACE_MS - sinceLaunch + 50L)
      return
    }

    blockerLaunchedAt = now
    showBlocker(chosen, recents)
  }

  private fun isAllowedApp(window: ForegroundWindow, allowed: Set<String>): Boolean {
    val packageName = window.packageName
    if (packageName == this.packageName) return true
    if (packageName in allowed) return true
    return FocusLockStore.isCallOrClockPackage(this, packageName)
  }

  /** Selective mode: block the chosen apps and the always-blocked set only. */
  private fun shouldBlockInSelectiveMode(
    window: ForegroundWindow,
    snapshot: FocusLockStore.Snapshot,
  ): Boolean {
    val packageName = window.packageName
    if (packageName == this.packageName) return false
    if (FocusLockStore.isAlwaysAllowed(this, packageName)) return false
    if (FocusLockStore.isAlwaysBlocked(this, packageName)) return true
    return packageName in snapshot.allowed
  }

  private enum class ShadeKind {
    QUICK_SETTINGS,
    NOTIFICATIONS,
  }

  /**
   * Full-block shade gate: collapses the Android shade when the reader chose
   * to keep quick settings and/or notifications unreachable during the lock.
   * Best effort across OEMs — closing is attempted, never forced in a loop.
   */
  private fun applyShadeGate(snapshot: FocusLockStore.Snapshot) {
    if (snapshot.allowQuickSettings && snapshot.allowNotifications) return
    when (shadeKind()) {
      ShadeKind.QUICK_SETTINGS -> if (!snapshot.allowQuickSettings) closeShade()
      ShadeKind.NOTIFICATIONS -> if (!snapshot.allowNotifications) closeShade()
      null -> Unit
    }
  }

  private fun shadeKind(): ShadeKind? {
    val list = try {
      windows
    } catch (_: Exception) {
      null
    } ?: return null
    val density = resources.displayMetrics.density
    for (window in list) {
      if (window.type != AccessibilityWindowInfo.TYPE_SYSTEM) continue
      val root = try {
        window.root
      } catch (_: Exception) {
        null
      } ?: continue
      try {
        if (root.packageName?.toString() != "com.android.systemui") continue
        val className = root.className?.toString()?.lowercase(Locale.US) ?: ""
        val bounds = Rect()
        window.getBoundsInScreen(bounds)
        val expanded = bounds.height() > (120 * density).toInt()
        val headsUp =
          className.contains("headsup") || className.contains("heads-up") ||
            className.contains("heads_up")
        if (!expanded && !headsUp) continue
        return if (hasQuickSettingsMarker(root)) {
          ShadeKind.QUICK_SETTINGS
        } else {
          ShadeKind.NOTIFICATIONS
        }
      } finally {
        root.recycle()
      }
    }
    return null
  }

  /** Bounded shallow scan for quick-settings tile classes inside the shade. */
  private fun hasQuickSettingsMarker(root: android.view.accessibility.AccessibilityNodeInfo): Boolean {
    val stack = mutableListOf<Pair<android.view.accessibility.AccessibilityNodeInfo, Int>>()
    for (index in 0 until root.childCount) {
      val child = try {
        root.getChild(index)
      } catch (_: Exception) {
        null
      } ?: continue
      stack.add(child to 1)
    }
    var visited = 0
    var found = false
    while (stack.isNotEmpty() && visited < 600 && !found) {
      val (node, depth) = stack.removeAt(stack.size - 1)
      visited += 1
      try {
        val cls = node.className?.toString()?.lowercase(Locale.US) ?: ""
        if (
          cls.contains("quicksettings") || cls.contains("qstile") ||
          cls.contains(".qs.") || cls.contains("tileservice")
        ) {
          found = true
        } else if (depth < 8) {
          for (index in 0 until node.childCount) {
            val child = try {
              node.getChild(index)
            } catch (_: Exception) {
              null
            } ?: continue
            stack.add(child to depth + 1)
          }
        }
      } catch (_: Exception) {
        // A racing window tree must not crash the service.
      } finally {
        try {
          node.recycle()
        } catch (_: Exception) {
          // Already invalidated by the system during teardown.
        }
      }
    }
    for ((node, _) in stack) {
      try {
        node.recycle()
      } catch (_: Exception) {
        // Best-effort cleanup.
      }
    }
    return found
  }

  private fun closeShade() {
    val now = SystemClock.elapsedRealtime()
    if (now - lastShadeCloseAt < 800L) return
    lastShadeCloseAt = now
    // There is no "close shade" global action and NOTIFICATIONS only toggles
    // (which flaps). HOME always collapses the shade; in a full lock the
    // blocker immediately covers the launcher again, so this is also the
    // visible outcome: the shade bounces straight back to the blocker.
    try {
      performGlobalAction(GLOBAL_ACTION_HOME)
    } catch (_: Exception) {
      // Some OEMs expose no working action; the shade then simply stays.
    }
  }

  /** System surfaces are not apps; they may legitimately cover the blocker. */
  private fun isSystemSurface(window: ForegroundWindow): Boolean {
    val packageName = window.packageName
    if (packageName == this.packageName) return false
    if (FocusLockStore.isSystemUiPackage(packageName)) return true
    return FocusLockStore.isInputMethodPackage(this, packageName)
  }

  /** The app the reader asked the blocker to open. */
  private fun isTransitionTarget(window: ForegroundWindow): Boolean {
    if (window.packageName == transitionTarget) return true
    return transitionAllowCall && FocusLockStore.isCallOrClockPackage(this, window.packageName)
  }

  /**
   * Recents is a system surface, but it is also an app switcher. Detect it by
   * class name so it is blocked even though its package is normally allowed.
   */
  private fun isRecents(window: ForegroundWindow, allowed: Set<String>): Boolean {
    val packageName = window.packageName
    if (packageName == this.packageName) return false
    if (packageName in allowed) return false
    if (!FocusLockStore.isAlwaysAllowed(this, packageName)) return false
    val names = mutableListOf<String>()
    window.className?.let { names += it }
    if (packageName == foregroundPackage) foregroundClass?.let { names += it }
    return names.any {
      val lower = it.lowercase(Locale.US)
      lower.contains("recents") || lower.contains("overview")
    }
  }

  private data class ForegroundWindow(
    val packageName: String,
    val className: String?,
    val windowId: Int = -1,
  )

  /**
   * Returns the topmost real app window, not the blocker or system chrome.
   *
   * The accessibility window list is ordered top to bottom. The overlay is
   * not an application window, so skipping it reveals the app the reader
   * actually switched to. This removes the ambiguity that used to let a fast
   * Home press be mistaken for Wortschatz and hide the blocker.
   *
   * Only package and class names are read, never window content.
   */
  private fun activeWindow(): ForegroundWindow? {
    val list = try {
      windows
    } catch (_: Exception) {
      null
    }
    if (!list.isNullOrEmpty()) {
      for (window in list) {
        if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
        // The activity fallback is our own window; judge what it covers.
        if (FocusBlockerActivity.isShowing && window.id == blockerWindowId) continue
        val root = try {
          window.root
        } catch (_: Exception) {
          null
        } ?: continue
        try {
          val packageName = root.packageName?.toString() ?: continue
          // The blocker activity is not an app the reader opened.
          if (packageName == this.packageName && FocusBlockerActivity.isShowing) continue
          val className = if (packageName == foregroundPackage) {
            foregroundClass ?: root.className?.toString()
          } else {
            root.className?.toString()
          }
          return ForegroundWindow(packageName, className, window.id)
        } finally {
          root.recycle()
        }
      }
    }
    return rootWindow()
  }

  /** Fallback for devices that do not expose the interactive window list. */
  @Suppress("DEPRECATION")
  private fun rootWindow(): ForegroundWindow? {
    val root = try {
      rootInActiveWindow
    } catch (_: Exception) {
      null
    } ?: return null
    return try {
      val packageName = root.packageName?.toString() ?: return null
      if (packageName == this.packageName && isBlockerVisible()) {
        if (blockerWindowId == -1) blockerWindowId = overlayWindowId()
        if (root.windowId == blockerWindowId) {
          // The root is our own blocker; use the last real window instead.
          val tracked = foregroundPackage
          if (tracked == null || tracked == this.packageName) return null
          return ForegroundWindow(tracked, foregroundClass, foregroundWindowId)
        }
      }
      val className = if (packageName == foregroundPackage) {
        foregroundClass ?: root.className?.toString()
      } else {
        root.className?.toString()
      }
      ForegroundWindow(packageName, className, root.windowId)
    } finally {
      root.recycle()
    }
  }

  private fun showBlocker(window: ForegroundWindow, recents: Boolean) {
    if (useOverlay) {
      if (overlay?.show(window.packageName, recents) == true) return
      // The overlay only returns false when it was rejected or the lock just
      // ended. Do not fall back to the activity for an expired lock.
      if (!FocusLockStore.isActive(this)) return
      // The overlay was rejected. Fall back to the activity for the rest of
      // this service session.
      useOverlay = false
      overlay?.hide()
    }
    showBlockerActivity(window.packageName, recents)
  }

  private fun hideBlocker() {
    if (useOverlay) {
      overlay?.hide()
      blockerLaunchedAt = 0L
    }
  }

  private fun showBlockerActivity(packageName: String, recents: Boolean) {
    val label = if (recents) "Recent apps" else appLabel(packageName)
    val intent = Intent(this, FocusBlockerActivity::class.java)
      .addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP,
      )
      .putExtra(FocusBlockerActivity.EXTRA_BLOCKED_PACKAGE, packageName)
      .putExtra(FocusBlockerActivity.EXTRA_BLOCKED_LABEL, label)
      .putExtra(FocusBlockerActivity.EXTRA_BLOCKED_RECENTS, recents)
    try {
      startActivity(intent)
    } catch (_: Exception) {
      // The watchdog retries.
    }
  }

  private fun appLabel(packageName: String): String = try {
    val info = packageManager.getApplicationInfo(packageName, 0)
    packageManager.getApplicationLabel(info).toString()
  } catch (_: Exception) {
    packageName
  }

  private fun allowTransitionInternal(targetPackage: String?, allowCall: Boolean) {
    transitionUntil = SystemClock.elapsedRealtime() + TRANSITION_GRACE_MS
    transitionTarget = targetPackage
    transitionAllowCall = allowCall
    scheduleEvaluation(TRANSITION_RECHECK_MS)
  }

  private fun clearTransitionInternal() {
    transitionUntil = 0L
    transitionTarget = null
    transitionAllowCall = false
    scheduleEvaluation(0L)
  }

  private fun openWortschatz() {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch == null) {
      safeToast("Open Wortschatz from the app drawer.")
      return
    }
    allowTransitionInternal(packageName, false)
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    try {
      startActivity(launch)
      // The overlay stays until Wortschatz is actually in front.
    } catch (_: Exception) {
      clearTransitionInternal()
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
      handler.post {
        safeToast(
          if (closed > 0) "Background apps closed." else "Nothing else was running.",
          Toast.LENGTH_SHORT,
        )
        openWortschatz()
      }
    }.start()
  }

  private fun openAppInternal(packageName: String) {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch == null) {
      safeToast("This app could not be opened.")
      return
    }
    allowTransitionInternal(packageName, false)
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    try {
      startActivity(launch)
      // The overlay stays until the allowed app is actually in front.
    } catch (_: Exception) {
      clearTransitionInternal()
      safeToast("This app could not be opened.")
    }
  }

  private fun openDialer() {
    allowTransitionInternal(null, true)
    try {
      startActivity(
        Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
      // The overlay stays until the dialer is actually in front.
    } catch (_: Exception) {
      clearTransitionInternal()
      safeToast("No phone app is available.")
    }
  }

  private fun isInteractive(): Boolean {
    val power = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
    return power.isInteractive
  }

  private fun ensureWatchdog() {
    if (watchdogRunning) return
    watchdogRunning = true
    handler.postDelayed(watchdog, WATCHDOG_ACTIVE_MS)
  }

  override fun onInterrupt() {
    // Nothing to interrupt: the service only reacts to window changes.
  }

  /**
   * The system can unbind and later rebind an accessibility service (for
   * example when the app process was recreated, a battery killer throttled
   * it, or the system recycles idle services). Drop every stale callback so
   * the next bind starts from a clean slate — and return true so the system
   * is allowed to rebind us via [onRebind]. Returning false here (the
   * platform default) left the service permanently disconnected after the
   * first unbind, forcing the reader to toggle accessibility off and on.
   */
  override fun onUnbind(intent: Intent?): Boolean {
    if (instance === this) instance = null
    watchdogRunning = false
    handler.removeCallbacksAndMessages(null)
    overlay?.hide()
    return true
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    overlay?.hide()
    handler.removeCallbacksAndMessages(null)
    super.onDestroy()
  }
}
