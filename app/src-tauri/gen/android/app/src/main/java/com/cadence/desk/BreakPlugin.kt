package com.cadence.desk

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject

@InvokeArg
class ConfigArgs {
  lateinit var json: String
}

@InvokeArg
class StatusArgs {
  var ops: Array<Map<String, Any?>>? = null
}

@InvokeArg
class OpenArgs {
  lateinit var what: String
}

/** Bridge between the app (src/phone.rs) and BreakService. */
@TauriPlugin
class BreakPlugin(private val activity: Activity) : Plugin(activity) {
  private fun prefs() = activity.getSharedPreferences(BreakService.PREFS, Context.MODE_PRIVATE)

  /** New settings: store them, and start or stop the service to match. */
  @Command
  fun configure(invoke: Invoke) {
    val args = invoke.parseArgs(ConfigArgs::class.java)
    prefs().edit().putString(BreakService.KEY_CONFIG, args.json).commit()
    val enabled = try { JSONObject(args.json).optBoolean("enabled", true) } catch (e: Exception) { true }
    if (enabled) {
      if (BreakService.instance == null) BreakService.start(activity)
    } else {
      BreakService.stop(activity)
    }
    invoke.resolve()
  }

  /** Apply the app's actions, then report countdowns and hand over finished breaks. */
  @Command
  fun status(invoke: Invoke) {
    val args = invoke.parseArgs(StatusArgs::class.java)
    val svc = BreakService.instance
    if (svc != null) {
      args.ops?.forEach { op -> svc.apply(JSONObject(op)) }
    }
    val res = JSObject()
    res.put("running", svc != null)
    res.put("eyesLeft", svc?.eyesLeft ?: 0)
    res.put("moveLeft", svc?.moveLeft ?: 0)
    res.put("phase", svc?.phaseName() ?: "off")

    // Finished breaks, per day. Cleared once read.
    val p = prefs()
    val raw = p.getString(BreakService.KEY_PENDING, "{}") ?: "{}"
    val events = JSArray()
    try {
      val all = JSONObject(raw)
      for (date in all.keys()) {
        val d = all.getJSONObject(date)
        events.put(JSObject().apply {
          put("date", date)
          put("eyeTaken", d.optInt("eyeTaken", 0))
          put("eyeSkipped", d.optInt("eyeSkipped", 0))
          put("skips", d.optInt("skips", 0))
        })
      }
    } catch (e: Exception) { }
    if (events.length() > 0) p.edit().remove(BreakService.KEY_PENDING).commit()
    res.put("events", events)
    invoke.resolve(res)
  }

  @Command
  fun permissions(invoke: Invoke) {
    invoke.resolve(JSObject().apply {
      put("overlay", BreakService.canDrawOverlays(activity))
      put("usage", BreakService.hasUsageAccess(activity))
    })
  }

  /** "overlay" / "usage": open that permission screen. "preview": try a firm break. */
  @Command
  fun open(invoke: Invoke) {
    val what = invoke.parseArgs(OpenArgs::class.java).what
    try {
      when (what) {
        "overlay" -> if (Build.VERSION.SDK_INT >= 23) {
          activity.startActivity(
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${activity.packageName}"))
          )
        }
        "usage" -> activity.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        "battery" -> {
          // Xiaomi stops background apps unless Autostart is on, and clearing
          // Recents kills the break timer. Open that switch directly there.
          val miui = Intent().setClassName(
            "com.miui.securitycenter",
            "com.miui.permcenter.autostart.AutoStartManagementActivity"
          )
          val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}"))
          val isXiaomi = Build.MANUFACTURER.equals("xiaomi", ignoreCase = true)
          try {
            activity.startActivity(if (isXiaomi) miui else details)
          } catch (e: Exception) {
            activity.startActivity(details)
          }
        }
        "preview" -> {
          if (BreakService.instance == null) BreakService.start(activity)
          activity.window.decorView.postDelayed({ BreakService.instance?.preview() }, 600)
        }
      }
    } catch (e: Exception) { }
    invoke.resolve()
  }
}

/** Starts the break timer again after the phone restarts. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
      intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    if (BreakService.config(context).optBoolean("enabled", false)) BreakService.start(context)
  }
}
