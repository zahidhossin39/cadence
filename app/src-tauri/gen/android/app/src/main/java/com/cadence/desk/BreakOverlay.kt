package com.cadence.desk

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The two firm-break windows, drawn over every app ("display over other apps"):
 *   - glow: a soft pulse around the screen edges. Touches pass through it.
 *   - lock: the rest screen with a countdown. Takes every touch, except the
 *     "hold to skip" button, so a break can never trap anyone.
 */
class BreakOverlay(private val context: Context) {
  private val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val main = Handler(Looper.getMainLooper())
  private var glow: GlowView? = null
  private var lock: View? = null
  private var countdown: TextView? = null

  private val accent = Color.parseColor("#7DD6C0")
  // Fully opaque: anything showing through pulls the eyes back to the screen.
  private val surface = Color.parseColor("#FF0E1513")
  private val text = Color.parseColor("#DEE4E1")
  private val muted = Color.parseColor("#A3AEA9")

  private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, context.resources.displayMetrics)

  private fun params(touchable: Boolean): WindowManager.LayoutParams {
    var flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
      WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
    if (!touchable) flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
    @Suppress("DEPRECATION")
    val type = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      else WindowManager.LayoutParams.TYPE_PHONE
    return WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
      type, flags, PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      // Android 12+ drops touches that pass through an overlay more than 80%
      // opaque (judged per window, not per pixel). The glow covers the whole
      // screen, so it must stay at 0.8 or the phone would stop responding.
      if (!touchable) alpha = 0.8f
      if (Build.VERSION.SDK_INT >= 28) {
        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }
  }

  // ---- Glow -----------------------------------------------------------------

  fun showGlow() {
    if (glow != null) return
    val v = GlowView(context, accent, dp(26f))
    try { wm.addView(v, params(false)); glow = v; v.start() } catch (e: Exception) { }
  }

  fun hideGlow() {
    glow?.let { it.stop(); try { wm.removeView(it) } catch (e: Exception) { } }
    glow = null
  }

  /**
   * The edge bands are drawn once; the pulse only animates the view's alpha,
   * which the GPU applies without redrawing (no work per frame on the main
   * thread, no garbage).
   */
  private class GlowView(context: Context, color: Int, private val band: Float) : View(context) {
    private val on = Color.argb(230, Color.red(color), Color.green(color), Color.blue(color))
    private val off = Color.argb(0, Color.red(color), Color.green(color), Color.blue(color))
    private val top = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bottom = Paint(Paint.ANTI_ALIAS_FLAG)
    private val left = Paint(Paint.ANTI_ALIAS_FLAG)
    private val right = Paint(Paint.ANTI_ALIAS_FLAG)
    private val anim = ValueAnimator.ofFloat(0.25f, 0.9f).apply {
      duration = 1600
      repeatMode = ValueAnimator.REVERSE
      repeatCount = ValueAnimator.INFINITE
      addUpdateListener { alpha = it.animatedValue as Float }
    }

    init {
      alpha = 0.25f
      setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    fun start() = anim.start()
    fun stop() = anim.cancel()

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
      val fw = w.toFloat(); val fh = h.toFloat()
      top.shader = LinearGradient(0f, 0f, 0f, band, on, off, Shader.TileMode.CLAMP)
      bottom.shader = LinearGradient(0f, fh, 0f, fh - band, on, off, Shader.TileMode.CLAMP)
      left.shader = LinearGradient(0f, 0f, band, 0f, on, off, Shader.TileMode.CLAMP)
      right.shader = LinearGradient(fw, 0f, fw - band, 0f, on, off, Shader.TileMode.CLAMP)
    }

    override fun onDraw(canvas: Canvas) {
      val w = width.toFloat(); val h = height.toFloat()
      canvas.drawRect(0f, 0f, w, band, top)
      canvas.drawRect(0f, h - band, w, h, bottom)
      canvas.drawRect(0f, 0f, band, h, left)
      canvas.drawRect(w - band, 0f, w, h, right)
    }
  }

  // ---- Rest screen ------------------------------------------------------------

  @SuppressLint("ClickableViewAccessibility")
  fun showLock(secs: Int, skipsLeft: Int, onSkip: () -> Unit) {
    if (lock != null) return
    val root = FrameLayout(context).apply {
      setBackgroundColor(surface)
      isClickable = true // swallow every touch that isn't the skip button
      alpha = 0f
    }

    val column = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      val pad = dp(32f).toInt()
      setPadding(pad, 0, pad, 0)
    }
    column.addView(label("EYE REST", 13f, accent, bold = true).apply { letterSpacing = 0.12f })
    countdown = label(clock(secs), 72f, text, bold = false).apply {
      typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
      setPadding(0, dp(8f).toInt(), 0, dp(8f).toInt())
    }
    column.addView(countdown)
    column.addView(label("Look at something far away.", 20f, text, bold = true))
    column.addView(label("Out of a window, or across the room. Let your eyes go soft.", 15f, muted, bold = false).apply {
      setPadding(0, dp(10f).toInt(), 0, 0)
    })
    root.addView(column, FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER
    ))

    // Hold to skip: short hold while skips last, then a deliberate 3 seconds.
    val holdMs = if (skipsLeft > 0) 1200L else 3000L
    val idleText = if (skipsLeft > 0) "Hold to skip  ·  $skipsLeft left today" else "No skips left  ·  hold 3 s to skip"
    val skip = label(idleText, 14f, muted, bold = false).apply {
      val p = dp(14f).toInt()
      setPadding(dp(22f).toInt(), p, dp(22f).toInt(), p)
      background = GradientDrawable().apply {
        cornerRadius = dp(28f)
        setStroke(dp(1f).toInt(), Color.parseColor("#3F4945"))
      }
    }
    var held: Runnable? = null
    skip.setOnTouchListener { v, e ->
      when (e.action) {
        MotionEvent.ACTION_DOWN -> {
          (v as TextView).text = "Keep holding…"
          v.setTextColor(accent)
          held = Runnable { onSkip() }.also { main.postDelayed(it, holdMs) }
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          held?.let { main.removeCallbacks(it) }
          held = null
          (v as TextView).text = idleText
          v.setTextColor(muted)
        }
      }
      true
    }
    root.addView(skip, FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
      Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
    ).apply { bottomMargin = dp(72f).toInt() })

    try {
      wm.addView(root, params(true))
      lock = root
      root.animate().alpha(1f).setDuration(400).start()
    } catch (e: Exception) {
      countdown = null
    }
  }

  fun updateLock(secsLeft: Int) {
    countdown?.text = clock(secsLeft)
  }

  fun hideAll() {
    hideGlow()
    lock?.let { v -> try { wm.removeView(v) } catch (e: Exception) { } }
    lock = null
    countdown = null
  }

  private fun clock(s: Int) = "%d:%02d".format(s / 60, s % 60)

  private fun label(s: String, sp: Float, color: Int, bold: Boolean) = TextView(context).apply {
    text = s
    setTextColor(color)
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    gravity = Gravity.CENTER
    if (bold) setTypeface(typeface, Typeface.BOLD)
  }
}
