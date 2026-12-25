package com.bandmap.trip

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What a trip needs to go on with the screen locked: the foreground service, a location watch that
 * does not end when the app leaves the screen (expo-location's does), and running JavaScript timers
 * (React Native stops them in the background unless a "headless task" is active).
 *
 * Everything runs on the main thread, so calls take effect in the order they were made.
 */
class TripServiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private var client: FusedLocationProviderClient? = null
  private var callback: LocationCallback? = null
  private var timerTask: Int? = null

  override fun definition() = ModuleDefinition {
    Name("TripService")

    Events(EVENT_FIX, EVENT_END)

    /** Resolves true once the trip can go on in the background, false when Android refuses. */
    AsyncFunction("startTrip") { title: String, text: String, end: String, channel: String, promise: Promise ->
      TripService.onEnd = { sendEvent(EVENT_END, emptyMap<String, Any>()) }
      TripService.start(context, TripNotice(title, text, end, channel)) { started ->
        if (started) keepTimersRunning() else letTimersRest()
        promise.resolve(started)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("updateTrip") { title: String, text: String ->
      TripService.update(context, title, text)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stopTrip") {
      TripService.stop(context)
      letTimersRest()
    }.runOnQueue(Queues.MAIN)

    /** One fix a second as `onTripFix` until `unwatch`. A second call replaces the first. */
    AsyncFunction("watch") { promise: Promise ->
      watch(promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("unwatch") {
      unwatch()
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      unwatch()
      letTimersRest()
      TripService.onEnd = null
      appContext.reactContext?.applicationContext?.let { TripService.stop(it) }
    }
  }

  @SuppressLint("MissingPermission")
  private fun watch(promise: Promise) {
    unwatch()
    val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, FIX_INTERVAL_MS)
      .setMinUpdateIntervalMillis(FIX_INTERVAL_MS)
      .build()
    val listener = object : LocationCallback() {
      override fun onLocationResult(result: LocationResult) {
        // A callback already on its way when the watch ended.
        if (callback !== this) return
        for (location in result.locations) sendEvent(EVENT_FIX, describe(location))
      }
    }
    try {
      val fused = LocationServices.getFusedLocationProviderClient(context)
      client = fused
      callback = listener
      fused.requestLocationUpdates(request, listener, Looper.getMainLooper())
        .addOnSuccessListener { promise.resolve(true) }
        .addOnFailureListener {
          if (callback === listener) unwatch()
          promise.reject("LOCATION_REFUSED", it.message, it)
        }
    } catch (e: SecurityException) {
      unwatch()
      promise.reject("LOCATION_REFUSED", e.message, e)
    }
  }

  private fun unwatch() {
    callback?.let { client?.removeLocationUpdates(it) }
    callback = null
    client = null
  }

  private fun describe(location: Location): Map<String, Any?> = mapOf(
    "latitude" to location.latitude,
    "longitude" to location.longitude,
    "timestamp" to location.time.toDouble(),
    "accuracy" to if (location.hasAccuracy()) location.accuracy.toDouble() else null,
    "heading" to if (location.hasBearing()) location.bearing.toDouble() else null,
    "speed" to if (location.hasSpeed()) location.speed.toDouble() else null
  )

  /** The task itself is empty (see tripService.ts); React Native runs timers while one is active. */
  private fun keepTimersRunning() {
    val react = appContext.reactContext as? ReactContext ?: return
    if (timerTask != null) return
    timerTask = HeadlessJsTaskContext.getInstance(react)
      .startTask(HeadlessJsTaskConfig(TIMER_TASK, Arguments.createMap(), 0, true))
  }

  private fun letTimersRest() {
    val task = timerTask ?: return
    timerTask = null
    val react = appContext.reactContext as? ReactContext ?: return
    HeadlessJsTaskContext.getInstance(react).finishTask(task)
  }

  private companion object {
    const val EVENT_FIX = "onTripFix"
    const val EVENT_END = "onTripEnd"
    /** Registered under the same name in tripService.ts. */
    const val TIMER_TASK = "BandMapTrip"
    const val FIX_INTERVAL_MS = 1000L
  }
}
