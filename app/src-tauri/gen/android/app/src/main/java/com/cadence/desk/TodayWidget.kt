package com.cadence.desk

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateFormat
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.util.Date

/**
 * "Today glance" home-screen widget: breaks ring, streak and next break on
 * top, then a scrolling list of every open task (Now, then Later) with
 * tap-to-finish circles, and a + button that opens the app ready to add one.
 *
 * The app pushes a JSON snapshot through WidgetPlugin whenever something
 * changes. A tick on the widget hides the task at once and queues its id;
 * the app marks it done the next time it runs (see src/widget.rs).
 */
class TodayWidget : AppWidgetProvider() {
  companion object {
    const val PREFS = "cadence_widget"
    const val KEY_DATA = "data"
    const val KEY_DONE = "done"
    const val KEY_ACTION = "action"
    /** Glasses logged on the widget (or the water notification) not yet picked up by the app. */
    const val KEY_WATER_ADDS = "water_adds"
    const val ACTION_WATER = "com.cadence.desk.WIDGET_WATER"
    const val ACTION_DONE = "com.cadence.desk.WIDGET_TASK_DONE"
    const val ACTION_ADD = "com.cadence.desk.WIDGET_ADD_TASK"
    const val EXTRA_ID = "task_id"

    fun refreshAll(context: Context) {
      val mgr = AppWidgetManager.getInstance(context)
      val ids = mgr.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))
      for (id in ids) mgr.updateAppWidget(id, render(context, id))
      // The list rows are drawn by TodayWidgetService; tell it to re-read.
      @Suppress("DEPRECATION")
      mgr.notifyAppWidgetViewDataChanged(ids, R.id.task_list)
    }

    fun data(context: Context): JSONObject {
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DATA, null)
      return try { if (raw != null) JSONObject(raw) else JSONObject() } catch (e: Exception) { JSONObject() }
    }

    private fun duration(mins: Int): String =
      if (mins >= 60) "${mins / 60}h ${mins % 60}m" else "${mins}m"

    fun render(context: Context, widgetId: Int): RemoteViews {
      val d = data(context)
      val v = RemoteViews(context.packageName, R.layout.widget_today)

      val breaks = d.optInt("breaks", 0)
      val goal = d.optInt("goal", 12).coerceAtLeast(1)
      val streak = d.optInt("streak", 0)
      v.setProgressBar(R.id.ring, goal, breaks.coerceAtMost(goal), false)
      v.setTextViewText(R.id.ring_count, breaks.toString())

      val focus = d.optInt("focusMins", 0)
      val waterGoal = d.optInt("waterGoal", 8)
      val water = d.optInt("water", 0) +
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_WATER_ADDS, 0)
      val stats = buildString {
        append("$breaks of $goal breaks")
        if (waterGoal > 0) append(" · $water/$waterGoal water")
        if (streak > 0) append(" · $streak-day streak")
        else if (focus > 0) append(" · ${duration(focus)} focus")
      }
      v.setViewVisibility(R.id.water_button, if (waterGoal > 0) android.view.View.VISIBLE else android.view.View.GONE)
      v.setOnClickPendingIntent(
        R.id.water_button,
        PendingIntent.getBroadcast(
          context, 4, Intent(context, TodayWidget::class.java).setAction(ACTION_WATER),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      )
      v.setTextViewText(R.id.line_stats, stats)

      // Next break as a clock time, so it stays right between updates.
      val label = d.optString("nextLabel", "Eye rest")
      val state = d.optString("nextState", "counting")
      val at = d.optLong("nextAt", 0L)
      val next = when {
        !d.has("nextAt") -> context.getString(R.string.widget_open_hint)
        state == "active" -> "On a break now"
        state == "due" || at <= System.currentTimeMillis() -> "$label is ready"
        else -> "$label at ${DateFormat.getTimeFormat(context).format(Date(at))}"
      }
      v.setTextViewText(R.id.line_next, next)

      // Task list: a scrolling collection, filled by TodayWidgetService.
      val svc = Intent(context, TodayWidgetService::class.java).apply {
        putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
        // Unique per widget, or Android reuses one adapter for all of them.
        data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
      }
      @Suppress("DEPRECATION")
      v.setRemoteAdapter(R.id.task_list, svc)
      v.setEmptyView(R.id.task_list, R.id.empty)

      // Row ticks: one broadcast template, each row fills in its task id.
      // FLAG_MUTABLE is required so the fill-in can add the id.
      val tick = Intent(context, TodayWidget::class.java).setAction(ACTION_DONE)
      val tickPi = PendingIntent.getBroadcast(
        context, 2, tick,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
      )
      v.setPendingIntentTemplate(R.id.task_list, tickPi)

      // + opens the app on Tasks with the add field focused.
      val add = Intent(context, MainActivity::class.java).apply {
        action = ACTION_ADD
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      v.setOnClickPendingIntent(
        R.id.add_button,
        PendingIntent.getActivity(
          context, 3, add,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      )

      // The header and the empty message open the app.
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (open != null) {
        val pi = PendingIntent.getActivity(
          context, 1, open,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        v.setOnClickPendingIntent(R.id.header, pi)
        v.setOnClickPendingIntent(R.id.empty, pi)
      }
      return v
    }
  }

  override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) mgr.updateAppWidget(id, render(context, id))
    @Suppress("DEPRECATION")
    mgr.notifyAppWidgetViewDataChanged(ids, R.id.task_list)
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action == ACTION_WATER) {
      // A glass from the widget or the water notification. The app adds it
      // to today when it next runs (src/widget.rs).
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      prefs.edit().putInt(KEY_WATER_ADDS, prefs.getInt(KEY_WATER_ADDS, 0) + 1).commit()
      // The break service paces water nudges from this.
      val bp = context.getSharedPreferences(BreakService.PREFS, Context.MODE_PRIVATE)
      try {
        val cfg = org.json.JSONObject(bp.getString(BreakService.KEY_CONFIG, "{}") ?: "{}")
        cfg.put("waterLast", System.currentTimeMillis())
        bp.edit().putString(BreakService.KEY_CONFIG, cfg.toString()).commit()
      } catch (e: Exception) { }
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).cancel(7004)
      refreshAll(context)
      android.widget.Toast.makeText(context, "Glass logged", android.widget.Toast.LENGTH_SHORT).show()
      return
    }
    if (intent.action != ACTION_DONE) return
    val id = intent.getStringExtra(EXTRA_ID) ?: return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val done = (prefs.getStringSet(KEY_DONE, emptySet()) ?: emptySet()).toMutableSet()
    done.add(id)
    // Hide it from the widget straight away; the app applies it later.
    val d = data(context)
    val tasks = d.optJSONArray("tasks") ?: JSONArray()
    val kept = JSONArray()
    for (i in 0 until tasks.length()) {
      val t = tasks.getJSONObject(i)
      if (t.optString("id") != id) kept.put(t)
    }
    d.put("tasks", kept)
    prefs.edit().putStringSet(KEY_DONE, done).putString(KEY_DATA, d.toString()).commit()
    refreshAll(context)
  }
}
