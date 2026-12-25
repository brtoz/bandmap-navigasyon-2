package com.bandmap.trip

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

/** What the notification says. `end` is the button that ends the trip, `channel` its name in Android's settings. */
data class TripNotice(val title: String, val text: String, val end: String, val channel: String)

/**
 * Keeps the app at work during a trip while the screen is off: as a foreground service Android goes
 * on delivering locations to it, and the wake lock keeps the processor running between them.
 *
 * It does nothing by itself; the trip runs in JavaScript. Everything here happens on the main thread.
 */
class TripService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private val handler = Handler(Looper.getMainLooper())

  /** A forgotten trip must not drain the battery for days. */
  private val limit = Runnable { endTrip() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val shown = notice
    if (intent?.action == ACTION_END || shown == null) {
      if (intent?.action == ACTION_END) endTrip() else stopSelf()
      return START_NOT_STICKY
    }
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, build(this, shown), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
      keepProcessorAwake()
      handler.removeCallbacks(limit)
      handler.postDelayed(limit, MAX_TRIP_MS)
      settle(true)
    } catch (e: Exception) {
      // For example without location permission. The trip then runs only while the app is open.
      Log.w(TAG, "Could not enter the foreground", e)
      settle(false)
      stopSelf()
    }
    // Without the JavaScript that ran the trip there is nothing to come back for.
    return START_NOT_STICKY
  }

  /** The user swiped the app away: that ends the trip. */
  override fun onTaskRemoved(rootIntent: Intent?) = endTrip()

  private fun endTrip() {
    // First, so that an update still on its way does not bring the notification back.
    notice = null
    onEnd?.invoke()
    stopSelf()
  }

  override fun onDestroy() {
    handler.removeCallbacks(limit)
    wakeLock?.takeIf { it.isHeld }?.release()
    wakeLock = null
    super.onDestroy()
  }

  private fun keepProcessorAwake() {
    if (wakeLock?.isHeld == true) return
    val power = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BandMap:trip").apply {
      setReferenceCounted(false)
      // A little longer than the trip may last, so that its end still runs on time.
      acquire(MAX_TRIP_MS + 60_000)
    }
  }

  companion object {
    private const val TAG = "BandMapTrip"
    private const val NOTIFICATION_ID = 4101
    private const val CHANNEL_ID = "trip"
    private const val ACTION_END = "com.bandmap.trip.END"
    private const val MAX_TRIP_MS = 12 * 60 * 60 * 1000L

    /** Called when the user ends the trip from the notification or by swiping the app away. */
    var onEnd: (() -> Unit)? = null

    private var notice: TripNotice? = null
    private var pending: ((Boolean) -> Unit)? = null

    private fun settle(started: Boolean) {
      // Without the service there is nothing to show; a notification would outlive the trip.
      if (!started) notice = null
      val waiting = pending
      pending = null
      waiting?.invoke(started)
    }

    /**
     * Only while the app is visible: Android refuses it from the background. startService rather
     * than startForegroundService, which crashes the app when entering the foreground fails.
     */
    fun start(context: Context, first: TripNotice, done: (Boolean) -> Unit) {
      settle(false)
      notice = first
      pending = done
      try {
        if (context.startService(Intent(context, TripService::class.java)) == null) settle(false)
      } catch (e: Exception) {
        Log.w(TAG, "Could not start", e)
        settle(false)
      }
    }

    /** No effect without a running trip. */
    @SuppressLint("MissingPermission")
    fun update(context: Context, title: String, text: String) {
      val next = notice?.copy(title = title, text = text) ?: return
      notice = next
      // Before the service is up it reads `notice` itself.
      if (pending != null) return
      try {
        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, build(context, next))
      } catch (e: SecurityException) {
        // Notifications are not allowed: the trip goes on without one.
      }
    }

    fun stop(context: Context) {
      settle(false)
      context.stopService(Intent(context, TripService::class.java))
      NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
    }

    private fun build(context: Context, notice: TripNotice): Notification {
      NotificationManagerCompat.from(context).createNotificationChannel(
        NotificationChannelCompat.Builder(CHANNEL_ID, NotificationManagerCompat.IMPORTANCE_LOW)
          .setName(notice.channel)
          .setShowBadge(false)
          .build()
      )
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val end = PendingIntent.getService(context, 0, Intent(context, TripService::class.java).setAction(ACTION_END), flags)
      val builder = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.drawable.bandmap_trip)
        .setContentTitle(notice.title)
        .setContentText(notice.text)
        .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .addAction(0, notice.end, end)
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        builder.setContentIntent(PendingIntent.getActivity(context, 0, it, flags))
      }
      return builder.build()
    }
  }
}
