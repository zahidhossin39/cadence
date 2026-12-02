package com.cadence.desk

import android.app.Activity
import android.content.Context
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

/** Bridge between Cadence (src/widget.rs) and the home-screen widget. */
@TauriPlugin
class WidgetPlugin(private val activity: Activity) : Plugin(activity) {
  private fun prefs() = activity.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE)

  /** New snapshot from Cadence: store it and redraw every widget. */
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
}
