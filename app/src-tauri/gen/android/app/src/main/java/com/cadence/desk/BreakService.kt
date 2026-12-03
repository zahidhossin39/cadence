package com.cadence.desk

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import android.view.Display
import android.view.Surface
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * The phone's break clock. Android freezes an app soon after it leaves the
 * screen, so timing screen use in other apps needs a foreground service (with
 * its quiet, permanent notification).
 *
 * Every second it checks whether the screen is on and unlocked. That time
 * counts down the eye-rest and movement timers; the screen off for longer than
 * idleReset restarts both (that was a rest). When a timer runs out:
 *   - gentle: a notification;
 *   - firm (eye rest, with "display over other apps" allowed): the screen
 *     edges glow for GLOW_SECS, then a rest screen covers everything for the
 *     eye-rest length. Never during a call, and it waits while a game is in
 *     front. Movement breaks are always a notification.
 *
 * The app sends settings with BreakPlugin.configure and reads countdowns and
 * finished breaks with BreakPlugin.status (see src/phone.rs).
 */
class BreakService : Service() {
  companion object {
    const val PREFS = "breather_breaks"
    const val KEY_CONFIG = "config"
    const val KEY_PENDING = "pending"
    private const val CH_SERVICE = "breather_service"
    private const val CH_BREAKS = "breather_breaks"
    private const val NOTIF_SERVICE = 7001
    private const val NOTIF_EYES = 7002
    private const val NOTIF_MOVE = 7003
    private const val NOTIF_WATER = 7004
    const val GLOW_SECS = 30

    @Volatile var instance: BreakService? = null

    fun start(context: Context) {
      val i = Intent(context, BreakService::class.java)
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(i) else context.startService(i)
      } catch (e: Exception) {
        // Android refuses to start it from the background; the app retries on open.
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, BreakService::class.java))
    }

    fun config(context: Context): JSONObject {
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_CONFIG, null)
      return try { if (raw != null) JSONObject(raw) else JSONObject() } catch (e: Exception) { JSONObject() }
    }

    fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    fun canDrawOverlays(context: Context): Boolean =
      Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context)

    fun hasUsageAccess(context: Context): Boolean {
      val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
      val mode = if (Build.VERSION.SDK_INT >= 29) {
        ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      } else {
        @Suppress("DEPRECATION")
        ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      }
      return mode == AppOpsManager.MODE_ALLOWED
    }
  }

  private enum class Phase { COUNTING, WAITING, GLOW, LOCK }

  private val handler = Handler(Looper.getMainLooper())
  private lateinit var overlay: BreakOverlay

  var eyesLeft = 0; private set
  var moveLeft = 0; private set
  private var phase = Phase.COUNTING
  private var phaseLeft = 0
  private var offSince = 0L
  private var busyCheckedAt = 0L
  private var busy = false
  private var shownMinute = -1
  private var waterNudgedAt = 0L
  private var preview = false
  private var previewSavedEyes = 0

  private val tick = object : Runnable {
    override fun run() {
      try { step(); saveTimers() } catch (e: Exception) { /* never let one bad tick stop the clock */ }
      handler.postDelayed(this, 1000)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    overlay = BreakOverlay(this)
    val cfg = config(this)
    eyesLeft = cfg.optInt("eyeInterval", 1200)
    moveLeft = cfg.optInt("moveInterval", 1800)
    restoreTimers(cfg)
    channels()
    goForeground()
    handler.postDelayed(tick, 1000)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    goForeground()
    return START_STICKY
  }

  /**
   * Android may stop and restart the service (Breather swiped away from
   * Recents, memory pressure). Pick the countdowns back up if that was
   * recent, so a restart isn't a free reset. Away longer than idleReset
   * counts as a rest, same as the screen being off.
   */
  private fun restoreTimers(cfg: JSONObject) {
    val p = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val at = p.getLong("timersAt", 0L)
    val idleReset = cfg.optInt("idleReset", 300).coerceAtLeast(30) * 1000L
    if (at > 0 && System.currentTimeMillis() - at < idleReset) {
      eyesLeft = p.getInt("eyesLeft", eyesLeft).coerceIn(1, eyesLeft)
      moveLeft = p.getInt("moveLeft", moveLeft).coerceIn(1, moveLeft)
    }
  }

  private var timersSavedAt = 0L

  private fun saveTimers(force: Boolean = false) {
    val now = System.currentTimeMillis()
    if (!force && now - timersSavedAt < 10_000) return
    timersSavedAt = now
    getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putInt("eyesLeft", eyesLeft.coerceAtLeast(1))
      .putInt("moveLeft", moveLeft.coerceAtLeast(1))
      .putLong("timersAt", now)
      .apply()
  }

  override fun onDestroy() {
    saveTimers(force = true)
    handler.removeCallbacks(tick)
    overlay.hideAll()
    instance = null
    super.onDestroy()
  }

  // ---- The clock --------------------------------------------------------

  private fun step() {
    val cfg = config(this)
    if (!cfg.optBoolean("enabled", true)) { stopSelf(); return }
    val eyeInterval = cfg.optInt("eyeInterval", 1200).coerceAtLeast(60)
    val moveInterval = cfg.optInt("moveInterval", 1800).coerceAtLeast(60)
    val idleReset = cfg.optInt("idleReset", 300).coerceAtLeast(30)
    val firm = cfg.optString("style", "gentle") == "firm"
    eyesLeft = eyesLeft.coerceAtMost(eyeInterval)
    moveLeft = moveLeft.coerceAtMost(moveInterval)

    val using = screenInUse()
    val now = System.currentTimeMillis()

    if (phase == Phase.LOCK) {
      // The rest screen counts down whatever the screen does; a call ends it.
      if (inCall()) {
        overlay.hideAll()
        phase = Phase.COUNTING
        eyesLeft = 60
        preview = false
      } else if (--phaseLeft <= 0) {
        overlay.hideAll()
        if (!preview) record("eyeTaken")
        phase = Phase.COUNTING
        eyesLeft = if (preview) previewSavedEyes else eyeInterval
        preview = false
      } else {
        overlay.updateLock(phaseLeft)
      }
      refreshNotification()
      return
    }

    if (!using) {
      if (offSince == 0L) offSince = now
      if (phase == Phase.GLOW) { overlay.hideGlow(); phase = Phase.WAITING }
      // Away long enough to count as a rest: start both timers over.
      if (now - offSince >= idleReset * 1000L) {
        eyesLeft = eyeInterval
        moveLeft = moveInterval
        if (phase != Phase.COUNTING) phase = Phase.COUNTING
      }
      refreshNotification()
      return
    }
    offSince = 0L

    // Movement: always a notification.
    if (--moveLeft <= 0) {
      notifyBreak(NOTIF_MOVE, "Time to move", "Stand up and stretch for a couple of minutes.")
      moveLeft = moveInterval
    }

    when (phase) {
      Phase.COUNTING -> {
        if (--eyesLeft <= 0) {
          if (firm && canDrawOverlays(this)) {
            phase = Phase.WAITING
          } else {
            notifyBreak(NOTIF_EYES, "Time for an eye rest", "Look at something far away for ${cfg.optInt("eyeBreak", 20)} seconds.")
            eyesLeft = eyeInterval
          }
        }
      }
      Phase.WAITING -> {
        eyesLeft = 0
        if (!checkBusy(now)) {
          phase = Phase.GLOW
          phaseLeft = GLOW_SECS
          overlay.showGlow()
        }
      }
      Phase.GLOW -> {
        eyesLeft = 0
        if (checkBusy(now)) {
          overlay.hideGlow()
          phase = Phase.WAITING
        } else if (--phaseLeft <= 0) {
          overlay.hideGlow()
          startLock(cfg)
        }
      }
      Phase.LOCK -> {}
    }
    maybeNudgeWater(cfg, now)
    refreshNotification()
  }

  private fun startLock(cfg: JSONObject) {
    if (!canDrawOverlays(this)) { phase = Phase.COUNTING; eyesLeft = cfg.optInt("eyeInterval", 1200); return }
    val secs = cfg.optInt("eyeBreak", 20).coerceIn(5, 300)
    val skipsLeft = (cfg.optInt("skipBudget", 3) - cfg.optInt("skipsUsed", 0) - pendingSkips()).coerceAtLeast(0)
    phase = Phase.LOCK
    phaseLeft = secs
    overlay.showLock(secs, skipsLeft) { onSkip() }
  }

  private fun onSkip() {
    if (phase != Phase.LOCK) return
    overlay.hideAll()
    if (!preview) { record("eyeSkipped"); record("skips") }
    phase = Phase.COUNTING
    eyesLeft = if (preview) previewSavedEyes else config(this).optInt("eyeInterval", 1200)
    preview = false
    refreshNotification()
  }

  /** A game in front or a call: wait. Checked every few seconds, not every tick. */
  private fun checkBusy(now: Long): Boolean {
    if (inCall()) return true
    if (now - busyCheckedAt >= 3000) {
      busyCheckedAt = now
      busy = gameInFront()
    }
    return busy
  }

  private fun screenInUse(): Boolean {
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    val kg = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    return pm.isInteractive && !kg.isKeyguardLocked
  }

  private fun inCall(): Boolean {
    val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    return am.mode == AudioManager.MODE_RINGTONE ||
      am.mode == AudioManager.MODE_IN_CALL ||
      am.mode == AudioManager.MODE_IN_COMMUNICATION
  }

  /**
   * Is the app in front a game? Uses the category the app declares, which needs
   * "Usage access" to see which app is in front. Without it, a landscape
   * screen is taken as a sign of a game (or a video) and also waits.
   */
  private fun gameInFront(): Boolean {
    if (!hasUsageAccess(this)) return landscape()
    val pkg = foregroundPackage() ?: return landscape()
    if (pkg == packageName) return false
    return try {
      val info = packageManager.getApplicationInfo(pkg, 0)
      @Suppress("DEPRECATION")
      val flaggedGame = info.flags and ApplicationInfo.FLAG_IS_GAME != 0
      (Build.VERSION.SDK_INT >= 26 && info.category == ApplicationInfo.CATEGORY_GAME) || flaggedGame
    } catch (e: Exception) {
      false
    }
  }

  private var fgPackage: String? = null
  private var fgQueriedTo = 0L

  /**
   * The app most recently brought to the front. Remembered between checks and
   * only new events are read, so a game played for hours is still known even
   * though it came to the front long ago.
   */
  private fun foregroundPackage(): String? {
    val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val end = System.currentTimeMillis()
    val start = if (fgQueriedTo > 0) fgQueriedTo else end - 12 * 3600 * 1000L
    val events = usm.queryEvents(start, end)
    val e = UsageEvents.Event()
    while (events.hasNextEvent()) {
      events.getNextEvent(e)
      @Suppress("DEPRECATION")
      if (e.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND) fgPackage = e.packageName
    }
    fgQueriedTo = end
    return fgPackage
  }

  private fun landscape(): Boolean {
    val dm = getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
    val r = dm.getDisplay(Display.DEFAULT_DISPLAY)?.rotation ?: return false
    return r == Surface.ROTATION_90 || r == Surface.ROTATION_270
  }

  // ---- Talking to the app -------------------------------------------------

  /** Breaks run while the app may be closed, kept per day until the app reads them. */
  private fun record(key: String) {
    val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val all = try { JSONObject(prefs.getString(KEY_PENDING, "{}") ?: "{}") } catch (e: Exception) { JSONObject() }
    val day = all.optJSONObject(today()) ?: JSONObject()
    day.put(key, day.optInt(key, 0) + 1)
    all.put(today(), day)
    prefs.edit().putString(KEY_PENDING, all.toString()).commit()
  }

  private fun pendingSkips(): Int {
    val raw = getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PENDING, "{}") ?: "{}"
    return try { JSONObject(raw).optJSONObject(today())?.optInt("skips", 0) ?: 0 } catch (e: Exception) { 0 }
  }

  fun phaseName(): String = phase.name.lowercase()

  /** Actions from the app: a break taken there restarts that timer, etc. */
  fun apply(op: JSONObject) {
    val cfg = config(this)
    val channel = op.optString("channel")
    when (op.optString("op")) {
      "reset" -> if (channel == "move") moveLeft = cfg.optInt("moveInterval", 1800) else {
        if (phase != Phase.LOCK) { overlay.hideAll(); phase = Phase.COUNTING }
        eyesLeft = cfg.optInt("eyeInterval", 1200)
      }
      "postpone" -> if (channel == "move") moveLeft = op.optInt("secs", 300) else {
        if (phase != Phase.LOCK) { overlay.hideAll(); phase = Phase.COUNTING }
        eyesLeft = op.optInt("secs", 300)
      }
    }
  }

  /** Settings > "Try a firm break": glow briefly, then the rest screen. Not counted. */
  fun preview() {
    if (!canDrawOverlays(this) || phase != Phase.COUNTING || preview) return
    preview = true
    previewSavedEyes = eyesLeft
    overlay.showGlow()
    handler.postDelayed({
      overlay.hideGlow()
      startLock(config(this))
    }, 3000)
  }

  // ---- Water ----------------------------------------------------------------

  /** Same rule as the desktop (engine.rs water_due). */
  private fun maybeNudgeWater(cfg: JSONObject, now: Long) {
    if (now - waterNudgedAt < 60_000) return // look once a minute at most
    val goal = cfg.optInt("waterGoal", 8)
    if (goal <= 0 || !cfg.optBoolean("waterReminders", true)) return
    val water = currentWater(cfg)
    if (water >= goal) return
    val cal = Calendar.getInstance()
    val mins = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
    if (mins < 9 * 60 || mins >= 21 * 60) return
    val expected = Math.floor(goal * (mins - 8 * 60) / (14.0 * 60.0)).toInt()
    if (water >= expected) return
    val last = cfg.optLong("waterLast", 0L)
    val ninety = 90 * 60 * 1000L
    if (last > 0 && now - last < ninety) return
    val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (now - prefs.getLong("waterNudged", 0L) < ninety) { waterNudgedAt = now; return }
    prefs.edit().putLong("waterNudged", now).apply()
    waterNudgedAt = now
    val add = PendingIntent.getBroadcast(
      this, 31,
      Intent(this, TodayWidget::class.java).setAction(TodayWidget.ACTION_WATER),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val n = builder(CH_BREAKS)
      .setContentTitle("Time for some water?")
      .setContentText("$water of $goal glasses so far today.")
      .setContentIntent(openApp())
      .setAutoCancel(true)
      .addAction(Notification.Action.Builder(null, "I drank a glass", add).build())
      .build()
    nm().notify(NOTIF_WATER, n)
  }

  /** Today's glasses: what the app last sent, plus any logged on the widget since. */
  private fun currentWater(cfg: JSONObject): Int {
    val sent = if (cfg.optString("date") == today()) cfg.optInt("water", 0) else 0
    val widget = getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).getInt(TodayWidget.KEY_WATER_ADDS, 0)
    return sent + widget
  }

  // ---- Notifications ----------------------------------------------------------

  private fun nm() = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  private fun channels() {
    if (Build.VERSION.SDK_INT < 26) return
    nm().createNotificationChannel(
      NotificationChannel(CH_SERVICE, "Break timer", NotificationManager.IMPORTANCE_MIN).apply {
        description = "Keeps timing your screen time for breaks. Silent."
        setShowBadge(false)
      }
    )
    nm().createNotificationChannel(
      NotificationChannel(CH_BREAKS, "Break reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
        description = "Eye rests, movement and water."
      }
    )
  }

  private fun builder(channel: String): Notification.Builder {
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, channel) else {
      @Suppress("DEPRECATION") Notification.Builder(this)
    }
    return b.setSmallIcon(R.mipmap.ic_launcher_foreground)
  }

  private fun openApp(): PendingIntent? {
    val open = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    return PendingIntent.getActivity(this, 30, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun notifyBreak(id: Int, title: String, body: String) {
    nm().notify(id, builder(CH_BREAKS).setContentTitle(title).setContentText(body)
      .setContentIntent(openApp()).setAutoCancel(true).build())
  }

  private fun serviceText(): String = when (phase) {
    Phase.LOCK -> "Eye rest now"
    Phase.GLOW, Phase.WAITING -> "Eye rest coming up"
    Phase.COUNTING -> {
      val m = (eyesLeft + 59) / 60
      "Next eye rest in $m min"
    }
  }

  private fun serviceNotification(): Notification =
    builder(CH_SERVICE)
      .setContentTitle(serviceText())
      .setContentText("Counting screen time for your breaks")
      .setContentIntent(openApp())
      .setOngoing(true)
      .setShowWhen(false)
      .build()

  private fun refreshNotification() {
    val key = if (phase == Phase.COUNTING) (eyesLeft + 59) / 60 else -phase.ordinal
    if (key == shownMinute) return
    shownMinute = key
    nm().notify(NOTIF_SERVICE, serviceNotification())
  }

  private fun goForeground() {
    val n = serviceNotification()
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTIF_SERVICE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIF_SERVICE, n)
    }
  }
}
