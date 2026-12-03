package com.cadence.desk

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.LayerDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.KeyEvent
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  // Back must not close the activity: Tauri ends the whole process when it
  // closes, and that would take the break service with it (the timers would
  // start over). Back sends Breather to the background instead, like Home.
  // The page is a single screen, so there is no WebView history to go back in.
  override fun onCreate(savedInstanceState: Bundle?) {
    // Dark bars with light icons, to sit on the app's dark surface.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    // Edge-to-edge draws the WebView under the status and navigation bars,
    // and Android WebView doesn't reliably report env(safe-area-inset-*).
    // So the page is padded in from the bars here, and the strips behind the
    // bars are painted to match the page: surface on top, the nav bar's
    // colour at the bottom.
    val navStrip = ColorDrawable(NAV_BG)
    val bg = LayerDrawable(arrayOf(ColorDrawable(SURFACE), navStrip))
    bg.setLayerGravity(1, Gravity.BOTTOM or Gravity.FILL_HORIZONTAL)
    window.decorView.background = bg

    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      // The keyboard shrinks the page too, so a focused field stays visible.
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val bottom = maxOf(bars.bottom, ime.bottom)
      view.setPadding(bars.left, bars.top, bars.right, bottom)
      bg.setLayerHeight(1, bottom)
      WindowInsetsCompat.CONSUMED
    }
    noteWidgetAction(intent)
  }

  // Taken here, before Tauri's own back handler (AppPlugin), which would
  // otherwise close the activity.
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.keyCode == KeyEvent.KEYCODE_BACK) {
      if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) moveTaskToBack(true)
      return true
    }
    return super.dispatchKeyEvent(event)
  }

  // Gesture navigation on newer Android can skip the key event and go
  // straight to the back dispatcher; send that to the background too.
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    moveTaskToBack(true)
  }

  // singleTask: a widget tap while the app is open arrives here.
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    noteWidgetAction(intent)
  }

  /** The widget's + button: leave an "add" request for the page to pick up. */
  private fun noteWidgetAction(intent: Intent?) {
    if (intent?.action != TodayWidget.ACTION_ADD) return
    getSharedPreferences(TodayWidget.PREFS, MODE_PRIVATE)
      .edit().putString(TodayWidget.KEY_ACTION, "add").commit()
  }

  private companion object {
    // --md-surface and --md-surface-container-lowest in src/styles/tokens.css.
    val SURFACE = Color.parseColor("#0E1513")
    val NAV_BG = Color.parseColor("#09100E")
  }
}
