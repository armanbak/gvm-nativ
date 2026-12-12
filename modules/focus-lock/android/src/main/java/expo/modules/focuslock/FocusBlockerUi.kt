package expo.modules.focuslock

import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.text.format.DateFormat
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Date
import java.util.Locale

/**
 * The blocker layout shared by the accessibility overlay and the activity
 * fallback. Keeping it in one place means the two blockers cannot drift apart.
 *
 * A minimal home screen: a lock badge, the time remaining, one short line
 * about what was paused, and a grid of icon-only tiles — Wortschatz,
 * Emergency call, Free memory, then every allowed app. No labels on the
 * tiles; each carries a content description for accessibility instead.
 */
class FocusBlockerUi(
  private val context: Context,
  private val onOpenWortschatz: () -> Unit,
  private val onFreeMemory: () -> Unit,
  private val onEmergencyCall: () -> Unit,
  onOpenApp: (String) -> Unit,
) {
  val root: View
  val body: TextView
  val countdown: TextView
  val ends: TextView

  private val gridHost: LinearLayout
  private var lastPackage: String? = null
  private var lastRecents: Boolean? = null
  private var lastAllowed: String? = null
  private var openApp: ((String) -> Unit)? = null

  init {
    val scroll = ScrollView(context).apply {
      isFillViewport = true
      setBackgroundColor(BACKGROUND)
    }
    val column = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(20), dp(28), dp(20), dp(28))
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      )
    }
    scroll.addView(column)

    // Soft accent disc with the padlock glyph: the one brand mark on screen.
    val badge = FrameLayout(context).apply {
      background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.argb(36, 138, 150, 232))
      }
      addView(
        ImageView(context).apply {
          setImageDrawable(glyph(R.drawable.focus_ic_lock, ACCENT))
          contentDescription = null
        },
        FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER),
      )
    }
    column.addView(
      badge,
      LinearLayout.LayoutParams(dp(48), dp(48)).apply { gravity = Gravity.CENTER_HORIZONTAL },
    )

    countdown = TextView(context).apply {
      setTextColor(TEXT)
      textSize = 54f
      typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
      gravity = Gravity.CENTER
      setPadding(0, dp(20), 0, 0)
    }
    column.addView(countdown)

    ends = TextView(context).apply {
      setTextColor(MUTED)
      textSize = 13f
      gravity = Gravity.CENTER
      setPadding(0, dp(6), 0, 0)
    }
    column.addView(ends)

    body = TextView(context).apply {
      setTextColor(MUTED)
      textSize = 13f
      gravity = Gravity.CENTER
      maxLines = 1
      ellipsize = android.text.TextUtils.TruncateAt.END
      setPadding(dp(16), dp(10), dp(16), 0)
    }
    column.addView(body)

    gridHost = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(0, dp(34), 0, 0)
    }
    column.addView(
      gridHost,
      LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
      ),
    )

    root = scroll
    refreshAllowedApps(onOpenApp)
  }

  /** Updates the one-line message for the app (or surface) being covered. */
  fun apply(packageName: String?, recents: Boolean) {
    refreshAllowedApps()
    if (packageName == lastPackage && recents == lastRecents) return
    lastPackage = packageName
    lastRecents = recents
    val label = when {
      recents -> "Recent apps"
      packageName == null -> null
      isHomePackage(packageName) -> "The home screen"
      else -> appLabel(packageName)
    }
    val selective = FocusLockStore.snapshot(context).mode == FocusLockStore.MODE_BLOCKED
    body.text = when {
      selective -> if (label == null) "This app is blocked" else "$label is blocked"
      recents -> "Choose an app below"
      label == null -> "This app isn't allowed"
      label == "The home screen" -> "Home is paused"
      else -> "$label is paused"
    }
  }

  /** Lets the next [apply] recompute the message (used after progress text). */
  fun invalidateMessage() {
    lastPackage = null
    lastRecents = null
  }

  fun showCountdown(endsAt: Long) {
    countdown.text = formatRemaining(endsAt - System.currentTimeMillis())
    ends.text = "Ends ${DateFormat.getTimeFormat(context).format(Date(endsAt))}"
  }

  fun updateCountdown(endsAt: Long) {
    countdown.text = formatRemaining(endsAt - System.currentTimeMillis())
  }

  /**
   * The tile set is frozen for the whole lock, so it only needs rebuilding
   * when the blocker is first shown or when the lock changes.
   */
  private fun refreshAllowedApps(callback: ((String) -> Unit)? = openApp) {
    if (callback != null) openApp = callback
    val snapshot = FocusLockStore.snapshot(context)
    // Signature FIRST, from raw package names only: apply() runs on every
    // watchdog evaluation (several times a second for hours), and labelling
    // every allowed app via PackageManager before the cache check wasted
    // main-thread IPC on each pass and invited OEM kills.
    val signature = if (snapshot.mode == FocusLockStore.MODE_BLOCKED) {
      "<blocked-mode>"
    } else {
      snapshot.allowed
        .filter { it != context.packageName }
        .sorted()
        .joinToString("|")
    }
    if (signature == lastAllowed) return
    lastAllowed = signature
    // In selective mode the stored set is the blocked list, never shortcuts.
    val allowed = if (snapshot.mode == FocusLockStore.MODE_BLOCKED) {
      emptyList()
    } else {
      snapshot.allowed
        .filter { it != context.packageName }
        .sortedBy { appLabel(it).lowercase(Locale.getDefault()) }
    }

    gridHost.removeAllViews()
    // Fixed tiles first: Wortschatz itself, emergency calling, freeing memory.
    // Then the lock's allowed apps. Icons only — the content descriptions carry
    // the names for accessibility.
    val tiles = mutableListOf<View>()
    tiles += appIconTile(appIcon(context.packageName), "Open Wortschatz") { onOpenWortschatz() }
    tiles += glyphTile(R.drawable.focus_ic_call, EMERGENCY, "Emergency call", emergency = true) {
      onEmergencyCall()
    }
    tiles += glyphTile(R.drawable.focus_ic_sparkles, ACCENT, "Free memory") { onFreeMemory() }
    for (packageName in allowed) {
      tiles += appIconTile(appIcon(packageName), "Open ${appLabel(packageName)}") {
        openApp?.invoke(packageName)
      }
    }

    val columns = 4
    val rows = tiles.chunked(columns)
    rows.forEachIndexed { rowIndex, rowTiles ->
      val row = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_HORIZONTAL
      }
      rowTiles.forEachIndexed { columnIndex, tile ->
        val params = LinearLayout.LayoutParams(dp(TILE), dp(TILE)).apply {
          if (columnIndex < rowTiles.size - 1) rightMargin = dp(TILE_GAP)
          if (rowIndex < rows.size - 1) bottomMargin = dp(TILE_GAP)
        }
        row.addView(tile, params)
      }
      gridHost.addView(
        row,
        LinearLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
        ),
      )
    }
  }

  /** One squircle home-screen tile: soft surface, hairline border, ripple. */
  private fun tileShell(emergency: Boolean): FrameLayout {
    val shell = FrameLayout(context).apply {
      background = GradientDrawable().apply {
        cornerRadius = dp(18).toFloat()
        setColor(if (emergency) EMERGENCY_FILL else SURFACE)
        setStroke(dp(1), if (emergency) EMERGENCY_STROKE else BORDER)
      }
      isClickable = true
      isFocusable = true
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val mask = GradientDrawable().apply {
        cornerRadius = dp(18).toFloat()
        setColor(Color.WHITE)
      }
      shell.foreground = RippleDrawable(
        ColorStateList.valueOf(Color.argb(46, 255, 255, 255)),
        null,
        mask,
      )
    }
    return shell
  }

  private fun appIconTile(icon: android.graphics.drawable.Drawable, description: String, onClick: () -> Unit): View =
    tileShell(emergency = false).apply {
      contentDescription = description
      addView(
        ImageView(context).apply {
          setImageDrawable(icon)
          scaleType = ImageView.ScaleType.FIT_CENTER
          contentDescription = null
        },
        FrameLayout.LayoutParams(dp(40), dp(40), Gravity.CENTER),
      )
      setOnClickListener { onClick() }
    }

  private fun glyphTile(
    drawableRes: Int,
    tint: Int,
    description: String,
    emergency: Boolean = false,
    onClick: () -> Unit,
  ): View =
    tileShell(emergency = emergency).apply {
      contentDescription = description
      addView(
        ImageView(context).apply {
          setImageDrawable(glyph(drawableRes, tint))
          contentDescription = null
        },
        FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER),
      )
      setOnClickListener { onClick() }
    }

  /** Vector glyph with its tint baked in (mutated copy, safe to tint). */
  private fun glyph(drawableRes: Int, tint: Int) =
    context.getDrawable(drawableRes)?.mutate()?.apply { setTint(tint) }

  private fun appIcon(packageName: String) = try {
    context.packageManager.getApplicationIcon(packageName)
  } catch (_: Exception) {
    context.packageManager.getDefaultActivityIcon()
  }

  private fun appLabel(packageName: String): String = try {
    val info = context.packageManager.getApplicationInfo(packageName, 0)
    context.packageManager.getApplicationLabel(info).toString()
  } catch (_: Exception) {
    packageName
  }

  private fun isHomePackage(packageName: String): Boolean {
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    return try {
      // Only the default launcher counts as the home screen: Settings itself
      // registers HOME-category activities on some images, and labelling it
      // "The home screen" would hide which app was actually blocked.
      context.packageManager.resolveActivity(home, 0)?.activityInfo?.packageName == packageName
    } catch (_: Exception) {
      false
    }
  }

  private fun formatRemaining(remainingMs: Long): String {
    val totalSeconds = (remainingMs.coerceAtLeast(0L) + 999L) / 1_000L
    val hours = totalSeconds / 3_600L
    val minutes = (totalSeconds % 3_600L) / 60L
    val seconds = totalSeconds % 60L
    return if (hours > 0L) {
      String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
    } else {
      String.format(Locale.US, "%d:%02d", minutes, seconds)
    }
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value.toFloat(),
      context.resources.displayMetrics,
    ).toInt()

  private companion object {
    const val TILE = 60
    const val TILE_GAP = 12

    val BACKGROUND = Color.rgb(18, 20, 25)
    val SURFACE = Color.rgb(27, 31, 39)
    val ACCENT = Color.rgb(138, 150, 232)
    val TEXT = Color.rgb(236, 238, 244)
    val MUTED = Color.rgb(154, 161, 179)
    val BORDER = Color.rgb(43, 49, 63)
    val EMERGENCY = Color.rgb(255, 107, 107)
    val EMERGENCY_FILL = Color.argb(26, 255, 107, 107)
    val EMERGENCY_STROKE = Color.argb(110, 255, 107, 107)
  }
}
