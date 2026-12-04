package com.cadence.desk

import android.content.Context
import android.content.Intent
import android.text.format.DateFormat
import android.text.format.DateUtils
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import org.json.JSONObject
import java.util.Calendar
import java.util.Date

/** Draws the widget's scrolling task list: a "Now" section, then "Later". */
class TodayWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = Factory(applicationContext)

  private sealed class Item {
    data class Header(val title: String) : Item()
    data class Row(val task: JSONObject, val later: Boolean) : Item()
  }

  private class Factory(private val context: Context) : RemoteViewsFactory {
    private var items: List<Item> = emptyList()

    override fun onCreate() {}
    override fun onDestroy() {}

    override fun onDataSetChanged() {
      val tasks = TodayWidget.data(context).optJSONArray("tasks")
      val now = mutableListOf<JSONObject>()
      val later = mutableListOf<JSONObject>()
      if (tasks != null) {
        for (i in 0 until tasks.length()) {
          val t = tasks.getJSONObject(i)
          if (t.optBoolean("later")) later.add(t) else now.add(t)
        }
      }
      val list = mutableListOf<Item>()
      if (now.isNotEmpty()) {
        list.add(Item.Header("Now"))
        now.forEach { list.add(Item.Row(it, false)) }
      }
      if (later.isNotEmpty()) {
        list.add(Item.Header("Later"))
        later.forEach { list.add(Item.Row(it, true)) }
      }
      items = list
    }

    override fun getCount() = items.size
    override fun getViewTypeCount() = 2
    override fun getItemId(position: Int) = position.toLong()
    override fun hasStableIds() = false
    override fun getLoadingView(): RemoteViews? = null

    override fun getViewAt(position: Int): RemoteViews {
      val item = items.getOrNull(position)
        ?: return RemoteViews(context.packageName, R.layout.widget_section)
      return when (item) {
        is Item.Header -> RemoteViews(context.packageName, R.layout.widget_section).apply {
          setTextViewText(R.id.section_title, item.title.uppercase())
        }
        is Item.Row -> row(item.task, item.later)
      }
    }

    private fun row(t: JSONObject, later: Boolean): RemoteViews {
      val v = RemoteViews(context.packageName, R.layout.widget_row)
      v.setTextViewText(R.id.row_title, t.optString("title"))
      v.setTextColor(
        R.id.row_title,
        context.getColor(if (later) R.color.widget_muted else R.color.widget_text)
      )

      // Meta line: tag · reminder · next step. Hidden when there's nothing.
      val parts = mutableListOf<String>()
      t.optString("tag").takeIf { it.isNotEmpty() }?.let { parts.add(it) }
      reminder(t)?.let { parts.add(it) }
      t.optString("step").takeIf { it.isNotEmpty() }?.let { parts.add("Next: $it") }
      if (parts.isEmpty()) {
        v.setViewVisibility(R.id.row_meta, View.GONE)
      } else {
        v.setViewVisibility(R.id.row_meta, View.VISIBLE)
        v.setTextViewText(R.id.row_meta, parts.joinToString("  ·  "))
      }

      // Fill in the task id on the provider's tick template.
      val fill = Intent().putExtra(TodayWidget.EXTRA_ID, t.optString("id"))
      v.setOnClickFillInIntent(R.id.row_check, fill)
      return v
    }

    /** "6:00 PM", "Tomorrow 9:00 AM", "Mon 9:00 AM", "Dec 20 9:00 AM", or "Next break". */
    private fun reminder(t: JSONObject): String? {
      val at = t.optLong("remindAt", 0L)
      if (at > 0) {
        val time = DateFormat.getTimeFormat(context).format(Date(at))
        if (DateUtils.isToday(at)) return "at $time"
        val tomorrow = Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, 1) }
        val that = Calendar.getInstance().apply { timeInMillis = at }
        if (tomorrow.get(Calendar.YEAR) == that.get(Calendar.YEAR) &&
          tomorrow.get(Calendar.DAY_OF_YEAR) == that.get(Calendar.DAY_OF_YEAR)
        ) return "Tomorrow $time"
        // Same rule as dateLabel in taskTime.ts: a weekday alone is only
        // unambiguous within the coming week, so further out show the date.
        val days = (at - System.currentTimeMillis()) / 86_400_000.0
        val pattern = if (days < 6) "EEE"
          else DateFormat.getBestDateTimePattern(java.util.Locale.getDefault(), "MMMd")
        val day = DateFormat.format(pattern, Date(at))
        return "$day $time"
      }
      if (t.optBoolean("onBreak")) return "Next break"
      return null
    }
  }
}
