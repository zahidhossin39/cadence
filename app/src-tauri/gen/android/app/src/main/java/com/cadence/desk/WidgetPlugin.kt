package com.cadence.desk

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.inputmethod.InputMethodManager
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

  /** Task ids ticked on the widget since the last call. */
  @Command
  fun takeDone(invoke: Invoke) {
    val p = prefs()
    val done = p.getStringSet(TodayWidget.KEY_DONE, emptySet()) ?: emptySet()
    p.edit().remove(TodayWidget.KEY_DONE).apply()
    val arr = JSONArray()
    for (id in done) arr.put(id)
    invoke.resolve(JSObject().put("ids", arr))
  }

  /** What the widget opened the app for ("add"), cleared once read. */
  @Command
  fun takeAction(invoke: Invoke) {
    val p = prefs()
    val action = p.getString(TodayWidget.KEY_ACTION, "") ?: ""
    p.edit().remove(TodayWidget.KEY_ACTION).apply()
    invoke.resolve(JSObject().put("action", action))
    // The page focuses the add field when it gets "add", but Android won't
    // raise the keyboard for a focus that no tap caused. Ask for it once the
    // field has focus.
    if (action == "add") {
      val handler = Handler(Looper.getMainLooper())
      for (delay in longArrayOf(400, 900)) {
        handler.postDelayed({
          val view = activity.currentFocus ?: return@postDelayed
          val imm = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
          imm.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
        }, delay)
      }
    }
  }
}
