package expo.modules.focuslock

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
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
 * never reads app screen text; the single exception is the user-initiated
 * "Free memory" run, which visits Settings app-info pages (underneath the
 * blocker overlay) to tap "Force stop" for background apps.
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

    private const val LOG_TAG = "FocusLock"

    /** Free-memory run: poll interval while a Settings page settles. */
    private const val CLEAR_POLL_MS = 150L

    /** Free-memory run: give one app-info page this long to appear. */
    private const val CLEAR_PAGE_TIMEOUT_MS = 2_500L

    /** Free-memory run: give the confirm dialog this long to appear. */
    private const val CLEAR_DIALOG_TIMEOUT_MS = 2_000L

    /** Free-memory run: node-visit budget per button search. */
    private const val CLEAR_NODE_BUDGET = 3_000

    /**
     * Settings "Force stop" labels across locales (the button text follows
     * the device language), matched after [normalizeClearLabel]. The
     * locale-independent view id (force_stop_button) is checked first.
     */
    private val FORCE_STOP_LABELS = listOf(
      "force stop",
      "stop erzwingen",
      "توقف اجباری",
      "متوقف کردن اجباری",
      "إيقاف إجباري",
      "إيقاف قسري",
      "zorla durdur",
      "forcer l'arrêt",
      "forcer l’arret",
      "forzar detención",
      "forza arresto",
      "принудительно остановить",
      "强行停止",
      "強制停止",
      "강제 중지",
    ).map { normalizeClearLabel(it) }

    /** Confirm-dialog positive button labels across locales. */
    private val CONFIRM_LABELS = listOf(
      "ok",
      "تأیید",
      "باشه",
      "موافق",
      "حسناً",
      "tamam",
      "确定",
      "확인",
      "aceptar",
      "ок",
    ).map { normalizeClearLabel(it) }

    /**
     * Lowercases and unifies label variants that locales differ on:
     * zero-width joiners inside words, Arabic ي/ك vs Persian ی/ک, and
     * repeated whitespace. Applied to node labels and to the fragments
     * above so either writing matches.
     */
    private fun normalizeClearLabel(raw: String): String = raw
      .lowercase(Locale.US)
      .replace('\u200c', ' ')
      .replace('ي', 'ی')
      .replace('ك', 'ک')
      .replace(Regex("\\s+"), " ")
      .trim()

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

    /**
     * Starts the "Free memory" clearing run on the service. Returns false
     * when the service is not connected, so the activity fallback can say
     * so instead of pretending a legacy kill worked.
     */
    fun requestFreeMemory(): Boolean {
      val service = instance ?: return false
      service.handler.post {
        if (instance !== service) return@post
        service.startClearMemory()
      }
      return true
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
          clearingMemory = false
          clearStartedAt = 0L
          clearStepStartedAt = 0L
          clearQueue.clear()
          clearCurrent = null
          clearPhase = 0
          overlay?.resetMessage()
          handler.removeCallbacks(clearStep)
          handler.removeCallbacks(clearTimeout)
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

  /** True while a "Free memory" force-stop run is in progress (see [clearStep]). */
  private var clearingMemory = false
  private var clearStartedAt = 0L
  private var clearStepStartedAt = 0L

  /** Packages still to visit, the one being visited, and run counters. */
  private var clearQueue: ArrayDeque<String> = ArrayDeque()
  private var clearCurrent: String? = null
  private var clearTotal = 0
  private var clearLaunched = 0
  private var clearClosed = 0
  private var clearMissed = 0

  /** 0 = looking for the Force stop button, 1 = looking for the confirm dialog. */
  private var clearPhase = 0

  /** Settings packages captured when a run starts (app-info host). */
  private var clearSettingsPackages: Set<String> = emptySet()

  /** Node-visit budget for one button search; keeps the main thread bounded. */
  private var clearNodeBudget = 0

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

  private val clearStep: Runnable = object : Runnable {
    override fun run() {
      try {
        if (!clearingMemory) return
        if (!FocusLockStore.isActive(this@FocusLockService) || isKeyguardLocked()) {
          Log.i(LOG_TAG, "clear: abort (lock ended or keyguard showing)")
          abortClearMemory()
          return
        }
        val now = SystemClock.elapsedRealtime()
        val active = activeWindow()
        val onSettings = active == null || isForceStopSurface(active)
        val intentionalTakeover = !onSettings && active != null &&
          now < transitionUntil && isTransitionTarget(active)
        if (intentionalTakeover) {
          Log.i(LOG_TAG, "clear: abort (tile transition to ${active.packageName})")
          abortClearMemory()
          return
        }
        val current = clearCurrent
        if (current == null) {
          advanceClearQueue()
          return
        }
        if (!onSettings && now - clearStepStartedAt > CLEAR_PAGE_TIMEOUT_MS) {
          // This app's page never came to the front; move on.
          Log.i(LOG_TAG, "clear: page timeout for $current")
          clearMissed++
          advanceClearQueue()
          return
        }
        if (clearPhase == 0) {
          val button = findForceStopButton()
          if (button != null) {
            if (!button.isEnabled) {
              // Disabled means the app is not running: nothing to free.
              advanceClearQueue()
              return
            }
            if (clickNode(button)) {
              Log.i(LOG_TAG, "clear: force stop tapped for $current")
              clearPhase = 1
              clearStepStartedAt = now
              handler.postDelayed(clearStep, CLEAR_POLL_MS)
              return
            }
            clearMissed++
            advanceClearQueue()
            return
          }
          if (now - clearStepStartedAt > CLEAR_PAGE_TIMEOUT_MS) {
            Log.i(LOG_TAG, "clear: no Force stop button for $current")
            clearMissed++
            advanceClearQueue()
            return
          }
          handler.postDelayed(clearStep, CLEAR_POLL_MS)
        } else {
          val confirm = findConfirmButton()
          if (confirm != null && clickNode(confirm)) {
            Log.i(LOG_TAG, "clear: confirmed force stop for $current")
            clearClosed++
            advanceClearQueue()
            return
          }
          // Some OEMs force-stop without a dialog: the Force stop button
          // going disabled is the success signal.
          val button = findForceStopButton()
          if (button != null && !button.isEnabled) {
            Log.i(LOG_TAG, "clear: force stopped without dialog: $current")
            clearClosed++
            advanceClearQueue()
            return
          }
          if (now - clearStepStartedAt > CLEAR_DIALOG_TIMEOUT_MS) {
            Log.i(LOG_TAG, "clear: no confirm dialog for $current")
            clearMissed++
            advanceClearQueue()
            return
          }
          handler.postDelayed(clearStep, CLEAR_POLL_MS)
        }
      } catch (error: Throwable) {
        Log.i(LOG_TAG, "clear: abort (exception)", error)
        abortClearMemory()
      }
    }
  }

  private val clearTimeout = Runnable {
    // A stuck run must never leave the lock unenforced.
    if (clearingMemory) {
      val closed = clearClosed
      Log.i(LOG_TAG, "clear: timeout (closed=$closed)")
      abortClearMemory()
      safeToast(
        if (closed > 0) "Background apps closed." else "Couldn't clear background apps.",
        Toast.LENGTH_SHORT,
      )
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
      clearingMemory = false
      clearStartedAt = 0L
      clearStepStartedAt = 0L
      clearQueue.clear()
      clearCurrent = null
      clearPhase = 0
      handler.removeCallbacks(clearStep)
      handler.removeCallbacks(clearTimeout)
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

    if (isKeyguardLocked()) {
      // The lock screen is showing: PIN/pattern/password entry (including
      // the forced credential fallback after too many biometric failures
      // or a reboot) must stay reachable, so the blocker steps aside
      // completely instead of covering the keyguard. The watchdog
      // re-evaluates every 150 ms, so the blocker returns as soon as the
      // device is unlocked and a blocked app is in front again.
      hideBlocker()
      return
    }

    val now = SystemClock.elapsedRealtime()
    val active = activeWindow()

    if (clearingMemory) {
      // Suppress the blocker evaluation while a free-memory run drives
      // Settings pages underneath the still-visible overlay. A tile tap
      // during the run (Wortschatz, dialer, an allowed app) is an
      // intentional takeover: abort at once and fall through so the
      // transition logic below handles it. Between app-info pages the
      // previously foreground app can briefly be the topmost application
      // window again, so only a non-Settings foreground persisting past
      // the current step's page timeout counts as a takeover.
      val takeover = active != null && !isForceStopSurface(active)
      val intentional = takeover && now < transitionUntil && isTransitionTarget(active)
      if (intentional) {
        Log.i(LOG_TAG, "clear: abort (tile transition to ${active.packageName})")
        abortClearMemory()
      } else if (!takeover) {
        return
      } else if (now - clearStepStartedAt < CLEAR_PAGE_TIMEOUT_MS) {
        return
      } else {
        Log.i(LOG_TAG, "clear: abort (reader took over: ${active.packageName})")
        abortClearMemory()
      }
    }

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
      // are paused. Recents and the shade stay usable. The shade window sits
      // below the blocker overlay, so while it is expanded the blocker steps
      // aside instead of covering it.
      if (shadeKind() != null) {
        hideBlocker()
        return
      }
      if (!shouldBlockInSelectiveMode(chosen, snapshot)) {
        hideBlocker()
        return
      }
    } else {
      // An allowed shade owns the screen while it is expanded: the blocker
      // overlay draws above system windows, so leaving it up would cover
      // the very shade the reader was allowed to open.
      if (applyShadeGate(snapshot)) {
        hideBlocker()
        return
      }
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
    /** The pulled-down shade: notifications list with the quick-settings
     *  tiles, expandable to the full QS panel — one surface, not two. */
    SHADE,

    /** A compact heads-up banner floating over the current app. */
    HEADS_UP,
  }

  /**
   * Full-block shade gate. Android has ONE shade surface for notifications
   * and quick settings (the first pull shows both; quick settings expands
   * from there), so the two toggles cannot gate independently. The previous
   * implementation scanned the shade tree for quick-settings marker classes
   * and collapsed the shade when it guessed "notifications" — on a miss it
   * collapsed the shade even with quick settings allowed, which is exactly
   * the reported bug. The rule is now surface-based: an expanded shade may
   * stay when either toggle allows it; a heads-up banner needs the
   * notifications toggle. When the showing surface is not allowed, the
   * shade is collapsed. Returns true when an allowed surface is on screen
   * and owns it (the caller hides the blocker, which draws above it).
   */
  private fun applyShadeGate(snapshot: FocusLockStore.Snapshot): Boolean {
    return when (shadeKind()) {
      ShadeKind.HEADS_UP -> {
        if (snapshot.allowNotifications) {
          true
        } else {
          closeShade()
          false
        }
      }
      ShadeKind.SHADE -> {
        if (snapshot.allowQuickSettings || snapshot.allowNotifications) {
          true
        } else {
          closeShade()
          false
        }
      }
      null -> false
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
        if (headsUp && !expanded) return ShadeKind.HEADS_UP
        if (expanded) return ShadeKind.SHADE
      } finally {
        root.recycle()
      }
    }
    return null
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

  /** Tile callback: run the force-stop automation in [startClearMemory]. */
  private fun freeMemory() = startClearMemory()

  /**
   * "Free memory" tile. [FocusMemory]'s killBackgroundProcesses loop is a
   * silent no-op for other apps on Android 14+ (third-party callers may
   * only kill their own processes there), which is why clearing appeared
   * to do nothing. Recents is never opened either: the working path is
   * the system's own per-app control — visit each app's Settings page
   * underneath the still-visible blocker overlay and tap its
   * "Force stop" button (plus the confirm dialog when shown). The
   * reader only ever sees the blocker screen; evaluation stays
   * suppressed during the run (see [evaluateForeground]) so the watchdog
   * cannot fight the automation, and a tile tap mid-run aborts it at
   * once. The lock itself is untouched throughout. Progress is shown in
   * the blocker's message line.
   */
  private fun startClearMemory() {
    try {
      if (clearingMemory || !FocusLockStore.isActive(this)) return
      if (isKeyguardLocked()) return
      val candidates = forceStopCandidates()
      clearingMemory = true
      clearStartedAt = SystemClock.elapsedRealtime()
      clearStepStartedAt = clearStartedAt
      clearSettingsPackages = resolvedSettingsPackages()
      clearQueue = ArrayDeque(candidates)
      clearTotal = candidates.size
      clearClosed = 0
      clearMissed = 0
      clearLaunched = 0
      clearPhase = 0
      clearCurrent = null
      transitionUntil = 0L
      transitionTarget = null
      transitionAllowCall = false
      Log.i(LOG_TAG, "clear: start force-stop run candidates=$clearTotal")
      handler.removeCallbacks(clearStep)
      handler.removeCallbacks(clearTimeout)
      if (candidates.isEmpty()) {
        finishClearRun()
        return
      }
      // Whole-run safety bound: a stuck run must never leave the lock
      // unenforced.
      handler.postDelayed(
        clearTimeout,
        10_000L + clearTotal * (CLEAR_PAGE_TIMEOUT_MS + CLEAR_DIALOG_TIMEOUT_MS),
      )
      advanceClearQueue()
    } catch (error: Throwable) {
      Log.i(LOG_TAG, "clear: start failed", error)
      abortClearMemory()
    }
  }

  private fun abortClearMemory() {
    clearingMemory = false
    clearStartedAt = 0L
    clearStepStartedAt = 0L
    clearQueue.clear()
    clearCurrent = null
    clearPhase = 0
    handler.removeCallbacks(clearStep)
    handler.removeCallbacks(clearTimeout)
    overlay?.resetMessage()
    scheduleEvaluation(0L)
  }

  /** Queue exhausted: report honestly and open Wortschatz, as promised. */
  private fun finishClearRun() {
    clearingMemory = false
    clearStartedAt = 0L
    clearStepStartedAt = 0L
    clearCurrent = null
    handler.removeCallbacks(clearStep)
    handler.removeCallbacks(clearTimeout)
    overlay?.resetMessage()
    Log.i(LOG_TAG, "clear: done total=$clearTotal closed=$clearClosed missed=$clearMissed")
    safeToast(
      if (clearClosed > 0) "Background apps closed." else "Nothing else was running.",
      Toast.LENGTH_SHORT,
    )
    if (FocusLockStore.isActive(this)) {
      openWortschatz()
    } else {
      scheduleEvaluation(0L)
    }
  }

  /** Launches the next app's page, or finishes when the queue is empty. */
  private fun advanceClearQueue() {
    val next = clearQueue.removeFirstOrNull()
    clearPhase = 0
    clearStepStartedAt = SystemClock.elapsedRealtime()
    if (next == null) {
      finishClearRun()
      return
    }
    clearCurrent = next
    clearLaunched++
    overlay?.setMessage("Freeing memory… $clearLaunched/$clearTotal")
    launchAppInfo(next)
    handler.postDelayed(clearStep, CLEAR_POLL_MS)
  }

  private fun launchAppInfo(packageName: String) {
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      startActivity(intent)
    } catch (error: Throwable) {
      Log.i(LOG_TAG, "clear: launch failed for $packageName", error)
    }
  }

  /**
   * Apps worth force-stopping: recently used apps when usage access has
   * been granted (a short, relevant list), otherwise every launchable
   * user app. Wortschatz, the lock's allowed apps, the launcher and
   * always-allowed system surfaces are always excluded, so the run can
   * never stop the lock itself.
   */
  private fun forceStopCandidates(): List<String> {
    val keep = FocusLockStore.alwaysAllowedPackages(this).toMutableSet()
    keep += packageName
    keep += FocusLockStore.snapshot(this).allowed
    keep += homePackages()
    val recent = recentUsagePackages().filter { it !in keep }
    val pool = if (recent.isNotEmpty()) recent else launchableUserPackages()
    return pool.filter { it !in keep && isForceStoppable(it) }
  }

  private fun launchableUserPackages(): List<String> {
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val infos = try {
      packageManager.queryIntentActivities(intent, 0)
    } catch (_: Exception) {
      emptyList()
    }
    return infos.mapNotNull { it.activityInfo?.packageName }.distinct()
  }

  private fun isForceStoppable(packageName: String): Boolean {
    val info = try {
      packageManager.getApplicationInfo(packageName, 0)
    } catch (_: Exception) {
      return false
    }
    // Include updated system apps (YouTube, Gmail, ...), which are real
    // memory users; skip untouched system components.
    val updatedSystem = (info.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
    val system = (info.flags and ApplicationInfo.FLAG_SYSTEM) != 0
    return updatedSystem || !system
  }

  /**
   * Packages the reader actually opened in the last 24 hours, most recent
   * first. Empty when usage access has not been granted for this app
   * (Settings > Special app access > Usage access), which is fine: the
   * caller falls back to every launchable app.
   */
  private fun recentUsagePackages(): List<String> {
    val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
      ?: return emptyList()
    val end = System.currentTimeMillis()
    val begin = end - 24L * 60L * 60L * 1000L
    val events = try {
      usm.queryEvents(begin, end)
    } catch (_: Throwable) {
      return emptyList()
    } ?: return emptyList()
    val event = UsageEvents.Event()
    val seen = LinkedHashSet<String>()
    try {
      while (events.hasNextEvent()) {
        events.getNextEvent(event)
        val foreground = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          event.eventType == UsageEvents.Event.ACTIVITY_RESUMED
        } else {
          @Suppress("DEPRECATION")
          event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND
        }
        if (foreground) event.packageName?.let { seen.add(it) }
      }
    } catch (_: Throwable) {
      return emptyList()
    }
    return seen.toList().reversed()
  }

  /** The package hosting app-info pages (Settings, resolved dynamically). */
  private fun resolvedSettingsPackages(): Set<String> {
    val packages = mutableSetOf("com.android.settings")
    try {
      val intent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:$packageName"),
      )
      packageManager.resolveActivity(intent, 0)?.activityInfo?.packageName?.let { packages += it }
    } catch (_: Exception) {
      // The known package above still covers stock and most OEM builds.
    }
    return packages
  }

  /** True for the app-info surface a free-memory run is driving. */
  private fun isForceStopSurface(window: ForegroundWindow): Boolean =
    window.packageName in clearSettingsPackages

  private fun homePackages(): Set<String> {
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    return try {
      packageManager.queryIntentActivities(intent, 0)
        .mapNotNull { it.activityInfo?.packageName }
        .toSet()
    } catch (_: Exception) {
      emptySet()
    }
  }

  private fun findForceStopButton(): AccessibilityNodeInfo? {
    val matched = findInSettingsWindows { node ->
      val viewId = node.viewIdResourceName?.lowercase(Locale.US) ?: ""
      viewId.contains("force_stop") || nodeLabel(node).containsAny(FORCE_STOP_LABELS)
    } ?: return null
    return clickableAncestor(matched) ?: matched
  }

  private fun findConfirmButton(): AccessibilityNodeInfo? {
    val matched = findInSettingsWindows { node ->
      val viewId = node.viewIdResourceName?.lowercase(Locale.US) ?: ""
      // android:id/button1 is the standard positive-button id on every
      // AlertDialog, independent of the device language.
      viewId == "android:id/button1" || nodeLabel(node) in CONFIRM_LABELS
    } ?: return null
    return clickableAncestor(matched) ?: matched
  }

  private fun nodeLabel(node: AccessibilityNodeInfo): String = normalizeClearLabel(
    listOf(node.text, node.contentDescription)
      .filterNotNull()
      .joinToString(" ") { it.toString() },
  )

  private fun String.containsAny(fragments: List<String>): Boolean =
    fragments.any { contains(it) }

  /**
   * Searches Settings windows only, so a button in some other app can
   * never be pressed by mistake. Nodes are deliberately not recycled
   * during the walk (the pool reclaims them); roots are recycled to
   * match the rest of this service.
   */
  private fun findInSettingsWindows(
    matcher: (AccessibilityNodeInfo) -> Boolean,
  ): AccessibilityNodeInfo? {
    val list = try {
      windows
    } catch (_: Exception) {
      null
    } ?: return null
    clearNodeBudget = CLEAR_NODE_BUDGET
    for (window in list) {
      if (window.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) continue
      val root = try {
        window.root
      } catch (_: Exception) {
        null
      } ?: continue
      try {
        if (root.packageName?.toString() !in clearSettingsPackages) continue
        val matched = dfsFind(root, 0, matcher)
        if (matched != null) return matched
      } catch (_: Throwable) {
        // Try the next window; per-app deadlines bound the run.
      } finally {
        try {
          root.recycle()
        } catch (_: Exception) {
          // Already recycled by the framework is fine.
        }
      }
    }
    return null
  }

  private fun dfsFind(
    node: AccessibilityNodeInfo,
    depth: Int,
    matcher: (AccessibilityNodeInfo) -> Boolean,
  ): AccessibilityNodeInfo? {
    if (depth > 20 || clearNodeBudget-- <= 0) return null
    if (try {
        matcher(node)
      } catch (_: Throwable) {
        false
      }
    ) {
      return node
    }
    for (index in 0 until node.childCount) {
      val child = try {
        node.getChild(index)
      } catch (_: Exception) {
        null
      } ?: continue
      dfsFind(child, depth + 1, matcher)?.let { return it }
    }
    return null
  }

  private fun clickNode(node: AccessibilityNodeInfo): Boolean = try {
    node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
  } catch (_: Throwable) {
    false
  }

  private fun clickableAncestor(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
    var current: AccessibilityNodeInfo? = node
    var hops = 0
    while (current != null && hops <= 10) {
      if (current.isClickable) return current
      current = current.parent
      hops++
    }
    return null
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

  /**
   * True while the lock screen is up in any form: a credential prompt
   * (PIN/pattern/password, including the forced fallback when biometrics
   * are unavailable after a reboot or repeated failures) or a swipe lock.
   * The blocker must never cover it — the reader has to be able to unlock
   * the device. [KeyguardManager.isDeviceLocked] additionally covers
   * credential-required states on devices that report the lock screen
   * itself as not showing.
   */
  private fun isKeyguardLocked(): Boolean {
    val keyguard = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager ?: return false
    return try {
      keyguard.isKeyguardLocked || keyguard.isDeviceLocked
    } catch (_: Throwable) {
      false
    }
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
