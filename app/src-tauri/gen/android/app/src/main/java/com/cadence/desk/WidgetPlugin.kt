package com.cadence.desk

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray

@InvokeArg
class WidgetData {
  lateinit var json: String
}

/** Bridge between the app (src/widget.rs) and the home-screen widget. */
@TauriPlugin
class WidgetPlugin(private val activity: Activity) : Plugin(activity) {
  private fun prefs() = activity.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE)

  /** New snapshot from the app: store it and redraw every widget. */
  @Command
  fun update(invoke: Invoke) {
    val args = invoke.parseArgs(WidgetData::class.java)
    prefs().edit().putString(TodayWidget.KEY_DATA, args.json).apply()
    TodayWidget.refreshAll(activity)
    invoke.resolve()
  }

  /** Task ids ticked, and glasses of water logged, on the widget since the last call. */
  @Command
  fun takeDone(invoke: Invoke) {
    val p = prefs()
    val done = p.getStringSet(TodayWidget.KEY_DONE, emptySet()) ?: emptySet()
    val water = p.getInt(TodayWidget.KEY_WATER_ADDS, 0)
    p.edit().remove(TodayWidget.KEY_DONE).remove(TodayWidget.KEY_WATER_ADDS).commit()
    val arr = JSONArray()
    for (id in done) arr.put(id)
    invoke.resolve(JSObject().put("ids", arr).put("water", water))
  }

  /** What the widget opened the app for ("add"), cleared once read. */
  @Command
  fun takeAction(invoke: Invoke) {
    val p = prefs()
    val action = p.getString(TodayWidget.KEY_ACTION, "") ?: ""
    p.edit().remove(TodayWidget.KEY_ACTION).apply()
    if (action.isNotEmpty()) Log.d("BreatherWidget", "widget action: $action")
    invoke.resolve(JSObject().put("action", action))
    // The page focuses the add field when it gets "add", but Android won't
    // raise the keyboard for a focus that no tap caused. Ask for it once the
    // field has focus.
    // Retried, because a cold start can take a few seconds to get window
    // focus; stops as soon as the keyboard is up.
    if (action == "add") {
      val handler = Handler(Looper.getMainLooper())
      for (delay in longArrayOf(300, 800, 1500, 2500, 4000)) {
        handler.postDelayed({
          val web = findWebView(activity.window.decorView) ?: return@postDelayed
          val insets = ViewCompat.getRootWindowInsets(web)
          val shown = insets?.isVisible(WindowInsetsCompat.Type.ime()) == true
          Log.d("BreatherWidget", "keyboard try at ${delay}ms: shown=$shown focus=${web.hasWindowFocus()}")
          if (shown || !web.hasWindowFocus()) return@postDelayed
          web.requestFocus()
          val imm = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
          imm.showSoftInput(web, 0)
        }, delay)
      }
    }
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) findWebView(view.getChildAt(i))?.let { return it }
    }
    return null
  }
}
