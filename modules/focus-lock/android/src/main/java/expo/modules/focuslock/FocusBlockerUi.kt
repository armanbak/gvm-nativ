package expo.modules.focuslock

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.format.DateFormat
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Date
import java.util.Locale

/**
 * The blocker layout shared by the accessibility overlay and the activity
 * fallback. Keeping it in one place means the two blockers cannot drift apart.
 */
class FocusBlockerUi(
  private val context: Context,
  onOpenWortschatz: () -> Unit,
  onFreeMemory: () -> Unit,
  onEmergencyCall: () -> Unit,
  onOpenApp: (String) -> Unit,
) {
  val root: View
  val title: TextView
  val body: TextView
  val countdown: TextView
  val ends: TextView

  private val allowedSection: LinearLayout
  private val allowedList: LinearLayout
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
      setPadding(dp(28), dp(32), dp(28), dp(32))
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      )
    }
    scroll.addView(column)

    column.addView(
      TextView(context).apply {
        text = "FOCUS LOCK"
        setTextColor(ACCENT)
        textSize = 12f
        letterSpacing = 0.18f
        typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        gravity = Gravity.CENTER
      },
    )

    title = TextView(context).apply {
      text = "This app is paused"
      setTextColor(TEXT)
      textSize = 27f
      typeface = Typeface.create("sans-serif", Typeface.BOLD)
      gravity = Gravity.CENTER
      setPadding(0, dp(18), 0, 0)
    }
    column.addView(title)

    body = TextView(context).apply {
      setTextColor(MUTED)
      textSize = 15f
      gravity = Gravity.CENTER
      setLineSpacing(dp(4).toFloat(), 1f)
      setPadding(0, dp(10), 0, 0)
    }
    column.addView(body)

    column.addView(
      TextView(context).apply {
        text = "TIME REMAINING"
        setTextColor(MUTED)
        textSize = 11f
        letterSpacing = 0.14f
        gravity = Gravity.CENTER
        setPadding(0, dp(34), 0, 0)
      },
    )

    countdown = TextView(context).apply {
      setTextColor(TEXT)
      textSize = 48f
      typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
      gravity = Gravity.CENTER
      setPadding(0, dp(2), 0, 0)
    }
    column.addView(countdown)

    ends = TextView(context).apply {
      setTextColor(MUTED)
      textSize = 13f
      gravity = Gravity.CENTER
      setPadding(0, dp(4), 0, 0)
    }
    column.addView(ends)

    allowedSection = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.GONE
      setPadding(0, dp(26), 0, 0)
    }
    allowedSection.addView(
      TextView(context).apply {
        text = "ALLOWED APPS"
        setTextColor(MUTED)
        textSize = 11f
        letterSpacing = 0.14f
        gravity = Gravity.CENTER
        setPadding(0, 0, 0, dp(8))
      },
    )
    allowedList = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
    }
    allowedSection.addView(
      allowedList,
      LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
      ),
    )
    column.addView(
      allowedSection,
      LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
      ),
    )

    column.addView(
      actionButton("Open Wortschatz", primary = true, onClick = onOpenWortschatz),
      LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        dp(52),
      ).apply { topMargin = dp(28) },
    )

    column.addView(
      actionButton("Free memory", primary = false, onClick = onFreeMemory),
      LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        dp(52),
      ).apply { topMargin = dp(10) },
    )

    column.addView(
      actionButton("Emergency call (112)", primary = false, onClick = onEmergencyCall),
      LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        dp(52),
      ).apply { topMargin = dp(10) },
    )

    root = scroll
    refreshAllowedApps(onOpenApp)
  }

  /** Updates the message for the app (or surface) the blocker is covering. */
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
    title.text = when {
      selective -> "This app is blocked"
      recents -> "Recents are paused"
      label == "The home screen" -> "Home is paused"
      else -> "This app is paused"
    }
    body.text = when {
      selective -> if (label == null) "This app is blocked." else "$label is blocked."
      recents -> "Choose an allowed app below."
      label == null -> "This app is not allowed."
      label == "The home screen" -> "The home screen is not allowed."
      else -> "$label is not allowed."
    }
  }

  fun showCountdown(endsAt: Long) {
    countdown.text = formatRemaining(endsAt - System.currentTimeMillis())
    ends.text = "Ends at ${DateFormat.getTimeFormat(context).format(Date(endsAt))}"
  }

  fun updateCountdown(endsAt: Long) {
    countdown.text = formatRemaining(endsAt - System.currentTimeMillis())
  }

  /**
   * The allowed list is frozen for the whole lock, so it only needs rebuilding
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
    allowedList.removeAllViews()
    if (allowed.isEmpty()) {
      allowedSection.visibility = View.GONE
      return
    }
    allowedSection.visibility = View.VISIBLE
    for (packageName in allowed) {
      allowedList.addView(
        appRow(packageName),
        LinearLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(8) },
      )
    }
  }

  private fun appRow(packageName: String): View {
    val label = appLabel(packageName)
    return LinearLayout(context).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(12), dp(8), dp(12), dp(8))
      background = GradientDrawable().apply {
        cornerRadius = dp(14).toFloat()
        setColor(SURFACE)
        setStroke(dp(1), BORDER)
      }
      isClickable = true
      isFocusable = true
      contentDescription = "Open $label"
      setOnClickListener { openApp?.invoke(packageName) }
      addView(
        ImageView(context).apply {
          setImageDrawable(appIcon(packageName))
          scaleType = ImageView.ScaleType.FIT_CENTER
          contentDescription = null
        },
        LinearLayout.LayoutParams(dp(34), dp(34)).apply { rightMargin = dp(12) },
      )
      addView(
        TextView(context).apply {
          text = label
          setTextColor(TEXT)
          textSize = 15f
          typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
          maxLines = 1
        },
        LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
      )
      addView(
        TextView(context).apply {
          text = "›"
          setTextColor(MUTED)
          textSize = 22f
          gravity = Gravity.CENTER
        },
      )
    }
  }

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

  private fun actionButton(label: String, primary: Boolean, onClick: () -> Unit): Button =
    Button(context).apply {
      text = label
      isAllCaps = false
      textSize = 16f
      typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
      setTextColor(if (primary) ON_ACCENT else TEXT)
      background = GradientDrawable().apply {
        cornerRadius = dp(14).toFloat()
        setColor(if (primary) ACCENT else Color.TRANSPARENT)
        if (!primary) {
          setStroke(dp(1), BORDER)
        }
      }
      stateListAnimator = null
      setOnClickListener { onClick() }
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
    val BACKGROUND = Color.rgb(18, 20, 25)
    val SURFACE = Color.rgb(27, 31, 39)
    val ACCENT = Color.rgb(138, 150, 232)
    val ON_ACCENT = Color.rgb(16, 18, 24)
    val TEXT = Color.rgb(236, 238, 244)
    val MUTED = Color.rgb(154, 161, 179)
    val BORDER = Color.rgb(43, 49, 63)
  }
}
