package com.cadence.desk

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

@InvokeArg
class UrlArgs {
  lateinit var url: String
}

@InvokeArg
class DownloadArgs {
  lateinit var url: String
  lateinit var name: String
}

@InvokeArg
class NameArgs {
  lateinit var name: String
}

/**
 * Android half of Breather's in-app updater (Rust side: src/update.rs).
 * Downloads the new APK into the app's cache and opens the system installer.
 * Android only installs it over the current app if both are signed with the
 * same key, so a swapped download can't replace Breather.
 */
@TauriPlugin
class UpdaterPlugin(private val activity: Activity) : Plugin(activity) {
  @Volatile private var got = 0L
  @Volatile private var total = -1L
  @Volatile private var done = false
  @Volatile private var error: String? = null
  @Volatile private var cancelled = false

  private fun updatesDir(): File = File(activity.cacheDir, "updates").apply { mkdirs() }

  private fun open(url: String): HttpURLConnection {
    // GitHub release links redirect (https -> https), which this follows.
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 15000
    conn.readTimeout = 30000
    conn.setRequestProperty("User-Agent", "Breather-Updater")
    conn.instanceFollowRedirects = true
    if (conn.responseCode !in 200..299) {
      throw RuntimeException("HTTP ${conn.responseCode} for $url")
    }
    return conn
  }

  @Command
  fun fetchText(invoke: Invoke) {
    val args = invoke.parseArgs(UrlArgs::class.java)
    Thread {
      try {
        val text = open(args.url).inputStream.bufferedReader().use { it.readText() }
        invoke.resolve(JSObject().put("text", text))
      } catch (e: Exception) {
        invoke.reject(e.message ?: "Couldn't reach the update server")
      }
    }.start()
  }

  @Command
  fun download(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadArgs::class.java)
    val dir = updatesDir()
    val target = File(dir, args.name)
    got = 0; total = -1; done = false; error = null; cancelled = false
    if (target.exists()) {
      got = target.length(); total = got; done = true
      invoke.resolve()
      return
    }
    // Older downloads are never needed again.
    dir.listFiles()?.forEach { it.delete() }
    Thread {
      val part = File(dir, args.name + ".part")
      try {
        val conn = open(args.url)
        total = conn.contentLengthLong
        conn.inputStream.use { input ->
          part.outputStream().use { out ->
            val buf = ByteArray(64 * 1024)
            while (true) {
              if (cancelled) throw InterruptedException("cancelled")
              val n = input.read(buf)
              if (n < 0) break
              out.write(buf, 0, n)
              got += n
            }
          }
        }
        if (!part.renameTo(target)) throw RuntimeException("Couldn't save the update")
        done = true
      } catch (e: Exception) {
        part.delete()
        if (!cancelled) error = e.message ?: "Download failed"
      }
    }.start()
    invoke.resolve()
  }

  @Command
  fun progress(invoke: Invoke) {
    val r = JSObject()
    r.put("got", got)
    r.put("total", total)
    r.put("done", done)
    r.put("error", error)
    invoke.resolve(r)
  }

  @Command
  fun cancel(invoke: Invoke) {
    cancelled = true
    invoke.resolve()
  }

  @Command
  fun install(invoke: Invoke) {
    val args = invoke.parseArgs(NameArgs::class.java)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !activity.packageManager.canRequestPackageInstalls()
      ) {
        // One-time switch: "Allow from this source". The user flips it, comes
        // back, and taps Update again (the APK is already downloaded).
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:" + activity.packageName)
        )
        activity.startActivity(intent)
        invoke.resolve(JSObject().put("needsPermission", true))
        return
      }
      val file = File(updatesDir(), args.name)
      val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", file)
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      activity.startActivity(intent)
      invoke.resolve(JSObject().put("needsPermission", false))
    } catch (e: Exception) {
      invoke.reject(e.message ?: "Couldn't open the installer")
    }
  }
}
