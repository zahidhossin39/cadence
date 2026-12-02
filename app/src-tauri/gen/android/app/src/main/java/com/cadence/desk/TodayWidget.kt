package com.cadence.desk

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.text.format.DateFormat
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.util.Date

/**
 * "Today glance" home-screen widget: breaks ring, streak, next break, and
 * today's tasks with tap-to-finish checkboxes.
 *
 * Cadence pushes a JSON snapshot through WidgetPlugin whenever something
 * changes. A tick on the widget hides the task at once and queues its id;
 * Cadence marks it done the next time it runs (see src/widget.rs).
 */
class TodayWidget : AppWidgetProvider() {
  companion object {
    const val PREFS = "cadence_widget"
    const val KEY_DATA = "data"
    const val KEY_DONE = "done"
    const val ACTION_DONE = "com.cadence.desk.WIDGET_TASK_DONE"
    const val EXTRA_ID = "task_id"

    private val ROWS = listOf(
      Triple(R.id.task1, R.id.task1_check, Pair(R.id.task1_text, R.id.task1_tag)),
      Triple(R.id.task2, R.id.task2_check, Pair(R.id.task2_text, R.id.task2_tag)),
      Triple(R.id.task3, R.id.task3_check, Pair(R.id.task3_text, R.id.task3_tag)),
    )

    fun refreshAll(context: Context) {
      val mgr = AppWidgetManager.getInstance(context)
      val ids = mgr.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))
      for (id in ids) mgr.updateAppWidget(id, render(context))
    }

    private fun data(context: Context): JSONObject {
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DATA, null)
      return try { if (raw != null) JSONObject(raw) else JSONObject() } catch (e: Exception) { JSONObject() }
    }

    private fun duration(mins: Int): String =
      if (mins >= 60) "${mins / 60}h ${mins % 60}m" else "${mins}m"

    fun render(context: Context): RemoteViews {
      val d = data(context)
      val v = RemoteViews(context.packageName, R.layout.widget_today)

      val breaks = d.optInt("breaks", 0)
      val goal = d.optInt("goal", 12).coerceAtLeast(1)
      val streak = d.optInt("streak", 0)
      v.setProgressBar(R.id.ring, goal, breaks.coerceAtMost(goal), false)
      v.setTextViewText(R.id.ring_count, breaks.toString())
      v.setTextViewText(R.id.ring_goal, "of $goal")
      v.setTextViewText(
        R.id.line_stats,
        "$breaks break${if (breaks == 1) "" else "s"} · $streak day streak"
      )

      // Next break as a clock time, so it stays right between updates.
      val label = d.optString("nextLabel", "Eye rest")
      val state = d.optString("nextState", "counting")
      val at = d.optLong("nextAt", 0L)
      val next = when {
        !d.has("nextAt") -> "Open Cadence to start"
        state == "active" -> "On a break now"
        state == "due" || at <= System.currentTimeMillis() -> "$label is ready"
        else -> "$label at ${DateFormat.getTimeFormat(context).format(Date(at))}"
      }
      v.setTextViewText(R.id.line_next, next)
      v.setTextViewText(R.id.line_focus, "Focus today ${duration(d.optInt("focusMins", 0))}")

      val tasks = d.optJSONArray("tasks") ?: JSONArray()
      for ((i, row) in ROWS.withIndex()) {
        val (rowId, checkId, texts) = row
        if (i < tasks.length()) {
          val t = tasks.getJSONObject(i)
          val step = t.optString("step", "")
          v.setViewVisibility(rowId, View.VISIBLE)
          v.setTextViewText(texts.first, if (step.isNotEmpty()) step else t.optString("title"))
          val tag = t.optString("tag", "")
          v.setViewVisibility(texts.second, if (tag.isNotEmpty()) View.VISIBLE else View.GONE)
          v.setTextViewText(texts.second, tag)
          val intent = Intent(context, TodayWidget::class.java).apply {
            action = ACTION_DONE
            putExtra(EXTRA_ID, t.optString("id"))
          }
          val pi = PendingIntent.getBroadcast(
            context, 100 + i, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
          )
          v.setOnClickPendingIntent(checkId, pi)
        } else {
          v.setViewVisibility(rowId, View.GONE)
        }
      }
      v.setViewVisibility(R.id.empty, if (tasks.length() == 0) View.VISIBLE else View.GONE)

      // Anywhere else opens Cadence.
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (open != null) {
        val pi = PendingIntent.getActivity(
          context, 1, open,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        v.setOnClickPendingIntent(R.id.widget_root, pi)
      }
      return v
    }
  }

  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) mgr.updateAppWidget(id, render(context))
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action != ACTION_DONE) return
    val id = intent.getStringExtra(EXTRA_ID) ?: return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val done = (prefs.getStringSet(KEY_DONE, emptySet()) ?: emptySet()).toMutableSet()
    done.add(id)
    // Hide it from the widget straight away; Cadence applies it later.
    val d = data(context)
    val tasks = d.optJSONArray("tasks") ?: JSONArray()
    val kept = JSONArray()
    for (i in 0 until tasks.length()) {
      val t = tasks.getJSONObject(i)
      if (t.optString("id") != id) kept.put(t)
    }
    d.put("tasks", kept)
    prefs.edit().putStringSet(KEY_DONE, done).putString(KEY_DATA, d.toString()).apply()
    refreshAll(context)
  }
}
